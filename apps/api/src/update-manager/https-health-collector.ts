/** Read-only, allowlisted HTTPS. Never grants deployment authorization. */
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget, type WebOnlyTargetId } from "./approved-read-only-targets";
import { assessHealthObservation } from "./health-observation";
import type { ViewerCredentialVault } from "./windows-credential-vault";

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
type Raw = { status: number; contentType: string; body: string; cacheControl?: string; refreshCookie?: string };
type AuthPost = { body: string; renewable: boolean; cookie?: string };
async function read(host: string, path: string, signal: AbortSignal, prefixOnly = false, token?: string, post?: AuthPost): Promise<Raw> {
  const addresses = await lookup(host, { all: true, family: 4 });
  if (signal.aborted) throw new Error("TIMEOUT");
  if (!addresses.length || addresses.some(x => x.family !== 4 || !isPublicHealthAddress(x.address))) throw new Error("UNSAFE_DNS");
  const address = addresses[0]!.address;
  return new Promise((resolve, reject) => {
    const req = request({ protocol: "https:", hostname: host, family: 4, port: 443, path, method: post ? "POST" : "GET", servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false, signal,
      headers: { accept: path === "/" ? "text/html" : prefixOnly ? "application/javascript,text/javascript" : "application/json", "accept-encoding": "identity", "cache-control": "no-store", ...(prefixOnly ? { range: "bytes=0-4095" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(post ? { "content-type": "application/json", "content-length": Buffer.byteLength(post.body) } : {}), ...(post?.renewable ? { origin: `https://${host}`, "x-barrels-session": "renewable-v1" } : {}), ...(post?.cookie ? { cookie: post.cookie } : {}) },
      lookup: (_hostname, _options, callback) => callback(null, address, 4),
    }, res => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.destroy(); reject(Object.assign(new Error("REDIRECT"), { httpStatus: status })); return; }
      // A 403 is sufficient for a neutral access diagnostic; do not read its body.
      if (status === 403) { res.destroy(); resolve({ status, contentType: "", body: "" }); return; }
      if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") { res.destroy(); reject(Object.assign(new Error("ENCODING"), { httpStatus: status })); return; }
      if (prefixOnly && status === 206 && !/^bytes 0-\d+\/\d+$/i.test(String(res.headers["content-range"] ?? ""))) { res.destroy(); reject(new Error("INVALID_RANGE")); return; }
      const cookies = post?.renewable && (path === "/api/v1/auth/login" || path === "/api/v1/auth/refresh") ? (res.headers["set-cookie"] ?? []).filter(value => value.length <= 8192 && /^__Host-barrels_refresh=[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+;/u.test(value) && /(?:^|;)\s*Path=\/(?:;|$)/i.test(value) && /(?:^|;)\s*HttpOnly(?:;|$)/i.test(value) && /(?:^|;)\s*Secure(?:;|$)/i.test(value)) : [];
      const refreshCookie = cookies.length === 1 ? cookies[0]!.split(";", 1)[0] : undefined;
      const cacheControl = typeof res.headers["cache-control"] === "string" ? res.headers["cache-control"] : "";
      const chunks: Buffer[] = []; let size = 0, finished = false;
      res.on("data", (chunk: Buffer) => { if (finished) return; size += chunk.length; if (prefixOnly && size >= 4096) { chunks.push(chunk.subarray(0, Math.max(0,4096-(size-chunk.length)))); finished=true; res.destroy(); resolve({ status, contentType: typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : "", body: Buffer.concat(chunks).toString("utf8") }); } else if (size > MAX_BYTES) { finished=true; res.destroy(); reject(Object.assign(new Error("TOO_LARGE"), { httpStatus: status })); } else chunks.push(chunk); });
      res.on("error", () => reject(Object.assign(new Error("RESPONSE_ERROR"), { httpStatus: status })));
      res.on("end", () => { if (!finished) { finished=true; resolve({ status, contentType: typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : "", body: Buffer.concat(chunks).toString("utf8"), cacheControl, ...(post ? { refreshCookie } : {}) }); } });
    });
    req.on("error", () => reject(new Error(signal.aborted ? "TIMEOUT" : "NETWORK")));
    req.end(post?.body);
  });
}

type DevtestAppSession = { token: string; userId: string; dispose?: () => Promise<boolean> };
type DevtestCredentials = { username: string; pin: string };
const authResponseCodes = Object.freeze(['PROBE_NO_STORE_MISSING','PROBE_CONTENT_TYPE_INVALID','PROBE_JSON_INVALID','PROBE_BODY_INVALID','PROBE_MODE_UNVERIFIED','REFRESH_NO_STORE_MISSING','REFRESH_CONTENT_TYPE_INVALID','REFRESH_JSON_INVALID','REFRESH_BODY_INVALID','REFRESH_TOKEN_INVALID','REFRESH_COOKIE_INVALID','LOGIN_CONTENT_TYPE_INVALID','LOGIN_JSON_INVALID','LOGIN_BODY_INVALID','LOGIN_TOKEN_INVALID','LOGIN_PRINCIPAL_MISMATCH','LOGIN_COOKIE_INVALID','LOGIN_NO_STORE_MISSING'] as const);
export const APPLICATION_AUTH_CODES = Object.freeze([...authResponseCodes,'NETWORK_ERROR','TIMEOUT','CANCELLED','UNSAFE_DNS','REDIRECT_REJECTED','ENCODING_INVALID','RESPONSE_TOO_LARGE','RESPONSE_READ_FAILED','HTTP_AUTH_REJECTED','HTTP_ERROR','RENEWABLE_SESSIONS_UNAVAILABLE','AUTH_SESSION_LIMIT_REACHED','AUTH_VERIFICATION_UNAVAILABLE','AUTH_REFRESH_CONFLICT','CREDENTIAL_FORMAT_INVALID'] as const);
export type ApplicationAuthDiagnostic = Readonly<{ phase: 'REFRESH_PROBE' | 'REFRESH' | 'LOGIN' | 'RESPONSE_VALIDATION'; httpStatus: number | null; code: typeof APPLICATION_AUTH_CODES[number] }>;
/** Diagnostics are display metadata only, never authentication evidence. */
export function sanitizeApplicationAuthDiagnostic(value: unknown): ApplicationAuthDiagnostic | null {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'code,httpStatus,phase') return null;
    const fields = Object.getOwnPropertyDescriptors(value);
    if (Object.values(fields).some(field => !Object.hasOwn(field, 'value'))) return null;
    const v = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
    if (!['REFRESH_PROBE','REFRESH','LOGIN','RESPONSE_VALIDATION'].includes(v.phase as string) || !APPLICATION_AUTH_CODES.includes(v.code as any) || !(v.httpStatus === null || typeof v.httpStatus === 'number' && Number.isInteger(v.httpStatus) && v.httpStatus >= 100 && v.httpStatus <= 599)) return null;
    if ((v.phase === 'RESPONSE_VALIDATION') !== authResponseCodes.includes(v.code as any) || v.code === 'CREDENTIAL_FORMAT_INVALID' && v.phase !== 'LOGIN') return null;
    return Object.freeze({ phase: v.phase, httpStatus: v.httpStatus, code: v.code }) as ApplicationAuthDiagnostic;
  } catch { return null; }
}
export function applicationAuthDiagnostic(error: unknown): ApplicationAuthDiagnostic | null {
  try { return sanitizeApplicationAuthDiagnostic((error as any)?.authDiagnostic); } catch { return null; }
}
function authFailure(phase: ApplicationAuthDiagnostic['phase'], httpStatus: number | null, code: ApplicationAuthDiagnostic['code']) {
  return Object.assign(Error('APPLICATION_AUTH_UNAVAILABLE'), { authDiagnostic: Object.freeze({ phase, httpStatus: httpStatus !== null && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null, code }) });
}
async function authPost(phase: 'REFRESH_PROBE' | 'REFRESH' | 'LOGIN', action: () => Promise<Raw>, signal?: AbortSignal) {
  try { return await action(); }
  catch (error) {
    const codes: Record<string, ApplicationAuthDiagnostic['code']> = { TIMEOUT:'TIMEOUT', NETWORK:'NETWORK_ERROR', UNSAFE_DNS:'UNSAFE_DNS', REDIRECT:'REDIRECT_REJECTED', ENCODING:'ENCODING_INVALID', TOO_LARGE:'RESPONSE_TOO_LARGE', RESPONSE_ERROR:'RESPONSE_READ_FAILED' };
    throw authFailure(phase, error instanceof Error && typeof (error as any).httpStatus === 'number' ? (error as any).httpStatus : null, signal?.aborted ? 'CANCELLED' : error instanceof Error && Object.hasOwn(codes, error.message) ? codes[error.message]! : 'NETWORK_ERROR');
  }
}
function authHttpFailure(phase: 'REFRESH_PROBE' | 'REFRESH' | 'LOGIN', raw: Raw) {
  const codes: Record<string, ApplicationAuthDiagnostic['code']> = { renewable_sessions_unavailable:'RENEWABLE_SESSIONS_UNAVAILABLE', auth_session_limit_reached:'AUTH_SESSION_LIMIT_REACHED', auth_verification_unavailable:'AUTH_VERIFICATION_UNAVAILABLE', auth_refresh_conflict:'AUTH_REFRESH_CONFLICT' };
  const code = authJson(raw)?.error;
  return authFailure(phase, raw.status, typeof code === 'string' && Object.hasOwn(codes, code) ? codes[code]! : [401,403].includes(raw.status) ? 'HTTP_AUTH_REJECTED' : 'HTTP_ERROR');
}
function checkedAuthJson(raw: Raw, source: 'PROBE' | 'REFRESH' | 'LOGIN'): Record<string, unknown> {
  const fail = (suffix: 'CONTENT_TYPE_INVALID' | 'JSON_INVALID' | 'BODY_INVALID') => authFailure('RESPONSE_VALIDATION', raw.status, `${source}_${suffix}`);
  if (!/^application\/json(?:\s*;|$)/i.test(raw.contentType)) throw fail('CONTENT_TYPE_INVALID');
  let value: unknown; try { value = JSON.parse(raw.body); } catch { throw fail('JSON_INVALID'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('BODY_INVALID');
  return value as Record<string, unknown>;
}
async function postDevtestAuth(path: "/api/v1/auth/refresh" | "/api/v1/auth/login" | "/api/v1/auth/logout", body: string, renewable: boolean, cookie?: string, signal?: AbortSignal, targetId: "development-test" | "client-production" | "commercial" = "development-test"): Promise<Raw> {
  if (targetId !== "development-test" && targetId !== "client-production" && targetId !== "commercial") throw Error("APPLICATION_AUTH_UNAVAILABLE");
  const controller = new AbortController(), abort = () => controller.abort();
  if (signal?.aborted && path !== "/api/v1/auth/logout") throw Error("APPLICATION_AUTH_UNAVAILABLE");
  if (path !== "/api/v1/auth/logout") signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, TIMEOUT_MS);
  try { return await read(HOSTS[targetId]!.web, path, controller.signal, false, undefined, { body, renewable, cookie }); }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); controller.abort(); }
}
function authJson(raw: Raw): Record<string, unknown> | null {
  if (!/^application\/json(?:\s*;|$)/i.test(raw.contentType)) return null;
  try { const value: unknown = JSON.parse(raw.body); return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; }
}
const clientRouteHealthProofs = new WeakSet<object>();
export const isTrustedClientIphoneRouteHealth = (value: unknown): value is ClientRouteHealth => !!value && typeof value === 'object' && clientRouteHealthProofs.has(value);
type ClientRouteHealth = Readonly<{ source: 'FIXED_CLIENT_WEB_HTTPS_TLS'; path: '/api/v1/health/ready'; status: 'PASS' | 'UNKNOWN'; observedAt: string; expiresAt: string; httpStatus: number | null; contract: 'reassign-v19-uuid-v1/reassignment-terminal-v1' | null; noStore: boolean; runtimeAttribution: 'NOT_ATTESTED' }>;
/** One credential-free GET through the fixed Client Web host. Functional
 * readiness corroborates configuration; it does not attest a runtime SHA. */
