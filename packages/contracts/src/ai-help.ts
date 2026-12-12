import { z } from "zod";
import { aiOperationalFiltersSchema, aiOperationalGoals, aiOperationalResultSchema } from "./ai-operational";
export * from "./ai-operational";
export { aiHelpGeneralGuides } from "./ai-help-guides";

export const aiHelpScreenSchema = z.enum([
  "home", "requests", "tasks", "inbox", "communications", "workload", "reports", "other",
]);
export type AiHelpScreen = z.infer<typeof aiHelpScreenSchema>;

export const aiHelpRoutes = {
  home: "/",
  requests: "/requests",
  tasks: "/tasks",
  inbox: "/inbox",
  workload: "/workload",
  communications: "/communications",
  reports: "/admin/reports",
} as const;
export type AiHelpRoute = keyof typeof aiHelpRoutes;

const guideId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const contextVersion = z.string().regex(/^[a-f0-9]{64}$/);
const operationalBasisReceipt = z.string().regex(/^[A-Za-z0-9_-]{1,500}\.[a-f0-9]{64}$/);
const route = z.enum(["home", "requests", "tasks", "inbox", "communications", "workload", "reports"]);
export const aiHelpGuideSchema = z.object({
  id: guideId,
  title: z.string().min(1).max(100),
  steps: z.array(z.string().min(1).max(240)).min(1).max(5),
  route,
}).strict();
export type AiHelpGuide = z.infer<typeof aiHelpGuideSchema>;

export const aiHelpCatalogSchema = z.object({
  screen: aiHelpScreenSchema,
  version: z.string().min(1).max(50),
  contextVersion,
  generationEnabled: z.boolean(),
  revalidation: z.literal(true).optional(),
  operationalObjectives: z.literal(true).optional(),
  operationalBasis: z.literal(true).optional(),
  operational: z.object({ reports: z.boolean(), suggestions: z.array(z.string().min(2).max(120)).max(4).optional() }).strict().optional(),
  suggestions: z.array(aiHelpGuideSchema).max(4),
  guides: z.array(aiHelpGuideSchema).max(20),
}).strict();
export type AiHelpCatalog = z.infer<typeof aiHelpCatalogSchema>;

const aiOperationalObjectiveSchema = z.object({
  goal: z.enum(aiOperationalGoals),
  explains: z.enum(aiOperationalGoals).optional(),
}).strict();

export const aiHelpQuestionSchema = z.object({
  requestId: z.uuid(),
  contextVersion,
  screen: aiHelpScreenSchema,
  question: z.string().trim().min(2).max(600),
  operational: z.literal(true).optional(),
  revalidation: z.literal(true).optional(),
  operationalContext: aiOperationalFiltersSchema.optional(),
  operationalObjective: aiOperationalObjectiveSchema.nullable().optional(),
  operationalBasis: operationalBasisReceipt.nullable().optional(),
  operationalPreviousQuestion: z.string().trim().min(2).max(200).optional(),
  operationalPeriodAsOf: z.iso.datetime().optional(),
  previousQuestions: z.array(z.string().trim().min(2).max(200)).max(2).default([]),
}).strict();
export type AiHelpQuestion = z.input<typeof aiHelpQuestionSchema>;

export const aiHelpReplySchema = z.object({
  requestId: z.uuid(),
  status: z.enum([
    "answered", "clarify", "guide", "disabled", "unavailable", "budget", "busy", "duplicate",
    "timeout", "incomplete", "invalid", "access_changed", "upstream_auth", "upstream_quota",
  ]),
  text: z.string().min(1).max(1_200),
  sources: z.array(aiHelpGuideSchema).max(3),
  result: aiOperationalResultSchema.optional(),
  operationalObjective: aiOperationalObjectiveSchema.optional(),
  operationalBasis: operationalBasisReceipt.optional(),
  operationalProof: z.string().regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/).optional(),
}).strict();
export type AiHelpReply = z.infer<typeof aiHelpReplySchema>;

export const aiHelpRevalidationSchema = z.object({
  contextVersion,
  results: z.array(z.object({
    id: z.uuid(), filters: aiOperationalFiltersSchema, asOf: z.iso.datetime(), periodAsOf: z.iso.datetime().optional(),
    proof: z.string().regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/),
  }).strict()).max(12),
}).strict();
export type AiHelpRevalidation = z.infer<typeof aiHelpRevalidationSchema>;
export const aiHelpRevalidationResponseSchema = z.object({ visible: z.array(z.uuid()).max(12) }).strict();
