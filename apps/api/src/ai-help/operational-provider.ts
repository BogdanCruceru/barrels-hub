import {
  aiOperationalClearFields, aiOperationalDirections, aiOperationalGoals, aiOperationalGroups, aiOperationalKinds, aiOperationalRouteFiltersSchema,
  aiHelpContextualPresentation, aiOperationalActions, aiOperationalRoutingItemsSchema,
  aiOperationalModes, aiOperationalNarrativeSchema, aiOperationalPeriods, aiOperationalReportDomains, aiOperationalViews,
  type AiHelpQuestion, type AiOperationalNarrative,
} from "@barrels/contracts";

import { decodeHelpUsage, finalProviderItem, finalProviderText, solModel } from "./help-provider";
import { operationalConversationIntent, operationalHints, operationalIntent, operationalRequestReferences } from "./operational-intent";
import { narrativeEvidence, type NarrativeValidation } from "./operational-presentation";
import type { OperationalRead } from "./operational-data";
import { routingInputLimit, routingOutputLimit, synthesisInputLimit, synthesisOutputLimit } from "./operational-limits";

const nullableEnum = (values: readonly string[]) => ({ type: ["string", "null"], enum: [...values, null] });
const toolParameters = {
  type: "object", additionalProperties: false,
  properties: {
    view: { type: "string", enum: aiOperationalViews }, goal: nullableEnum(aiOperationalGoals),
    state: nullableEnum(aiOperationalModes), withinState: nullableEnum(aiOperationalModes), period: nullableEnum(aiOperationalPeriods),
    requestKind: nullableEnum(aiOperationalKinds), group: nullableEnum(aiOperationalGroups),
    compare: { type: ["boolean", "null"] }, reportDomain: nullableEnum(aiOperationalReportDomains),
    reset: { type: "boolean" }, clear: { type: "array", items: { type: "string", enum: aiOperationalClearFields }, maxItems: aiOperationalClearFields.length },
  },
  required: ["view", "goal", "state", "withinState", "period", "requestKind", "group", "compare", "reportDomain", "reset", "clear"],
};

function tools(reports: boolean, attention = false, reportOnly = false) {
  const operationParameters = attention ? {
    ...toolParameters, properties: { ...toolParameters.properties, view: { type: "string", enum: ["attention"] } },
  } : toolParameters;
  const available = [{
    type: "function", name: "read_operational", strict: true, parameters: operationParameters,
    description: "scopes: enumără; attention: priorități; request: cerere.",
  }];
  if (reports) available.push({
    type: "function", name: "read_report", strict: true,
    parameters: { ...toolParameters, properties: { ...toolParameters.properties, view: { type: "string", enum: ["report"] } } },
    description: "Raport agregat. group: dimensiune; compare: perioade.",
  });
  return reportOnly && reports ? available.filter(tool => tool.name === "read_report") : available;
}

const base = { model: solModel, store: false, service_tier: "default", truncation: "disabled",
  reasoning: { effort: "high" }, parallel_tool_calls: false } as const;

export function isOperationalQuestion(input: AiHelpQuestion): boolean {
  const intent = operationalIntent(input);
  const text = intent.text.trim().replace(/^(?:schimba subiectul|alta intrebare|de la zero)\s*[,.:!?—-]+\s*/, "");
  if (/\b(?:cum|unde)\b.*\b(?:folosesc|trimit|atasez|raportez|preiau|accesez|navighez|filtrez|organizez|gestionez)\b/.test(text)) return false;
  const presentation = aiHelpContextualPresentation(input.question);
  return !!(presentation && presentation !== "recommendation") || !!operationalConversationIntent(input)?.operation || intent.continuation || intent.attention || intent.goal === "trend" ||
    /\b(?:compara|rezuma|cate|cati|situatii necesita|activitatea|ce se intampla cu|blocaj\w*|intarzier\w*)\b/.test(text) ||
    /\b(?:raport|rapoarte)\b.*\b(?:zile|activitate|luna|comparativ|perioada|inteligent\w*)\b/.test(text) ||
    /^(?:fa-mi|genereaza|pregateste|arata-mi)\b.*\braport\w*\b/.test(text) ||
    /\b(?:task\w*|lucrar\w*|cerer\w*|sesizar\w*|aprobar\w*|sugestii|termen\w*|locati\w*|divizi\w*|workload|inbox)\b/.test(text) &&
      /^(?:ce|care|unde|arata|listeaza|da-mi|cine|situatia|starea|evolutia)\b/.test(text) &&
      !/\b(?:diferenta|inseamna|tipurile|tipuri|ghid)\b/.test(text);
}

