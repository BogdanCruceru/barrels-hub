/** Offline Railway gate: never starts authentication, reads providers or authorizes deployment. */
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessLiveStatus } from "./live-status-contract";
import { isTrustedRailwayReport, type ActiveReport } from "./railway-oauth-transport";

type Status = "PASS" | "BLOCKED" | "UNKNOWN";
type Check = { id: string; status: Status; detail: string };
export type RailwayPreflight = { status: "BLOCKED" | "UNKNOWN"; provenance: "OAUTH_AUTHENTICATED" | "UNVERIFIED"; declarationKind: "MANUAL" | "SIMULATED" | "NONE" | "INVALID"; authorizedToDeploy: false; checks: Check[] };
type O = Record<string, unknown>;
const obj = (v: unknown): v is O => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is O => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const tri = (v: unknown) => v === null || typeof v === "boolean";
const uuid = (v: unknown) => v === null || typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const iso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
// Capture the real in-process brand check; neither JSON nor an injected provider supplies it.
const verifyBrand = isTrustedRailwayReport;

/** Only the exact frozen report from the existing trusted collector can establish provenance. */
export function assessRailwayReleasePreflight(targetId: unknown, declaration: unknown, configuration: unknown, trusted: unknown, now: Date, maxAgeMs: number | null): RailwayPreflight {
  const checks: Check[] = [];
  const add = (id: string, status: Status, detail: string) => checks.push({ id, status, detail });
  const target = typeof targetId === "string" ? APPROVED_READ_ONLY_TARGETS.find(t => t.id === targetId) : undefined;
  const timeOk = now instanceof Date && Number.isFinite(now.getTime());
  const policyOk = maxAgeMs === null || Number.isSafeInteger(maxAgeMs) && maxAgeMs > 0 && maxAgeMs <= 60000;
  add("target_registry", target ? "PASS" : "BLOCKED", target ? "Local registry binding only." : "Target absent from approved registry.");
  add("freshness_policy", !timeOk || !policyOk ? "BLOCKED" : "UNKNOWN", maxAgeMs === null ? "Freshness limit missing." : "Freshness never proves provenance.");
  const fresh = (v: unknown) => timeOk && policyOk && maxAgeMs !== null && iso(v) && Date.parse(v) <= now.getTime() && now.getTime() - Date.parse(v) <= maxAgeMs;
  const candidate = obj(trusted) ? trusted as unknown as ActiveReport : null;
  const sameBrand = !!target && !!candidate && verifyBrand(candidate, target.id);
  const otherBrand = !!target && !!candidate && APPROVED_READ_ONLY_TARGETS.some(t => t.id !== target.id && verifyBrand(candidate, t.id));
  // Caller-supplied assessment time must not extend an OAuth report's real lifetime.
  const observedMs = iso(candidate?.observedAt) ? Date.parse(candidate.observedAt) : NaN;
  const wallMs = Date.now();
  const wallFresh = maxAgeMs !== null && policyOk && Number.isFinite(observedMs) && observedMs <= wallMs && wallMs - observedMs <= maxAgeMs;
  const authenticated = sameBrand && wallFresh && fresh(candidate?.observedAt) && candidate?.authorizedToDeploy === false && candidate.diagnostics.length === 0 && !!candidate.services.api && !!candidate.services.web;
  let declarationBlocked = false, declarationStale = false, providerIssue: string | undefined;
  const declarationKind = declaration == null ? "NONE" : exact(declaration, ["kind", "snapshot"]) && (declaration.kind === "MANUAL" || declaration.kind === "SIMULATED") ? declaration.kind : "INVALID";
  if (declaration != null) {
    if (!exact(declaration, ["kind", "snapshot"]) || typeof declaration.kind !== "string" || !["MANUAL", "SIMULATED"].includes(declaration.kind) || !target) declarationBlocked = true;
    else if (!timeOk || !policyOk || maxAgeMs === null) declarationStale = true;
    else {
      const assessed = assessLiveStatus(declaration.snapshot, now, maxAgeMs), snap = assessed.snapshot;
      providerIssue = assessed.reasons.find(reason => reason === "PROVIDER_HTTP_401" || reason === "PROVIDER_HTTP_403" || reason === "PROVIDER_UNAVAILABLE");
      const idsMismatch = !!snap && (snap.projectId !== target.projectId || snap.environmentId !== target.environmentId || snap.expectedServices.api !== target.apiServiceId || snap.expectedServices.web !== target.webServiceId);
      const apiId = snap?.services.api?.active?.id, webId = snap?.services.web?.active?.id;
      const collision = !!apiId && apiId === webId;
      const inconsistent = !!snap && !!authenticated && (["api", "web"] as const).some(role => { const claimed = snap.services[role]?.active; const observed = candidate!.services[role]; return !!claimed && !!observed && (claimed.id !== null && claimed.id !== observed.id || claimed.sha !== null && claimed.sha !== observed.sha); });
      declarationBlocked = assessed.status === "BLOCKED" || idsMismatch || collision || inconsistent;
      declarationStale = assessed.reasons.some(reason => reason.includes("STALE"));
    }
  }
  add("provider_identity", !target || otherBrand || declarationBlocked ? "BLOCKED" : authenticated ? "PASS" : "UNKNOWN", authenticated ? "Provider-bound project, environment and services were validated by the existing in-process OAuth collector." : "Provider identity is unavailable or based only on untrusted declarations.");
  add("provider_access", providerIssue === "PROVIDER_HTTP_401" || providerIssue === "PROVIDER_HTTP_403" ? "BLOCKED" : "UNKNOWN", providerIssue ? "Declared provider condition: " + providerIssue + "." : "Effective account permissions and configuration access are not verified.");
  for (const role of ["api", "web"] as const) add(role + "_active", !target || otherBrand || declarationBlocked ? "BLOCKED" : authenticated ? "PASS" : "UNKNOWN", authenticated ? "One active SUCCESS deployment was authenticated; this is not application health." : declarationStale ? "Declared observation is stale or incomplete." : "Active deployment is not authenticated and current.");
  for (const role of ["api", "web"]) add(role + "_health", "UNKNOWN", "Deployment SUCCESS does not establish application or service health.");
  const configKeys = ["projectId", "environmentId", "apiServiceId", "webServiceId", "observedAt", "autoDeployApi", "autoDeployWeb", "stagedChanges", "concurrentDeployments"];
  if (configuration == null) add("configuration", "UNKNOWN", "No configuration evidence supplied.");
  else if (!target || !exact(configuration, configKeys) || ![configuration.projectId, configuration.environmentId, configuration.apiServiceId, configuration.webServiceId].every(uuid) || !(configuration.observedAt === null || iso(configuration.observedAt)) || ![configuration.autoDeployApi, configuration.autoDeployWeb, configuration.stagedChanges, configuration.concurrentDeployments].every(tri)) add("configuration", "BLOCKED", "Invalid configuration metadata; values and extra fields are not accepted.");
  else {
    const mismatch = [[configuration.projectId, target.projectId], [configuration.environmentId, target.environmentId], [configuration.apiServiceId, target.apiServiceId], [configuration.webServiceId, target.webServiceId]].some(([given, expected]) => given !== null && given !== expected);
    add("configuration_identity", mismatch ? "BLOCKED" : "UNKNOWN", "Configuration identity is a declaration, not an authenticated provider observation.");
    for (const [id, key] of [["auto_deploy_api", "autoDeployApi"], ["auto_deploy_web", "autoDeployWeb"], ["staged_changes", "stagedChanges"], ["concurrent_deployments", "concurrentDeployments"]] as const) add(id, configuration[key] === true ? "BLOCKED" : "UNKNOWN", configuration[key] === true ? "A declared unsafe condition requires STOP." : fresh(configuration.observedAt) ? "Declaration is recent but unauthenticated." : "Declaration is missing, stale or unauthenticated.");
  }
  add("authorization", "UNKNOWN", "No deployment approval or execution is available.");
  return { status: checks.some(c => c.status === "BLOCKED") ? "BLOCKED" : "UNKNOWN", provenance: authenticated ? "OAUTH_AUTHENTICATED" : "UNVERIFIED", declarationKind, authorizedToDeploy: false, checks };
}
