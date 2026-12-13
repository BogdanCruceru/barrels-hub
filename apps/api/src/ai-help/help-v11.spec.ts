import { randomUUID } from "node:crypto";
import { aiHelpCatalogSchema, aiHelpGeneralGuides, aiHelpReplySchema, type AiHelpQuestion, type AiHelpReply,
  type AiOperationalResult, type AuthPrincipal } from "@barrels/contracts";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { AiHelpAnalyticsController } from "./help-analytics.controller";
import { AiHelpController } from "./help.controller";
import { copyableHelpText } from "./help-copy";
import { qualityDashboard, type QualityCell } from "./help-quality-analytics";
import { AiHelpQuality, qualityTurn } from "./help-quality";
import { AiHelpService } from "./help.service";

const staff: AuthPrincipal = { userId: randomUUID(), displayName: "Synthetic Staff", roles: ["STAFF"], locationIds: [] };
const executive: AuthPrincipal = { ...staff, userId: randomUUID(), roles: ["EXECUTIVE_MANAGER"] };
const input: AiHelpQuestion = {
  requestId: randomUUID(), contextVersion: "a".repeat(64), question: "fixture question", screen: "home",
};
const guide = aiHelpGeneralGuides[0]!;
const limits = { dayNanos: 5_000_000_000, monthNanos: 20_000_000_000 };
const reply: AiHelpReply = { requestId: input.requestId, status: "answered", text: "Synthetic private text", sources: [guide] };

describe("AI v1.1 permitted projections and analytics", () => {
  it("uses fixed guide material and independent method text, excluding protected replies and supplied source text", () => {
    const counterfeit = { ...reply, sources: [{ ...guide, title: "Synthetic protected title", steps: ["Synthetic secret"] }] };
    expect(copyableHelpText(counterfeit, input.question)).toBe([guide.title, ...guide.steps].join("\n"));
    expect(copyableHelpText({ ...reply, result: {} as AiOperationalResult }, "Cum prioritizez lucrările?")).toBeUndefined();
    expect(copyableHelpText({ ...reply, status: "unavailable" }, input.question)).toBeUndefined();
    expect(copyableHelpText({ ...reply, status: "clarify", sources: [] }, "Cum prioritizez lucrările?")).toContain("după impact și termen");
    expect(copyableHelpText({ ...reply, status: "clarify", sources: [] }, "Cum prioritizez lucrările mele?")).toBeUndefined();
    expect(copyableHelpText({ ...reply, sources: [{ ...guide, id: "reports-filters" }] }, input.question)).toBeUndefined();
  });

  it("classifies delivered local fallback and GPT separately from routing", () => {
    const local = { ...reply, status: "incomplete" as const, result: {} as AiOperationalResult };
    expect(qualityTurn(input, local, false)).toMatchObject({ outcome: "incomplete", route: "local", meaningful: true });
    const withNarrative = { ...local, status: "answered" as const,
      result: { narrative: { observations: [], interpretations: [], recommendations: [] } } as unknown as AiOperationalResult };
    expect(qualityTurn(input, withNarrative, false)).toMatchObject({ outcome: "complete", route: "gpt" });
    expect(qualityTurn(input, { ...reply, status: "guide" }, true)).toMatchObject({ outcome: "complete", route: "gpt" });
    expect(qualityTurn(input, { ...reply, status: "budget" }, false)).toMatchObject({ outcome: "limited", route: "none", meaningful: false });
    expect(qualityTurn(input, undefined, false)).toMatchObject({ outcome: "error", route: "none" });
  });

  it("suppresses complements and low-volume finance even when the headline sample qualifies", () => {
    const cell = (dimension: string, item: string, actors: number, age_days = 1): QualityCell =>
      ({ dimension, item, actors, age_days, total: String(actors), largest: "1" });
    const cells = [
      cell("requests", "all", 35),
      cell("feedback", "positive", 12), cell("feedback", "negative", 11), cell("feedback", "unrated", 12),
      cell("reason", "slow", 10), cell("reason", "unspecified", 1),
      cell("route", "local", 33), cell("route", "gpt", 2),
      cell("category", "app", 35), cell("category", "reports", 1, 21),
    ];
    for (const days of [7, 30] as const) {
      const result = qualityDashboard(days, "2026-04-04", true, cells, [
        { age_days: 1, item: "settled", actors: 1, total: "10000000" },
      ], limits);
      expect(result).toMatchObject({ requests: 35, feedback: { offered: [25, 49], positive: [0, 24], negative: [0, 24] },
        reasons: null, routes: null, categories: null, consumption: { settledNanos: null } });
    }
  });
});

