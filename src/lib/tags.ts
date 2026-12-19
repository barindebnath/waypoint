/**
 * Row tags: optional labels on a ticket row. A row can have zero, one or more tags.
 * Tags are only labels. They do not change the pipeline, the milestones or the Tempo account.
 *
 * This module has no server imports, so the browser and the server both use it.
 */

export const ROW_TAGS = ["feature", "support", "bau"] as const;

export type RowTag = (typeof ROW_TAGS)[number];

export const TAG_LABELS: Record<RowTag, string> = {
  feature: "Feature",
  support: "Support",
  bau: "BAU",
};

/** True if the value is one of the known tags. */
export function isRowTag(value: unknown): value is RowTag {
  return typeof value === "string" && (ROW_TAGS as readonly string[]).includes(value);
}

/**
 * Remove duplicates and unknown values, and put the tags in the fixed order of ROW_TAGS.
 * The same set of tags then always has the same stored form.
 */
export function normalizeTags(tags: readonly unknown[] | null | undefined): RowTag[] {
  const set = new Set((tags ?? []).filter(isRowTag));
  return ROW_TAGS.filter((t) => set.has(t));
}

/**
 * The tag for a legacy `origin` value. The API still accepts `origin` from older clients.
 * Product work becomes Feature. Support work becomes Support.
 */
export function tagForOrigin(origin: "support" | "product" | null | undefined): RowTag | null {
  if (origin === "product") return "feature";
  if (origin === "support") return "support";
  return null;
}
