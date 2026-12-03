import { readClientIphoneConfiguration } from "./railway-oauth-transport";
import { createHash } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import { createSimulatedOAuth } from "./railway-oauth-simulation";
import { COMMERCIAL_GRANT_STATUSES, DEVTEST_GRANT_STATUSES, readActiveDeployments, readDevtestWebSettings, readDevtestWebHistory, readWebOnlyHistory, type ConfigurationGrantStatus, type OAuthDiagnostic } from "./railway-oauth-transport";
import type { ViewerCredentialVault } from "./windows-credential-vault";
import { MigrationFailure, type DevtestConfigMigration, type SavedConfigurationObservation } from "./devtest-web-config-migration";

// The desktop child supplies its exchange and reader; test injections cannot create trusted reports.
// No function in this module reads or changes Railway CLI credentials.
const REDIRECT = "http://127.0.0.1:43187/oauth/callback";
const TOKEN_ENDPOINT = "https://backboard.railway.com/oauth/token";
const cleanCallbackAddress = 'history.replaceState(null, "", "/oauth/callback");';
const callbackScriptHash = createHash("sha256").update(cleanCallbackAddress).digest("base64");

function endCallback(res: ServerResponse, accepted: boolean) {
  const message = accepted ? "Railway authorization verified. Return to Update Manager." : "Railway authorization could not be verified. Check Update Manager.";
  res.writeHead(accepted ? 200 : 400, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; script-src 'sha256-" + callbackScriptHash + "'",
  });
  res.end("<!doctype html><meta charset=utf-8><title>Railway authorization</title><script>" + cleanCallbackAddress + "</script><p>" + message + "</p>");
}
type TokenExchange = (request: Readonly<{ endpoint: string; body: string }>) => Promise<unknown>;
type Session = { token: string; expiresAt: number };

