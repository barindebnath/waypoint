"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, RequestError, type EnrichedRowView } from "@/lib/client-api";
import { normalizeTags, ROW_TAGS, type RowTag } from "@/lib/tags";
import { RowFooter, RowLinks, RowProgress } from "./row-card";
import { Chip, CHIP_TONE_CLASS, TAG_STYLE, TagChips } from "./chip";
import { AlertIcon, CheckCircleIcon, ChevronRightIcon, ClockIcon, CloseIcon } from "./icons";
import { JiraStatusBadge } from "./status-badge";
import { PrBlock, usePreview } from "./pr-block";

/**
 * Compact, read-only card for the Board view.
 *
 * The card has no actions of its own. A click on the card opens a modal with the full,
 * editable row. The modal holds the milestones, the linked work and the row actions.
 *
 * The title, the issue type and the PR details come from the preview endpoint.
 * The app does not store them; React Query keeps them in memory for 10 minutes.
 */

function fmtAge(isoString: string): string {
  const ms = Date.now() - new Date(isoString).getTime();
  if (ms < 0 || isNaN(ms)) return "just now";
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "<1m";
}

/**
 * True when Jira reports no investment category on the identity card of an open row.
 * AutoTempo reads the Tempo account from that field, so the Board highlights the card.
 * An unknown value is not a highlight: a PR identity, no preview yet, or a preview older than the field.
 */
function useMissingInvestmentCategory(row: EnrichedRowView): boolean {
  const { data } = usePreview(row.identityRef);
  if (row.isComplete || row.identityRef.includes("#")) return false;
  return data?.investmentCategory === null;
}

const MISSING_CATEGORY_HINT = "The Jira card has no investment category. AutoTempo uses that field to choose the Tempo account.";

/**
 * `preview`: a static card (landing page). It does not open the modal and it is not focusable,
 * because the modal edits real data.
 */
