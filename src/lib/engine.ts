import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import {
  NEW_ROW_PIPELINE,
  PIPELINES,
  type MilestoneDef,
  type PipelineDef,
  type PipelineKey,
} from "./pipelines";
import type { ExternalRef, PrRef } from "./db/schema";
import { normalizeTags, tagForOrigin, type RowTag } from "./tags";

/**
 * The domain engine — the ONE place progress logic lives (spec §5.4), used by
 * both the Board UI and the programmatic API so they can never disagree.
 *
 * Rules encoded here:
 * - A milestone completes when all its sub-tasks are checked; completion
 *   auto-advances the bar (current milestone = first incomplete).
 * - Unchecking a sub-task does NOT un-complete its milestone (creates a
 *   "loose end" instead).
 * - Regression: unchecking a milestone clears all sub-tasks and completion of
 *   that milestone and every milestone after it.
 * - Identity card is unique per user; pipelines are immutable after creation.
 * - Every new row uses the standard pipeline. Tags are optional labels and never change the pipeline.
 */

/* ------------------------------------------------------------------ */
/* Pipeline definitions (DB-held config, lazily seeded from code)      */
/* ------------------------------------------------------------------ */

/**
 * Older databases store a `humanUsual` flag on some sub-tasks. The flag is removed (spec-v2 §14),
 * so keep only the key and the label. Then the API does not return the old flag.
 * The `legacy` flag comes from the code, because stored definitions are older than the flag.
 */
function stripRemovedFields(def: PipelineDef): PipelineDef {
  const legacy = PIPELINES[def.key]?.legacy;
  return {
    ...def,
    ...(legacy ? { legacy } : {}),
    milestones: def.milestones.map((m) => ({
      ...m,
      subtasks: m.subtasks.map((s) => ({ key: s.key, label: s.label })),
    })),
  };
}

export async function loadPipelines(): Promise<Record<PipelineKey, PipelineDef>> {
  const rows = await db.select().from(schema.pipelineDefinition);
  const found = new Map(rows.map((r) => [r.key, stripRemovedFields(r.definition as PipelineDef)]));
  const missing = Object.values(PIPELINES).filter((p) => !found.has(p.key));
  if (missing.length > 0) {
    await db
      .insert(schema.pipelineDefinition)
      .values(missing.map((p) => ({ key: p.key, definition: p })))
      .onConflictDoNothing();
    for (const p of missing) found.set(p.key, p);
  }
  return Object.fromEntries(found) as Record<PipelineKey, PipelineDef>;
}

/* ------------------------------------------------------------------ */
/* Ref normalization                                                   */
/* ------------------------------------------------------------------ */

/** Jira-style refs (`pes-11929` → `PES-11929`) uppercase; PR refs (`repo#123`) keep repo casing. */
export function normalizeRef(ref: string): string {
  const trimmed = ref.trim();
  if (trimmed.includes("#")) return trimmed;
  return trimmed.toUpperCase();
}

/** Kind of a ref. A PR ref (`repo#123`) returns `github_pr`. It is stored in prRefs, not secondaryRefs. */
export function refKind(ref: string): ExternalRef["kind"] | "github_pr" {
  if (ref.includes("#")) return "github_pr";
  if (/^[A-Z][A-Z0-9]*-\d+$/i.test(ref.trim())) return "jira";
  return "other";
}

/* ------------------------------------------------------------------ */
/* Row views                                                           */
/* ------------------------------------------------------------------ */

export type SubtaskView = {
  key: string;
  label: string;
  checked: boolean;
  createdAt: string;
  updatedAt: string;
};

export type MilestoneView = {
  key: string;
  label: string;
  complete: boolean;
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
  subtasks: SubtaskView[];
};

