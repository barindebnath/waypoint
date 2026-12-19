import type { EnrichedRowView } from "./client-api";

/**
 * The Board columns. The standard pipeline uses the keys triage, development, qa_review and prod_close.
 * Older rows can be on a legacy pipeline with other keys, so a column groups milestone keys by meaning,
 * not by index. Support-light skips QA: its Close-out lands in column 4.
 */
export const COLUMNS: { title: string; keys: string[] }[] = [
  { title: "Triage / Definition", keys: ["triage", "definition"] },
  { title: "Development", keys: ["development", "resolution"] },
  { title: "QA & Review", keys: ["qa_review"] },
  { title: "Production & Close-out", keys: ["prod_close", "closeout"] },
];

export function columnIndex(row: EnrichedRowView): number {
  const idx = COLUMNS.findIndex((c) => c.keys.includes(row.currentMilestone));
  if (idx !== -1) return idx;
  // If a pipeline gets a new milestone key, place it by its position in the pipeline.
  const pos = row.milestones.findIndex((m) => m.key === row.currentMilestone);
  return Math.min(Math.max(pos, 0), COLUMNS.length - 1);
}
