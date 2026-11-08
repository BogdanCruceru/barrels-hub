import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { request as httpsRequest } from "node:https";

const TOKEN_URL = "https://backboard.railway.com/oauth/token";
const API_URL = "https://backboard.railway.com/graphql/v2";
// All identities come from the approved registry, never from the caller.
const QUERY = `query ActiveDeployments($serviceId: String!, $environmentId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId activeDeployments { id status meta }
  }
}`;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{40}$/;
type Fetcher = typeof fetch;
type Active = { id: string; sha: string; state: string };
export const OAUTH_DIAGNOSTICS = ["TOKEN_EXCHANGE_FAILED", "TOKEN_VALIDATION_FAILED", "TOKEN_MISSING", "TOKEN_TYPE_INVALID", "TOKEN_SCOPE_INVALID", "TOKEN_EXPIRATION_INVALID", "REFRESH_TOKEN_UNEXPECTED", "PERMISSION_DENIED", "GRAPHQL_FAILED", "IDENTITY_MISMATCH", "INCOMPLETE_RESPONSE"] as const;
export type OAuthDiagnostic = typeof OAUTH_DIAGNOSTICS[number];
export type ActiveReport = { status: "UNKNOWN" | "BLOCKED"; provenance: "UNVERIFIED"; authorizedToDeploy: false; observedAt: string | null; diagnostics: OAuthDiagnostic[]; services: { api: Active | null; web: Active | null } };
class PermissionDenied extends Error {}
// Private capability: only the fixed HTTPS collector can mark the exact frozen result.
const trustedReports = new WeakMap<ActiveReport, string>();
const fixedHttpsRequest = httpsRequest;
export const isTrustedRailwayReport = (value: ActiveReport, instanceId: string): boolean => trustedReports.get(value) === instanceId;

const fixedFetch: Fetcher = async (input, init) => {
  if (input !== API_URL || !init || init.method !== "POST" || typeof init.body !== "string" || !init.headers || typeof init.headers !== "object" || init.redirect !== "error") throw new Error("INVALID_REQUEST");
  const headers = init.headers as Record<string, string>;
  if (Object.keys(headers).sort().join(",") !== "authorization,content-type" || !/^Bearer [^\r\n]{1,8192}$/.test(headers.authorization ?? "") || headers["content-type"] !== "application/json") throw new Error("INVALID_REQUEST");
  return await new Promise<Response>((resolve, reject) => {
    const req = fixedHttpsRequest(API_URL, { method: "POST", headers, signal: init.signal ?? undefined, timeout: 10_000, rejectUnauthorized: true, minVersion: "TLSv1.2" }, res => {
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131_072) req.destroy(); else chunks.push(chunk); });
      res.on("error", () => reject(new Error("PROVIDER_UNAVAILABLE")));
      res.on("end", () => { try { resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })); } catch { reject(new Error("PROVIDER_UNAVAILABLE")); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => reject(new Error("PROVIDER_UNAVAILABLE")));
    req.end(init.body as string);
  });
};

async function json(fetcher: Fetcher, url: string, init: RequestInit): Promise<unknown> {
  const response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status === 401 || response.status === 403) throw new PermissionDenied();
  if (!response.ok || !response.body) throw new Error("PROVIDER_UNAVAILABLE");
  const reader = response.body.getReader(); let size = 0; const parts: Uint8Array[] = [];
  try {
    while (true) { const item = await reader.read(); if (item.done) break; size += item.value.byteLength; if (size > 131_072) throw new Error("RESPONSE_TOO_LARGE"); parts.push(item.value); }
  } finally { await reader.cancel().catch(() => undefined); }
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
}

/** Fixed endpoint and format; network errors never escape as raw provider errors. */
export function createRailwayOAuthTransport(fetcher: Fetcher = fetch) {
  return async (request: Readonly<{ endpoint: string; body: string }>): Promise<unknown> => {
    if (request.endpoint !== TOKEN_URL || typeof request.body !== "string" || request.body.length > 4096) throw new Error("INVALID_REQUEST");
    const body = new URLSearchParams(request.body), keys = [...body.keys()].sort().join(",");
    if (keys !== "client_id,code,code_verifier,grant_type,redirect_uri" || body.get("grant_type") !== "authorization_code" || body.get("redirect_uri") !== "http://127.0.0.1:43187/oauth/callback" || !/^rlwy_oaci_[A-Za-z0-9]+$/.test(body.get("client_id") ?? "") || !/^[A-Za-z0-9_-]{1,256}$/.test(body.get("code") ?? "") || !/^[A-Za-z0-9_-]{43,128}$/.test(body.get("code_verifier") ?? "")) throw new Error("INVALID_REQUEST");
    try {
      const raw = await json(fetcher, TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() });
      if (!object(raw)) return null;
      // Retain only fields needed for short-lived access; never return refresh or ID tokens.
      return { access_token: raw.access_token, token_type: raw.token_type, scope: raw.scope, expires_in: raw.expires_in };
    }
    catch { throw new Error("TOKEN_EXCHANGE_FAILED"); }
  };
}