export type RowView = {
  id: string;
  /** Legacy: null on rows created on the single flow. */
  origin: "support" | "product" | null;
  /** Legacy: null on rows created on the single flow. */
  subType: "bug" | "task" | null;
  pipelineKey: PipelineKey;
  pipelineLabel: string;
  tags: RowTag[];
  identityRef: string;
  identityUrl: string | null;
  secondaryRefs: ExternalRef[];
  prRefs: PrRef[];
  currentMilestone: string;
  isComplete: boolean;
  hasLooseEnds: boolean;
  createdAt: string;
  updatedAt: string;
  milestones: MilestoneView[];
};

type RowRecord = typeof schema.ticketRow.$inferSelect;

async function buildViews(userId: string, rows: RowRecord[]): Promise<RowView[]> {
  if (rows.length === 0) return [];
  const pipelines = await loadPipelines();
  const ids = rows.map((r) => r.id);
  const [milestones, subtasks] = await Promise.all([
    db.select().from(schema.milestoneState).where(inArray(schema.milestoneState.rowId, ids)),
    db.select().from(schema.subtaskState).where(inArray(schema.subtaskState.rowId, ids)),
  ]);
  const msByRow = new Map<string, Map<string, (typeof milestones)[number]>>();
  for (const m of milestones) {
    if (!msByRow.has(m.rowId)) msByRow.set(m.rowId, new Map());
    msByRow.get(m.rowId)!.set(m.milestoneKey, m);
  }
  const stByRow = new Map<string, Map<string, (typeof subtasks)[number]>>();
  for (const s of subtasks) {
    if (!stByRow.has(s.rowId)) stByRow.set(s.rowId, new Map());
    stByRow.get(s.rowId)!.set(`${s.milestoneKey}/${s.subtaskKey}`, s);
  }

  return rows.map((row) => {
    const def = pipelines[row.pipelineKey];
    const ms = msByRow.get(row.id) ?? new Map();
    const st = stByRow.get(row.id) ?? new Map();
    let hasLooseEnds = false;
    const milestoneViews: MilestoneView[] = def.milestones.map((mDef: MilestoneDef) => {
      const mState = ms.get(mDef.key);
      const subtaskViews: SubtaskView[] = mDef.subtasks.map((sDef) => {
        const sState = st.get(`${mDef.key}/${sDef.key}`);
        return {
          key: sDef.key,
          label: sDef.label,
          checked: sState?.checked ?? false,
          createdAt: (sState?.createdAt ?? row.createdAt).toISOString(),
          updatedAt: (sState?.updatedAt ?? row.createdAt).toISOString(),
        };
      });
      return {
        key: mDef.key,
        label: mDef.label,
        complete: mState?.complete ?? false,
        isCurrent: mDef.key === row.currentMilestone && !row.isComplete,
        createdAt: (mState?.createdAt ?? row.createdAt).toISOString(),
        updatedAt: (mState?.updatedAt ?? row.createdAt).toISOString(),
        subtasks: subtaskViews,
      };
    });
    if (row.isComplete) {
      hasLooseEnds = milestoneViews.some((m) => m.subtasks.some((s) => !s.checked));
    }
    return {
      id: row.id,
      origin: row.origin,
      subType: row.subType,
      pipelineKey: row.pipelineKey,
      pipelineLabel: def.label,
      tags: normalizeTags(row.tags),
      identityRef: row.identityRef,
      identityUrl: row.identityUrl,
      secondaryRefs: row.secondaryRefs,
      prRefs: row.prRefs,
      currentMilestone: row.currentMilestone,
      isComplete: row.isComplete,
      hasLooseEnds,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      milestones: milestoneViews,
    };
  });
}

export async function listRows(userId: string, limit?: number, offset?: number): Promise<RowView[]> {
  let query = db
    .select()
    .from(schema.ticketRow)
    .where(eq(schema.ticketRow.userId, userId))
    .orderBy(asc(schema.ticketRow.sortOrder), asc(schema.ticketRow.createdAt))
    .$dynamic();
  if (limit !== undefined) query = query.limit(limit);
  if (offset !== undefined) query = query.offset(offset);
  const rows = await query;
  return buildViews(userId, rows);
}