export function createLocalOAuthSession(clientId: string, exchange: TokenExchange, clock: () => number = Date.now, reader = readActiveDeployments, sessionValid: () => boolean = () => true, settingsReader?: typeof readDevtestWebSettings, historyReader?: typeof readDevtestWebHistory, sharedHistoryReader?: typeof readWebOnlyHistory, configOnly?: { target?: 'commercial'; verifyGrant: (token: string) => Promise<ConfigurationGrantStatus>; migration?: (token: string, valid: () => boolean) => DevtestConfigMigration; readSavedConfiguration?: (token: string) => Promise<SavedConfigurationObservation> }, persistentViewer?: ViewerCredentialVault) {
  if (!/^rlwy_oaci_[A-Za-z0-9]+$/.test(clientId) || typeof exchange !== "function") throw new Error("INVALID_CONFIGURATION");
  if (configOnly && (typeof configOnly.verifyGrant !== "function" || !settingsReader && configOnly.target !== 'commercial')) throw new Error("INVALID_CONFIGURATION");
  if (configOnly && persistentViewer) throw new Error("INVALID_CONFIGURATION");
  let server: Server | undefined, session: Session | undefined, disposed = false, cancelPending: (() => void) | undefined, diagnostic: OAuthDiagnostic | null = null;
  let grantStatus: ConfigurationGrantStatus | null = null;
  let closing: Promise<void> = Promise.resolve();
  let expireTimer: ReturnType<typeof setTimeout> | undefined;
  let migration: { owner: Session; control: DevtestConfigMigration } | undefined;
  const clear = () => { session = undefined; migration = undefined; if (expireTimer) clearTimeout(expireTimer); expireTimer = undefined; };
  const ready = "viewer-v1:ready:", pending = "viewer-v1:pending";
  const validRefresh = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 8000 && /^[\x21-\x7e]+$/.test(value);
  let refreshTask: Promise<boolean> | undefined;
  const install = (token: string, expiresAt: number) => {
    clear(); session = { token, expiresAt };
    const ttl = expiresAt - clock(), delay = persistentViewer && ttl > 10000 ? Math.max(1000, ttl - Math.min(60000, Math.floor(ttl / 10))) : ttl;
    expireTimer = setTimeout(() => {
      if (!persistentViewer || clock() >= expiresAt) { clear(); return; }
      void refresh().then(ok => { if (!ok && session && !disposed) { const remaining = session.expiresAt - clock(); if (remaining <= 0) clear(); else { expireTimer = setTimeout(clear, remaining); expireTimer.unref(); } } });
    }, delay);
    expireTimer.unref();
  };
  const refresh = (): Promise<boolean> => {
    if (!persistentViewer || disposed || !sessionValid()) return Promise.resolve(false);
    if (refreshTask) return refreshTask;
    const work = persistentViewer.withLock(async () => {
      if (disposed || !sessionValid()) return false;
      const stored = await persistentViewer.load();
      if (!stored?.startsWith(ready)) return false;
      const credential = stored.slice(ready.length);
      if (!validRefresh(credential)) return false;
      // A lost response may mean Railway rotated the credential. Mark it spent
      // before sending so a restart never reuses a possibly rotated token.
      await persistentViewer.markPending(pending);
      if (disposed || !sessionValid()) return false;
      const requestedAt = clock(), body = new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, refresh_token: credential }).toString();
      const raw = await exchange(Object.freeze({ endpoint: TOKEN_ENDPOINT, body }));
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const r = raw as Record<string, unknown>, receivedAt = clock();
      if (typeof r.access_token !== "string" || r.access_token.length < 1 || r.access_token.length > 8192 || !/^[\x21-\x7e]+$/.test(r.access_token) || r.token_type !== "Bearer" || typeof r.scope !== "string" || r.scope.split(" ").sort().join(" ") !== "offline_access openid project:viewer" || !Number.isSafeInteger(r.expires_in) || (r.expires_in as number) < 1 || (r.expires_in as number) > 3600 || !validRefresh(r.refresh_token) || !Number.isSafeInteger(requestedAt) || receivedAt < requestedAt) return false;
      await persistentViewer.save(ready + r.refresh_token);
      const expiresAt = requestedAt + (r.expires_in as number) * 1000;
      if (disposed || !sessionValid() || clock() >= expiresAt) return false;
      install(r.access_token, expiresAt); diagnostic = null; return true;
    }).catch(() => false);
    refreshTask = work.finally(() => { refreshTask = undefined; });
    return refreshTask;
  };
  const verifyGrant = async (token: string) => {
    try {
      const result = await configOnly!.verifyGrant(token);
      const statuses:readonly string[]=configOnly!.target==='commercial'?COMMERCIAL_GRANT_STATUSES:DEVTEST_GRANT_STATUSES;
      grantStatus = statuses.includes(result) ? result : "INVALID_RESPONSE";
    } catch { grantStatus = "API_ERROR"; }
    if (grantStatus === (configOnly!.target==='commercial'?'COMMERCIAL_GRANTED':"DEVTEST_GRANTED")) return true;
    diagnostic = grantStatus === "INSUFFICIENT_PERMISSION" ? "PERMISSION_DENIED" : grantStatus === "TOKEN_UNAUTHENTICATED" ? "TOKEN_VALIDATION_FAILED" : grantStatus === "DEVTEST_NOT_GRANTED" || grantStatus === 'COMMERCIAL_NOT_GRANTED' ? "IDENTITY_MISMATCH" : grantStatus === "INVALID_RESPONSE" ? "INCOMPLETE_RESPONSE" : "GRAPHQL_FAILED";
    return false;
  };
  const close = async () => { disposed = true; clear(); const current = server; cancelPending?.(); current?.closeAllConnections(); await closing; };
  async function begin(): Promise<{ authorizationUrl: string; completed: Promise<boolean> }> {
    if (disposed || server || !sessionValid()) throw new Error("SESSION_UNAVAILABLE");
    clear(); diagnostic = null; grantStatus = null;
    const flow = createSimulatedOAuth(clock());
    const params = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope: configOnly ? "openid project:member" : persistentViewer ? "openid project:viewer offline_access" : "openid project:viewer", state: flow.request.state, code_challenge: flow.request.codeChallenge, code_challenge_method: "S256", ...(configOnly || persistentViewer ? { prompt: "consent" } : {}) });
    let resolveDone!: (value: boolean) => void;
    let settled = false;
    let callbackResponse: ServerResponse | undefined;
    const completed = new Promise<boolean>(resolve => { resolveDone = resolve; });
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true; cancelPending = undefined; clearTimeout(timer);
      if (callbackResponse && !callbackResponse.destroyed) endCallback(callbackResponse, value);
      callbackResponse = undefined;
      const current = server; server = undefined;
      closing = current?.listening ? new Promise<void>(resolve => current.close(() => resolve())) : Promise.resolve();
      void closing.then(() => resolveDone(value));
    };
    cancelPending = () => finish(false);
    const timer = setTimeout(() => { diagnostic = "CALLBACK_TIMED_OUT"; finish(false); }, 300_000);
    server = createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Security-Policy", "default-src 'none'");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Connection", "close");
      if (req.method !== "GET" || req.headers.host !== "127.0.0.1:43187" || typeof req.url !== "string" || !req.url.startsWith("/oauth/callback?")) { res.writeHead(400); res.end("Invalid request"); return; }
      if (callbackResponse || settled) { endCallback(res, false); return; }
      callbackResponse = res;
      if (!sessionValid()) { diagnostic = "CALLBACK_REJECTED"; finish(false); return; }
      let code: string | undefined, verifier: string | undefined;
      const valid = flow.complete("http://127.0.0.1:43187" + req.url, clock(), value => { code = value.code; verifier = value.verifier; return true; });
      if (!valid || !code || !verifier) { diagnostic = "CALLBACK_REJECTED"; finish(false); return; }
      const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }).toString();
      // Start the privileged token lifetime no later than the token request,
      // so network and grant-check latency cannot lengthen expires_in.
      const requestedAt = clock();
      const processResponse = async (raw: unknown) => {
        if (disposed || settled || !sessionValid()) { finish(false); return; }
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) { diagnostic = "TOKEN_VALIDATION_FAILED"; finish(false); return; }
        const r = raw as Record<string, unknown>;
        if (typeof r.access_token !== "string" || r.access_token.length < 1 || r.access_token.length > 8192) { diagnostic = "TOKEN_MISSING"; finish(false); return; }
        if (r.token_type !== "Bearer") { diagnostic = "TOKEN_TYPE_INVALID"; finish(false); return; }
        if (typeof r.scope !== "string" || r.scope.split(" ").sort().join(" ") !== (configOnly ? "openid project:member" : persistentViewer ? "offline_access openid project:viewer" : "openid project:viewer")) { diagnostic = "TOKEN_SCOPE_INVALID"; finish(false); return; }
        if (!Number.isSafeInteger(r.expires_in) || (r.expires_in as number) < 1 || (r.expires_in as number) > 3600) { diagnostic = "TOKEN_EXPIRATION_INVALID"; finish(false); return; }
        const receivedAt = clock();
        if ((configOnly || persistentViewer) && (!Number.isSafeInteger(requestedAt) || receivedAt < requestedAt)) { diagnostic = "TOKEN_EXPIRATION_INVALID"; finish(false); return; }
        const expiresAt = (configOnly || persistentViewer ? requestedAt : receivedAt) + Math.min((r.expires_in as number) * 1000, configOnly ? 600_000 : 3_600_000);
        if (configOnly && !await verifyGrant(r.access_token)) { finish(false); return; }
        if (persistentViewer) {
          if (!validRefresh(r.refresh_token) || !/^[\x21-\x7e]+$/.test(r.access_token)) { diagnostic = "TOKEN_VALIDATION_FAILED"; finish(false); return; }
          await persistentViewer.save(ready + r.refresh_token);
        }
        if (disposed || settled || !sessionValid() || clock() >= expiresAt) { finish(false); return; }
        install(r.access_token, expiresAt);
        finish(true);
      };
      const exchangeCode = async () => {
        if (persistentViewer) { await persistentViewer.markPending(pending); if (disposed || settled || !sessionValid()) { finish(false); return; } }
        const raw = await exchange(Object.freeze({ endpoint: TOKEN_ENDPOINT, body })); await processResponse(raw);
      };
      void Promise.resolve().then(() => persistentViewer ? persistentViewer.withLock(exchangeCode) : exchangeCode()).catch(() => { if (!disposed && !settled) diagnostic = "TOKEN_EXCHANGE_FAILED"; finish(false); });
    });
    try { await new Promise<void>((resolve, reject) => { server!.once("error", reject); server!.listen(43187, "127.0.0.1", () => { server!.removeListener("error", reject); resolve(); }); }); }
    catch { finish(false); throw new Error("CALLBACK_UNAVAILABLE"); }
    return { authorizationUrl: "https://backboard.railway.com/oauth/auth?" + params.toString(), completed };
  }
  const isAuthenticated = () => { if (!session || clock() >= session.expiresAt || disposed || !sessionValid()) { clear(); return false; } return true; };
  const migrate = async <T>(valid: () => boolean, action: (control: DevtestConfigMigration) => Promise<T>): Promise<T> => {
    if (!configOnly?.migration || !isAuthenticated() || !session || !valid()) throw new MigrationFailure("SESSION_REQUIRED");
    const current = session;
    if (!await verifyGrant(current.token)) { clear(); throw new MigrationFailure("SESSION_REQUIRED"); }
    const bound = () => session === current && isAuthenticated() && valid();
    if (!bound()) throw new MigrationFailure("SESSION_REQUIRED");
    if (!migration || migration.owner !== current) migration = { owner: current, control: configOnly.migration(current.token, bound) };
    return action(migration.control);
  };
  return Object.freeze({ begin, close, refresh, isAuthenticated,
    readClientConfiguration: async () => {
      if (configOnly || !isAuthenticated() || !session) return null;
      const current = session;
      const result = await readClientIphoneConfiguration(current.token);
      return session === current && isAuthenticated() ? result : null;
    }, expiresAt: () => isAuthenticated() ? session!.expiresAt : null, diagnostic: () => diagnostic, grantStatus: () => grantStatus,
    readSavedConfiguration: async () => {
      if (!configOnly || !isAuthenticated() || !session) return null;
      const current = session;
      if (!await verifyGrant(current.token)) { clear(); return null; }
      if (session !== current || !isAuthenticated() || !configOnly.readSavedConfiguration) return null;
      const result = await configOnly.readSavedConfiguration(current.token);
      return session === current && isAuthenticated() ? result : null;
    },
    inspectConfigMigration: (valid: () => boolean) => migrate(valid, c => c.inspect()),
    stageConfigMigration: (review: string, valid: () => boolean) => migrate(valid, c => c.stage(review)),
    saveConfigMigration: (review: string, valid: () => boolean) => migrate(valid, c => c.save(review)),
    readHistory: async (targetId: unknown = "development-test") => {
    if (configOnly || !isAuthenticated() || !session || (targetId === "development-test" ? !historyReader : !sharedHistoryReader)) return null;
    const current = session;
    try { const result = targetId === "development-test" ? await historyReader!(current.token) : await sharedHistoryReader!(current.token, targetId); return session === current && isAuthenticated() ? result : null; }
    catch { return null; }
  }, readSettings: async () => {
    if (!isAuthenticated() || !session || !settingsReader) return null;
    const current = session;
    try {
      if (configOnly && !await verifyGrant(current.token)) { clear(); return null; }
      if (session !== current || !isAuthenticated()) return null;
      const result = await settingsReader(current.token); return session === current && isAuthenticated() ? result : null;
    }
    catch { return null; }
  }, read: async (instanceId: unknown) => {
    const empty = { status: "UNKNOWN" as const, authorizedToDeploy: false as const, observedAt: null, services: { api: null, web: null } };
    if (configOnly || !isAuthenticated() || !session) return empty;
    const current = session;
    try { const result = await reader(current.token, instanceId); return session === current && isAuthenticated() ? result : empty; }
    catch { return empty; }
  } });
}
