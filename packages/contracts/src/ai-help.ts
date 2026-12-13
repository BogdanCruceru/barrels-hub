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
const operationalSelectionReceipt = z.string().regex(/^[A-Za-z0-9_-]{1,900}\.[a-f0-9]{64}$/);
export const aiHelpSavedLimits = { turns: 12, receipt: 32_768, request: 75_000, conversations: 30, retentionDays: 90 } as const;
export const aiHelpSavedLabels = ["Analiză", "Priorități", "Urmărire", "Conversație"] as const;
const aiHelpSavedTitleSchema = z.string().regex(/^(?:Analiză|Priorități|Urmărire|Conversație)(?: [1-9][0-9]{0,2})?$/);
export const aiHelpSavedCapsuleSchema = z.string().max(aiHelpSavedLimits.receipt).regex(/^v1\.[A-Za-z0-9_-]+$/);
const aiHelpSavedRevision = z.int().min(1).max(2_147_483_647);
const route = z.enum(["home", "requests", "tasks", "inbox", "communications", "workload", "reports"]);
export const aiHelpGuideSchema = z.object({
  id: guideId,
  title: z.string().min(1).max(100),
  steps: z.array(z.string().min(1).max(240)).min(1).max(5),
  route,
}).strict();
export type AiHelpGuide = z.infer<typeof aiHelpGuideSchema>;

const aiHelpFeaturesSchema = z.object({
  copy: z.literal(true).optional(),
  quality: z.literal(true).optional(),
}).strict();

export const aiHelpPreferencesSchema = z.object({
  detail: z.enum(["short", "balanced", "detailed"]),
  style: z.enum(["conversational", "structured", "managerial"]),
  practicalRecommendations: z.boolean(),
  adaptedSuggestions: z.boolean(),
}).strict();
export type AiHelpPreferences = z.infer<typeof aiHelpPreferencesSchema>;
export const aiHelpPreferencesUpdateSchema = z.object({ preferences: aiHelpPreferencesSchema.nullable() }).strict();
export const aiHelpDefaultPreferences: Readonly<AiHelpPreferences> = {
  detail: "balanced", style: "conversational", practicalRecommendations: true, adaptedSuggestions: true,
};

const detailInstructions = {
  "pe scurt": "short", scurt: "short", echilibrat: "balanced", "in detaliu": "detailed",
  "pe larg": "detailed", detaliat: "detailed",
} as const;
const styleInstructions = {
  "in format structurat": "structured", structurat: "structured", "in stil conversational": "conversational",
  conversational: "conversational", "ca sinteza manageriala": "managerial", "sub forma unei sinteze manageriale": "managerial",
} as const;
const formatWords = [...Object.keys(detailInstructions), ...Object.keys(styleInstructions)]
  .map(word => word.replace(/in /g, "[îi]n ").replace("conversational", "conversa[țt]ional")
    .replace("sinteza manageriala", "sintez[ăa] managerial[ăa]")).join("|");
const formatClause = `(?:${formatWords})(?:\\s+(?:și|si)\\s+(?:${formatWords}))?`;
const leadingFormat = new RegExp(`^(?:r[ăa]spunde\\s+)?(${formatClause})\\s*[:,—]\\s*`, "iu");
const trailingFormat = new RegExp(
  `(?:\\s*[,.;!?]\\s*(?:r[ăa]spunde\\s+)?|\\s+(?=(?:pe |[îi]n |ca |sub forma )))((?:${formatClause}))\\s*[.!?]?$`, "iu",
);

