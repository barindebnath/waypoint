"use client";

import { useState } from "react";
import { Chip, TAG_STYLE } from "@/components/chip";
import type { RowTag } from "@/lib/tags";
import { ShieldCheckIcon, BugIcon, WrenchIcon, SparklesIcon } from "./icons";

/**
 * The landing-page view of the single flow. Every card uses the same four milestones.
 * The tabs show the optional tags: a tag labels the work, and the flow stays the same.
 */

type TagExample = {
  tag: RowTag;
  icon: typeof BugIcon;
  /** The pastel tile of the tab icon. It matches the tag pill on the Board. */
  tile: string;
  summary: string;
  exampleRef: string;
  secondaryRefs: string[];
};

const TAG_EXAMPLES: TagExample[] = [
  {
    tag: "feature",
    icon: SparklesIcon,
    tile: "bg-chip-lilac",
    summary: "New features and enhancements, from the first spec check to the release.",
    exampleRef: "OFF-3490",
    secondaryRefs: ["mobile-app#312"],
  },
  {
    tag: "support",
    icon: BugIcon,
    tile: "bg-chip-yellow",
    summary: "Production bugs and escalations from the support desk, with the fix, the review and the close-out.",
    exampleRef: "ZT-4821",
    secondaryRefs: ["PES-1032", "api-repo#89"],
  },
  {
    tag: "bau",
    icon: WrenchIcon,
    tile: "bg-chip-aqua",
    summary: "Business-as-usual work: maintenance, upgrades and small operational changes.",
    exampleRef: "PES-2210",
    secondaryRefs: ["infra#57"],
  },
];

/** The four milestones of the standard flow, with a short note for each. */
const MILESTONES = [
  { name: "Triage & Setup", desc: "Pick up the card, add the investment category" },
  { name: "Development", desc: "Build, test locally and raise the PR" },
  { name: "QA & Review", desc: "Test on staging and get the PR approved" },
  { name: "Production & Close-out", desc: "Merge, deploy, test on prod and close" },
];

export function FlowShowcase() {
  const [selectedTag, setSelectedTag] = useState<RowTag>("feature");
  const selected = TAG_EXAMPLES.find((p) => p.tag === selectedTag)!;

  return (
    <div className="w-full space-y-3">
      {/* Tag tabs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TAG_EXAMPLES.map((p) => {
          const isSelected = p.tag === selectedTag;
          const TabIcon = p.icon;
          return (
            <button
              key={p.tag}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedTag(p.tag)}
              className={`flex cursor-pointer items-center gap-3 rounded-2xl p-3.5 text-left transition-colors ${
                isSelected ? "bg-surface ring-2 ring-accent" : "bg-bg ring-1 ring-edge hover:bg-surface"
              }`}
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-chip-ink ${p.tile}`}>
                <TabIcon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className={`block text-[13px] font-semibold ${isSelected ? "text-ink" : "text-ink-muted"}`}>
                  {TAG_STYLE[p.tag].label}
                </span>
                <span className="mt-0.5 block truncate font-mono text-[11px] text-ink-faint">tag: {p.tag}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Detail */}
      <div className="space-y-5 rounded-3xl bg-surface p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-serif text-lg font-semibold tracking-tight text-ink">One flow, any tag</h3>
              <Chip tone={TAG_STYLE[selected.tag].tone}>{TAG_STYLE[selected.tag].label}</Chip>
            </div>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-ink-muted">{selected.summary}</p>
          </div>

          {/* Ref pill sample */}
          <div className="flex flex-wrap items-center gap-1.5 self-start font-mono">
            <Chip tone="slate" className="font-mono">{selected.exampleRef}</Chip>
            {selected.secondaryRefs.map((r) => (
              <Chip key={r} tone="ghost" className="font-mono">{r}</Chip>
            ))}
          </div>
        </div>

        {/* Milestone sequence */}
        <div>
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            Sequence Flow ({MILESTONES.length} Milestones)
          </div>

          <div className="flex flex-col gap-2 md:flex-row">
            {MILESTONES.map((m, idx) => (
              <div key={m.name} className="flex flex-1 flex-col justify-between rounded-xl bg-surface-2 p-3.5">
                <div>
                  <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-ink-faint">
                    <span>Stage 0{idx + 1}</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                  </div>
                  <div className="text-[13px] font-semibold leading-snug text-ink">{m.name}</div>
                  <div className="mt-1 text-[12px] leading-snug text-ink-muted">{m.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Security / Privacy Banner */}
        <div className="flex items-start gap-3 rounded-2xl bg-accent-soft p-4 text-[13px] text-ink">
          <ShieldCheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-accent-fg" />
          <div className="leading-relaxed">
            <strong>References Only:</strong> Waypoint holds only ticket pointers (<code className="rounded-md bg-surface/60 px-1.5 py-0.5 font-mono text-[12px]">{selected.exampleRef}</code>). No card titles, no customer PII, and no credentials ever touch the database.
          </div>
        </div>
      </div>
    </div>
  );
}
