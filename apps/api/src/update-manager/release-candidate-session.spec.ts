import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { createLocalStatusServer } from "./local-status-server";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";

const f = vi.hoisted(() => ({ github: null as any, client: null as any, clientCandidate: null as any, commercial: null as any, commercialDiff:null as any, trustedDiffs:new WeakSet<object>(), railway: {} as Record<string, any>, trusted: new WeakSet<object>(), calls: 0, rejectGithub: false }));
vi.mock("./github-candidate", () => ({ readVerifiedGitHubCandidate: async (id: string, selection?: string) => { f.calls++; return id === 'commercial' ? f.commercial : id === 'client-production' ? selection && selection !== 'source' ? f.clientCandidate : f.client : f.github; }, isTrustedGithubCandidate: (x: unknown) => !f.rejectGithub && (x === f.github || x === f.client || x === f.clientCandidate || x === f.commercial),readVerifiedCommercialIphoneDiff:async()=>f.commercialDiff,isTrustedWebOnlyDiff:(x:object)=>f.trustedDiffs.has(x) }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (x: object) => f.trusted.has(x) }));
const servers: ReturnType<typeof createLocalStatusServer>[] = [], pass = "synthetic-operator-password-12345", sha = "a".repeat(40);
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(servers.splice(0).map(s => new Promise<void>(done => s.close(() => done())))); });
async function setup(file?: string) {
  const now = Date.now(), observedAt = new Date(now).toISOString(), expiresAt = new Date(now + 25000).toISOString();
  f.calls = 0; f.trusted = new WeakSet(); f.trustedDiffs=new WeakSet();f.commercialDiff=null;f.railway = {}; f.rejectGithub = false;
  f.github = { instanceId: "development-test", status: "VERIFIED_SOURCE", repository: "BogdanCruceru/barrels-hub", ref: "refs/heads/codex/approval-no-self-20261030", sha, observedAt, expiresAt, approvedForRelease: false, authorizedToDeploy: false };
  f.commercial = { ...f.github, instanceId: 'commercial', ref: 'refs/heads/commercial/v20-tls-release-20261105' };
  f.client = { ...f.github, instanceId: 'client-production', ref: 'refs/heads/client/approval-safety-20261030' };
  f.clientCandidate = { ...f.client, ref: 'refs/heads/candidate/client-web-ios-2bdd6989', sha: '2bdd69898676d6129fb0fd9cca08e9769fcc5f91' };
  for (const t of APPROVED_READ_ONLY_TARGETS) {
    const r = { instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, observedAt, expiresAt, services: { api: { serviceId: t.apiServiceId, id: "11111111-1111-1111-1111-111111111111", sha: "b".repeat(40), state: "SUCCESS" }, web: { serviceId: t.webServiceId, id: "22222222-2222-2222-2222-222222222222", sha, state: "SUCCESS" } } };
    f.railway[t.id] = r; f.trusted.add(r);
  }
  let connected = true;
  const oauth = { begin: async () => "", close: () => { connected = false; }, state: () => connected ? "CONNECTED" as const : "DISCONNECTED" as const, read: async (id: string) => f.railway[id] };
  const server = createLocalStatusServer(pass, "synthetic", undefined, oauth, undefined, () => { if (!file) throw Error("NO_STORE"); return new DevtestApprovalStore(file); }, () => ({ status: "NO_JOURNAL", operations: [], authorizedToDeploy: false })); servers.push(server);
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
  it('prepares the exact Commercial patch with separate evidence and no executable route',async()=>{
    const s=await setup(),c=COMMERCIAL_IPHONE,t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='commercial')!,r=f.railway.commercial;
    f.commercial={...f.commercial,ref:c.ref,sha:c.candidate};r.services.api.sha=c.baseline;r.services.web.sha=c.baseline;
    await s.get('/release-candidate-source/commercial?selection='+c.selection);await s.get('/live-status/commercial');
    const p={status:'WEB_FILES_ONLY',commercialIphone:true,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,baseSha:c.baseline,candidateSha:c.candidate,ref:c.ref,apiSourceSha:c.baseline,apiSourceDeploymentId:r.services.api.id,expiresAt:r.expiresAt};f.commercialDiff=p;f.trustedDiffs.add(p);
    const url='/web-only-preview?target=commercial&source='+c.candidate+'&candidate='+c.candidate+'&selection='+c.selection;
    let report=JSON.parse((await s.get(url)).body);expect(report).toMatchObject({preparationOnly:true,patchInTargetCandidate:'VERIFIED_EXACT_CSS_TEST_PATCH',authorizedToDeploy:false,verdict:'BLOCKED',services:{api:{currentSha:c.baseline,action:'UNCHANGED'}}});
    expect(report.stops).toEqual(expect.arrayContaining(['COMMERCIAL_RECOVERY_APPROVAL_REQUIRED','COMMERCIAL_RELEASE_EVIDENCE_REQUIRED','REAL_EXECUTOR_DISABLED']));
    for(const bad of [{...p},{...p,baseSha:'a'.repeat(40)},{...p,apiSourceSha:'a'.repeat(40)}]){f.commercialDiff=bad;if(bad.baseSha!==c.baseline||bad.apiSourceSha!==c.baseline)f.trustedDiffs.add(bad);report=JSON.parse((await s.get(url)).body);expect(report.patchInTargetCandidate).toBe('UNKNOWN');expect(report.stops).toContain('PATCH_INCLUSION_UNVERIFIED');}
    f.commercialDiff=p;r.services.api.sha='c'.repeat(40);report=JSON.parse((await s.get(url)).body);expect(report.patchInTargetCandidate).toBe('UNKNOWN');
    expect((await s.get('/web-only-oneclick?target=commercial&selection='+c.selection)).status).toBe(404);expect((await s.get('/web-only-preflight?target=commercial&selection='+c.selection+'&candidate='+c.candidate)).status).toBe(404);expect((await s.post('/web-only-oneclick')).status).not.toBe(200);
  });
  it("exposes only the configured named choice to an authenticated session", async () => {
    const s = await setup();
    expect((await s.send('/release-candidate-refs/client-production','GET',{ 'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty' })).status).toBe(401);
    const client=JSON.parse((await s.get('/release-candidate-refs/client-production')).body);
    expect(client.candidates).toEqual([{instanceId:'client-production',selection:'client-web-ios-2bdd6989',label:'Corecție zoom iPhone',scope:'WEB_ONLY',sha:'2bdd69898676d6129fb0fd9cca08e9769fcc5f91',sourcePatchSha:'f2b73e6992f38c5693dbb401bc4f339f3b630551',ref:'refs/heads/candidate/client-web-ios-2bdd6989'}]);
    expect(JSON.parse((await s.get('/release-candidate-refs/development-test')).body).candidates).toEqual([]);
    expect(JSON.parse((await s.get('/release-candidate-refs/commercial')).body).candidates[0]).toMatchObject({instanceId:'commercial',sha:COMMERCIAL_IPHONE.candidate,ref:COMMERCIAL_IPHONE.ref});
  });
  it("keeps GitHub proof distinct from missing Railway evidence in the Web preview", async () => {
    const s=await setup(), id='client-production', key='client-web-ios-2bdd6989', candidate=f.clientCandidate.sha;
    await s.get('/release-candidate-source/'+id+'?selection='+key);s.disconnect();
    const url='/web-only-preview?target='+id+'&source='+'d'.repeat(40)+'&candidate='+candidate+'&selection='+key;
    const preview=JSON.parse((await s.get(url)).body);
    expect(preview).toMatchObject({targetCandidateProvenance:'VERIFIED_SOURCE',github:{sha:candidate},railway:{provenance:'UNKNOWN'},services:{api:{action:'UNCHANGED',currentSha:null},web:{action:'PROPOSED_ONLY',currentSha:null}},verdict:'BLOCKED',authorizedToDeploy:false});
    expect(preview.stops).toContain('CURRENT_TARGET_UNVERIFIED');expect(preview.stops).toContain('BACKUP_UNVERIFIED');expect(preview.stops).not.toContain('TARGET_SPECIFIC_CANDIDATE_UNVERIFIED');
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+30001);
    try { expect(JSON.parse((await s.get(url)).body)).toMatchObject({targetCandidateProvenance:'LOCAL_UNVERIFIED',railway:{provenance:'UNKNOWN'},verdict:'BLOCKED'}); } finally { clock.mockRestore(); }
  });
  it("binds trusted DevTest source and Railway observations while preserving scope", async () => {
    const s = await setup(); await s.get('/release-candidate-source/development-test'); await s.get('/live-status/development-test');
    const web = JSON.parse((await s.get(s.view('development-test'))).body);
    expect(web).toMatchObject({ candidate: { sha, provenance: 'VERIFIED_SOURCE', sourceConfiguration: 'CONFIGURED' }, railway: { provenance: 'VERIFIED' }, services: { api: { currentSha: 'b'.repeat(40), action: 'UNCHANGED', comparison: 'DIFFERENT_ORDER_UNKNOWN' }, web: { currentSha: sha, action: 'PROPOSED_ONLY', comparison: 'SAME' } }, verdict: 'BLOCKED', approvedForRelease: false, authorizedToDeploy: false });
    expect(JSON.parse((await s.get(s.view('development-test','API_ONLY'))).body).services).toMatchObject({ api: { action: 'PROPOSED_ONLY' }, web: { action: 'UNCHANGED' } });
    expect(JSON.parse((await s.get(s.view('development-test','API_AND_WEB'))).body).services).toMatchObject({ api: { action: 'PROPOSED_ONLY' }, web: { action: 'PROPOSED_ONLY' } });
    expect(JSON.parse((await s.get(s.view('development-test','WEB_ONLY','c'.repeat(40)))).body)).toMatchObject({ candidate: { provenance:'LOCAL_UNVERIFIED' }, services: { web: { comparison: 'UNKNOWN' } } });
  });
  it("uses the verified Client Production source without approving a local candidate", async () => {
    const id='client-production', s = await setup(); const source = JSON.parse((await s.get('/release-candidate-source/'+id)).body); expect(source).toMatchObject({status:'VERIFIED_SOURCE',ref:'refs/heads/client/approval-safety-20261030'});
    await s.get('/live-status/'+id); const view=JSON.parse((await s.get(s.view(id,'WEB_ONLY','c'.repeat(40)))).body);
    expect(view).toMatchObject({ target:{id}, candidate:{provenance:'LOCAL_UNVERIFIED',sourceConfiguration:'CONFIGURED'}, railway:{provenance:'VERIFIED'}, services:{api:{action:'UNCHANGED'},web:{action:'PROPOSED_ONLY',comparison:'UNKNOWN'}},approvedForRelease:false,authorizedToDeploy:false });
  });
  it("keeps source and candidate proofs separate and compares only the fixed selected ref", async () => {
    const s=await setup(), id='client-production', key='client-web-ios-2bdd6989', candidate=f.clientCandidate.sha;
    const refs=JSON.parse((await s.get('/release-candidate-refs/'+id)).body);
    expect(refs.refs).toEqual(expect.arrayContaining([{selection:'source',ref:'refs/heads/client/approval-safety-20261030'},{selection:key,ref:'refs/heads/candidate/client-web-ios-2bdd6989'}]));
    await s.get('/release-candidate-source/'+id);await s.get('/live-status/'+id);
    expect(JSON.parse((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection='+key)).body)).toMatchObject({candidate:{selection:key,provenance:'LOCAL_UNVERIFIED'},services:{api:{action:'UNCHANGED'},web:{comparison:'UNKNOWN'}}});
    expect(JSON.parse((await s.get('/release-candidate-source/'+id+'?selection='+key)).body)).toMatchObject({status:'VERIFIED_SOURCE',ref:'refs/heads/candidate/client-web-ios-2bdd6989',sha:candidate,approvedForRelease:false,authorizedToDeploy:false});
    expect(JSON.parse((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection='+key)).body)).toMatchObject({candidate:{selection:key,provenance:'VERIFIED_SOURCE'},services:{api:{action:'UNCHANGED'},web:{action:'PROPOSED_ONLY',comparison:'DIFFERENT_ORDER_UNKNOWN'}},verdict:'BLOCKED',authorizedToDeploy:false});
    const preview='/web-only-preview?target='+id+'&source='+'d'.repeat(40)+'&candidate='+candidate;
    expect(JSON.parse((await s.get(preview+'&selection='+key)).body)).toMatchObject({selection:key,targetCandidateProvenance:'VERIFIED_SOURCE',github:{ref:'refs/heads/candidate/client-web-ios-2bdd6989'},services:{api:{action:'UNCHANGED'}}});
    expect(JSON.parse((await s.get(preview)).body).targetCandidateProvenance).toBe('LOCAL_UNVERIFIED');
    expect(JSON.parse((await s.get(s.view(id,'WEB_ONLY',sha))).body).candidate).toMatchObject({selection:'source',provenance:'VERIFIED_SOURCE',ref:'refs/heads/client/approval-safety-20261030'});
    const calls=f.calls;expect((await s.get('/release-candidate-source/'+id+'?selection=other')).status).toBe(404);expect((await s.get('/release-candidate-source/commercial?selection='+key)).status).toBe(404);expect(f.calls).toBe(calls);
    expect((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection=other')).status).toBe(404);
  });
  it("does not promote a missing candidate ref or stale candidate proof", async () => {
    const s=await setup(), id='client-production', key='client-web-ios-2bdd6989', candidate=f.clientCandidate.sha;
    await s.get('/live-status/'+id);f.clientCandidate.status='NOT_PUBLISHED';f.clientCandidate.sha=null;
    expect(JSON.parse((await s.get('/release-candidate-source/'+id+'?selection='+key)).body)).toMatchObject({status:'NOT_PUBLISHED',sha:null,authorizedToDeploy:false});
    expect(JSON.parse((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection='+key)).body)).toMatchObject({candidate:{provenance:'LOCAL_UNVERIFIED'},services:{web:{comparison:'UNKNOWN'}}});
    f.clientCandidate.status='VERIFIED_SOURCE';f.clientCandidate.sha=candidate;await s.get('/release-candidate-source/'+id+'?selection='+key);
    f.clientCandidate.expiresAt=new Date(Date.now()-1).toISOString();
    expect(JSON.parse((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection='+key)).body).candidate.provenance).toBe('LOCAL_UNVERIFIED');
    expect((await s.post('/logout')).status).toBe(200);
    expect((await s.get(s.view(id,'WEB_ONLY',candidate)+'&selection='+key)).status).toBe(401);
    const next=await setup();expect(JSON.parse((await next.get(next.view(id,'WEB_ONLY',candidate)+'&selection='+key)).body).candidate.provenance).toBe('LOCAL_UNVERIFIED');
  });
  it("does not accept an untrusted or wrong-target absence declaration", async () => {
    const s=await setup(), path='/release-candidate-source/client-production?selection=client-web-ios-2bdd6989';
    f.clientCandidate.status='NOT_PUBLISHED';f.clientCandidate.sha=null;f.rejectGithub=true;
    expect(JSON.parse((await s.get(path)).body).status).toBe('UNKNOWN');
    f.rejectGithub=false;f.clientCandidate.instanceId='commercial';
    expect(JSON.parse((await s.get(path)).body).status).toBe('UNKNOWN');
  });
  it("cannot reuse a local preparation confirmation for a different ref", async () => {
    const dir=mkdtempSync(join(tmpdir(),'um-ref-binding-')),file=join(dir,'journal.sqlite');
    try {
      const s=await setup(file),id='client-production',key='client-web-ios-2bdd6989',candidate=f.clientCandidate.sha,source='f2b73e6992f38c5693dbb401bc4f339f3b630551';
      await s.get('/release-candidate-source/'+id+'?selection='+key);await s.get('/live-status/'+id);
      const q='source='+source+'&candidate='+candidate;
      const approval=JSON.parse((await s.post('/client-web-approval?'+q+'&selection='+key)).body);
      expect(approval).toMatchObject({state:'LOCAL_PREPARATION_APPROVED',provenance:'VERIFIED_SOURCE',approvedForRelease:false,authorizedToDeploy:false});
      expect((await s.post('/client-web-intent?'+q+'&approval='+approval.id)).status).toBe(403);
      const again=JSON.parse((await s.post('/client-web-approval?'+q+'&selection='+key)).body);
      expect(JSON.parse((await s.post('/client-web-intent?'+q+'&approval='+again.id+'&selection='+key)).body)).toMatchObject({state:'PREPARED_NOT_EXECUTED',scope:'WEB_ONLY',api:'UNCHANGED',authorizedToDeploy:false});
    } finally { await Promise.all(servers.splice(0).map(s=>new Promise<void>(done=>s.close(()=>done()))));rmSync(dir,{recursive:true,force:true}); }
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
  it("prepares the exact Client Web candidate only as a local intent, bound to fresh target evidence", async () => {
    const dir=mkdtempSync(join(tmpdir(),'um-client-preparation-')), file=join(dir,'journal.sqlite');
    try {
      const s=await setup(file), baseline='155039f0f8dc0459cdfb87ae109901376e760b7f', candidate='2bdd69898676d6129fb0fd9cca08e9769fcc5f91', source='f2b73e6992f38c5693dbb401bc4f339f3b630551';
      f.client.sha=baseline; f.railway['client-production'].services.api.sha='e'.repeat(40); f.railway['client-production'].services.web.sha=baseline;
      const query=`source=${source}&candidate=${candidate}`;
      expect((await s.post('/client-web-approval?'+query)).body).toBe('FRESH_TARGET_EVIDENCE_REQUIRED');
      await s.get('/release-candidate-source/client-production'); await s.get('/live-status/client-production');
      const published=JSON.parse((await s.get('/web-only-preview?target=client-production&source='+source+'&candidate='+baseline)).body);
      expect(published).toMatchObject({targetCandidateProvenance:'VERIFIED_SOURCE',github:{ref:'refs/heads/client/approval-safety-20261030',sha:baseline},verdict:'BLOCKED',authorizedToDeploy:false});
      const preview=JSON.parse((await s.get('/web-only-preview?target=client-production&'+query)).body);
      expect(preview).toMatchObject({target:{id:'client-production'},sourcePatchSha:source,targetReleaseSha:candidate,targetCandidateProvenance:'LOCAL_UNVERIFIED',railway:{provenance:'VERIFIED'},services:{api:{action:'UNCHANGED',currentSha:'e'.repeat(40)},web:{action:'PROPOSED_ONLY',currentSha:baseline}},verdict:'BLOCKED',authorizedToDeploy:false});
      expect(preview.safetyChecks).toEqual(expect.arrayContaining([expect.objectContaining({id:'backup',status:expect.stringMatching(/^(UNKNOWN|BLOCKED)$/)}),expect.objectContaining({id:'recovery',status:expect.stringMatching(/^(UNKNOWN|BLOCKED)$/)}),expect.objectContaining({id:'schema_compatibility',status:'UNKNOWN'})]));
      expect(preview.stops).toEqual(expect.arrayContaining(['TARGET_SPECIFIC_CANDIDATE_UNVERIFIED','BACKUP_UNVERIFIED','RESTORE_UNVERIFIED','SCHEMA_UNVERIFIED','WEB_CONFIGURATION_UNVERIFIED']));
      const approved=JSON.parse((await s.post('/client-web-approval?'+query)).body);
      expect(approved).toMatchObject({state:'LOCAL_PREPARATION_APPROVED',provenance:'LOCAL_UNVERIFIED',approvedForRelease:false,authorizedToDeploy:false});
      expect((await s.post('/client-web-intent?'+query+'&approval='+approved.id+'&service=api')).status).toBe(405);
      const intent=JSON.parse((await s.post('/client-web-intent?'+query+'&approval='+approved.id)).body);
      expect(intent).toMatchObject({state:'PREPARED_NOT_EXECUTED',scope:'WEB_ONLY',api:'UNCHANGED',approvedForRelease:false,authorizedToDeploy:false});
      const reopened=new DevtestApprovalStore(file);
      try { const record=reopened.inspectIntent(intent.id); expect(record).toMatchObject({action:'PREPARE_CLIENT_WEB_ONLY',projectId:APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!.projectId,sha:candidate}); expect(()=>reopened.recordIntent(approved.id,candidate,String(record!.evidenceHash),Date.parse(approved.expiresAt))).toThrow('INTENT_BLOCKED'); } finally { reopened.close(); }
      const next=JSON.parse((await s.post('/client-web-approval?'+query)).body);
      expect((await s.post('/client-web-intent?'+query+'&approval='+next.id)).status).toBe(409);
      expect(readDevtestPendingOperations(file)).toMatchObject({status:'AVAILABLE',operations:[],authorizedToDeploy:false});
    } finally { await Promise.all(servers.splice(0).map(s=>new Promise<void>(done=>s.close(()=>done())))); rmSync(dir,{recursive:true,force:true}); }
  });
  it("rejects stale, changed or wrong-target evidence and requires a current approval", async () => {
    const dir=mkdtempSync(join(tmpdir(),'um-client-preparation-')), file=join(dir,'journal.sqlite');
    try {
      const s=await setup(file), q='source='+'d'.repeat(40)+'&candidate='+'c'.repeat(40);
      expect((await s.post('/client-web-intent?'+q+'&approval=11111111-1111-1111-1111-111111111111')).status).toBe(403);
      f.railway['client-production'].projectId='wrong'; await s.get('/live-status/client-production');
      expect((await s.post('/client-web-approval?'+q)).status).toBe(403);
      f.railway['client-production'].projectId=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!.projectId; await s.get('/live-status/client-production');
      let a=JSON.parse((await s.post('/client-web-approval?'+q)).body);
      f.railway['client-production'].services.api.sha='f'.repeat(40);
      expect((await s.post('/client-web-intent?'+q+'&approval='+a.id)).status).toBe(403);
      await s.get('/live-status/client-production'); a=JSON.parse((await s.post('/client-web-approval?'+q)).body);
      await s.get('/release-candidate-source/client-production');
      expect((await s.post('/client-web-intent?'+q+'&approval='+a.id)).status).toBe(403);
      a=JSON.parse((await s.post('/client-web-approval?'+q)).body);
      const clock=vi.spyOn(Date,'now').mockReturnValue(Date.parse(a.expiresAt)+1);
      try { expect((await s.post('/client-web-intent?'+q+'&approval='+a.id)).status).toBe(403); } finally { clock.mockRestore(); }
      expect((await s.post('/logout')).status).toBe(200); expect((await s.post('/client-web-approval?'+q)).status).toBe(401);
    } finally { await Promise.all(servers.splice(0).map(s=>new Promise<void>(done=>s.close(()=>done())))); rmSync(dir,{recursive:true,force:true}); }
  });
});
