import type { AiHelpQuestion, AiHelpReply, AiOperationalResult, AuthPrincipal } from "@barrels/contracts";
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { AI_HELP_TRANSPORT, HelpDispatchRefused, HelpTransportError, type AiHelpTransport, type HelpWireResult } from "./help-bridge";
import { AI_HELP_SEMANTIC_QUALIFICATION, semanticPayloadBytes, type HostedSemanticQualification } from "./hosted-semantic-qualification";
import { HelpBudget, type JournalStep } from "./help-budget";
import { decodeHelpCount, decodeHelpUsage, localAiHelpEligible, type HelpModelProfile } from "./help-provider";
import { OperationalReadError, type OperationalTaskSelection } from "./operational-data";
import { semanticRounds } from "./operational-limits";
import { decodeSemanticAnswer, exactSemanticProfile, semanticEvidencePayload, semanticPayload, semanticWireBody,
  semanticWireCall, type SemanticCall, type SemanticFormat, type SemanticRoundItem } from "./semantic-provider";
import { SemanticReads, semanticFilters, semanticText, type SemanticEvidence, type SemanticPlan,
  type SemanticTarget } from "./semantic-reads";

export const semanticReceiptLifetimeMs = 3_600_000;
const maxTurnMs = 35_000;
const maxEvidence = 4;
type Status = AiHelpReply["status"];
export type SemanticProof = { plan: SemanticPlan; proof: string };
export type SemanticContext = { reads: SemanticProof[]; question: string };
type SemanticOutcome = { reply: AiHelpReply; evidence: SemanticProof[]; fromModel: boolean };
type TurnContext = {
  userId: string; version: string; reports: boolean;
  current(): Promise<AuthPrincipal | null>;
  activeUntil(): Promise<number | null>;
  previous?: SemanticContext;
  legacySelections?: OperationalTaskSelection[];
  presentation?: SemanticFormat;
};

const messages: Partial<Record<Status, string>> = {
  access_changed: "Accesul sau datele verificate s-au schimbat. Actualizează selecția înainte de a continua.",
  disabled: "Analiza semantică este momentan dezactivată.",
  unavailable: "Analiza semantică nu este disponibilă momentan. Poți consulta ghidurile asistentului.",
  busy: "Există deja o cerere în curs de procesare sau verificare.",
  budget: "Bugetul rămas nu acoperă această analiză.",
  duplicate: "Această întrebare a fost deja înregistrată.",
  timeout: "Analiza nu s-a încheiat în timpul disponibil.",
  invalid: "Nu am putut valida răspunsul sau consultarea solicitată.",
  clarify: "Am nevoie de o selecție sau de un obiect operațional verificabil.",
  incomplete: "Analiza GPT nu a putut fi finalizată. Poți reformula sau consulta ghidurile asistentului.",
  upstream_auth: "Conexiunea cu serviciul de analiză este indisponibilă.",
  upstream_quota: "Serviciul de analiză și-a atins limita temporară.",
};

function evidenceFor(reads: readonly SemanticEvidence[]): SemanticProof[] {
  return reads.map(({ plan, proof }) => ({ plan, proof }));
}

function combineResults(reads: readonly SemanticEvidence[]): AiOperationalResult | undefined {
  const basis = reads[0]?.result;
  if (!basis) return;
  const tables = new Map<string, AiOperationalResult["tables"][number]>();
  for (const { result } of reads) {
    for (const table of result.tables) {
      // Only canonical data and destinations are rendered as facts and links.
      tables.set(JSON.stringify([table.title, table.rows.map(row => row.destination ?? row.cells)]), table);
    }
  }
  return {
    ...basis, title: "Analiză operațională",
    sources: [...new Set(reads.flatMap(read => read.result.sources))].slice(0, 5),
    tables: [...tables.values()].slice(0, 4),
    limits: [...new Set(reads.flatMap(read => read.result.limits))].slice(0, 12),
  };
}

function statusForWire(http: number): Status {
  if (http === 429) return "upstream_quota";
  if (http === 401 || http === 403) return "upstream_auth";
  if (http === 408 || http === 504) return "timeout";
  return [400, 404, 422].includes(http) ? "invalid" : "unavailable";
}

@Injectable()
export class SemanticQuestions {
  constructor(private readonly budget: HelpBudget, private readonly reader: SemanticReads,
    @Inject(AI_HELP_TRANSPORT) private readonly transport: AiHelpTransport,
    @Optional() @Inject(AI_HELP_SEMANTIC_QUALIFICATION) private readonly qualification?: HostedSemanticQualification | null) {}

