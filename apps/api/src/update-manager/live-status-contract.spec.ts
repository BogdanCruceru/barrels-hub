import { describe, expect, it } from "vitest";
import { assessLiveStatus } from "./live-status-contract";
const ids = [1, 2, 3, 4, 5, 6, 7].map(n => `00000000-0000-0000-0000-00000000000${n}`);
const time = "2026-01-01T12:00:00.000Z";
const dep = (id: string, sha = "a".repeat(40)) => ({ id, sha, state: "SUCCESS", observedAt: time });
const sample = () => ({ instanceId: ids[0]!, projectId: ids[1]!, environmentId: ids[2]!, observedProjectId: ids[1]!, observedEnvironmentId: ids[2]!, expectedServices: { api: ids[3]!, web: ids[4]! }, provider: "RAILWAY", source: "CLAIMED_AUTHENTICATED", observedAt: time, providerStatus: "OK", services: { api: { id: ids[3]!, active: dep(ids[5]!), latest: dep(ids[6]!, "b".repeat(40)) }, web: { id: ids[4]!, active: dep(ids[6]!), latest: dep(ids[6]!) } } });
const check = (v: unknown, now = new Date(time)) => assessLiveStatus(v, now, 60_000);
describe("untrusted live status contract", () => {
  it("accepts distinct active/latest and separate API/Web without authenticating or authorizing", () => {
    const report = check(sample()); expect(report.status).toBe("UNKNOWN"); expect(report.provenance).toBe("UNVERIFIED"); expect(report.authorizedToDeploy).toBe(false); expect(report.snapshot?.services.api?.active?.id).not.toBe(report.snapshot?.services.api?.latest?.id);
  });
  it.each(["DECLARED", "CLAIMED_AUTHENTICATED", "UNKNOWN"])("never trusts %s", source => { const v = sample(); v.source = source; expect(check(v).provenance).toBe("UNVERIFIED"); expect(check(v).authorizedToDeploy).toBe(false); });
  it.each(["UNAVAILABLE", "HTTP_401", "HTTP_403"])("treats %s conservatively", status => { const v = sample(); v.providerStatus = status; expect(check(v).reasons).toContain(`PROVIDER_${status}`); expect(check(v).status).toBe("UNKNOWN"); });
  it("rejects invalid fields and unknown keys", () => { expect(check({ ...sample(), authenticated: true }).status).toBe("BLOCKED"); const v = sample(); v.services.api.active.sha = "bad"; expect(check(v).reasons).toContain("INVALID_INPUT"); });
  it("reports stale and incomplete observations", () => { const v = sample(); v.services.api.active.sha = null as unknown as string; v.services.web = null as unknown as typeof v.services.web; const report = check(v, new Date("2026-01-01T12:02:00.000Z")); expect(report.reasons).toContain("OBSERVATION_MISSING_OR_STALE"); expect(report.reasons).toContain("api_active_INCOMPLETE_OR_STALE"); expect(report.reasons).toContain("web_SERVICE_MISSING"); });
  it("blocks contradictory service or instance identity", () => { const v = sample(); v.observedProjectId = ids[6]!; v.services.web.id = ids[3]!; const report = check(v); expect(report.reasons).toContain("INSTANCE_IDENTITY_MISMATCH"); expect(report.reasons).toContain("web_IDENTITY_MISMATCH"); expect(report.status).toBe("BLOCKED"); });
  it("blocks contradictory same deployment SHA and failed deployment", () => { const v = sample(); v.services.api.latest.id = ids[5]!; v.services.web.latest.state = "FAILED"; const report = check(v); expect(report.reasons).toContain("api_DEPLOYMENT_CONTRADICTION"); expect(report.reasons).toContain("web_latest_FAILED"); });
  it("rejects invalid time policy and future timestamps", () => { expect(assessLiveStatus(sample(), new Date(time), 0).status).toBe("BLOCKED"); expect(check(sample(), new Date("2025-12-31T00:00:00.000Z")).reasons).toContain("OBSERVATION_MISSING_OR_STALE"); });
});