type LocalSelectors = { location: string | null; division: string | null; subject: string | null; from: string | null };

function providerSignals(input: AiHelpQuestion, local?: LocalSelectors, goal?: ReturnType<typeof operationalIntent>["goal"]) {
  const hints = operationalHints(input);
  const previous = hints.continuation ? input.operationalContext : undefined;
  const compact = (fields: object) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== false));
  return { signals: compact({ ...hints, goal: goal ?? hints.goal }), selectors: local && compact({
    location: !!local.location, division: !!local.division, request: !!local.subject, customPeriod: !!local.from,
  }), previous: previous && compact({
    view: previous.view, state: previous.state, withinState: previous.withinState, period: previous.period,
    requestKind: previous.requestKind, group: previous.group, compare: previous.compare, reportDomain: previous.reportDomain,
  }) };
}

export function routingPayload(input: AiHelpQuestion, reports: boolean, local?: LocalSelectors) {
  const hints = operationalHints(input);
  const reportOnly = reports && (hints.topic === "report" || hints.continuation &&
    input.operationalContext?.view === "report" && operationalRequestReferences(input.question).length === 0);
  return { ...base, max_output_tokens: routingOutputLimit, tools: tools(reportOnly, hints.topic === "attention", reportOnly), tool_choice: "auto",
    instructions: "Plan din semnale. Null reține filtrul; clear îl șterge. Selectoarele se aplică local.",
    input: JSON.stringify(providerSignals(input, local)) };
}
function envelope(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const reply = body as Record<string, unknown>;
  if (typeof reply.model !== "string" ||
      reply.model !== solModel && !/^gpt-6\.2-sol-\d{4}-\d{2}-\d{2}$/.test(reply.model) ||
      reply.service_tier !== "default" || typeof reply.status !== "string" || !Array.isArray(reply.output) ||
      reply.output.length > 6) return null;
  return { model: reply.model, status: reply.status, usage: reply.usage, output: reply.output as unknown[] };
}
export function operationalUsage(body: unknown, synthesis: boolean) {
  const reply = envelope(body);
  return reply ? decodeHelpUsage(reply.usage,
    synthesis ? synthesisInputLimit : routingInputLimit,
    synthesis ? synthesisOutputLimit : routingOutputLimit) : null;
}

export function readRoute(body: unknown, reports: boolean) {
  const reply = envelope(body);
  if (!reply || reply.status !== "completed") return null;
  // Accept one completed tool call. No provider-origin arguments or reasoning are relayed.
  const item = finalProviderItem(reply.output, "function_call");
  const parsedItems = aiOperationalRoutingItemsSchema.safeParse([item]);
  const call = parsedItems.success ? parsedItems.data[0] : undefined;
  if (call?.type !== "function_call" || call.name === "read_report" && !reports) return null;
  try {
    const raw = JSON.parse(call.arguments);
    const parsed = aiOperationalRouteFiltersSchema.safeParse({ ...raw,
      from: null, to: null, location: null, division: null, assignee: null, subject: null, compareWith: null,
    });
    if (!parsed.success || (parsed.data.view === "report") !== (call.name === "read_report")) return null;
    const { clear = [], goal = null, ...filters } = parsed.data;
    return { filters, clear, goal };
  } catch { return null; }
}

