import { describe, expect, it } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createInMemoryRailwayHttp, exerciseExactShaProtocol } from "./railway-exact-sha-protocol";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const sha = "a".repeat(40), deployment = "11111111-1111-1111-1111-111111111111";
const base = { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.apiServiceId, sha };
describe("Railway exact-SHA GraphQL offline contract", () => {
  it.each([target.apiServiceId, target.webServiceId])("serializes the exact documented mutation for %s", serviceId => {
    const fake = createInMemoryRailwayHttp({ kind: "response", status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: deployment } }) });
    const result = exerciseExactShaProtocol({ ...base, serviceId }, fake);
    expect(fake.calls()).toHaveLength(1);
    expect(fake.calls()[0]).toEqual({ url: "https://backboard.railway.com/graphql/v2", method: "POST", contentType: "application/json", body: JSON.stringify({ query: "mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!, $commitSha: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha) }", variables: { serviceId, environmentId: target.environmentId, commitSha: sha } }) });
    expect(result).toMatchObject({ outcome: "SIMULATED_ACCEPTED", mode: "SIMULATED_UNVERIFIED", authorizedToDeploy: false, deploymentId: deployment, retry: false });
  });
  it("rejects wrong identities, malformed SHAs and injected transports", () => {
    const fake = createInMemoryRailwayHttp({ kind: "timeout" });
    for (const bad of [{ ...base, sha: "bad" }, { ...base, projectId: "wrong" }, { ...base, environmentId: "wrong" }, { ...base, serviceId: "wrong" }]) expect(exerciseExactShaProtocol(bad, fake).reason).toBe("INVALID_TARGET_OR_SHA");
    expect(fake.calls()).toHaveLength(0);
    expect(exerciseExactShaProtocol(base, { calls: () => [] }).reason).toBe("UNTRUSTED_TRANSPORT");
  });
  it.each([
    [{ kind: "timeout" as const }, "TIMEOUT_UNKNOWN"], [{ kind: "network-error" as const }, "NETWORK_UNKNOWN"],
    [{ kind: "response" as const, status: 503, body: "synthetic-secret" }, "HTTP_UNKNOWN"],
    [{ kind: "response" as const, status: 200, body: "synthetic-secret" }, "RESPONSE_INVALID"],
    [{ kind: "response" as const, status: 200, body: JSON.stringify({ errors: [{ message: "synthetic-secret" }], data: { serviceInstanceDeployV2: deployment } }) }, "GRAPHQL_UNKNOWN"],
    [{ kind: "response" as const, status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: null } }) }, "GRAPHQL_UNKNOWN"],
  ])("treats ambiguous responses conservatively without retry", (reply, reason) => {
    const fake = createInMemoryRailwayHttp(reply); const result = exerciseExactShaProtocol(base, fake);
    expect(result).toMatchObject({ outcome: "UNKNOWN", reason, authorizedToDeploy: false, deploymentId: null, retry: false });
    expect(JSON.stringify(result)).not.toContain("synthetic-secret"); expect(fake.calls()).toHaveLength(1);
  });
});