  async available(profile: HelpModelProfile | null, userId?: string) {
    const eligible = this.transport.routingOnly ? this.qualification?.active(userId) : localAiHelpEligible(process.env);
    return exactSemanticProfile(profile) && process.env.AI_HELP_V3_ENABLED === "true" &&
      !!eligible && !!this.transport.semantic && await this.budget.semanticReady().catch(() => false);
  }

  async verified(previous: readonly SemanticProof[], actor: AuthPrincipal, reports: boolean) {
    const reads: SemanticEvidence[] = [];
    for (const { plan, proof } of previous) {
      try {
        const current = await this.reader.read(actor, plan, reports);
        if (current.proof !== proof || (this.qualification && !this.qualification.permitsRead(current))) return null;
        reads.push(current);
      } catch (error) {
        if (error instanceof OperationalReadError || error instanceof NotFoundException || error instanceof ForbiddenException || error instanceof BadRequestException) return null;
        throw error;
      }
    }
    return reads;
  }

  private plan(call: SemanticCall, asOf: string, reads: readonly SemanticEvidence[], previousCount: number): SemanticPlan | null {
    if (call.kind === "details") {
      if (call.taskCode) return { kind: "details", asOf, targets: [], taskCode: call.taskCode, detail: call.detail };
      const byRef = new Map<string, SemanticTarget>();
      for (const [i, read] of reads.entries()) {
        const rows = i < previousCount ? read.rows : read.projectionRows ?? read.rows;
        for (const row of rows) if (row.target) byRef.set("S" + (i + 1) + row.ref, row.target);
      }
      const targets = call.refs.flatMap(ref => {
        const target = byRef.get(ref);
        return target ? [target] : [];
      });
      if (targets.length !== call.refs.length || new Set(targets.map(target => target.route + ":" + target.id)).size !== targets.length) return null;
      return { kind: "details", asOf, targets, detail: call.detail };
    }
    const previous = reads.slice(0, previousCount);
    if (call.scope === "previous") {
      if (call.filters.view !== "tasks" || call.filters.location || call.filters.division || call.filters.assignee ||
          call.filters.from || call.filters.to || call.filters.subject || call.filters.period && call.filters.period !== "any" ||
          call.filters.requestKind && call.filters.requestKind !== "all") return null;
      const facet = call.filters.state === "overdue" || call.filters.state === "blocked" || call.filters.state === "unacknowledged"
        ? call.filters.state : "tasks";
      const selection = previous.toReversed().flatMap(read => read.selections).find(item => item.facet === facet);
      if (!selection) return null;
      return { kind: "read", asOf, filters: semanticFilters({ view: "tasks", group: call.filters.group }), selection };
    }
    const exclude = call.scope === "other_locations" ? [...new Set(previous.flatMap(read => read.locations))].sort() : [];
    if (call.scope === "other_locations" && (!exclude.length || !["tasks", "requests", "workload", "scopes"].includes(call.filters.view))) return null;
    return { kind: "read", asOf, filters: call.filters, ...(exclude.length ? { exclude } : {}) };
  }

