import { get, request } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { createLocalStatusServer, type BrowserOAuthHooks } from "./local-status-server";
import { MigrationFailure, inspectSavedDevtestConfiguration, type MigrationReview } from "./devtest-web-config-migration";

const review = (): MigrationReview => ({ state: "REVIEWED", action: "STAGE", reviewId: "1".repeat(64), expiresAt: Date.now() + 60000, patchId: "70c07655-366c-46ad-b305-0c5cee74bb99", settings: { rootDirectory: "/" }, authorizedToDeploy: false });
const callback = (url: string) => new Promise<void>((done, fail) => get(url, r => { r.resume(); r.on("end", done); }).on("error", fail));

describe("migration authentication boundary", () => {
  it("reuses member consent for a read-only check, rechecks revocation and never creates migration capabilities", async () => {
    let granted = true;
    const readSaved = vi.fn(async () => inspectSavedDevtestConfiguration(null)), migration = vi.fn();
    const session = createLocalOAuthSession("rlwy_oaci_synthetic", async () => ({ access_token: "synthetic-private-member", token_type: "Bearer", scope: "openid project:member", expires_in: 60 }), Date.now, undefined, () => true, async () => null as never, undefined, undefined, { verifyGrant: async () => granted ? "DEVTEST_GRANTED" : "DEVTEST_NOT_GRANTED", readSavedConfiguration: readSaved, migration });
    try {
      expect(await session.readSavedConfiguration()).toBeNull(); expect(readSaved).not.toHaveBeenCalled();
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      await callback(`http://127.0.0.1:43187/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`); expect(await flow.completed).toBe(true);
      expect(await session.readSavedConfiguration()).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false }); expect(readSaved).toHaveBeenCalledOnce();
      granted = false; expect(await session.readSavedConfiguration()).toBeNull(); expect(readSaved).toHaveBeenCalledOnce(); expect(migration).not.toHaveBeenCalled();
      expect(session.isAuthenticated()).toBe(false);
    } finally { await session.close(); }
  });
  it("reuses only member OAuth in memory and rechecks the grant, session expiry and logout", async () => {
    let grant = true, now = Date.now();
    const control = { inspect: vi.fn(async () => review()), stage: vi.fn(async () => review()), save: vi.fn(async () => { throw Error("NOT_USED"); }) };
    const factory = vi.fn((_token: string, valid: () => boolean) => { expect(valid()).toBe(true); return control; });
    const session = createLocalOAuthSession("rlwy_oaci_synthetic", async () => ({ access_token: "synthetic-member-private", token_type: "Bearer", scope: "openid project:member", expires_in: 60 }), () => now, undefined, () => true, async () => null as never, undefined, undefined, { verifyGrant: async () => grant ? "DEVTEST_GRANTED" : "DEVTEST_NOT_GRANTED", migration: factory });
    try {
      await expect(session.inspectConfigMigration(() => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" }); expect(factory).not.toHaveBeenCalled();
      const flow = await session.begin(), auth = new URL(flow.authorizationUrl);
      await callback(`http://127.0.0.1:43187/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`);
      expect(await flow.completed).toBe(true);
      await session.inspectConfigMigration(() => true); expect(factory).toHaveBeenCalledOnce(); expect(JSON.stringify(session)).not.toContain("synthetic-member-private");
      grant = false; await expect(session.stageConfigMigration("1".repeat(64), () => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" }); expect(control.stage).not.toHaveBeenCalled();
      expect(session.isAuthenticated()).toBe(false); now += 60001;
      await expect(session.inspectConfigMigration(() => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" });
      await session.close(); await expect(session.saveConfigMigration("1".repeat(64), () => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" });
    } finally { await session.close(); }
  });
  it("never creates mutation capabilities for a viewer session", async () => {
    const viewer = createLocalOAuthSession("rlwy_oaci_synthetic", async () => ({ access_token: "synthetic-viewer", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 }));
    try {
      const flow = await viewer.begin(), auth = new URL(flow.authorizationUrl);
      await callback(`http://127.0.0.1:43187/oauth/callback?code=synthetic&state=${auth.searchParams.get("state")}&iss=https%3A%2F%2Fbackboard.railway.com`); expect(await flow.completed).toBe(true);
      await expect(viewer.inspectConfigMigration(() => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" });
      await expect(viewer.stageConfigMigration("1".repeat(64), () => true)).rejects.toMatchObject({ code: "SESSION_REQUIRED" });
      expect(await viewer.readSavedConfiguration()).toBeNull();
    } finally { await viewer.close(); }
  });
});

describe("local migration HTTP surface", () => {
  it("requires operator authentication, same-origin empty POSTs and member state; blocks concurrency and leaks no raw errors", async () => {
    let connected = true;
    const inspect = vi.fn(async (_valid: () => boolean, _expires: number) => review()), stage = vi.fn(async () => review());
    const oauth: BrowserOAuthHooks = { begin: async () => "", close: () => { connected = false; }, state: () => "CONNECTED", devtestConfigState: () => connected ? "CONNECTED" : "DISCONNECTED", read: async () => null, inspectDevtestMigration: inspect, stageDevtestMigration: stage, saveDevtestMigration: async () => { throw Error("synthetic-private-provider-detail"); } };
    const forbiddenJournal = () => { throw Error("REAL_JOURNAL_FORBIDDEN"); };
    const server = createLocalStatusServer("synthetic-local-password-long", "synthetic-page", undefined, oauth, undefined, forbiddenJournal, forbiddenJournal);
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    const address = server.address(); if (!address || typeof address === "string") throw Error("NO_ADDRESS");
    const host = `127.0.0.1:${address.port}`, origin = `http://${host}`;
    const send = (path: string, method = "POST", extra: Record<string, string> = {}) => new Promise<{ code: number; body: string; cookie?: string }>((done, fail) => {
      const r = request({ hostname: "127.0.0.1", port: address.port, method, path, headers: { host, ...extra } }, res => { let body = ""; res.on("data", c => { body += c; }); res.on("end", () => done({ code: res.statusCode!, body, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] })); }); r.on("error", fail); r.end();
    });
    try {
      const path = "/oauth/devtest-config/migration/review", meta = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", origin, "x-update-manager-request": "1", "content-length": "0" };
      expect((await send(path, "POST", meta)).code).toBe(401);
      const login = await send("/", "GET", { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", authorization: "Basic " + Buffer.from("operator:synthetic-local-password-long").toString("base64") });
      const headers = { ...meta, cookie: login.cookie! };
      connected = true;
      expect((await send(path, "GET", headers)).code).toBe(404);
      expect((await send(path, "POST", { ...headers, origin: "https://attacker.invalid" })).code).toBe(403);
      expect((await send(path, "POST", { ...headers, "x-update-manager-request": "0" })).code).toBe(403);
      expect((await send(path + "?projectId=unexpected", "POST", headers)).code).toBe(405);
      expect((await send("/oauth/devtest-config/migration/stage", "POST", headers)).code).toBe(400);
      connected = false; expect((await send(path, "POST", headers)).code).toBe(403); connected = true;
      expect((await send(path, "POST", headers)).code).toBe(200); expect(inspect).toHaveBeenCalledOnce();
      let finish!: () => void; inspect.mockImplementationOnce(async () => { await new Promise<void>(r => { finish = r; }); return review(); });
      const pending = send(path, "POST", headers); await vi.waitFor(() => expect(inspect).toHaveBeenCalledTimes(2));
      expect((await send(path, "POST", headers)).code).toBe(409); finish(); expect((await pending).code).toBe(200);
      const result = await send("/oauth/devtest-config/migration/save?review=" + "1".repeat(64), "POST", headers);
      expect(result.body).toContain("PROVIDER_UNAVAILABLE"); expect(result.body).not.toContain("synthetic-private-provider-detail");
      const bound = inspect.mock.calls[0]![0]; await send("/logout", "POST", headers); expect(bound()).toBe(false);
      expect((await send(path, "POST", headers)).code).toBe(401); expect(stage).not.toHaveBeenCalled();
    } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  });
});
