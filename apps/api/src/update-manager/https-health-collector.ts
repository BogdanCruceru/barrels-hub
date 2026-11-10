/** Read-only, allowlisted HTTPS. Never grants deployment authorization. */
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { assessHealthObservation } from "./health-observation";

const HOSTS: Readonly<Record<string, Readonly<{ api: string; web: string }>>> = Object.freeze({
  "development-test": Object.freeze({ api: "barrelsapi-production.up.railway.app", web: "barrelsweb-production.up.railway.app" }),
  "client-production": Object.freeze({ api: "balanced-solace-production-8717.up.railway.app", web: "romantic-respect-production-2bb8.up.railway.app" }),
  commercial: Object.freeze({ api: "report-track-api-production.up.railway.app", web: "report-track-web-production.up.railway.app" }),
});
const MAX_BYTES = 65536, TIMEOUT_MS = 8000;
// Only globally routable IPv4 is allowed; IPv6 and special-use ranges fail closed.
export function isPublicHealthAddress(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number) as [number, number, number, number];
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 || b === 88 && c === 99) || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113);
}
type Raw = { status: number; contentType: string; body: string };
async function read(host: string, path: string, signal: AbortSignal, prefixOnly = false, token?: string): Promise<Raw> {
  const addresses = await lookup(host, { all: true, family: 4 });
  if (signal.aborted) throw new Error("TIMEOUT");
  if (!addresses.length || addresses.some(x => x.family !== 4 || !isPublicHealthAddress(x.address))) throw new Error("UNSAFE_DNS");
  const address = addresses[0]!.address;
  return new Promise((resolve, reject) => {
    const req = request({ protocol: "https:", hostname: host, family: 4, port: 443, path, method: "GET", servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false, signal,
      headers: { accept: path === "/" ? "text/html" : prefixOnly ? "application/javascript,text/javascript" : "application/json", "accept-encoding": "identity", "cache-control": "no-store", ...(prefixOnly ? { range: "bytes=0-4095" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      lookup: (_hostname, _options, callback) => callback(null, address, 4),
    }, res => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.destroy(); reject(new Error("REDIRECT")); return; }
      // A 403 is sufficient for a neutral access diagnostic; do not read its body.
      if (status === 403) { res.destroy(); resolve({ status, contentType: "", body: "" }); return; }
      if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") { res.destroy(); reject(new Error("ENCODING")); return; }
      if (prefixOnly && status === 206 && !/^bytes 0-\d+\/\d+$/i.test(String(res.headers["content-range"] ?? ""))) { res.destroy(); reject(new Error("INVALID_RANGE")); return; }
      const chunks: Buffer[] = []; let size = 0, finished = false;
      res.on("data", (chunk: Buffer) => { if (finished) return; size += chunk.length; if (prefixOnly && size >= 4096) { chunks.push(chunk.subarray(0, Math.max(0,4096-(size-chunk.length)))); finished=true; res.destroy(); resolve({ status, contentType: typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : "", body: Buffer.concat(chunks).toString("utf8") }); } else if (size > MAX_BYTES) { finished=true; res.destroy(); reject(new Error("TOO_LARGE")); } else chunks.push(chunk); });
      res.on("error", () => reject(new Error("RESPONSE_ERROR")));
      res.on("end", () => { if (!finished) { finished=true; resolve({ status, contentType: typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : "", body: Buffer.concat(chunks).toString("utf8") }); } });
    });
    req.on("error", () => reject(new Error(signal.aborted ? "TIMEOUT" : "NETWORK")));
    req.end();
  });
}

type WebSmoke = Readonly<{ status: "PUBLIC_WEB_SMOKE_OK" | "BLOCKED" | "UNKNOWN"; source: "FIXED_HTTPS_TLS"; targetId: string; observedAt: string; expiresAt: string; authorizedToDeploy: false }>;
const webSmokeProofs = new WeakSet<object>();
export const isTrustedDevtestWebSmoke = (value: unknown): value is WebSmoke => !!value && typeof value === "object" && webSmokeProofs.has(value);
export const isTrustedWebOnlySmoke = isTrustedDevtestWebSmoke;

type AuthenticatedSmoke = Readonly<{ status: "AUTHENTICATED_SMOKE_OK" | "BLOCKED" | "UNKNOWN"; source: "FIXED_HTTPS_APP_SESSION"; targetId: string; observedAt: string; expiresAt: string; authorizedToDeploy: false }>;
const authenticatedSmokeProofs = new WeakSet<object>();
export const isTrustedAuthenticatedWebSmoke = (value: unknown): value is AuthenticatedSmoke => !!value && typeof value === "object" && authenticatedSmokeProofs.has(value);

/** Existing app session only; no login, refresh, secret persistence or arbitrary origin. */
export async function collectAuthenticatedWebSmoke(targetId: unknown, credential: { token: string; userId: string } | null): Promise<AuthenticatedSmoke> {
  const fixed = approvedWebOnlyTarget(targetId), started = Date.now(), controller = new AbortController();
  const result = (status: AuthenticatedSmoke["status"]): AuthenticatedSmoke => Object.freeze({ status, source: "FIXED_HTTPS_APP_SESSION", targetId: fixed?.id ?? "UNKNOWN", observedAt: new Date(started).toISOString(), expiresAt: new Date(started + 30000).toISOString(), authorizedToDeploy: false });
  if (!fixed || !credential || typeof credential.token !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential.token) || credential.token.length > 8192 || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(credential.userId)) return result("UNKNOWN");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("TIMEOUT")); }, TIMEOUT_MS); });
    const raw = await Promise.race([read(HOSTS[fixed.id]!.web, "/api/v1/me", controller.signal, false, credential.token), timeout]);
    if ([401, 403].includes(raw.status) || raw.status >= 500) return result("BLOCKED");
    if (raw.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(raw.contentType)) return result("UNKNOWN");
    let principal: unknown; try { principal = JSON.parse(raw.body); } catch { return result("UNKNOWN"); }
    if (!principal || typeof principal !== "object" || Array.isArray(principal)) return result("UNKNOWN");
    const data = principal as Record<string, unknown>;
    if (data.userId !== credential.userId || typeof data.displayName !== "string" || !Array.isArray(data.roles) || !data.roles.length || !data.roles.every(value => typeof value === "string") || !Array.isArray(data.locationIds) || Date.now() >= started + 30000) return result("UNKNOWN");
    const proof = result("AUTHENTICATED_SMOKE_OK"); authenticatedSmokeProofs.add(proof); return proof;
  } catch { return result("UNKNOWN"); }
  finally { if (timer) clearTimeout(timer); controller.abort(); }
}