/** Find a row by its identity ref, or fall back to its secondary refs and PR refs. */
export async function findRowByRef(userId: string, ref: string): Promise<RowRecord | null> {
  const norm = normalizeRef(ref);
  const byIdentity = await db
    .select()
    .from(schema.ticketRow)
    .where(and(eq(schema.ticketRow.userId, userId), eq(schema.ticketRow.identityRef, norm)));
  if (byIdentity.length > 0) return byIdentity[0];
  const all = await db
    .select()
    .from(schema.ticketRow)
    .where(eq(schema.ticketRow.userId, userId));
  return (
    all.find(
      (r) =>
        r.secondaryRefs.some((s) => normalizeRef(s.ref) === norm) ||
        r.prRefs.some((p) => normalizeRef(p.ref) === norm),
    ) ?? null
  );
}

export async function getRowView(userId: string, ref: string): Promise<RowView | null> {
  const row = await findRowByRef(userId, ref);
  if (!row) return null;
  const views = await buildViews(userId, [row]);
  return views[0];
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export class EngineError extends Error {
  constructor(
    message: string,
    public status: number = 400,
  ) {
    super(message);
  }
}

export type CreateRowInput = {
  identityRef: string;
  /** Optional labels. Duplicates and unknown values are dropped. */
  tags?: RowTag[];
  /**
   * Deprecated: older clients send it. If `tags` is absent, the origin becomes a tag
   * (product to feature, support to support). The row still uses the standard pipeline.
   */
  origin?: "support" | "product" | null;
  secondaryRefs?: { ref: string; url?: string }[];
  identityUrl?: string;
};

export async function createRow(userId: string, input: CreateRowInput): Promise<RowView> {
  const pipelines = await loadPipelines();
  // Every new row uses the one standard pipeline. Older pipelines stay only for older rows.
  const pipelineKey = NEW_ROW_PIPELINE;
  const def = pipelines[pipelineKey];
  if (!def) throw new EngineError(`Unknown pipeline: ${pipelineKey}`, 500);
  const legacyTag = tagForOrigin(input.origin);
  const tags = normalizeTags(input.tags ?? (legacyTag ? [legacyTag] : []));
  const identityRef = normalizeRef(input.identityRef);
  if (!identityRef) throw new EngineError("identityRef is required");

  // PR refs go to their own list. Other refs go to the secondary pills.
  const allRefs = (input.secondaryRefs ?? []).map((r) => ({
    kind: refKind(r.ref),
    ref: normalizeRef(r.ref),
    ...(r.url ? { url: r.url } : {}),
  }));
  const prRefs: PrRef[] = allRefs
    .filter((r) => r.kind === "github_pr")
    .map((r) => ({ ref: r.ref, ...(r.url ? { url: r.url } : {}) }));
  const secondaryRefs = allRefs.filter((r): r is ExternalRef => r.kind !== "github_pr");

  const rowId = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: schema.ticketRow.id })
      .from(schema.ticketRow)
      .where(
        and(eq(schema.ticketRow.userId, userId), eq(schema.ticketRow.identityRef, identityRef)),
      );
    if (existing.length > 0) {
      throw new EngineError(`A row for ${identityRef} already exists`, 409);
    }
    const existingRows = await tx
      .select({ sortOrder: schema.ticketRow.sortOrder })
      .from(schema.ticketRow)
      .where(eq(schema.ticketRow.userId, userId));
    const nextSortOrder = existingRows.length > 0
      ? Math.max(...existingRows.map((r) => r.sortOrder)) + 1
      : 0;

    const [row] = await tx
      .insert(schema.ticketRow)
      .values({
        userId,
        origin: null,
        subType: null,
        pipelineKey,
        tags,
        identityRef,
        identityUrl: input.identityUrl ?? null,
        secondaryRefs,
        prRefs,
        currentMilestone: def.milestones[0].key,
        sortOrder: nextSortOrder,
      })
      .returning({ id: schema.ticketRow.id });
    // Materialize all milestone/sub-task states up front so ticks are pure updates.
    await tx.insert(schema.milestoneState).values(
      def.milestones.map((m) => ({ rowId: row.id, milestoneKey: m.key })),
    );
    await tx.insert(schema.subtaskState).values(
      def.milestones.flatMap((m) =>
        m.subtasks.map((s) => ({ rowId: row.id, milestoneKey: m.key, subtaskKey: s.key })),
      ),
    );
    return row.id;
  });

  const [view] = await buildViews(userId, [
    (await db.select().from(schema.ticketRow).where(eq(schema.ticketRow.id, rowId)))[0],
  ]);
  return view;
}

