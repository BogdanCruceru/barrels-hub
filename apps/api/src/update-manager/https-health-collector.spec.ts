import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
import { collectHttpsHealth, collectDevtestWebSmoke, collectAuthenticatedWebSmoke, isTrustedAuthenticatedWebSmoke, isTrustedDevtestWebSmoke, isPublicHealthAddress } from "./https-health-collector";

function answer(status: number, body: string, contentType = "application/json") {
  mocks.request.mockImplementation((_options, cb) => {
    const req = new EventEmitter() as EventEmitter & { end(): void };
    req.end = () => { const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string,string>; destroy(): void }; res.statusCode = status; res.headers = { "content-type": contentType }; res.destroy = () => {}; cb(res); if (status < 300 || status >= 400) { res.emit("data", Buffer.from(body)); res.emit("end"); } };
    return req;
  });
}
describe("HTTPS health collector with mocked DNS and HTTPS", () => {
  beforeEach(() => { mocks.lookup.mockReset().mockResolvedValue([{ address: "8.8.8.8", family: 4 }]); mocks.request.mockReset(); });
  afterEach(() => vi.useRealTimers());
  it("accepts only approved targets and pins public DNS to a fixed GET with TLS validation", async () => {
    answer(200, JSON.stringify({ status: "ready", protocols: { reassignment: "a", reconciliation: "b" } }));
    const r = await collectHttpsHealth("development-test", "api");
    expect(r).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false });
    const options = mocks.request.mock.calls[0]![0];
    expect(options).toMatchObject({ hostname: "barrelsapi-production.up.railway.app", method: "GET", path: "/api/v1/health/ready", rejectUnauthorized: true, servername: "barrelsapi-production.up.railway.app", agent: false });
    const cb = vi.fn(); options.lookup("host", {}, cb); expect(cb).toHaveBeenCalledWith(null, "8.8.8.8", 4);
    expect((await collectHttpsHealth("https://evil.invalid", "api")).status).toBe("BLOCKED");
    expect((await collectHttpsHealth("commercial", "admin")).status).toBe("BLOCKED");
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it("maps all six approved domains and does not treat web availability as health", async () => {
    answer(200, "<html><script src='app.js'></script></html>", "text/html");
    for (const id of ["development-test", "client-production", "commercial"]) {
      const r = await collectHttpsHealth(id, "web"); expect(r.status).toBe("UNKNOWN");
    }
    expect(mocks.request.mock.calls.map(c => c[0].hostname)).toEqual(["barrelsweb-production.up.railway.app", "romantic-respect-production-2bb8.up.railway.app", "report-track-web-production.up.railway.app"]);
    answer(200, "{}");
    for (const id of ["development-test", "client-production", "commercial"]) await collectHttpsHealth(id, "api");
    expect(mocks.request.mock.calls.slice(3).map(c => c[0].hostname)).toEqual(["barrelsapi-production.up.railway.app", "balanced-solace-production-8717.up.railway.app", "report-track-api-production.up.railway.app"]);
  });
  it("reports shell markers separately without claiming authenticated health or running the app", async () => {
    answer(200, "<html><div id='root'></div><script src='app.js'></script></html>", "text/html; charset=utf-8");
    const r = await collectHttpsHealth("development-test", "web");
    expect(r).toMatchObject({ status: "UNKNOWN", reason: "WEB_CONTENT_UNAUTHENTICATED", httpStatus: 200, smokeTests: "SHELL_MARKERS_ONLY_UNVERIFIED", provenance: "UNVERIFIED", authorizedToDeploy: false });
    expect(mocks.request).toHaveBeenCalledTimes(1);
    answer(200, "<html><script src='app.js'></script></html>", "text/html");
    expect((await collectHttpsHealth("development-test", "web")).smokeTests).toBe("UNKNOWN");
  });
  it("checks only the fixed DevTest TLS origin and a bounded same-origin JavaScript asset", async () => {
    mocks.request.mockImplementation((options, cb) => {
      const req=new EventEmitter() as any; req.end=()=>{const res=new EventEmitter() as any;res.statusCode=200;res.headers={'content-type':options.path==='/'?'text/html':'application/javascript'};res.destroy=()=>{};cb(res);res.emit('data',Buffer.from(options.path==='/'?'<html><div id="root"></div><script type="module" src="/assets/index-abc123.js"></script></html>':'const synthetic = true;'));res.emit('end')};return req;
    });
    const proof=await collectDevtestWebSmoke();expect(proof).toMatchObject({status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:'development-test',authorizedToDeploy:false});expect(isTrustedDevtestWebSmoke(proof)).toBe(true);
    expect(mocks.request.mock.calls.map(c=>c[0].path)).toEqual(['/','/assets/index-abc123.js']);expect(mocks.request.mock.calls[1]![0]).toMatchObject({hostname:'barrelsweb-production.up.railway.app',method:'GET',rejectUnauthorized:true,headers:{range:'bytes=0-4095'}});
    expect(isTrustedDevtestWebSmoke({...proof})).toBe(false);
  });
  it("refuses cross-origin or malformed shell assets without contacting them", async () => {
    for(const src of ['https://evil.invalid/x.js','/assets/../private.js','/api/data.js','/assets/x.js?secret=1']) {
      answer(200,`<html><div id='root'></div><script src='${src}'></script></html>`,'text/html');
      const before=mocks.request.mock.calls.length;const result=await collectDevtestWebSmoke();expect(result.status).toBe('UNKNOWN');expect(isTrustedDevtestWebSmoke(result)).toBe(false);expect(mocks.request.mock.calls.length-before).toBe(1);
    }
  });
  it("does not claim smoke success for access restriction or an HTML asset response", async () => {
    answer(403,'not-disclosed','text/html');expect((await collectDevtestWebSmoke()).status).toBe('BLOCKED');
    answer(200,"<html><div id='root'></div><script src='/assets/x.js'></script></html>",'text/html');const proof=await collectDevtestWebSmoke();expect(proof.status).toBe('UNKNOWN');expect(isTrustedDevtestWebSmoke(proof)).toBe(false);
  });
  it("checks an existing app session through only the selected fixed Web origin", async () => {
    const userId="11111111-1111-1111-1111-111111111111",credential={token:"synthetic.header.signature",userId};
    answer(200,JSON.stringify({userId,displayName:"Synthetic",roles:["STAFF"],locationIds:[]}));
    for(const id of ["development-test","client-production"]){const proof=await collectAuthenticatedWebSmoke(id,credential);expect(proof).toMatchObject({status:"AUTHENTICATED_SMOKE_OK",targetId:id,authorizedToDeploy:false});expect(isTrustedAuthenticatedWebSmoke(proof)).toBe(true);expect(JSON.stringify(proof)).not.toContain(credential.token);}
    expect(mocks.request.mock.calls.map(call=>call[0].hostname)).toEqual(["barrelsweb-production.up.railway.app","romantic-respect-production-2bb8.up.railway.app"]);
    expect(mocks.request.mock.calls.every(call=>call[0].path==="/api/v1/me" && call[0].method==="GET" && call[0].rejectUnauthorized===true)).toBe(true);
    expect((await collectAuthenticatedWebSmoke("commercial",credential)).status).toBe("UNKNOWN");expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it("refuses invalid sessions, wrong principals and inaccessible authenticated endpoints", async () => {
    const credential={token:"synthetic.header.signature",userId:"11111111-1111-1111-1111-111111111111"};
    expect((await collectAuthenticatedWebSmoke("development-test",{...credential,token:"invalid token"})).status).toBe("UNKNOWN");expect(mocks.request).not.toHaveBeenCalled();
    answer(401,"synthetic-private");expect((await collectAuthenticatedWebSmoke("development-test",credential)).status).toBe("BLOCKED");
    answer(200,JSON.stringify({userId:"22222222-2222-2222-2222-222222222222",displayName:"Other",roles:["STAFF"],locationIds:[]}));const wrong=await collectAuthenticatedWebSmoke("development-test",credential);expect(wrong.status).toBe("UNKNOWN");expect(isTrustedAuthenticatedWebSmoke(wrong)).toBe(false);expect(JSON.stringify(wrong)).not.toContain("22222222");
  });
  it("reports 403 as a possible access restriction without attributing it to Edge", async () => {
    answer(403, "synthetic-sensitive-body");
    for (const role of ["api", "web"] as const) {
      const result = await collectHttpsHealth("development-test", role);
      expect(result).toMatchObject({ status: "BLOCKED", reason: "ACCESS_RESTRICTED_POSSIBLE", authorizedToDeploy: false });
      expect(JSON.stringify(result)).not.toMatch(/synthetic-sensitive-body|railway.edge/i);
    }
    answer(401, "");
    expect(await collectHttpsHealth("development-test", "api")).toMatchObject({ status: "BLOCKED", reason: "HTTP_NOT_OK", authorizedToDeploy: false });
    answer(200, JSON.stringify({ status: "ready", protocols: { reassignment: "a", reconciliation: "b" } }));
    expect(await collectHttpsHealth("development-test", "api")).toMatchObject({ status: "UNKNOWN", reason: "API_READINESS_UNAUTHENTICATED", authorizedToDeploy: false });
  });
  it("rejects private, special and mixed DNS answers and IPv6", async () => {
    for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "::1", "::ffff:8.8.8.8"]) expect(isPublicHealthAddress(ip)).toBe(false);
    mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 }]);
    expect((await collectHttpsHealth("commercial", "web")).reason).toBe("UNSAFE_DNS"); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("rejects redirects, oversized responses and invalid JSON without leaking data", async () => {
    answer(302, ""); expect((await collectHttpsHealth("commercial", "web")).reason).toBe("REDIRECT");
    answer(200, "x".repeat(65537)); expect((await collectHttpsHealth("commercial", "web")).reason).toBe("TOO_LARGE");
    answer(200, "sensitive-synthetic"); const r = await collectHttpsHealth("commercial", "api"); expect(r.reason).toBe("API_RESPONSE_INCOMPLETE"); expect(JSON.stringify(r)).not.toContain("sensitive-synthetic");
  });
  it("times out stalled DNS without starting HTTPS", async () => {
    vi.useFakeTimers(); mocks.lookup.mockReturnValue(new Promise(() => {}));
    const p = collectHttpsHealth("commercial", "api"); await vi.advanceTimersByTimeAsync(8000);
    expect((await p).reason).toBe("TIMEOUT"); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("sanitizes TLS errors and bounds a stalled HTTP response", async () => {
    mocks.request.mockImplementation(() => { const req = new EventEmitter() as EventEmitter & { end(): void }; req.end = () => req.emit("error", new Error("synthetic-secret")); return req; });
    const failure = await collectHttpsHealth("commercial", "api");
    expect(failure.reason).toBe("NETWORK"); expect(JSON.stringify(failure)).not.toContain("synthetic-secret");
    vi.useFakeTimers();
    mocks.request.mockImplementation(() => { const req = new EventEmitter() as EventEmitter & { end(): void }; req.end = () => {}; return req; });
    const pending = collectHttpsHealth("commercial", "web"); await vi.advanceTimersByTimeAsync(8000);
    expect((await pending).reason).toBe("TIMEOUT");
  });
});
