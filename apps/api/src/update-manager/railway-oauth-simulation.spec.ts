import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessSimulatedActiveDeployments, createSimulatedOAuth, SIMULATED_SCOPES } from "./railway-oauth-simulation";

const now = 1_800_000_000_000;
const target = APPROVED_READ_ONLY_TARGETS[0]!;
const fixture = () => ({ projectId: target.projectId, environmentId: target.environmentId, services: { api: { serviceId: target.apiServiceId, activeDeployments: [{ id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }] }, web: { serviceId: target.webServiceId, activeDeployments: [{ id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" }] } } });

describe("isolated OAuth simulation", () => {
  it("uses only the approved scopes and S256 with a one-use random state", () => {
    const flow = createSimulatedOAuth(now), exchange = vi.fn((request: { verifier: string }) => createHash("sha256").update(request.verifier).digest("base64url") === flow.request.codeChallenge);
    expect(SIMULATED_SCOPES).toEqual(["openid", "project:viewer"]);
    expect(flow.request.codeChallengeMethod).toBe("S256");
    const callback = `${flow.request.redirectUri}?code=synthetic&state=${flow.request.state}&iss=https%3A%2F%2Fbackboard.railway.com`;
    expect(flow.complete(callback, now + 1, exchange)).toBe(true);
    expect(flow.complete(callback, now + 2, exchange)).toBe(false);
    expect(exchange).toHaveBeenCalledOnce();
    expect(createSimulatedOAuth(now).request.state).not.toBe(flow.request.state);
  });
  it.each(["wrong-state", "wrong-host", "duplicate", "fragment", "expired", "wrong-issuer", "missing-issuer"])("rejects %s before exchange", kind => {
    const flow = createSimulatedOAuth(now), exchange = vi.fn();
    let url = `${flow.request.redirectUri}?code=synthetic&state=${flow.request.state}&iss=https%3A%2F%2Fbackboard.railway.com`;
    if (kind === "wrong-state") url = url.replace(flow.request.state, "wrong");
    if (kind === "wrong-host") url = url.replace("127.0.0.1", "localhost");
    if (kind === "duplicate") url += "&code=another";
    if (kind === "fragment") url += "#bad";
    if (kind === "wrong-issuer") url = url.replace("backboard.railway.com", "example.invalid");
    if (kind === "missing-issuer") url = url.replace("&iss=https%3A%2F%2Fbackboard.railway.com", "");
    expect(flow.complete(url, now + (kind === "expired" ? 300_001 : 1), exchange)).toBe(false);
    expect(exchange).not.toHaveBeenCalled();
  });
  it("never returns fixture exchange data or thrown errors", () => {
    const flow = createSimulatedOAuth(now);
    expect(flow.complete(`${flow.request.redirectUri}?code=synthetic&state=${flow.request.state}&iss=https%3A%2F%2Fbackboard.railway.com`, now, () => ({ token: "synthetic-private" }))).toBe(false);
  });
});

describe("active deployment fixtures", () => {
  it("keeps fixture provenance unverified and never authorizes", () => {
    const result = assessSimulatedActiveDeployments(target.id, fixture(), now, now);
    expect(result.services.api?.sha).toBe("a".repeat(40)); expect(result.services.web?.sha).toBe("b".repeat(40));
    expect(result).toMatchObject({ status: "UNKNOWN", provenance: "SIMULATED_UNVERIFIED", authorizedToDeploy: false });
  });
  it("rejects targets, stale evidence and identity conflicts", () => {
    const bad = fixture(); bad.projectId = "wrong";
    for (const [id, data, observed] of [["unapproved", fixture(), now], [target.id, bad, now], [target.id, fixture(), now - 300_001]] as const) expect(assessSimulatedActiveDeployments(id, data, observed, now).services.api).toBeNull();
  });
  it("rejects multiple, incomplete and contradictory active deployments", () => {
    const multi = fixture(); multi.services.api.activeDeployments.push({ ...multi.services.api.activeDeployments[0]! });
    expect(assessSimulatedActiveDeployments(target.id, multi, now, now).services.api).toBeNull();
    const invalid = fixture(); invalid.services.api.serviceId = "wrong";
    expect(assessSimulatedActiveDeployments(target.id, invalid, now, now).services.api).toBeNull();
    const collision = fixture(); collision.services.web.activeDeployments[0]!.id = collision.services.api.activeDeployments[0]!.id;
    expect(assessSimulatedActiveDeployments(target.id, collision, now, now).services).toEqual({ api: null, web: null });
    expect(assessSimulatedActiveDeployments(target.id, { errors: ["synthetic-private"] }, now, now)).not.toHaveProperty("errors");
  });
});