function object(properties: Record<string, unknown>) {
  return { type: "object", properties, additionalProperties: false, required: Object.keys(properties) };
}
const enumProperty = (values: readonly string[]) => ({ type: "string", enum: values });
const reference = { type: "integer", minimum: 1 };
const narrativeFormat = {
  type: "json_schema", name: "operational_observations", strict: true,
  schema: object({
    observations: { type: "array", items: reference, maxItems: 8 },
    interpretations: { type: "array", items: object({ fact: reference, direction: enumProperty(aiOperationalDirections) }), maxItems: 4 },
    recommendations: { type: "array", items: object({ action: enumProperty(aiOperationalActions),
      facts: { type: "array", items: reference, minItems: 1, maxItems: 3 } }), maxItems: 4 },
  }),
};

// Fact codes are categories, never data-derived labels or identifiers.
const operationalFactCode = /^(?:(?:current_|previous_)?(?:tasks|requests|outstanding|overdue|blocked|unacknowledged|upcoming|resolved_tasks|closed_tasks|missing_due|missing_resolution|resolution_hours|problems|approvals|suggestions|pending_requests|resolved_requests|closed_requests|missing_category|recurring)|(?:delta_|percent_)(?:tasks|requests|resolution)|total|due_today|locations|divisions|inbox_actions|inbox_unread|request_status|workload_actions|workload_verification|workload_review)$/;
const groupDimensionCodes = ["location", "division", "status", "approval", "fulfillment"];

function projectedEvidence(read: OperationalRead, input: AiHelpQuestion) {
  const evidence = narrativeEvidence(read);
  const disclosure = read.disclosure;
  const comparative = read.result.filters.view === "report" && read.result.periods.length === 2;
  const asksForDiagnostics = /\b(?:calitat\w*|lips\w*|recurent\w*|fara (?:termen|rezolvare|categorie))\b/.test(operationalIntent(input).text);
  const sufficientMedian = (id: string) => (evidence.facts.find(fact => fact.id === id)?.sample ?? 0) >= 3;
  const comparableMedians = comparative && read.directions.delta_resolution !== undefined && read.directions.delta_resolution !== "insufficient" &&
    sufficientMedian("current_resolution_hours") && sufficientMedian("previous_resolution_hours");
  const facts = evidence.facts.filter(fact => operationalFactCode.test(fact.id) &&
    (!disclosure || Object.hasOwn(disclosure.facts, fact.id)) &&
    (!fact.id.endsWith("resolution_hours") || sufficientMedian(fact.id)) &&
    (!/^(?:delta|percent)_resolution$/.test(fact.id) || comparableMedians) &&
    (!comparative || asksForDiagnostics || !/^(?:current|previous)_(?:missing_due|missing_resolution|missing_category|recurring)$/.test(fact.id)));
  const groups = disclosure ? [] : evidence.groups.filter(group => groupDimensionCodes.includes(group.dimension) &&
    group.count >= 3 && (group.prior === undefined || group.prior >= 3));
  const signals = disclosure ? [] : evidence.signals.slice(0, 6);
  const references = [...facts.map(fact => fact.id), ...groups.map(group => group.id), ...signals.map(signal => signal.id)];
  const actions = evidence.actions.map(({ action, facts: sources }) => ({
    action, facts: sources.filter(id => references.includes(id)),
  })).filter(item => item.facts.length);
  return { facts, groups, signals, references, actions, directions: evidence.directions.filter(([id]) => references.includes(id)) };
}

