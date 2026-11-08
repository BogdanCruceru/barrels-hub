/** Offline assessment only. Never performs HTTP requests or authenticates declarations. */
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

type Result = { status: "BLOCKED" | "UNKNOWN"; provenance: "UNVERIFIED"; reason: string; authorizedToDeploy: false };
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const timestamp = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const result = (status: Result["status"], reason: string): Result => ({ status, provenance: "UNVERIFIED", reason, authorizedToDeploy: false });

/** Each observation is a declaration, including simulated HTTP responses. Never returns PASS. */
export function assessHealthObservation(targetId: unknown, role: unknown, observation: unknown, now: Date, maxAgeMs: number | null): Result {
  const target = typeof targetId === "string" ? APPROVED_READ_ONLY_TARGETS.find(t => t.id === targetId) : undefined;
  if (!target || (role !== "api" && role !== "web")) return result("BLOCKED", "INVALID_TARGET_OR_SERVICE");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || (maxAgeMs !== null && (!Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0 || maxAgeMs > 60000))) return result("BLOCKED", "INVALID_FRESHNESS_POLICY");
  if (observation == null) return result("UNKNOWN", "OBSERVATION_MISSING");
  if (!exact(observation, ["kind", "projectId", "environmentId", "serviceId", "observedAt", "httpStatus", "response"]) || (observation.kind !== "MANUAL" && observation.kind !== "SIMULATED")) return result("BLOCKED", "INVALID_OBSERVATION");
  const expectedService = role === "api" ? target.apiServiceId : target.webServiceId;
  if (observation.projectId !== target.projectId || observation.environmentId !== target.environmentId || observation.serviceId !== expectedService) return result("BLOCKED", "IDENTITY_MISMATCH");
  if (!timestamp(observation.observedAt)) return result("UNKNOWN", "OBSERVATION_TIME_INVALID");
  const age = now.getTime() - Date.parse(observation.observedAt);
  if (maxAgeMs === null || age < 0 || age > maxAgeMs) return result("UNKNOWN", "OBSERVATION_NOT_CURRENT");
  if (observation.httpStatus === null) return result("UNKNOWN", "HTTP_UNAVAILABLE");
  if (!Number.isInteger(observation.httpStatus) || (observation.httpStatus as number) < 100 || (observation.httpStatus as number) > 599) return result("BLOCKED", "INVALID_HTTP_STATUS");
  if (observation.httpStatus === 403) return result("BLOCKED", "ACCESS_RESTRICTED_POSSIBLE");
  if (observation.httpStatus !== 200) return result("BLOCKED", "HTTP_NOT_OK");
  if (role === "api") {
    const value = observation.response;
    if (!exact(value, ["status", "protocols"]) || typeof value.status !== "string" || !exact(value.protocols, ["reassignment", "reconciliation"]) || typeof value.protocols.reassignment !== "string" || typeof value.protocols.reconciliation !== "string") return result("UNKNOWN", "API_RESPONSE_INCOMPLETE");
    if (value.status !== "ready") return result("BLOCKED", "API_NOT_READY");
    if (!value.protocols.reassignment || !value.protocols.reconciliation) return result("UNKNOWN", "API_RESPONSE_INCOMPLETE");
    return result("UNKNOWN", "API_READINESS_UNAUTHENTICATED");
  }
  const value = observation.response;
  if (!exact(value, ["contentType", "htmlDocument", "scriptReference"]) || typeof value.contentType !== "string" || typeof value.htmlDocument !== "boolean" || typeof value.scriptReference !== "boolean") return result("UNKNOWN", "WEB_RESPONSE_INCOMPLETE");
  if (!/^text\/html(?:\s*;.*)?$/i.test(value.contentType) || !value.htmlDocument || !value.scriptReference) return result("UNKNOWN", "WEB_RESPONSE_INCOMPLETE");
  return result("UNKNOWN", "WEB_CONTENT_UNAUTHENTICATED");
}
