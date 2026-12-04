import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ mode: "valid", requests: 0, spawns: 0, paths: [] as string[], railway: null as any }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (value: unknown) => value === fixture.railway }));
vi.mock("node:child_process", async () => {
  const { EventEmitter } = await import("node:events"); const { PassThrough } = await import("node:stream");
  return { spawn: () => { fixture.spawns++; const child = new EventEmitter() as any; child.stdout = new PassThrough(); child.stdin = new PassThrough(); child.kill = () => {}; child.stdin.on("finish", () => { child.stdout.write("protocol=https\nhost=github.com\nusername=synthetic\npassword=synthetic-secret\n\n"); child.stdout.end(); setImmediate(() => child.emit("close", 0)); }); return child; } };
});
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  const { readFileSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const png = readFileSync("../web/public/pwa-192x192.png");
  const { execFileSync } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  const metadataPath = 'devtest-web-evidence/policy.json';
  const policy = readFileSync('../../tools/devtest-web-evidence/trust-policy-v1.json');
  const policySha = createHash('sha1').update('blob ' + policy.length + '\0').update(policy).digest('hex');
  const approvedWorkflow = execFileSync("git", ["cat-file", "blob", "98bed28b7af643af36bd4341dbdbca665d74e52b"]);
  return { request: (options: { path: string }, callback: (r: any) => void) => { const req = new EventEmitter() as any; req.destroy = () => req.emit("error", new Error("synthetic-secret")); req.end = () => setImmediate(() => {
    fixture.requests++; fixture.paths.push(options.path); if (fixture.mode === "network") { req.emit("error", new Error("synthetic-secret")); return; }
    const candidate = options.path.includes('/heads/candidate/'), client = options.path.includes('/heads/client/'), devtestCandidate=options.path.includes('/heads/candidate/devtest-web-readiness-b11f5ff');
    const missing = candidate && ['not-published','source-denied','source-moved','wrong-repo-missing'].includes(fixture.mode) || candidate && fixture.mode === 'appears' && fixture.requests === 2 || client && fixture.mode === 'source-denied';
    const res = new EventEmitter() as any; res.statusCode = fixture.mode === "expired" ? 401 : fixture.mode === 'forbidden' ? 403 : missing ? 404 : 200; callback(res);
    if (fixture.mode.startsWith("catalog-css")) {
      const css = "apps/web/src/card.css";
      const before = Buffer.from(".card {\n  padding: 4px;\n  background-image: url(same.png);\n}\n");
      const after = Buffer.from(before.toString("utf8").replace("4px", "6px")
        .replace("same.png", fixture.mode === "catalog-css-hidden" ? "other.png" : "same.png"));
      const blob = (bytes: Buffer) => ({ sha: createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"),
        encoding:"base64",size:bytes.length,content:bytes.toString("base64") });
      const base = options.path.endsWith("?per_page=1") ? "c".repeat(40) : "b".repeat(40);
      const next = blob(after), old = blob(before);
      const path = options.path;
      const response = path.endsWith("barrels-hub") ? {id:1332089315,full_name:"BogdanCruceru/barrels-hub",private:false}
        : path.includes("/git/ref/") ? {ref:"refs/" + path.split("/git/ref/")[1],object:{type:"commit",sha:"a".repeat(40)}}
        : path.includes("/git/commits/") ? {sha:"a".repeat(40)}
        : path.includes("/compare/") ? {status:"ahead",ahead_by:1,behind_by:0,total_commits:1,
          base_commit:{sha:base},merge_base_commit:{sha:base},commits:[{sha:"a".repeat(40)}],
          files:[{filename:css,status:"modified",sha:next.sha,additions:1,deletions:1,patch:"@@ -1 +1 @@\n-  padding: 4px;\n+  padding: 6px;"}]}
        : path.endsWith("/git/blobs/"+next.sha) ? next
        : path.includes("/contents/"+css+"?ref=") ? {...old,type:"file",path:css}
        : {};
      res.emit("data", Buffer.from(JSON.stringify(response))); res.emit("end"); return;
    }
    const paged = fixture.mode.startsWith('diff-paged'), secondPage = options.path.includes('&page=2');
    const commits = Array.from({length: 101}, (_, i) => ({sha:i === 100 ? 'a'.repeat(40) : (i + 1).toString(16).padStart(40,'0')}));
    const apiCompare=options.path.endsWith('?per_page=1'),comparisonBase=apiCompare?'c'.repeat(40):'b'.repeat(40);
    const staticMode=fixture.mode.startsWith('static-'),servedPng=Buffer.from(png);if(fixture.mode==='static-invalid-png')servedPng[100]=servedPng[100]!^1;
    const pngSha = createHash("sha1").update(`blob ${servedPng.length}\0`).update(servedPng).digest("hex");
    const comparison = { base_commit:{sha:comparisonBase},merge_base_commit:{sha:comparisonBase},status:'ahead',total_commits:paged?101:1,ahead_by:paged && fixture.mode==='diff-paged-inconsistent' && secondPage?102:paged?101:1,behind_by:0,commits:paged?(secondPage?commits.slice(100):commits.slice(0,100)):[{sha:'a'.repeat(40)}],files:[{filename:fixture.mode==='diff-api'||apiCompare&&fixture.mode==='api-parity-change'?'apps/api/src/main.ts':staticMode&&!apiCompare?'apps/web/public/pwa-192x192.png':'apps/web/index.html',status:'modified',...(staticMode&&!apiCompare?{sha:pngSha}:{})},...(fixture.mode==='static-mixed'&&!apiCompare?[{filename:'apps/web/src/App.tsx',status:'modified'}]:[])] };
    if(fixture.mode==='diff-behavior'&&!apiCompare)(comparison as any).files=[{filename:'apps/web/src/Feature.tsx',status:'modified',additions:1,deletions:1,patch:'@@ -1 +1 @@\n-old\n+await apiPost("/requests", payload)'}];
    const root='1'.repeat(40),apps='2'.repeat(40),web='3'.repeat(40),publicId='4'.repeat(40),treeMode=fixture.mode.startsWith('diff-tree')||staticMode||fixture.mode==='diff-behavior';
    const trees:Record<string,unknown>={
      [root]:{sha:root,truncated:false,tree:[{path:'Dockerfile.web',type:'blob',mode:'100644',sha:fixture.mode==='diff-tree-mismatch'?'f'.repeat(40):'e2da41984f56ab70af4a30a8580260886068c0c4'},{path:'Caddyfile',type:'blob',mode:'100644',sha:'880806f58fe509b159e844b4fdf3d91ae1f693ac'},{path:'apps',type:'tree',mode:'040000',sha:apps}]},
      [apps]:{sha:apps,truncated:false,tree:[{path:'web',type:'tree',mode:'040000',sha:web}]},
      [web]:{sha:web,truncated:false,tree:[{path:'railway.toml',type:'blob',mode:'100644',sha:'55de7d3e510a3587f5b3f92838cdcffda0153c0b'},{path:'public',type:'tree',mode:'040000',sha:publicId}]},
      [publicId]:{sha:publicId,truncated:fixture.mode==='static-truncated',tree:[{path:'pwa-192x192.png',type:'blob',mode:fixture.mode==='static-symlink'?'120000':'100644',sha:fixture.mode==='static-tree-mismatch'?'f'.repeat(40):pngSha}]}
    };
    const commercialIphone=fixture.mode.startsWith('commercial-iphone');
    if(commercialIphone)Object.assign(comparison,{base_commit:{sha:COMMERCIAL_IPHONE.baseline},merge_base_commit:{sha:COMMERCIAL_IPHONE.baseline},commits:[{sha:COMMERCIAL_IPHONE.candidate}],files:Object.entries(COMMERCIAL_IPHONE.files).map(([filename,value])=>({filename,...value,...(fixture.mode==='commercial-iphone-wrongblob'?{sha:'f'.repeat(40)}:{})}))});
    const clientIphone = fixture.mode.startsWith('client-iphone');
    if (clientIphone) Object.assign(comparison, { base_commit:{sha:'155039f0f8dc0459cdfb87ae109901376e760b7f'}, merge_base_commit:{sha:'155039f0f8dc0459cdfb87ae109901376e760b7f'}, status:'ahead',ahead_by:1,behind_by:0,total_commits:1,commits:[{sha:'2bdd69898676d6129fb0fd9cca08e9769fcc5f91'}], files:[{filename:'apps/web/src/styles.css',status:'modified',additions:25,deletions:0,sha:fixture.mode==='client-iphone-wrongblob'?'f'.repeat(40):'2ceec1e370b2e2728c0e8ff80e4cd608775aa7de'},{filename:'apps/web/src/ios-input-zoom.browser.spec.ts',status:'added',additions:204,deletions:0,sha:'b85bad922a160835d1399fe78fde697cb86515be'}] });
    if(fixture.mode==='client-iphone-extra') (comparison as any).files.push({filename:'apps/web/src/auth.ts',status:'modified',additions:1,deletions:1,sha:'e'.repeat(40)});
    // GitHub returns the Git blob bytes, independent of the checkout's CRLF conversion.
    const ciBytes = fixture.mode === 'ci-tampered' ? Buffer.from('unapproved workflow') : approvedWorkflow;
    const ciSha = createHash('sha1').update('blob ' + ciBytes.length + '\0').update(ciBytes).digest('hex');
    if (fixture.mode.startsWith('ci-') && !apiCompare) comparison.files.push({ filename: fixture.mode === 'ci-unknown' ? 'tools/devtest-web-evidence/unknown.js' : '.github/workflows/devtest-web-compatibility.yml', status: fixture.mode === 'ci-removed' ? 'removed' : 'added', sha: ciSha });
    if (options.path.includes('/branches/codex%2Fdevtest-web-verifier-policy') || options.path.includes('/contents/' + metadataPath)) {
      const metadata = options.path.includes('/contents/') ? { type: 'file', path: metadataPath, sha: policySha,
        size: policy.length, content: policy.toString('base64'), encoding: 'base64' } : options.path.includes('/rules/') ?
        ['update', 'non_fast_forward', 'deletion'].map(type => ({ type })) :
        { name: 'codex/devtest-web-verifier-policy', protected: true, commit: { sha: '1'.repeat(40) } };
      res.emit("data", Buffer.from(JSON.stringify(metadata))); res.emit("end");
      return;
    }
    const body = options.path.endsWith("/git/blobs/" + ciSha) ? {sha:ciSha,size:ciBytes.length,encoding:"base64",content:ciBytes.toString("base64")} : options.path.endsWith("barrels-hub") ? { id: ['wrong-repo','wrong-repo-missing'].includes(fixture.mode) ? 1 : 1332089315, full_name: "BogdanCruceru/barrels-hub", private: true } : options.path.includes('/compare/') ? comparison : options.path.includes('/git/trees/') ? trees[options.path.slice(-40)] : options.path.includes('/git/blobs/') ? {sha:pngSha,size:servedPng.length,encoding:'base64',content:fixture.mode==='static-bad-blob'?'AAAA':servedPng.toString('base64')} : options.path.includes('/git/commits/') ? { sha: commercialIphone?COMMERCIAL_IPHONE.candidate:clientIphone?'2bdd69898676d6129fb0fd9cca08e9769fcc5f91':fixture.mode === 'wrong-commit' ? 'b'.repeat(40) : options.path.endsWith('/b11f5ff60486771beafc87734e4f55bef94d020d') ? 'b11f5ff60486771beafc87734e4f55bef94d020d' : 'a'.repeat(40), ...(treeMode?{tree:{sha:root}}:{}) } : { ref: commercialIphone?COMMERCIAL_IPHONE.ref:options.path.includes('/heads/commercial/') ? 'refs/heads/commercial/v20-tls-release-20261105' : devtestCandidate ? 'refs/heads/candidate/devtest-web-readiness-b11f5ff' : candidate ? 'refs/heads/candidate/client-web-ios-2bdd6989' : client ? 'refs/heads/client/approval-safety-20261030' : 'refs/heads/codex/approval-no-self-20261030', object: { type: "commit", sha: commercialIphone?COMMERCIAL_IPHONE.candidate:clientIphone?'2bdd69898676d6129fb0fd9cca08e9769fcc5f91':fixture.mode === "moved" && fixture.requests === 4 || fixture.mode === 'source-moved' && client && fixture.requests === 5 || fixture.mode === 'diff-moved' && fixture.paths.some(path=>path.includes('/compare/')) ? "b".repeat(40) : devtestCandidate ? 'b11f5ff60486771beafc87734e4f55bef94d020d' : "a".repeat(40) } };
    if (clientIphone && options.path.includes('/git/commits/')) (body as any).sha='2bdd69898676d6129fb0fd9cca08e9769fcc5f91';
    if (clientIphone && (body as any).object) (body as any).object.sha='2bdd69898676d6129fb0fd9cca08e9769fcc5f91';
    res.emit("data", Buffer.from(fixture.mode === "incomplete" ? "{}" : JSON.stringify(body))); res.emit("end");
  }); return req; } };
});
import { readVerifiedGitHubCandidate, readVerifiedCommercialIphoneDiff, readVerifiedWebOnlyDiff, readVerifiedDevtestWebDiff, isTrustedDevtestWebDiff } from "./github-candidate";
import { APPROVED_READ_ONLY_TARGETS, passiveCatalogSelection } from "./approved-read-only-targets";
beforeEach(() => { fixture.mode = "valid"; fixture.requests = 0; fixture.spawns = 0; fixture.paths = []; fixture.railway = null; });
describe("fixed GitHub transport with mocks only", () => {
  it.each(["development-test","commercial","client-production"])("verifies complete before/after CSS bytes for new %s refs", async id => {
    fixture.mode="catalog-css";
    const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!;
    const ref=`refs/heads/candidate/web/${id}/synthetic`;
    const github=await readVerifiedGitHubCandidate(id,passiveCatalogSelection,true,ref);
    expect(github).toMatchObject({ref,sha:"a".repeat(40),status:"VERIFIED_SOURCE"});
    fixture.railway={instanceId:id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_PROJECT_TOKEN",
      provenance:"VERIFIED",authorizedToDeploy:false,observedAt:new Date().toISOString(),
      services:{api:{serviceId:target.apiServiceId,id:"11111111-1111-4111-8111-111111111111",state:"SUCCESS",sha:"c".repeat(40)},
        web:{serviceId:target.webServiceId,state:"SUCCESS",sha:"b".repeat(40)}}};
    const read=()=>readVerifiedWebOnlyDiff(id,github,fixture.railway,passiveCatalogSelection,undefined,()=>true,ref);
    expect(await read(), fixture.paths.join("\n")).toMatchObject({status:"WEB_FILES_ONLY",targetId:id,apiSourceParity:"MATCH",passiveCss:"VERIFIED"});
    fixture.mode="catalog-css-hidden";
    expect(await read()).toMatchObject({passiveCss:"UNKNOWN",compatibility:null});
    expect((await readVerifiedGitHubCandidate(id,passiveCatalogSelection,true,"refs/heads/main")).status).toBe("CONFIGURATION_REQUIRED");
  });
  it('separates only reviewed exact-byte CI introduction while retaining every runtime gate', async () => {
    const github=await readVerifiedGitHubCandidate(), t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!, now=Date.now();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-4111-8111-111111111111',state:'SUCCESS',sha:'c'.repeat(40)},web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='ci-pinned';expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({status:'WEB_FILES_ONLY',reviewedCiFiles:1,authorizedToDeploy:false});
    for(const mode of ['ci-tampered','ci-removed','ci-unknown']) {fixture.mode=mode;expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({status:'BLOCKED',reviewedCiFiles:0,authorizedToDeploy:false});}
  });

  it('binds behavior classification to the authenticated candidate and active API without attesting test results', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now(),id='11111111-1111-1111-1111-111111111111';
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:t.apiServiceId,id,state:'SUCCESS',sha:'c'.repeat(40)},web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='diff-behavior';const proof=await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true);
    expect(isTrustedDevtestWebDiff(proof)).toBe(true);expect(proof).toMatchObject({candidateSha:'a'.repeat(40),apiSourceSha:'c'.repeat(40),apiSourceDeploymentId:id,apiSourceParity:'MATCH',reviewedBuildInputs:'MATCH',webBehavior:{status:'BEHAVIOR',reason:'COMPATIBILITY_TESTS_REQUIRED',categories:['REACT_UI'],authorizedToDeploy:false},authorizedToDeploy:false});
    expect(JSON.stringify(proof)).not.toMatch(/payload|Feature|apiPost|synthetic-secret/);
  });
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
  it('reads every DevTest commit page and rejects contradictory pages', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='diff-paged';expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).status).toBe('WEB_FILES_ONLY');
    expect(fixture.paths.filter(path=>path.includes('/compare/'))).toHaveLength(2);
    fixture.mode='diff-paged-inconsistent';expect((await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).status).toBe('UNKNOWN');
  });
  it('collects candidate-bound reviewed build inputs without making a compatibility claim', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='diff-tree';const proof=await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true);
    expect(proof).toMatchObject({status:'WEB_FILES_ONLY',reviewedBuildInputs:'MATCH',staticReadinessMarkerOnly:false,authorizedToDeploy:false});
    expect(isTrustedDevtestWebDiff(proof)).toBe(true);
    fixture.mode='diff-tree-mismatch';expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({status:'WEB_FILES_ONLY',reviewedBuildInputs:'UNKNOWN',authorizedToDeploy:false});
  });
  it('binds API-source comparison to the active DevTest API identity and candidate', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now(),id='11111111-1111-1111-1111-111111111111';
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:t.apiServiceId,id,state:'SUCCESS',sha:'c'.repeat(40)},web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    const proof=await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true);
    expect(proof).toMatchObject({apiSourceParity:'MATCH',apiSourceSha:'c'.repeat(40),apiSourceDeploymentId:id,authorizedToDeploy:false});
    expect(fixture.paths).toContain('/repos/BogdanCruceru/barrels-hub/compare/'+'c'.repeat(40)+'...'+'a'.repeat(40)+'?per_page=1');
    fixture.mode='api-parity-change';expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({apiSourceParity:'DIFFERENT',authorizedToDeploy:false});
    fixture.railway.services.api.serviceId=t.webServiceId;expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({apiSourceParity:'UNKNOWN',apiSourceSha:null,authorizedToDeploy:false});
  });
  it('proves static icons only from the exact candidate tree and verified PNG blob', async () => {
    const github=await readVerifiedGitHubCandidate(),t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now(),id='11111111-1111-1111-1111-111111111111';
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:t.apiServiceId,id,state:'SUCCESS',sha:'c'.repeat(40)},web:{serviceId:t.webServiceId,state:'SUCCESS',sha:'b'.repeat(40)}}};
    fixture.mode='static-good'; const proof=await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true);
    expect(proof).toMatchObject({status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:false,staticIcons:{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'},reviewedBuildInputs:'MATCH',apiSourceParity:'MATCH',candidateSha:'a'.repeat(40),apiSourceDeploymentId:id});
    expect(isTrustedDevtestWebDiff(proof)).toBe(true);expect(fixture.paths.some(path=>path.includes('/git/blobs/'))).toBe(true);expect(JSON.stringify(proof)).not.toContain('synthetic-secret');
    for(const mode of ['static-symlink','static-truncated','static-tree-mismatch']) {fixture.mode=mode;expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({staticIcons:{status:'UNKNOWN',reason:'ASSET_PROOF_UNAVAILABLE'}});}
    fixture.mode='static-bad-blob';expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({staticIcons:{status:'UNKNOWN',reason:'ASSET_PROOF_UNAVAILABLE'}});
    fixture.mode='static-invalid-png';expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({staticIcons:{status:'NOT_STATIC',reason:'INVALID_PNG'}});
    fixture.mode='static-mixed';fixture.paths=[];expect(await readVerifiedDevtestWebDiff(github,fixture.railway,'source',now+60000,()=>true)).toMatchObject({staticIcons:{status:'NOT_STATIC',reason:'UNSUPPORTED_CHANGE'}});expect(fixture.paths.some(path=>path.includes('/git/blobs/'))).toBe(false);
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

describe('authenticated Client iPhone source proof',()=>{
 it.each(['client-iphone','client-iphone-wrongblob','client-iphone-extra'])('binds exact accepted source without admitting %s substitutions',async mode=>{
 fixture.mode=mode;const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='client-production')!,now=Date.now(),selection='client-web-ios-2bdd6989';
 const github=await readVerifiedGitHubCandidate(target.id,selection);
 fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:target.apiServiceId,id:'538f3377-84e6-41e0-b1d6-b254f1b0ba5a',state:'SUCCESS',sha:'155039f0f8dc0459cdfb87ae109901376e760b7f'},web:{serviceId:target.webServiceId,state:'SUCCESS',sha:'155039f0f8dc0459cdfb87ae109901376e760b7f'}}};
 const proof=await readVerifiedWebOnlyDiff(target.id,github,fixture.railway,selection,now+120000,()=>true);
 expect(proof).toMatchObject({status:'WEB_FILES_ONLY',clientIphone:mode==='client-iphone'});expect(isTrustedDevtestWebDiff(proof)).toBe(true);expect(isTrustedDevtestWebDiff({...proof})).toBe(false);
 });
});