/** Internal backend operation. Never returns raw provider output or credentials. */
export async function readActiveDeployments(token: string, instanceId: unknown, fetcher: Fetcher = fetch): Promise<ActiveReport> {
  const startedAt = new Date().toISOString();
  const report: ActiveReport = { status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, observedAt: null, diagnostics: [], services: { api: null, web: null } };
  const add = (code: OAuthDiagnostic) => { if (!report.diagnostics.includes(code)) report.diagnostics.push(code); };
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === instanceId);
  if (!target || typeof token !== "string" || token.length < 1 || token.length > 8192) { report.status = "BLOCKED"; return report; }
  for (const role of ["api", "web"] as const) {
    const serviceId = role === "api" ? target.apiServiceId : target.webServiceId;
    try {
      const raw = await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: QUERY, variables: { serviceId, environmentId: target.environmentId } }) });
      if (!object(raw)) { add("GRAPHQL_FAILED"); continue; }
      if (Object.hasOwn(raw, "errors")) {
        const denied = Array.isArray(raw.errors) && raw.errors.some(item => object(item) && object(item.extensions) && (item.extensions.code === "FORBIDDEN" || item.extensions.code === "UNAUTHENTICATED"));
        add(denied ? "PERMISSION_DENIED" : "GRAPHQL_FAILED"); continue;
      }
      if (!object(raw.data)) { add("INCOMPLETE_RESPONSE"); continue; }
      const { service, environment, serviceInstance: instance } = raw.data;
      if (!object(service) || !object(environment) || !object(instance) || [service.id, service.projectId, environment.id, environment.projectId, instance.serviceId, instance.environmentId].some(value => typeof value !== "string")) { add("INCOMPLETE_RESPONSE"); continue; }
      if (service.id !== serviceId || service.projectId !== target.projectId || environment.id !== target.environmentId || environment.projectId !== target.projectId || instance.serviceId !== serviceId || instance.environmentId !== target.environmentId) { add("IDENTITY_MISMATCH"); continue; }
      if (!Array.isArray(instance.activeDeployments) || instance.activeDeployments.length !== 1) { add("INCOMPLETE_RESPONSE"); continue; }
      const dep = instance.activeDeployments[0];
      if (!object(dep) || typeof dep.id !== "string" || !uuid.test(dep.id) || dep.status !== "SUCCESS" || !object(dep.meta) || typeof dep.meta.commitHash !== "string" || !sha.test(dep.meta.commitHash)) { add("INCOMPLETE_RESPONSE"); continue; }
      report.services[role] = { id: dep.id, sha: dep.meta.commitHash, state: dep.status };
    } catch (error) { add(error instanceof PermissionDenied ? "PERMISSION_DENIED" : "GRAPHQL_FAILED"); }
  }
  if (report.services.api && report.services.web && report.services.api.id === report.services.web.id) { report.services = { api: null, web: null }; add("IDENTITY_MISMATCH"); }
  report.observedAt = startedAt;
  return report;
}

/** Production-only collector: no injectable transport and no provenance from JSON. */
export async function readTrustedActiveDeployments(token: string, instanceId: unknown): Promise<ActiveReport> {
  const report = await readActiveDeployments(token, instanceId, fixedFetch);
  const now = Date.now(), observed = report.observedAt === null ? NaN : Date.parse(report.observedAt);
  if (report.status === "UNKNOWN" && report.services.api && report.services.web && report.diagnostics.length === 0 && Number.isFinite(observed) && observed <= now && now - observed <= 30_000) {
    Object.freeze(report.services.api); Object.freeze(report.services.web); Object.freeze(report.services); Object.freeze(report.diagnostics); Object.freeze(report);
    trustedReports.set(report, instanceId as string);
  }
  return report;
}
