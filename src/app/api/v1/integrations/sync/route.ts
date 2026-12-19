import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { handle } from "@/lib/api-helpers";
import { db, schema } from "@/lib/db";
import { listRows, refKind, setSubtask } from "@/lib/engine";
import { refreshPreviewCache } from "@/lib/preview-cache";
import { fetchGithubPrStatus, parseGithubOrg, parsePrRef } from "@/lib/github";
import { fetchJiraIssueStatus } from "@/lib/jira";
import { syncFilledTempoDaysToTimesheet } from "@/lib/autotempo";
import { eq } from "drizzle-orm";

export async function POST() {
  return handle(async () => {
    const user = await requireUser({ write: true });
    const userId = user.userId;

    const rows = await listRows(userId);
    const settings = await db.query.userSettings.findFirst({
      where: eq(schema.userSettings.userId, userId),
    });

    if (!settings) {
      return NextResponse.json({
        success: true,
        syncedJiraCount: 0,
        syncedGithubCount: 0,
        messages: ["No integration settings configured."],
      });
    }

    let syncedJiraCount = 0;
    let syncedGithubCount = 0;
    const messages: string[] = [];

    const defaultOrg =
      settings.githubDefaultOrg ||
      parseGithubOrg(settings.githubBaseUrl || "").org ||
      undefined;

    await Promise.allSettled(
      rows.map(async (row) => {
        // 1. Sync Jira card status
        if (settings.jiraEmail && settings.jiraApiToken && settings.jiraBaseUrl) {
          try {
            const jiraStatus = await fetchJiraIssueStatus(
              settings.jiraBaseUrl,
              settings.jiraEmail,
              settings.jiraApiToken,
              row.identityRef
            );

            if (jiraStatus) {
              syncedJiraCount++;
              await db
                .insert(schema.jiraStatusCache)
                .values({
                  cardRef: row.identityRef,
                  userId,
                  statusName: jiraStatus.statusName,
                  statusCategory: jiraStatus.statusCategory,
                  updatedAt: new Date(),
                })
                .onConflictDoUpdate({
                  target: schema.jiraStatusCache.cardRef,
                  set: {
                    statusName: jiraStatus.statusName,
                    statusCategory: jiraStatus.statusCategory,
                    updatedAt: new Date(),
                  },
                });

              // Auto-advance Jira sub-tasks if sub-tasks exist on row
              try {
                const normalizedStatus = jiraStatus.statusName.toLowerCase();
                if (normalizedStatus.includes("in progress")) {
                  if (row.pipelineKey === "standard") {
                    // The last Triage sub-task. The engine ticks the earlier ones, so the bar moves to Development.
                    await setSubtask(userId, row.identityRef, "triage", "moved_in_progress", true).catch(() => {});
                  } else if (row.pipelineKey === "feature") {
                    await setSubtask(userId, row.identityRef, "definition", "moved_in_progress", true).catch(() => {});
                    await setSubtask(userId, row.identityRef, "development", "worked_on_card", true).catch(() => {});
                  }
                } else if (normalizedStatus.includes("code review")) {
                  await setSubtask(userId, row.identityRef, "development", "card_code_review", true).catch(() => {});
                } else if (normalizedStatus.includes("done")) {
                  if (row.pipelineKey === "standard" || row.pipelineKey === "feature") {
                    await setSubtask(userId, row.identityRef, "prod_close", "card_done", true).catch(() => {});
                  } else {
                    await setSubtask(userId, row.identityRef, "prod_close", "comment_project_card", true).catch(() => {});
                  }
                }
              } catch {
                // Ignore subtask auto-advance errors if subtask key doesn't exist on this row's pipeline
              }
            }
          } catch {
            // Ignore single row Jira sync failure
          }
        }

        // 2. Sync every GitHub PR on the row
        for (const prRefObj of row.prRefs) {
          const parsed = parsePrRef(prRefObj.ref, defaultOrg);
          if (!parsed) {
            messages.push(
              `Could not parse GitHub ref '${prRefObj.ref}' for card ${row.identityRef}. Please specify repo#123 with GitHub Org in Settings, or use owner/repo#123 / full URL.`
            );
          } else {
            try {
              const res = await fetchGithubPrStatus(
                settings.githubPat,
                parsed.owner,
                parsed.repo,
                parsed.pullNumber
              );

              if (res.success) {
                syncedGithubCount++;
                const githubDetails = res.details;
                // Insert cache for stored ref
                await db
                  .insert(schema.prStatusCache)
                  .values({
                    prRef: prRefObj.ref,
                    userId,
                    state: githubDetails.state,
                    mergeableState: githubDetails.mergeableState,
                    reviewDecision: githubDetails.reviewDecision,
                    updatedAt: new Date(),
                  })
                  .onConflictDoUpdate({
                    target: schema.prStatusCache.prRef,
                    set: {
                      state: githubDetails.state,
                      mergeableState: githubDetails.mergeableState,
                      reviewDecision: githubDetails.reviewDecision,
                      updatedAt: new Date(),
                    },
                  });

                // Also insert for parsed.fullRef if different e.g. owner/repo#123
                if (parsed.fullRef !== prRefObj.ref) {
                  await db
                    .insert(schema.prStatusCache)
                    .values({
                      prRef: parsed.fullRef,
                      userId,
                      state: githubDetails.state,
                      mergeableState: githubDetails.mergeableState,
                      reviewDecision: githubDetails.reviewDecision,
                      updatedAt: new Date(),
                    })
                    .onConflictDoUpdate({
                      target: schema.prStatusCache.prRef,
                      set: {
                        state: githubDetails.state,
                        mergeableState: githubDetails.mergeableState,
                        reviewDecision: githubDetails.reviewDecision,
                        updatedAt: new Date(),
                      },
                    });
                }

                // Auto-advance GitHub sub-tasks
                try {
                  await setSubtask(userId, row.identityRef, "development", "pr_raised", true).catch(() => {});
                  if (githubDetails.reviewDecision === "approved") {
                    await setSubtask(userId, row.identityRef, "qa_review", "pr_reviewed", true).catch(() => {});
                  }
                  if (githubDetails.state === "merged") {
                    await setSubtask(userId, row.identityRef, "prod_close", "merged_main", true).catch(() => {});
                  }
                } catch {
                  // Ignore if pipeline sub-task isn't present
                }
              } else {
                messages.push(`PR ${prRefObj.ref}: ${res.error}`);
              }
            } catch {
              // Ignore single row GitHub sync failure
            }
          }
        }

        // 2b. Save the title and diff size of each Jira and PR ref, so the board shows them on reload
        const previewRefs = [
          row.identityRef,
          ...row.secondaryRefs.map((r) => r.ref),
          ...row.prRefs.map((p) => p.ref),
        ].filter((ref, i, all) => all.indexOf(ref) === i && refKind(ref) !== "other");
        for (const ref of previewRefs) {
          await refreshPreviewCache(userId, settings, ref);
        }
      })
    );

    // 3. Sync Tempo worklog days into timesheet
    let syncedTempoCount = 0;
    if (settings.tempoApiToken && settings.jiraAccountId) {
      try {
        syncedTempoCount = await syncFilledTempoDaysToTimesheet(
          userId,
          settings.tempoApiToken,
          settings.jiraAccountId,
          settings.timezone || "UTC",
          (settings.autoTempoSkipDays as string[] | null) || ["Saturday", "Sunday"]
        );
      } catch {
        // Ignore tempo sync failure during integration sync
      }
    }

    return NextResponse.json({
      success: true,
      syncedJiraCount,
      syncedGithubCount,
      syncedTempoCount,
      messages,
    });
  });
}