/** Recognize presentation instructions while preserving the original spelling of the actual question. */
export function splitAiHelpFormat(question: string) {
  const format: Partial<Pick<AiHelpPreferences, "detail" | "style">> = {};
  const head = leadingFormat.exec(question);
  const rest = head ? question.slice(head[0].length).trim() : question;
  const tail = trailingFormat.exec(rest);
  const content = tail ? rest.slice(0, tail.index).trim() : rest;
  if (content.length < 2) return { question, format };
  for (const match of [head, tail]) {
    const phrase = match?.[1]?.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    for (const part of phrase?.split(/\s+si\s+/) ?? []) {
      if (Object.hasOwn(detailInstructions, part)) format.detail = detailInstructions[part as keyof typeof detailInstructions];
      if (Object.hasOwn(styleInstructions, part)) format.style = styleInstructions[part as keyof typeof styleInstructions];
    }
  }
  return { question: content, format };
}

// Whole-turn presentation commands can reuse the previous answer. An added
// subject or filter belongs to the normal question router.
const previousAnswer = "(?:(?:aceleasi|aceste|acele) (?:informatii|date|rezultate)|(?:raspunsul|analiza|rezultatul|informatie) (?:anterior\\w*|precedent\\w*|de mai sus)|le)";
const restate = "(?:prezinta|arata|reda|scrie|spune|formuleaza|reformuleaza|pune)(?: mi)?";
const asTable = "(?:intr un tabel|in (?:format de )?tabel|sub forma de tabel)";
const inDetail = "(?:mai detaliat|mai in detaliu|in detaliu|pe larg)";
const presentationCommands = {
  recommendation: /^(?:(?:si|atunci) )?(?:(?:ce|cum) (?:imi |ne )?(?:recomanzi|sugerezi)(?: concret)?|ce (?:ar trebui sa fac|sa facem) concret)$/,
  table: new RegExp("^(?:" + restate + " " + previousAnswer + " )?" + asTable + "$"),
  conclusion: /^(?:(?:spune|da|prezinta)(?: mi)? )?(?:doar |numai )?concluzia(?: principala)?$/,
  simple: new RegExp("^(?:" + restate + "(?: " + previousAnswer + ")? )?mai simplu$"),
  detailed: new RegExp("^(?:" + inDetail + "|(?:explica|dezvolta|detaliaza)(?: mi)?(?: " + previousAnswer + ")? " + inDetail +
    "|(?:dezvolta|detaliaza)(?: mi)? " + previousAnswer + ")$"),
  short: new RegExp("^(?:pe scurt|(?:rezuma|sintetizeaza)(?: mi)?(?: " + previousAnswer + ")?|" +
    restate + " " + previousAnswer + " pe scurt)$"),
};

export type AiHelpContextualPresentation = keyof typeof presentationCommands;

export function aiHelpContextualPresentation(question: string): AiHelpContextualPresentation | undefined {
  const words = question.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[–—-]/g, " ").trim().replace(/[.!?]+$/, "").trim().replace(/\s+/g, " ");
  return (Object.keys(presentationCommands) as AiHelpContextualPresentation[])
    .find(kind => presentationCommands[kind].test(words));
}

const semanticReceipt = z.string().regex(/^[A-Za-z0-9_-]{1,7900}\.[a-f0-9]{64}$/);
const aiHelpLimits = z.object({ dayNanos: z.int().nonnegative(), monthNanos: z.int().nonnegative() }).strict();

