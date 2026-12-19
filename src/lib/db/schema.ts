import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  jsonb,
  uuid,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import type { GithubPrPreview } from "../github";
import type { RowTag } from "../tags";

/* ------------------------------------------------------------------ */
/* Better Auth tables (user, session, account, verification, apikey)  */
/* Generated from the Better Auth CLI schema for the drizzle adapter. */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(), // derived from email prefix at signup — never collected (data minimization)
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Personal access tokens (Better Auth apiKey plugin). Hashed at rest, shown once, revocable. */
export const apikey = pgTable(
  "apikey",
  {
    id: text("id").primaryKey(),
    configId: text("config_id").notNull().default("default"),
    name: text("name"),
    start: text("start"),
    // The plugin generates this without an FK (it may reference orgs); we only
    // ever reference users, and the cascade is required for hard account deletion.
    referenceId: text("reference_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
    key: text("key").notNull(),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: timestamp("last_refill_at"),
    enabled: boolean("enabled").default(true),
    rateLimitEnabled: boolean("rate_limit_enabled").default(true),
    rateLimitTimeWindow: integer("rate_limit_time_window").default(60000),
    rateLimitMax: integer("rate_limit_max").default(240),
    requestCount: integer("request_count").default(0),
    remaining: integer("remaining"),
    lastRequest: timestamp("last_request"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    permissions: text("permissions"),
    metadata: text("metadata"),
  },
  (t) => [index("apikey_reference_idx").on(t.referenceId), index("apikey_key_idx").on(t.key)],
);

/* ------------------------------------------------------------------ */
/* Waypoint app tables                                                 */
/* ------------------------------------------------------------------ */

/** Per-user settings: timezone + link templates. One row per user. */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  colorTheme: text("color_theme").notNull().default("lime"),
  fontTheme: text("font_theme").notNull().default("sans"),
  showTimesheet: boolean("show_timesheet").notNull().default(true),
  /** e.g. https://yourorg.atlassian.net — Jira refs auto-link as {base}/browse/{ref} */
  jiraBaseUrl: text("jira_base_url"),
  jiraEmail: text("jira_email"),
  jiraApiToken: text("jira_api_token"),
  /** e.g. https://github.com/yourorg — PR refs `repo#123` auto-link as {base}/{repo}/pull/{123} */
  githubBaseUrl: text("github_base_url"),
  githubPat: text("github_pat"),
  githubDefaultOrg: text("github_default_org"),
  /** AutoTempo credentials & config */
  tempoApiToken: text("tempo_api_token"),
  jiraAccountId: text("jira_account_id"),
  msClientId: text("ms_client_id"),
  msClientSecret: text("ms_client_secret"),
  msRefreshToken: text("ms_refresh_token"),
  autoTempoDefaultRule: jsonb("auto_tempo_default_rule"),
  autoTempoSkipDays: jsonb("auto_tempo_skip_days"),
  autoTempoRules: jsonb("auto_tempo_rules"),
  /** Opt-in: the Friday cron (/api/cron/autotempo) runs AutoTempo for this user */
  autoTempoScheduled: boolean("auto_tempo_scheduled").notNull().default(false),
  /** Jira account ID of the person who reviews the submitted Tempo timesheet (optional) */
  tempoReviewerId: text("tempo_reviewer_id"),
  /** Opt-in: the Friday run (.github/workflows/autotempo.yml, after AutoTempo) submits this week's Tempo timesheet for this user through /api/cron/tempo-submit */
  tempoSubmitScheduled: boolean("tempo_submit_scheduled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const prStatusCache = pgTable(
  "pr_status_cache",
  {
    prRef: text("pr_ref").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    state: text("state").notNull(), // 'open' | 'closed' | 'merged' | 'draft'
    mergeableState: text("mergeable_state").notNull(), // 'clean' | 'dirty' | 'blocked' | 'unknown'
    reviewDecision: text("review_decision").notNull(), // 'approved' | 'changes_requested' | 'review_required' | 'none'
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pr_cache_user_idx").on(t.userId)]
);

export const jiraStatusCache = pgTable(
  "jira_status_cache",
  {
    cardRef: text("card_ref").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    statusName: text("status_name").notNull(), // e.g. 'In Progress', 'Code Review'
    statusCategory: text("status_category").notNull(), // 'todo' | 'inprogress' | 'done'
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("jira_cache_user_idx").on(t.userId)]
);

/** A Jira or PR preview, in the same shape the preview endpoint returns. */
export type PreviewPayload = {
  ref: string;
  title: string | null;
  issueType?: string | null;
  /**
   * The Jira investment category of the card. Null: Jira returned no value.
   * Absent: the preview is older than this field, so the value is not known.
   */
  investmentCategory?: string | null;
  pr?: GithubPrPreview | null;
};

/**
 * The last good preview for each ref of a user. Each sync fills it, so the
 * board shows titles and diff sizes at once on reload, not after a live call.
 */
export const previewCache = pgTable(
  "preview_cache",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    payload: jsonb("payload").$type<PreviewPayload>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ref] })]
);

