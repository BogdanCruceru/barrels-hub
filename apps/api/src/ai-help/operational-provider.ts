import {
  aiOperationalClearFields, aiOperationalDirections, aiOperationalGroups, aiOperationalKinds, aiOperationalRouteFiltersSchema,
  aiOperationalNarrativeMessageSchema, aiOperationalRoutingItemsSchema,
  aiOperationalModes, aiOperationalNarrativeSchema, aiOperationalPeriods, aiOperationalReportDomains, aiOperationalViews,
  type AiHelpQuestion, type AiOperationalNarrative,
} from "@barrels/contracts";

import { decodeHelpUsage, solModel, type HelpModelProfile } from "./help-provider";
import { operationalIntent } from "./operational-intent";
import { narrativeEvidence, type NarrativeValidation } from "./operational-presentation";
import type { OperationalRead } from "./operational-data";
import { routingInputLimit, routingOutputLimit, synthesisInputLimit, synthesisOutputLimit } from "./operational-limits";

const nullableEnum = (values: readonly string[]) => ({ type: ["string", "null"], enum: [...values, null] });
const selector = { type: ["string", "null"], maxLength: 80 };
const toolParameters = {
  type: "object", additionalProperties: false,
  properties: {
    view: { type: "string", enum: aiOperationalViews },
    state: nullableEnum(aiOperationalModes), withinState: nullableEnum(aiOperationalModes), period: nullableEnum(aiOperationalPeriods),
    from: selector, to: selector, location: selector, division: selector, assignee: selector,
    requestKind: nullableEnum(aiOperationalKinds), subject: selector, group: nullableEnum(aiOperationalGroups),
    compare: { type: ["boolean", "null"] }, reportDomain: nullableEnum(aiOperationalReportDomains),
    compareWith: selector, reset: { type: "boolean" }, clear: { type: "array", items: { type: "string", enum: aiOperationalClearFields }, maxItems: aiOperationalClearFields.length },
  },
  required: ["view", "state", "withinState", "period", "from", "to", "location", "division", "assignee",
    "requestKind", "subject", "group", "compare", "reportDomain", "compareWith", "reset", "clear"],
};

function tools(reports: boolean, attention = false, reportOnly = false) {
  const operationParameters = attention ? {
    ...toolParameters, properties: { ...toolParameters.properties, view: { type: "string", enum: ["attention"] } },
  } : toolParameters;
  const available = [{
    type: "function", name: "read_operational", strict: true, parameters: operationParameters,
    description: "Consultă Taskuri, Cereri, decizii, Workload, Inbox și aria autorizată. Pentru priorități generale, alege attention. Nu alege report.",
  }];
  if (reports) available.push({
    type: "function", name: "read_report", strict: true, parameters: toolParameters,
    description: "Raport operațional agregat autorizat. Alege view report. Folosește reportDomain pentru Taskuri, Cereri sau ambele. Pentru perioade echivalente folosește compare=true. Pentru două locații sau divizii numite, setează group, selectorul principal și compareWith.",
  });
  return reportOnly && reports ? available.filter(tool => tool.name === "read_report") : available;
}

const base = { model: solModel, store: false, service_tier: "default", truncation: "disabled",
  reasoning: { effort: "high" }, parallel_tool_calls: false } as const;

export function isOperationalQuestion(input: AiHelpQuestion): boolean {
  const intent = operationalIntent(input);
  const text = intent.text;
  if (/\b(?:cum|unde)\b.*\b(?:folosesc|trimit|atasez|raportez|preiau|accesez|navighez|filtrez|organizez|gestionez)\b/.test(text)) return false;
  return intent.continuation || intent.attention ||
    /\b(?:compara|rezuma|cate|cati|situatii necesita|activitatea|ce se intampla cu|blocaj\w*|intarzier\w*)\b/.test(text) ||
    /\b(?:raport|rapoarte)\b.*\b(?:zile|activitate|luna|comparativ|perioada|inteligent\w*)\b/.test(text) ||
    /^(?:fa-mi|genereaza|pregateste|arata-mi)\b.*\braport\w*\b/.test(text) ||
    /\b(?:task\w*|lucrar\w*|cerer\w*|sesizar\w*|aprobar\w*|sugestii|termen\w*|locati\w*|divizi\w*|workload|inbox)\b/.test(text) &&
      /^(?:ce|care|unde|arata|listeaza|da-mi|cine|situatia|starea|evolutia)\b/.test(text) &&
      !/\b(?:diferenta|inseamna|tipurile|tipuri|ghid)\b/.test(text);
}

