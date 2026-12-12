import { randomUUID } from "node:crypto";
import { aiHelpCatalogSchema, aiHelpReplySchema, type AiHelpQuestion, type AiHelpScreen, type AuthPrincipal } from "@barrels/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttachmentsConfig } from "../attachments/attachments.config";
import type { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseService } from "../database/database.service";
import type { HelpBudget } from "./help-budget";
import { availableGuides, guideVersion, selectGuides, type HelpCapability } from "./help-guides";
import { configuredHelpProfile, decodeHelpAnswer, makeHelpPayload, maxHelpPayloadBytes, payloadGuideIds, type HelpProviderPayload } from "./help-provider";
import { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";

const profile = configuredHelpProfile({})!;
const staff = ["general", "location", "communications"] as const;
const executive = ["general", "location", "workload", "communications", "reports"] as const;

type Expected = string | { local: RegExp };
type Case = { question: string; screen: AiHelpScreen; staff: Expected; executive: Expected; previous?: string[] };
const cases: Case[] = [
  { question: "Ce poți face pentru mine?", screen: "tasks", staff: "assistant-scope", executive: "assistant-scope" },
  { question: "Explică-mi cum funcționează această aplicație.", screen: "inbox", staff: "product-overview", executive: "product-overview" },
  { question: "Care este diferența dintre o cerere și un task?", screen: "home", staff: "request-task-flow", executive: "request-task-flow" },
  { question: "Sunt manager. Cum îmi organizez activitatea?", screen: "requests", staff: "product-overview", executive: "workload-priorities" },
  { question: "Cu ce mă ajută Workload?", screen: "home", staff: { local: /funcție nu este disponibil/ }, executive: "workload-priorities" },
  { question: "Ce diferență există între Inbox și Informări?", screen: "communications", staff: "inbox-notices", executive: "inbox-notices" },
  { question: "Cum gestionez o problemă care nu a fost rezolvată?", screen: "tasks", staff: "follow-unresolved-work", executive: "follow-unresolved-work" },
  { question: "Și dacă vreau să schimb executantul?", screen: "tasks", staff: { local: /funcție nu este disponibil/ }, executive: "review-reassignment",
    previous: ["Cum gestionez o problemă care nu a fost rezolvată?"] },
  { question: "Ce taskuri restante am?", screen: "home", staff: { local: /Consultarea datelor din cont/ }, executive: { local: /Consultarea datelor din cont/ } },
  { question: "Ce rapoarte pot genera?", screen: "tasks", staff: { local: /funcție nu este disponibil/ }, executive: "reports-filters" },
  { question: "Poți analiza un document PDF?", screen: "tasks", staff: { local: /Analiza documentelor.*viitoare/ }, executive: { local: /Analiza documentelor.*viitoare/ } },
  { question: "Poți crea tu un task pentru mine?", screen: "home", staff: { local: /Executarea acțiunilor.*viitoare/ }, executive: { local: /Executarea acțiunilor.*viitoare/ } },
];

function simulation(capabilities: readonly HelpCapability[], source?: string, text = "Răspuns simulat pentru verificarea fluxului.") {
  const count = vi.fn(async (_payload: HelpProviderPayload) => ({ http: 200, body: { input_tokens: 380 } }));
  const generate = vi.fn(async (payload: HelpProviderPayload) => ({
    http: 200,
    body: {
      model: profile.model, status: "completed", service_tier: "default",
      usage: { input_tokens: 380, output_tokens: 62, total_tokens: 442 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({
        kind: "answered", text, sources: [source ?? payloadGuideIds(payload)[0]],
      }) }] }],
    },
  }));
  const budget = {
    phase: 2 as const,
    enabled: vi.fn(async () => true),
    claimLegacyGuideCount: vi.fn(async () => true),
    admitDispatch: vi.fn<HelpBudget["admitDispatch"]>(async (_id, _user, _profile, _step, allowed) =>
      await allowed() ? "admitted" : "access_changed"),
    claimOperationalStep: vi.fn(async () => true),
    cancelUndispatched: vi.fn(async () => undefined),
    recordOperationalStep: vi.fn(async () => undefined),
    settleOperational: vi.fn(async () => undefined),
    reserve: vi.fn(async () => "reserved" as const),
    claimGeneration: vi.fn(async () => true),
    settle: vi.fn(async () => undefined),
  };
  const context = {
    version: "scoped", guides: availableGuides(capabilities), capabilities, userId: randomUUID(), stillAllowed: vi.fn(async () => true),
  };
  const engine = new HelpQuestions(budget, {
    count: async (payload, guard) => { await guard(); return count(payload); },
    generate: async (payload, _timeout, guard) => { await guard(); return generate(payload); },
  });
  return { context, budget, count, generate, engine };
}

