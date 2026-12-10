import type { AiHelpQuestion, AiHelpReply, AiOperationalNarrative, AuthPrincipal } from "@barrels/contracts";
import { Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { WindowsHelpTransport, HelpTransportError, type HelpWireResult } from "./help-bridge";
import { HelpBudget } from "./help-budget";
import { restrictedHelpInput, unavailableAssistantCapability } from "./help-guides";
import { decodeHelpCount, solModel, solReasoning, type HelpModelProfile } from "./help-provider";
import {
  OperationalData, OperationalReadError, effectiveOperationalFilters, operationalError, type OperationalRead,
} from "./operational-data";
import {
  routingByteLimit, routingInputLimit, synthesisByteLimit, synthesisInputLimit, type OperationalStep,
} from "./operational-limits";
import { operationalUsage, readNarrativeOutcome, readRoute, routingPayload, synthesisPayload } from "./operational-provider";
import { operationalIntent } from "./operational-intent";
import { operationalNarrativeReason, presentOperational } from "./operational-presentation";
import { OperationalReporting } from "./operational-reporting";

interface OperationalContext {
  version: string;
  userId: string;
  reports: boolean;
  current(): Promise<AuthPrincipal | null>;
}

type Status = AiHelpReply["status"];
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
    private readonly transport: WindowsHelpTransport,
    private readonly data: OperationalData,
    @Optional() private readonly reporting?: OperationalReporting,
  ) {}

  async ask(input: AiHelpQuestion, context: OperationalContext, profile: HelpModelProfile | null): Promise<AiHelpReply> {
    const response = (status: Status, message = messages[status], data?: AiHelpReply["result"]): AiHelpReply => ({
      requestId: input.requestId, status, text: message, sources: [], ...(data ? { result: data } : {}),
    });
    if (input.contextVersion !== context.version || !await context.current()) return response("access_changed");
    if (restrictedHelpInput(input.question)) return response("guide", "Folosește exemple fictive, fără date personale sau chei de acces.");
    const unsupported = unavailableAssistantCapability(input.question, true);
    if (unsupported) return response("guide", unsupported);
    if (!profile || profile.model !== solModel || profile.effort !== solReasoning) return response("disabled");
    const intent = operationalIntent(input);
    if (requestsFormalReport(input, intent.continuation) && !context.reports) return response("clarify", operationalError.unavailable);
    const reports = context.reports && !intent.attention;
    const previous = intent.continuation ? input.operationalContext : undefined;
    if (previous?.view === "request" && previous.subject) {
      // Routing can revoke access to an individual request without changing the actor's grants.
      const actor = await context.current();
      if (!actor) return response("access_changed");
      const now = new Date();
      const lastPeriodAsOf = input.operationalPeriodAsOf ? new Date(input.operationalPeriodAsOf) : now;
      try {
        await this.data.read(actor, previous, now, lastPeriodAsOf <= now ? lastPeriodAsOf : now);
      } catch (error) {
        return response(error instanceof OperationalReadError ? "access_changed" : "unavailable");
      }
    }
    const routePayload = routingPayload(input, reports);
    if (Buffer.byteLength(JSON.stringify(routePayload)) > routingByteLimit) return response("clarify");
    let reserved = false;
    let inFlight = false;
    let narrative: AiOperationalNarrative | undefined;
    const began = Date.now();

    const finish = async (reply: AiHelpReply, uncertain = false) => {
      await this.budget.settleOperational(input.requestId, reply.status, Date.now() - began, uncertain);
      reserved = false;
      return reply;
    };
    const call = async (step: OperationalStep, perform: () => Promise<HelpWireResult>, cap: number, read?: OperationalRead) => {
      if (!await this.budget.claimOperationalStep(input.requestId, profile, step)) {
        return { failure: response("disabled"), uncertain: false };
      }
      inFlight = true;
      const started = Date.now();
      const wire = await perform();
      const elapsedMs = Date.now() - started;
      const evidence = { http: wire.http, elapsedMs, requestReference: wire.requestReference };
      if (wire.http !== 200) {
        const { status, uncertain } = rejection(wire.http);
        await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, uncertain });
        inFlight = uncertain;
        return { failure: response(status), uncertain };
      }
      if (step === "route_count" || step === "synthesis_count") {
        const countedInput = decodeHelpCount(wire.body);
        if (countedInput === undefined || countedInput > cap) {
          await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, countedInput, uncertain: true });
          return { failure: response("incomplete", "Contextul depășește limita rezervată sau nu a putut fi măsurat."), uncertain: true };
        }
        await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, countedInput });
      } else {
        const usage = operationalUsage(wire.body, step === "synthesis");
        if (!usage) {
          await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, uncertain: true });
          return { failure: response("invalid"), uncertain: true };
        }
        const providerModel = (wire.body as { model: string }).model;
        const decoded = read ? readNarrativeOutcome(wire.body) : undefined;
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

      const countedRoute = await call("route_count", () => this.transport.countOperational(routePayload, false), routingInputLimit);
      if (countedRoute.failure) return await finish(countedRoute.failure, countedRoute.uncertain);
      if (!await context.current()) return await finish(response("access_changed"));

      const routed = await call("route", () => this.transport.operational(routePayload, false, profile.timeoutMs), routingInputLimit);
      if (routed.failure) return await finish(routed.failure, routed.uncertain);
      const turn = readRoute(routed.wire.body, reports);
      if (!turn) return await finish(response("clarify"));

      const principal = await context.current();
      if (!principal) return await finish(response("access_changed"));
      const intersect = previous && previous.view === turn.filters.view && previous.state && previous.state !== "all" && intent.intersects;
      const comparison = previous?.view === "report" && intent.comparePrior;
      if (comparison && turn.filters.view !== "report") return await finish(response("clarify"));
      const otherState = previous?.state === "blocked" ? previous.withinState :
        previous?.withinState === "blocked" ? previous.state : undefined;
      const refineDeadline = previous && (previous.view === "tasks" || previous.view === "workload") &&
        intent.intersects && intent.pastDeadline && otherState !== undefined &&
        (otherState === null || ["all", "outstanding", "unresolved", "overdue"].includes(otherState));
      let proposed = intersect ? { ...turn.filters, withinState: previous.state, reset: false } : turn.filters;
      if (refineDeadline) {
        proposed = previous.state === "overdue" && previous.withinState === "blocked" ? previous :
          { ...previous, state: "blocked", withinState: "overdue", reset: false };
      }
      if (comparison) proposed = { ...previous, compare: true, reset: false };
      if (intent.attention) {
        proposed = { view: "attention", period: "today", reset: true, state: null, withinState: null, from: null, to: null,
          location: null, division: null, assignee: null, requestKind: null, subject: null, group: null, compare: null,
          reportDomain: null, compareWith: null };
      }
      const clear = intent.attention || comparison || refineDeadline ? [] : turn.clear;
      const filters = effectiveOperationalFilters(proposed, previous, clear);
      const asOf = new Date();
      const lastPeriodAsOf = input.operationalPeriodAsOf ? new Date(input.operationalPeriodAsOf) : null;
      const samePeriod = previous && filters.view === previous.view && filters.period === previous.period &&
        filters.from === previous.from && filters.to === previous.to;
      const periodAsOf = samePeriod && !proposed.reset && !intent.newPeriod &&
        lastPeriodAsOf && lastPeriodAsOf.getTime() <= asOf.getTime() ? lastPeriodAsOf : asOf;
      if (filters.view === "report" && (!reports || !this.reporting)) return await finish(response("clarify", operationalError.unavailable));
      const readForActor = (actor: AuthPrincipal) => filters.view === "report"
        ? this.reporting!.read(actor, filters, asOf, periodAsOf) : this.data.read(actor, filters, asOf, periodAsOf);
      const read = await readForActor(principal);
      const stillReadable = async () => {
        const current = await context.current();
        if (!current) return false;
        try { return (await readForActor(current)).proof === read.proof && !!await context.current(); }
        catch { return false; }
      };
      if (!await stillReadable()) return await finish(response("access_changed"));

      const present = (resultNarrative?: AiOperationalNarrative) => {
        const { text, presentation } = presentOperational(read, intent, resultNarrative);
        const data = { ...read.result, presentation, ...(resultNarrative ? { narrative: resultNarrative } : {}) };
        return response(resultNarrative ? "answered" : "incomplete", text, data);
      };
      const synthesis = synthesisPayload(routePayload.input, turn, read, reports, intent.attention);
      if (Buffer.byteLength(JSON.stringify(synthesis)) > synthesisByteLimit) {
        const partial = await finish(present());
        return await stillReadable() ? partial : response("access_changed");
      }
      const countedSynthesis = await call("synthesis_count", () => this.transport.countOperational(synthesis, true), synthesisInputLimit);
      if (countedSynthesis.failure) return await finish(countedSynthesis.failure, countedSynthesis.uncertain);
      if (!await stillReadable()) return await finish(response("access_changed"));

      const synthesized = await call("synthesis", () => this.transport.operational(synthesis, true, profile.timeoutMs), synthesisInputLimit, read);
      if (synthesized.failure) return await finish(synthesized.failure, synthesized.uncertain);
      if (!await stillReadable()) return await finish(response("access_changed"));
      const settled = await finish(present(narrative));
      return await stillReadable() ? settled : response("access_changed");
    } catch (error) {
      let reply = response(error instanceof HelpTransportError && error.code === "timeout" ? "timeout" : "unavailable");
      if (error instanceof OperationalReadError) reply = response("clarify", operationalError[error.reason]);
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