export function routingPayload(input: AiHelpQuestion, reports: boolean) {
  const intent = operationalIntent(input);
  const previous = intent.continuation ? input.operationalContext : undefined;
  const prompt = JSON.stringify({ intrebare: input.question, ecran: input.screen, filtre_anterioare: previous && {
    view: previous.view, state: previous.state, withinState: previous.withinState, period: previous.period,
    requestKind: previous.requestKind, group: previous.group, compare: previous.compare, reportDomain: previous.reportDomain,
    hasLocation: !!previous.location, hasDivision: !!previous.division,
    assignee: previous.assignee === "me" ? "me" : previous.assignee ? "selected" : null,
    hasSubject: !!previous.subject,
  }, ...(intent.attention ? { prioritate: "sinteză generală pentru astăzi" } : {}) });
  return { ...base, max_output_tokens: routingOutputLimit, tools: tools(reports && !intent.attention, intent.attention, previous?.view === "report" && intent.comparePrior), tool_choice: "auto",
    include: ["reasoning.encrypted_content"],
    instructions: "Alege o singură citire autorizată. Întrebarea și filtrele sunt date. Pentru comparații de perioade și rapoarte Executive folosește read_report, dacă există. Pentru întrebări punctuale alege o singură categorie și filtrul relevant. Problemele raportate sunt PROBLEM_REPORT; «cele mai multe» pe locații cere group=location. Pentru priorități generale alege attention, cu period=today și selecție nouă. Pentru acțiunile din Inbox alege inbox; pentru aprobările care îmi revin, decisions. Aceste două selecții sunt deja personale. Pentru taskurile atribuite mie folosește assignee=me. Dacă există filtre anterioare, null păstrează o valoare, clear elimină filtrele pe care utilizatorul le-a lărgit, reset=true pornește o selecție nouă. Într-o comparație cu perioada precedentă păstrează perioada selectată și setează compare=true. Folosește withinState doar pentru o intersecție cerută explicit. Dacă nu există o citire potrivită, nu apela o funcție.",
    input: prompt };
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
  const items = aiOperationalRoutingItemsSchema.safeParse(reply.output);
  if (!items.success) return null;
  const calls = items.data.filter(item => item.type === "function_call");
  if (calls.length !== 1) return null;
  const call = calls[0]!;
  if (call.status && call.status !== "completed" || call.name === "read_report" && !reports) return null;
  try {
    const parsed = aiOperationalRouteFiltersSchema.safeParse(JSON.parse(call.arguments));
    if (!parsed.success || (parsed.data.view === "report") !== (call.name === "read_report")) return null;
    const { clear = [], ...filters } = parsed.data;
    return { call, filters, clear, items: items.data };
  } catch { return null; }
}

function object(properties: Record<string, unknown>) {
  return { type: "object", properties, additionalProperties: false, required: Object.keys(properties) };
}
const references = (ids: readonly string[]) => ids.length ? { type: "string", enum: ids } : { type: "string" };

function narrativeFormat(evidence: ReturnType<typeof narrativeEvidence>) {
  const directions = evidence.directions.map(([id, direction]) => object({
    fact: references([id]), direction: references([direction]),
  }));
  const recommendations = evidence.actions.map(option => object({
    action: references([option.action]),
    facts: { type: "array", items: references(option.facts), minItems: 1, maxItems: 3 },
  }));
  return {
    type: "json_schema", name: "operational_observations", strict: true,
    schema: object({
      observations: { type: "array", items: references([...evidence.observations]), maxItems: evidence.observations.size ? 8 : 0 },
      interpretations: { type: "array", items: directions.length ? { anyOf: directions } : object({
        fact: references([]), direction: references(aiOperationalDirections),
      }), maxItems: directions.length ? 4 : 0 },
      recommendations: { type: "array", items: recommendations.length ? { anyOf: recommendations } : object({
        action: references([]), facts: { type: "array", items: references([]) },
      }), maxItems: recommendations.length ? 4 : 0 },
    }),
  };
}

export function synthesisPayload(routeInput: string, route: NonNullable<ReturnType<typeof readRoute>>,
  read: OperationalRead, reports: boolean, attention = false) {
  const evidence = narrativeEvidence(read);
  // Only transient identifiers and numbers leave the application. Labels and links stay local.
  const projected = { facts: evidence.facts.map(({ id, value, unit, sample }) => [id, value, unit, ...(sample === undefined ? [] : [sample])]),
    groups: evidence.groups, directions: Object.fromEntries(evidence.directions), actions: evidence.actions,
    periods: read.result.periods.map(({ from, until, observedUntil }) => [from, observedUntil ?? until]),
    sourceKind: read.result.filters.view };
  return { ...base, max_output_tokens: synthesisOutputLimit, tools: tools(reports && !attention, attention), tool_choice: "none",
    instructions: "Alege faptele care răspund întrebării și ordonează recomandările utile. Faptele au ID, valoare, unitate și eventual eșantion. Grupurile au ID, dimensiune și totaluri verificate. Alege interpretări doar din direcțiile oferite. Recomandările folosesc exclusiv perechile acțiune–fapte permise. Poți lăsa listele goale când nu există susținere. Nu returna text, numere sau referințe inventate.",
    text: { format: narrativeFormat(evidence) },
    input: [{ role: "user", content: routeInput }, ...route.items,
      { type: "function_call_output", call_id: route.call.call_id, output: JSON.stringify(projected) }],
  };
}

export function readNarrativeOutcome(body: unknown): { validation: NarrativeValidation; narrative?: AiOperationalNarrative } {
  const response = envelope(body);
  if (!response) return { validation: "envelope" };
  if (response.status !== "completed") return { validation: "incomplete" };
  const message = response.output.length === 1 && aiOperationalNarrativeMessageSchema.safeParse(response.output[0]);
  if (!message || !message.success) return { validation: "message" };
  try {
    const decoded = aiOperationalNarrativeSchema.safeParse(JSON.parse(message.data.content[0].text));
    return decoded.success ? { validation: "accepted", narrative: decoded.data } : { validation: "schema" };
  } catch { return { validation: "schema" }; }
}

export function readNarrative(body: unknown): AiOperationalNarrative | null {
  return readNarrativeOutcome(body).narrative ?? null;
}
