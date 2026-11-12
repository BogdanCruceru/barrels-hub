import { createServer, get, request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";
import { createBrowserOAuth } from "./browser-oauth";
import { createLocalOAuthSession } from "./railway-oauth-local";
import type { DevtestGrantStatus } from "./railway-oauth-transport";

const pass = "synthetic-operator-password-123456";
const servers: ReturnType<typeof createLocalStatusServer>[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(servers.splice(0).map(s => new Promise<void>(done => s.close(() => done())))); });

describe("operator-bound browser OAuth", () => {
  it("enforces session, CSRF, expiry, concurrent flow and logout without leaking tokens", async () => {
    const exchange = vi.fn(async () => ({ access_token: "synthetic-secret-value", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 }));
    let railway: ReturnType<typeof createLocalOAuthSession> | undefined, configRailway: ReturnType<typeof createLocalOAuthSession> | undefined;
    const mockedReader = vi.fn(async () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: new Date().toISOString(), diagnostics: [], services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: { id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" } } }));
    const configSettings=vi.fn(async()=>({status:'OBSERVED' as const,provenance:'UNVERIFIED' as const,observedAt:new Date().toISOString(),build:'UNKNOWN' as const,start:'UNKNOWN' as const,preDeploy:'UNKNOWN' as const,root:'UNKNOWN' as const,builder:'UNKNOWN' as const,dockerfile:'UNKNOWN' as const,dockerfileOverride:'UNKNOWN' as const,overrideDeploymentId:null,overrideDeploymentSha:null,configFile:'UNKNOWN' as const,supportedServiceSettings:'UNKNOWN' as const,supportedDeploymentId:null,supportedDeploymentSha:null,stagedChanges:'UNKNOWN' as const,effectiveDeploymentConfiguration:'UNKNOWN' as const,authorizedToDeploy:false as const}));
    let grantStatus: DevtestGrantStatus = 'DEVTEST_GRANTED';
    const oauth = createBrowserOAuth(valid => railway = createLocalOAuthSession("rlwy_oaci_synthetic", exchange, Date.now, mockedReader, valid),valid => configRailway = createLocalOAuthSession("rlwy_oaci_synthetic", async()=>({access_token:'synthetic-config-secret',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,mockedReader,valid,configSettings,undefined,undefined,{verifyGrant:async()=>grantStatus}));
    const reader = vi.fn(async () => ({ instanceId: "development-test", status: "UNKNOWN" as const, authorizedToDeploy: false as const, source: "SIMULATED_UNVERIFIED" as const, observedAt: new Date().toISOString(), reasons: [], services: { api: { serviceId: "synthetic-api", active: null, latest: null }, web: { serviceId: "synthetic-web", active: null, latest: null } } }));
    const writeCredential=vi.fn(async()=>{throw Error('UNEXPECTED_WRITE_CREDENTIAL')});
    const server = createLocalStatusServer(pass, "synthetic page", reader, oauth, undefined, undefined, undefined, writeCredential); servers.push(server);
    const output = vi.spyOn(console, "log"); const errors = vi.spyOn(console, "error");
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    const address = server.address(); if (!address || typeof address === "string") throw Error("NO_ADDRESS");
    const host = `127.0.0.1:${address.port}`, origin = `http://${host}`;
    const send = (path: string, method: string, headers: Record<string,string>) => new Promise<{ status: number; body: string; cookie: string }>((done, fail) => {
      const req = request({ hostname: "127.0.0.1", port: address.port, path, method, headers: { host, ...headers } }, res => { let body = ""; res.setEncoding("utf8"); res.on("data", c => body += c); res.on("end", () => done({ status: res.statusCode ?? 0, body, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "" })); }); req.on("error", fail); req.end();
    });
    const nav = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
    const same = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", origin, "x-update-manager-request": "1", "content-length": "0" };
    const login = () => send("/", "GET", { ...nav, authorization: "Basic " + Buffer.from("operator:" + pass).toString("base64") });
    expect((await send("/oauth/start", "POST", same)).status).toBe(401);
    expect((await send('/oauth/devtest-config/status','GET',same)).status).toBe(401);
    const cookie = (await login()).cookie;
    const fetchHeaders = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie };
    expect(JSON.parse((await send("/oauth/status", "GET", fetchHeaders)).body)).toMatchObject({ state: "DISCONNECTED", authorizedToDeploy: false });
    expect((await send("/oauth/start", "POST", { ...same, cookie, origin: "https://attacker.invalid" })).status).toBe(403);
    expect((await send("/oauth/start", "POST", { ...same, cookie, "sec-fetch-site": "cross-site" })).status).toBe(403);
    const started = await send("/oauth/start", "POST", { ...same, cookie }); expect(started.status).toBe(200);
    expect(JSON.parse((await send("/oauth/status", "GET", fetchHeaders)).body)).toMatchObject({ state: "PENDING", authorizedToDeploy: false });
    const auth = new URL(JSON.parse(started.body).authorizationUrl); expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    expect((await send("/oauth/start", "POST", { ...same, cookie })).status).toBe(503);
    const cb = `/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`;
    const callback = await new Promise<string>((done, fail) => get({ hostname: "127.0.0.1", port: 43187, path: cb, agent: false, headers: { host: "127.0.0.1:43187" } }, res => { let text = ""; res.on("data", c => text += c); res.on("end", () => done(text)); }).on("error", fail));
    expect(callback).not.toContain("synthetic-secret-value"); expect(started.body).not.toContain("synthetic-secret-value");
    await vi.waitFor(() => expect(railway?.isAuthenticated()).toBe(true)); expect(exchange).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect(JSON.parse((await send("/oauth/status", "GET", fetchHeaders)).body)).toMatchObject({ state: "CONNECTED", authorizedToDeploy: false }));
    const live = await send("/live-status/development-test", "GET", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie });
    expect(live.status).toBe(200); expect(JSON.parse(live.body)).toMatchObject({ provenance: "UNVERIFIED", status: "UNKNOWN", authorizedToDeploy: false, services: { api: null, web: null } }); expect(mockedReader).toHaveBeenCalledOnce();
    expect(live.body).not.toContain("synthetic-secret-value");
    expect((await send('/oauth/devtest-config/check','GET',fetchHeaders)).status).toBe(403);
    expect((await send('/oauth/devtest-config/start','POST',{...same,cookie,origin:'https://attacker.invalid'})).status).toBe(403);
    const configStart=await send('/oauth/devtest-config/start','POST',{...same,cookie});expect(configStart.status).toBe(200);
    const configUrl=new URL(JSON.parse(configStart.body).authorizationUrl);expect(configUrl.searchParams.get('scope')).toBe('openid project:member');expect(configUrl.searchParams.get('prompt')).toBe('consent');
    await new Promise<void>((done,fail)=>get({hostname:'127.0.0.1',port:43187,path:`/oauth/callback?code=synthetic&state=${configUrl.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`,agent:false,headers:{host:'127.0.0.1:43187'}},res=>{res.resume();res.on('end',done)}).on('error',fail));
    await vi.waitFor(()=>expect(configRailway?.isAuthenticated()).toBe(true));
    await vi.waitFor(async()=>expect(JSON.parse((await send('/oauth/devtest-config/status','GET',fetchHeaders)).body)).toMatchObject({state:'CONNECTED',diagnostic:'DEVTEST_GRANTED',authorizedToDeploy:false}));
    for(const path of ['/oauth/devtest-config/check?projectId=11111111-1111-4111-8111-111111111111','/oauth/devtest-config/check?serviceId=11111111-1111-4111-8111-111111111111'])expect((await send(path,'GET',fetchHeaders)).status).toBe(404);
    expect(configSettings).not.toHaveBeenCalled();
    const configCheck=await send('/oauth/devtest-config/check','GET',fetchHeaders);expect(JSON.parse(configCheck.body)).toEqual({status:'UNKNOWN',observedAt:null,expiresAt:null,reviewExpiresAt:null,diagnostic:null,authorizedToDeploy:false});expect(configCheck.body).not.toContain('synthetic-config-secret');
    for(const path of ['/web-only-install','/devtest-web-install'])expect((await send(path,'POST',{...same,cookie})).status).toBe(403);expect(writeCredential).not.toHaveBeenCalled();
    expect((await send('/oauth/devtest-config/status','GET',{...fetchHeaders,origin:'https://attacker.invalid'})).status).toBe(403);
    grantStatus='DEVTEST_NOT_GRANTED';expect((await send('/oauth/devtest-config/check','GET',fetchHeaders)).status).toBe(403);
    const grantFailure=await send('/oauth/devtest-config/status','GET',fetchHeaders);expect(JSON.parse(grantFailure.body)).toMatchObject({state:'FAILED',diagnostic:'DEVTEST_NOT_GRANTED',authorizedToDeploy:false});expect(grantFailure.body).not.toContain('synthetic-config-secret');expect(oauth.state()).toBe('CONNECTED');
    const originalDiagnostic=oauth.devtestConfigDiagnostic;oauth.devtestConfigDiagnostic=()=>('synthetic-private-diagnostic' as DevtestGrantStatus);
    const sanitized=await send('/oauth/devtest-config/status','GET',fetchHeaders);expect(JSON.parse(sanitized.body).diagnostic).toBeNull();expect(sanitized.body).not.toContain('synthetic-private-diagnostic');oauth.devtestConfigDiagnostic=originalDiagnostic;
    expect((await send('/oauth/devtest-config/check','POST',{...same,cookie})).status).toBe(405);
    expect((await send("/live-status/not-approved", "GET", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie })).status).toBe(404);
    const status = await send("/status/development-test", "GET", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie });
    expect(status.status).toBe(200); expect(JSON.parse(status.body)).toMatchObject({ source: "SIMULATED_UNVERIFIED", authorizedToDeploy: false });
    expect(status.body).not.toContain("synthetic-secret-value"); expect(status.body).not.toContain(cookie); expect(reader).toHaveBeenCalledOnce();
    expect((await send("/logout", "POST", { ...same, cookie })).status).toBe(200);
    expect((await send("/oauth/status", "GET", fetchHeaders)).status).toBe(401);
    expect((await send("/live-status/development-test", "GET", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie })).status).toBe(401);
    expect(railway?.isAuthenticated()).toBe(false);
    expect(configRailway?.isAuthenticated()).toBe(false);
    expect((await send("/oauth/start", "POST", { ...same, cookie })).status).toBe(401);
    const next = (await login()).cookie; const now = Date.now(); vi.spyOn(Date, "now").mockReturnValue(now + 900001);
    expect((await send("/oauth/start", "POST", { ...same, cookie: next })).status).toBe(401);
    const logs = JSON.stringify([output.mock.calls, errors.mock.calls]);
    for (const value of [pass, cookie, "synthetic-secret-value", "synthetic-config-secret", "code=synthetic"]) expect(logs).not.toContain(value);
  });
  it("does not exchange a callback after its owner becomes invalid", async () => {
    let valid = true; const exchange = vi.fn(async () => ({}));
    const session = createLocalOAuthSession("rlwy_oaci_synthetic", exchange, Date.now, undefined, () => valid);
    try { const flow = await session.begin(); const auth = new URL(flow.authorizationUrl); valid = false;
      const status = await new Promise<number>((done, fail) => get({ hostname: "127.0.0.1", port: 43187, path: `/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`, agent: false, headers: { host: "127.0.0.1:43187" } }, r => { r.resume(); r.on("end", () => done(r.statusCode ?? 0)); }).on("error", fail));
      expect(status).toBe(400); expect(await flow.completed).toBe(false); expect(exchange).not.toHaveBeenCalled();
    } finally { await session.close(); }
    const probe = createServer(); await new Promise<void>((done, fail) => { probe.once("error", fail); probe.listen(43187, "127.0.0.1", done); }); await new Promise<void>(done => probe.close(() => done()));
  });
  it("discards the token if the operator session changes during exchange", async () => {
    let valid = true; let complete!: (v: unknown) => void;
    const exchange = vi.fn(() => new Promise<unknown>(resolve => { complete = resolve; }));
    const session = createLocalOAuthSession("rlwy_oaci_synthetic", exchange, Date.now, undefined, () => valid);
    try {
      const flow = await session.begin(); const auth = new URL(flow.authorizationUrl);
      await new Promise<void>((done, fail) => get({ hostname: "127.0.0.1", port: 43187, path: `/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`, agent: false, headers: { host: "127.0.0.1:43187" } }, r => { r.resume(); r.on("end", done); }).on("error", fail));
      await vi.waitFor(() => expect(exchange).toHaveBeenCalledOnce()); valid = false;
      complete({ access_token: "synthetic-secret-value", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
});