export async function collectClientIphoneRouteHealth(): Promise<ClientRouteHealth> {
  const observedAt = new Date().toISOString(), controller = new AbortController(), timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let httpStatus: number | null = null, contract: ClientRouteHealth['contract'] = null, noStore = false;
  try {
    const raw = await read(HOSTS['client-production']!.web, '/api/v1/health/ready', controller.signal), body = authJson(raw), protocols = body?.protocols as Record<string, unknown> | undefined;
    httpStatus = raw.status;
    noStore = raw.cacheControl?.split(',').some(v => v.trim().toLowerCase() === 'no-store') === true;
    if (body?.status === 'ready' && protocols?.reassignment === 'reassign-v19-uuid-v1' && protocols.reconciliation === 'reassignment-terminal-v1') contract = 'reassign-v19-uuid-v1/reassignment-terminal-v1';
  } catch { /* No raw transport errors or response data leave the probe. */ }
  finally { clearTimeout(timer); controller.abort(); }
  const proof: ClientRouteHealth = Object.freeze({ source: 'FIXED_CLIENT_WEB_HTTPS_TLS', path: '/api/v1/health/ready', status: httpStatus === 200 && contract && noStore ? 'PASS' : 'UNKNOWN', observedAt, expiresAt: new Date(Date.parse(observedAt) + 30000).toISOString(), httpStatus, contract, noStore, runtimeAttribution: 'NOT_ATTESTED' });
  clientRouteHealthProofs.add(proof); return proof;
}
const commercialRouteHealthProofs = new WeakSet<object>();
type CommercialRouteHealth = Omit<ClientRouteHealth, 'source'> & { readonly source: 'FIXED_COMMERCIAL_WEB_HTTPS_TLS' };
export const isTrustedCommercialIphoneRouteHealth = (value: unknown): value is CommercialRouteHealth => !!value && typeof value === 'object' && commercialRouteHealthProofs.has(value);
/** Same bounded HTTPS/ready contract, on the separate fixed Commercial host. */
export async function collectCommercialIphoneRouteHealth(): Promise<CommercialRouteHealth> {
  const observedAt = new Date().toISOString(), controller = new AbortController(), timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let httpStatus: number | null = null, contract: CommercialRouteHealth['contract'] = null, noStore = false;
  try {
    const raw = await read(HOSTS.commercial!.web, '/api/v1/health/ready', controller.signal), body = authJson(raw), protocols = body?.protocols as Record<string, unknown> | undefined;
    httpStatus = raw.status;
    noStore = raw.cacheControl?.split(',').some(v => v.trim().toLowerCase() === 'no-store') === true;
    if (body?.status === 'ready' && protocols?.reassignment === 'reassign-v19-uuid-v1' && protocols.reconciliation === 'reassignment-terminal-v1') contract = 'reassign-v19-uuid-v1/reassignment-terminal-v1';
  } catch { /* No response values or transport errors leave this collector. */ }
  finally { clearTimeout(timer); controller.abort(); }
  const proof: CommercialRouteHealth = Object.freeze({ source: 'FIXED_COMMERCIAL_WEB_HTTPS_TLS', path: '/api/v1/health/ready', status: httpStatus === 200 && contract && noStore ? 'PASS' : 'UNKNOWN', observedAt, expiresAt: new Date(Date.parse(observedAt) + 30000).toISOString(), httpStatus, contract, noStore, runtimeAttribution: 'NOT_ATTESTED' });
  commercialRouteHealthProofs.add(proof); return proof;
}
function tokenIdentity(value: unknown): { token: string; userId: string } | null {
  if (typeof value !== "string" || value.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(value.split(".")[1]!, "base64url").toString("utf8"));
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) return null;
    const hint = claims as Record<string, unknown>, userId = hint.userId ?? hint.sub;
    if (typeof userId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(userId) || hint.userId !== undefined && hint.sub !== undefined && hint.userId !== hint.sub) return null;
    // The unverified identity is only a hint. /me must authenticate it later.
    return { token: value, userId };
  } catch { return null; }
}
function normalizeCredentials(value: unknown): DevtestCredentials | null {
  if (!value || typeof value !== "object") return null;
  const { username, pin } = value as Partial<DevtestCredentials>;
  if (typeof username !== "string" || typeof pin !== "string" || username.length < 3 || username.length > 50 ||
      !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(username.toLowerCase()) || !/^\d{4}$/.test(pin)) return null;
  return { username: username.toLowerCase(), pin };
}