/** A Jira card or other ref, shown as a secondary pill. */
export type ExternalRef = {
  kind: "jira" | "other";
  ref: string;
  url?: string;
};

/** A GitHub PR linked to a row. A row can have many. */
export type PrRef = {
  ref: string;
  url?: string;
};

export const ticketRow = pgTable(
  "ticket_row",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Legacy: set only on rows created before the single flow (2026-12-18). New rows have null. */
    origin: text("origin", { enum: ["support", "product"] }),
    /** Legacy: the Bug / Task label of an older Support row. New rows have null. */
    subType: text("sub_type", { enum: ["bug", "task"] }),
    /** Immutable after creation. New rows use `standard`; the other keys are legacy pipelines. */
    pipelineKey: text("pipeline_key", {
      enum: ["standard", "support_full", "support_light", "feature"],
    }).notNull(),
    /** Optional labels (Feature, Support, BAU). Zero or more, in the order of ROW_TAGS. Editable at any time. */
    tags: jsonb("tags").$type<RowTag[]>().notNull().default([]),
    /** The row's identity: the one card ref that names the row (for example ZT-xxx, OFF-xxx or PES-xxx). Normalized uppercase. */
    identityRef: text("identity_ref").notNull(),
    /** Secondary pills: dupe project card, Jira refs, pivot back-references. May repeat across rows. */
    secondaryRefs: jsonb("secondary_refs").$type<ExternalRef[]>().notNull().default([]),
    /** GitHub PRs linked to the row. A row can have many. */
    prRefs: jsonb("pr_refs").$type<PrRef[]>().notNull().default([]),
    /** Explicit URL override for the identity ref (link templates usually cover it). */
    identityUrl: text("identity_url"),
    currentMilestone: text("current_milestone").notNull(),
    isComplete: boolean("is_complete").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ticket_row_user_identity_uq").on(t.userId, t.identityRef),
    index("ticket_row_user_idx").on(t.userId),
  ],
);

export const milestoneState = pgTable(
  "milestone_state",
  {
    rowId: uuid("row_id")
      .notNull()
      .references(() => ticketRow.id, { onDelete: "cascade" }),
    milestoneKey: text("milestone_key").notNull(),
    complete: boolean("complete").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.rowId, t.milestoneKey] })],
);

export const subtaskState = pgTable(
  "subtask_state",
  {
    rowId: uuid("row_id")
      .notNull()
      .references(() => ticketRow.id, { onDelete: "cascade" }),
    milestoneKey: text("milestone_key").notNull(),
    subtaskKey: text("subtask_key").notNull(),
    checked: boolean("checked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.rowId, t.milestoneKey, t.subtaskKey] })],
);

export type TimesheetDay = { checked: boolean; updatedAt: string | null };
export type TimesheetDays = {
  mon: TimesheetDay;
  tue: TimesheetDay;
  wed: TimesheetDay;
  thu: TimesheetDay;
  fri: TimesheetDay;
};
export type TimesheetSubmit = { status: "open" | "submitted"; submittedAt: string | null };

export const timesheetWeek = pgTable(
  "timesheet_week",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** ISO week id, e.g. "2026-W29" */
    weekId: text("week_id").notNull(),
    days: jsonb("days").$type<TimesheetDays>().notNull(),
    submit: jsonb("submit").$type<TimesheetSubmit>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("timesheet_user_week_uq").on(t.userId, t.weekId)],
);

/** Pipeline definitions held as data so they can be edited without a deploy (seeded from src/lib/pipelines.ts). */
export const pipelineDefinition = pgTable("pipeline_definition", {
  key: text("key").primaryKey(),
  definition: jsonb("definition").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Idempotency: a repeated write with the same key returns the stored response instead of re-applying. */
export const idempotencyKey = pgTable(
  "idempotency_key",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    response: jsonb("response").notNull(),
    status: integer("status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);
