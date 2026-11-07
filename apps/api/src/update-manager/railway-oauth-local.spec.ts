import { createServer, get } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalOAuthSession } from "./railway-oauth-local";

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
  it("binds loopback and exchanges once without exposing token", async () => {
    let now = 1_800_000_000_000;
    const exchange = vi.fn(async (_request: Readonly<{ endpoint: string; body: string }>) => ({ access_token: "synthetic-private", token_type: "Bearer", scope: "openid project:viewer", expires_in: 2 }));
    const session = createLocalOAuthSession(clientId, exchange, () => now);
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(auth.searchParams.get("scope")).toBe("openid project:viewer");
      expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(true); expect(session.isAuthenticated()).toBe(true);
      const body = new URLSearchParams(exchange.mock.calls[0]![0].body);
      expect(body.get("client_secret")).toBeNull(); expect(body.get("code_verifier")).toBeTruthy();
      expect(JSON.stringify(session)).not.toContain("synthetic-private");
      now += 2000; expect(session.isAuthenticated()).toBe(false);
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
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      await session.close();
      finishExchange({ access_token: "synthetic", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
  it("fails closed if the callback port is occupied", async () => {
    const first = createLocalOAuthSession(clientId, async () => ({}));
    const second = createLocalOAuthSession(clientId, async () => ({}));
    try { await first.begin(); await expect(second.begin()).rejects.toThrow("CALLBACK_UNAVAILABLE"); }
    finally { await first.close(); await second.close(); }
  });
  it("does not accept refresh tokens in a response", async () => {
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60, refresh_token: "synthetic" }));
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
  it.each(["openid", "openid project:viewer project:member"])("rejects a different token scope: %s", async scope => {
    const session = createLocalOAuthSession(clientId, async () => ({ access_token: "synthetic", token_type: "Bearer", scope, expires_in: 60 }));
    try {
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      expect(await callback(`/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);
      expect(await flow.completed).toBe(false); expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
});
