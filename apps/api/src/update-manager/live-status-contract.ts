export type EvidenceSource = "DECLARED" | "CLAIMED_AUTHENTICATED" | "UNKNOWN";
type ProviderStatus = "OK" | "UNAVAILABLE" | "HTTP_401" | "HTTP_403";
type DeploymentState = "SUCCESS" | "FAILED" | "IN_PROGRESS" | "UNKNOWN";
type Deployment = { id: string | null; sha: string | null; state: DeploymentState; observedAt: string | null };
type Service = { id: string | null; active: Deployment | null; latest: Deployment | null };
type Snapshot = { instanceId: string; projectId: string; environmentId: string; expectedServices: { api: string; web: string }; observedProjectId: string | null; observedEnvironmentId: string | null; provider: "RAILWAY" | "UNKNOWN"; source: EvidenceSource; observedAt: string | null; providerStatus: ProviderStatus; services: { api: Service | null; web: Service | null } };
export type LiveStatusReport = { status: "BLOCKED" | "UNKNOWN"; authorizedToDeploy: false; provenance: "UNVERIFIED"; reasons: string[]; snapshot: Snapshot | null };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha = /^[0-9a-f]{40}$/;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keys = (v: unknown, expected: string[]): v is Record<string, unknown> => record(v) && Object.keys(v).length === expected.length && expected.every(k => Object.hasOwn(v, k));
const id = (v: unknown): v is string => typeof v === "string" && uuid.test(v);
const maybeId = (v: unknown) => v === null || id(v);
const timestamp = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const deployment = (v: unknown): boolean => v === null || (keys(v, ["id", "sha", "state", "observedAt"]) && maybeId(v.id) && (v.sha === null || typeof v.sha === "string" && sha.test(v.sha)) && ["SUCCESS", "FAILED", "IN_PROGRESS", "UNKNOWN"].includes(String(v.state)) && (v.observedAt === null || timestamp(v.observedAt)));
const service = (v: unknown): boolean => v === null || (keys(v, ["id", "active", "latest"]) && maybeId(v.id) && deployment(v.active) && deployment(v.latest));

/** Validates untrusted input only: a source label is never proof of provider authentication. */
export function assessLiveStatus(input: unknown, now: Date, maxAgeMs: number): LiveStatusReport {
  const result: LiveStatusReport = { status: "UNKNOWN", authorizedToDeploy: false, provenance: "UNVERIFIED", reasons: [], snapshot: null };
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0 || !keys(input, ["instanceId", "projectId", "environmentId", "expectedServices", "observedProjectId", "observedEnvironmentId", "provider", "source", "observedAt", "providerStatus", "services"]) || !id(input.instanceId) || !id(input.projectId) || !id(input.environmentId) || !keys(input.expectedServices, ["api", "web"]) || !id(input.expectedServices.api) || !id(input.expectedServices.web) || !maybeId(input.observedProjectId) || !maybeId(input.observedEnvironmentId) || !["RAILWAY", "UNKNOWN"].includes(String(input.provider)) || !["DECLARED", "CLAIMED_AUTHENTICATED", "UNKNOWN"].includes(String(input.source)) || !(input.observedAt === null || timestamp(input.observedAt)) || !["OK", "UNAVAILABLE", "HTTP_401", "HTTP_403"].includes(String(input.providerStatus)) || !keys(input.services, ["api", "web"]) || !service(input.services.api) || !service(input.services.web)) {
    result.status = "BLOCKED"; result.reasons.push("INVALID_INPUT"); return result;
  }
  const s = input as Snapshot;
  result.snapshot = structuredClone(s);
  result.reasons.push("UNVERIFIED_PROVENANCE");
  const block = (reason: string) => { result.status = "BLOCKED"; result.reasons.push(reason); };
  const fresh = (value: string | null) => value !== null && Date.parse(value) <= now.getTime() && now.getTime() - Date.parse(value) <= maxAgeMs;
  if (!fresh(s.observedAt)) result.reasons.push("OBSERVATION_MISSING_OR_STALE");
  if (s.providerStatus !== "OK") result.reasons.push("PROVIDER_" + s.providerStatus);
  if (!s.observedProjectId || !s.observedEnvironmentId) result.reasons.push('OBSERVED_IDENTITY_MISSING');
  if (s.observedProjectId && s.observedProjectId !== s.projectId || s.observedEnvironmentId && s.observedEnvironmentId !== s.environmentId) block('INSTANCE_IDENTITY_MISMATCH');
  if (s.expectedServices.api === s.expectedServices.web) block("EXPECTED_SERVICE_COLLISION");
  for (const role of ["api", "web"] as const) {
    const item = s.services[role];
    if (!item || !item.id) { result.reasons.push(role + "_SERVICE_MISSING"); continue; }
    if (item.id !== s.expectedServices[role]) block(role + "_IDENTITY_MISMATCH");
    for (const kind of ["active", "latest"] as const) {
      const d = item[kind];
      if (!d || !d.id || !d.sha || !fresh(d.observedAt) || d.state === "UNKNOWN") { result.reasons.push(role + "_" + kind + "_INCOMPLETE_OR_STALE"); continue; }
      if (d.state === "FAILED") block(role + "_" + kind + "_FAILED");
    }
    const a = item.active, l = item.latest;
    if (a?.id && a.id === l?.id && ((a.sha && l.sha && a.sha !== l.sha) || a.state !== l.state)) block(role + "_DEPLOYMENT_CONTRADICTION");
  }
  if (s.services.api?.id && s.services.api.id === s.services.web?.id) block("OBSERVED_SERVICE_COLLISION");
  return result;
}
