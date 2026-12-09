import { DateTime } from "luxon";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { EngineError } from "./engine";
import { submitWeek, weekIdFor } from "./timesheet";

const TEMPO_BASE_URL = "https://api.tempo.io/4";

export interface TempoSubmitResult {
  from: string;
  to: string;
  /** Approval status key that Tempo returns after the submit, for example "IN_REVIEW", or "DRY_RUN" */
  status: string | null;
  /** Where the reviewer came from: the user's Settings, the Tempo reviewers list, or nowhere (Tempo default) */
  reviewer: "settings" | "tempo" | "none";
  /** Number of reviewers that Tempo listed, when the list was read */
  reviewerCount?: number;
  /**
   * The matching Waypoint week, marked as submitted after Tempo accepted the submit.
   * "not_ready" means that a day of the week is not checked in Waypoint, so the week stays open.
   */
  waypoint?: { weekId: string; status: "submitted" | "already_submitted" | "not_ready" };
}

/**
 * Mark the Waypoint week as submitted, the same as POST /api/v1/timesheet/{weekId}/submit.
 * Waypoint weeks are ISO weeks (Monday to Sunday), and the Tempo week runs Sunday to Saturday.
 * Both hold the same five working days, so the ISO week of the Friday is the matching week.
 * This runs after Tempo accepted the submit, so a problem here must not fail the run.
 */
async function markWaypointWeekSubmitted(
  userId: string,
  tempoFrom: string,
  tz: string,
): Promise<NonNullable<TempoSubmitResult["waypoint"]>> {
  const weekId = weekIdFor(DateTime.fromISO(tempoFrom, { zone: tz }).plus({ days: 5 }));

  const [row] = await db
    .select({ submit: schema.timesheetWeek.submit })
    .from(schema.timesheetWeek)
    .where(and(eq(schema.timesheetWeek.userId, userId), eq(schema.timesheetWeek.weekId, weekId)));
  if (row?.submit.status === "submitted") return { weekId, status: "already_submitted" };

  try {
    await submitWeek(userId, weekId, tz);
    return { weekId, status: "submitted" };
  } catch (err) {
    // For example "No timesheet entries" or "All five days must be checked". The week stays open.
    console.error(`Could not mark Waypoint week ${weekId} as submitted for user ${userId}:`, err instanceof Error ? err.message : err);
    return { weekId, status: "not_ready" };
  }
}

/**
 * Read the reviewers that Tempo lists for the user (GET /4/timesheet-approvals/user/{accountId}/reviewers).
 * The API reference does not mark a primary reviewer, so the caller takes the first entry.
 * A failed read is not fatal: the submit then goes without a reviewer.
 */
async function fetchTempoReviewer(
  tempoToken: string,
  jiraAccountId: string,
): Promise<{ reviewerId?: string; count: number }> {
  const res = await fetch(`${TEMPO_BASE_URL}/timesheet-approvals/user/${encodeURIComponent(jiraAccountId)}/reviewers`, {
    headers: { Authorization: `Bearer ${tempoToken}`, Accept: "application/json" },
  });
  if (!res.ok) {
    console.error(`Tempo reviewers read failed (HTTP ${res.status}): ${await res.text()}`);
    return { count: 0 };
  }
  const data = (await res.json().catch(() => null)) as { results?: Array<{ accountId?: unknown }> } | null;
  const ids = (data?.results ?? [])
    .map((r) => r?.accountId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  return { reviewerId: ids[0], count: ids.length };
}

/**
 * The latest Tempo week whose Friday has come. Tempo weeks run Sunday to Saturday.
 * Luxon weekdays run 1 (Monday) to 7 (Sunday), Friday is 5. The week is the one that holds the
 * most recent Friday, today included. On Friday 2026-11-27 this returns 2026-11-22 to 2026-11-28.
 * The same week comes back until the next Friday, so a late or a manual run on Saturday to
 * Thursday does not submit a week whose last working day has not come.
 */
export function latestTempoWeek(now: DateTime): { from: string; to: string } {
  const friday = now.startOf("day").minus({ days: (now.weekday - 5 + 7) % 7 });
  const from = friday.minus({ days: 5 });
  return { from: from.toFormat("yyyy-MM-dd"), to: from.plus({ days: 6 }).toFormat("yyyy-MM-dd") };
}

/**
 * Submit the Tempo timesheet for the current week once its Friday has come (see `latestTempoWeek`), with the credentials the user saved in Settings.
 * Tempo reference: POST /4/timesheet-approvals/user/{accountId}/submit (https://apidocs.tempo.io/v4/).
 * The reviewer is the one saved in Settings. If none is saved, it is the first reviewer that Tempo lists.
 * After Tempo accepts the submit, the matching Waypoint week is marked as submitted too.
 * With `dryRun`, the function finds the week and the reviewer but does not submit.
 */
export async function submitLastWeekToTempo(userId: string, dryRun = false): Promise<TempoSubmitResult> {
  const [settings] = await db
    .select()
    .from(schema.userSettings)
    .where(eq(schema.userSettings.userId, userId))
    .limit(1);

  if (!settings) throw new EngineError("User settings not found.", 404);

  const tempoToken = settings.tempoApiToken || process.env.TEMPO_API_TOKEN;
  const jiraAccountId = settings.jiraAccountId || process.env.JIRA_ACCOUNT_ID;
  if (!tempoToken) throw new EngineError("Tempo API Token is missing. Please configure it in Settings.", 400);
  if (!jiraAccountId) throw new EngineError("Jira Account ID is missing. Please configure it in Settings.", 400);

  const { from, to } = latestTempoWeek(DateTime.now().setZone(settings.timezone));

  // An empty reviewer is left out, and Tempo then uses its own default.
  const body: { comment: string; reviewerAccountId?: string } = { comment: "" };
  let reviewer: TempoSubmitResult["reviewer"] = "none";
  let reviewerCount: number | undefined;
  const savedReviewer = settings.tempoReviewerId?.trim();
  if (savedReviewer) {
    body.reviewerAccountId = savedReviewer;
    reviewer = "settings";
  } else {
    const listed = await fetchTempoReviewer(tempoToken, jiraAccountId);
    reviewerCount = listed.count;
    if (listed.reviewerId) {
      body.reviewerAccountId = listed.reviewerId;
      reviewer = "tempo";
    }
  }

  if (dryRun) return { from, to, status: "DRY_RUN", reviewer, reviewerCount };

  const url = `${TEMPO_BASE_URL}/timesheet-approvals/user/${encodeURIComponent(jiraAccountId)}/submit?from=${from}&to=${to}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tempoToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    // Log the upstream text for the operator. The thrown message stays generic, so it never reaches the caller.
    const errText = await res.text();
    console.error(`Tempo timesheet submit failed for user ${userId} (HTTP ${res.status}): ${errText}`);
    throw new EngineError(`Tempo rejected the timesheet submit for ${from} to ${to} (HTTP ${res.status}).`, 502);
  }

  const data = (await res.json().catch(() => null)) as { status?: { key?: unknown } } | null;
  const status = typeof data?.status?.key === "string" ? data.status.key : null;
  const waypoint = await markWaypointWeekSubmitted(userId, from, settings.timezone);
  return { from, to, status, reviewer, reviewerCount, waypoint };
}
