import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ mode: "valid", requests: 0, spawns: 0, paths: [] as string[], railway: null as any }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (value: unknown) => value === fixture.railway }));
vi.mock("node:child_process", async () => {
  const { EventEmitter } = await import("node:events"); const { PassThrough } = await import("node:stream");
  return { spawn: () => { fixture.spawns++; const child = new EventEmitter() as any; child.stdout = new PassThrough(); child.stdin = new PassThrough(); child.kill = () => {}; child.stdin.on("finish", () => { child.stdout.write("protocol=https\nhost=github.com\nusername=synthetic\npassword=synthetic-secret\n\n"); child.stdout.end(); setImmediate(() => child.emit("close", 0)); }); return child; } };
});
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  return { request: (options: { path: string }, callback: (r: any) => void) => { const req = new EventEmitter() as any; req.destroy = () => req.emit("error", new Error("synthetic-secret")); req.end = () => setImmediate(() => {
    fixture.requests++; fixture.paths.push(options.path); if (fixture.mode === "network") { req.emit("error", new Error("synthetic-secret")); return; }
    const candidate = options.path.includes('/heads/candidate/'), client = options.path.includes('/heads/client/'), devtestCandidate=options.path.includes('/heads/candidate/devtest-web-readiness-b11f5ff');
    const missing = candidate && ['not-published','source-denied','source-moved','wrong-repo-missing'].includes(fixture.mode) || candidate && fixture.mode === 'appears' && fixture.requests === 2 || client && fixture.mode === 'source-denied';
    const res = new EventEmitter() as any; res.statusCode = fixture.mode === "expired" ? 401 : fixture.mode === 'forbidden' ? 403 : missing ? 404 : 200; callback(res);
    const body = options.path.endsWith("barrels-hub") ? { id: ['wrong-repo','wrong-repo-missing'].includes(fixture.mode) ? 1 : 1332089315, full_name: "BogdanCruceru/barrels-hub", private: true } : options.path.includes('/compare/') ? { base_commit:{sha:'b'.repeat(40)},merge_base_commit:{sha:'b'.repeat(40)},status:'ahead',total_commits:1,ahead_by:1,behind_by:0,commits:[{sha:'a'.repeat(40)}],files:[{filename:fixture.mode==='diff-api'?'apps/api/src/main.ts':'apps/web/index.html',status:'modified'}] } : options.path.includes('/git/commits/') ? { sha: fixture.mode === 'wrong-commit' ? 'b'.repeat(40) : options.path.endsWith('/b11f5ff60486771beafc87734e4f55bef94d020d') ? 'b11f5ff60486771beafc87734e4f55bef94d020d' : 'a'.repeat(40) } : { ref: options.path.includes('/heads/commercial/') ? 'refs/heads/commercial/v20-tls-release-20261105' : devtestCandidate ? 'refs/heads/candidate/devtest-web-readiness-b11f5ff' : candidate ? 'refs/heads/candidate/client-web-ios-2bdd6989' : client ? 'refs/heads/client/approval-safety-20261030' : 'refs/heads/codex/approval-no-self-20261030', object: { type: "commit", sha: fixture.mode === "moved" && fixture.requests === 4 || fixture.mode === 'source-moved' && client && fixture.requests === 5 || fixture.mode === 'diff-moved' && fixture.paths.some(path=>path.includes('/compare/')) ? "b".repeat(40) : devtestCandidate ? 'b11f5ff60486771beafc87734e4f55bef94d020d' : "a".repeat(40) } };
    res.emit("data", Buffer.from(fixture.mode === "incomplete" ? "{}" : JSON.stringify(body))); res.emit("end");
  }); return req; } };
});
import { readVerifiedGitHubCandidate, readVerifiedDevtestWebDiff, isTrustedDevtestWebDiff } from "./github-candidate";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
beforeEach(() => { fixture.mode = "valid"; fixture.requests = 0; fixture.spawns = 0; fixture.paths = []; fixture.railway = null; });
describe("fixed GitHub transport with mocks only", () => {
  it("verifies a stable private repository ref and never returns the credential", async () => {
    const r = await readVerifiedGitHubCandidate(); expect(r).toMatchObject({ status: "VERIFIED_SOURCE", sha: "a".repeat(40), approvedForRelease: false, authorizedToDeploy: false });
    expect(fixture.spawns).toBe(1); expect(fixture.requests).toBe(4); expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/codex/approval-no-self-20261030'); expect(fixture.paths[2]).toBe('/repos/BogdanCruceru/barrels-hub/git/commits/'+'a'.repeat(40)); expect(fixture.paths[1]).toBe(fixture.paths[3]); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
  it.each(["wrong-repo", "wrong-commit", "moved", "expired", "incomplete", "network"])("keeps %s UNKNOWN", async mode => {
    fixture.mode = mode; const r = await readVerifiedGitHubCandidate(); expect(r).toMatchObject({ status: "UNKNOWN", sha: null, approvedForRelease: false, authorizedToDeploy: false }); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
  it('verifies the approved Commercial ref and its exact commit through the authenticated transport', async () => {
    const r=await readVerifiedGitHubCandidate('commercial'); expect(r).toMatchObject({instanceId:'commercial',status:'VERIFIED_SOURCE',ref:'refs/heads/commercial/v20-tls-release-20261105',sha:'a'.repeat(40),approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/commercial/v20-tls-release-20261105'); expect(fixture.paths[3]).toBe(fixture.paths[1]); expect(fixture.requests).toBe(4);
  });
  it.each(['moved','wrong-repo','wrong-commit','expired','incomplete','network'])("keeps Commercial %s UNKNOWN", async mode => {
    fixture.mode=mode; expect(await readVerifiedGitHubCandidate('commercial')).toMatchObject({status:'UNKNOWN',sha:null,approvedForRelease:false,authorizedToDeploy:false});
  });
  it("verifies only the fixed Client Production ref", async () => {
    expect(await readVerifiedGitHubCandidate('client-production')).toMatchObject({instanceId:'client-production',status:'VERIFIED_SOURCE',ref:'refs/heads/client/approval-safety-20261030',sha:'a'.repeat(40),approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/client/approval-safety-20261030'); expect(fixture.paths[3]).toBe(fixture.paths[1]);
  });
  it.each(['moved','wrong-repo','wrong-commit','expired','incomplete','network'])("keeps Client Production %s UNKNOWN", async mode => {
    fixture.mode=mode; expect(await readVerifiedGitHubCandidate('client-production')).toMatchObject({status:'UNKNOWN',sha:null,approvedForRelease:false,authorizedToDeploy:false});
  });
  it('verifies a separately allowed candidate ref without replacing the source ref', async () => {
    const r=await readVerifiedGitHubCandidate('client-production','client-web-ios-2bdd6989');
    expect(r).toMatchObject({status:'VERIFIED_SOURCE',ref:'refs/heads/candidate/client-web-ios-2bdd6989',sha:'a'.repeat(40),approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/candidate/client-web-ios-2bdd6989');expect(fixture.paths[3]).toBe(fixture.paths[1]);
  });
  it('limits the newly approved DevTest candidate ref to its fixed target',async()=>{
    const r=await readVerifiedGitHubCandidate('development-test','devtest-web-readiness-b11f5ff');expect(r).toMatchObject({status:'VERIFIED_SOURCE',ref:'refs/heads/candidate/devtest-web-readiness-b11f5ff',sha:'b11f5ff60486771beafc87734e4f55bef94d020d',approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/candidate/devtest-web-readiness-b11f5ff');
    expect((await readVerifiedGitHubCandidate('client-production','devtest-web-readiness-b11f5ff')).status).toBe('CONFIGURATION_REQUIRED');
  });
  it('reports the DevTest candidate as not published only after checking the known source',async()=>{
    fixture.mode='not-published';const r=await readVerifiedGitHubCandidate('development-test','devtest-web-readiness-b11f5ff');expect(r).toMatchObject({status:'NOT_PUBLISHED',sha:null,approvedForRelease:false,authorizedToDeploy:false});expect(fixture.requests).toBe(5);
  });
  it('reports absence only after two 404s and stable access to the fixed source ref', async () => {
    fixture.mode='not-published';const r=await readVerifiedGitHubCandidate('client-production','client-web-ios-2bdd6989');
    expect(r).toMatchObject({status:'NOT_PUBLISHED',sha:null,ref:'refs/heads/candidate/client-web-ios-2bdd6989',approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.requests).toBe(5);expect(fixture.paths[1]).toBe(fixture.paths[3]);expect(fixture.paths[2]).toBe(fixture.paths[4]);expect(JSON.stringify(r)).not.toContain('synthetic-secret');
  });
  it.each(['source-denied','source-moved','wrong-repo-missing','appears','moved','expired','forbidden','incomplete','network'])("keeps candidate %s UNKNOWN", async mode => {
    fixture.mode=mode;expect(await readVerifiedGitHubCandidate('client-production','client-web-ios-2bdd6989')).toMatchObject({status:'UNKNOWN',sha:null,approvedForRelease:false,authorizedToDeploy:false});
  });
  it('rejects arbitrary ref selectors and wrong instance before reading credentials', async () => {
    for(const [id,key] of [['client-production','refs/heads/other'],['client-production','__proto__'],['commercial','client-web-ios-2bdd6989']]) expect((await readVerifiedGitHubCandidate(id,key)).status).toBe('CONFIGURATION_REQUIRED');
    expect(fixture.spawns).toBe(0);expect(fixture.requests).toBe(0);
  });
  it('binds an authenticated Web-only comparison to the fresh DevTest observation and stable ref', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    const result=await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true);
    expect(result).toMatchObject({status:'WEB_FILES_ONLY',candidateSha:'a'.repeat(40),baseSha:'b'.repeat(40),webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,authorizedToDeploy:false});
    expect(isTrustedDevtestWebDiff(result)).toBe(true);expect(fixture.paths).toContain('/repos/BogdanCruceru/barrels-hub/compare/'+'b'.repeat(40)+'...'+'a'.repeat(40)+'?per_page=100');expect(JSON.stringify(result)).not.toContain('synthetic-secret');
  });
  it('fails closed for a moved ref, an API change and invalid session or target', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='diff-api';expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).status).toBe('BLOCKED');
    fixture.mode='diff-moved';fixture.paths=[];expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).status).toBe('UNKNOWN');
    fixture.mode='valid';const count=fixture.requests;expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>false)).status).toBe('UNKNOWN');
    fixture.railway.environmentId='wrong';expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).status).toBe('UNKNOWN');expect(fixture.requests).toBe(count);
  });
});
