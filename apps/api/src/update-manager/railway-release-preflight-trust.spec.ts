import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Exercise the consumer's behavior with a simulated trust boundary, never a live provider.
const boundary = vi.hoisted(() => ({ report: null as unknown, target: "client-production" }));
vi.mock("./railway-oauth-transport", () => ({
  isTrustedRailwayReport: (report: unknown, target: string) => report === boundary.report && target === boundary.target,
}));
import { assessRailwayReleasePreflight } from "./railway-release-preflight";

describe("preflight consuming the simulated OAuth trust boundary", () => {
  const now = new Date("2026-01-02T12:00:00.000Z");
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); boundary.report = { observedAt: "2026-01-02T11:59:30.000Z", authorizedToDeploy: false, diagnostics: [], services: { api: { id: "api", sha: "a".repeat(40) }, web: { id: "web", sha: "b".repeat(40) } } }; });
  afterEach(() => vi.useRealTimers());
  it("accepts only the bound in-memory report and leaves health and authorization unknown", () => {
    const result = assessRailwayReleasePreflight(boundary.target, null, null, boundary.report, now, 60000);
    expect(result).toMatchObject({ provenance: "OAUTH_AUTHENTICATED", status: "UNKNOWN", authorizedToDeploy: false });
    expect(result.checks.find(c => c.id === "api_active")?.status).toBe("PASS");
    expect(result.checks.find(c => c.id === "web_active")?.status).toBe("PASS");
    expect(result.checks.find(c => c.id === "api_health")?.status).toBe("UNKNOWN");
    const copy = JSON.parse(JSON.stringify(boundary.report));
    expect(assessRailwayReleasePreflight(boundary.target, null, null, copy, now, 60000).provenance).toBe("UNVERIFIED");
  });
  it("rejects a different target and does not trust stale observations", () => {
    expect(assessRailwayReleasePreflight("development-test", null, null, boundary.report, now, 60000).status).toBe("BLOCKED");
    const stale = assessRailwayReleasePreflight(boundary.target, null, null, boundary.report, new Date("2026-01-02T12:01:00.001Z"), 60000);
    expect(stale.provenance).toBe("UNVERIFIED");
    expect(stale.checks.find(c => c.id === "api_active")?.status).toBe("UNKNOWN");
    vi.setSystemTime(new Date("2026-01-02T12:01:00.001Z"));
    expect(assessRailwayReleasePreflight(boundary.target, null, null, boundary.report, now, 60000).provenance).toBe("UNVERIFIED");
  });
});