/** Fixed DevTest login contract; a trusted caller may protect a renewable cookie. */
export function authenticateDevtestApplication(credentials: DevtestCredentials, signal?: AbortSignal, persistCookie?: (cookie: string) => Promise<void>, targetId: "development-test" | "client-production" = "development-test"): Promise<DevtestAppSession> {
  return authenticateApplication(credentials, signal, persistCookie, targetId, 'PROBE_RENEWABLE');
}

async function authenticateApplication(credentials: DevtestCredentials, signal: AbortSignal | undefined, persistCookie: ((cookie: string) => Promise<void>) | undefined, targetId: "development-test" | "client-production" | "commercial", profile: 'PROBE_RENEWABLE' | 'CLIENT_IPHONE_NORMAL_LOGIN' | 'COMMERCIAL_IPHONE_NORMAL_LOGIN'): Promise<DevtestAppSession> {
  if(targetId==='commercial'&&(profile!=='COMMERCIAL_IPHONE_NORMAL_LOGIN'||persistCookie))throw Error('APPLICATION_AUTH_UNAVAILABLE');
  if (profile === 'CLIENT_IPHONE_NORMAL_LOGIN' && (targetId !== 'client-production' || persistCookie)) throw Error('APPLICATION_AUTH_UNAVAILABLE');
  const normalized = normalizeCredentials(credentials);
  if (!normalized || signal?.aborted) throw authFailure('LOGIN', null, signal?.aborted ? 'CANCELLED' : 'CREDENTIAL_FORMAT_INVALID');
  const post = (path: "/api/v1/auth/refresh" | "/api/v1/auth/login" | "/api/v1/auth/logout", body: string, renewable: boolean, cookie?: string) => postDevtestAuth(path, body, renewable, cookie, signal, targetId);
  let refreshCookie: string | undefined;
  const dispose = async () => {
    const cookie = refreshCookie; refreshCookie = undefined;
    if (!cookie) return true;
    try { return (await post("/api/v1/auth/logout", "{}", true, cookie)).status === 204; } catch { return false; }
  };
  try {
    // Client iPhone explicitly uses the API's ordinary bearer login. It does
    // not attempt a cookie flow or fall back after any rejected auth request.
    let renewable = false;
    if (profile === 'PROBE_RENEWABLE') {
      const probe = await authPost('REFRESH_PROBE', () => post("/api/v1/auth/refresh", "{}", true), signal);
      if (![401,404].includes(probe.status)) throw authHttpFailure('REFRESH_PROBE', probe);
      if (!/\bno-store\b/i.test(probe.cacheControl ?? "")) throw authFailure('RESPONSE_VALIDATION', probe.status, 'PROBE_NO_STORE_MISSING');
      const probeBody = checkedAuthJson(probe, 'PROBE');
      renewable = probe.status === 401 && probeBody?.error === "auth_invalid";
      if (!renewable && !(probe.status === 404 && probeBody?.error === "renewable_sessions_unavailable")) throw authFailure('RESPONSE_VALIDATION', probe.status, 'PROBE_MODE_UNVERIFIED');
    }
    const login = await authPost('LOGIN', () => post("/api/v1/auth/login", JSON.stringify(normalized), renewable), signal);
    refreshCookie = login.refreshCookie;
    if (![200,201].includes(login.status)) throw authHttpFailure('LOGIN', login);
    const value = checkedAuthJson(login, 'LOGIN'), principal = value.principal as Record<string, unknown> | undefined, identity = tokenIdentity(value.accessToken);
    if (!identity) throw authFailure('RESPONSE_VALIDATION', login.status, 'LOGIN_TOKEN_INVALID');
    if (principal?.userId !== identity.userId) throw authFailure('RESPONSE_VALIDATION', login.status, 'LOGIN_PRINCIPAL_MISMATCH');
    if (renewable && !refreshCookie) throw authFailure('RESPONSE_VALIDATION', login.status, 'LOGIN_COOKIE_INVALID');
    if (renewable && !/\bno-store\b/i.test(login.cacheControl ?? "")) throw authFailure('RESPONSE_VALIDATION', login.status, 'LOGIN_NO_STORE_MISSING');
    if (signal?.aborted) throw authFailure('LOGIN', login.status, 'CANCELLED');
    if (renewable && persistCookie) { await persistCookie(refreshCookie!); refreshCookie = undefined; return identity; }
    return { ...identity, dispose };
  } catch (error) {
    await dispose();
    const detail = applicationAuthDiagnostic(error);
    throw detail ? authFailure(detail.phase, detail.httpStatus, detail.code) : Error("APPLICATION_AUTH_UNAVAILABLE");
  }
}

