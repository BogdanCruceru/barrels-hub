import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessHealthObservation } from "./health-observation";

const now = new Date("2026-11-08T12:00:00.000Z");
const sample = (target: typeof APPROVED_READ_ONLY_TARGETS[number], role: "api" | "web") => ({
  kind: "SIMULATED", projectId: target.projectId, environmentId: target.environmentId,
  serviceId: role === "api" ? target.apiServiceId : target.webServiceId,
  observedAt: "2026-11-08T11:59:30.000Z", httpStatus: 200,
  response: role === "api" ? { status: "ready", protocols: { reassignment: "reassign-v19-uuid-v1", reconciliation: "reassignment-terminal-v1" } } : { contentType: "text/html; charset=utf-8", htmlDocument: true, scriptReference: true },
});
const target = APPROVED_READ_ONLY_TARGETS[0]!;
const run = (role: "api" | "web", value: unknown, age: number | null = 60000) => assessHealthObservation(target.id, role, value, now, age);

describe("offline health observations", () => {
  it("never treats synthetic HTTP 200 as authenticated health for any target", () => {
    for (const t of APPROVED_READ_ONLY_TARGETS) for (const role of ["api", "web"] as const) {
      expect(assessHealthObservation(t.id, role, sample(t, role), now, 60000)).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false });
    }
  });
  it("rejects target, environment and service mismatches", () => {
    expect(assessHealthObservation("unknown", "api", null, now, 60000).status).toBe("BLOCKED");
    expect(run("api", { ...sample(target, "api"), environmentId: "wrong" }).reason).toBe("IDENTITY_MISMATCH");
    expect(run("api", sample(target, "web")).reason).toBe("IDENTITY_MISMATCH");
    expect(run("web", sample(APPROVED_READ_ONLY_TARGETS[1]!, "web")).reason).toBe("IDENTITY_MISMATCH");
  });
  it("handles expiry, future observations and missing policies conservatively", () => {
    expect(run("api", { ...sample(target, "api"), observedAt: "2026-11-08T11:00:00.000Z" }).reason).toBe("OBSERVATION_NOT_CURRENT");
    expect(run("api", { ...sample(target, "api"), observedAt: "2026-11-08T12:00:01.000Z" }).status).toBe("UNKNOWN");
    expect(run("api", sample(target, "api"), null).status).toBe("UNKNOWN");
    expect(run("api", sample(target, "api"), 60001).status).toBe("BLOCKED");
  });
  it("does not mistake errors, malformed data or 200 for health", () => {
    const api = sample(target, "api"), web = sample(target, "web");
    expect(run("api", { ...api, httpStatus: 503 }).reason).toBe("HTTP_NOT_OK");
    expect(run("api", { ...api, httpStatus: null }).reason).toBe("HTTP_UNAVAILABLE");
    expect(run("api", { ...api, response: { status: "maintenance", protocols: { reassignment: "x", reconciliation: "y" } } }).reason).toBe("API_NOT_READY");
    expect(run("api", { ...api, response: { status: "ready" } }).reason).toBe("API_RESPONSE_INCOMPLETE");
    expect(run("web", { ...web, response: { contentType: "text/html", htmlDocument: false, scriptReference: true } }).reason).toBe("WEB_RESPONSE_INCOMPLETE");
  });
  it("rejects claimed verified provenance and never echoes input or calls fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = run("api", { ...sample(target, "api"), verified: true, token: "synthetic-secret" });
      expect(response).toMatchObject({ status: "BLOCKED", provenance: "UNVERIFIED", authorizedToDeploy: false });
      expect(JSON.stringify(response)).not.toContain("synthetic-secret");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });
});
