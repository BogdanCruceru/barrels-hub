import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { readActiveDeployments } from "./railway-oauth-transport";
import { assessRailwayReleasePreflight } from "./railway-release-preflight";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "client-production")!, now = new Date("2026-01-02T12:00:00.000Z"), time = "2026-01-02T11:59:30.000Z";
function snapshot() {
  const active = (id: string) => ({ id, sha: "a".repeat(40), state: "SUCCESS", observedAt: time });
  return { instanceId: target.projectId, projectId: target.projectId, environmentId: target.environmentId, expectedServices: { api: target.apiServiceId, web: target.webServiceId }, observedProjectId: target.projectId, observedEnvironmentId: target.environmentId, provider: "RAILWAY", source: "CLAIMED_AUTHENTICATED", observedAt: time, providerStatus: "OK", services: { api: { id: target.apiServiceId, active: active("11111111-1111-1111-1111-111111111111"), latest: null as null | ReturnType<typeof active> }, web: { id: target.webServiceId, active: active("22222222-2222-2222-2222-222222222222"), latest: null as null | ReturnType<typeof active> } } };
}
const config = () => ({ projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, observedAt: time, autoDeployApi: false, autoDeployWeb: false, stagedChanges: false, concurrentDeployments: false });
const run = (declaration: unknown = null, configuration: unknown = null, trusted: unknown = null, age: number | null = 60000) => assessRailwayReleasePreflight(target.id, declaration, configuration, trusted, now, age);
const check = (r: ReturnType<typeof run>, id: string) => r.checks.find(c => c.id === id)!;

describe("Railway release preflight without live access", () => {
  it("keeps missing evidence and application health UNKNOWN", () => {
    const r = run(); expect(r).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", declarationKind: "NONE", authorizedToDeploy: false });
    expect(check(r, "api_active").status).toBe("UNKNOWN"); expect(check(r, "api_health").status).toBe("UNKNOWN"); expect(check(r, "configuration").status).toBe("UNKNOWN");
    expect(assessRailwayReleasePreflight("wrong", null, null, null, now, 60000).status).toBe("BLOCKED");
  });
  it.each(["MANUAL", "SIMULATED"]) ("does not authenticate %s declarations or fabricated JSON", kind => {
    const s = snapshot(), fake = { status: "UNKNOWN", provenance: "VERIFIED", authorizedToDeploy: false, observedAt: time, diagnostics: [], services: { api: { id: s.services.api.active.id, sha: s.services.api.active.sha, state: "SUCCESS" }, web: { id: s.services.web.active.id, sha: s.services.web.active.sha, state: "SUCCESS" } } };
    const r = run({ kind, snapshot: s }, config(), fake); expect(r).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", declarationKind: kind, authorizedToDeploy: false });
    for (const id of ["provider_identity", "api_active", "web_active", "api_health", "web_health", "auto_deploy_api"]) expect(check(r, id).status).toBe("UNKNOWN");
  });
  it("blocks wrong identities and contradictory deployment evidence", () => {
    const wrong = snapshot(); wrong.observedEnvironmentId = target.projectId;
    expect(check(run({ kind: "MANUAL", snapshot: wrong }), "provider_identity").status).toBe("BLOCKED");
    const collision = snapshot(); collision.services.web.active.id = collision.services.api.active.id;
    expect(check(run({ kind: "MANUAL", snapshot: collision }), "api_active").status).toBe("BLOCKED");
    const contradiction = snapshot(); contradiction.services.api.latest = { ...contradiction.services.api.active, sha: "b".repeat(40) };
    expect(run({ kind: "MANUAL", snapshot: contradiction }).status).toBe("BLOCKED");
  });
  it("keeps missing services, stale observations and provider unavailability UNKNOWN", () => {
    const s = snapshot(); (s.services as { web: typeof s.services.web | null }).web = null; s.observedAt = "2025-01-01T00:00:00.000Z"; s.providerStatus = "UNAVAILABLE";
    const r = run({ kind: "SIMULATED", snapshot: s }); expect(check(r, "web_active").status).toBe("UNKNOWN"); expect(check(r, "provider_access").detail).toContain("PROVIDER_UNAVAILABLE"); expect(r.provenance).toBe("UNVERIFIED");
    expect(run({ kind: "MANUAL", snapshot: snapshot() }, null, null, null).status).toBe("UNKNOWN");
  });
  it("blocks denied access and unsafe declared conditions without echoing values", () => {
    const s = snapshot(); s.providerStatus = "HTTP_403"; const c = { ...config(), stagedChanges: true };
    const r = run({ kind: "MANUAL", snapshot: s }, c); expect(check(r, "provider_access").status).toBe("BLOCKED"); expect(check(r, "staged_changes").status).toBe("BLOCKED");
    const secret = run(null, { ...config(), environmentVariables: { SECRET: "synthetic-private-value" } }); expect(secret.status).toBe("BLOCKED"); expect(JSON.stringify(secret)).not.toContain("synthetic-private-value");
  });
  it("rejects malformed or stale policy and mismatched configuration identity", () => {
    expect(run(null, config(), null, 60001).status).toBe("BLOCKED");
    expect(check(run(null, { ...config(), projectId: target.environmentId }), "configuration_identity").status).toBe("BLOCKED");
    const old = run(null, { ...config(), observedAt: "2020-01-01T00:00:00.000Z" }); expect(check(old, "auto_deploy_api").detail).toContain("stale");
  });
  it("keeps mocked Railway errors untrusted without calling the real provider", async () => {
    const fetcher = vi.fn(async () => new Response("synthetic-sensitive-output", { status: 401 })) as unknown as typeof fetch;
    const mocked = await readActiveDeployments("synthetic-token", target.id, fetcher);
    const r = run(null, null, mocked); expect(fetcher).toHaveBeenCalled(); expect(r.provenance).toBe("UNVERIFIED"); expect(JSON.stringify(r)).not.toContain("synthetic-sensitive-output"); expect(JSON.stringify(r)).not.toContain("synthetic-token");
  });
});