/** Exact approved iPhone flows select ordinary LOGIN on their own fixed host.
 * Credentials and the resulting bearer stay transient; /me still must pass. */
async function requestIphoneApplicationSession(provider: (signal?: AbortSignal) => Promise<DevtestCredentials>, signal: AbortSignal|undefined,targetId:'client-production'|'commercial'): Promise<DevtestAppSession> {
  let credentials: DevtestCredentials | null = null, authenticating = false;
  try {
    if (signal?.aborted) throw Error('APPLICATION_DIALOG_CANCELLED');
    credentials = await provider(signal);
    authenticating = true;
    return await authenticateApplication(credentials, signal, undefined, targetId, targetId==='commercial'?'COMMERCIAL_IPHONE_NORMAL_LOGIN':'CLIENT_IPHONE_NORMAL_LOGIN');
  } catch (error) {
    const dialogs: Record<string, string> = { APPLICATION_DIALOG_START_FAILED:'SESSION_DIALOG_START_FAILED', APPLICATION_DIALOG_PROCESS_FAILED:'SESSION_DIALOG_PROCESS_FAILED', APPLICATION_DIALOG_CANCELLED:'SESSION_DIALOG_CANCELLED', APPLICATION_DIALOG_TIMEOUT:'SESSION_DIALOG_TIMEOUT', APPLICATION_DIALOG_INVALID_RESPONSE:'SESSION_DIALOG_INVALID_RESPONSE' };
    const diagnostic = signal?.aborted ? 'SESSION_CANCELLED' : authenticating ? 'SESSION_AUTH_UNAVAILABLE' : error instanceof Error && Object.hasOwn(dialogs,error.message) ? dialogs[error.message]! : 'SESSION_DIALOG_UNAVAILABLE';
    const detail = diagnostic === 'SESSION_AUTH_UNAVAILABLE' ? applicationAuthDiagnostic(error) : null;
    throw Object.assign(Error('APPLICATION_AUTH_UNAVAILABLE'), { diagnostic, ...(detail ? { authDiagnostic: detail } : {}) });
  } finally { credentials = null; }
}

