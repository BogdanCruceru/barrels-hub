import { describe, expect, it, vi } from "vitest";
import { createMockStatusReader, type MockProvider } from "./local-status-reader";
const project = "11111111-1111-4111-8111-111111111111", env = "22222222-2222-4222-8222-222222222222";
const api = "33333333-3333-4333-8333-333333333333", web = "44444444-4444-4444-8444-444444444444";
const a = "55555555-5555-4555-8555-555555555555", b = "66666666-6666-4666-8666-666666666666", c = "77777777-7777-4777-8777-777777777777", d = "88888888-8888-4888-8888-888888888888";
const time = "2026-01-01T12:00:00.000Z", now = new Date(time), branch = "example/demo";
const registry = () => ({ version: 1, instances: [{ id: "demo-devtest", classification: "DEVTEST", railwayProjectId: project, railwayEnvironmentId: env, apiServiceId: api, webServiceId: web, supabaseProjectId: "a".repeat(20), branch, critical: false }] });
const bindings = () => [{ instanceId: "demo-devtest", apiRepositoryId: "123", webRepositoryId: "456" }];
const deployed = (id: string, sha = "a".repeat(40)) => ({ id, sha, state: "SUCCESS" });
const provider: MockProvider = async req => req.operation === "GITHUB_HEAD" ? { status: "OK", data: { repositoryId: req.repositoryId, branch, headSha: "b".repeat(40), observedAt: time } } : { status: "OK", data: { projectId: project, environmentId: env, serviceId: req.serviceId, repositoryId: req.repositoryId, branch, active: deployed(req.role === "api" ? a : c), latest: deployed(req.role === "api" ? b : d), stagedChanges: false, observedAt: time } };
const setup = (mock: MockProvider = provider, timeout = 100) => createMockStatusReader(registry(), bindings(), mock, 60_000, timeout);
const run = (mock: MockProvider = provider) => setup(mock).read({ instanceId: "demo-devtest" }, now);