export function BoardCard({ row, preview = false }: { row: EnrichedRowView; preview?: boolean }) {
  const [open, setOpen] = useState(false);
  const missingCategory = useMissingInvestmentCategory(row);

  const current = row.milestones.find((m) => m.isCurrent);
  const checked = current?.subtasks.filter((s) => s.checked).length ?? 0;
  const total = current?.subtasks.length ?? 0;
  const next = current?.subtasks.find((s) => !s.checked);

  // A click on a link or a button inside the card does its own job. A click anywhere else opens the modal.
  // React sends clicks from the modal portal up to this card too, so ignore targets outside the card element.
  const onCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (preview) return;
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target) || target.closest("a, button")) return;
    setOpen(true);
  };
  const onCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (preview || e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div
      tabIndex={preview ? undefined : 0}
      aria-haspopup={preview ? undefined : "dialog"}
      aria-label={preview ? undefined : `Open ${row.identityRef}`}
      onClick={onCardClick}
      onKeyDown={onCardKeyDown}
      className={`rounded-card bg-card p-3.5 shadow-card transition-[transform,box-shadow,opacity] ${
        missingCategory ? "ring-2 ring-warn/70" : "ring-1 ring-edge/70"
      } ${
        preview ? "" : "cursor-pointer"
      } ${row.isComplete ? "opacity-70" : ""}`}
    >
      <CardSummary row={row} missingCategory={missingCategory} />

      {/* Progress inside the current milestone */}
      {current && (
        <div className="mt-3.5">
          {/* One dash for each sub-task. The column already shows the milestone, so the dashes have no label. */}
          <div
            className="flex gap-1"
            role="img"
            aria-label={`${current.label}: ${checked} of ${total} sub-tasks done`}
            title={`${current.label}: ${checked}/${total}`}
          >
            {current.subtasks.map((s, i) => (
              <span
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors ${s.checked ? "bg-accent" : "bg-ink/10"}`}
              />
            ))}
          </div>
          {next && (
            <div className="mt-2 flex items-center gap-1 truncate text-[11.5px] text-ink-muted" title={next.label}>
              <ChevronRightIcon className="h-3 w-3 shrink-0 text-ink-faint" />
              <span className="truncate">{next.label}</span>
            </div>
          )}
        </div>
      )}

      {/* Done-section status */}
      {row.isComplete && (
        <div className="mt-3">
          <Chip tone={row.hasLooseEnds ? "orange" : "mint"} icon={<CheckCircleIcon className="h-3.5 w-3.5" />}>
            {row.hasLooseEnds ? "won't fix / loose ends" : "complete"}
          </Chip>
        </div>
      )}

      {/* Time in stage and card age */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-edge/60 pt-3 text-[11.5px] text-ink-faint">
        <span
          className="flex items-center gap-1.5"
          title={`Card age: ${fmtAge(row.createdAt)}`}
        >
          <ClockIcon className="h-3.5 w-3.5" />
          {current ? `${fmtAge(current.updatedAt || current.createdAt)} in stage` : `age ${fmtAge(row.createdAt)}`}
        </span>
        {current && <span title="Card age">age {fmtAge(row.createdAt)}</span>}
      </div>

      {open && <CardModal row={row} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Key, Jira status, title, issue type and linked PRs, as the card shows them. */
function CardSummary({ row, missingCategory }: { row: EnrichedRowView; missingCategory: boolean }) {
  const { data: identity } = usePreview(row.identityRef);
  const prs = row.prRefs;
  const hasChips = row.tags.length > 0 || Boolean(identity?.issueType) || missingCategory;

  return (
    <>
      {/* Key + Jira status */}
      <div className="flex items-center justify-between gap-2">
        {row.identityResolvedUrl ? (
          <a
            href={row.identityResolvedUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="max-w-[65%] shrink-0 truncate font-mono text-[12.5px] font-semibold text-ink hover:underline"
          >
            {row.identityRef}
          </a>
        ) : (
          <span className="max-w-[65%] shrink-0 truncate font-mono text-[12.5px] font-semibold text-ink">{row.identityRef}</span>
        )}
        {row.jiraStatus && (
          <span className="min-w-0">
            <JiraStatusBadge statusName={row.jiraStatus.statusName} statusCategory={row.jiraStatus.statusCategory} />
          </span>
        )}
      </div>

      {/* Title from Jira (or from GitHub, if the identity is a PR) */}
      {identity?.title && (
        <p className="mt-2 line-clamp-2 text-[14px] font-medium leading-snug text-ink" title={identity.title}>
          {identity.title}
        </p>
      )}

      {/* The tags, the issue type from Jira, and the warning for an empty investment category */}
      {hasChips && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <TagChips tags={row.tags} />
          {identity?.issueType && <Chip tone="ghost">{identity.issueType}</Chip>}
          {missingCategory && (
            <Chip tone="orange" icon={<AlertIcon className="h-3.5 w-3.5" />} title={MISSING_CATEGORY_HINT}>
              No investment category
            </Chip>
          )}
        </div>
      )}

      {/* Linked PRs */}
      {prs.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {prs.map((r) => (
            <PrBlock key={r.ref} pr={r} />
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The modal header holds the identity only: the key, the status chips, the title and the ages.
 * The linked work sits in the side panel, and the row actions sit in the footer.
 */
function ModalHeader({ row, onClose }: { row: EnrichedRowView; onClose: () => void }) {
  const { data: identity } = usePreview(row.identityRef);
  const missingCategory = useMissingInvestmentCategory(row);
  const current = row.milestones.find((m) => m.isCurrent);

  return (
    <header className="relative flex flex-col gap-3 border-b border-edge p-5 pr-16 sm:p-6 sm:pr-20">
      <div className="flex flex-wrap items-center gap-2">
        {row.identityResolvedUrl ? (
          <a
            href={row.identityResolvedUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="font-mono text-[14px] font-semibold text-ink hover:underline"
          >
            {row.identityRef}
          </a>
        ) : (
          <span className="font-mono text-[14px] font-semibold text-ink">{row.identityRef}</span>
        )}
        {row.jiraStatus && (
          <JiraStatusBadge statusName={row.jiraStatus.statusName} statusCategory={row.jiraStatus.statusCategory} />
        )}
        {identity?.issueType && <Chip tone="ghost">{identity.issueType}</Chip>}
        {row.pipelineKey !== "standard" && (
          <Chip tone="ghost" title="This card started before the single flow. It keeps its first flow.">
            {row.pipelineLabel} flow
          </Chip>
        )}
      </div>
      {identity?.title && (
        <h2 className="text-[22px] font-semibold leading-snug tracking-tight text-ink">{identity.title}</h2>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-faint">
        <span className="flex items-center gap-1.5" title={new Date(row.createdAt).toLocaleDateString()}>
          <ClockIcon className="h-3.5 w-3.5" />
          age {fmtAge(row.createdAt)}
        </span>
        {current && !row.isComplete && (
          <span>
            {fmtAge(current.updatedAt || current.createdAt)} in <span className="font-medium text-accent-fg">{current.label}</span>
          </span>
        )}
      </div>
      <TagEditor row={row} />
      {missingCategory && (
        <p className="flex items-start gap-2 rounded-xl bg-warn/10 px-3.5 py-2.5 text-[12.5px] leading-snug text-warn">
          <AlertIcon className="mt-px h-4 w-4 shrink-0" />
          <span>{MISSING_CATEGORY_HINT} Add the category in Jira, then sync.</span>
        </p>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink sm:right-6 sm:top-6"
      >
        <CloseIcon className="h-[18px] w-[18px]" />
      </button>
    </header>
  );
}

/**
 * Toggle pills for the optional tags. A click saves the new set at once.
 * Tags are labels only: a change does not move the bar or change the flow.
 */
function TagEditor({ row }: { row: EnrichedRowView }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const tagsMut = useMutation({
    mutationFn: (tags: RowTag[]) => api.setTags(row.identityRef, tags),
    onSuccess: (res) => {
      setError(null);
      // Put the saved row in the cache at once, so the pills do not go back to the old set before the refetch.
      qc.setQueryData<{ rows: EnrichedRowView[] }>(["rows"], (old) =>
        old ? { ...old, rows: old.rows.map((r) => (r.id === res.row.id ? res.row : r)) } : old,
      );
    },
    onError: (e) => setError(e instanceof RequestError ? e.message : "Could not save the tags"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["rows"] }),
  });
  // While a save runs, show the requested set.
  const shown = tagsMut.isPending && tagsMut.variables ? tagsMut.variables : row.tags;

  return (
    <div role="group" aria-label="Tags" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[12.5px] text-ink-faint">Tags</span>
      {ROW_TAGS.map((t) => {
        const on = shown.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            disabled={tagsMut.isPending}
            onClick={() => tagsMut.mutate(normalizeTags(on ? shown.filter((x) => x !== t) : [...shown, t]))}
            className={`h-7 rounded-full px-3 text-[12px] font-medium transition-colors disabled:cursor-wait ${
              on ? CHIP_TONE_CLASS[TAG_STYLE[t].tone] : "bg-surface-2 text-ink-muted ring-1 ring-edge hover:bg-surface-3 hover:text-ink"
            }`}
          >
            {TAG_STYLE[t].label}
          </button>
        );
      })}
      {error && (
        <span role="alert" className="text-[12px] text-danger">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * The full, editable row in a modal dialog. The body has two parts: the milestones on the left,
 * and the linked work in a side panel on the right. The actions stay in a footer at the bottom.
 * The native <dialog> traps the focus and closes on Escape. A click on the backdrop also closes it.
 * The portal puts the dialog outside the card, so the card hover styles do not apply inside it.
 */
function CardModal({ row, onClose }: { row: EnrichedRowView; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [showPrInput, setShowPrInput] = useState(false);

  // No cleanup: a close() here sends a "close" event, and Strict Mode would then close the modal at once.
  // On unmount, React removes the <dialog>, and that also removes it from the top layer.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // showModal() focuses the first button (Close), and the browser then shows a focus ring on it.
    // Focus the dialog itself instead. Tab still moves to the first control.
    dialog.focus();
  }, []);

  return createPortal(
    <dialog
      ref={ref}
      aria-label={row.identityRef}
      tabIndex={-1}
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop has the dialog itself as the target.
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto w-[min(1180px,calc(100vw-1.5rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-panel border border-edge bg-bg p-0 text-ink shadow-pop outline-none"
    >
      <ModalHeader row={row} onClose={onClose} />
      <div className="grid md:grid-cols-[minmax(0,1fr)_320px]">
        <div className="p-5 sm:p-6">
          <RowProgress row={row} />
        </div>
        <aside className="border-t border-edge bg-surface p-5 sm:p-6 md:border-l md:border-t-0">
          <RowLinks row={row} showPrInput={showPrInput} setShowPrInput={setShowPrInput} />
        </aside>
      </div>
      <RowFooter row={row} />
    </dialog>,
    document.body,
  );
}