/** A renewable session is stored only in the supplied protected Windows vault. */
export async function persistentDevtestApplicationSession(vault: ViewerCredentialVault, credentialsProvider: (signal?: AbortSignal) => Promise<DevtestCredentials>, signal?: AbortSignal, targetId: "development-test" | "client-production" = "development-test"): Promise<DevtestAppSession> {
  const ready = targetId === "development-test" ? "devtest-v1:ready:" : "client-v1:ready:", pending = targetId === "development-test" ? "devtest-v1:pending" : "client-v1:pending";
  let diagnostic: "SESSION_VAULT_UNAVAILABLE" | "SESSION_DIALOG_UNAVAILABLE" | "SESSION_DIALOG_START_FAILED" | "SESSION_DIALOG_PROCESS_FAILED" | "SESSION_DIALOG_CANCELLED" | "SESSION_DIALOG_TIMEOUT" | "SESSION_DIALOG_INVALID_RESPONSE" | "SESSION_AUTH_UNAVAILABLE" = "SESSION_VAULT_UNAVAILABLE";
  try {
    return await vault.withLock(async () => {
      if (signal?.aborted) throw Error();
      const stored = await vault.load();
      if (stored?.startsWith(ready)) {
        const cookie = stored.slice(ready.length);
        if (cookie.length > 8000 || !/^__Host-barrels_refresh=[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/u.test(cookie)) throw Error();
        // Never reuse a credential if a refresh response might have been lost.
        await vault.markPending(pending);
        diagnostic = "SESSION_AUTH_UNAVAILABLE";
        const result = await authPost('REFRESH', () => postDevtestAuth("/api/v1/auth/refresh", "{}", true, cookie, signal, targetId), signal);
        const disabled = result.status === 404 && authJson(result)?.error === "renewable_sessions_unavailable" &&
          /\bno-store\b/i.test(result.cacheControl ?? "");
        if (result.status !== 401 && !disabled) {
          if (result.status !== 200) throw authHttpFailure('REFRESH', result);
          if (!/\bno-store\b/i.test(result.cacheControl ?? "")) throw authFailure('RESPONSE_VALIDATION', result.status, 'REFRESH_NO_STORE_MISSING');
          const identity = tokenIdentity(checkedAuthJson(result, 'REFRESH').accessToken);
          if (!result.refreshCookie) throw authFailure('RESPONSE_VALIDATION', result.status, 'REFRESH_COOKIE_INVALID');
          if (!identity) throw authFailure('RESPONSE_VALIDATION', result.status, 'REFRESH_TOKEN_INVALID');
          diagnostic = "SESSION_VAULT_UNAVAILABLE";
          await vault.save(ready + result.refreshCookie);
          if (signal?.aborted) throw Error();
          return identity;
        }
      }
      if (signal?.aborted) throw Error();
      diagnostic = "SESSION_DIALOG_UNAVAILABLE";
      let credentials: DevtestCredentials;
      try { credentials = await credentialsProvider(signal); }
      catch (error) {
        if (error instanceof Error) {
          if (error.message === "APPLICATION_DIALOG_START_FAILED") diagnostic = "SESSION_DIALOG_START_FAILED";
          else if (error.message === "APPLICATION_DIALOG_PROCESS_FAILED") diagnostic = "SESSION_DIALOG_PROCESS_FAILED";
          else if (error.message === "APPLICATION_DIALOG_CANCELLED") diagnostic = "SESSION_DIALOG_CANCELLED";
          else if (error.message === "APPLICATION_DIALOG_TIMEOUT") diagnostic = "SESSION_DIALOG_TIMEOUT";
          else if (error.message === "APPLICATION_DIALOG_INVALID_RESPONSE") diagnostic = "SESSION_DIALOG_INVALID_RESPONSE";
        }
        throw error;
      }
      if (signal?.aborted) throw Error();
      diagnostic = "SESSION_VAULT_UNAVAILABLE";
      await vault.markPending(pending);
      diagnostic = "SESSION_AUTH_UNAVAILABLE";
      return await authenticateDevtestApplication(credentials, signal, async cookie => {
        diagnostic = "SESSION_VAULT_UNAVAILABLE";
        await vault.save(ready + cookie);
        diagnostic = "SESSION_AUTH_UNAVAILABLE";
      }, targetId);
    });
  } catch (error) {
    const detail = (diagnostic as string) === 'SESSION_AUTH_UNAVAILABLE' ? applicationAuthDiagnostic(error) : null;
    throw Object.assign(Error("APPLICATION_AUTH_UNAVAILABLE"), { diagnostic: signal?.aborted ? "SESSION_CANCELLED" : diagnostic, ...(detail ? { authDiagnostic: detail } : {}) });
  }
}

/** Explicit operator action; an uncertain logout is never reported as revoked. */
export async function revokePersistentDevtestApplicationSession(vault: ViewerCredentialVault, targetId: "development-test" | "client-production" = "development-test"): Promise<"REVOKED" | "NOT_CONFIGURED" | "UNKNOWN"> {
  const ready = targetId === "development-test" ? "devtest-v1:ready:" : "client-v1:ready:", pending = targetId === "development-test" ? "devtest-v1:pending" : "client-v1:pending";
  try {
    return await vault.withLock(async () => {
      const stored = await vault.load();
      if (stored === null) return "NOT_CONFIGURED";
      if (!stored.startsWith(ready)) return "UNKNOWN";
      const cookie = stored.slice(ready.length);
      if (cookie.length > 8000 || !/^__Host-barrels_refresh=[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/u.test(cookie)) return "UNKNOWN";
      await vault.markPending(pending);
      const result = await postDevtestAuth("/api/v1/auth/logout", "{}", true, cookie, undefined, targetId);
      if (result.status !== 204) return "UNKNOWN";
      await vault.clear(); return "REVOKED";
    });
  } catch { return "UNKNOWN"; }
}

function tokenExpiry(token: string): number {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
    return Number.isSafeInteger(claims?.exp) ? claims.exp * 1000 : 0;
  } catch { return 0; }
}

const savedLoginPrefix = "app-login-v1:";
const rejectedLogin = savedLoginPrefix + "rejected";

function savedCredentials(value: string | null) {
  if (value === null || value === rejectedLogin) return null;
  if (!value.startsWith(savedLoginPrefix)) throw Error("APPLICATION_LOGIN_VAULT_UNAVAILABLE");
  try {
    const encoded = value.slice(savedLoginPrefix.length);
    const decoded = Buffer.from(encoded, "base64url");
    const result = normalizeCredentials(JSON.parse(decoded.toString("utf8")));
    if (result && decoded.toString("base64url") === encoded) return result;
  } catch { /* Corrupt credential. */ }
  throw Error("APPLICATION_LOGIN_VAULT_UNAVAILABLE");
}

function appSessionFailure(diagnostic: string) {
  return Object.assign(Error("APPLICATION_AUTH_UNAVAILABLE"), { diagnostic });
}

/** Existing provider login modes, protected with the same per-purpose DPAPI vault. */
export function createSavedApplicationAccess(
  target: WebOnlyTargetId, login: ViewerCredentialVault, prompt: (signal?: AbortSignal) => Promise<DevtestCredentials>,
  renewable?: ViewerCredentialVault,
) {
  const signIn = (credentials: DevtestCredentials, signal?: AbortSignal) =>
    authenticateApplication(credentials, signal, undefined, target, target === "development-test"
      ? "PROBE_RENEWABLE" : target === "client-production" ? "CLIENT_IPHONE_NORMAL_LOGIN" : "COMMERCIAL_IPHONE_NORMAL_LOGIN");
  let ordinarySession: { binding: string; session: DevtestAppSession } | undefined;
  let lastDevtestAccess: DevtestAppSession | undefined;
  const forgetSession = () => { ordinarySession = undefined; lastDevtestAccess = undefined; };
  return {
    forgetSession,
    existingDevtestAccess() {
      const session = lastDevtestAccess;
      return target === "development-test" && session && tokenExpiry(session.token) > Date.now()
        ? { token: session.token, userId: session.userId } : null;
    },
    async status() {
      const stored = await login.load();
      return stored === rejectedLogin ? "REJECTED" as const : savedCredentials(stored) ? "SAVED" as const : "NOT_CONFIGURED" as const;
    },
    acquire(signal?: AbortSignal) {
      return login.withLock(async () => {
        let missing: "SESSION_CREDENTIALS_REQUIRED" | "SESSION_CREDENTIALS_REJECTED" | undefined;
        const credentials = async () => {
          const stored = await login.load();
          const saved = savedCredentials(stored);
          if (saved) return saved;
          missing = stored === rejectedLogin ? "SESSION_CREDENTIALS_REJECTED" : "SESSION_CREDENTIALS_REQUIRED";
          throw appSessionFailure(missing);
        };
        try {
          if (signal?.aborted) throw appSessionFailure("SESSION_CANCELLED");
          if (renewable && target === "development-test") {
            lastDevtestAccess = await persistentDevtestApplicationSession(renewable, credentials, signal);
            return lastDevtestAccess;
          }
          const saved = await credentials();
          const binding = createHash("sha256").update(JSON.stringify(saved)).digest("hex");
          if (ordinarySession?.binding === binding && tokenExpiry(ordinarySession.session.token) > Date.now())
            return ordinarySession.session;
          const session = await signIn(saved, signal);
          ordinarySession = { binding, session };
          if (target === "development-test") lastDevtestAccess = session;
          return session;
        } catch (error) {
          if (missing) throw appSessionFailure(missing);
          const diagnostic = applicationAuthDiagnostic(error);
          if (diagnostic?.phase === "LOGIN" && diagnostic.httpStatus === 401 &&
              diagnostic.code === "HTTP_AUTH_REJECTED") {
            await login.save(rejectedLogin);
            throw appSessionFailure("SESSION_CREDENTIALS_REJECTED");
          }
          throw error;
        }
      });
    },
    replace(signal?: AbortSignal) {
      return login.withLock(async () => {
        const credentials = normalizeCredentials(await prompt(signal));
        if (!credentials || signal?.aborted) throw Error("APPLICATION_LOGIN_NOT_SAVED");
        const verified = await signIn(credentials, signal);
        try {
          const smoke = await collectAuthenticatedWebSmoke(target, verified);
          if (smoke.status !== "AUTHENTICATED_SMOKE_OK" || signal?.aborted) throw Error("APPLICATION_LOGIN_NOT_VERIFIED");
          if (renewable) await renewable.withLock(() => renewable.clear());
          await login.save(savedLoginPrefix + Buffer.from(JSON.stringify(credentials)).toString("base64url"));
          forgetSession();
        } finally { await verified.dispose?.(); }
      });
    },
    remove() {
      return login.withLock(async () => {
        if (renewable) await renewable.withLock(() => renewable.clear());
        await login.clear();
        forgetSession();
      });
    },
  };
}

type WebSmoke = Readonly<{ status: "PUBLIC_WEB_SMOKE_OK" | "BLOCKED" | "UNKNOWN"; retryable?: true; source: "FIXED_HTTPS_TLS"; targetId: string; observedAt: string; expiresAt: string; authorizedToDeploy: false }>;
const webSmokeProofs = new WeakSet<object>();
export const isTrustedDevtestWebSmoke = (value: unknown): value is WebSmoke => !!value && typeof value === "object" && webSmokeProofs.has(value);
export const isTrustedWebOnlySmoke = isTrustedDevtestWebSmoke;

type AuthenticatedSmoke = Readonly<{ status: "AUTHENTICATED_SMOKE_OK" | "BLOCKED" | "UNKNOWN"; authenticationRejected?: true; retryable?: true; source: "FIXED_HTTPS_APP_SESSION"; targetId: string; observedAt: string; expiresAt: string; authorizedToDeploy: false }>;
const authenticatedSmokeProofs = new WeakSet<object>();
export const isTrustedAuthenticatedWebSmoke = (value: unknown): value is AuthenticatedSmoke => !!value && typeof value === "object" && authenticatedSmokeProofs.has(value);

const apiReadyProofs = new WeakSet<object>();
export const isTrustedApiReadiness = (v: unknown) => !!v && typeof v === 'object' && apiReadyProofs.has(v);
/** Public readiness is collected separately from authenticated /me acceptance. */
export function collectCommercialApiReadiness() {
  return collectFixedApiReadiness("commercial");
}
export function collectDevtestVerificationReadiness() {
  return collectFixedApiReadiness("development-test", true);
}
async function collectFixedApiReadiness(target: "commercial" | "development-test", verificationOnly = false) {
  const started = Date.now(), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const fixed = HOSTS[target]!;
    const replies = await Promise.all([fixed.api, fixed.web].map(host => read(host, '/api/v1/health/ready', controller.signal)));
    const ready = replies.map(reply => {
      if (reply.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(reply.contentType)) return false;
      try {
        const body = JSON.parse(reply.body);
        return body.status === 'ready' && body.protocols?.reassignment === 'reassign-v19-uuid-v1' &&
          body.protocols?.reconciliation === 'reassignment-terminal-v1' &&
          (!verificationOnly || (/\bno-store\b/i.test(reply.cacheControl ?? "") && body.releaseMode === 'verification' &&
            body.writesPaused === true && body.protocols?.communicationWrites === false));
      } catch { return false; }
    });
    const proof = Object.freeze({ observedAt: started, direct: ready[0] === true, proxy: ready[1] === true });
    apiReadyProofs.add(proof); return proof;
  } catch { return null; } finally { clearTimeout(timer); controller.abort(); }
}

