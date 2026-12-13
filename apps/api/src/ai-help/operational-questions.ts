import { aiHelpContextualPresentation, type AiHelpQuestion, type AiHelpReply, type AiHelpRevalidation, type AiOperationalFilters, type AiOperationalNarrative, type AuthPrincipal } from "@barrels/contracts";
import { Inject, Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { AI_HELP_TRANSPORT, HelpDispatchRefused, HelpTransportError,
  operationalCountBody, type BeforeHelpDispatch, type HelpWireResult, type OperationalTransport } from "./help-bridge";
import { HelpBudget } from "./help-budget";
import { restrictedHelpInput, unavailableAssistantCapability } from "./help-guides";
import { decodeHelpCount, solModel, solReasoning, type HelpModelProfile } from "./help-provider";
import {
  OperationalData, OperationalReadError, effectiveOperationalFilters, operationalError, type OperationalRead, type OperationalTaskSelection,
} from "./operational-data";
import {
  routingByteLimit, routingInputLimit, synthesisByteLimit, synthesisInputLimit, type OperationalStep,
} from "./operational-limits";
import { operationalUsage, readNarrativeOutcome, readRoute, routingPayload, synthesisPayload } from "./operational-provider";
import { operationalConversationIntent, operationalHints, operationalIntent, refinesOperationalSelection } from "./operational-intent";
import { operationalNarrativeReason, presentOperational } from "./operational-presentation";
import { OperationalReporting } from "./operational-reporting";
import { operationalPeriods } from "./operational-periods";
import { AI_HELP_HOSTED_OPERATIONAL_EVIDENCE, type SyntheticEvidence } from "./hosted-operational-evidence";

export interface OperationalBasis {
  fact: string;
  proof: string;
  asOf: Date;
  periodAsOf: Date;
}

export interface VerifiedOperationalSelection extends OperationalTaskSelection {
  receipt: string;
}

interface OperationalContext {
  version: string;
  userId: string;
  reports: boolean;
  current(): Promise<AuthPrincipal | null>;
  activeUntil?: () => Promise<number | null>;
  basis?: OperationalBasis;
  selections?: {
    current: readonly (VerifiedOperationalSelection | undefined)[];
    previous: readonly (VerifiedOperationalSelection | undefined)[];
  };
}

// Only a server-side authority for a verified synthetic source can admit the exact read.
export const AI_HELP_SYNTHETIC_EVIDENCE = Symbol("AI_HELP_SYNTHETIC_EVIDENCE");
const analyticalGoals = new Set(["compare", "prioritize", "explain", "recommend", "trend"]);

type Status = AiHelpReply["status"];
const attentionFilters: AiOperationalFilters = {
  view: "attention", period: "today", reset: true, state: null, withinState: null, from: null, to: null,
  location: null, division: null, assignee: null, requestKind: null, subject: null, group: null, compare: null,
  reportDomain: null, compareWith: null,
};
const selectionMissing = "La ce listă te referi? Poți cere întâi o listă actualizată cu taskurile pe care vrei să le compari.";
const taskSelectionMissing = "La ce task te referi? Nu pot identifica un singur task verificabil din conversație. Poți consulta din nou lista sau preciza taskul.";
const selectionUnavailable = "Nu mai pot verifica integral selecția anterioară. Poți cere o listă actualizată cu taskurile dorite.";

function findSelection(selections: OperationalContext["selections"],
  { count, facet, earlier, allowPrior }: NonNullable<ReturnType<typeof operationalConversationIntent>>["reference"]) {
  if (!selections) return;
  const { current, previous } = selections;
  if (count === undefined && !facet) return earlier ? previous[0] : current[0];
  const candidates = earlier ? previous : allowPrior ? [...current, ...previous] : current;
  const matches = candidates.filter((item): item is VerifiedOperationalSelection =>
    !!item && (!facet || item.facet === facet) && (count === undefined || item.ids.length === count));
  const distinct = new Set(matches.map(item => [...item.ids].sort().join(",")));
  return distinct.size === 1 ? matches[0] : undefined;
}

const messages: Record<Status, string> = {
  answered: "Am consultat datele disponibile pentru selecția ta.",
  clarify: "Poți preciza ce vrei să consulți și, dacă este util, perioada sau locația?",
  guide: "Consultați secțiunea relevantă din aplicație.",
  disabled: "Consultarea prin AI este dezactivată în acest mediu.",
  unavailable: "Consultarea nu este disponibilă momentan.",
  budget: "Bugetul rămas nu acoperă această consultare.",
  busy: "Există deja o cerere în curs de procesare sau verificare.",
  duplicate: "Cererea a fost deja înregistrată.",
  timeout: "Cererea expediată a depășit timpul de așteptare. Rezultatul și consumul se verifică separat.",
  incomplete: "Faptele disponibile provin din aplicație. Interpretarea AI nu a fost validată.",
  invalid: "Cererea sau răspunsul serviciului AI nu a putut fi validat.",
  access_changed: "Sesiunea sau accesul s-a schimbat. Deschide din nou asistentul.",
  upstream_auth: "Conexiunea AI nu este disponibilă în acest mediu.",
  upstream_quota: "Serviciul AI și-a atins limita temporară.",
};

function rejection(http: number): { status: Status; uncertain: boolean } {
  if (http === 401 || http === 403) return { status: "upstream_auth", uncertain: false };
  if (http === 429) return { status: "upstream_quota", uncertain: false };
  if ([400, 404, 422].includes(http)) return { status: "invalid", uncertain: false };
  return { status: http === 408 || http === 504 ? "timeout" : "unavailable", uncertain: true };
}

export function verifiedOperationalNarrative(narrative: AiOperationalNarrative, read: OperationalRead) {
  return operationalNarrativeReason(narrative, read) === "accepted" ? narrative : null;
}

@Injectable()
export class OperationalQuestions {
  constructor(
    private readonly budget: HelpBudget,
    @Inject(AI_HELP_TRANSPORT) private readonly transport: OperationalTransport,
    private readonly data: OperationalData,
    @Optional() private readonly reporting?: OperationalReporting,
    @Optional() @Inject(AI_HELP_SYNTHETIC_EVIDENCE) private readonly syntheticEvidence?: SyntheticEvidence,
    @Optional() @Inject(AI_HELP_HOSTED_OPERATIONAL_EVIDENCE) private readonly hostedEvidence?: SyntheticEvidence,
  ) {}

  async currentProof(principal: AuthPrincipal, result: AiHelpRevalidation["results"][number], reports: boolean,
    selection?: OperationalTaskSelection) {
    const asOf = new Date(result.asOf);
    const period = result.periodAsOf ? new Date(result.periodAsOf) : asOf;
    if (selection && result.filters.view !== "tasks" || result.filters.view === "report" && (!reports || !this.reporting)) return null;
    const read = result.filters.view === "report"
      ? await this.reporting!.read(principal, result.filters, asOf, period)
      : await (selection ? this.data.read(principal, result.filters, asOf, period, selection)
        : this.data.read(principal, result.filters, asOf, period));
    return read.proof;
  }
  async ask(input: AiHelpQuestion, context: OperationalContext, profile: HelpModelProfile | null): Promise<AiHelpReply & {
    basisFact?: string; selectionCandidates?: readonly OperationalTaskSelection[];
  }> {
    const response = (status: Status, message = messages[status], data?: AiHelpReply["result"]): AiHelpReply => ({
      requestId: input.requestId, status, text: message, sources: [], ...(data ? { result: data } : {}),
    });
    if (input.contextVersion !== context.version || !await context.current()) return response("access_changed");
    if (restrictedHelpInput(input.question)) return response("guide", "Folosește exemple fictive, fără date personale sau chei de acces.");
    const unsupported = unavailableAssistantCapability(input.question, true);
    if (unsupported) return response("guide", unsupported);
    if (!profile || profile.model !== solModel || profile.effort !== solReasoning) return response("disabled");
    // The Web client applies pure presentation changes to the exact reply after revalidation.
    const presentation = aiHelpContextualPresentation(input.question);
    if (presentation && presentation !== "recommendation") {
      return response("clarify", "Deschide răspunsul pe care vrei să îl reformulez sau cere o analiză actualizată.");
    }
    const intent = operationalIntent(input);
    const conversation = operationalConversationIntent(input);
    const operation = conversation?.operation;
    const followUp = conversation?.operation === "reference";
    const durationSelections = conversation?.taskDuration
      ? conversation.reference.earlier ? context.selections?.previous : context.selections?.current : undefined;
    const invalidDurationSelection = durationSelections?.some(item => !item);
    const durationIds = new Set(durationSelections?.flatMap(item => item?.ids ?? []));
    const anchored = followUp && !invalidDurationSelection
      ? conversation.taskDuration ? (durationIds.size === 1 ? durationSelections?.[0] : undefined)
        : findSelection(context.selections, conversation.reference)
      : undefined;
    if (followUp && !anchored) {
      return response("clarify", invalidDurationSelection ? selectionUnavailable :
        conversation.taskDuration ? taskSelectionMissing : selectionMissing);
    }
    if (!context.reports && !followUp && (intent.goal === "trend" || requestsFormalReport(input, intent.continuation))) {
      return response("clarify", operationalError.unavailable);
    }
    const reports = context.reports && !intent.attention && operation !== "attention";
    const previous = !operation && intent.continuation ? input.operationalContext : undefined;
    const priorReadable = async () => {
      const actor = await context.current();
      if (!actor) return false;
      if (previous?.view !== "request" || !previous.subject) return true;
      // Routing can revoke access to one request while the actor retains the same grants.
      const now = new Date();
      const lastPeriodAsOf = input.operationalPeriodAsOf ? new Date(input.operationalPeriodAsOf) : now;
      try {
        await this.data.read(actor, previous, now, lastPeriodAsOf <= now ? lastPeriodAsOf : now);
        return !!await context.current();
      } catch (error) {
        if (error instanceof OperationalReadError) return false;
        throw error;
      }
    };
    try { if (!await priorReadable()) return response("access_changed"); }
    catch { return response("unavailable"); }
    const actor = await context.current();
    if (!actor) return response("access_changed");
    const hints = operationalHints(input);
    if (!operation && !hints.topic && !hints.continuation) return response("clarify");
    if (intent.unresolvedPeriod) {
      return response("clarify", intent.comparing
        ? "Ce intervale vrei să compar? Poți preciza două perioade comparabile, de exemplu ultimele 30 de zile față de cele 30 de zile anterioare."
        : "Ce interval vrei să consult? Poți preciza datele de început și sfârșit.");
    }
    const selectors = conversation
      ? this.data.selectLocal(actor, conversation.scopeText, !operation && intent.continuation, followUp)
      : this.data.selectLocal(actor, input.question, intent.continuation);
    const local = await selectors.catch(() => null);
    if (!local) return response("unavailable");
    const periodSelection = local.from ? { period: "custom" as const, from: local.from, to: local.to }
      : hints.period ? { period: hints.period, from: null, to: null } : undefined;
    const attention = operation === "attention" || !operation && (intent.attention || previous?.view === "attention" && !hints.topic);
    const report = !operation && reports && (hints.topic === "report" || !local.subject && previous?.view === "report");
    const comparisonDimension = local.secondLocation ? "location" : local.secondDivision ? "division" : intent.comparisonDimension;
    const temporalComparison = comparisonDimension ? intent.temporalComparison : hints.comparison;
    if (conversation && local.needsClarification) {
      const unresolvedScope = local.scopeUnresolved;
      return response("clarify", unresolvedScope
        ? "Ce locație sau divizie vrei să consulți? Alege o denumire disponibilă în filtrele tale."
        : "Poți preciza filtrul? Pentru o perioadă exactă, indică două date. Pentru o cerere, indică un singur cod disponibil.");
    }
    if (conversation?.scope === "authorized" && local.location) {
      return response("clarify", "Vrei toate locațiile autorizate sau numai locația pe care ai numit-o?");
    }
    if (followUp && (local.subject || periodSelection || conversation.scope === "authorized")) {
      return response("clarify", "Vrei să păstrez taskurile din lista anterioară sau să caut o selecție nouă cu aceste filtre?");
    }
    if (local.needsClarification || intent.newPeriod && !periodSelection || local.subject && report ||
        !followUp && (local.secondLocation || local.secondDivision) && !(reports && (report || hints.comparison)) ||
        periodSelection && !operationalPeriods({ ...periodSelection, view: report ? "report" : "tasks",
          compare: report && (temporalComparison || !comparisonDimension && previous?.compare === true) }, new Date()) ||
        attention && (local.subject || local.from || hints.period && hints.period !== "today")) {
      return response("clarify");
    }
    if (hints.topic === "requests" && /\b[A-Z]{2,6}-\d/.test(input.question) && !local.subject) return response("clarify");
    let localPlan: AiOperationalFilters | undefined;
    if (conversation?.operation === "attention") {
      if (local.secondLocation || local.secondDivision) return response("clarify", "Alege o singură locație sau divizie pentru această analiză.");
      localPlan = { ...attentionFilters, reset: false, location: local.location, division: local.division,
        assignee: hints.personal ? "me" : null, group: conversation.group, attentionFacets: [...conversation.facets] };
    } else if (conversation?.operation === "deadline") {
      if (local.secondLocation || local.secondDivision || local.subject) {
        return response("clarify", "Alege aria taskurilor, de exemplu o singură locație sau toate locațiile autorizate.");
      }
      localPlan = { ...attentionFilters, view: "tasks", period: null, reset: false, ...periodSelection,
        state: conversation.blocked ? "blocked" : conversation.active ? "outstanding" : "overdue",
        withinState: conversation.blocked ? "overdue" : null,
        location: local.location, division: local.division, assignee: hints.personal ? "me" : null,
        ...(conversation.active && !conversation.blocked ? { activePastDeadline: true } : {}),
        ...(conversation.order ? { taskOrder: "deadline" } : {}), group: conversation.group };
    } else if (anchored) {
      localPlan = { ...attentionFilters, view: "tasks", period: null, reset: false };
    }
    const routingOnly = this.transport.routingOnly === true || !this.syntheticEvidence;
    const selectionRefinement = !!previous && !local.subject && !local.secondLocation && !local.secondDivision &&
      refinesOperationalSelection(intent, !!periodSelection, local.scopeLabels ?? []);
    // Pure detail and justification re-read the established selection through the
    // canonical reader. A new selector or a new metric goes through normal planning.
    const establishedJustification = intent.justification && !hints.state && !hints.personal &&
      !intent.intersects && !intent.ranking && !!intent.previousGoal && intent.previousGoal !== "enumerate";
    const retainedSelection = routingOnly && (selectionRefinement ||
      (intent.bareElaboration || establishedJustification) && !local.location && !local.division &&
        !local.subject && !periodSelection) ? previous : undefined;
    const routePayload = localPlan || routingOnly && (intent.attention && !hints.group || retainedSelection)
      ? null : routingPayload(input, reports, routingOnly ? undefined : local);
    if (routePayload && (Buffer.byteLength(JSON.stringify(routePayload)) > routingByteLimit ||
        Buffer.byteLength(JSON.stringify(operationalCountBody(routePayload))) > routingInputLimit - 256)) return response("clarify");
    let reserved = false;
    let inFlight = false;
    let narrative: AiOperationalNarrative | undefined;
    const began = Date.now();

    const finish = async <Reply extends AiHelpReply>(reply: Reply, uncertain = false): Promise<Reply> => {
      await this.budget.settleOperational(input.requestId, reply.status, Date.now() - began, uncertain);
      reserved = false;
      return reply;
    };
    const call = async (step: OperationalStep, perform: (guard: BeforeHelpDispatch) => Promise<HelpWireResult>,
      cap: number, allowed: () => Promise<boolean>, read?: OperationalRead) => {
      if (!await this.budget.claimOperationalStep(input.requestId, profile, step)) {
        return { failure: response("disabled"), uncertain: false };
      }
      const count = step === "route_count" || step === "synthesis_count";
      let wire: HelpWireResult;
      const started = Date.now();
      try {
        wire = await perform(async () => {
          const admission = await this.budget.admitDispatch(input.requestId, context.userId, profile, step, allowed, context.activeUntil);
          if (admission !== "admitted") throw new HelpDispatchRefused(admission);
          inFlight = true;
        });
        if (!inFlight) throw new HelpTransportError("unavailable");
      } catch (error) {
        if (error instanceof HelpDispatchRefused) inFlight = false;
        const reason = error instanceof HelpDispatchRefused || error instanceof HelpTransportError ? error.code : "unavailable";
        if (!inFlight) await this.budget.cancelUndispatched(input.requestId, step, reason);
        else if (count) {
          await this.budget.recordOperationalStep(input.requestId, step, { elapsedMs: Date.now() - started, failure: reason });
          inFlight = false;
        }
        throw error;
      }
      const elapsedMs = Date.now() - started;
      const evidence = { http: wire.http, elapsedMs, requestReference: wire.requestReference };
      if (wire.http !== 200) {
        const { status, uncertain: potentiallyBillable } = rejection(wire.http);
        const uncertain = !count && potentiallyBillable;
        await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, uncertain });
        inFlight = uncertain;
        return { failure: response(status), uncertain };
      }
      if (count) {
        const countedInput = decodeHelpCount(wire.body);
        if (countedInput === undefined || countedInput > cap) {
          await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, countedInput });
          inFlight = false;
          return { failure: response("incomplete", "Contextul depășește limita rezervată sau nu a putut fi măsurat."), uncertain: false };
        }
        await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, countedInput });
      } else {
        const usage = operationalUsage(wire.body, step === "synthesis");
        if (!usage) {
          await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, uncertain: true });
          return { failure: response("invalid"), uncertain: true };
        }
        const providerModel = (wire.body as { model: string }).model;
        const decoded = read ? readNarrativeOutcome(wire.body, read, input) : undefined;
        const narrativeValidation = decoded?.narrative && read
          ? operationalNarrativeReason(decoded.narrative, read) : decoded?.validation;
        if (narrativeValidation === "accepted") narrative = decoded?.narrative;
        await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, usage, providerModel, narrativeValidation });
      }
      inFlight = false;
      return { wire };
    };

    try {
      const reservation = await this.budget.reserve(context.userId, input.requestId, profile, true);
      if (reservation !== "reserved") return response(reservation);
      reserved = true;
      if (!await context.current()) return await finish(response("access_changed"));

      let turn: ReturnType<typeof readRoute> = { filters: localPlan ?? retainedSelection ?? attentionFilters, clear: [], goal: null };
      if (routePayload) {
        const countedRoute = await call("route_count", guard => this.transport.countOperational(routePayload, false, guard), routingInputLimit, priorReadable);
        if (countedRoute.failure) return await finish(countedRoute.failure, countedRoute.uncertain);
        if (!await context.current()) return await finish(response("access_changed"));

        const routed = await call("route", guard => this.transport.operational(routePayload, false, profile.timeoutMs, guard), routingInputLimit, priorReadable);
        if (routed.failure) return await finish(routed.failure, routed.uncertain);
        turn = readRoute(routed.wire.body, routePayload.tools.some(tool => tool.name === "read_report"));
        if (!turn) return await finish(response("clarify"));
      }

      const principal = await context.current();
      if (!principal) return await finish(response("access_changed"));
      const scopeFollowUp = hints.topic === "scopes" && !!(local.location || local.division);
      const sameTopic = hints.topic === previous?.view || hints.topic === "tasks" && previous?.view === "workload";
      const followsSelection = selectionRefinement || intent.contextualPrompt || !hints.topic || scopeFollowUp || sameTopic;
      const view = localPlan?.view ?? (local.subject ? "request" : intent.attention ? "attention"
        : previous && followsSelection ? previous.view : turn.filters.view);
      const carriedGoal = selectionRefinement && view === previous?.view && view !== "scopes" &&
        intent.previousGoal !== "enumerate" && (intent.previousGoal !== "trend" || view === "report")
        ? intent.previousGoal : null;
      const goal = conversation?.operation ? conversation.goal : carriedGoal ?? (intent.goal === "consult" && view !== "scopes" &&
        (turn.goal === "recommend" || turn.goal === "explain" || turn.goal === "prioritize") ? turn.goal : intent.goal);
      const explains = goal === "explain" ? (intent.previousGoal === "explain" ? intent.previousExplanation : intent.previousGoal) : null;
      // The planner cannot substitute an enumeration or an unrelated dataset for explicit analysis.
      const rankingView = intent.ranking && (hints.topic === "tasks" || hints.topic === "requests" || hints.topic === "workload")
        ? hints.topic : null;
      if (rankingView && view !== rankingView && !(rankingView === "tasks" && view === "workload") ||
          intent.goal === "trend" && view !== "report") return await finish(response("clarify"));
      const retained = previous?.view === view ? previous : undefined;
      const intersect = retained && retained.state && retained.state !== "all" && intent.intersects;
      const comparison = previous?.view === "report" && intent.comparePrior;
      if (comparison && turn.filters.view !== "report") return await finish(response("clarify"));
      const otherState = previous?.state === "blocked" ? previous.withinState :
        previous?.withinState === "blocked" ? previous.state : undefined;
      const refineDeadline = previous && (previous.view === "tasks" || previous.view === "workload") &&
        intent.intersects && intent.pastDeadline && otherState !== undefined &&
        (otherState === null || ["all", "outstanding", "unresolved", "overdue"].includes(otherState));
      const group = comparisonDimension ?? turn.filters.group;
      const clearLocation = conversation?.scope === "authorized" || /\b(?:toate locatiile|(?:fara filtrul de|indiferent de) locati[ae])\b/.test(intent.text);
      const clearDivision = /\b(?:toate diviziile|(?:fara filtrul de|indiferent de) divizi[ae])\b/.test(intent.text);
      const clearPeriod = /\b(?:toate perioadele|(?:fara filtrul de|indiferent de) perioada)\b/.test(intent.text);
      const narrowedGroup = retained?.group === "location" && local.location || retained?.group === "division" && local.division;
      const keepContext = retained && followsSelection && !refineDeadline && !intersect && !comparison &&
        !/\b(?:fara filtrul de|extinde selectia|toate)\b/.test(intent.text);
      const explicit: Partial<AiOperationalFilters> = intent.attention ? {} : {
        ...(keepContext ? { state: hints.state ?? retained.state,
          withinState: hints.state && hints.state !== retained.state ? null : retained.withinState,
          subject: retained.subject, assignee: retained.assignee, requestKind: retained.requestKind,
          reportDomain: retained.reportDomain, group: retained.group, compareWith: retained.compareWith,
          compare: report && temporalComparison ? true : retained.compare } : {}),
        ...(local.location || previous ? { location: local.location ?? (clearLocation ? null : previous!.location) } : {}),
        ...(local.division || previous ? { division: local.division ?? (clearDivision ? null : previous!.division) } : {}),
        ...(local.subject ? { subject: local.subject } : {}),
        ...(periodSelection ?? (previous ? { period: clearPeriod ? null : previous.period,
          from: clearPeriod ? null : previous.from, to: clearPeriod ? null : previous.to } : {})),
        ...(hints.personal ? { assignee: "me" } : {}),
        ...(local.secondDivision || local.secondLocation ? { group,
          compareWith: group === "division" ? local.secondDivision : local.secondLocation } :
          narrowedGroup || retained?.group === "location" && clearLocation || retained?.group === "division" && clearDivision ? { compareWith: null } : {}),
      };
      if (!anchored && (local.secondDivision || local.secondLocation) && view !== "report") return await finish(response("clarify"));
      const planned = { ...turn.filters, view, reset: retained ? false : turn.filters.reset,
        compare: view === "report" && hints.comparison ? true : turn.filters.compare };
      let proposed = intersect ? { ...planned, withinState: retained.state, reset: false } : planned;
      if (refineDeadline) {
        proposed = previous.state === "overdue" && previous.withinState === "blocked" ? previous :
          { ...previous, state: "blocked", withinState: "overdue", reset: false };
      }
      if (comparison) proposed = { ...previous, compare: true, reset: false };
      if (intent.attention) proposed = { ...attentionFilters, group: hints.group, location: local.location,
        division: local.division, assignee: hints.personal ? "me" : null };
      const clear = intent.attention || comparison || refineDeadline || intent.contextualAnalysis || selectionRefinement ? [] : turn.clear;
      const rankingScope = rankingView ? {
        ...(hints.group ? { group: hints.group } : {}), ...(hints.state ? { state: hints.state } : {}),
        ...(rankingView === "requests" && hints.problems ? { requestKind: "PROBLEM_REPORT" as const } : {}),
      } : {};
      const issuesScope = view === "requests" && hints.problems && intent.goal === "prioritize"
        ? { requestKind: "PROBLEM_REPORT" as const, state: "outstanding" as const } : {};
      const trendScope = intent.goal === "trend" && !/\b(?:cerer\w*|sesizar\w*|problem\w*)\b/.test(intent.text)
        ? { reportDomain: "tasks" as const } : {};
      const comparisonScope = view === "report" && comparisonDimension
        ? { group: comparisonDimension, compare: temporalComparison,
          ...(retained?.group !== comparisonDimension && !local.secondLocation && !local.secondDivision ? { compareWith: null } : {}) }
        : {};
      const fixedTopic = hints.topic && ["tasks", "requests", "workload", "inbox", "decisions"].includes(hints.topic);
      if (conversation && !localPlan && !previous && !local.subject && fixedTopic && view !== hints.topic) {
        return await finish(response("clarify", "Ce vrei să consulți mai întâi? Poți preciza lista de taskuri, cererile sau situațiile din Inbox."));
      }
      const statedTaskFilter = conversation && !localPlan && (view === "tasks" || view === "workload") && hints.state
        ? { state: hints.state, withinState: keepContext && hints.state === retained.state ? retained.withinState : null } : {};
      const filters = localPlan ?? effectiveOperationalFilters(proposed, previous, clear, {
        ...explicit, ...comparisonScope, ...rankingScope, ...issuesScope, ...trendScope, ...statedTaskFilter,
      });
      const asOf = new Date();
      const lastPeriodAsOf = input.operationalPeriodAsOf ? new Date(input.operationalPeriodAsOf) : null;
      const samePeriod = previous && filters.view === previous.view && filters.period === previous.period &&
        filters.from === previous.from && filters.to === previous.to;
      const periodAsOf = samePeriod && !proposed.reset && !intent.newPeriod &&
        lastPeriodAsOf && lastPeriodAsOf.getTime() <= asOf.getTime() ? lastPeriodAsOf : asOf;
      if (filters.view === "report" && (!reports || !this.reporting)) return await finish(response("clarify", operationalError.unavailable));
      let selection = { filters, asOf, periodAsOf };
      const readForActor = (actor: AuthPrincipal, scope = selection) => scope.filters.view === "report"
        ? this.reporting!.read(actor, scope.filters, scope.asOf, scope.periodAsOf)
        : anchored ? this.data.read(actor, scope.filters, scope.asOf, scope.periodAsOf, anchored)
          : this.data.read(actor, scope.filters, scope.asOf, scope.periodAsOf);
      const previousBasis = establishedJustification && retainedSelection && retainedSelection.view === view
        ? context.basis : undefined;
      let trustedFact: string | undefined;
      let baseRead: OperationalRead | undefined;
      if (previousBasis && retainedSelection) {
        const previousSelection = { filters: retainedSelection, asOf: previousBasis.asOf, periodAsOf: previousBasis.periodAsOf };
        try {
          const fresh = await readForActor(principal, previousSelection);
          if (fresh.proof === previousBasis.proof) {
            trustedFact = previousBasis.fact;
            baseRead = fresh;
            selection = previousSelection;
          }
        } catch (error) {
          if (!(error instanceof OperationalReadError)) throw error;
        }
      }
      const read = baseRead ?? await readForActor(principal);
      if (anchored) {
        const matchesScopes = (ids: (string | null)[], actual: (string | null | undefined)[]) => {
          const named = ids.filter(id => id !== null);
          return !named.length || named.every(id => actual.includes(id)) && actual.every(id => id != null && named.includes(id));
        };
        if (!matchesScopes([local.location, local.secondLocation], read.taskDetails?.map(task => task.locationId) ?? []) ||
            !matchesScopes([local.division, local.secondDivision], read.taskDetails?.map(task => task.divisionId) ?? [])) {
          return await finish(response("clarify", "Locațiile sau diviziile precizate nu corespund listei pe care o pot verifica. Vrei să consulți o listă nouă pentru acea arie?"));
        }
      }
      const evidence = routingOnly ? this.hostedEvidence : this.syntheticEvidence;
      const stillReadable = async (requiredEvidence?: SyntheticEvidence) => {
        const current = await context.current();
        if (!current) return false;
        try {
          const fresh = await readForActor(current);
          return fresh.proof === read.proof && (!requiredEvidence || requiredEvidence.has(fresh)) && !!await context.current();
        } catch { return false; }
      };
      const certified = () => evidence?.has(read) === true;
      const present = (resultNarrative?: AiOperationalNarrative, attempted = false) => {
        const { text, presentation, tables, basisFact } = presentOperational(read,
          { ...intent, goal, advise: intent.advise || goal === "recommend" || goal === "prioritize",
            contextualAnalysis: intent.contextualAnalysis || selectionRefinement,
            previousGoal: explains ?? intent.previousGoal }, resultNarrative, trustedFact,
          anchored ? conversation?.criteria : undefined, conversation?.taskDuration === true);
        const data = { ...read.result, tables, presentation, ...(resultNarrative ? { narrative: resultNarrative } : {}) };
        const { group, taskOrder, activePastDeadline } = data.filters;
        const groupedPoint = data.filters.view !== "attention" && group && group !== "none" &&
          presentation.detail === "point" && !taskOrder && !activePastDeadline;
        const shownIds = !groupedPoint && new Set(tables.flatMap(table => table.rows.flatMap(row =>
          row.destination?.route === "tasks" ? [row.destination.id] : [])));
        const selectionCandidates = conversation && shownIds && read.selections?.filter(item => item.ids.every(id => shownIds.has(id)));
        return {
          ...response(resultNarrative || !attempted ? "answered" : "incomplete", text, data),
          ...(input.revalidation ? { operationalProof: read.proof } : {}),
          ...(selectionCandidates && selectionCandidates.length ? { selectionCandidates } : {}),
          ...(anchored ? { operationalSelection: anchored.receipt, operationalSelections: [anchored.receipt] } : {}),
          ...(input.operationalBasis !== undefined && basisFact ? { basisFact } : {}),
          ...(input.operationalObjective !== undefined ? { operationalObjective: { goal, ...(explains ? { explains } : {}) } } : {}),
        };
      };
      const settleAndVerify = async (reply: AiHelpReply & { basisFact?: string }, uncertain = false) => {
        const settled = await finish(reply, uncertain);
        return await stillReadable() ? settled : response("access_changed");
      };
      if (!routePayload || !certified() || routingOnly && !analyticalGoals.has(goal) ||
          read.disclosure && (input.operationalBasis === undefined || input.revalidation !== true)) return await settleAndVerify(present());
      const synthesisReadable = async () => certified() && await stillReadable(evidence) && certified();
      if (!await synthesisReadable()) return await finish(response("access_changed"));
      const synthesis = synthesisPayload(input, local, read, goal);
      if (evidence?.seal && !evidence.seal(read, synthesis)) return await settleAndVerify(present());
      if (Buffer.byteLength(JSON.stringify(synthesis)) > synthesisByteLimit ||
          Buffer.byteLength(JSON.stringify(operationalCountBody(synthesis))) > synthesisInputLimit - 256) {
        return await settleAndVerify(present());
      }

      const factualFallback = async (failure: AiHelpReply, uncertain: boolean) => {
        if (failure.status === "access_changed" || failure.status === "disabled") return await finish(failure, uncertain);
        await finish(failure, uncertain);
        return await stillReadable() ? present(undefined, true) : response("access_changed");
      };
      try {
        const counted = await call("synthesis_count", guard => this.transport.countOperational(synthesis, true, guard), synthesisInputLimit, synthesisReadable);
        if (counted.failure) return await factualFallback(counted.failure, counted.uncertain);
        if (!await synthesisReadable()) return await finish(response("access_changed"));
        const synthesized = await call("synthesis", guard => this.transport.operational(synthesis, true, profile.timeoutMs, guard),
          synthesisInputLimit, synthesisReadable, read);
        if (synthesized.failure) return await factualFallback(synthesized.failure, synthesized.uncertain);
      } catch (error) {
        if (!(error instanceof HelpTransportError)) throw error;
        return await factualFallback(response(error.code === "timeout" ? "timeout" : "unavailable"), inFlight);
      }
      if (!await synthesisReadable()) return await finish(response("access_changed"));
      return await settleAndVerify(present(narrative, true));
    } catch (error) {
      let reply = response(error instanceof HelpTransportError && error.code === "timeout" ? "timeout" : "unavailable");
      if (error instanceof HelpDispatchRefused) reply = response(error.code);
      if (error instanceof OperationalReadError) reply = response("clarify", anchored ? selectionUnavailable : operationalError[error.reason]);
      if (error && typeof error === "object" && (error as { code?: string }).code === "57014") {
        reply = response("clarify", operationalError.narrow);
      }
      if (error instanceof ServiceUnavailableException) {
        const details = error.getResponse();
        if (typeof details === "object" && (details as { error?: string }).error === "attention_read_limit") {
          reply = response("clarify", operationalError.narrow);
        }
      }
      if (reserved) {
        try { return await finish(reply, inFlight); } catch { /* Persistence keeps the outstanding reservation. */ }
      }
      return reply;
    }
  }
}

function requestsFormalReport(input: AiHelpQuestion, continuation: boolean) {
  return /\b(?:raport(?:ul|e|ele)?|statistic\w*|compar\w*|tendint\w*)\b/i.test(
    input.question.normalize("NFKD").replace(/\p{M}/gu, ""),
  ) || continuation && input.operationalContext?.view === "report";
}
