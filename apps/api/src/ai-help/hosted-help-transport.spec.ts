import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import type { request } from "node:https";
import type { RequestOptions } from "node:https";
import { describe, expect, it, vi } from "vitest";
import { HelpDispatchRefused } from "./help-bridge";
import { clientSemanticDataPolicy, hostedHelpConfig, type HostedHelpConfig } from "./hosted-help-config";
import { HostedHelpTransport } from "./hosted-help-transport";
import { configuredHelpProfile } from "./help-provider";
import { HostedSemanticQualification } from "./hosted-semantic-qualification";
import { semanticPayload } from "./semantic-provider";
import { assertApprovedProductionCa } from "../database/migration-connection";

vi.mock("node:fs", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});
vi.mock("../database/migration-connection", async importOriginal => {
  const actual = await importOriginal<typeof import("../database/migration-connection")>();
  return { ...actual, assertApprovedProductionCa: vi.fn(actual.assertApprovedProductionCa) };
});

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

function clientEnvironment() {
  const databaseProject = "hvpvodjhmmqklrgshwsw";
  const host = "aws-0-eu-central-1.pooler.supabase.com";
  return {
    ...environment(), AI_HELP_HOSTED_DEVTEST: undefined, AI_HELP_HOSTED_CLIENT_PRODUCTION: "true",
    AI_HELP_CLIENT_DISCLOSURE_POLICY: "client-production-operational-bands-v1",
    RAILWAY_PROJECT_ID: "a8c01a79-56d9-4e44-a50b-b9f5d406b381",
    RAILWAY_ENVIRONMENT_ID: "864f7470-3b98-467a-9f60-e0042c87df99",
    AI_HELP_HOSTED_ENVIRONMENT_ID: "864f7470-3b98-467a-9f60-e0042c87df99",
    RAILWAY_SERVICE_ID: "c0e77764-8416-4994-8c87-d42384cc60f8",
    AI_HELP_HOSTED_DATABASE: "postgres", AI_HELP_HOSTED_INSTANCE: "client-" + databaseProject,
    DATABASE_URL: `postgresql://postgres.${databaseProject}@${host}/postgres?sslmode=verify-full&sslrootcert=/tmp/barrels-client-ca.Ab23Cd`,
    AI_HELP_LEDGER_DATABASE_URL: `postgresql://ai_help_runtime.${databaseProject}:${randomUUID()}@${host}/postgres?sslmode=verify-full`,
    AI_HELP_OPENAI_PROJECT: "proj_Z8M0w2gOJTySmnsl2IsA485X", AI_HELP_OPENAI_ORGANIZATION: "org-PoaPJV9I9P65dZ6W3Lri8w23",
  };
}

function readClientConfig(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = "linux") {
  const parsed: { config: HostedHelpConfig | null } = { config: null };
  vi.mocked(readFileSync).withImplementation(() => Buffer.from("approved Client test CA"), () => {
    vi.mocked(assertApprovedProductionCa).withImplementation(() => undefined, () => {
      parsed.config = hostedHelpConfig(env, platform);
    });
  });
  return parsed.config;
}

