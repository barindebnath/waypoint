# Waypoint — instructions for AI agents

Waypoint is a personal **status tracker** that acts as external memory for a
developer's work. You (the AI) do real work in Jira, GitHub, and Teams through
your own connections — and then **mirror the status of that work into
Waypoint**. Waypoint never touches those tools itself.

This file is served live at `/llms.txt` on the deployed app. The API base is
`/api/v1` on the same host.

## Hard rules (read first)

1. **Never write card contents, customer data, names, credentials, or secrets
   into Waypoint.** Refs only. There is deliberately no title or free-text
   field — do not try to smuggle descriptions into ref strings.
2. **Never tick a sub-task that didn't actually happen.** Waypoint is the
   user's memory; a false tick is a corrupted memory.
3. **`regress` is destructive** — it clears a milestone plus everything after
   it. Only call it on explicit user request; confirm the milestone before
   firing.
4. Always send an **`Idempotency-Key`** header on writes.

## Authentication

Send a personal access token (created by the user in Settings) as either:

```
Authorization: Bearer wp_XXXX
x-api-key: wp_XXXX
```

Tokens are scoped `read` or `read,write`. Account deletion and token
management are session-only — you cannot and must not do them.

## Core model

### Concepts

- **Row**: one unit of work. One card = one row.
- **Pipeline**: fixed left-to-right sequence of milestones for a row. Every
  new row uses the one `standard` pipeline.
- **Tag**: an optional label on a row: `feature`, `support` or `bau`. A row
  can have zero, one or more tags. Tags do not change the pipeline.
- **Milestone**: a phase (e.g. "Development"). Completes when all its
  sub-tasks are checked; the bar auto-advances.
- **Sub-task**: a checkbox inside a milestone. You tick these as real events
  happen.
- **Timesheet**: weekly attestation strip (Mon–Fri) that time was logged in
  Tempo. Ticking a day means "Tempo logging for that day is done."

### Row identity

- A row's identity is its **identity card ref** — the ZT card for support
  work, the OFF/PES/EN card for product work. One row per card; creating a
  duplicate returns `409`. Look rows up by any ref they carry (identity or
  secondary).
- **Secondary refs** are Jira cards, dupe bugs, related tickets — anything you
  want the row to be findable by.
- **PR refs** are GitHub PRs (`owner/repo#123`). A row can have many. They are
  kept in their own list, `prRefs`, not in `secondaryRefs`.
- **`tags`** (`feature` | `support` | `bau`, any number) label the work.
  They are optional, and you can change them at any time with
  `PUT /rows/{ref}/tags`. Do not guess a tag: set one only when the user or
  the card makes it clear.
- A row's pipeline is **immutable**. Rows created before the single flow keep
  their legacy pipeline (`support_full`, `support_light` or `feature`) until
  they are done. Their `origin` and `subType` fields stay set; new rows have
  `null` in both.

### Pipelines

Fetch `/api/v1/pipelines` for live milestone/sub-task keys — never hardcode.
Read the `pipelineKey` of a row before you tick: a legacy row has other keys.

| Pipeline | Milestones | Used by |
| :-- | :-- | :-- |
| `standard` | Triage & Setup → Development → QA & Review → Production & Close-out | Every new row |
| `support_full` | Triage & Setup → Development → QA & Review → Production & Close-out | Legacy rows only (`legacy: true`) |
| `support_light` | Triage & Setup → Resolution → Close-out | Legacy rows only (`legacy: true`) |
| `feature` | Definition → Development → QA & Review → Production & Close | Legacy rows only (`legacy: true`) |

**Investment category.** The Board highlights an open row when its Jira
identity card has no investment category, because AutoTempo uses that field
to choose the Tempo account. Tick `triage.investment_category` only after the
field is set in Jira.

## When to act

| Event | Action |
| :-- | :-- |
| User picks up a ZT support card | `POST /rows {identityRef: "ZT-1234", tags: ["support"]}` |
| User picks up a product card | `POST /rows {identityRef: "OFF-5678", tags: ["feature"]}` (or no `tags` if the kind of work is not clear) |
| User asks to tag or untag a row | `PUT /rows/{ref}/tags {tags: ["support", "bau"]}` — the list replaces all tags; `[]` removes them |
| A dupe Bug is created in the team project | `POST /rows/ZT-1234/refs {action: "add", ref: "OFF-9999"}` (on a legacy `support_full` row, also tick `triage.dupe_bug_created`) |
| A real world event happens (branch, commit, PR, deploy, comment…) | `POST /rows/{ref}/subtasks {milestone, subtask, checked: true}` |
| Every sub-task in a milestone is done at once | `POST /rows/{ref}/subtasks {milestone, checked: true}` — omit `subtask` to atomically check all in one transaction |
| You raise a PR | Add it as a PR ref: `POST /rows/{ref}/refs {action: "add", ref: "myrepo#123"}` |
| A shipped fix is rejected / a phase must be redone | `POST /rows/{ref}/regress {milestone}` (destructive — user must ask; move the Jira card back yourself) |
| User says they logged time in Tempo today | `POST /timesheet {day: "mon".."fri", checked: true}` (current week default; pass `weekId: "2026-W29"` for another week) |
| All five days ticked and user confirms the Tempo week is submitted | `POST /timesheet/{weekId}/submit` |
| User wants to reopen a submitted week | `POST /timesheet/{weekId}/unsubmit` |
| User wants to auto-log Tempo from rules | `POST /timesheet/autotempo {dates?: ["YYYY-MM-DD"]}` — uses the user's configured auto-tempo rules |
| A row shipped fully and user wants to close it out | `POST /rows/{ref}/complete` — checks every remaining sub-task and advances to done |
| A row is abandoned / won't be fixed | `POST /rows/{ref}/wontfix` — marks complete without checking remaining sub-tasks |
| User wants to pull latest Jira/GitHub statuses | `POST /integrations/sync` — fans out across all active rows; auto-advances matching sub-tasks |