  async ask(input: AiHelpQuestion, context: TurnContext, profile: HelpModelProfile): Promise<SemanticOutcome> {
    const started = Date.now();
    const qualification = this.qualification;
    const asOf = qualification?.asOf ?? new Date(started).toISOString();
    const reads: SemanticEvidence[] = [];
    let priorCount = 0;
    const produce = (status: Status, text?: string, include = false, fromModel = false, cited?: ReadonlySet<number>): SemanticOutcome => {
      const currentReads = reads.slice(priorCount);
      const citedPrevious = reads.slice(0, priorCount).filter((_read, i) => cited?.has(i + 1));
      const result = include ? combineResults([...currentReads, ...citedPrevious]) : undefined;
      return {
        reply: { requestId: input.requestId, status, text: text || (status === "incomplete" && result
          ? "Analiza GPT nu a putut fi finalizată. Mai jos sunt datele verificate pentru întrebarea curentă." : messages[status]) || messages.unavailable!,
          sources: [], ...(result ? { result } : {}) },
        evidence: result ? evidenceFor(reads) : [], fromModel,
      };
    };
    if (input.contextVersion !== context.version) return produce("access_changed");
    if (this.transport.routingOnly && !qualification?.permitsQuestion(context.userId, input.question)) return produce("disabled");

    let reserved = false;
    let uncertain = false;
    const finish = async (outcome: SemanticOutcome): Promise<SemanticOutcome> => {
      await this.budget.settleOperational(input.requestId, outcome.reply.status, Date.now() - started, uncertain);
      reserved = false;
      if (outcome.reply.result && !await stillReadable()) return produce("access_changed");
      return outcome;
    };
    const stillReadable = async () => {
      const actor = await context.current();
      return !!actor && !!await this.verified(evidenceFor(reads), actor, context.reports) && !!await context.current();
    };

    const dispatch = async (step: JournalStep, payload: Record<string, unknown>, count: boolean, timeoutMs: number) => {
      const stageStart = Date.now();
      if (!await this.budget.claimOperationalStep(input.requestId, profile, step)) throw new HelpDispatchRefused("disabled");
      let sent = false;
      let wire: HelpWireResult;
      try {
        wire = await this.transport.semantic!(payload, count, timeoutMs, async () => {
          const decision = await this.budget.admitDispatch(input.requestId, context.userId, profile, step, stillReadable, context.activeUntil);
          if (decision !== "admitted") throw new HelpDispatchRefused(decision);
          if (Date.now() - started >= maxTurnMs) throw new HelpTransportError("timeout");
          sent = true;
        });
      } catch (error) {
        if (error instanceof HelpDispatchRefused) sent = false;
        if (!sent) await this.budget.cancelUndispatched(input.requestId, step,
          error instanceof HelpDispatchRefused || error instanceof HelpTransportError ? error.code : "unavailable");
        else if (count) await this.budget.recordOperationalStep(input.requestId, step, { elapsedMs: Date.now() - stageStart,
          failure: error instanceof HelpTransportError ? error.code : "unavailable" });
        else uncertain = true;
        throw error;
      }
      if (!sent) {
        await this.budget.cancelUndispatched(input.requestId, step, "unavailable");
        throw new HelpTransportError("unavailable");
      }
      uncertain = true; // Until the response metadata is durably journaled.
      const evidence = { http: wire.http, elapsedMs: Date.now() - stageStart, requestReference: wire.requestReference };
      if (wire.http === 200) return { wire, evidence, status: null };
      const possiblyCharged = !count && ![400, 401, 403, 404, 422, 429].includes(wire.http);
      await this.budget.recordOperationalStep(input.requestId, step, { ...evidence, uncertain: possiblyCharged });
      uncertain = possiblyCharged;
      return { wire, evidence, status: statusForWire(wire.http) };
    };

    try {
      const actor = await context.current();
      if (!actor) return produce("access_changed");
      if (context.previous) {
        const prior = await this.verified(context.previous.reads, actor, context.reports);
        if (!prior || !await context.current()) return produce("access_changed");
        // Preserve the most recent bounded selection and any detail required to interpret it.
        reads.push(...prior.slice(-2));
      } else {
        for (const selection of context.legacySelections ?? []) {
          const plan: SemanticPlan = { kind: "read", asOf, filters: semanticFilters({ view: "tasks" }), selection };
          reads.push(await this.reader.read(actor, plan, context.reports));
        }
      }
      if (qualification && !reads.every(read => qualification.permitsRead(read))) return produce("access_changed");
      priorCount = reads.length;
      const previous = priorCount ? {
        question: qualification ? undefined : context.previous?.question.slice(0, 240),
        sources: reads.map((read, i) => semanticEvidencePayload(read, i + 1, true).output),
      } : undefined;
      const reservation = await this.budget.reserve(context.userId, input.requestId, profile, "semantic");
      if (reservation !== "reserved") return produce(reservation);
      reserved = true;

      const exchange: SemanticRoundItem[] = [];
      const currentPlans = new Set(reads.map(read => JSON.stringify(read.plan)));
      let usedInput = 0;
      let repair = false;
      for (const [index, round] of semanticRounds.entries()) {
        const synthesisOnly = index === semanticRounds.length - 1 || repair;
        const payload = semanticPayload(input, profile, round.output, previous, exchange, context.reports,
          synthesisOnly, asOf, context.presentation, repair);
        if (Buffer.byteLength(JSON.stringify(payload)) > semanticPayloadBytes || Date.now() - started >= maxTurnMs) break;
        if (qualification && !qualification.seal(context.userId, input.question, reads, payload)) {
          return await finish(produce("disabled"));
        }
        let remaining = maxTurnMs - (Date.now() - started);
        const count = await dispatch(round.count, payload, true, Math.max(1, Math.min(7_000, remaining)));
        if (count.status) return await finish(produce(reads.length > priorCount ? "incomplete" : count.status, undefined, true));
        const inputLimit = round.cumulativeInput - usedInput;
        const inputTokens = decodeHelpCount(count.wire.body);
        const countValid = inputTokens !== undefined && inputTokens <= inputLimit;
        await this.budget.recordOperationalStep(input.requestId, round.count, { ...count.evidence, countedInput: inputTokens });
        uncertain = false;
        if (!countValid) return await finish(produce("incomplete", inputTokens === undefined ? "Serviciul de analiză nu a confirmat dimensiunea contextului." :
          "Contextul depășește limita de tokeni a consultării.", true));

        remaining = maxTurnMs - (Date.now() - started);
        if (remaining < 1_000) break;
        const generated = await dispatch(round.generate, payload, false, Math.min(20_000, remaining));
        if (generated.status) return await finish(produce(reads.length > priorCount ? "incomplete" : generated.status, undefined, true));
        const body = semanticWireBody(generated.wire.body);
        const usage = body && decodeHelpUsage(body.usage, inputLimit, round.output);
        let analysis: ReturnType<typeof decodeSemanticAnswer> | undefined;
        let planCall: ReturnType<typeof semanticWireCall> | undefined;
        try {
          if (body && usage && body.status === "completed") {
            const sources = reads.flatMap((read, i) => semanticEvidencePayload(read, i + 1, i < priorCount).sources);
            analysis = decodeSemanticAnswer(body.output, sources);
            if (analysis.validation === "tool_structure" && !synthesisOnly) planCall = semanticWireCall(body.output, context.reports);
          }
        } finally {
          // Usage is journaled even if finalization fails after the provider has generated.
          await this.budget.recordOperationalStep(input.requestId, round.generate, {
            ...generated.evidence, usage: usage ?? undefined, providerModel: body?.model,
            providerStatus: body?.status, incompleteReason: body?.incompleteReason,
            semanticValidation: !body ? "envelope" : !usage ? "usage" : planCall ? "tool" : analysis?.validation,
            uncertain: !usage,
          });
          uncertain = !usage;
        }
        if (!body || !usage) break;
        usedInput += usage.input;
        const answer = analysis?.answer;
        if (answer) return await finish(produce(answer.grounded ? "answered" : "clarify", answer.text, true, true, answer.cited));
        if (!planCall) {
          const fixable = body.incompleteReason === "max_output_tokens" || (analysis && analysis.validation !== "refusal");
          if (synthesisOnly || reads.length === priorCount || !fixable) break;
          // Use only the remaining reserved stage and freshly verified sources, never the rejected answer.
          repair = true;
          continue;
        }
        if (reads.length >= maxEvidence) break;
        const plan = this.plan(planCall.call, asOf, reads, priorCount);
        const unavailable = () => exchange.push(...planCall.previous, { type: "function_call_output", call_id: planCall.callId,
          output: JSON.stringify({ available: false, message: "Selecția nu poate fi verificată. Folosește o selecție disponibilă sau cere o precizare." }) });
        if (!plan || currentPlans.has(JSON.stringify(plan))) {
          unavailable();
          continue;
        }
        currentPlans.add(JSON.stringify(plan));

        // Immediate access/OFF check before every tool, then recheck its complete evidence before egress.
        const current = await context.current();
        if (!current) return await finish(produce("access_changed"));
        if (!await this.budget.enabled(profile) || !await this.budget.semanticReady()) return await finish(produce("disabled"));
        let read: SemanticEvidence;
        try { read = await this.reader.read(current, plan, context.reports); }
        catch (error) {
          if (!(error instanceof OperationalReadError || error instanceof NotFoundException || error instanceof ForbiddenException ||
            error instanceof BadRequestException)) throw error;
          unavailable();
          continue;
        }
        if (qualification && !qualification.permitsRead(read)) return await finish(produce("access_changed"));
        reads.push(read);
        exchange.push(...planCall.previous, { type: "function_call_output", call_id: planCall.callId,
          output: JSON.stringify(semanticEvidencePayload(read, reads.length).output) });
      }
      return await finish(produce("incomplete", undefined, true));
    } catch (error) {
      const status = error instanceof HelpDispatchRefused ? error.code : error instanceof HelpTransportError ? error.code
        : error instanceof OperationalReadError || error instanceof NotFoundException ? "access_changed" : "unavailable";
      const outcome = reads.length > priorCount && status !== "access_changed" && status !== "disabled" && reserved
        ? produce("incomplete", undefined, true) : produce(status);
      if (!reserved) return outcome;
      try { return await finish(outcome); } catch { return produce("unavailable"); }
    }
  }
}
