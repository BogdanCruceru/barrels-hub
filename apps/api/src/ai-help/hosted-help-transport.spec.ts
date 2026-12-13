import { createHash, randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { request } from "node:https";
import type { RequestOptions } from "node:https";
import { describe, expect, it, vi } from "vitest";
import { HelpDispatchRefused } from "./help-bridge";
import { hostedHelpConfig, type HostedHelpConfig } from "./hosted-help-config";
import { HostedHelpTransport } from "./hosted-help-transport";
import { configuredHelpProfile } from "./help-provider";
import { HostedSemanticQualification } from "./hosted-semantic-qualification";
import { semanticPayload } from "./semantic-provider";
import { semanticFilters, type SemanticEvidence } from "./semantic-reads";

function environment(): NodeJS.ProcessEnv {
  const id = randomUUID();
  return { NODE_ENV: "production", DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify",
    AI_HELP_HOSTED_DEVTEST: "true", RAILWAY_ENVIRONMENT_ID: id, AI_HELP_HOSTED_ENVIRONMENT_ID: id,
    AI_HELP_HOSTED_DATABASE: "barrels_devtest_synthetic", AI_HELP_HOSTED_INSTANCE: "hosted-devtest-synthetic-only",
    DATABASE_URL: "postgresql://main@db.invalid/barrels_devtest_synthetic",
    AI_HELP_LEDGER_DATABASE_URL: "postgresql://ledger:" + randomBytes(15).toString("base64url") + "@db.invalid/barrels_devtest_synthetic",
    AI_HELP_OPENAI_API_KEY: ["sk", "proj", randomBytes(24).toString("base64url")].join("-"),
    AI_HELP_OPENAI_PROJECT: "proj_synthetic_local_test", AI_HELP_OPENAI_ORGANIZATION: "org-synthetic-local-test" };
}

function simulation(config = hostedHelpConfig(environment(), "linux")!, qualification?: HostedSemanticQualification) {
  const socket = Object.assign(new EventEmitter(), { authorized: true });
  const outgoing = Object.assign(new EventEmitter(), { end: vi.fn(), destroy: vi.fn() });
  let accept!: (response: IncomingMessage) => void;
  const open = vi.fn((_options: RequestOptions, receive: (response: IncomingMessage) => void) => {
    accept = receive;
    return outgoing;
  });
  const transport = new HostedHelpTransport(config, open as unknown as typeof request, undefined, qualification);
  const establish = () => { outgoing.emit("socket", socket); socket.emit("secureConnect"); };
  function reply(statusCode: number, headers: Record<string, string>, ...chunks: string[]) {
    const stream = Object.assign(new EventEmitter(), { statusCode, headers, destroy: vi.fn() });
    accept(stream as unknown as IncomingMessage);
    for (const chunk of chunks) stream.emit("data", Buffer.from(chunk));
    stream.emit("end");
  }
  return { transport, open, outgoing, socket, establish, reply };
}

function semanticFixture() {
  const role = randomUUID();
  const question = "Ce taskuri sintetice sunt în lucru?";
  const env = {
    ...environment(),
    DATABASE_URL: "postgresql://postgres.ogjorcenpvkrknjvarve@aws-1-eu-west-1.pooler.supabase.com/postgres",
    AI_HELP_LEDGER_DATABASE_URL: "postgresql://synthetic_ledger:" + randomBytes(15).toString("base64url") +
      "@aws-1-eu-west-1.pooler.supabase.com/postgres",
    AI_HELP_HOSTED_INSTANCE: "devtest-ogjorcenpvkrknjvarve",
    AI_HELP_HOSTED_DATABASE: "postgres",
    AI_HELP_HOSTED_ENVIRONMENT_ID: "d1e67287-4880-47c7-aae5-f98f48141298",
    AI_HELP_OPENAI_PROJECT: "proj_OaLElekex5cQHcM4Op3Xg4jX",
    AI_HELP_OPENAI_ORGANIZATION: "org-PoaPJV9I9P65dZ6W3Lri8w23",
    RAILWAY_PROJECT_ID: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941",
    RAILWAY_ENVIRONMENT_ID: "d1e67287-4880-47c7-aae5-f98f48141298",
    RAILWAY_SERVICE_ID: "c1bb2912-88df-49d1-9d47-d8de2338050c",
    AI_HELP_V3_ENABLED: "true",
    AI_HELP_V3_SYNTHETIC_QUALIFICATION: JSON.stringify({
      asOf: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
      users: [role], questions: [createHash("sha256").update(question).digest("hex")], projections: ["a".repeat(64)],
    }),
  };
  return { env, config: hostedHelpConfig(env, "linux")!, role, question };
}

describe("Linux hosted AI transport boundary", () => {
  it("fails closed before any eligible transport configuration", () => {
    const env = environment();
    expect(hostedHelpConfig(env, "linux")).toMatchObject({ database: "barrels_devtest_synthetic" });
    expect(hostedHelpConfig(env, "win32")).toBeNull();
    for (const change of [
      { AI_HELP_HOSTED_DEVTEST: undefined }, { AI_HELP_HOSTED_DEVTEST: "false" }, { AI_HELP_OPENAI_API_KEY: undefined },
      { RAILWAY_ENVIRONMENT_ID: randomUUID() }, { AI_HELP_HOSTED_DATABASE: "barrels_wrong_synthetic" },
      { API_SCHEMA_POLICY: "apply" }, { API_SCHEMA_POLICY: undefined }, { DATA_STORE: "memory" },
      { AI_HELP_OPENAI_PROJECT: "bad" }, { NODE_ENV: "development" }, { AI_HELP_LEDGER_DATABASE_URL: undefined },
      { AI_HELP_LEDGER_DATABASE_URL: env.AI_HELP_LEDGER_DATABASE_URL!.replace("db.invalid", "other.invalid") },
    ]) expect(hostedHelpConfig({ ...env, ...change }, "linux")).toBeNull();
  });

  it("refuses hosted operational evidence for both counting and generation before opening a socket", async () => {
    const test = simulation();
    const payload = { input: JSON.stringify({ evidence: { facts: [["blocked", 63]] } }) };
    const gate = vi.fn(async () => undefined);
    await expect(test.transport.countOperational(payload, true, gate)).rejects.toMatchObject({ code: "disabled" });
    await expect(test.transport.operational(payload, true, 500, gate)).rejects.toMatchObject({ code: "disabled" });
    expect(test.open).not.toHaveBeenCalled();
    expect(gate).not.toHaveBeenCalled();
  });

  it("requires the exact DevTest binding, an explicit manifest and an approved synthetic actor and question", () => {
    const { env, config, role, question } = semanticFixture();
    const eligibility = HostedSemanticQualification.from(config, env, "linux")!;
    expect(eligibility.permitsQuestion(role, question)).toBe(true);
    expect(eligibility.permitsQuestion(randomUUID(), question)).toBe(false);
    expect(eligibility.permitsQuestion(role, question + " alt text")).toBe(false);
    for (const change of [
      { AI_HELP_V3_ENABLED: "false" }, { AI_HELP_V3_SYNTHETIC_QUALIFICATION: undefined },
      { AI_HELP_V3_SYNTHETIC_QUALIFICATION: "{}" }, { RAILWAY_SERVICE_ID: randomUUID() },
      { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    ]) expect(HostedSemanticQualification.from(config, { ...env, ...change }, "linux")).toBeNull();
    for (const change of [{ commercial: true }, { clientProduction: true }, { project: "proj_other" }] as const) {
      expect(HostedSemanticQualification.from({ ...config, ...change } satisfies HostedHelpConfig, env, "linux")).toBeNull();
    }
    expect(HostedSemanticQualification.from(config, env, "win32")).toBeNull();
  });

  it("admits unlisted actors, new questions and live projections only under the exact DevTest policy", () => {
    const { env, config, role, question } = semanticFixture();
    const noManifest = { ...env, AI_HELP_V3_SYNTHETIC_QUALIFICATION: undefined };
    const input = { ...noManifest, AI_HELP_V3_DATA_POLICY: "devtest-operational-v1" };
    const asOf = new Date().toISOString();
    const filters = semanticFilters({});
    const read: SemanticEvidence = {
      plan: { kind: "read", asOf, filters }, proof: "synthetic-canonical-proof",
      result: { title: "Lucrări din schimb", asOf, timezone: "Europe/Bucharest", filters, sources: ["tasks"],
        periods: [], locations: [], facts: [], limits: [], tables: [] },
      rows: [], locations: [], selections: [],
    };

    const policy = HostedSemanticQualification.from(config, input, "linux");
    expect(policy?.asOf).toBeUndefined();
    expect(policy?.permitsQuestion(role, question)).toBe(true);
    expect(policy?.permitsQuestion(randomUUID(), "Ce lucrări din schimbul curent au nevoie de atenție?")).toBe(true);
    expect(policy?.permitsRead(read)).toBe(true);
    expect(HostedSemanticQualification.from(config, noManifest, "linux")).toBeNull();
    expect(HostedSemanticQualification.from(config, { ...input, AI_HELP_V3_SYNTHETIC_QUALIFICATION: "{}" }, "linux")
      ?.active(randomUUID())).toBe(true);
    for (const change of [
      { AI_HELP_V3_ENABLED: "false" }, { AI_HELP_V3_DATA_POLICY: "true" }, { AI_HELP_V3_DATA_POLICY: "" },
      { RAILWAY_PROJECT_ID: randomUUID() }, { RAILWAY_ENVIRONMENT_ID: randomUUID() }, { RAILWAY_SERVICE_ID: randomUUID() },
      { DATABASE_URL: input.DATABASE_URL.replace("postgres.ogjorcenpvkrknjvarve", "postgres.another-instance") },
      { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    ]) expect(HostedSemanticQualification.from(config, { ...input, ...change }, "linux")).toBeNull();
    for (const change of [{ commercial: true }, { clientProduction: true }, { project: "proj_other" }, { organization: "org-other" }] as const) {
      expect(HostedSemanticQualification.from({ ...config, ...change } satisfies HostedHelpConfig, input, "linux")).toBeNull();
    }
    expect(HostedSemanticQualification.from(config, input, "win32")).toBeNull();
  });

  it("sends a sealed operational request only after H1 and keeps the model request stateless", async () => {
    const { env, config } = semanticFixture();
    const policy = HostedSemanticQualification.from(config, { ...env, AI_HELP_V3_DATA_POLICY: "devtest-operational-v1" }, "linux")!;
    const test = simulation(config, policy);
    const question = 'Care este termenul? {"password":"fictiv de probă"}';
    const userId = randomUUID();
    const input = { requestId: randomUUID(), screen: "tasks", contextVersion: "test", question } as const;
    const packet = semanticPayload(input, configuredHelpProfile({})!, 1_024, undefined, [], false, false, new Date().toISOString());
    const guard = vi.fn(async () => undefined);
    await expect(test.transport.semantic(packet, true, 500, guard)).rejects.toMatchObject({ code: "disabled" });
    expect(test.open).not.toHaveBeenCalled();
    expect(policy.seal(userId, question, [], packet)).toBe(true);
    const counted = test.transport.semantic(packet, true, 500, guard);
    test.establish();
    await vi.waitFor(() => expect(test.outgoing.end).toHaveBeenCalledTimes(1));
    expect(test.open.mock.calls[0]?.[0].path).toBe("/v1/responses/input_tokens");
    const countBody = JSON.parse((test.outgoing.end.mock.calls[0]?.[0] as Buffer).toString("utf8"));
    expect(countBody.input[1].content).toContain("[secret omis]");
    expect(countBody.input[1].content).not.toContain("fictiv de probă");
    test.reply(200, {}, '{"input_tokens":300}');
    await expect(counted).resolves.toMatchObject({ body: { input_tokens: 300 } });

    const failed = test.transport.semantic(packet, false, 500, async () => { throw new HelpDispatchRefused("access_changed"); });
    const blocked = expect(failed).rejects.toMatchObject({ code: "access_changed" });
    test.establish();
    await blocked;
    expect(test.outgoing.end).toHaveBeenCalledTimes(1);

    const generation = test.transport.semantic(packet, false, 500, guard);
    test.establish();
    await vi.waitFor(() => expect(test.outgoing.end).toHaveBeenCalledTimes(2));
    expect(test.open.mock.calls[2]?.[0].path).toBe("/v1/responses");
    const generationBody = JSON.parse((test.outgoing.end.mock.calls[1]?.[0] as Buffer).toString("utf8"));
    expect(generationBody).toMatchObject({ store: false, input: countBody.input });
    expect(generationBody.tools.map((tool: { name: string }) => tool.name)).toEqual(["read_operational", "read_operational_details"]);
    test.reply(200, {}, '{}');
    await expect(generation).resolves.toMatchObject({ http: 200 });
  });

  it("refuses a changed packet before TLS and a previously sealed packet that expires during H1", async () => {
    vi.useFakeTimers();
    try {
      const { env, config, role, question } = semanticFixture();
      const qualification = HostedSemanticQualification.from(config, env, "linux")!;
      const test = simulation(config, qualification);
      const packet = { model: "gpt-6.2-sol", input: question, store: false };
      const guard = vi.fn(async () => { vi.setSystemTime(Date.now() + 60_001); });
      await expect(test.transport.semantic(packet, true, 500, guard)).rejects.toMatchObject({ code: "disabled" });
      expect(qualification.seal(role, question, [], packet)).toBe(true);
      packet.input = "Modificat";
      await expect(test.transport.semantic(packet, false, 500, guard)).rejects.toMatchObject({ code: "disabled" });
      expect(test.open).not.toHaveBeenCalled();
      expect(guard).not.toHaveBeenCalled();
      packet.input = question;
      const expired = expect(test.transport.semantic(packet, false, 500, guard)).rejects.toMatchObject({ code: "disabled" });
      test.establish();
      await expired;
      expect(guard).toHaveBeenCalledOnce();
      expect(test.outgoing.end).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("writes exactly once to the fixed TLS endpoint only after transport readiness and authorization", async () => {
    const test = simulation();
    let release!: () => void;
    const gate = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    const pending = test.transport.countOperational({ model: "gpt-6.2-sol", input: "synthetic" }, false, gate);
    const options = test.open.mock.calls[0]![0];
    expect(options).toMatchObject({ hostname: "api.openai.com", servername: "api.openai.com", port: 443,
      method: "POST", path: "/v1/responses/input_tokens", rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false });
    expect(gate).not.toHaveBeenCalled();
    test.establish();
    expect(gate).toHaveBeenCalledTimes(1);
    expect(test.outgoing.end).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(test.outgoing.end).toHaveBeenCalledTimes(1));
    test.reply(200, { "x-request-id": "req_synthetic123" }, '{"input_tokens":304}');
    await expect(pending).resolves.toEqual({ http: 200, requestReference: "req_synthetic123", body: { input_tokens: 304 } });
  });

  it("refuses to write when the final admission completes after UTC midnight", async () => {
    const instant = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-31T23:59:59.999Z"));
    try {
      const test = simulation();
      let release!: () => void;
      const pending = test.transport.countOperational({ model: "gpt-6.2-sol", input: "synthetic" }, false,
        () => new Promise<void>(resolve => { release = resolve; }));
      const blocked = expect(pending).rejects.toMatchObject({ code: "disabled" });
      test.establish();
      instant.mockReturnValue(Date.parse("2027-01-01T00:00:00.001Z"));
      release();
      await blocked;
      expect(test.outgoing.end).not.toHaveBeenCalled();
    } finally { instant.mockRestore(); }
  });

  it("refuses a stopped turn or an unverified TLS connection without writing headers or body", async () => {
    const revoked = simulation();
    const error = new HelpDispatchRefused("disabled");
    const pending = revoked.transport.operational({}, false, 500, async () => { throw error; });
    revoked.establish();
    await expect(pending).rejects.toBe(error);
    expect(revoked.outgoing.end).not.toHaveBeenCalled();
    expect(revoked.outgoing.destroy).toHaveBeenCalledOnce();
    const invalid = simulation();
    invalid.socket.authorized = false;
    const gate = vi.fn(async () => undefined);
    const refused = invalid.transport.operational({}, false, 500, gate);
    invalid.establish();
    await expect(refused).rejects.toMatchObject({ code: "unavailable" });
    expect(gate).not.toHaveBeenCalled();
    expect(invalid.outgoing.end).not.toHaveBeenCalled();
  });

  it("returns redirect metadata without following the location or reflecting the response body", async () => {
    const test = simulation();
    const pending = test.transport.operational({}, false, 500, async () => undefined);
    test.establish();
    await vi.waitFor(() => expect(test.outgoing.end).toHaveBeenCalledOnce());
    test.reply(302, { location: "https://redirect.invalid/", "x-request-id": "unvalidated diagnostic" }, "private");
    await expect(pending).resolves.toEqual({ http: 302, requestReference: undefined, body: null });
    expect(test.open).toHaveBeenCalledOnce();
  });

  it.each(["invalid JSON", "x".repeat(64_001)])("rejects invalid or oversized upstream bodies", async body => {
    const test = simulation();
    const pending = test.transport.operational({}, false, 500, async () => undefined);
    test.establish();
    await vi.waitFor(() => expect(test.outgoing.end).toHaveBeenCalledOnce());
    test.reply(200, {}, body);
    await expect(pending).rejects.toMatchObject({ code: "unavailable" });
    expect(test.open).toHaveBeenCalledOnce();
  });

  it("does not reattempt a timeout after dispatch or release a late readiness confirmation", async () => {
    vi.useFakeTimers();
    try {
      const test = simulation();
      const response = test.transport.operational({}, false, 25, async () => undefined);
      const inspected = expect(response).rejects.toMatchObject({ code: "timeout" });
      test.establish();
      await Promise.resolve();
      expect(test.outgoing.end).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(25);
      await inspected;
      expect(test.open).toHaveBeenCalledOnce();
      const late = simulation();
      let release!: () => void;
      const delayed = late.transport.operational({}, false, 25, () => new Promise(resolve => { release = resolve; }));
      const lateInspected = expect(delayed).rejects.toMatchObject({ code: "timeout" });
      late.establish();
      await vi.advanceTimersByTimeAsync(25);
      release();
      await lateInspected;
      expect(late.outgoing.end).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("refuses an oversized request before opening a socket", async () => {
    const test = simulation();
    await expect(test.transport.operational({ input: "x".repeat(8193) }, false, 500, async () => undefined))
      .rejects.toMatchObject({ code: "unavailable" });
    expect(test.open).not.toHaveBeenCalled();
  });
});