/** Existing app session only; no login, refresh, secret persistence or arbitrary origin. */
export async function collectAuthenticatedWebSmoke(targetId: unknown, credential: { token: string; userId: string } | null): Promise<AuthenticatedSmoke> {
  const fixed = approvedWebOnlyTarget(targetId), started = Date.now(), controller = new AbortController();
  const result = (status: AuthenticatedSmoke["status"]): AuthenticatedSmoke => Object.freeze({ status, source: "FIXED_HTTPS_APP_SESSION", targetId: fixed?.id ?? "UNKNOWN", observedAt: new Date(started).toISOString(), expiresAt: new Date(started + 30000).toISOString(), authorizedToDeploy: false });
  if (!fixed || !credential || typeof credential.token !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential.token) || credential.token.length > 8192 || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(credential.userId)) return result("UNKNOWN");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("TIMEOUT")); }, TIMEOUT_MS); });
    const raw = await Promise.race([read(HOSTS[fixed.id]!.web, "/api/v1/me", controller.signal, false, credential.token), timeout]);
    if (raw.status === 401) return Object.freeze({ ...result("BLOCKED"), authenticationRejected: true });
    if (raw.status === 429 || raw.status >= 500) return Object.freeze({ ...result("BLOCKED"), retryable: true });
    if (raw.status === 403) return result("BLOCKED");
    if (raw.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(raw.contentType)) return result("UNKNOWN");
    let principal: unknown; try { principal = JSON.parse(raw.body); } catch { return result("UNKNOWN"); }
    if (!principal || typeof principal !== "object" || Array.isArray(principal)) return result("UNKNOWN");
    const data = principal as Record<string, unknown>;
    if (data.userId !== credential.userId || typeof data.displayName !== "string" || !Array.isArray(data.roles) || !data.roles.length || !data.roles.every(value => typeof value === "string") || !Array.isArray(data.locationIds) || Date.now() >= started + 30000) return result("UNKNOWN");
    const proof = result("AUTHENTICATED_SMOKE_OK"); authenticatedSmokeProofs.add(proof); return proof;
  } catch (error) {
    return error instanceof Error && ["TIMEOUT", "NETWORK"].includes(error.message)
      ? Object.freeze({ ...result("UNKNOWN"), retryable: true }) : result("UNKNOWN");
  }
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
    if (page.status === 429 || page.status >= 500) return Object.freeze({ ...result("BLOCKED"), retryable: true });
    if (page.status === 403 || page.status === 401) return result("BLOCKED");
    if (page.status !== 200 || !/^text\/html(?:\s*;.*)?$/i.test(page.contentType) || !/<html(?:\s|>)/i.test(page.body) || !/<div\b[^>]*\bid\s*=\s*(["'])root\1/i.test(page.body)) return result("UNKNOWN");
    const matches = [...page.body.matchAll(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']+)\1[^>]*>/gi)];
    if (matches.length !== 1 || !/^\/assets\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,179}\.js$/.test(matches[0]![2]!) || matches[0]![2]!.includes("..")) return result("UNKNOWN");
    const asset = await Promise.race([read(host,matches[0]![2]!,controller.signal,true),timeout]);
    if (asset.status === 429 || asset.status >= 500) return Object.freeze({ ...result("BLOCKED"), retryable: true });
    if (asset.status === 403 || asset.status === 401) return result("BLOCKED");
    if (![200,206].includes(asset.status) || !/^(?:application|text)\/(?:javascript|ecmascript)(?:\s*;.*)?$/i.test(asset.contentType) || !asset.body.trim() || /^\s*(?:<!doctype|<html)/i.test(asset.body) || Date.now() >= started+30000) return result("UNKNOWN");
    const proof=result("PUBLIC_WEB_SMOKE_OK"); webSmokeProofs.add(proof); return proof;
  } catch (error) {
    return error instanceof Error && ["TIMEOUT", "NETWORK"].includes(error.message)
      ? Object.freeze({ ...result("UNKNOWN"), retryable: true }) : result("UNKNOWN");
  }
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

export function persistentClientApplicationSession(vault: ViewerCredentialVault, provider: (signal?: AbortSignal) => Promise<DevtestCredentials>, signal?: AbortSignal) { return persistentDevtestApplicationSession(vault, provider, signal, 'client-production'); }

export function revokePersistentClientApplicationSession(vault: ViewerCredentialVault) { return revokePersistentDevtestApplicationSession(vault,'client-production'); }

export function requestClientIphoneApplicationSession(provider:(signal?:AbortSignal)=>Promise<DevtestCredentials>,signal?:AbortSignal){return requestIphoneApplicationSession(provider,signal,'client-production')}
export function requestCommercialIphoneApplicationSession(provider:(signal?:AbortSignal)=>Promise<DevtestCredentials>,signal?:AbortSignal){return requestIphoneApplicationSession(provider,signal,'commercial')}