export const aiHelpCatalogSchema = z.object({
  screen: aiHelpScreenSchema,
  version: z.string().min(1).max(50),
  contextVersion,
  generationEnabled: z.boolean(),
  features: aiHelpFeaturesSchema.optional(),
  semantic: z.literal(true).optional(),
  limits: aiHelpLimits.optional(),
  revalidation: z.literal(true).optional(),
  operationalObjectives: z.literal(true).optional(),
  operationalBasis: z.literal(true).optional(),
  operationalSelections: z.literal(true).optional(),
  savedConversations: z.literal(true).optional(),
  personalization: z.object({
    preferences: aiHelpPreferencesSchema.nullable(),
    suggestions: z.array(z.string().min(2).max(120)).max(4),
  }).strict().optional(),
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
  semantic: z.literal(true).optional(),
  semanticPrevious: semanticReceipt.optional(),
  operational: z.literal(true).optional(),
  revalidation: z.literal(true).optional(),
  savedConversations: z.literal(true).optional(),
  operationalContext: aiOperationalFiltersSchema.optional(),
  operationalObjective: aiOperationalObjectiveSchema.nullable().optional(),
  operationalBasis: operationalBasisReceipt.nullable().optional(),
  // An empty selection opts into the stateless continuation protocol on the first turn.
  operationalSelections: z.object({ current: z.array(operationalSelectionReceipt).max(4),
    previous: z.array(operationalSelectionReceipt).max(6) }).strict().optional(),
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
  operationalSelections: z.array(operationalSelectionReceipt).max(4).optional(),
  operationalSelection: operationalSelectionReceipt.optional(),
  operationalCheckedAt: z.iso.datetime().optional(),
  savedCapsule: aiHelpSavedCapsuleSchema.optional(),
  semanticReceipt: semanticReceipt.optional(),
  operationalProof: z.string().regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/).optional(),
  copyText: z.string().min(1).max(1_200).optional(),
  feedbackId: z.uuid().optional(),
}).strict();
export type AiHelpReply = z.infer<typeof aiHelpReplySchema>;

export const aiHelpFeedbackReasons = {
  incorrect: "Informații incorecte",
  incomplete: "Răspuns incomplet",
  misunderstood: "Nu a înțeles întrebarea",
  unnecessary_clarification: "Clarificare inutilă",
  slow: "Răspuns prea lent",
  other: "Alt motiv",
} as const;
const feedbackChoice = z.enum(["positive", "negative"]).nullable();
const feedbackReason = z.enum(Object.keys(aiHelpFeedbackReasons) as (keyof typeof aiHelpFeedbackReasons)[]);

const feedbackFields = {
  vote: feedbackChoice,
  reason: feedbackReason.nullable(),
  revision: z.int().min(0).max(2_147_483_646),
};
export const aiHelpFeedbackUpdateSchema = z.object({ ...feedbackFields, reason: feedbackReason.nullable().default(null) }).strict()
  .refine(({ vote, reason }) => vote === "negative" || reason === null);
export const aiHelpFeedbackResponseSchema = z.object({ ...feedbackFields, applied: z.boolean() }).strict();
export type AiHelpFeedbackUpdate = z.infer<typeof aiHelpFeedbackUpdateSchema>;
export type AiHelpFeedbackResponse = z.infer<typeof aiHelpFeedbackResponseSchema>;

export const aiHelpQualityCategories = {
  app: "Utilizarea aplicației",
  tasks: "Taskuri și termene",
  attention: "Priorități și blocaje",
  requests: "Cereri și decizii",
  reports: "Rapoarte și comparații",
  other: "Altele",
} as const;
export const aiHelpQualityOutcomes = {
  complete: "Răspunsuri finalizate",
  clarify: "Clarificări",
  incomplete: "Răspunsuri incomplete",
  error: "Erori",
  limited: "Limitări",
} as const;
export const aiHelpQualityRoutes = {
  local: "Local",
  gpt: "GPT",
  none: "Fără răspuns utilizabil",
} as const;

export const aiHelpAnalyticsDays = z.union([z.literal(7), z.literal(30)]);
const count = z.int().nonnegative();
const band = z.tuple([count, count]);
const counts = z.record(z.string().regex(/^[a-z_]+$/), count).nullable();
export const aiHelpAnalyticsSchema = z.object({
  days: aiHelpAnalyticsDays,
  cutoff: z.iso.date(),
  generationEnabled: z.boolean(),
  limits: aiHelpLimits,
  requests: count.nullable(),
  feedback: z.object({ offered: band, positive: band, negative: band }).strict().nullable(),
  reasons: z.partialRecord(feedbackReason, band).nullable(),
  categories: counts,
  outcomes: counts,
  routes: counts,
  latency: z.object({ sample: count, median: z.string(), p95: z.string() }).strict().nullable(),
  consumption: z.object({
    settledNanos: band.nullable(),
    inputTokens: band.nullable(),
    outputTokens: band.nullable(),
    outstandingNanos: band.nullable(),
  }).strict(),
}).strict();
export type AiHelpAnalytics = z.infer<typeof aiHelpAnalyticsSchema>;