describe.each([{ fixture: "staff" as const, capabilities: staff }, { fixture: "executive" as const, capabilities: executive }])(
  "AI-FUNC-01 $fixture without external calls", ({ fixture, capabilities }) => {
    it.each(cases)("$question", async scenario => {
      const expected = scenario[fixture];
      const test = simulation(capabilities, typeof expected === "string" ? expected : undefined);
      const input: AiHelpQuestion = {
        requestId: randomUUID(), contextVersion: test.context.version,
        question: scenario.question, screen: scenario.screen, previousQuestions: scenario.previous,
      };
      const reply = aiHelpReplySchema.parse(await test.engine.ask(input, test.context, profile));
      if (typeof expected !== "string") {
        expect(reply.status).toBe("guide");
        expect(reply.text).toMatch(expected.local);
        expect(test.budget.reserve).not.toHaveBeenCalled();
        expect(test.count).not.toHaveBeenCalled();
        expect(test.generate).not.toHaveBeenCalled();
        return;
      }

      expect(reply).toMatchObject({ status: "answered", sources: [{ id: expected }] });
      expect(test.count).toHaveBeenCalledTimes(1);
      expect(test.generate).toHaveBeenCalledTimes(1);
      const [payload] = test.count.mock.calls[0]!;
      const context = JSON.parse(payload.input);
      expect(context).toMatchObject({ acces: [...capabilities], ecran: scenario.screen });
      expect(payload.input).not.toContain(scenario.question);
      for (const previous of scenario.previous ?? []) expect(payload.input).not.toContain(previous);
      expect(context).not.toHaveProperty("userId");
      expect(payloadGuideIds(payload)).toContain(expected);
      expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(maxHelpPayloadBytes);
      if (fixture === "staff") {
        expect(payloadGuideIds(payload)).not.toContain("reports-filters");
        expect(payloadGuideIds(payload)).not.toContain("workload-priorities");
        expect(payloadGuideIds(payload)).not.toContain("review-reassignment");
      }
    });
  },
);

