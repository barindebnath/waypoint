# ●—●—● Waypoint

Personal status tracker and external memory for developers. One row = one unit of work, identified by a card ref (`ZT-4821`, `OFF-5678`), moving through a fixed milestone pipeline with mandatory sub-task checklists — plus a weekly Tempo attestation strip and analytics.

Your AI updates it through the API using a personal access token and the instructions at **[`/llms.txt`](https://waypoint-bd.vercel.app/llms.txt)**. Waypoint stores card **references only** — no card contents, no free-text fields, no leaked customer data.

→ [CONTEXT.md](CONTEXT.md) · [spec-v2.md](spec-v2.md) · [docs/adr/](docs/adr/) · [`/docs`](https://waypoint-bd.vercel.app/docs) · [`/llms.txt`](https://waypoint-bd.vercel.app/llms.txt)

## Stack

Next.js (App Router) · PostgreSQL (Neon) + Drizzle · Better Auth (+ API-key and dashboard plugins) · Tailwind · TanStack Query · Zod · Luxon. See [ADR-0001](docs/adr/0001-nextjs-on-vercel.md).

## Contents

- [Design principles](#design-principles)
- [How it works](#how-it-works)
- [Pipelines](#pipelines)
- [Using with your AI](#using-with-your-ai)
- [API](#api)
- [Local development](#local-development)
- [Deployment](#deployment-neon--vercel)
- [Privacy](#privacy)

---

## Design principles

**Refs, not contents.** There is no title, no description, no free-text field on a row. The identifier is the source of truth; Waypoint holds only its state. Share the app without leaking customer data; your AI can never accidentally write a description that becomes a de-facto second copy of the truth.

**Server computes progress; you report events.** You never decide what "complete" means — you report which sub-tasks happened, and the server auto-advances a milestone when its sub-tasks are all ticked.

**Memory over management.** Waypoint doesn't push cards through Jira, merge PRs, or send Teams messages. You (or your AI) still does the real work in the real tools — you just mirror the status here so nothing falls off your map.

**A false tick is a corrupted memory.** Your AI ticks a sub-task only when the event happened. Any sub-task can be ticked from the UI or the API.

---

## How it works

You do real work in Jira, GitHub, and Teams through your own connections — and then **mirror the status of that work into Waypoint**. Waypoint never touches those tools itself.

### Core concepts

| Concept | Description |
| :-- | :-- |
| **Row** | One unit of work. One row = one card, moving left-to-right through a pipeline. |
| **Card ref** | The identity of a row — e.g. `ZT-1234` (support), `OFF-5678` (product). Refs only, never card contents. |
| **Secondary refs** | Extra pointers on a row: PR links (`myrepo#42`), dupe bugs, related tickets. Lookup works by any ref the row carries. |
| **Milestone** | A phase in the pipeline (e.g. Development, QA & Review). Completes when all its sub-tasks are checked; the bar auto-advances. |
| **Sub-task** | A checkbox inside a milestone. The UI, the API or an AI agent can tick any sub-task. |
| **Timesheet** | A weekly Tempo attestation strip. Ticking a day means "Tempo logging for that day is done." |

---

## Pipelines

Fetch live definitions from [`/api/v1/pipelines`](https://waypoint-bd.vercel.app/api/v1/pipelines). Never hardcode milestone or sub-task keys — they evolve.

```mermaid
flowchart LR
  subgraph SF[support_full]
    T1[Triage & Setup] --> D1[Development] --> Q1[QA & Review] --> P1[Production & Close-out]
  end
  subgraph SL[support_light]
    T2[Triage & Setup] --> R2[Resolution] --> C2[Close-out]
  end
  subgraph FE[feature]
    D3[Definition] --> D4[Development] --> Q3[QA & Review] --> P3[Production & Close]
  end
```

| Pipeline | For | `origin` | `subType` |
| :-- | :-- | :-- | :-- |
| **`support_full`** | Support bugs — fix ships through the full dev → QA → prod flow | `support` | `bug` |
| **`support_light`** | Support tasks (DB queries, data fixes) — no branch / PR / deploy | `support` | `task` |
| **`feature`** | Product work — greenfield features and enhancements | `product` | (n/a) |

A row's pipeline is **immutable**. If work pivots (e.g. a support task grows into a full feature), close the old row honestly and create a new one with the new identity card — optionally carrying the old ref as a secondary ref for provenance.

---

## Using with your AI

1. Go to **Settings** and create a `read,write` personal access token.
2. Point your AI at [`https://waypoint-bd.vercel.app/llms.txt`](https://waypoint-bd.vercel.app/llms.txt) with the token.
3. Your AI reads the live instructions and mirrors work as it happens.

Every write should include an **`Idempotency-Key`** header — Waypoint replays the stored response for repeated keys, so retries are safe.

### Common AI actions

**Pick up a support card (bug):**
> "I just picked up ZT-1234, it's a bug."

```
POST /api/v1/rows
  {identityRef: "ZT-1234", origin: "support", subType: "bug"}
```

Then, once the dupe Bug exists:

```
POST /api/v1/rows/ZT-1234/refs
  {action: "add", ref: "OFF-9999"}
POST /api/v1/rows/ZT-1234/subtasks
  {milestone: "triage", subtask: "dupe_bug_created", checked: true}
```

**Pick up a product card:**
> "Starting work on OFF-5678."

```
POST /api/v1/rows
  {identityRef: "OFF-5678", origin: "product"}
```

**Progress through milestones:**
As you or your AI does real work (raises a PR, tests on staging, etc.) — tick the matching sub-task immediately.

```
POST /api/v1/rows/ZT-1234/subtasks
  {milestone: "development", subtask: "pr_raised", checked: true}
```

**Bulk-check every sub-task in a milestone** (rubber-stamp a milestone that's fully done):

```
POST /api/v1/rows/ZT-1234/subtasks
  {milestone: "triage", checked: true}       # omit `subtask` to atomically check all
```

**Add a PR ref:**
> "I raised a PR: myrepo#42."

```
POST /api/v1/rows/ZT-1234/refs
  {action: "add", ref: "myrepo#42"}
```

**Regress a phase** (fix was rejected — destructive; move the Jira card back yourself in Jira):

```
POST /api/v1/rows/ZT-1234/regress
  {milestone: "qa_review"}   # clears QA & Review + everything after
```

**Log time in Tempo:**
> "I've logged today's time in Tempo."

```
POST /api/v1/timesheet
  {day: "mon", checked: true}         # current week is default
```

**Submit / unsubmit the week:**
> "Week's done, submitted in Tempo."

```
POST /api/v1/timesheet/2026-W29/submit
POST /api/v1/timesheet/2026-W29/unsubmit      # to reopen
```

---

## API

Available under `/api/v1` with `Authorization: Bearer wp_…` (or `x-api-key: wp_…`). Human-readable reference at **[`/docs`](https://waypoint-bd.vercel.app/docs)**; full agent instructions at [AGENTS.md](AGENTS.md) (served live at [`/llms.txt`](https://waypoint-bd.vercel.app/llms.txt)).

### Key endpoints

| Method | Path | Purpose |
| :-- | :-- | :-- |
| GET | `/api/v1/rows` | List all rows with full milestone/sub-task state |
| POST | `/api/v1/rows` | Create a row (`identityRef`, `origin`, optional `subType`, `pipelineKey`, `secondaryRefs`, `identityUrl`) |
| GET | `/api/v1/rows/{ref}` | Fetch one row by any of its refs (URL-encode `#` as `%23`) |
| DELETE | `/api/v1/rows/{ref}` | Delete a row (rare — prefer completing it) |
| POST | `/api/v1/rows/{ref}/subtasks` | Tick a sub-task, or bulk-check every sub-task in a milestone (omit `subtask`) |
| POST | `/api/v1/rows/{ref}/regress` | Roll back a milestone and everything after it |
| POST | `/api/v1/rows/{ref}/refs` | Add or remove a secondary ref (PR, dupe bug, etc.) |
| GET | `/api/v1/pipelines` | Live pipeline definitions |
| GET | `/api/v1/timesheet` | View weekly timesheet |
| POST | `/api/v1/timesheet` | Check a day (`{weekId?, day, checked}`) |
| POST | `/api/v1/timesheet/{weekId}/submit` | Submit a completed week |
| POST | `/api/v1/timesheet/{weekId}/unsubmit` | Reopen a previously submitted week |
| GET | `/api/v1/analytics?from&to` | Throughput, velocity, breakdown, loose ends |
| GET | `/api/v1/me` | Caller identity + settings (timezone, theme, custom base URLs) |
| GET | `/api/v1/export` | Full JSON export of your data |

Errors are `{error: string}` with conventional status codes: `401` bad token, `403` missing scope, `404` unknown ref, `409` duplicate identity / already submitted. Repeated writes with the same `Idempotency-Key` return the stored response plus header `Idempotency-Replayed: true`.

---

## Local development

Prerequisites: Node 20+, pnpm (or npm/yarn), a Postgres database (Neon works out of the box).

```bash
pnpm install
cp .env.example .env.local        # DATABASE_URL, BETTER_AUTH_SECRET, …
pnpm db:push                       # apply Drizzle schema
pnpm dev                           # http://localhost:3000
```

Adjust script names to match your `package.json`. Architecture notes live in [`CONTEXT.md`](CONTEXT.md); decision records in [`docs/adr/`](docs/adr/).

---

## Deployment (Neon + Vercel)

1. **Neon** — create a free project (region: Singapore or nearest you), copy the **pooled** connection string.
2. **Vercel** — *New Project* → import this GitHub repo. Add environment variables:
   | Name | Value |
   | :-- | :-- |
   | `DATABASE_URL` | the Neon pooled connection string |
   | `DATABASE_URL_UNPOOLED` | (optional) Neon's direct connection string — used for migrations; added automatically if you use the Neon↔Vercel integration |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
   | `BETTER_AUTH_API_KEY` | Server-only API key from the Better Auth dashboard project |
   | `BETTER_AUTH_URL` | **canonical browser URL** for the app, e.g. `https://waypoint.example.com` (or your `*.vercel.app` URL when no custom domain is used) |
   | `BETTER_AUTH_TRUSTED_ORIGINS` | (optional) comma-separated additional origins, such as a Vercel preview URL |
   | `CRON_SECRET` | `openssl rand -hex 32` — protects the weekly AutoTempo route at `/api/cron/autotempo`; also set it as a GitHub Actions secret |
3. **Deploy.** Migrations run automatically during the Vercel build (`vercel-build` runs `drizzle-kit migrate` first). Sign up at your URL, then in **Settings**: set your timezone, Jira base URL, GitHub org URL, and create a `read,write` token for your AI.
4. Point your AI at `https://<your-url>/llms.txt` and give it the token.

### Weekly AutoTempo run (GitHub Actions)

`.github/workflows/autotempo.yml` calls `GET /api/cron/autotempo` every Friday at 12:30 UTC (18:00 IST). GitHub Actions cron times are UTC, and GitHub can start a scheduled run late. To change the time, edit the `cron` value in the workflow.

1. Generate a secret: `openssl rand -hex 32`.
2. Set it as `CRON_SECRET` in **Vercel → Project Settings → Environment Variables** for Production, then redeploy. If the variable is not set, the route rejects every call.
3. Set the same value as the `CRON_SECRET` secret in **GitHub → repository Settings → Secrets and variables → Actions**.
4. On the same page, add a `WAYPOINT_URL` variable with the app URL, for example `https://waypoint.example.com`.
5. Each user turns on **Run AutoTempo every Friday** in **Settings**. The run processes only those users.

Each run fills the unfilled days up to that Friday. It deletes the existing Tempo worklogs on those days before it logs new ones.

GitHub turns off scheduled workflows in a public repository after 60 days with no repository activity. If that happens, turn the workflow on again in the **Actions** tab.

To start a run manually, use **Actions → Weekly AutoTempo → Run workflow**, or:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-url>/api/cron/autotempo
```

### Weekly Tempo submit (GitHub Actions)

The `submit` job in `.github/workflows/autotempo.yml` calls `GET /api/cron/tempo-submit`. It starts only after the AutoTempo job succeeds, on the same Friday at 12:30 UTC (18:00 IST). The route submits the Tempo timesheet for the current week (Sunday to Saturday) for each user who opted in. It calls `POST https://api.tempo.io/4/timesheet-approvals/user/{accountId}/submit`.

1. The job uses the same `CRON_SECRET` secret and `WAYPOINT_URL` variable as the AutoTempo job. No new secrets are needed.
2. Each user saves the **Tempo API Token** and **Jira Account ID** in **Settings**. The route uses these values, and no GitHub secret holds them.
3. Each user turns on **Submit my Tempo timesheet every Friday** in **Settings**. A user can add a **Reviewer Account ID**. If it is empty, the route reads the reviewers from Tempo (`GET /4/timesheet-approvals/user/{accountId}/reviewers`) and uses the first one. If Tempo lists none, the route sends no reviewer.

After Tempo accepts the submit, the route also marks the matching Waypoint week as submitted, the same as `POST /api/v1/timesheet/{weekId}/submit`. The answer shows `waypoint.status`: `submitted`, `already_submitted`, or `not_ready` (a day is not checked in Waypoint, so the week stays open). A problem in this step does not fail the run, because Tempo already holds the submit.

If the AutoTempo job fails for any user, the `submit` job does not run for anyone. So a week with a failed fill is never submitted.

The week is the one that holds the most recent Friday. A call to the route on Saturday to Thursday returns the same week, so no call submits a week whose Friday has not come.

Hours that you log after the Friday run are not in the submitted week. If Tempo returns an error for the week (for example, because it is already submitted), the job fails, and the Vercel function logs show the HTTP status.

To start a run manually, use **Actions → Weekly AutoTempo → Run workflow**. This runs both jobs. To start only the submit, use:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-url>/api/cron/tempo-submit
```

To check the week and the reviewer without a submit, add `?dryRun=1` to the URL. The answer shows `reviewer` (`settings`, `tempo` or `none`) and `reviewerCount` for each user.

### Better Auth production configuration

Add the Better Auth dashboard's API key as `BETTER_AUTH_API_KEY` in **Vercel → Project Settings → Environment Variables** for the Production environment, then redeploy. The server-side `dash()` plugin uses this key to authenticate the dashboard connection; do not use a `NEXT_PUBLIC_` variable or commit the key to the repository.

Also set `BETTER_AUTH_URL` in **Vercel → Project Settings → Environment Variables** to the exact `https://` URL people use in their browser. This is especially important after adding a custom domain: do not leave it set to an old `*.vercel.app` deployment URL. Redeploy after changing the value. The app uses Vercel's deployment URL as a fallback, but the explicit canonical URL is required for a custom domain so Better Auth's cookie and CSRF origin checks agree with the browser. If you intentionally sign in through a preview URL, add that exact origin to `BETTER_AUTH_TRUSTED_ORIGINS`, separated with commas when there is more than one.

---

## Privacy

Email + password hash + timezone + reference strings only. Integrations (Jira, GitHub, Outlook, Tempo) use user-configured tokens server-side solely for status syncing and requested Tempo logging. No card titles or ticket contents are stored. No trackers or third-party cookies. Self-serve JSON export and account deletion in Settings.

## License

[MIT](LICENSE)