describe('Commercial authenticated read-only diff',()=>{
 it.each(['commercial-iphone','commercial-iphone-wrongblob'])('binds %s to exact Commercial identities without execution',async mode=>{
  fixture.mode=mode;const c=COMMERCIAL_IPHONE,t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='commercial')!,now=Date.now();const github=await readVerifiedGitHubCandidate(t.id,c.selection);
  fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-4111-8111-111111111111',state:'SUCCESS',sha:c.baseline},web:{serviceId:t.webServiceId,state:'SUCCESS',sha:c.baseline}}};
  const proof=await readVerifiedCommercialIphoneDiff(github,fixture.railway,c.selection,now+60000,()=>true);expect(proof).toMatchObject({status:'WEB_FILES_ONLY',commercialIphone:mode==='commercial-iphone',apiSourceSha:c.baseline,authorizedToDeploy:false});expect(isTrustedDevtestWebDiff(proof)).toBe(true);expect(isTrustedDevtestWebDiff({...proof})).toBe(false);
  const shared = await readVerifiedWebOnlyDiff('commercial', github, fixture.railway, c.selection, now + 60000, () => true);
  expect(shared).toMatchObject({status:'WEB_FILES_ONLY',commercialIphone:mode==='commercial-iphone',authorizedToDeploy:false});
  fixture.railway.services.api.sha='a'.repeat(40);
  const reads=fixture.requests;
  expect(await readVerifiedCommercialIphoneDiff(github,fixture.railway,c.selection,now+60000,()=>true)).toMatchObject({status:'UNKNOWN'});
  expect(await readVerifiedWebOnlyDiff('commercial',github,fixture.railway,c.selection,now+60000,()=>true)).toMatchObject({status:'UNKNOWN'});
  expect(fixture.requests).toBe(reads);
 });
});
