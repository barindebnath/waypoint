"use client";

import type { EnrichedRowView } from "./links";
import type { MonthView, WeekView } from "./timesheet";
import type { PipelineDef, PipelineKey } from "./pipelines";
import type { GithubPrPreview } from "./github";
import type { RowTag } from "./tags";

import type { AutoTempoResult, AutoTempoDaySummary, AutoTempoWorklogItem } from "./timesheet-shared";

export type {
  EnrichedRowView,
  MonthView,
  WeekView,
  PipelineDef,
  PipelineKey,
  AutoTempoResult,
  AutoTempoDaySummary,
  AutoTempoWorklogItem,
};

export interface AnalyticsRange {
  from: string;
  to: string;
  bucket: "day" | "week";
  days: number;
}

/** A tag bucket in analytics: one of the tags, or "untagged" for a row with no tag. */
export type AnalyticsTagKey = RowTag | "untagged";

/** The analytics filter: all rows, the rows with one tag, or the rows with no tag. */
export type AnalyticsTagFilter = "all" | AnalyticsTagKey;

export interface AnalyticsFilter {
  tag: AnalyticsTagFilter;
}

export interface AnalyticsVelocity {
  completed: number;
  previous: number;
  deltaPct: number | null;
}

export interface AnalyticsLeadTimeItem {
  ref: string;
  days: number;
}

export interface AnalyticsLeadTime {
  avgDays: number | null;
  medianDays: number | null;
  prevAvgDays: number | null;
  deltaPct: number | null;
  fastest: AnalyticsLeadTimeItem | null;
  slowest: AnalyticsLeadTimeItem | null;
}

export interface AnalyticsWipAgingItem {
  identityRef: string;
  tags: RowTag[];
  currentMilestone: string | null;
  ageDays: number;
  isStalled: boolean;
}

export interface AnalyticsWip {
  total: number;
  stalledCount: number;
  agingList: AnalyticsWipAgingItem[];
}

export interface AnalyticsDiscipline {
  looseEndsCount: number;
  looseEndsRefs: string[];
  subtaskVerificationRatePct: number;
}

export interface AnalyticsStageDwellTime {
  milestoneKey: string;
  label: string;
  avgHours: number;
  avgDays: number;
  percentage: number;
  isBottleneck: boolean;
}

/** Completions per tag. A row with two tags counts under both, so the sum can be more than `count`. */
export type AnalyticsTagCounts = Record<AnalyticsTagKey, number>;

export interface AnalyticsThroughputBucket {
  bucket: string;
  count: number;
  byTag: AnalyticsTagCounts;
}

/** `total` is the number of rows. A row with two tags counts under both tags. */
export interface AnalyticsBreakdown extends AnalyticsTagCounts {
  total: number;
}

export interface AnalyticsData {
  range: AnalyticsRange;
  filter: AnalyticsFilter;
  velocity: AnalyticsVelocity;
  leadTime: AnalyticsLeadTime;
  wip: AnalyticsWip;
  discipline: AnalyticsDiscipline;
  stageDwellTimes: AnalyticsStageDwellTime[];
  throughput: AnalyticsThroughputBucket[];
  breakdown: AnalyticsBreakdown;
}

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    credentials: "same-origin",
  });
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
    throw new RequestError("Not authenticated", 401);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new RequestError(
      (body as { error?: string } | null)?.error ?? `Request failed (${res.status})`,
      res.status,
    );
  }
  return body as T;
}

