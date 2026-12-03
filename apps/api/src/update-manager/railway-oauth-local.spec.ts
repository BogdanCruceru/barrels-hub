import { createServer, get } from "node:http";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalOAuthSession } from "./railway-oauth-local";
import type { DevtestGrantStatus } from "./railway-oauth-transport";
import { simulateDesktopOAuth } from "./desktop-oauth-mock";
import { readDesktopOAuthSimulation } from "./desktop-status-bridge";

const clientId = "rlwy_oaci_synthetic";
const callback = (path: string) => new Promise<number>((resolve, reject) => {
  get({ hostname: "127.0.0.1", port: 43187, path, agent: false, headers: { host: "127.0.0.1:43187" } }, res => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); }).on("error", reject);
});
afterEach(async () => {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => { probe.once("error", reject); probe.listen(43187, "127.0.0.1", resolve); });
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
});

describe("local OAuth callback with synthetic transport", () => {
  it("isolates the DevTest configuration scope, forces consent and expires it", async () => {
    let now=1_800_000_000_000;const grant=vi.fn(async()=>'DEVTEST_GRANTED' as const),reader=vi.fn(async()=>{throw Error('NOT_ALLOWED')}),settings=vi.fn(async()=>({status:'OBSERVED' as const,provenance:'UNVERIFIED' as const,observedAt:new Date().toISOString(),build:'UNKNOWN' as const,start:'UNKNOWN' as const,preDeploy:'UNKNOWN' as const,root:'UNKNOWN' as const,builder:'UNKNOWN' as const,dockerfile:'UNKNOWN' as const,dockerfileOverride:'UNKNOWN' as const,overrideDeploymentId:null,overrideDeploymentSha:null,configFile:'UNKNOWN' as const,supportedServiceSettings:'UNKNOWN' as const,supportedDeploymentId:null,supportedDeploymentSha:null,stagedChanges:'UNKNOWN' as const,effectiveDeploymentConfiguration:'UNKNOWN' as const,authorizedToDeploy:false as const}));
    const session=createLocalOAuthSession(clientId,async()=>({access_token:'synthetic-private',token_type:'Bearer',scope:'openid project:member',expires_in:3600}),()=>now,reader,()=>true,settings,undefined,undefined,{verifyGrant:grant});
    try {
      const flow=await session.begin(),auth=new URL(flow.authorizationUrl);expect(auth.searchParams.get('scope')).toBe('openid project:member');expect(auth.searchParams.get('prompt')).toBe('consent');expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);expect(await flow.completed).toBe(true);
      expect(await session.read('development-test')).toMatchObject({status:'UNKNOWN',authorizedToDeploy:false});expect(await session.readHistory()).toBeNull();expect(reader).not.toHaveBeenCalled();
      expect(await session.readSettings()).not.toBeNull();expect(session.grantStatus()).toBe('DEVTEST_GRANTED');expect(grant).toHaveBeenCalledTimes(2);expect(settings).toHaveBeenCalledOnce();expect(JSON.stringify(session)).not.toContain('synthetic-private');
      now+=120000;expect(session.isAuthenticated()).toBe(true);now+=480000;expect(session.isAuthenticated()).toBe(false);expect(await session.readSettings()).toBeNull();expect(grant).toHaveBeenCalledTimes(2);expect(settings).toHaveBeenCalledOnce();
    } finally {await session.close();}
  });
  it.each([90,600,3600])("caps a %s-second provider token without adding exchange latency", async providerSeconds => {
    let now=1_800_000_000_000;const started=now,settings=vi.fn(async()=>null as never);
    const session=createLocalOAuthSession(clientId,async()=>{now+=5000;return {access_token:'synthetic-private',token_type:'Bearer',scope:'openid project:member',expires_in:providerSeconds}},()=>now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:async()=>'DEVTEST_GRANTED'});
    try {
      const flow=await session.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);expect(await flow.completed).toBe(true);
      const expected=started+Math.min(providerSeconds*1000,600000);expect(session.expiresAt()).toBe(expected);now=expected-1;expect(session.isAuthenticated()).toBe(true);now=expected;expect(session.isAuthenticated()).toBe(false);expect(await session.readSettings()).toBeNull();expect(settings).not.toHaveBeenCalled();
    } finally {await session.close();}
  });
  it("rejects denied consent and a wrong-project configuration grant", async () => {
    const exchange=vi.fn(async()=>({access_token:'synthetic',token_type:'Bearer',scope:'openid project:member',expires_in:60})),settings=vi.fn(async()=>null as never),grant=vi.fn(async()=>'DEVTEST_NOT_GRANTED' as const);
    const denied=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:grant});
    try {const flow=await denied.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?error=access_denied&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);expect(await flow.completed).toBe(false);expect(exchange).not.toHaveBeenCalled();}
    finally {await denied.close();}
    const wrong=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:grant});
    try {const flow=await wrong.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);expect(await flow.completed).toBe(false);expect(wrong.isAuthenticated()).toBe(false);expect(wrong.grantStatus()).toBe('DEVTEST_NOT_GRANTED');expect(wrong.diagnostic()).toBe('IDENTITY_MISMATCH');expect(await wrong.readSettings()).toBeNull();expect(settings).not.toHaveBeenCalled();}
    finally {await wrong.close();}
  });
  it("drops the configuration session if the provider grant changes after consent", async () => {
    let granted=true;const grant=vi.fn(async()=>granted?'DEVTEST_GRANTED' as const:'DEVTEST_NOT_GRANTED' as const),settings=vi.fn(async()=>null as never);
    const session=createLocalOAuthSession(clientId,async()=>({access_token:'synthetic',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:grant});
    try {const flow=await session.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);expect(await flow.completed).toBe(true);granted=false;expect(await session.readSettings()).toBeNull();expect(session.isAuthenticated()).toBe(false);expect(settings).not.toHaveBeenCalled();}
    finally {await session.close();}
  });
  it.each([
    ['DEVTEST_NOT_GRANTED','IDENTITY_MISMATCH'],
    ['INSUFFICIENT_PERMISSION','PERMISSION_DENIED'], ['TOKEN_UNAUTHENTICATED','TOKEN_VALIDATION_FAILED'],
    ['API_ERROR','GRAPHQL_FAILED'], ['INVALID_RESPONSE','INCOMPLETE_RESPONSE'],
  ] as const)("rejects %s without creating a configuration session", async (status, diagnostic) => {
    const settings=vi.fn(async()=>null as never), session=createLocalOAuthSession(clientId,async()=>({access_token:'synthetic-private',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:async()=>status});
    try { const flow=await session.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);expect(await flow.completed).toBe(false);expect(session.isAuthenticated()).toBe(false);expect(session.grantStatus()).toBe(status);expect(session.diagnostic()).toBe(diagnostic);expect(await session.readSettings()).toBeNull();expect(settings).not.toHaveBeenCalled(); }
    finally { await session.close(); }
  });
  it("fails closed for an invalid injected grant result", async () => {
    const settings=vi.fn(async()=>null as never),session=createLocalOAuthSession(clientId,async()=>({access_token:'synthetic-private',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,undefined,()=>true,settings,undefined,undefined,{verifyGrant:async()=>true as unknown as DevtestGrantStatus});
    try {const flow=await session.begin(),auth=new URL(flow.authorizationUrl);expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);expect(await flow.completed).toBe(false);expect(session.grantStatus()).toBe('INVALID_RESPONSE');expect(settings).not.toHaveBeenCalled();}
    finally {await session.close();}
  });
  it("binds settings reads to the current session and discards a result after logout", async () => {
    let active = true, finish!: (value: any) => void;
    const fakeResult = { status: "OBSERVED" as const, provenance: "UNVERIFIED" as const, observedAt: new Date().toISOString(), build: "EXPECTED_WEB_BUILD" as const, start: "DEV_SERVER_SETTING" as const, preDeploy: "NONE" as const, root: "ROOT" as const, builder: "RAILPACK" as const, dockerfile: "UNSET" as const, dockerfileOverride: "UNKNOWN" as const, overrideDeploymentId: null, overrideDeploymentSha: null, configFile: "EXPECTED_SERVICE_FILE" as const, supportedServiceSettings: "UNKNOWN" as const, supportedDeploymentId: null, supportedDeploymentSha: null, stagedChanges: "UNKNOWN" as const, effectiveDeploymentConfiguration: "UNKNOWN" as const, authorizedToDeploy: false as const };
    const settings = vi.fn(async () => fakeResult).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic-private", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 }), Date.now, undefined, () => active, settings);
    try {
      expect(await session.readSettings()).toBeNull();
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(true);
      const pending = session.readSettings(); active = false; finish(fakeResult);
      expect(await pending).toBeNull(); expect(await session.readSettings()).toBeNull(); expect(settings).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(fakeResult)).not.toContain("synthetic-private");
    } finally { await session.close(); }
  });
  it("binds loopback and exchanges once without exposing token", async () => {
    let now = 1_800_000_000_000;
    const exchange = vi.fn(async (_request: Readonly<{ endpoint: string; body: string }>) => ({ access_token: "synthetic-private", token_type: "Bearer", scope: "openid project:viewer", expires_in: 2, refresh_token: "synthetic-private-refresh" }));
    const session = createLocalOAuthSession(clientId, exchange, () => now);
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(auth.searchParams.get("scope")).toBe("openid project:viewer");
      expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(true); expect(session.isAuthenticated()).toBe(true);
      const body = new URLSearchParams(exchange.mock.calls[0]![0].body);
      expect(body.get("client_secret")).toBeNull(); expect(body.get("code_verifier")).toBeTruthy(); expect(exchange).toHaveBeenCalledOnce();
      expect(JSON.stringify(session)).not.toContain("synthetic-private");
      now += 2000; expect(session.isAuthenticated()).toBe(false); expect(exchange).toHaveBeenCalledOnce();
      expect(await session.read("development-test")).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false, services: { api: null, web: null } });
    } finally { await session.close(); }
  });
  it("rejects a wrong issuer without token exchange", async () => {
    const exchange = vi.fn(async () => ({})), session = createLocalOAuthSession(clientId, exchange);
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fexample.invalid`)).toBe(400);
      expect(await flow.completed).toBe(false); expect(exchange).not.toHaveBeenCalled();
    } finally { await session.close(); }
  });
  it("stops pending authentication on close", async () => {
    const session = createLocalOAuthSession(clientId, async () => ({}));
    const flow = await session.begin(); await session.close(); expect(await flow.completed).toBe(false);
  });
  it("does not retain a token if closed during an exchange", async () => {
    let finishExchange!: (value: unknown) => void;
    const session = createLocalOAuthSession(clientId, () => new Promise(resolve => { finishExchange = resolve; }));
    const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
    try {
      const response = callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`).catch(() => 400);
      await vi.waitFor(() => expect(finishExchange).toBeTypeOf("function"));
      await session.close();
      expect(await response).toBe(400);
      finishExchange({ access_token: "synthetic", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
  it("does not let a duplicate callback interrupt an in-flight grant", async () => {
    let finishExchange!: (value: unknown) => void;
    const exchange = vi.fn(() => new Promise(resolve => { finishExchange = resolve; }));
    const session = createLocalOAuthSession(clientId, exchange);
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      const path = `/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`;
      const first = callback(path);
      await vi.waitFor(() => expect(exchange).toHaveBeenCalledOnce());
      expect(session.isAuthenticated()).toBe(false);
      expect(await callback(path)).toBe(400);
      finishExchange({ access_token: "synthetic-token", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
      expect(await first).toBe(200);
      expect(await flow.completed).toBe(true);
      expect(exchange).toHaveBeenCalledOnce();
    } finally { await session.close(); }
  });
  it("removes callback parameters from the browser address on accepted and refused consent", async () => {
    const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", chromiumSandbox: true, headless: true });
    try {
      const page = await browser.newPage();
      for (const granted of [true, false]) {
        const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic-token", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 }));
        try {
          const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
          const callback = new URL("http://127.0.0.1:43187/oauth/callback");
          callback.searchParams.set(granted ? "code" : "error", granted ? "synthetic-code" : "access_denied");
          callback.searchParams.set("state", auth.searchParams.get("state")!);
          callback.searchParams.set("iss", "https://backboard.railway.com");
          const response = await page.goto(callback.href);
          expect(response?.status()).toBe(granted ? 200 : 400);
          expect(await flow.completed).toBe(granted);
          expect(new URL(page.url()).search).toBe("");
          expect(await page.locator("body").innerText()).toContain(granted ? "authorization verified" : "could not be verified");
        } finally { await session.close(); }
      }
    } finally { await browser.close(); }
  }, 30_000);
  it("fails closed if the callback port is occupied", async () => {
    const first = createLocalOAuthSession(clientId, async () => ({}));
    const second = createLocalOAuthSession(clientId, async () => ({}));
    try { await first.begin(); await expect(second.begin()).rejects.toThrow("CALLBACK_UNAVAILABLE"); }
    finally { await first.close(); await second.close(); }
  });
  it.each([undefined, null, "synthetic-private-refresh"])("accepts a valid access response without retaining a refresh credential", async refresh => {
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60, refresh_token: refresh }));
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(true); expect(session.isAuthenticated()).toBe(true); expect(session.diagnostic()).toBeNull();
      expect(JSON.stringify(session)).not.toContain("synthetic-private-refresh");
    } finally { await session.close(); }
  });
  it.each(["openid", "openid project:viewer project:member"])("rejects a different token scope: %s", async scope => {
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic", token_type: "Bearer", scope, expires_in: 60 }));
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false); expect(session.diagnostic()).toBe("TOKEN_SCOPE_INVALID");
    } finally { await session.close(); }
  });
  it.each([
    ["TOKEN_MISSING", { access_token: "" }],
    ["TOKEN_MISSING", { access_token: "", token_type: "wrong", scope: "wrong", expires_in: 0, refresh_token: "synthetic" }],
    ["TOKEN_MISSING", { access_token: "a".repeat(8193) }],
    ["TOKEN_TYPE_INVALID", { token_type: "bearer" }],
    ["TOKEN_SCOPE_INVALID", { scope: undefined }],
    ["TOKEN_SCOPE_INVALID", { scope: "openid offline_access project:viewer", refresh_token: "synthetic-private-refresh" }],
    ["TOKEN_EXPIRATION_INVALID", { expires_in: 0 }],
    ["TOKEN_EXPIRATION_INVALID", { expires_in: 3601 }],
  ] as const)("reports %s without displaying response values", async (expected, override) => {
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic-private", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60, ...override }));
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false); expect(session.diagnostic()).toBe(expected);
      expect(JSON.stringify(session)).not.toContain("synthetic-private");
    } finally { await session.close(); }
  });
  it("reports token exchange failure without exposing the error", async () => {
    const session = createLocalOAuthSession(clientId, async () => { throw new Error("synthetic-sensitive-error"); });
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(400);
      expect(await flow.completed).toBe(false); expect(session.diagnostic()).toBe("TOKEN_EXCHANGE_FAILED");
      expect(JSON.stringify(session)).not.toContain("synthetic-sensitive-error");
    } finally { await session.close(); }
  });
});