/** Recompute milestone completion + bar position after a sub-task check. */
async function recomputeAfterCheck(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  row: RowRecord,
  def: PipelineDef,
) {
  const allSubtasks = await tx
    .select()
    .from(schema.subtaskState)
    .where(eq(schema.subtaskState.rowId, row.id));

  const subtaskMap = new Map(
    allSubtasks.map((s) => [`${s.milestoneKey}/${s.subtaskKey}`, s.checked])
  );

  // Evaluate completion for all milestones
  for (const mDef of def.milestones) {
    const allChecked = mDef.subtasks.every((s) => subtaskMap.get(`${mDef.key}/${s.key}`));
    if (allChecked) {
      await tx
        .update(schema.milestoneState)
        .set({ complete: true, updatedAt: new Date() })
        .where(
          and(
            eq(schema.milestoneState.rowId, row.id),
            eq(schema.milestoneState.milestoneKey, mDef.key),
            eq(schema.milestoneState.complete, false),
          ),
        );
    }
  }

  const milestones = await tx
    .select()
    .from(schema.milestoneState)
    .where(eq(schema.milestoneState.rowId, row.id));
  const byKey = new Map(milestones.map((m) => [m.milestoneKey, m]));
  const firstIncomplete = def.milestones.find((m) => !byKey.get(m.key)?.complete);
  const isComplete = !firstIncomplete;

  // The time in stage starts when the row enters a milestone. Stamp the new milestone now,
  // so its updatedAt is the entry time. Ticks inside a milestone do not change it.
  if (firstIncomplete && firstIncomplete.key !== row.currentMilestone) {
    await tx
      .update(schema.milestoneState)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(schema.milestoneState.rowId, row.id),
          eq(schema.milestoneState.milestoneKey, firstIncomplete.key),
        ),
      );
  }

  await tx
    .update(schema.ticketRow)
    .set({
      currentMilestone: firstIncomplete?.key ?? def.milestones[def.milestones.length - 1].key,
      isComplete,
      updatedAt: new Date(),
    })
    .where(eq(schema.ticketRow.id, row.id));
}

