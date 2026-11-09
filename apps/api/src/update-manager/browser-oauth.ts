import { createLocalOAuthSession } from "./railway-oauth-local";
import { createRailwayOAuthTransport, isTrustedRailwayReport, readTrustedActiveDeployments } from "./railway-oauth-transport";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import type { BrowserOAuthHooks } from "./local-status-server";

const CLIENT_ID = "rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr";
type Session = ReturnType<typeof createLocalOAuthSession>;
// Only this projection of an authenticated provider report may be used as evidence.
const verifiedProjections = new WeakMap<object, string>();
export const isTrustedBrowserObservation = (value: unknown, instanceId: string) => !!value && typeof value === "object" && verifiedProjections.get(value) === instanceId;

export function createBrowserOAuth(factory: (valid: () => boolean) => Session = valid => createLocalOAuthSession(CLIENT_ID, createRailwayOAuthTransport(), Date.now, readTrustedActiveDeployments, valid)): BrowserOAuthHooks {
  let current: Session | undefined;
  let completed = false;
  let failed = false;
  let generation = 0;
  const close = () => { generation++; const old = current; current = undefined; completed = false; failed = false; if (old) void old.close(); };
  return {
    close,
    state() { if (!current) return failed ? "FAILED" : "DISCONNECTED"; if (!completed) return "PENDING"; if (!current.isAuthenticated()) { close(); return "DISCONNECTED"; } return "CONNECTED"; },
    async read(instanceId, valid, operatorExpiresAt) {
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === instanceId);
      const candidate = current, seq = generation;
      const unknown = { instanceId, provenance: "UNVERIFIED", status: "UNKNOWN", authorizedToDeploy: false, observedAt: null, expiresAt: null, services: { api: null, web: null } };
      if (!target || !candidate || !completed || !valid() || !candidate.isAuthenticated()) return unknown;
      try {
        const report = await candidate.read(instanceId);
        const now = Date.now(), tokenExpiry = candidate.expiresAt();
        if (candidate !== current || seq !== generation || !valid() || !candidate.isAuthenticated() || tokenExpiry === null || !("provenance" in report) || !isTrustedRailwayReport(report, instanceId) || !report.observedAt || !report.services.api || !report.services.web) return unknown;
        const observed = Date.parse(report.observedAt), expires = Math.min(observed + 30_000, tokenExpiry, operatorExpiresAt);
        if (!Number.isFinite(observed) || observed > now || expires <= now) return unknown;
        const projection = { instanceId, status: "UNKNOWN", provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, observedAt: report.observedAt, expiresAt: new Date(expires).toISOString(), projectId: target.projectId, environmentId: target.environmentId, services: { api: { serviceId: target.apiServiceId, ...report.services.api }, web: { serviceId: target.webServiceId, ...report.services.web } } };
        verifiedProjections.set(projection, instanceId); return projection;
      } catch { return unknown; }
    },
    async begin(valid) {
      if (current && completed && !current.isAuthenticated()) close();
      if (current || !valid()) throw new Error("OAUTH_UNAVAILABLE");
      const seq = ++generation;
      failed = false;
      const candidate = factory(valid);
      current = candidate;
      try {
        const flow = await candidate.begin();
        if (seq !== generation || !valid()) throw new Error("OAUTH_UNAVAILABLE");
        void flow.completed.then(ok => { if (current !== candidate) return; if (!ok || !valid()) { close(); failed = true; } else completed = true; }).catch(() => { if (current === candidate) { close(); failed = true; } });
        return flow.authorizationUrl;
      } catch { if (current === candidate) close(); else void candidate.close(); throw new Error("OAUTH_UNAVAILABLE"); }
    },
  };
}