/** Fixed public Web origin, TLS and a bounded same-origin asset probe; no app login is claimed. */
export async function collectWebOnlySmoke(targetId: unknown): Promise<WebSmoke> {
  const fixed = approvedWebOnlyTarget(targetId), controller = new AbortController(), started = Date.now();
  const result = (status: WebSmoke["status"]): WebSmoke => Object.freeze({ status, source: "FIXED_HTTPS_TLS", targetId: fixed?.id ?? "UNKNOWN", observedAt: new Date(started).toISOString(), expiresAt: new Date(started + 30000).toISOString(), authorizedToDeploy: false });
  if (!fixed) return result("UNKNOWN");
  const host = HOSTS[fixed.id]!.web;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer=setTimeout(()=>{controller.abort();reject(new Error("TIMEOUT"));}, TIMEOUT_MS); });
    const page = await Promise.race([read(host,"/",controller.signal),timeout]);
    if (page.status === 403 || page.status === 401 || page.status >= 500) return result("BLOCKED");
    if (page.status !== 200 || !/^text\/html(?:\s*;.*)?$/i.test(page.contentType) || !/<html(?:\s|>)/i.test(page.body) || !/<div\b[^>]*\bid\s*=\s*(["'])root\1/i.test(page.body)) return result("UNKNOWN");
    const matches = [...page.body.matchAll(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']+)\1[^>]*>/gi)];
    if (matches.length !== 1 || !/^\/assets\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,179}\.js$/.test(matches[0]![2]!) || matches[0]![2]!.includes("..")) return result("UNKNOWN");
    const asset = await Promise.race([read(host,matches[0]![2]!,controller.signal,true),timeout]);
    if (asset.status === 403 || asset.status === 401 || asset.status >= 500) return result("BLOCKED");
    if (![200,206].includes(asset.status) || !/^(?:application|text)\/(?:javascript|ecmascript)(?:\s*;.*)?$/i.test(asset.contentType) || !asset.body.trim() || /^\s*(?:<!doctype|<html)/i.test(asset.body) || Date.now() >= started+30000) return result("UNKNOWN");
    const proof=result("PUBLIC_WEB_SMOKE_OK"); webSmokeProofs.add(proof); return proof;
  } catch { return result("UNKNOWN"); }
  finally { if (timer) clearTimeout(timer); controller.abort(); }
}
export function collectDevtestWebSmoke() { return collectWebOnlySmoke("development-test"); }
const safe = (reason: string) => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, source: "HTTPS_COLLECTION" as const, reason, httpStatus: null as number | null, smokeTests: "UNKNOWN" as const, authorizedToDeploy: false as const });