export async function setSubtask(
  userId: string,
  ref: string,
  milestoneKey: string,
  subtaskKey: string,
  checked: boolean,
): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  const pipelines = await loadPipelines();
  const def = pipelines[row.pipelineKey];
  const mDef = def.milestones.find((m) => m.key === milestoneKey);
  if (!mDef) throw new EngineError(`Unknown milestone ${milestoneKey} for ${row.pipelineKey}`);
  if (!mDef.subtasks.some((s) => s.key === subtaskKey)) {
    throw new EngineError(`Unknown sub-task ${subtaskKey} in milestone ${milestoneKey}`);
  }

  await db.transaction(async (tx) => {
    const currentSubtask = await tx
      .select()
      .from(schema.subtaskState)
      .where(
        and(
          eq(schema.subtaskState.rowId, row.id),
          eq(schema.subtaskState.milestoneKey, milestoneKey),
          eq(schema.subtaskState.subtaskKey, subtaskKey),
        ),
      );
    if (currentSubtask.length === 0) throw new EngineError("Sub-task state missing", 500);

    let stateChanged = currentSubtask[0].checked !== checked;

    // Set target subtask only if changed
    if (stateChanged) {
      await tx
        .update(schema.subtaskState)
        .set({ checked, updatedAt: new Date() })
        .where(
          and(
            eq(schema.subtaskState.rowId, row.id),
            eq(schema.subtaskState.milestoneKey, milestoneKey),
            eq(schema.subtaskState.subtaskKey, subtaskKey),
          ),
        );
    }

    // Dynamic cascade: when a subtask is checked, auto-check all preceding subtasks
    if (checked) {
      const targetMIdx = def.milestones.findIndex((m) => m.key === milestoneKey);
      if (targetMIdx !== -1) {
        // 1. All subtasks in previous milestones (to complete preceding milestones)
        for (let m = 0; m < targetMIdx; m++) {
          const prevM = def.milestones[m];
          for (const s of prevM.subtasks) {
            const res = await tx
              .update(schema.subtaskState)
              .set({ checked: true, updatedAt: new Date() })
              .where(
                and(
                  eq(schema.subtaskState.rowId, row.id),
                  eq(schema.subtaskState.milestoneKey, prevM.key),
                  eq(schema.subtaskState.subtaskKey, s.key),
                  eq(schema.subtaskState.checked, false),
                ),
              )
              .returning();
            if (res.length > 0) stateChanged = true;
          }
        }

        // 2. All earlier subtasks in the target milestone
        const targetSIdx = mDef.subtasks.findIndex((s) => s.key === subtaskKey);
        if (targetSIdx > 0) {
          for (let s = 0; s < targetSIdx; s++) {
            const prevS = mDef.subtasks[s];
            const res = await tx
              .update(schema.subtaskState)
              .set({ checked: true, updatedAt: new Date() })
              .where(
                and(
                  eq(schema.subtaskState.rowId, row.id),
                  eq(schema.subtaskState.milestoneKey, milestoneKey),
                  eq(schema.subtaskState.subtaskKey, prevS.key),
                  eq(schema.subtaskState.checked, false),
                ),
              )
              .returning();
            if (res.length > 0) stateChanged = true;
          }
        }
      }
    }

    if (stateChanged) {
      await recomputeAfterCheck(tx, row, def);
    }
  });

  return (await getRowView(userId, row.identityRef))!;
}

/**
 * Bulk-check all unchecked sub-tasks of a milestone in a single transaction,
 * then recompute milestone + row completion. Avoids the race condition that
 * occurs when individual setSubtask calls are fired in parallel.
 */
export async function bulkSetSubtasks(
  userId: string,
  ref: string,
  milestoneKey: string,
  checked: boolean,
): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  const pipelines = await loadPipelines();
  const def = pipelines[row.pipelineKey];
  const mDef = def.milestones.find((m) => m.key === milestoneKey);
  if (!mDef) throw new EngineError(`Unknown milestone ${milestoneKey} for ${row.pipelineKey}`);

  await db.transaction(async (tx) => {
    const res = await tx
      .update(schema.subtaskState)
      .set({ checked, updatedAt: new Date() })
      .where(
        and(
          eq(schema.subtaskState.rowId, row.id),
          eq(schema.subtaskState.milestoneKey, milestoneKey),
          eq(schema.subtaskState.checked, !checked),
        ),
      )
      .returning();
    if (res.length > 0) {
      await recomputeAfterCheck(tx, row, def);
    }
  });

  return (await getRowView(userId, row.identityRef))!;
}

/**
 * Mark a row as complete by ticking all milestones & subtasks.
 */
export async function completeRow(userId: string, ref: string): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  const pipelines = await loadPipelines();
  const def = pipelines[row.pipelineKey];

  await db.transaction(async (tx) => {
    await tx
      .update(schema.subtaskState)
      .set({ checked: true, updatedAt: new Date() })
      .where(eq(schema.subtaskState.rowId, row.id));
    await tx
      .update(schema.milestoneState)
      .set({ complete: true, updatedAt: new Date() })
      .where(eq(schema.milestoneState.rowId, row.id));
    const lastMilestone = def.milestones[def.milestones.length - 1].key;
    await tx
      .update(schema.ticketRow)
      .set({ currentMilestone: lastMilestone, isComplete: true, updatedAt: new Date() })
      .where(eq(schema.ticketRow.id, row.id));
  });

  return (await getRowView(userId, row.identityRef))!;
}