describe("AI help product grounding", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["De unde încep dacă sunt nou în platformă?", "product-overview", []],
    ["Ce leagă o sesizare de lucrarea atribuită?", "request-task-flow", []],
    ["Ma poti ajuta sa inteleg cu ce incepe fluxul?", "assistant-scope", []],
    ["Mai departe?", "resolve-task", ["Cum transmit rezolvarea?"]],
    ["Unde văd mesajele interne și ce am de urmărit?", "inbox-notices", []],
  ] as const)("grounds the paraphrase %s outside its current screen", (question, source, previous) => {
    const selected = selectGuides(availableGuides(executive), "reports", question, previous);
    const payload = makeHelpPayload(profile, question, previous, selected, { screen: "reports", capabilities: executive });
    expect(payload).not.toBeNull();
    expect(payloadGuideIds(payload!)).toContain(source);
  });

  it("uses multiple authorized sections for managerial organization while retaining the complete byte cap", () => {
    const question = "Sunt manager. Cum îmi organizez activitatea?";
    const guides = selectGuides(availableGuides(executive), "home", question);
    const payload = makeHelpPayload(profile, question, [], guides, { screen: "home", capabilities: executive })!;
    expect(payloadGuideIds(payload)).toEqual(expect.arrayContaining(["workload-priorities", "inbox-notices", "request-task-flow"]));
    expect(payload).toMatchObject({ store: false, service_tier: "default", truncation: "disabled", max_output_tokens: 4096,
      model: "gpt-6.2-sol", reasoning: { effort: "high" } });
    expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(maxHelpPayloadBytes);
  });

  it("keeps the most relevant source and drops older history before overflowing the transport limit", () => {
    const latest = "Întreb despre istoricul unei lucrări.";
    const question = "Cum urmăresc această cerere? " + "ă".repeat(458);
    const payload = makeHelpPayload(profile, question, ["ă".repeat(195), latest], availableGuides(staff), {
      screen: "requests", capabilities: staff,
    })!;
    expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(maxHelpPayloadBytes);
    expect(payload.input).not.toContain(question);
    expect(payload.input).not.toContain(latest);
    expect(payloadGuideIds(payload)[0]).toBe("open-requests");
  });

  it("does not mistake a request for instructions about creating work for a request to execute it", async () => {
    const test = simulation(staff, "request-task-flow");
    const result = await test.engine.ask({ requestId: randomUUID(), screen: "home", contextVersion: test.context.version,
      question: "Îmi poți explica unde se creează o cerere și cum o urmăresc?" }, test.context, profile);
    expect(result.status).toBe("answered");
    expect(test.generate).toHaveBeenCalledTimes(1);
  });

  it("rejects model-supplied raw routes and protected section recommendations even with a valid source ID", async () => {
    expect(decodeHelpAnswer({ kind: "answered", text: "Mergi la /workload.", sources: ["product-overview"] },
      ["product-overview"])).toBeNull();
    const test = simulation(staff, "product-overview", "Deschide Workload și folosește Rapoarte.");
    const result = await test.engine.ask({ requestId: randomUUID(), screen: "home", contextVersion: test.context.version,
      question: "Sunt manager. Cum îmi organizez activitatea?" }, test.context, profile);
    expect(result.status).toBe("invalid");
    expect(result.text).not.toContain("Workload");
    expect(test.budget.settle).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ outcome: "invalid" }), false);
  });

  it("derives Workload and reports from the authenticated principal and revalidates the resulting context", async () => {
    vi.stubEnv("COMMUNICATIONS_READ_ONLY", "false");
    let actor: AuthPrincipal = { userId: "synthetic", displayName: "Sintetic", roles: ["EXECUTIVE_MANAGER"], locationIds: ["lab"] };
    const auth = { verify: vi.fn(async () => actor) } as unknown as AuthService;
    let revision = "scope-1";
    const db = { enabled: true, supportsAttachmentDocuments: false,
      query: vi.fn(async () => ({ rows: [{ revision }] })) } as unknown as DatabaseService;
    const attachments = { enabled: false } as AttachmentsConfig;
    const budget = { enabled: vi.fn(async () => false) } as unknown as HelpBudget;
    const ask = vi.fn<HelpQuestions["ask"]>(async (input, context) => ({
      requestId: input.requestId, text: await context.stillAllowed() ? "Accesul rămâne valid." : "Contextul s-a schimbat.",
      sources: [], status: "guide",
    }));
    const help = new AiHelpService(auth, new AuthorizationService(), db, attachments, budget, { ask } as unknown as HelpQuestions);
    const full = aiHelpCatalogSchema.parse(await help.catalog(actor, "home"));
    expect(full.version).toBe(guideVersion);
    expect(full.guides.map(guide => guide.id)).toEqual(expect.arrayContaining(["workload-priorities", "reports-filters"]));
    await help.ask({ requestId: randomUUID(), screen: "home", contextVersion: full.contextVersion,
      question: "Cum îmi organizez activitatea?" }, actor, "synthetic");
    const context = ask.mock.calls[0]![1];
    expect(await context.stillAllowed()).toBe(true);
    revision = "scope-2";
    expect((await help.catalog(actor, "home")).contextVersion).not.toBe(full.contextVersion);
    expect(await context.stillAllowed()).toBe(false);
    actor = { ...actor, roles: ["STAFF"] };
    const limited = aiHelpCatalogSchema.parse(await help.catalog(actor, "home"));
    expect(limited.guides.map(guide => guide.id)).not.toContain("workload-priorities");
    expect(limited.guides.map(guide => guide.id)).not.toContain("reports-filters");
    expect(limited.contextVersion).not.toBe(full.contextVersion);
    expect(await context.stillAllowed()).toBe(false);
  });
});