/** Caller chooses only a registry ID and role, never a URL, address, method or transport. */
export async function collectHttpsHealth(targetId: unknown, role: unknown) {
  const target = typeof targetId === "string" ? APPROVED_READ_ONLY_TARGETS.find(t => t.id === targetId) : undefined;
  if (!target || (role !== "api" && role !== "web") || !Object.hasOwn(HOSTS, target.id)) return { ...safe("INVALID_TARGET_OR_SERVICE"), status: "BLOCKED" as const };
  const host = HOSTS[target.id]![role], controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("TIMEOUT")); }, TIMEOUT_MS); });
    const raw = await Promise.race([read(host, role === "api" ? "/api/v1/health/ready" : "/", controller.signal), timeout]);
    let response: unknown = null;
    if (role === "api" && /^application\/json(?:\s*;|$)/i.test(raw.contentType)) { try { response = JSON.parse(raw.body); } catch { /* invalid evidence remains unknown */ } }
    if (role === "web") response = { contentType: raw.contentType, htmlDocument: /<html(?:\s|>)/i.test(raw.body), scriptReference: /<script(?:\s|>)/i.test(raw.body) };
    const now = new Date(), assessment = assessHealthObservation(target.id, role, { kind: "SIMULATED", projectId: target.projectId, environmentId: target.environmentId, serviceId: role === "api" ? target.apiServiceId : target.webServiceId, observedAt: now.toISOString(), httpStatus: raw.status, response }, now, 60000);
    // This inspects the existing response only. HTML markers do not execute JavaScript,
    // authenticate the application or identify the deployment that served the page.
    const shellMarkers = role === "web" && raw.status === 200 && /^text\/html(?:\s*;.*)?$/i.test(raw.contentType) && /<html(?:\s|>)/i.test(raw.body) && /<script(?:\s|>)/i.test(raw.body) && /<div\b[^>]*\bid\s*=\s*(["'])root\1/i.test(raw.body);
    return { ...assessment, source: "HTTPS_COLLECTION" as const, observedAt: now.toISOString(), httpStatus: raw.status, smokeTests: shellMarkers ? "SHELL_MARKERS_ONLY_UNVERIFIED" as const : "UNKNOWN" as const };
  } catch (error) {
    const code = error instanceof Error && ["TIMEOUT", "UNSAFE_DNS", "REDIRECT", "ENCODING", "TOO_LARGE"].includes(error.message) ? error.message : "NETWORK";
    return safe(code);
  } finally { if (timer) clearTimeout(timer); controller.abort(); }
}
