/**
 * Pipeline definitions — the canonical seed data for the pipelines.
 *
 * These are stored in the `pipeline_definition` table (config/data, not code)
 * so milestones/sub-tasks can be edited without a deploy; this module is the
 * typed seed source and single source of truth for fresh databases.
 *
 * Every new row uses the `standard` pipeline (spec-v2 §14, 2026-12-18).
 * The three older pipelines stay only for the rows that started on them:
 * a pipeline never changes after a row is created.
 */

export type SubtaskDef = {
  key: string;
  label: string;
};

export type MilestoneDef = {
  key: string;
  label: string;
  subtasks: SubtaskDef[];
};

export type PipelineDef = {
  key: PipelineKey;
  label: string;
  /** Legacy pipelines only: the origin of the rows that used it. The standard pipeline has none. */
  origin?: "support" | "product";
  /** True for the older pipelines. New rows never start on a legacy pipeline. */
  legacy?: boolean;
  milestones: MilestoneDef[];
};

export type PipelineKey = "standard" | "support_full" | "support_light" | "feature";

/** The pipeline of every new row. */
export const NEW_ROW_PIPELINE: PipelineKey = "standard";

export const PIPELINES: Record<PipelineKey, PipelineDef> = {
  standard: {
    key: "standard",
    label: "Standard",
    milestones: [
      {
        key: "triage",
        label: "Triage & Setup",
        subtasks: [
          { key: "card_picked_up", label: "Pick up card" },
          { key: "investment_category", label: "Add investment category" },
          { key: "acceptance_criteria", label: "Confirm acceptance criteria are present" },
          // The Jira sync ticks this key when the card moves to In Progress.
          { key: "moved_in_progress", label: "Move to In Progress" },
        ],
      },
      {
        key: "development",
        label: "Development",
        subtasks: [
          { key: "change_implemented", label: "Implement change" },
          { key: "tested_locally", label: "Test locally" },
          { key: "branch_created", label: "Create branch" },
          { key: "code_committed", label: "Commit code" },
          { key: "pr_raised", label: "Raise PR" },
          // The Jira sync ticks this key when the card moves to Code Review.
          { key: "card_code_review", label: "Move card to Code Review" },
        ],
      },
      {
        key: "qa_review",
        label: "QA & Review",
        subtasks: [
          { key: "tested_staging", label: "Test on staging" },
          { key: "pr_reviewed", label: "Review and approve PR" },
        ],
      },
      {
        key: "prod_close",
        label: "Production & Close-out",
        subtasks: [
          { key: "merged_main", label: "Merge to main" },
          { key: "deployed_prod", label: "Deploy to prod" },
          { key: "release_announcement", label: "Announce release in Eng Releases" },
          { key: "tested_prod", label: "Test on prod" },
          // The Jira sync ticks this key when the card moves to Done.
          { key: "card_done", label: "Comment on card and move to Done" },
        ],
      },
    ],
  },
  support_full: {
    key: "support_full",
    label: "Support",
    origin: "support",
    legacy: true,
    milestones: [
      {
        key: "triage",
        label: "Triage & Setup",
        subtasks: [
          { key: "zt_picked_up", label: "Pick up ZT" },
          { key: "classified_bug", label: "Classify as Bug" },
          { key: "dupe_bug_created", label: "Create dupe Bug in team project and link to ZT" },
          { key: "investment_category", label: "Add investment category" },
        ],
      },
      {
        key: "development",
        label: "Development",
        subtasks: [
          { key: "fix_implemented", label: "Implement fix" },
          { key: "tested_locally", label: "Test locally" },
          { key: "branch_created", label: "Create branch" },
          { key: "code_committed", label: "Commit code" },
          { key: "pr_raised", label: "Raise PR" },
        ],
      },
      {
        key: "qa_review",
        label: "QA & Review",
        subtasks: [
          { key: "tested_staging", label: "Test on staging" },
          { key: "pr_reviewed", label: "Review and approve PR" },
        ],
      },
      {
        key: "prod_close",
        label: "Production & Close-out",
        subtasks: [
          { key: "merged_main", label: "Merge to main" },
          { key: "deployed_prod", label: "Deploy to prod" },
          { key: "release_announcement", label: "Announce release in Eng Releases" },
          { key: "tested_prod", label: "Test on prod" },
          { key: "comment_project_card", label: "Comment on project card (dev/QA language) and move to Done" },
          { key: "comment_zt", label: "Comment on ZT (support language)" },
          { key: "zt_closed", label: "Close ZT or hand it to L2" },
        ],
      },
    ],
  },
  support_light: {
    key: "support_light",
    label: "Support · light",
    origin: "support",
    legacy: true,
    milestones: [
      {
        key: "triage",
        label: "Triage & Setup",
        subtasks: [
          { key: "zt_picked_up", label: "Pick up ZT" },
          { key: "classified_task", label: "Classify as Task" },
          { key: "investment_category", label: "Add investment category" },
        ],
      },
      {
        key: "resolution",
        label: "Resolution",
        subtasks: [
          { key: "fix_prepared", label: "Prepare fix/query" },
          { key: "run_against_db", label: "Run against DB" },
          { key: "result_verified", label: "Verify result" },
          { key: "result_shared", label: "Share result with support" },
        ],
      },
      {
        key: "closeout",
        label: "Close-out",
        subtasks: [
          { key: "comment_zt", label: "Comment on ZT (support language)" },
          { key: "zt_closed", label: "Close ZT or assign it back" },
        ],
      },
    ],
  },
  feature: {
    key: "feature",
    label: "Feature",
    origin: "product",
    legacy: true,
    milestones: [
      {
        key: "definition",
        label: "Definition",
        subtasks: [
          { key: "investment_category", label: "Add investment category" },
          { key: "estimates_added", label: "Add Dev/QA estimates in Jira fields" },
          { key: "acceptance_criteria", label: "Confirm acceptance criteria are present" },
          { key: "moved_in_progress", label: "Move to In Progress" },
        ],
      },
      {
        key: "development",
        label: "Development",
        subtasks: [
          { key: "worked_on_card", label: "Work on card" },
          { key: "tested_locally", label: "Test locally" },
          { key: "branch_created", label: "Create branch" },
          { key: "code_committed", label: "Commit code" },
          { key: "pr_raised", label: "Raise PR" },
          { key: "card_code_review", label: "Move card to Code Review" },
        ],
      },
      {
        key: "qa_review",
        label: "QA & Review",
        subtasks: [
          { key: "tested_staging", label: "Test on staging (In QA)" },
          { key: "pr_reviewed", label: "Review and approve PR" },
        ],
      },
      {
        key: "prod_close",
        label: "Production & Close",
        subtasks: [
          { key: "merged_main", label: "Merge to main" },
          { key: "deployed_prod", label: "Deploy to prod" },
          { key: "release_announcement", label: "Announce release in Eng Releases" },
          { key: "card_done", label: "Move card to Done" },
        ],
      },
    ],
  },
};

export const PIPELINE_KEYS = Object.keys(PIPELINES) as PipelineKey[];
