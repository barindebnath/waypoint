# Waypoint

A personal status tracker that acts as external memory for a developer's own units of work — where each piece of work stands in a fixed milestone flow, plus a weekly timesheet attestation. It stores references to external cards, never their contents.

## Language

### Work

**Ticket Row**:
One unit of work, shown as a single left-to-right progress bar through its pipeline's milestones.
_Avoid_: ticket, issue, task (overloaded), card (reserved for external cards)

**Tag**:
An optional label on a ticket row — `Feature`, `Support` or `BAU` (business as usual). A row can carry zero, one or more tags, and they can change at any time. Tags never change the pipeline or the Tempo account.
_Avoid_: type, category, origin

**Pipeline**:
The fixed, ordered sequence of milestones a ticket row moves through. Every new row uses the **Standard** pipeline: Triage & Setup → Development → QA & Review → Production & Close-out. Three **legacy pipelines** (Support (full), Support-light, Feature) stay only for rows created before the single flow (2026-12-18).

**Legacy pipeline**:
One of the three pipelines from before the single flow. A row on a legacy pipeline keeps it until the row is done, because a pipeline never changes after creation. New rows never start on one.

**Origin** (legacy):
Where an older ticket row came from — `Support` or `Product`. It chose the pipeline before the single flow. New rows have no origin; the migration gave each older row the matching tag.
_Avoid_: for new work — use **Tag**

**Sub-type** (legacy):
The `Bug` / `Task` label of an older Support row. New rows have none.

**Support-light** (legacy):
The legacy pipeline for support work resolved directly (e.g. a DB query) with no branch/PR/deploy — Triage & Setup → Resolution → Close-out.

**Promotion**:
Converting a recurring support task into an L2 self-serve support endpoint. Modeled as a **new row**; the old row stays as the record of the interim work.
_Avoid_: pipeline switch, upgrade

**Investment category**:
The Jira field on a card that AutoTempo maps to a Tempo account. The Board highlights an open row when Jira reports no investment category on its identity card.

**Milestone**:
A checkpoint within a pipeline. Complete when all its sub-tasks are checked; completion auto-advances the bar.
_Avoid_: stage, phase, primary task

**Sub-task**:
A mandatory checklist item within a milestone.
_Avoid_: subtask item, checklist entry

**External card reference**:
A pointer (e.g. `ZT-4821`, `PES-1032`, `panipuri#4821`) to a card or PR living in an external tool. Waypoint stores the reference only, never the card's contents. A row can carry any number of them.
_Avoid_: integration

**Identity card**:
The one mandatory, per-user-unique card ref that names a row — for example the ZT card for support work, or the OFF/PES card for product work. Rows have no title.
_Avoid_: primary ref, title

**Secondary pill**:
Any additional Jira or other card ref on a row (the dupe PES/OFF card, a pivot back-reference). Optional; may repeat across rows.

**PR ref**:
A GitHub PR linked to a row, written `owner/repo#123`. A row can carry many. Kept apart from secondary pills.
_Avoid_: secondary ref for PRs

**Link template**:
A per-user URL pattern (Jira base URL, GitHub org) that turns a bare reference into a clickable link. Optional; an explicit URL on a ref overrides it.

**Support card**:
The `ZT-xxx` card raised by support. A Support row links it alongside the cloned project card.

**Project card**:
The team's own Jira card (`PES-xxx` / `OFF-xxx`) where the work is tracked externally.

### Lifecycle

**Regression**:
The bar moving backwards — triggered by unchecking a milestone, which clears all sub-tasks and completion of that milestone and every milestone after it. The target milestone is the user's choice; a rejected fix typically regresses to Development.

**Loose end**:
An unchecked sub-task on a row whose final milestone is complete. A row with loose ends stays visible even when completed rows are hidden.

**Pivot**:
Work that turns out to be another kind, for example a support bug that is really a feature. On the Standard pipeline, change the row's tags. A row on a legacy pipeline is closed out and a fresh row starts, sharing an external ref for traceability. A row never changes pipeline after creation.

**Last-touch**:
The history model: each entry keeps `created_at` and only its most recent `updated_at` — no full audit trail.

### Timesheet

**Timesheet Row**:
A weekly self-attestation that time and cards were logged in Tempo. It records that logging happened, not the time itself.

**Submit marker**:
The weekly submit record, unlocked only once all five weekdays are checked; rendered between Friday and the following Monday.
