import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS, validateApprovedTargets } from "./approved-read-only-targets";
import { createRailwayFixtureReader } from "./railway-read-only";
const dep = { id: "11111111-1111-4111-8111-111111111111", status: "SUCCESS", createdAt: "2026-11-05T14:06:25.432Z", meta: { commitHash: "a".repeat(40), ignoredSecret: "synthetic-secret" } };
function fixture(target = APPROVED_READ_ONLY_TARGETS[0]!) {
  return vi.fn(async (args: readonly string[]) => args[0] === "status" ? JSON.stringify({ id: target.projectId, environments: { edges: [{ node: { id: target.environmentId } }] }, services: { edges: [{ node: { id: target.apiServiceId } }, { node: { id: target.webServiceId } }] } }) : JSON.stringify([dep]));
}
describe("approved Railway read-only reader", () => {
  it("contains three unique immutable project/environment/service bindings", () => {
    expect(validateApprovedTargets(APPROVED_READ_ONLY_TARGETS)).toBe(true); expect(APPROVED_READ_ONLY_TARGETS).toHaveLength(3);
    expect(new Set(APPROVED_READ_ONLY_TARGETS.flatMap(t => [t.apiServiceId, t.webServiceId])).size).toBe(6);
    const rows = APPROVED_READ_ONLY_TARGETS.map(x => ({ ...x })); rows[1]!.apiServiceId = rows[0]!.apiServiceId; expect(validateApprovedTargets(rows)).toBe(false);
    rows[1]!.apiServiceId = "--deploy"; expect(validateApprovedTargets(rows)).toBe(false);
  });
  it.each(APPROVED_READ_ONLY_TARGETS)("reads only approved project and both distinct services: $id", async target => {
    const run = fixture(target), report = await createRailwayFixtureReader(run)({ instanceId: target.id });
    expect(report.status).toBe("UNKNOWN"); expect(report.authorizedToDeploy).toBe(false); expect(report.source).toBe("SIMULATED_UNVERIFIED"); expect(report.observedAt).toBeTruthy();
    expect(report.services.api.serviceId).toBe(target.apiServiceId); expect(report.services.web.serviceId).toBe(target.webServiceId);
    expect(report.services.api.active).toBeNull(); expect(report.services.api.latest?.sha).toBe("a".repeat(40));
    expect(run.mock.calls).toEqual([[["status", "--project", target.projectId, "--environment", target.environmentId, "--json"]], [["deployment", "list", "--project", target.projectId, "--environment", target.environmentId, "--service", target.apiServiceId, "--limit", "1", "--json"]], [["deployment", "list", "--project", target.projectId, "--environment", target.environmentId, "--service", target.webServiceId, "--limit", "1", "--json"]]]);
    expect(JSON.stringify(report)).not.toContain("synthetic-secret");
  });
  it("blocks unapproved targets, browser arguments and injection before executing anything", async () => {
    const run = fixture(), read = createRailwayFixtureReader(run);
    for (const input of [{ instanceId: "development-test;deploy" }, { instanceId: "development-test", serviceId: "--deploy" }, { instanceId: "unknown" }, { command: "up" }]) expect((await read(input)).status).toBe("BLOCKED");
    expect(run).not.toHaveBeenCalled();
  });
  it("rejects mismatched and incomplete identity before reading deployments", async () => {
    const run = vi.fn(async () => JSON.stringify({ id: APPROVED_READ_ONLY_TARGETS[0]!.projectId, environments: { edges: [] }, services: { edges: [] } }));
    const result = await createRailwayFixtureReader(run)({ instanceId: "development-test" }); expect(result.status).toBe("BLOCKED"); expect(run).toHaveBeenCalledTimes(1);
  });
  it.each(["401 secret", "403 secret", "timeout secret"])("sanitizes read errors: %s", async message => {
    const run = vi.fn(async () => { throw new Error(message); }); const result = await createRailwayFixtureReader(run)({ instanceId: "development-test" });
    expect(result.reasons).toEqual(["IDENTITY_READ_UNAVAILABLE"]); expect(JSON.stringify(result)).not.toContain("secret");
  });
  it("rejects malformed responses and invalid SHA without returning raw data", async () => {
    const base = fixture(); const run = vi.fn(async (args: readonly string[]) => args[0] === "status" ? base(args) : JSON.stringify([{ ...dep, meta: { commitHash: "synthetic-secret" } }]));
    const result = await createRailwayFixtureReader(run)({ instanceId: "development-test" }); expect(result.reasons).toContain("api_INCOMPLETE_OR_INVALID"); expect(result.services.api.latest).toBeNull(); expect(JSON.stringify(result)).not.toContain("synthetic-secret");
  });
  it("retains separate unknown for unavailable SHA and never infers active", async () => {
    const base = fixture(); const run = async (args: readonly string[]) => args[0] === "status" ? base(args) : JSON.stringify([{ ...dep, meta: {} }]);
    const result = await createRailwayFixtureReader(run)({ instanceId: "development-test" }); expect(result.reasons).toContain("api_SHA_UNKNOWN"); expect(result.services.api.latest?.sha).toBeNull(); expect(result.services.api.active).toBeNull();
  });
  it("handles partial service failure without exposing stderr", async () => {
    const base = fixture(); const run = async (args: readonly string[]) => { if (args.includes(APPROVED_READ_ONLY_TARGETS[0]!.apiServiceId)) throw new Error("sensitive stderr"); return base(args); };
    const result = await createRailwayFixtureReader(run)({ instanceId: "development-test" }); expect(result.reasons).toContain("api_READ_UNAVAILABLE"); expect(result.services.web.latest).not.toBeNull(); expect(JSON.stringify(result)).not.toContain("sensitive stderr");
  });
});
