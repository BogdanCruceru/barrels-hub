import { request } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";

const servers: ReturnType<typeof createLocalStatusServer>[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(servers.splice(0).map(s => new Promise<void>(resolve => s.close(() => resolve())))); });
async function setup(credential = "0123", strong = false) {
  const server = createLocalStatusServer(credential, "synthetic", undefined, { begin: async () => "", close: () => {}, state: () => "DISCONNECTED", read: async () => ({}) }, { expiresAt: Date.now() + 120000, ...(strong ? { strong: true as const } : {}) }); servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const a = server.address(); if (!a || typeof a === "string") throw Error("bad address");
  const host = `127.0.0.1:${a.port}`;
  const req = (authorization = "", cookie = "", method = "GET", url = "/") => new Promise<{status: number; cookie: string; body: string}>(resolve => {
    const headers: Record<string,string> = { host, "sec-fetch-site": url === "/" ? "none" : "same-origin", "sec-fetch-mode": url === "/" ? "navigate" : "cors", "sec-fetch-dest": url === "/" ? "document" : "empty" };
    if (authorization) headers.authorization = "Basic " + Buffer.from(`operator:${authorization}`).toString("base64");
    if (cookie) headers.cookie = cookie;
    if (method === "POST") Object.assign(headers, { origin: `http://${host}`, "x-update-manager-request": "1", "content-length": "0" });
    const r = request({host:"127.0.0.1",port:a.port,path:url,method,headers}, res => { let body=""; res.on("data",c=>body+=c); res.on("end",()=>resolve({status:res.statusCode!,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "",body})); }); r.end();
  }); return { req };
}
it("accepts the PIN once, permits the session, and rejects reuse after logout", async () => {
  const {req} = await setup(); expect((await req("9999")).status).toBe(401);
  const login = await req("0123"); expect(login.status).toBe(200); expect(login.cookie).toContain("um_session=");
  expect((await req("0123", login.cookie)).status).toBe(200);
  expect((await req("0123")).body).toBe("PIN_EXPIRED");
  expect((await req("", login.cookie, "POST", "/logout")).status).toBe(200);
  expect((await req("0123")).body).toBe("PIN_EXPIRED");
});
it("locks failed attempts across connections and expires PIN", async () => {
  let now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now);
  const {req} = await setup(); for (let i=0;i<5;i++) expect((await req("9999")).status).toBe(401);
  expect((await req("0123")).body).toBe("LOGIN_RATE_LIMITED");
  now += 60001; expect((await req("0123")).status).toBe(200);
  now += 120001; expect((await req("0123")).body).toBe("PIN_EXPIRED");
});
it("rejects an unused expired PIN and permits a fresh process", async () => {
  let now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now);
  const first = await setup(); now += 120001; expect((await first.req("0123")).body).toBe("PIN_EXPIRED");
  const next = await setup(); expect((await next.req("0123")).status).toBe(200);
});
it("expires the authenticated session without reusing the consumed PIN", async () => {
  let now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now);
  const {req} = await setup(); const login = await req("0123"); expect(login.status).toBe(200);
  now += 900001; expect((await req("0123", login.cookie)).body).toBe("PIN_EXPIRED");
});
it("accepts a high-entropy graphical credential once and revokes it on logout", async () => {
  const credential = "A".repeat(43), { req } = await setup(credential, true);
  const login = await req(credential); expect(login.status).toBe(200);
  expect(login.body).not.toContain(credential); expect(login.cookie).not.toContain(credential);
  expect((await req("", login.cookie, "POST", "/logout")).status).toBe(200);
  expect((await req(credential)).body).toBe("PIN_EXPIRED");
  expect((await req("", login.cookie, "GET", "/devtest-pending")).status).toBe(401);
});
it("rejects a weak or malformed graphical credential", () => {
  for (const value of ["0123", "A".repeat(42), "A".repeat(42) + "+"]) {
    expect(() => createLocalStatusServer(value, "synthetic", undefined, undefined, { expiresAt: Date.now() + 60000, strong: true })).toThrow("PASSPHRASE_LENGTH_INVALID");
  }
});
