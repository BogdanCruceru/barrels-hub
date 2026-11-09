import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";

const f = vi.hoisted(() => ({ github: null as any, commercial: null as any, railway: {} as Record<string, any>, trusted: new WeakSet<object>(), calls: 0 }));
vi.mock("./github-candidate", () => ({ readVerifiedGitHubCandidate: async (id: string) => { f.calls++; return id === 'commercial' ? f.commercial : f.github; }, isTrustedGithubCandidate: (x: unknown) => x === f.github || x === f.commercial }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (x: object) => f.trusted.has(x) }));
const servers: ReturnType<typeof createLocalStatusServer>[] = [], pass = "synthetic-operator-password-12345", sha = "a".repeat(40);
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(servers.splice(0).map(s => new Promise<void>(done => s.close(() => done())))); });
async function setup() {
  const now = Date.now(), observedAt = new Date(now).toISOString(), expiresAt = new Date(now + 25000).toISOString();
  f.calls = 0; f.trusted = new WeakSet(); f.railway = {};
  f.github = { instanceId: "development-test", status: "VERIFIED_SOURCE", repository: "BogdanCruceru/barrels-hub", ref: "refs/heads/codex/approval-no-self-20261030", sha, observedAt, expiresAt, approvedForRelease: false, authorizedToDeploy: false };
  f.commercial = { ...f.github, instanceId: 'commercial', ref: 'refs/heads/commercial/v20-tls-release-20261105' };
  for (const t of APPROVED_READ_ONLY_TARGETS) {
    const r = { instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, observedAt, expiresAt, services: { api: { serviceId: t.apiServiceId, id: "11111111-1111-1111-1111-111111111111", sha: "b".repeat(40), state: "SUCCESS" }, web: { serviceId: t.webServiceId, id: "22222222-2222-2222-2222-222222222222", sha, state: "SUCCESS" } } };
    f.railway[t.id] = r; f.trusted.add(r);
  }
  let connected = true;
  const oauth = { begin: async () => "", close: () => { connected = false; }, state: () => connected ? "CONNECTED" as const : "DISCONNECTED" as const, read: async (id: string) => f.railway[id] };
  const server = createLocalStatusServer(pass, "synthetic", undefined, oauth, undefined, () => { throw Error("NO_STORE"); }, () => ({ status: "NO_JOURNAL", operations: [], authorizedToDeploy: false })); servers.push(server);
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done)); const a = server.address(); if (!a || typeof a === "string") throw Error("NO_ADDRESS");
  const host = `127.0.0.1:${a.port}`;
  const send = (url: string, method = "GET", headers: Record<string,string> = {}) => new Promise<{ status: number; body: string; cookie: string }>((done, fail) => { const req = request({ hostname: "127.0.0.1", port: a.port, path: url, method, headers: { host, ...headers } }, res => { let body = ""; res.on("data", c => body += c); res.on("end", () => done({ status: res.statusCode!, body, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "" })); }); req.on("error", fail); req.end(); });
  const nav = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", authorization: "Basic " + Buffer.from("operator:" + pass).toString("base64") };
  const cookie = (await send("/", "GET", nav)).cookie; connected = true;
  const headers = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie };
  const get = (url: string) => send(url, "GET", headers);
  const view = (target: string, scope = "WEB_ONLY", candidate = sha) => `/release-candidate-view?target=${target}&scope=${scope}&candidate=${candidate}`;
  const post = (url: string) => send(url, "POST", { ...headers, origin: `http://${host}`, "x-update-manager-request": "1", "content-length": "0" });
  return { get, post, send, view, disconnect: () => { connected = false; } };
}

