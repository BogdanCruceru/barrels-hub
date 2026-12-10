import type { AiHelpGuide, AiHelpQuestion, AiHelpReply } from "@barrels/contracts";
import type { HelpBudget } from "./help-budget";
import { HelpTransportError, type HelpTransport, type HelpWireResult } from "./help-bridge";
import {
  guideView, operationalLookup, recommendsUnavailableSection, restrictedHelpInput, selectGuides, unavailableAssistantCapability,
  unavailableHelpTopic, type HelpCapability, type HelpGuide,
} from "./help-guides";
import {
  decodeHelpCount, decodeHelpGeneration, makeHelpPayload, maxHelpInputTokens, payloadGuideIds,
  type HelpModelProfile, type HelpUsage,
} from "./help-provider";

type ReplyStatus = AiHelpReply["status"];
const messages: Record<ReplyStatus, string> = {
  answered: "Consultă pașii din ghid.",
  clarify: "Ce încerci să faci în Report & Track? Spune-mi secțiunea sau pasul la care te-ai oprit.",
  guide: "Poți începe cu ghidurile de mai jos.",
  disabled: "Răspunsurile AI sunt dezactivate. Poți consulta ghidurile aplicației.",
  unavailable: "Asistentul este temporar indisponibil. Poți consulta ghidurile aplicației.",
  budget: "Limita de utilizare AI a fost atinsă. Poți consulta ghidurile aplicației.",
  busy: "Există deja o cerere în curs de procesare sau de verificare.",
  duplicate: "Cererea a fost deja înregistrată.",
  timeout: "Răspunsul a durat prea mult. Cererea expediată poate fi facturată.",
  incomplete: "Răspunsul a atins limita de generare înainte de a fi complet. Consultă ghidurile disponibile.",
  invalid: "Răspunsul nu a putut fi validat. Consultă ghidurile disponibile.",
  access_changed: "Sesiunea sau accesul s-a schimbat. Deschide ghidurile actualizate.",
  upstream_auth: "Conexiunea AI nu este disponibilă pentru acest mediu. Ghidurile rămân disponibile.",
  upstream_quota: "Serviciul AI și-a atins limita temporară. Ghidurile rămân disponibile.",
};

function providerRejection(http: number): { status: ReplyStatus; unknown: boolean } {
  if (http === 401 || http === 403) return { status: "upstream_auth", unknown: false };
  if (http === 429) return { status: "upstream_quota", unknown: false };
  if (http === 400 || http === 404 || http === 422) return { status: "invalid", unknown: false };
  return { status: http === 408 || http === 504 ? "timeout" : "unavailable", unknown: true };
}

interface HelpQuestionContext {
  version: string;
  guides: readonly HelpGuide[];
  capabilities: readonly HelpCapability[];
  userId: string;
  operational?: boolean;
  stillAllowed(): Promise<boolean>;
}

export class HelpQuestions {
  constructor(
    private readonly budget: Pick<HelpBudget, "enabled" | "reserve" | "claimGeneration" | "settle">,
    private readonly transport: HelpTransport,
  ) {}

