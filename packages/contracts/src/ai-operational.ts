import { z } from "zod";

export const aiOperationalViews = ["tasks", "requests", "decisions", "workload", "inbox", "attention", "scopes", "request", "report"] as const;
export type AiOperationalView = (typeof aiOperationalViews)[number];
export const aiOperationalModes = ["all", "outstanding", "overdue", "blocked", "unacknowledged", "upcoming", "unresolved", "resolved", "closed"] as const;
export const aiOperationalPeriods = ["any", "today", "last_week", "this_week", "next_week", "last_7_days", "last_30_days", "last_90_days", "this_month", "previous_month", "custom"] as const;
export const aiOperationalKinds = ["all", "PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const;
export const aiOperationalGroups = ["none", "location", "division", "status"] as const;
export const aiOperationalReportDomains = ["both", "tasks", "requests"] as const;

export const aiAttentionFacets = ["overdue", "blocked", "unacknowledged", "requests"] as const;
export type AiAttentionFacet = (typeof aiAttentionFacets)[number];

const selector = z.string().trim().min(1).max(80).nullable();
const civilDate = z.iso.date().nullable();
export const aiOperationalFiltersSchema = z.object({
  view: z.enum(aiOperationalViews),
  state: z.enum(aiOperationalModes).nullable(),
  withinState: z.enum(aiOperationalModes).nullable(),
  period: z.enum(aiOperationalPeriods).nullable(),
  from: civilDate,
  to: civilDate,
  location: selector,
  division: selector,
  assignee: selector,
  requestKind: z.enum(aiOperationalKinds).nullable(),
  subject: selector,
  group: z.enum(aiOperationalGroups).nullable(),
  compare: z.boolean().nullable(),
  reportDomain: z.enum(aiOperationalReportDomains).nullable(),
  compareWith: selector,
  reset: z.boolean(),
  // Local plan fields. The provider route schema excludes them.
  attentionFacets: z.array(z.enum(aiAttentionFacets)).min(1).max(aiAttentionFacets.length).optional(),
  taskOrder: z.literal("deadline").optional(),
  activePastDeadline: z.literal(true).optional(),
}).strict();
export type AiOperationalFilters = z.infer<typeof aiOperationalFiltersSchema>;
export const aiOperationalClearFields = [
  "state", "withinState", "period", "location", "division", "assignee", "requestKind", "subject",
  "group", "compare", "reportDomain", "compareWith",
] as const;
export type AiOperationalClearField = (typeof aiOperationalClearFields)[number];
export const aiOperationalGoals = ["enumerate", "consult", "compare", "prioritize", "explain", "recommend", "trend"] as const;
export type AiOperationalGoal = (typeof aiOperationalGoals)[number];
export const aiOperationalRouteFiltersSchema = aiOperationalFiltersSchema.omit({
  attentionFacets: true, taskOrder: true, activePastDeadline: true,
}).extend({
  goal: z.enum(aiOperationalGoals).nullable().optional(),
  clear: z.array(z.enum(aiOperationalClearFields)).max(aiOperationalClearFields.length).optional(),
});

// The narrow subset relayed by the Windows transport for a stateless tool continuation.
const encryptedReasoning = z.object({
  type: z.literal("reasoning"), id: z.string().min(1).max(128), encrypted_content: z.string().min(1).max(16_384),
  summary: z.array(z.object({ type: z.literal("summary_text"), text: z.string().max(500) }).strict()).max(4),
  status: z.enum(["in_progress", "completed", "incomplete"]).optional(),
}).strict();
const operationalCall = z.object({
  type: z.literal("function_call"), name: z.enum(["read_operational", "read_report"]),
  call_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), id: z.string().min(1).max(128).optional(),
  arguments: z.string().min(2).max(1_600), status: z.enum(["in_progress", "completed", "incomplete"]).optional(),
}).strict();
export const aiOperationalRoutingItemsSchema = z.array(z.union([encryptedReasoning, operationalCall])).min(1).max(4);
export const aiOperationalNarrativeMessageSchema = z.object({
  type: z.literal("message"), role: z.literal("assistant"),
  content: z.tuple([z.object({ type: z.literal("output_text"), text: z.string().max(2_000) }).strict()]),
}).strict();

const operationalRouteSchema = z.enum(["tasks", "requests", "inbox", "workload", "reports"]);
const factCode = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/);
const metricUnit = z.enum(["count", "hours", "percent"]);
export const aiOperationalActions = ["review_blocks", "prioritize_deadlines", "check_assignments", "review_inbox", "review_pending", "review_resolution"] as const;
export const aiOperationalDirections = ["increase", "decrease", "unchanged", "insufficient"] as const;
export const aiOperationalNarrativeSchema = z.object({
  observations: z.array(factCode).max(8),
  interpretations: z.array(z.object({ fact: factCode, direction: z.enum(aiOperationalDirections) }).strict()).max(4),
  recommendations: z.array(z.object({ action: z.enum(aiOperationalActions), facts: z.array(factCode).min(1).max(3) }).strict()).max(4),
}).strict();
export type AiOperationalNarrative = z.infer<typeof aiOperationalNarrativeSchema>;

const operationalDestinationSchema = z.object({ route: operationalRouteSchema, id: z.uuid().optional() }).strict();
export const aiOperationalPresentationSchema = z.object({
  detail: z.enum(["point", "report"]),
  conclusions: z.array(z.string().min(1).max(280)).max(4),
  recommendations: z.array(z.object({
    text: z.string().min(1).max(360),
    reference: z.object({ label: z.string().min(1).max(100), destination: operationalDestinationSchema }).strict().optional(),
  }).strict()).max(4),
  metrics: z.array(factCode).max(6),
}).strict();
export type AiOperationalPresentation = z.infer<typeof aiOperationalPresentationSchema>;

export const aiOperationalResultSchema = z.object({
  title: z.string().min(1).max(100),
  asOf: z.iso.datetime(),
  timezone: z.literal("Europe/Bucharest"),
  filters: aiOperationalFiltersSchema,
  periodAsOf: z.iso.datetime().optional(),
  periods: z.array(z.object({
    label: z.string().max(80), from: z.iso.datetime(), until: z.iso.datetime(), observedUntil: z.iso.datetime().optional(),
  }).strict()).max(2),
  locations: z.array(z.string().max(120)).max(20),
  facts: z.array(z.object({
    id: factCode, label: z.string().max(140), value: z.number().finite().nullable(),
    unit: metricUnit, sample: z.number().int().nonnegative().optional(),
  }).strict()).max(72),
  tables: z.array(z.object({
    title: z.string().max(120),
    columns: z.array(z.string().max(80)).min(1).max(8),
    rows: z.array(z.object({
      cells: z.array(z.string().max(240)).min(1).max(8),
      destination: operationalDestinationSchema.optional(),
    }).strict()).max(20),
  }).strict()).max(4),
  sources: z.array(operationalRouteSchema).min(1).max(5),
  limits: z.array(z.string().max(240)).max(12),
  narrative: aiOperationalNarrativeSchema.optional(),
  presentation: aiOperationalPresentationSchema.optional(),
}).strict();
export type AiOperationalResult = z.infer<typeof aiOperationalResultSchema>;