describe("synthetic local status reader", () => {
  it("uses only fixed read operations and registered targets, separately for API and Web", async () => {
    const mock = vi.fn(provider), report = await run(mock);
    expect(report.status).toBe("UNKNOWN"); expect(report.provenance).toBe("SIMULATED_UNVERIFIED"); expect(report.authorizedToDeploy).toBe(false);
    expect(mock.mock.calls).toHaveLength(4);
    expect(mock.mock.calls.map(([r]) => [r.operation, r.role, r.serviceId])).toEqual([["GITHUB_HEAD", "api", api], ["RAILWAY_DEPLOYMENTS", "api", api], ["GITHUB_HEAD", "web", web], ["RAILWAY_DEPLOYMENTS", "web", web]]);
    expect(report.services.api.active?.id).toBe(a); expect(report.services.api.latest?.id).toBe(b);
    expect(report.services.web.active?.id).toBe(c); expect(report.services.web.latest?.id).toBe(d);
  });
  it("rejects unknown target, arbitrary parameters and command injection before calling provider", async () => {
    const mock = vi.fn(provider), reader = setup(mock);
    for (const input of [{ instanceId: "unknown" }, { instanceId: "demo-devtest", operation: "deploy" }, { instanceId: "demo-devtest; deploy" }, { instanceId: "demo-devtest", serviceId: web }]) expect((await reader.read(input, now)).status).toBe("BLOCKED");
    expect(mock).not.toHaveBeenCalled();
  });
  it("rejects invalid registry and binding and clones approved targets", async () => {
    const reg = registry(); reg.instances[0]!.apiServiceId = web;
    expect(() => createMockStatusReader(reg, bindings(), provider)).toThrow("INVALID_READER_CONFIGURATION");
    expect(() => createMockStatusReader(registry(), [{ ...bindings()[0], apiRepositoryId: "1;deploy" }], provider)).toThrow("INVALID_READER_CONFIGURATION");
    const source = registry(), mock = vi.fn(provider), reader = createMockStatusReader(source, bindings(), mock); source.instances[0]!.apiServiceId = web;
    await reader.read({ instanceId: "demo-devtest" }, now); expect(mock.mock.calls[0]![0].serviceId).toBe(api);
  });
  it.each(["HTTP_401", "HTTP_403", "UNAVAILABLE"])("handles %s without exposing payload", async status => {
    const report = await run(async () => ({ status, data: "synthetic-secret-value" }));
    expect(report.status).toBe("UNKNOWN"); expect(report.reasons.join()).toContain(status); expect(JSON.stringify(report)).not.toContain("synthetic-secret-value");
  });
  it("handles timeout and rejected calls without leaking errors", async () => {
    const report = await setup(async req => req.role === "api" ? new Promise(() => {}) : Promise.reject(new Error("synthetic-secret-value")), 5).read({ instanceId: "demo-devtest" }, now);
    expect(report.status).toBe("UNKNOWN"); expect(report.reasons.join()).toContain("UNAVAILABLE_OR_TIMEOUT"); expect(JSON.stringify(report)).not.toContain("synthetic-secret-value");
  });
  it("treats stale and incomplete data as unknown", async () => {
    const report = await run(async req => { const r = await provider(req) as { status: string; data: Record<string, unknown> }; if (req.role === "api") r.data.observedAt = "2025-01-01T00:00:00.000Z"; else if (req.operation === "RAILWAY_DEPLOYMENTS") r.data.active = null; return r; });
    expect(report.reasons).toContain("api_GITHUB_INCOMPLETE_OR_STALE"); expect(report.reasons).toContain("web_RAILWAY_INCOMPLETE"); expect(report.services.web.active).toBeNull(); expect(report.status).toBe("UNKNOWN");
  });
  it.each(["projectId", "environmentId", "serviceId", "repositoryId", "branch"])("blocks railway identity mismatch: %s", async field => {
    const report = await run(async req => { const r = await provider(req) as { status: string; data: Record<string, unknown> }; if (req.operation === "RAILWAY_DEPLOYMENTS" && req.role === "api") r.data[field] = field === "repositoryId" ? "999" : field === "branch" ? "other" : d; return r; });
    expect(report.status).toBe("BLOCKED"); expect(report.reasons).toContain("api_RAILWAY_IDENTITY_MISMATCH");
  });
  it("blocks GitHub repository mismatch and contradictory deployment and staged changes", async () => {
    const report = await run(async req => { const r = await provider(req) as { status: string; data: Record<string, unknown> }; if (req.role === "api" && req.operation === "GITHUB_HEAD") r.data.repositoryId = "999"; if (req.role === "web" && req.operation === "RAILWAY_DEPLOYMENTS") { r.data.latest = deployed(c, "c".repeat(40)); r.data.stagedChanges = true; } return r; });
    expect(report.status).toBe("BLOCKED"); expect(report.reasons).toContain("api_GITHUB_IDENTITY_MISMATCH"); expect(report.reasons).toContain("web_DEPLOYMENT_CONTRADICTION"); expect(report.reasons).toContain("web_STAGED_CHANGES");
  });
  it("blocks failed deployments and handles provider response with fake status objects", async () => {
    const report = await run(async req => { const r = await provider(req) as { status: unknown; data: Record<string, unknown> }; if (req.role === "api" && req.operation === "RAILWAY_DEPLOYMENTS") r.data.latest = { ...deployed(b), state: "FAILED" }; if (req.role === "web" && req.operation === "GITHUB_HEAD") r.status = { toString: () => "synthetic-secret-value" }; return r; });
    expect(report.status).toBe("BLOCKED"); expect(report.reasons).toContain("api_LATEST_NOT_SUCCESS"); expect(JSON.stringify(report)).not.toContain("synthetic-secret-value");
  });
  it("rejects unsolicited provider fields rather than leaking them", async () => {
    const report = await run(async req => { const r = await provider(req) as { status: string; data: Record<string, unknown> }; r.data.extra = "synthetic-secret-value"; return r; });
    expect(report.reasons.join()).toContain("INCOMPLETE_OR_STALE"); expect(JSON.stringify(report)).not.toContain("synthetic-secret-value");
  });
});