  async ask(input: AiHelpQuestion, context: HelpQuestionContext, profile: HelpModelProfile | null): Promise<AiHelpReply> {
    const reply = (status: ReplyStatus, sources: AiHelpGuide[] = [], text = messages[status]): AiHelpReply => ({
      requestId: input.requestId, status, text, sources,
    });
    const checkedReply = async (result: AiHelpReply): Promise<AiHelpReply> =>
      await context.stillAllowed() ? result : reply("access_changed");

    if (input.contextVersion !== context.version || !await context.stillAllowed()) return reply("access_changed");
    const previous = input.previousQuestions ?? [];
    if ([input.question, ...previous].some(restrictedHelpInput)) {
      return reply("guide", [], "Scrie o întrebare despre aplicație, folosind exemple fictive și fără date personale sau chei de acces.");
    }
    const unavailable = unavailableAssistantCapability(input.question, context.operational);
    if (unavailable) {
      const scope = context.guides.find(guide => guide.id === "assistant-scope");
      return checkedReply(reply("guide", scope ? [guideView(scope)] : [], unavailable));
    }
    if (unavailableHelpTopic(context.guides, input.question)) {
      return checkedReply(reply("guide", [], "Ghidul pentru această funcție nu este disponibil în contextul tău. Îți pot explica secțiunile afișate în aplicație."));
    }
    const selected = selectGuides(context.guides, input.screen, input.question, previous);
    const fallback = selected.slice(0, 3).map(guideView);
    if (operationalLookup(input.question)) {
      return checkedReply(reply("guide", fallback, context.operational
        ? "Poți preciza ce date vrei să consulți, de exemplu taskurile blocate sau cererile în așteptare?"
        : "Consultarea datelor din cont va fi disponibilă într-o etapă viitoare. Acum te pot ghida către secțiunea unde le poți verifica în aplicație."));
    }
    if (!selected.length) return reply("clarify");
    if (!profile) return checkedReply(reply("disabled", fallback));
    const payload = makeHelpPayload(profile, input.question, previous, selected, {
      screen: input.screen, capabilities: context.capabilities,
    });
    if (!payload) return checkedReply(reply("clarify", fallback, "Poți reformula întrebarea mai scurt, cu un singur obiectiv?"));

    const started = Date.now();
    let reserved = false;
    let dispatched = false;
    let count: number | null = null;
    let usage: HelpUsage | undefined;
    let requestReference: string | undefined;
    let providerHttp: number | undefined;
    let providerModel: string | undefined;
    let countDurationMs: number | undefined;
    let generationDurationMs: number | undefined;
    const finish = async (result: AiHelpReply, unknown = false) => {
      await this.budget.settle(input.requestId, {
        outcome: result.status, count, usage, requestReference, durationMs: Date.now() - started,
        providerHttp, providerModel, countDurationMs, generationDurationMs,
      }, unknown);
      return checkedReply(result);
    };
    const reject = (wire: HelpWireResult) => {
      const { status, unknown } = providerRejection(wire.http);
      return finish(reply(status, fallback), unknown);
    };

    try {
      const reservation = await this.budget.reserve(context.userId, input.requestId, profile);
      if (reservation !== "reserved") return await checkedReply(reply(reservation, fallback));
      reserved = true;
      if (!await context.stillAllowed()) return await finish(reply("access_changed"));
      if (!await this.budget.enabled(profile)) return await finish(reply("disabled", fallback));
      dispatched = true;
      const countStarted = Date.now();
      const measured = await this.transport.count(payload).finally(() => { countDurationMs = Date.now() - countStarted; });
      requestReference = measured.requestReference;
      providerHttp = measured.http;
      if (measured.http !== 200) return await reject(measured);
      const inputTokens = decodeHelpCount(measured.body);
      if (inputTokens === undefined) return await finish(reply("invalid", fallback), true);
      count = inputTokens;
      dispatched = false;
      if (count > maxHelpInputTokens) {
        return await finish(reply("clarify", fallback, "Poți reformula întrebarea mai scurt? A depășit limita de context."), true);
      }
      if (!await context.stillAllowed()) return await finish(reply("access_changed"));
      if (!await this.budget.claimGeneration(input.requestId, profile, count)) return await finish(reply("disabled", fallback));
      dispatched = true;
      requestReference = undefined;
      providerHttp = undefined;
      const generationStarted = Date.now();
      const wire = await this.transport.generate(payload, profile.timeoutMs)
        .finally(() => { generationDurationMs = Date.now() - generationStarted; });
      requestReference = wire.requestReference;
      providerHttp = wire.http;
      if (wire.http !== 200) return await reject(wire);

      const decoded = decodeHelpGeneration(wire.body, profile.model, payloadGuideIds(payload));
      usage = decoded.usage ?? undefined;
      providerModel = decoded.providerModel;
      if (decoded.kind !== "answer") return await finish(reply(decoded.kind, fallback), !usage);
      const { answer } = decoded;
      const answerSources = answer.sources.map(id => selected.find(guide => guide.id === id)!).map(guideView);
      if (restrictedHelpInput(answer.text) || recommendsUnavailableSection(context.guides, answer.text)) {
        return await finish(reply("invalid", fallback));
      }
      return await finish(reply(answer.kind, answerSources, answer.text));
    } catch (error) {
      const status = error instanceof HelpTransportError && error.code === "timeout" ? "timeout" : "unavailable";
      if (reserved) {
        try { return await finish(reply(status, fallback), dispatched && !usage); }
        catch { /* The database keeps the reservation if settlement is unavailable. */ }
      }
      return checkedReply(reply(status, fallback));
    }
  }
}