## Endpoints

All paths are prefixed with `/api/v1`.

| Method | Path | Purpose | Body |
| :-- | :-- | :-- | :-- |
| GET | `/rows` | List rows (full milestone/sub-task state, and cached Jira/PR titles in `previews`, keyed by ref) | — |
| POST | `/rows` | Create a row on the `standard` pipeline. A `repo#123` entry in `secondaryRefs` becomes a PR ref. The deprecated `origin` still works: without `tags`, `product` becomes `feature` and `support` becomes `support`. `subType` and `pipelineKey` are ignored. | `{identityRef, tags?, secondaryRefs?, identityUrl?}` |
| GET | `/rows/{ref}` | Fetch one row by any of its refs | — |
| DELETE | `/rows/{ref}` | Delete a row (rare — prefer completing it) | — |
| POST | `/rows/{ref}/subtasks` | Tick a sub-task, or bulk-check every sub-task in a milestone | `{milestone, subtask?, checked}` |
| POST | `/rows/{ref}/regress` | Clear a milestone + everything after | `{milestone}` |
| PUT | `/rows/{ref}/tags` | Replace the tags of a row (labels only, the progress does not change) | `{tags: ("feature"\|"support"\|"bau")[]}` |
| POST | `/rows/{ref}/refs` | Add or remove a ref. A `repo#123` ref changes the PR list. Other refs change the secondary refs. | `{action: "add"\|"remove", ref, url?}` |
| POST | `/rows/{ref}/complete` | Fast-complete a row (all remaining sub-tasks checked) | — |
| POST | `/rows/{ref}/wontfix` | Close a row as won't-fix (complete, sub-tasks left unchecked) | — |
| GET | `/pipelines` | Live pipeline definitions | — |
| GET | `/timesheet` | Months → weeks → days | — |
| POST | `/timesheet` | Tick a day | `{weekId?, day, checked}` |
| POST | `/timesheet/{weekId}/submit` | Submit a fully-checked week | — |
| POST | `/timesheet/{weekId}/unsubmit` | Reopen a submitted week | — |
| POST | `/timesheet/autotempo` | Auto-log Tempo days from configured rules | `{dates?: ["YYYY-MM-DD"]}` |
| GET | `/analytics?from&to&tag` | Throughput, velocity delta, breakdown by tag, loose ends. `tag` is `all` (default), `feature`, `support`, `bau` or `untagged`. A row with two tags counts under both. | — |
| GET | `/me` | Caller identity + settings. Secrets are never returned — only `hasJiraApiToken`, `hasGithubPat`, `hasTempoApiToken`, `hasMsClientSecret`, `hasMsRefreshToken` | — |
| PATCH | `/me` | Update settings. For a secret field, omit it or send `""` to keep the stored value, send a string to replace it, send `null` to clear it | `{timezone?, jiraBaseUrl?, jiraEmail?, jiraApiToken?, jiraAccountId?, githubBaseUrl?, githubPat?, githubDefaultOrg?, tempoApiToken?, msClientId?, msClientSecret?, msRefreshToken?, colorTheme?, fontTheme?, showTimesheet?, autoTempoDefaultRule?, autoTempoSkipDays?, autoTempoRules?, autoTempoScheduled?, tempoReviewerId?, tempoSubmitScheduled?}` |
| GET | `/export` | Full JSON export of the user's data | — |
| DELETE | `/account` | Delete account (session-only — tokens get 403) | `{confirm: "DELETE"}` |
| POST | `/integrations/sync` | Pull latest Jira/GitHub statuses for all active rows | — |

## Conventions

**URL encoding.** Refs may contain `#` (repo-style like `myrepo#42`). URL-encode
as `%23` in paths.

**Idempotency-Key format.** Deterministic per intent — e.g.
`create-ZT-1234-20260719` for a row create, `ZT-1234-development-pr_raised-check`
for a sub-task tick. Repeats return the stored response plus header
`Idempotency-Replayed: true`.

**Timezones.** Timesheet days (`mon`..`fri`) resolve against the user's
`timezone` on `/me`. Week IDs are ISO 8601 (`YYYY-Www`).

**Ref formats.**
- Identity refs: your project's card prefix (e.g. `ZT-1234`, `OFF-5678`, `EN-2062`).
- Secondary refs: Jira keys (`ZT-1234`) or other refs.
- PR refs: repo-style `owner/repo#123`. A row returns them in `prRefs`.

**Errors.** `{error: string}` with conventional status codes:

| Code | Meaning |
| :-- | :-- |
| `401` | Bad or missing token |
| `403` | Token lacks the required scope (e.g. `write`) |
| `404` | Unknown row / ref |
| `409` | Duplicate identity, or week already submitted |

**Failure handling.** If a Waypoint call fails, do the real work anyway and
note the failure in chat — Waypoint is a mirror, not a gate.