const answerId = randomUUID();
const catalog = {
  screen: "home", version: "ro-test", contextVersion: input.contextVersion, generationEnabled: true,
  guides: [guide], suggestions: [guide],
};
const help = {
  catalog: vi.fn(async () => catalog),
  ask: vi.fn(async () => reply),
  generationAvailable: vi.fn(async () => true),
  budgetLimits: limits,
};
const quality = {
  enabled: true,
  available: vi.fn(async () => true),
  capture: vi.fn<AiHelpQuality["capture"]>(),
  vote: vi.fn<AiHelpQuality["vote"]>(),
  analytics: vi.fn<AiHelpQuality["analytics"]>(),
};
const verify = vi.fn(async (token: string) => token === "staff" ? staff : token === "executive" ? executive : null);

@Module({
  controllers: [AiHelpController, AiHelpAnalyticsController],
  providers: [
    AuthorizationService, JwtAuthGuard,
    { provide: AuthService, useValue: { verify } },
    { provide: AiHelpService, useValue: help },
    { provide: AiHelpQuality, useValue: quality },
  ],
})
class QualityTestModule {}

describe("AI v1.1 HTTP contract", () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  beforeAll(async () => {
    app = await NestFactory.create(QualityTestModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AI_HELP_V11_COPY_ENABLED", "true");
    quality.capture.mockImplementation(async (...args) => args[5] ? answerId : undefined);
    quality.vote.mockResolvedValue({ vote: "negative", reason: null, revision: 1, applied: true });
    quality.analytics.mockResolvedValue(qualityDashboard(7, "2026-04-04", true, [], [], limits));
    quality.enabled = true;
  });
  afterEach(() => vi.unstubAllEnvs());

  async function request(path: string, token: string, method = "GET", data?: unknown) {
    return fetch(`${await app.getUrl()}/api/v1${path}`, { method, headers: {
      Authorization: `Bearer ${token}`, ...(data ? { "Content-Type": "application/json" } : {}),
    }, body: data ? JSON.stringify(data) : undefined });
  }

  it("keeps the previous strict wire shape and exposes extensions only after negotiation", async () => {
    const oldCatalog = await request("/help/catalog?screen=home", "staff");
    expect(aiHelpCatalogSchema.omit({ features: true }).parse(await oldCatalog.json())).toEqual(catalog);
    const old = await request("/help/questions", "staff", "POST", input);
    expect(aiHelpReplySchema.omit({ copyText: true, feedbackId: true }).parse(await old.json())).toEqual(reply);
    const enabled = await request("/help/catalog?screen=home&v11=1", "staff");
    expect((await enabled.json()).features).toEqual({ copy: true, quality: true });
    const newReply = await request("/help/questions?v11=1", "staff", "POST", input);
    expect(await newReply.json()).toMatchObject({ copyText: [guide.title, ...guide.steps].join("\n"), feedbackId: answerId });
    quality.capture.mockResolvedValue(undefined);
    vi.stubEnv("AI_HELP_V11_COPY_ENABLED", "false");
    const unavailable = await request("/help/questions?v11=1", "staff", "POST", input);
    expect(await unavailable.json()).toEqual(reply);
    expect(unavailable.status).toBe(200);
  });

  it("allows only valid signed-in actors and denies the dashboard outside Executive", async () => {
    const evaluation = { vote: "negative", revision: 0 };
    const path = `/help/answers/${answerId}/feedback`;
    expect((await request(path, "disabled-account", "PUT", evaluation)).status).toBe(401);
    expect((await request(path, "staff", "PUT", { ...evaluation, reason: "free text" })).status).toBe(400);
    expect(quality.vote).not.toHaveBeenCalled();
    const recorded = await request(path, "staff", "PUT", evaluation);
    expect(recorded.status).toBe(200);
    expect(recorded.headers.get("cache-control")).toBe("private, no-store");
    expect(quality.vote).toHaveBeenCalledExactlyOnceWith(staff.userId, answerId, { ...evaluation, reason: null });
    expect((await request("/admin/ai-analytics?days=7", "staff")).status).toBe(403);
    expect((await request("/admin/ai-analytics?days=90", "executive")).status).toBe(400);
    const dashboard = await request("/admin/ai-analytics?days=7", "executive");
    expect(dashboard.status).toBe(200);
    expect(await dashboard.json()).toMatchObject({ generationEnabled: true, days: 7, requests: null });
    expect(quality.analytics).toHaveBeenCalledExactlyOnceWith(7, true, limits);
    quality.enabled = false;
    expect((await request("/admin/ai-analytics?days=7", "executive")).status).toBe(404);
  });
});
