import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createExactShaHttpTestDouble, exerciseExactShaHttp } from "./railway-exact-sha-http";

const target = APPROVED_READ_ONLY_TARGETS.find(item => item.id === "development-test")!;
const sha = "a".repeat(40), deployment = "11111111-1111-1111-1111-111111111111";
const input = { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.apiServiceId, sha };
const credential = async () => "synthetic-credential";

describe("disabled Railway HTTPS transport", () => {
  it("cannot access credentials or network in normal operation", async () => {
    const provider = vi.fn(credential);
    expect(await exerciseExactShaHttp(input, provider)).toMatchObject({ reason: "TRANSPORT_DISABLED", authorizedToDeploy: false, outcome: "UNKNOWN" });
    expect(provider).not.toHaveBeenCalled();
  });
  it.each([target.apiServiceId, target.webServiceId])("serializes exact approved service %s for the sealed fake", async serviceId => {
    const fake = createExactShaHttpTestDouble({ kind: "response", status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: deployment } }) });
    const result = await exerciseExactShaHttp({ ...input, serviceId }, credential, fake);
    expect(result).toMatchObject({ reason: "SIMULATED_ACCEPTED_UNVERIFIED", outcome: "UNKNOWN", authorizedToDeploy: false, deploymentId: deployment, retry: false });
    expect(fake.calls()).toHaveLength(1);
    const call = fake.calls()[0]!;
    expect(call.url).toBe("https://backboard.railway.com/graphql/v2"); expect(call.method).toBe("POST");
    expect(JSON.parse(call.body).variables).toEqual({ serviceId, environmentId: target.environmentId, commitSha: sha });
    expect(JSON.stringify(fake.calls())).not.toContain("synthetic-credential");
  });
  it("rejects malformed targets, credentials and untrusted transports without sending", async () => {
    const fake = createExactShaHttpTestDouble({ kind: "timeout" }), provider = vi.fn(credential);
    for (const bad of [{ ...input, sha: "bad" }, { ...input, projectId: "wrong" }, { ...input, environmentId: "wrong" }, { ...input, serviceId: "wrong" }]) expect((await exerciseExactShaHttp(bad, provider, fake)).reason).toBe("INVALID_TARGET_OR_SHA");
    expect((await exerciseExactShaHttp(input, async () => "bad\nsecret", fake)).reason).toBe("CREDENTIAL_UNAVAILABLE");
    expect((await exerciseExactShaHttp(input, provider, { calls: () => [] })).reason).toBe("TRANSPORT_DISABLED");
    expect(provider).not.toHaveBeenCalled(); expect(fake.calls()).toHaveLength(0);
  });
  it.each([
    [{ kind: "timeout" as const }, "TIMEOUT_UNKNOWN"], [{ kind: "network-error" as const }, "NETWORK_UNKNOWN"],
    [{ kind: "response" as const, status: 403, body: "synthetic-private" }, "HTTP_UNKNOWN"],
    [{ kind: "response" as const, status: 200, body: "synthetic-private" }, "RESPONSE_INVALID"],
    [{ kind: "response" as const, status: 200, body: "x".repeat(131073) }, "NETWORK_UNKNOWN"],
    [{ kind: "response" as const, status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: null } }) }, "GRAPHQL_UNKNOWN"],
    [{ kind: "response" as const, status: 200, body: JSON.stringify({ errors: [{ message: "synthetic-private" }], data: { serviceInstanceDeployV2: deployment } }) }, "GRAPHQL_UNKNOWN"],
  ])("returns a sanitized unknown without retry", async (reply, reason) => {
    const fake = createExactShaHttpTestDouble(reply), result = await exerciseExactShaHttp(input, credential, fake);
    expect(result).toMatchObject({ reason, outcome: "UNKNOWN", authorizedToDeploy: false, retry: false, deploymentId: null });
    expect(JSON.stringify(result)).not.toContain("synthetic-private"); expect(fake.calls()).toHaveLength(1);
  });
});