export const aiHelpRevalidationSchema = z.object({
  contextVersion,
  results: z.array(z.object({
    id: z.uuid(), filters: aiOperationalFiltersSchema, asOf: z.iso.datetime(), periodAsOf: z.iso.datetime().optional(),
    selection: operationalSelectionReceipt.optional(),
    checkedAt: z.iso.datetime().optional(),
    semanticReceipt: semanticReceipt.optional(),
    proof: z.string().regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/),
  }).strict()).max(12),
}).strict();
export type AiHelpRevalidation = z.infer<typeof aiHelpRevalidationSchema>;
export const aiHelpRevalidationResponseSchema = z.object({ visible: z.array(z.uuid()).max(12) }).strict();

export const aiHelpSavedSelectionSchema = z.object({
  facet: z.enum(["tasks", "overdue", "blocked", "unacknowledged"]),
  ids: z.array(z.uuid()).min(1).max(10).refine(ids => new Set(ids).size === ids.length),
}).strict();

// Versioned plaintext inside the server-sealed capsule. The API accepts only ciphertext.
export const aiHelpSavedSnapshotSchema = z.object({
  version: z.literal(1), issuedAt: z.iso.datetime(), contextVersion,
  requestId: z.uuid(), question: z.enum(["Priorități operaționale", "Situația Workload", "Taskuri și termene", "Analiza selecției de taskuri"]),
  text: z.string().min(1).max(1_200),
  result: aiOperationalResultSchema.refine(result => !result.narrative && ["attention", "tasks", "workload"].includes(result.filters.view)),
  objective: aiOperationalObjectiveSchema.optional(),
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  selection: aiHelpSavedSelectionSchema.optional(), selections: z.array(aiHelpSavedSelectionSchema).max(4),
}).strict();
export type AiHelpSavedSnapshot = z.infer<typeof aiHelpSavedSnapshotSchema>;

export const aiHelpSavedSummarySchema = z.object({
  id: z.uuid(), title: aiHelpSavedTitleSchema, revision: aiHelpSavedRevision,
  updatedAt: z.iso.datetime(), expiresAt: z.iso.datetime(), expired: z.boolean(),
}).strict();
export type AiHelpSavedSummary = z.infer<typeof aiHelpSavedSummarySchema>;
export const aiHelpSavedListSchema = z.array(aiHelpSavedSummarySchema).max(aiHelpSavedLimits.conversations);

export const aiHelpSavedWriteSchema = z.object({
  revision: z.union([z.literal(0), aiHelpSavedRevision]), title: aiHelpSavedTitleSchema,
  // Without capsules, an existing active record is renamed without rewriting its history.
  capsules: z.array(aiHelpSavedCapsuleSchema).min(1).max(aiHelpSavedLimits.turns)
    .refine(items => items.reduce((size, item) => size + item.length, 0) <= aiHelpSavedLimits.request).optional(),
}).strict().refine(input => input.revision !== 0 || !!input.capsules);
export type AiHelpSavedWrite = z.infer<typeof aiHelpSavedWriteSchema>;
export const aiHelpSavedDeleteRevisionSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(aiHelpSavedRevision);

export const aiHelpSavedOpenSchema = z.object({
  item: aiHelpSavedSummarySchema,
  turns: z.array(z.object({ question: aiHelpSavedSnapshotSchema.shape.question, reply: aiHelpReplySchema }).strict()).max(aiHelpSavedLimits.turns),
  withheld: z.object({ access: z.int().min(0).max(12), changed: z.int().min(0).max(12), unverified: z.int().min(0).max(12) }).strict(),
}).strict();
export type AiHelpSavedOpen = z.infer<typeof aiHelpSavedOpenSchema>;
