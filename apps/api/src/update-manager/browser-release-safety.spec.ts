import { describe, expect, it } from "vitest";
import { createBrowserReleaseSafety } from "./browser-release-safety";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

const now = new Date("2026-11-08T20:00:00.000Z");
function observation(id: string) {
  const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === id)!;
  return { instanceId: id, provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, projectId: t.projectId, environmentId: t.environmentId, observedAt: now.toISOString(), expiresAt: new Date(now.getTime()+30_000).toISOString(), services: { api: { serviceId: t.apiServiceId, id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: { serviceId: t.webServiceId, id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" } } };
}
describe("browser release composition", () => {
  it("blocks without a candidate or observations and keeps every action unauthorized", () => {
    const r=createBrowserReleaseSafety(null, [], now); expect(r).toMatchObject({ candidate: null, verdict: "BLOCKED", authorizedToDeploy: false, plan: { verdict: "BLOCKED", authorizedToDeploy: false } }); expect(r.observations.every(o => o.provenance === "UNVERIFIED")).toBe(true);
  });
  it("rejects stale, wrong-target and contradictory observations", () => {
    const a=observation("development-test"), b=observation("client-production");
    a.expiresAt=new Date(now.getTime()-1).toISOString(); b.services.web.id=b.services.api.id;
    const r=createBrowserReleaseSafety("c".repeat(40), [a,b], now); expect(r.candidate?.provenance).toBe("MANUAL_UNAPPROVED"); expect(r.observations.every(o => o.provenance === "UNVERIFIED")).toBe(true); expect(r.safety.historicalGit.api).toBeNull();
    const wrong=observation("commercial"); expect(createBrowserReleaseSafety(null,[wrong,b],now).observations[0]?.provenance).toBe("UNVERIFIED");
  });
  it("feeds a verified baseline and declared candidate into the existing historical report", () => {
    const commit = "93d13c59237d6d14c2a29962a3bfebde7e7bac6d", a=observation("development-test"), b=observation("client-production");
    for (const o of [a,b]) { o.services.api.sha=commit; o.services.web.sha=commit; }
    const r=createBrowserReleaseSafety(commit,[a,b],now); expect(r.observations.every(o => o.provenance === "VERIFIED")).toBe(true);
    expect(r.safety.historicalGit.api).toMatchObject({ provenance: "HISTORICAL / NOT LIVE VERIFIED", ancestry: "SAME", authorizedToDeploy: false });
    expect(r.candidate?.provenance).toBe("MANUAL_UNAPPROVED"); expect(r.verdict).toBe("BLOCKED");
  }, 20000);
});
