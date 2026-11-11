import { request } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestDevtestApplicationSession, requestDevtestProjectToken, startBrowserDashboard } from "./browser-dashboard";
const pass = "synthetic-operator-password-123456";
const nav = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const same = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const servers: Awaited<ReturnType<typeof startBrowserDashboard>>[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(servers.splice(0).map(s => new Promise<void>(resolve => s.close(() => resolve())))); });

describe("isolated browser dashboard", () => {
  it("accepts a synthetic project credential without echoing or persisting it", async () => {
    const input = new PassThrough() as unknown as NodeJS.ReadStream, output = new PassThrough() as unknown as NodeJS.WriteStream;
    Object.defineProperty(input, "isTTY", { value: true }); Object.defineProperty(output, "isTTY", { value: true }); Object.defineProperty(input, "isRaw", { value: false });
    input.setRawMode = vi.fn(() => input); let displayed = ""; output.on("data", chunk => { displayed += chunk.toString(); });
    const pending = requestDevtestProjectToken(input, output); input.write("synthetic-project-token\r");
    expect(await pending).toBe("synthetic-project-token"); expect(displayed).not.toContain("synthetic-project-token"); expect(input.setRawMode).toHaveBeenCalledWith(true); expect(input.setRawMode).toHaveBeenCalledWith(false);
  });
  it("fails closed when the terminal is unavailable or input is cancelled", async () => {
    const input = new PassThrough() as unknown as NodeJS.ReadStream, output = new PassThrough() as unknown as NodeJS.WriteStream;
    await expect(requestDevtestProjectToken(input, output)).rejects.toThrow("TERMINAL_UNAVAILABLE");
    Object.defineProperty(input, "isTTY", { value: true }); Object.defineProperty(output, "isTTY", { value: true }); Object.defineProperty(input, "isRaw", { value: false }); input.setRawMode = vi.fn(() => input);
    const pending = requestDevtestProjectToken(input, output); input.write("\u001b"); await expect(pending).rejects.toThrow("CREDENTIAL_CANCELLED");
    input.setRawMode = vi.fn(() => { throw Error("synthetic-private-terminal-error"); });
    await expect(requestDevtestProjectToken(input, output)).rejects.toThrow("TERMINAL_UNAVAILABLE");
  });
  it("cleans up a private prompt if its request is aborted or times out", async () => {
    const stream = () => { const input = new PassThrough() as unknown as NodeJS.ReadStream, output = new PassThrough() as unknown as NodeJS.WriteStream; Object.defineProperty(input, "isTTY", { value: true }); Object.defineProperty(output, "isTTY", { value: true }); Object.defineProperty(input, "isRaw", { value: false }); input.setRawMode = vi.fn(() => input); return { input, output }; };
    const first = stream(), controller = new AbortController(); let displayed = ""; first.output.on("data", chunk => { displayed += chunk.toString(); });
    const aborted = requestDevtestProjectToken(first.input, first.output, controller.signal); first.input.write("synthetic-private-part"); controller.abort();
    await expect(aborted).rejects.toThrow("CREDENTIAL_CANCELLED"); expect(displayed).not.toContain("synthetic-private-part"); expect(first.input.setRawMode).toHaveBeenLastCalledWith(false); expect(first.input.listenerCount("data")).toBe(0);
    vi.useFakeTimers();
    try { const next = stream(), pending = requestDevtestProjectToken(next.input, next.output); const rejected = expect(pending).rejects.toThrow("CREDENTIAL_TIMEOUT"); await vi.advanceTimersByTimeAsync(120_000); await rejected; expect(next.input.setRawMode).toHaveBeenLastCalledWith(false); expect(next.input.listenerCount("data")).toBe(0); }
    finally { vi.useRealTimers(); }
  });
  it("reads an existing synthetic application session without echo and rejects conflicting identities", async () => {
    const stream = () => { const input = new PassThrough() as unknown as NodeJS.ReadStream, output = new PassThrough() as unknown as NodeJS.WriteStream; Object.defineProperty(input, "isTTY", { value: true }); Object.defineProperty(output, "isTTY", { value: true }); Object.defineProperty(input, "isRaw", { value: false }); input.setRawMode = vi.fn(() => input); return { input, output }; };
    const userId="11111111-1111-1111-1111-111111111111", token=`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({userId})).toString("base64url")}.c2ln`;
    const first=stream();let displayed="";first.output.on("data",chunk=>{displayed+=chunk.toString()});
    const pending=requestDevtestApplicationSession(first.input,first.output);first.input.write(token+"\r");
    expect(await pending).toEqual({token,userId});expect(displayed).not.toContain(token);expect(displayed).not.toContain(userId);
    const next=stream(),bad=`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({userId,sub:"22222222-2222-2222-2222-222222222222"})).toString("base64url")}.c2ln`;
    const invalid=requestDevtestApplicationSession(next.input,next.output);next.input.write(bad+"\r");await expect(invalid).rejects.toThrow("APPLICATION_SESSION_UNAVAILABLE");
  });
  it("binds loopback, authenticates and serves only synthetic data", async () => {
    const html=readFileSync(resolve("../../tools/update-manager-browser/index.html"),"utf8");
    const server = await startBrowserDashboard(pass, html); servers.push(server);
    const address = server.address(); if (!address || typeof address === "string") throw new Error("no address");
    expect(address.address).toBe("127.0.0.1");
    const host = `127.0.0.1:${address.port}`;
    const get = (path: string, headers: Record<string,string> = {}, method = "GET") => new Promise<{status:number;body:string;cookie:string;headers:import("node:http").IncomingHttpHeaders}>((ok,fail) => {
      const req=request({hostname:"127.0.0.1",port:address.port,path,method,headers:{host,...headers}},res=>{let body="";res.setEncoding("utf8");res.on("data",c=>body+=c);res.on("end",()=>ok({status:res.statusCode??0,body,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0]??"",headers:res.headers}));});req.on("error",fail);req.end();
    });
    expect((await get("/", nav)).status).toBe(401);
    expect((await get("/status/development-test", same)).status).toBe(401);
    expect((await get("/github-candidate", same)).status).toBe(401);
    const login=await get("/",{...nav,authorization:"Basic "+Buffer.from("operator:"+pass).toString("base64")});
    expect(login.status).toBe(200); expect(login.body).toContain("SIMULARE: date sintetice"); expect(login.body).not.toContain(pass); expect(login.headers["set-cookie"]?.[0]).toContain("HttpOnly"); expect(login.headers["cache-control"]).toBe("no-store");
    for(const id of ["development-test","client-production","commercial"]) { const response=await get('/status/'+id,{...same,cookie:login.cookie}); const result=JSON.parse(response.body); expect(result).toMatchObject({instanceId:id,source:"SIMULATED_UNVERIFIED",status:"UNKNOWN",authorizedToDeploy:false}); expect(result.services.api.active).toBeNull(); }
    expect((await get("/status/development-test",{...same,cookie:login.cookie,host:"evil.invalid"})).status).toBe(403);
    expect((await get("/status/development-test",{...same,cookie:login.cookie,origin:"https://evil.invalid"})).status).toBe(403);
    expect((await get("/github-candidate",{...same,cookie:login.cookie,origin:"https://evil.invalid"})).status).toBe(403);
    expect((await get("/status/development-test",{...same,cookie:login.cookie,"sec-fetch-site":"cross-site"})).status).toBe(403);
    expect((await get("/status/development-test",{...same,cookie:login.cookie},"POST")).status).toBe(405);
    expect((await get("/status/unknown",{...same,cookie:login.cookie})).status).toBe(404);
    const now=Date.now(); vi.spyOn(Date,"now").mockReturnValue(now+900001);
    expect((await get("/status/development-test",{...same,cookie:login.cookie})).status).toBe(401);
  });
});
