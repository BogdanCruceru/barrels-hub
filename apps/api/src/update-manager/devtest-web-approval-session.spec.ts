import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { createExactShaHttpTestDouble } from "./railway-exact-sha-http";

const fixture=vi.hoisted(()=>({github:null as any,railway:null as any,recovery:null as any,history:null as any,smoke:null as any,authSmoke:null as any,connected:true,storeCalls:0,githubReads:0,railwayReads:0,healthReads:0,credentialReads:0,appSessionReads:0,appSmokeReads:0,appSessionFailure:'',trustRecovery:true,credentialWait:null as Promise<void>|null,credentialRelease:null as (()=>void)|null,railwayWait:null as Promise<void>|null,railwayRelease:null as (()=>void)|null}));
vi.mock("./github-candidate",()=>({readVerifiedGitHubCandidate:async()=>{fixture.githubReads++;return fixture.github},isTrustedGithubCandidate:(value:unknown)=>value===fixture.github}));
vi.mock("./browser-oauth",()=>({isTrustedBrowserObservation:(value:unknown)=>value===fixture.railway,isTrustedBrowserWebHistory:(value:unknown)=>!!value&&value===fixture.history}));
vi.mock("./https-health-collector",()=>({collectHttpsHealth:async()=>{fixture.healthReads++;return {status:"UNKNOWN",reason:"WEB_CONTENT_UNAUTHENTICATED",provenance:"UNVERIFIED",source:"HTTPS_COLLECTION",authorizedToDeploy:false}},collectDevtestWebSmoke:async()=>fixture.smoke,collectWebOnlySmoke:async()=>fixture.smoke,collectAuthenticatedWebSmoke:async(id:string,credential:{token:string})=>{fixture.appSmokeReads++;if(id!=='development-test'||credential.token!=='synthetic-app-session')throw Error('INVALID_SYNTHETIC_SESSION');return fixture.authSmoke},isTrustedDevtestWebSmoke:(value:unknown)=>!!value&&value===fixture.smoke,isTrustedAuthenticatedWebSmoke:(value:unknown)=>!!value&&value===fixture.authSmoke}));
// Only this test supplies a synthetic independent-recovery capability.
vi.mock("./devtest-recovery-plan",()=>({createDevtestRecoveryPlan:()=>fixture.recovery,isTrustedDevtestRecovery:(value:unknown)=>fixture.trustRecovery&&value===fixture.recovery}));
const servers:ReturnType<typeof createLocalStatusServer>[]=[],pass="synthetic-local-password-12345";
const dirs:string[]=[];
afterEach(async()=>{fixture.credentialRelease?.();fixture.railwayRelease?.();fixture.credentialRelease=null;fixture.railwayRelease=null;await Promise.all(servers.splice(0).map(server=>new Promise<void>(done=>server.close(()=>done()))));vi.useRealTimers();for(const dir of dirs.splice(0))if(dir.startsWith(resolve(process.cwd())+sep+'.web-approval-session-'))rmSync(dir,{recursive:true,force:true})});