describe("desktop OAuth hard gate", () => {
  it("uses synthetic exchange and GraphQL without external fetch", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    try {
      const result = await simulateDesktopOAuth("development-test");
      expect(result).toMatchObject({ status: "UNKNOWN", provenance: "SIMULATED_UNVERIFIED", authorizedToDeploy: false, liveOAuthEnabled: false, services: { api: "a".repeat(40), web: "b".repeat(40) } });
      expect(fetcher).not.toHaveBeenCalled(); expect(JSON.stringify(result)).not.toContain("synthetic-only");
    } finally { fetcher.mockRestore(); }
  });
  it("rejects unapproved targets and arbitrary operations", async () => {
    for (const request of [{ operation: "LIVE_OAUTH", instanceId: "development-test" }, { operation: "SIMULATE_OAUTH", instanceId: "unapproved" }, { operation: "SIMULATE_OAUTH", instanceId: "commercial", url: "https://example.invalid" }]) expect(await readDesktopOAuthSimulation(request)).toMatchObject({ status: "BLOCKED", liveOAuthEnabled: false, authorizedToDeploy: false });
  });
  it("routes the approved desktop operation to the synthetic flow", async () => {
    expect(await readDesktopOAuthSimulation({ operation: "SIMULATE_OAUTH", instanceId: "commercial" })).toMatchObject({ status: "UNKNOWN", provenance: "SIMULATED_UNVERIFIED", liveOAuthEnabled: false, authorizedToDeploy: false, services: { api: "a".repeat(40), web: "b".repeat(40) } });
  });
});