export const api = {
  rows: () => request<{ rows: EnrichedRowView[] }>("/api/v1/rows"),
  createRow: (input: { identityRef: string; tags?: RowTag[] }) => request<{ row: EnrichedRowView }>("/api/v1/rows", { method: "POST", body: JSON.stringify(input) }),
  setSubtask: (ref: string, milestone: string, subtask: string, checked: boolean) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ milestone, subtask, checked }),
    }),
  checkAllSubtasks: (ref: string, milestone: string, checked: boolean) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ milestone, checked }),
    }),
  regress: (ref: string, milestone: string) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/regress`, {
      method: "POST",
      body: JSON.stringify({ milestone }),
    }),
  updateRefs: (ref: string, action: "add" | "remove", target: { ref: string; url?: string }) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/refs`, {
      method: "POST",
      body: JSON.stringify({ action, ...target }),
    }),
  setTags: (ref: string, tags: RowTag[]) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/tags`, {
      method: "PUT",
      body: JSON.stringify({ tags }),
    }),
  deleteRow: (ref: string) =>
    request<{ ok: true }>(`/api/v1/rows/${encodeURIComponent(ref)}`, { method: "DELETE" }),
  completeRow: (ref: string) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/complete`, { method: "POST" }),
  wontFixRow: (ref: string) =>
    request<{ row: EnrichedRowView }>(`/api/v1/rows/${encodeURIComponent(ref)}/wontfix`, { method: "POST" }),
  pipelines: () => request<{ pipelines: Record<PipelineKey, PipelineDef> }>("/api/v1/pipelines"),
  timesheet: (months = 6) =>
    request<{ currentWeekId: string; months: MonthView[] }>(`/api/v1/timesheet?months=${months}`),
  tickDay: (weekId: string, day: string, checked: boolean) =>
    request<{ week: WeekView }>("/api/v1/timesheet", {
      method: "POST",
      body: JSON.stringify({ weekId, day, checked }),
    }),
  submitWeek: (weekId: string) =>
    request<{ week: WeekView }>(`/api/v1/timesheet/${weekId}/submit`, { method: "POST" }),
  unsubmitWeek: (weekId: string) =>
    request<{ week: WeekView }>(`/api/v1/timesheet/${weekId}/unsubmit`, { method: "POST" }),
  autoTempoFill: (dates?: string[]) =>
    request<AutoTempoResult>(
      "/api/v1/timesheet/autotempo",
      { method: "POST", body: JSON.stringify({ dates: dates || [] }) }
    ),
  me: () =>
    request<{
      userId: string;
      timezone: string;
      jiraBaseUrl: string | null;
      jiraEmail: string | null;
      githubBaseUrl: string | null;
      githubDefaultOrg: string | null;
      colorTheme: string;
      fontTheme: string;
      showTimesheet: boolean;
      jiraAccountId: string | null;
      msClientId: string | null;
      autoTempoDefaultRule: unknown;
      autoTempoSkipDays: unknown;
      autoTempoRules: unknown;
      autoTempoScheduled: boolean;
      tempoReviewerId: string | null;
      tempoSubmitScheduled: boolean;
      // Secrets are write-only: the server reports only whether each is set.
      hasJiraApiToken: boolean;
      hasGithubPat: boolean;
      hasTempoApiToken: boolean;
      hasMsClientSecret: boolean;
      hasMsRefreshToken: boolean;
    }>("/api/v1/me"),
  /** For a secret field: omit or "" keeps the stored value, a string replaces it, null clears it. */
  updateMe: (patch: {
    timezone?: string;
    jiraBaseUrl?: string | null;
    jiraEmail?: string | null;
    jiraApiToken?: string | null;
    githubBaseUrl?: string | null;
    githubPat?: string | null;
    githubDefaultOrg?: string | null;
    colorTheme?: string;
    fontTheme?: string;
    showTimesheet?: boolean;
    tempoApiToken?: string | null;
    jiraAccountId?: string | null;
    msClientId?: string | null;
    msClientSecret?: string | null;
    msRefreshToken?: string | null;
    autoTempoDefaultRule?: Record<string, unknown> | null;
    autoTempoSkipDays?: string[] | null;
    autoTempoRules?: Record<string, unknown>[] | null;
    autoTempoScheduled?: boolean;
    tempoReviewerId?: string | null;
    tempoSubmitScheduled?: boolean;
  }) => request<{ ok: true }>("/api/v1/me", { method: "PATCH", body: JSON.stringify(patch) }),
  syncIntegrations: () =>
    request<{ success: true; syncedJiraCount: number; syncedGithubCount: number; messages?: string[] }>(
      "/api/v1/integrations/sync",
      { method: "POST" }
    ),
  analytics: (from: string, to: string, tag: AnalyticsTagFilter = "all") =>
    request<AnalyticsData>(`/api/v1/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&tag=${encodeURIComponent(tag)}`),
  previewRef: (ref: string) =>
    request<{
      ref: string;
      title: string | null;
      issueType?: string | null;
      /** Jira cards only. Null: the card has no investment category. Absent: not known. */
      investmentCategory?: string | null;
      pr?: GithubPrPreview | null;
    }>(
      `/api/v1/integrations/preview?ref=${encodeURIComponent(ref)}`
    ),
  deleteAccount: () =>
    request<{ ok: true }>("/api/v1/account", {
      method: "DELETE",
      body: JSON.stringify({ confirm: "DELETE" }),
    }),
};