async function setup(live=false){
  const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==="development-test")!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+25000).toISOString(),candidate="a".repeat(40);
  fixture.connected=true;fixture.storeCalls=0;fixture.githubReads=0;fixture.railwayReads=0;fixture.healthReads=0;fixture.credentialReads=0;fixture.appSessionReads=0;fixture.appSmokeReads=0;fixture.appSessionFailure='';fixture.trustRecovery=true;fixture.history=null;fixture.smoke=null;fixture.authSmoke=null;fixture.credentialWait=null;fixture.credentialRelease=null;fixture.railwayWait=null;fixture.railwayRelease=null;
  fixture.github={instanceId:target.id,status:"VERIFIED_SOURCE",repository:"BogdanCruceru/barrels-hub",ref:"refs/heads/codex/approval-no-self-20261030",sha:candidate,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:target.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"b".repeat(40),state:"SUCCESS"},web:{serviceId:target.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:"c".repeat(40),state:"SUCCESS"}}};
  fixture.recovery={provenance:"VERIFIED",targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,candidateSha:candidate,observedAt,expiresAt:new Date(now+120000).toISOString(),evidenceDigest:"d".repeat(64),webOnlyPolicy:{profile:"DEVTEST_WEB_ONLY",source:"PASS",files:"PASS",rollback:"PROVIDER_AVAILABLE"},checks:["backup_coverage","backup_integrity","object_storage","restore_test","schema_compatibility","web_configuration","recovery_and_rollback","health_verification"].map(id=>({id,status:"PASS"}))};
  const dir=mkdtempSync(join(resolve(process.cwd()),'.web-approval-session-'));dirs.push(dir);const file=join(dir,'synthetic.sqlite');
  const oauth={begin:async()=>"",close:()=>{fixture.connected=false},state:()=>fixture.connected?"CONNECTED" as const:"DISCONNECTED" as const,read:async()=>{fixture.railwayReads++;if(fixture.railwayWait)await fixture.railwayWait;return fixture.railway},readWebHistory:async()=>fixture.history};
  const fake=createExactShaHttpTestDouble({kind:"response",status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:"33333333-3333-3333-3333-333333333333"}})});
  const server=createLocalStatusServer(pass,"synthetic",undefined,oauth,undefined,()=>{fixture.storeCalls++;return new DevtestApprovalStore(file)},()=>readDevtestPendingOperations(file),async()=>{fixture.credentialReads++;if(fixture.credentialWait)await fixture.credentialWait;return "synthetic-project-token"},live?{enabled:true,fake,postSmoke:async()=>fixture.authSmoke}:undefined);servers.push(server);await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  const address=server.address();if(!address||typeof address==="string")throw Error("BIND_INVALID");const host=`127.0.0.1:${address.port}`;
  const send=(path:string,method="GET",headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:"127.0.0.1",port:address.port,path,method,headers:{host,...headers}},res=>{let body="";res.on("data",chunk=>body+=chunk);res.on("end",()=>done({status:res.statusCode!,body,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0]??""}))});req.on("error",fail);req.end()});
  const nav={"sec-fetch-site":"none","sec-fetch-mode":"navigate","sec-fetch-dest":"document",authorization:"Basic "+Buffer.from("operator:"+pass).toString("base64")};const cookie=(await send("/","GET",nav)).cookie;fixture.connected=true;
  const headers={"sec-fetch-site":"same-origin","sec-fetch-mode":"cors","sec-fetch-dest":"empty",cookie},postHeaders={...headers,origin:`http://${host}`,"x-update-manager-request":"1","content-length":"0"};
  return {candidate,now,file,fake,server,oauth,host,port:address.port,send,get:(path:string)=>send(path,"GET",headers),post:(path:string)=>send(path,"POST",postHeaders),headers,postHeaders};
}