export function synthesisPayload(input: AiHelpQuestion, local: LocalSelectors, read: OperationalRead,
  goal = operationalIntent(input).goal) {
  const evidence = projectedEvidence(read, input);
  const references = new Map(evidence.references.map((id, index) => [id, index + 1]));
  const groups: Array<[string, string, number[][]]> = [];
  for (const { subject, dimension, count, prior } of evidence.groups) {
    const last = groups.at(-1);
    const totals = prior === undefined ? [count] : [count, prior];
    if (last?.[0] === subject && last[1] === dimension) last[2].push(totals);
    else groups.push([subject, dimension, [totals]]);
  }
  // References are 1-based positions. Groups follow facts in their own section.
  // Rendered labels, actual IDs, and links stay local. Units and samples appear only where needed.
  const projected = {
    facts: evidence.facts.map(({ id, value, unit, sample }) => read.disclosure
      ? [id, read.disclosure.facts[id], unit] : [id, value,
        ...(unit === "count" && sample === undefined ? [] : [unit]), ...(sample === undefined ? [] : [sample])]),
    groups,
    directions: evidence.directions.map(([id, direction]) => [references.get(id), direction]),
    signals: evidence.signals.map(signal => [signal.kind, ...signal.values]),
    actions: evidence.actions.flatMap(({ action, facts }) => {
      const allowed = facts.flatMap(id => references.get(id) ?? []);
      return allowed.length ? [[action, allowed]] : [];
    }),
    periods: read.disclosure ? read.result.periods.map(() => "closed_month") :
      read.result.periods.map(({ from, until, observedUntil }) =>
        [Math.round((Date.parse(observedUntil ?? until) - Date.parse(from)) / 3_600_000), !!observedUntil]),
    source: read.result.filters.view,
  };
  return { ...base, max_output_tokens: synthesisOutputLimit, tool_choice: "none",
    instructions: read.disclosure
      ? "Alege dovezile relevante pentru scop. Referințele facts încep de la 1. Valorile [a,b] sunt intervale. Alege acțiuni numai din actions și citează dovezile asociate. Pentru comparație, folosește doar direcțiile verificate din directions. Separă volumul de performanță. Nu presupune ce indică datele care lipsesc."
      : "Selectează dovezile în ordinea utilității pentru scop. Referințe de la 1: facts [indicator, valoare, unitate, eșantion], fiecare grup din groups, apoi signals. Signals descriu [termene depășite, blocaje, total] ori [ore curente, ore anterioare, eșantion curent, total curent, eșantion anterior, total anterior]. Separă riscul de volum. Pentru recomandare, leagă acțiunea de semnalul de grup relevant. Pentru comparație, selectează perechea sau direcția susținută. Folosește doar direcțiile și acțiunile furnizate.",
    text: { format: narrativeFormat },
    input: JSON.stringify({ signals: providerSignals(input, local, goal), previousGoal: operationalIntent(input).previousGoal ?? undefined, evidence: projected }),
  };
}

export function readNarrativeOutcome(body: unknown, read: OperationalRead, input: AiHelpQuestion): { validation: NarrativeValidation; narrative?: AiOperationalNarrative } {
  const response = envelope(body);
  if (!response) return { validation: "envelope" };
  if (response.status !== "completed") return { validation: "incomplete" };
  const text = finalProviderText(response.output, 2_000);
  if (!text) return { validation: "message" };
  try {
    const wire: unknown = JSON.parse(text);
    if (!wire || typeof wire !== "object" || Array.isArray(wire)) return { validation: "schema" };
    const content = wire as Record<string, unknown>;
    const { references: refs, directions, actions } = projectedEvidence(read, input);
    const resolve = (ref: unknown) => typeof ref === "number" && Number.isSafeInteger(ref) ? refs[ref - 1] : undefined;
    const mapArray = (value: unknown, map: (entry: unknown) => unknown) => Array.isArray(value) ? value.map(map) : value;
    const resolveItems = (values: unknown, field: "fact" | "facts") => mapArray(values, entry => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const item = entry as Record<string, unknown>;
      return { ...item, [field]: field === "fact" ? resolve(item.fact) : mapArray(item.facts, resolve) };
    });
    const decoded = aiOperationalNarrativeSchema.safeParse({ ...content,
      observations: mapArray(content.observations, resolve),
      interpretations: resolveItems(content.interpretations, "fact"),
      recommendations: resolveItems(content.recommendations, "facts"),
    });
    if (!decoded.success || !decoded.data.observations.length && !decoded.data.interpretations.length && !decoded.data.recommendations.length ||
        read.result.periods.length === 2 && directions.length > 0 && !decoded.data.interpretations.length) {
      return { validation: "schema" };
    }
    if (!decoded.data.interpretations.every(item => directions.some(([id, direction]) => id === item.fact && direction === item.direction))) {
      return { validation: "direction" };
    }
    if (!decoded.data.recommendations.every(item => actions.some(allowed => allowed.action === item.action &&
      item.facts.every(id => allowed.facts.includes(id))))) return { validation: "recommendation" };
    return { validation: "accepted", narrative: decoded.data };
  } catch { return { validation: "schema" }; }
}