/**
 * Mark a row as "Won't fix": does not check remaining sub-tasks, but marks the row as complete so it is hidden like a completed row.
 */
export async function wontFixRow(userId: string, ref: string): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);

  await db
    .update(schema.ticketRow)
    .set({ isComplete: true, updatedAt: new Date() })
    .where(eq(schema.ticketRow.id, row.id));

  return (await getRowView(userId, row.identityRef))!;
}

/**
 * Regression: uncheck a milestone → it and every milestone after it are fully
 * cleared (sub-tasks and completion), and the bar returns to that milestone.
 */
export async function regressToMilestone(
  userId: string,
  ref: string,
  milestoneKey: string,
): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  const pipelines = await loadPipelines();
  const def = pipelines[row.pipelineKey];
  const idx = def.milestones.findIndex((m) => m.key === milestoneKey);
  if (idx === -1) throw new EngineError(`Unknown milestone ${milestoneKey}`);
  const clearedKeys = def.milestones.slice(idx).map((m) => m.key);

  await db.transaction(async (tx) => {
    await tx
      .update(schema.subtaskState)
      .set({ checked: false, updatedAt: new Date() })
      .where(
        and(
          eq(schema.subtaskState.rowId, row.id),
          inArray(schema.subtaskState.milestoneKey, clearedKeys),
        ),
      );
    await tx
      .update(schema.milestoneState)
      .set({ complete: false, updatedAt: new Date() })
      .where(
        and(
          eq(schema.milestoneState.rowId, row.id),
          inArray(schema.milestoneState.milestoneKey, clearedKeys),
        ),
      );
    await tx
      .update(schema.ticketRow)
      .set({ currentMilestone: milestoneKey, isComplete: false, updatedAt: new Date() })
      .where(eq(schema.ticketRow.id, row.id));
  });

  return (await getRowView(userId, row.identityRef))!;
}

/**
 * Add or remove a ref. A PR ref (`repo#123`) changes prRefs. Other refs change secondaryRefs.
 * Identity ref is immutable.
 */
export async function updateSecondaryRefs(
  userId: string,
  ref: string,
  action: "add" | "remove",
  target: { ref: string; url?: string },
): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  const norm = normalizeRef(target.ref);
  const kind = refKind(norm);
  if (action === "add" && norm === row.identityRef) {
    throw new EngineError("That ref is the row's identity card");
  }

  if (kind === "github_pr") {
    // Each PR is its own entry. Adding one keeps the others.
    let prRefs = row.prRefs.filter((p) => normalizeRef(p.ref) !== norm);
    if (action === "add") {
      prRefs = [...prRefs, { ref: norm, ...(target.url ? { url: target.url } : {}) }];
    }
    await db
      .update(schema.ticketRow)
      .set({ prRefs, updatedAt: new Date() })
      .where(eq(schema.ticketRow.id, row.id));
  } else {
    let refs = row.secondaryRefs.filter((r) => normalizeRef(r.ref) !== norm);
    if (action === "add") {
      refs = [...refs, { kind, ref: norm, ...(target.url ? { url: target.url } : {}) }];
    }
    await db
      .update(schema.ticketRow)
      .set({ secondaryRefs: refs, updatedAt: new Date() })
      .where(eq(schema.ticketRow.id, row.id));
  }
  return (await getRowView(userId, row.identityRef))!;
}

/** Replace the tags of a row. Tags are labels only, so the progress does not change. */
export async function setRowTags(userId: string, ref: string, tags: RowTag[]): Promise<RowView> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  await db
    .update(schema.ticketRow)
    .set({ tags: normalizeTags(tags), updatedAt: new Date() })
    .where(eq(schema.ticketRow.id, row.id));
  return (await getRowView(userId, row.identityRef))!;
}

export async function deleteRow(userId: string, ref: string): Promise<void> {
  const row = await findRowByRef(userId, ref);
  if (!row) throw new EngineError(`No row found for ${ref}`, 404);
  await db.delete(schema.ticketRow).where(eq(schema.ticketRow.id, row.id));
}
