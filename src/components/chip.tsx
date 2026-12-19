import type { ReactNode } from "react";
import { TAG_LABELS, type RowTag } from "@/lib/tags";

/**
 * A small rounded pill. The pastel tones are solid with dark text, as in the reference design.
 * They keep the same look in every theme. `ghost` is a quiet pill for low-priority facts.
 * `accent` is the lime pill of the theme.
 */
export type ChipTone =
  | "pink"
  | "yellow"
  | "mint"
  | "aqua"
  | "salmon"
  | "orange"
  | "red"
  | "slate"
  | "khaki"
  | "lilac"
  | "sky"
  | "lime"
  | "ghost"
  | "accent";

/** The Tailwind classes of each tone. Toggle buttons use them for the "on" state. */
export const CHIP_TONE_CLASS: Record<ChipTone, string> = {
  pink: "bg-chip-pink text-chip-ink",
  yellow: "bg-chip-yellow text-chip-ink",
  mint: "bg-chip-mint text-chip-ink",
  aqua: "bg-chip-aqua text-chip-ink",
  salmon: "bg-chip-salmon text-chip-ink",
  orange: "bg-chip-orange text-chip-ink",
  red: "bg-chip-red text-chip-ink",
  slate: "bg-chip-slate text-chip-ink",
  khaki: "bg-chip-khaki text-chip-ink",
  lilac: "bg-chip-lilac text-chip-ink",
  sky: "bg-chip-sky text-chip-ink",
  lime: "bg-chip-lime text-chip-ink",
  ghost: "bg-surface-3 text-ink-muted",
  accent: "bg-accent text-accent-ink",
};

export function Chip({
  tone = "slate",
  icon,
  title,
  className = "",
  children,
}: {
  tone?: ChipTone;
  icon?: ReactNode;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={`inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium leading-none whitespace-nowrap ${CHIP_TONE_CLASS[tone]} ${className}`}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/**
 * The look of each tag, used by the card pills, the dot in the sidebar, the Board filter and Analytics.
 * `color` is the CSS colour for charts.
 */
export const TAG_STYLE: Record<RowTag, { label: string; tone: ChipTone; dot: string; color: string }> = {
  feature: { label: TAG_LABELS.feature, tone: "lilac", dot: "bg-product", color: "var(--product)" },
  support: { label: TAG_LABELS.support, tone: "yellow", dot: "bg-support", color: "var(--support)" },
  bau: { label: TAG_LABELS.bau, tone: "aqua", dot: "bg-support-light", color: "var(--support-light)" },
};

/** One pill for each tag of a row. A row with no tag shows nothing. */
export function TagChips({ tags }: { tags: readonly RowTag[] }) {
  return (
    <>
      {tags.map((t) => (
        <Chip key={t} tone={TAG_STYLE[t].tone}>
          {TAG_STYLE[t].label}
        </Chip>
      ))}
    </>
  );
}