function semanticFixture() {
  const env: NodeJS.ProcessEnv = { ...clientEnvironment(), AI_HELP_V3_ENABLED: "true", AI_HELP_V3_DATA_POLICY: clientSemanticDataPolicy };
  return { env, config: readClientConfig(env)! };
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

  it("enables the production policy only for the bound Client API, project and verified ledger route", () => {
    const databaseProject = "hvpvodjhmmqklrgshwsw";
    const clientEnv = clientEnvironment();
    const candidateCa = Buffer.from("approved Client test CA");
    vi.mocked(readFileSync).mockReturnValueOnce(candidateCa);
    vi.mocked(assertApprovedProductionCa).mockImplementationOnce(() => undefined);
    const config = hostedHelpConfig(clientEnv, "linux");
    expect(config).toMatchObject({ clientProduction: true, database: "postgres", ledgerTlsCa: candidateCa });
    expect(readFileSync).toHaveBeenCalledWith("/tmp/barrels-client-ca.Ab23Cd");
    expect(assertApprovedProductionCa).toHaveBeenCalledWith(candidateCa);
    expect(new URL(config!.ledgerUrl).search).toBe("");
    vi.mocked(readFileSync).mockReturnValueOnce(Buffer.from("different CA"));
    expect(hostedHelpConfig(clientEnv, "linux")).toBeNull();
    for (const change of [
      { AI_HELP_CLIENT_DISCLOSURE_POLICY: undefined }, { AI_HELP_HOSTED_DEVTEST: "true" },
      { AI_HELP_HOSTED_DEVTEST: "true", AI_HELP_HOSTED_CLIENT_PRODUCTION: undefined, AI_HELP_CLIENT_DISCLOSURE_POLICY: undefined },
      { DATABASE_URL: clientEnv.DATABASE_URL.split("&")[0] },
      { DATABASE_URL: clientEnv.DATABASE_URL.replace("verify-full", "require") },
      { DATABASE_URL: clientEnv.DATABASE_URL.replace("barrels-client-ca.Ab23Cd", "different-root.pem") },
      { DATABASE_URL: clientEnv.DATABASE_URL.replace("verify-full", "require&uselibpqcompat=true") },
      { RAILWAY_PROJECT_ID: randomUUID() }, { RAILWAY_SERVICE_ID: randomUUID() },
      { AI_HELP_OPENAI_PROJECT: "proj_synthetic_local_test" },
      { AI_HELP_HOSTED_INSTANCE: "devtest-ogjorcenpvkrknjvarve" },
      { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
      { AI_HELP_LEDGER_DATABASE_URL: clientEnv.AI_HELP_LEDGER_DATABASE_URL.replace("verify-full", "require") },
      { AI_HELP_LEDGER_DATABASE_URL: clientEnv.AI_HELP_LEDGER_DATABASE_URL.replace("ai_help_runtime", "other_role") },
      { AI_HELP_LEDGER_DATABASE_URL: clientEnv.AI_HELP_LEDGER_DATABASE_URL.replace(databaseProject, "different-project") },
    ]) expect(hostedHelpConfig({ ...clientEnv, ...change }, "linux")).toBeNull();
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

  it("enables Client semantic processing only under the distinct production policy and verified binding", () => {
    const { env, config } = semanticFixture();
    expect(HostedSemanticQualification.from(config)).not.toBeNull();
    for (const change of [
      { AI_HELP_V3_ENABLED: "false" }, { AI_HELP_V3_DATA_POLICY: undefined },
      { AI_HELP_V3_DATA_POLICY: "devtest-operational-v1" }, { AI_HELP_V3_DATA_POLICY: "commercial-operational-v1" },
      { AI_HELP_V3_DATA_POLICY: "true" }, { AI_HELP_HOSTED_COMMERCIAL: "true" },
    ]) {
      const originalCapability = readClientConfig({ ...env, ...change });
      expect(originalCapability?.clientProduction).toBe(true);
      expect(HostedSemanticQualification.from(originalCapability)).toBeNull();
    }
    for (const change of [
      { RAILWAY_PROJECT_ID: randomUUID() }, { RAILWAY_ENVIRONMENT_ID: randomUUID() },
      { RAILWAY_SERVICE_ID: randomUUID() }, { AI_HELP_HOSTED_DEVTEST: "true" },
      { AI_HELP_OPENAI_PROJECT: "proj_other" }, { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
      { DATABASE_URL: env.DATABASE_URL!.replace("hvpvodjhmmqklrgshwsw", "another-project") },
    ]) expect(HostedSemanticQualification.from(readClientConfig({ ...env, ...change }))).toBeNull();
    expect(HostedSemanticQualification.from(readClientConfig(env, "win32"))).toBeNull();
    const devTest = { ...environment(), AI_HELP_V3_ENABLED: "true", AI_HELP_V3_DATA_POLICY: clientSemanticDataPolicy };
    expect(HostedSemanticQualification.from(hostedHelpConfig(devTest, "linux"))).toBeNull();
  });

  it("sends a sealed operational request only after H1 and keeps the model request stateless", async () => {
    const { config } = semanticFixture();
    const policy = HostedSemanticQualification.from(config)!;
    const test = simulation(config, policy);
    const question = 'Care este termenul? {"password":"fictiv de probă"}';
    const input = { requestId: randomUUID(), screen: "tasks", contextVersion: "test", question } as const;
    const packet = semanticPayload(input, configuredHelpProfile({})!, 1_024, undefined, [], false, false, new Date().toISOString());
    const guard = vi.fn(async () => undefined);
    await expect(test.transport.semantic(packet, true, 500, guard)).rejects.toMatchObject({ code: "disabled" });
    expect(test.open).not.toHaveBeenCalled();
    policy.seal(packet);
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

  it("refuses a changed packet before TLS and after H1", async () => {
    const { config } = semanticFixture();
    const qualification = HostedSemanticQualification.from(config)!;
    const test = simulation(config, qualification);
    const packet = { model: "gpt-6.2-sol", input: "Care lucrări așteaptă verificarea?", store: false };
    qualification.seal(packet);
    packet.input = "Modificat";
    const guard = vi.fn(async () => { packet.input = "Modificat după TLS"; });
    await expect(test.transport.semantic(packet, false, 500, guard)).rejects.toMatchObject({ code: "disabled" });
    expect(test.open).not.toHaveBeenCalled();
    packet.input = "Care lucrări așteaptă verificarea?";
    const rejected = expect(test.transport.semantic(packet, false, 500, guard)).rejects.toMatchObject({ code: "disabled" });
    test.establish();
    await rejected;
    expect(guard).toHaveBeenCalledOnce();
    expect(test.outgoing.end).not.toHaveBeenCalled();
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