describe("DevTest Web-only approval in one authenticated synthetic operator session",()=>{
  it("requires authenticated session, CSRF and independent recovery evidence",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    const {cookie: _cookie, ...anonymous}=s.postHeaders;expect((await s.send(path,'POST',anonymous)).status).toBe(401);
    expect((await s.send('/devtest-web-install','POST',anonymous)).status).toBe(401);
    expect((await s.send('/devtest-web-install','POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    expect((await s.post('/devtest-web-install')).status).toBe(403);
    await s.get('/github-candidate');await s.get('/live-status/development-test');
    expect((await s.send(path,'POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    fixture.trustRecovery=false;expect((await s.post(path)).status).toBe(403);expect(fixture.storeCalls).toBe(0);
    expect((await s.get('/devtest-web-preflight')).body).toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');
  });
  it("rejects a wrong target or source even when provider-shaped data claims verification",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    fixture.railway.projectId='wrong';await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(403);
    fixture.railway.projectId=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!.projectId;fixture.github.ref='refs/heads/unapproved';
    await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(403);expect(fixture.storeCalls).toBe(0);
  });
  it("retains equivalent refreshed proofs after 30 seconds, but revokes on changed deployment identity",async()=>{
    vi.useFakeTimers({toFake:['Date']});const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    await s.get('/github-candidate');await s.get('/live-status/development-test');let report=JSON.parse((await s.get('/devtest-web-preflight')).body);
    expect(report).toMatchObject({confirmationAvailable:true,operatorApproval:'UNKNOWN',authorizedToDeploy:false,api:'UNCHANGED'});
    const accepted=await s.post(path);expect(accepted.status).toBe(200);expect(JSON.parse(accepted.body)).toMatchObject({state:'PREPARED_NOT_EXECUTED',persisted:true,api:'UNCHANGED',authorizedToDeploy:false});expect((await s.post(path)).status).toBe(409);
    expect(readDevtestPendingOperations(s.file)).toMatchObject({status:'AVAILABLE',operations:[{state:'PREPARED_NOT_EXECUTED',sha:s.candidate}],authorizedToDeploy:false});
    report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('SESSION_CONFIRMED');
    vi.setSystemTime(s.now+31000);report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');
    for(const proof of [fixture.github,fixture.railway]){proof.observedAt=new Date(s.now+31000).toISOString();proof.expiresAt=new Date(s.now+56000).toISOString()}
    await s.get('/github-candidate');await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report).toMatchObject({operatorApproval:'SESSION_CONFIRMED',authorizedToDeploy:false});
    fixture.railway.services.web.id='44444444-4444-4444-4444-444444444444';await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(1);
  });
  it("keeps installation disabled, then revokes approval on target change or logout",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const reads=[fixture.githubReads,fixture.railwayReads],disabled=await s.post('/devtest-web-install');expect(disabled.status).toBe(403);expect(JSON.parse(disabled.body)).toMatchObject({reason:'REAL_EXECUTOR_DISABLED',networkRequest:'NOT_SENT',authorizedToDeploy:false});expect([fixture.githubReads,fixture.railwayReads]).toEqual(reads);expect(fixture.credentialReads).toBe(0);
    expect(JSON.parse((await s.get('/devtest-web-result')).body)).toMatchObject({state:'PREPARED_NOT_EXECUTED',web:'UNKNOWN',api:'UNKNOWN',authorizedToDeploy:false});
    await s.get('/release-candidate-refs/client-production');expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');
    expect((await s.post('/devtest-web-install')).status).toBe(403);expect((await s.post('/devtest-web-execute')).status).toBe(405);expect((await s.post('/logout')).status).toBe(200);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(1);
  });
  it("requires a separate authenticated live confirmation and consumes it once with a sealed fake",async()=>{
    const s=await setup(true),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    expect(JSON.parse((await s.post('/devtest-web-install')).body).reason).toBe('LIVE_INSTALL_AUTHORIZATION_REQUIRED');
    expect((await s.send('/devtest-web-live-confirm','POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    const confirmed=await s.post('/devtest-web-live-confirm');expect(confirmed.status).toBe(200);expect(JSON.parse(confirmed.body)).toMatchObject({state:'LIVE_INSTALL_CONFIRMED',authorizedToDeploy:false});
    expect((await s.post('/devtest-web-live-confirm')).status).toBe(409);
    const results=await Promise.all([s.post('/devtest-web-install'),s.post('/devtest-web-install')]);expect(results.filter(r=>r.status===202)).toHaveLength(1);
    const accepted=JSON.parse(results.find(r=>r.status===202)!.body);expect(accepted).toMatchObject({outcome:'SIMULATED_UNVERIFIED',state:'RECONCILIATION_REQUIRED',api:'UNCHANGED',authorizedToDeploy:false});
    expect(s.fake.calls()).toHaveLength(1);expect(fixture.credentialReads).toBe(1);expect(JSON.stringify(results)).not.toContain('synthetic-project-token');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({state:'RECONCILIATION_REQUIRED'})]));
  });
  it("does not mutate if the operator connection closes while the credential prompt is pending",async()=>{
    const s=await setup(true);await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post('/devtest-web-approval?candidate='+s.candidate)).status).toBe(200);expect((await s.post('/devtest-web-live-confirm')).status).toBe(200);
    fixture.credentialWait=new Promise<void>(resolve=>{fixture.credentialRelease=resolve});
    const req=request({hostname:'127.0.0.1',port:s.port,path:'/devtest-web-install',method:'POST',headers:{host:s.host,...s.postHeaders}});req.on('error',()=>{});req.end();
    await vi.waitFor(()=>expect(fixture.credentialReads).toBe(1));req.destroy();await new Promise(done=>setTimeout(done,100));fixture.credentialRelease?.();fixture.credentialRelease=null;
    await vi.waitFor(()=>expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({state:'RECONCILIATION_REQUIRED'})])));
    await new Promise(done=>setTimeout(done,50));expect(s.fake.calls()).toHaveLength(0);
  });
  it("revokes when another candidate is selected through the existing release view",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    await s.get('/release-candidate-view?target=development-test&scope=WEB_ONLY&candidate='+'f'.repeat(40));
    expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(1);
  });
  it("rechecks authenticated Web and API observations without resolving an uncertain operation",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,'33333333-3333-3333-3333-333333333333')}finally{writer.close()}
    fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id='33333333-3333-3333-3333-333333333333';
    let report=JSON.parse((await s.get('/devtest-web-result')).body);expect(report).toMatchObject({state:'RECONCILIATION_REQUIRED',web:'OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED',api:'MATCHES_SESSION_APPROVED_BASELINE',health:'UNKNOWN',healthProvenance:'UNVERIFIED',smokeTests:'UNKNOWN',authorizedToDeploy:false});
    fixture.railway.services.api.sha='e'.repeat(40);report=JSON.parse((await s.get('/devtest-web-result')).body);expect(report.api).toBe('UNKNOWN');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:row.id,state:'RECONCILIATION_REQUIRED'})]));
    await s.post('/logout');expect((await s.get('/devtest-web-result')).status).toBe(401);
  });
  it.each(['SUCCESS','FAILED'] as const)('requires an explicit CSRF-protected review to audit a simulated %s result',async outcome=>{
    const s=await setup();await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post('/devtest-web-approval?candidate='+s.candidate)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const providerId='33333333-3333-3333-3333-333333333333',writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,providerId)}finally{writer.close()}
    const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();fixture.railway.observedAt=observedAt;fixture.railway.expiresAt=expiresAt;
    if(outcome==='SUCCESS'){fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id=providerId;}
    fixture.history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:fixture.railway.services.web.id,sha:fixture.railway.services.web.sha},recent:[{id:providerId,sha:s.candidate,status:outcome,createdAt:observedAt}]};
    fixture.smoke={status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:t.id,observedAt,expiresAt,authorizedToDeploy:false};
    const review=await s.get('/devtest-web-result');expect(review.status).toBe(200);expect(JSON.parse(review.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',reviewId:row.id,authorizedToDeploy:false});
    const path='/devtest-web-reconcile?id='+row.id;expect((await s.send(path,'POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    const result=await s.post(path);expect(result.status).toBe(200);expect(JSON.parse(result.body)).toMatchObject({state:outcome==='SUCCESS'?'RECONCILIATION_REQUIRED':'RECONCILED_FAILURE',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false,retry:'NEVER_AUTOMATIC'});
    expect(readDevtestPendingOperations(s.file).operations.length).toBe(outcome==='SUCCESS'?1:0);expect((await s.post(path)).status).toBe(403);expect(s.fake.calls()).toHaveLength(0);
  });
  it("supports read-only reconciliation after restart with an explicitly unverified local baseline",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,'33333333-3333-3333-3333-333333333333')}finally{writer.close()}
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id='33333333-3333-3333-3333-333333333333';
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>{throw Error('READ_ONLY_TEST')},()=>readDevtestPendingOperations(s.file));servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const read=(url:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path:url,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')};const login=await read('/',nav);fixture.connected=true;
    const same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie};const url='/devtest-pending-result?id='+row.id;
    expect((await read(url,{...same,origin:'http://evil.invalid'})).status).toBe(403);
    const result=await read(url,same);expect(result.status).toBe(200);expect(JSON.parse(result.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',baselineProvenance:'LOCAL_UNVERIFIED',web:'OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',health:'UNKNOWN',authorizedToDeploy:false});
    fixture.railway.services.api.sha='e'.repeat(40);expect(JSON.parse((await read(url,same)).body).api).toBe('UNKNOWN');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:row.id,state:'RECONCILIATION_REQUIRED'})]));
  });
  it.each(['development-test','client-production'] as const)('requires an independently authenticated baseline after a %s restart',async targetId=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===targetId)!,now=Date.now(),created=now-2000,dispatch=now-1000,expiry=now+30000,hash='d'.repeat(64),providerId='33333333-3333-3333-3333-333333333333';
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(targetId,s.candidate,expiry,hash,baseline,created);writer.claimWebOnlyIntent(targetId,operation.intentId,operation.approvalId,s.candidate,hash,expiry,dispatch);writer.recordWebOnlyReceipt(targetId,operation.intentId,operation.approvalId,s.candidate,hash,providerId);writer.close();
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;
    const observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();
    fixture.railway={instanceId:targetId,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:baseline.apiDeploymentId,sha:baseline.apiSha,state:'SUCCESS'},web:{serviceId:t.webServiceId,id:providerId,sha:s.candidate,state:'SUCCESS'}}};
    fixture.history={targetId,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:providerId,sha:s.candidate},recent:[{id:providerId,sha:s.candidate,status:'SUCCESS',createdAt:observedAt}]};
    fixture.smoke={targetId,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};fixture.authSmoke={targetId,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>new DevtestApprovalStore(s.file),()=>readDevtestPendingOperations(s.file),undefined,{enabled:true,fake:s.fake,postSmoke:async()=>fixture.authSmoke});servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const send=(path:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path,method,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')},login=await send('/','GET',nav);fixture.connected=true;
    const same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie},path='/web-only-result?id='+operation.intentId;
    expect((await send(path,'GET',{...same,origin:'http://evil.invalid'})).status).toBe(403);
    const reviewed=await send(path,'GET',same);expect(reviewed.status).toBe(200);expect(JSON.parse(reviewed.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',baselineProvenance:'LOCAL_UNVERIFIED',reviewBlocker:'PRE_DISPATCH_BASELINE_NOT_INDEPENDENTLY_AUTHENTICATED',providerDisposition:'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED',authenticatedSmoke:'VERIFIED',authorizedToDeploy:false});
    const post={...same,origin:`http://${host}`,'x-update-manager-request':'1','content-length':'0'},audit=await send('/web-only-reconcile?id='+operation.intentId,'POST',post);expect(audit.status).toBe(200);expect(JSON.parse(audit.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false});
    const check=new DevtestApprovalStore(s.file);try{expect(()=>check.recordWebOnlyOperation(targetId,s.candidate,Date.now()+30000,hash,baseline)).toThrow('INTENT_BLOCKED')}finally{check.close()}
    expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
  });
  it.each([false,true])('requires a fresh authenticated session and review after restart with live mode %s',async live=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),created=now-3000,dispatch=now-2000,expiry=now+30000,hash='d'.repeat(64),providerId='33333333-3333-3333-3333-333333333333';
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(t.id,s.candidate,expiry,hash,baseline,created);writer.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,s.candidate,hash,expiry,dispatch);writer.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,s.candidate,hash,providerId);writer.close();
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;
    const observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:baseline.apiDeploymentId,sha:baseline.apiSha,state:'SUCCESS'},web:{serviceId:t.webServiceId,id:providerId,sha:s.candidate,state:'SUCCESS'}}};
    fixture.history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:providerId,sha:s.candidate},historyCoverage:'ORDERED_PREFIX',recent:[{id:providerId,sha:s.candidate,status:'SUCCESS',createdAt:observedAt},{id:baseline.webDeploymentId,sha:baseline.webSha,status:'REMOVED',createdAt:new Date(created-1000).toISOString()}]};
    fixture.smoke={targetId:t.id,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};fixture.authSmoke={targetId:t.id,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>new DevtestApprovalStore(s.file),()=>readDevtestPendingOperations(s.file),live?async()=>{fixture.credentialReads++;throw Error('MUST_NOT_DISPATCH')}:undefined,{enabled:live,projectCredentialCheck:async()=>{throw Error('MUST_NOT_DISPATCH')},appSession:async()=>{fixture.appSessionReads++;if(fixture.appSessionFailure)throw Object.assign(Error('APPLICATION_AUTH_UNAVAILABLE'),{diagnostic:fixture.appSessionFailure});return {token:'synthetic-app-session',userId:'11111111-1111-1111-1111-111111111111'}}});servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const send=(path:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path,method,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const path='/web-only-result?id='+operation.intentId,same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'};expect((await send(path,'GET',same)).status).toBe(401);
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')},login=await send('/','GET',nav);fixture.connected=true;
    const session={...same,cookie:login.cookie},post={...session,origin:`http://${host}`,'x-update-manager-request':'1','content-length':'0'};expect((await send('/web-only-install','POST',post)).status).toBe(403);expect((await send('/web-only-oneclick','POST',post)).status).toBe(403);fixture.history.historyCoverage='UNKNOWN';expect(JSON.parse((await send(path,'GET',session)).body)).toMatchObject({baselineProvenance:'LOCAL_UNVERIFIED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:'SESSION_NOT_ATTEMPTED'});expect(fixture.appSessionReads).toBe(0);
    fixture.history.historyCoverage='ORDERED_PREFIX';
    for(const code of ['SESSION_VAULT_UNAVAILABLE','SESSION_DIALOG_UNAVAILABLE','SESSION_DIALOG_START_FAILED','SESSION_DIALOG_PROCESS_FAILED','SESSION_DIALOG_CANCELLED','SESSION_DIALOG_TIMEOUT','SESSION_DIALOG_INVALID_RESPONSE','SESSION_AUTH_UNAVAILABLE','SYNTHETIC_PRIVATE_FAILURE']){
      fixture.appSessionFailure=code;const failed=await send(path,'GET',session);expect(failed.status).toBe(200);expect(JSON.parse(failed.body)).toMatchObject({baselineProvenance:'PROVIDER_CORROBORATED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:code==='SYNTHETIC_PRIVATE_FAILURE'?'SESSION_AUTH_UNAVAILABLE':code});expect(failed.body).not.toContain('SYNTHETIC_PRIVATE_FAILURE');
    }
    fixture.appSessionFailure='SESSION_DIALOG_START_FAILED';const originalRead=s.oauth.read;let reads=0;
    s.oauth.read=async()=>{if(++reads===2)throw Error('SYNTHETIC_PRIVATE_FAILURE');return originalRead()};
    const laterFailure=await send(path,'GET',session);expect(laterFailure.status).toBe(503);expect(laterFailure.body).toBe('SESSION_DIALOG_START_FAILED');s.oauth.read=originalRead;
    fixture.appSessionFailure='';const review=await send(path,'GET',session);expect(review.status).toBe(200);expect(JSON.parse(review.body)).toMatchObject({baselineProvenance:'PROVIDER_CORROBORATED',state:'RECONCILIATION_REQUIRED',authenticatedSmoke:'VERIFIED',appSessionDiagnostic:'SESSION_AVAILABLE',executionMode:live?'LIVE_DEVTEST_CONFIGURED':'OFFLINE_ONLY',authorizedToDeploy:false});
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(1);
    const url='/web-only-reconcile?id='+operation.intentId;
    expect((await send(url,'POST',{...post,origin:'http://evil.invalid'})).status).toBe(403);
    expect(JSON.parse((await send(url,'POST',post)).body)).toMatchObject({state:'VERIFIED_SUCCESS',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false});
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);expect((await send(url,'POST',post)).status).toBe(403);expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);expect(fixture.appSessionReads).toBe(11);expect(fixture.appSmokeReads).toBe(1);expect(JSON.stringify(review)).not.toContain('synthetic-app-session');
  });
  it('blocks simultaneous checks and reconciliation for the same recorded operation',async()=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),hash='d'.repeat(64);
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(t.id,s.candidate,now+30000,hash,baseline,now-3000);writer.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,s.candidate,hash,now+30000,now-2000);writer.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,s.candidate,hash,'33333333-3333-3333-3333-333333333333');writer.close();
    fixture.railwayWait=new Promise<void>(resolve=>{fixture.railwayRelease=resolve});const before=fixture.railwayReads,url='/web-only-result?id='+operation.intentId,first=s.get(url);
    await vi.waitFor(()=>expect(fixture.railwayReads).toBe(before+1));
    expect(await s.get(url)).toMatchObject({status:409,body:'RESULT_CHECK_IN_PROGRESS'});
    expect(await s.post('/web-only-reconcile?id='+operation.intentId)).toMatchObject({status:409,body:'RESULT_CHECK_IN_PROGRESS'});
    fixture.railwayRelease?.();fixture.railwayRelease=null;expect((await first).status).toBe(200);
    expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:operation.intentId,state:'DISPATCH_RECORDED'})]));
  });
  it("does not request Web health after the authenticated session is closed",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at))}finally{writer.close()}
    fixture.railwayWait=new Promise<void>(resolve=>{fixture.railwayRelease=resolve});const before=fixture.railwayReads,pending=s.get('/devtest-web-result');await vi.waitFor(()=>expect(fixture.railwayReads).toBe(before+1));
    expect((await s.post('/logout')).status).toBe(200);fixture.railwayRelease?.();fixture.railwayRelease=null;expect((await pending).status).toBe(409);expect(fixture.healthReads).toBe(0);
  });
  it("expires approval with recovery evidence and rejects an expired operator session",async()=>{
    vi.useFakeTimers({toFake:['Date']});const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    vi.setSystemTime(s.now+120001);expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect((await s.post(path)).status).toBe(403);
    vi.setSystemTime(s.now+15*60000+1);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(1);
  });
});