describe("session-bound release candidate view", () => {
  it("binds trusted DevTest source and Railway observations while preserving scope", async () => {
    const s = await setup(); await s.get('/release-candidate-source/development-test'); await s.get('/live-status/development-test');
    const web = JSON.parse((await s.get(s.view('development-test'))).body);
    expect(web).toMatchObject({ candidate: { sha, provenance: 'VERIFIED_SOURCE', sourceConfiguration: 'CONFIGURED' }, railway: { provenance: 'VERIFIED' }, services: { api: { currentSha: 'b'.repeat(40), action: 'UNCHANGED', comparison: 'DIFFERENT_ORDER_UNKNOWN' }, web: { currentSha: sha, action: 'PROPOSED_ONLY', comparison: 'SAME' } }, verdict: 'BLOCKED', approvedForRelease: false, authorizedToDeploy: false });
    expect(JSON.parse((await s.get(s.view('development-test','API_ONLY'))).body).services).toMatchObject({ api: { action: 'PROPOSED_ONLY' }, web: { action: 'UNCHANGED' } });
    expect(JSON.parse((await s.get(s.view('development-test','API_AND_WEB'))).body).services).toMatchObject({ api: { action: 'PROPOSED_ONLY' }, web: { action: 'PROPOSED_ONLY' } });
    expect(JSON.parse((await s.get(s.view('development-test','WEB_ONLY','c'.repeat(40)))).body)).toMatchObject({ candidate: { provenance:'LOCAL_UNVERIFIED' }, services: { web: { comparison: 'UNKNOWN' } } });
  });
  it.each(['client-production'])("does not invent an approved source for %s", async id => {
    const s = await setup(); const source = JSON.parse((await s.get('/release-candidate-source/'+id)).body); expect(source.status).toBe('CONFIGURATION_REQUIRED'); expect(f.calls).toBe(0);
    await s.get('/live-status/'+id); const view=JSON.parse((await s.get(s.view(id))).body);
    expect(view).toMatchObject({ target:{id}, candidate:{provenance:'LOCAL_UNVERIFIED',sourceConfiguration:'CONFIGURATION_REQUIRED'}, railway:{provenance:'VERIFIED'}, services:{api:{action:'UNCHANGED'},web:{action:'PROPOSED_ONLY',comparison:'UNKNOWN'}},approvedForRelease:false,authorizedToDeploy:false });
  });
  it('reports no update only when the selected Commercial services match authenticated current evidence', async () => {
    const s=await setup(); await s.get('/release-candidate-source/commercial'); await s.get('/live-status/commercial');
    const read=async(scope:string)=>JSON.parse((await s.get(s.view('commercial',scope))).body);
    expect(await read('WEB_ONLY')).toMatchObject({candidate:{provenance:'VERIFIED_SOURCE',ref:'refs/heads/commercial/v20-tls-release-20261105'},services:{api:{action:'UNCHANGED',comparison:'DIFFERENT_ORDER_UNKNOWN'},web:{action:'PROPOSED_ONLY',comparison:'SAME'}},updateStatus:'NO_UPDATE_NECESSARY',verdict:'BLOCKED',approvedForRelease:false,authorizedToDeploy:false});
    expect((await read('API_ONLY')).updateStatus).toBe('DIFFERENT_ORDER_UNKNOWN'); expect((await read('API_AND_WEB')).updateStatus).toBe('DIFFERENT_ORDER_UNKNOWN');
    f.railway.commercial.services.api.sha=sha; await s.get('/live-status/commercial'); expect((await read('API_AND_WEB')).updateStatus).toBe('NO_UPDATE_NECESSARY');
    expect(JSON.parse((await s.get(s.view('commercial','WEB_ONLY','c'.repeat(40)))).body).updateStatus).toBe('UNKNOWN');
    const githubExpiry=f.commercial.expiresAt; f.commercial.expiresAt=new Date(Date.now()-1).toISOString(); expect((await read('WEB_ONLY')).updateStatus).toBe('UNKNOWN'); f.commercial.expiresAt=githubExpiry;
    const railwayExpiry=f.railway.commercial.expiresAt; f.railway.commercial.expiresAt=new Date(Date.now()-1).toISOString(); expect((await read('WEB_ONLY')).updateStatus).toBe('UNKNOWN'); f.railway.commercial.expiresAt=railwayExpiry;
    f.railway.commercial.services.web.id=f.railway.commercial.services.api.id; await s.get('/live-status/commercial'); expect((await read('WEB_ONLY')).updateStatus).toBe('UNKNOWN');
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+30001); try { expect((await read('WEB_ONLY')).updateStatus).toBe('UNKNOWN'); } finally { clock.mockRestore(); }
  });
  it("does not infer order or compatibility when the candidate is older than the active fixture", async () => {
    const s=await setup(), older='155039f0f8dc0459cdfb87ae109901376e760b7f', newer='2bdd69898676d6129fb0fd9cca08e9769fcc5f91';
    // These two local fixture commits have a direct parent relationship; no live observation is implied.
    f.github.sha=older; f.railway['development-test'].services.web.sha=newer;
    await s.get('/release-candidate-source/development-test'); await s.get('/live-status/development-test');
    expect(JSON.parse((await s.get(s.view('development-test','WEB_ONLY',older))).body)).toMatchObject({candidate:{provenance:'VERIFIED_SOURCE'},services:{web:{comparison:'DIFFERENT_ORDER_UNKNOWN'}},approvedForRelease:false,authorizedToDeploy:false});
  });
  it("rejects wrong repository, wrong targets, contradictory and stale evidence", async () => {
    const s=await setup(); f.github.repository='wrong/repo'; expect(JSON.parse((await s.get('/release-candidate-source/development-test')).body).status).toBe('UNKNOWN');
    f.github.repository='BogdanCruceru/barrels-hub'; await s.get('/release-candidate-source/development-test');
    const r=f.railway['development-test']; r.services.web.serviceId='wrong'; await s.get('/live-status/development-test'); expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
    r.services.web.serviceId=APPROVED_READ_ONLY_TARGETS[0]!.webServiceId; r.services.web.id=r.services.api.id; await s.get('/live-status/development-test'); expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
    r.services.web.id='22222222-2222-2222-2222-222222222222'; r.projectId=APPROVED_READ_ONLY_TARGETS[1]!.projectId; await s.get('/live-status/development-test'); expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
    r.projectId=APPROVED_READ_ONLY_TARGETS[0]!.projectId; f.trusted.delete(r); await s.get('/live-status/development-test'); expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
    expect((await s.get(s.view('wrong-target'))).status).toBe(404); expect((await s.get(s.view('development-test')+'&service=wrong')).status).toBe(404);
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+30001); try { expect(JSON.parse((await s.get(s.view('development-test'))).body)).toMatchObject({candidate:{provenance:'LOCAL_UNVERIFIED'},railway:{provenance:'UNKNOWN'}}); } finally { clock.mockRestore(); }
  });
  it("requires a local session and removes access on logout and expiry", async () => {
    const s=await setup(); expect((await s.send(s.view('development-test'),'GET',{ 'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty' })).status).toBe(401);
    await s.get('/release-candidate-source/development-test'); await s.get('/live-status/development-test'); s.disconnect(); expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
    expect((await s.post('/logout')).status).toBe(200); expect((await s.get(s.view('development-test'))).status).toBe(401);
    const next=await setup(); const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+900001); try { expect((await next.get(next.view('development-test'))).status).toBe(401); } finally { clock.mockRestore(); }
  });
  it("does not reuse Railway evidence after a new OAuth flow", async () => {
    const s=await setup(); await s.get('/release-candidate-source/development-test'); await s.get('/live-status/development-test');
    expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('VERIFIED');
    expect((await s.post('/oauth/start')).status).toBe(200);
    expect(JSON.parse((await s.get(s.view('development-test'))).body).railway.provenance).toBe('UNKNOWN');
  });
});
