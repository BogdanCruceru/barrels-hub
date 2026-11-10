import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";
const pass = "synthetic-passphrase-123456789";
const navigate = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const same = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const data = { instanceId: "development-test", status: "UNKNOWN" as const, authorizedToDeploy: false as const, source: "RAILWAY_CLI_LOCAL" as const, observedAt: "2026-01-01T00:00:00.000Z", reasons: [] as string[], services: { api: { serviceId: "api-id", active: null, latest: { id: "api-deployment", state: "SUCCESS", createdAt: "2026-01-01T00:00:00.000Z", sha: "a".repeat(40) } }, web: { serviceId: "web-id", active: null, latest: null } } };
const servers: ReturnType<typeof createLocalStatusServer>[] = [];
async function setup(reader = vi.fn(async () => data)) {
  const server = createLocalStatusServer(pass, "<html>demo</html>", reader); servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("no address");
  const port = address.port, host = `127.0.0.1:${port}`;
  async function get(path: string, headers: Record<string, string> = {}, method = "GET") {
    return new Promise<{ status: number; body: string; headers: import("node:http").IncomingHttpHeaders }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, method, headers: { host, ...headers } }, res => { let body = ""; res.setEncoding("utf8"); res.on("data", c => { body += c; }); res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers })); }); req.on("error", reject); req.end();
    });
  }
  const auth = "Basic " + Buffer.from("operator:" + pass).toString("base64");
  async function login() { const res = await get("/", { ...navigate, authorization: auth }); return res.headers["set-cookie"]?.[0]?.split(";")[0] ?? ""; }
  return { get, login, reader, host, auth };
}
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve())))); });
describe("loopback local status server", () => {
  it("restricts Web-only previews to the authenticated session and fixed target", async () => {
    const s = await setup(), url = "/web-only-preview?target=client-production&source=" + "a".repeat(40) + "&candidate=" + "b".repeat(40);
    expect((await s.get(url, same)).status).toBe(401);
    const cookie = await s.login(), response = await s.get(url, { ...same, cookie });
    expect(JSON.parse(response.body)).toMatchObject({ verdict: "BLOCKED", authorizedToDeploy: false, targetCandidateProvenance: "LOCAL_UNVERIFIED", railway: {provenance:"UNKNOWN"}, services: { api: { action: "UNCHANGED" }, web: { action: "PROPOSED_ONLY" } } });
    expect((await s.get(url, { ...same, cookie, origin: "https://evil.test" })).status).toBe(403);
    expect((await s.get(url.replace("client-production", "wrong-target"), { ...same, cookie })).status).toBe(404);
    expect((await s.get(url + "&service=other", { ...same, cookie })).status).toBe(404);
    expect(s.reader).not.toHaveBeenCalled();
  });
  it("exposes only authenticated simulated workflow and never grants approval", async () => {
    const s = await setup(), url = "/devtest-workflow?candidate=" + "a".repeat(40) + "&scenario=success&intent=1";
    expect((await s.get(url, same)).status).toBe(401); const cookie = await s.login();
    const response = await s.get(url, { ...same, cookie }), data = JSON.parse(response.body);
    expect(data).toMatchObject({ verdict: "BLOCKED", mode: "SIMULATED_UNVERIFIED", authorizedToDeploy: false, approval: { intent: "DECLARED_SIMULATED_INTENT", authorizedToDeploy: false } });
    expect((await s.get(url, { ...same, cookie, origin: "https://evil.test" })).status).toBe(403);
    expect((await s.get(url.replace("intent=1", "intent=true"), { ...same, cookie })).status).toBe(404);
  });
  it("serves only unverified DevTest recovery gates to an authenticated session", async () => {
    const s = await setup(), url = "/devtest-recovery?candidate=" + "a".repeat(40);
    expect((await s.get(url, same)).status).toBe(401);
    const cookie = await s.login(), response = await s.get(url, { ...same, cookie }), data = JSON.parse(response.body);
    expect(response.status).toBe(200); expect(data).toMatchObject({ targetId: "development-test", candidateSha: "a".repeat(40), provenance: "UNVERIFIED", authorizedToDeploy: false, verdict: "BLOCKED" });
    expect(data.checks.map((c: {id:string}) => c.id)).toEqual(["backup_coverage", "backup_integrity", "object_storage", "restore_test", "schema_compatibility", "web_configuration", "recovery_and_rollback", "health_verification"]);
    expect((await s.get(url, { ...same, cookie, origin: "https://evil.test" })).status).toBe(403);
    expect((await s.get("/devtest-recovery?candidate=bad", { ...same, cookie })).status).toBe(404);
  });
  it("restricts simulated execution to the authenticated session and rejects malformed inputs", async () => {
    const s = await setup(), url = "/devtest-simulation?sha=" + "a".repeat(40) + "&scenario=success";
    expect((await s.get(url, same)).status).toBe(401);
    const cookie = await s.login(); const response = await s.get(url, { ...same, cookie });
    const result = JSON.parse(response.body); expect(response.status).toBe(200); expect(result.provenance).toBe("SIMULATED_UNVERIFIED"); expect(result.authorizedToDeploy).toBe(false); expect(result.outcomes.web).toBe("SIMULATED_SUCCESS");
    expect((await s.get("/devtest-simulation?sha=bad&scenario=success", { ...same, cookie })).status).toBe(404);
    expect((await s.get(url, { ...same, cookie, origin: "https://evil.test" })).status).toBe(403);
  });
  it("requires operator auth and keeps credentials outside page and URL", async () => {
    const s = await setup(); const denied = await s.get("/", navigate); expect(denied.status).toBe(401);
    const page = await s.get("/", { ...navigate, authorization: s.auth }); expect(page.status).toBe(200); expect(page.body).not.toContain(pass); expect(page.headers["set-cookie"]?.[0]).toContain("HttpOnly"); expect(page.headers["cache-control"]).toBe("no-store");
    const noCookie = await s.get("/status/development-test", same); expect(noCookie.status).toBe(401); expect(s.reader).not.toHaveBeenCalled();
  });
  it("returns sanitized API and Web separately with active unknown", async () => {
    const s = await setup(), cookie = await s.login(), res = await s.get("/status/development-test", { ...same, cookie }); const json = JSON.parse(res.body);
    expect(res.status).toBe(200); expect(json.authorizedToDeploy).toBe(false); expect(json.services.api.active).toBeNull(); expect(json.services.api.latest.id).toBe("api-deployment"); expect(json.services.web.latest).toBeNull(); expect(s.reader).toHaveBeenCalledWith({ instanceId: "development-test" }); expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
  it("blocks invalid Host, DNS rebinding, Origin, cross-site and methods", async () => {
    const s = await setup(), cookie = await s.login();
    expect((await s.get("/status/development-test", { ...same, cookie, host: "evil.test" })).body).toBe("HOST_OR_PEER_INVALID");
    expect((await s.get("/status/development-test", { ...same, cookie, origin: "https://evil.test" })).body).toBe("ORIGIN_INVALID");
    expect((await s.get("/status/development-test", { ...same, cookie, "sec-fetch-site": "cross-site" })).body).toBe("FETCH_METADATA_INVALID");
    expect((await s.get("/status/development-test", { ...same, cookie }, "POST")).status).toBe(405);
    expect((await s.get("/status/unknown", { ...same, cookie })).status).toBe(404); expect(s.reader).not.toHaveBeenCalled();
  });
  it("reports navigation metadata and rate limit without echoing credentials", async () => {
    const s = await setup(); const reload = await s.get("/", { ...navigate, "sec-fetch-site": "same-origin" });
    expect(reload.status).toBe(403); expect(reload.body).toBe("NAVIGATION_METADATA_INVALID");
    for (let i = 0; i < 5; i++) { const res = await s.get("/", { ...navigate, authorization: "Basic c3ludGhldGlj" }); expect(res.status).toBe(401); expect(res.body).toBe("LOGIN_REQUIRED_OR_INVALID"); }
    const blocked = await s.get("/", { ...navigate, authorization: s.auth }); expect(blocked.status).toBe(403); expect(blocked.body).toBe("LOGIN_RATE_LIMITED"); expect(blocked.body).not.toContain(pass);
  });
  it("sends only allowlisted diagnostic codes through an authorized session", async () => {
    const s = await setup(vi.fn(async () => ({ ...data, reasons: ["IDENTITY_CLI_TIMEOUT", "API_JSON_INVALID", "synthetic-secret", "IDENTITY_CLI_TIMEOUT synthetic-secret"] }))), cookie = await s.login();
    const res = await s.get("/status/development-test", { ...same, cookie }); const json = JSON.parse(res.body);
    expect(json.diagnostics).toEqual(["IDENTITY_CLI_TIMEOUT", "API_JSON_INVALID"]); expect(res.body).not.toContain("synthetic-secret");
    expect((await s.get("/status/development-test", { ...same, cookie, origin: "https://evil.test" })).status).toBe(403);
  });
  it("returns sanitized unknown when reader fails or times out", async () => {
    const s = await setup(vi.fn(async () => { throw new Error("synthetic-secret"); })), cookie = await s.login(), res = await s.get("/status/development-test", { ...same, cookie });
    expect(res.status).toBe(503); expect(res.body).toContain("UNKNOWN"); expect(res.body).not.toContain("synthetic-secret");
  });
});
