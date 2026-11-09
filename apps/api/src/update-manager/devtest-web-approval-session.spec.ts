import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";

const fixture=vi.hoisted(()=>({github:null as any,railway:null as any,recovery:null as any,connected:true,storeCalls:0,trustRecovery:true}));
vi.mock("./github-candidate",()=>({readVerifiedGitHubCandidate:async()=>fixture.github,isTrustedGithubCandidate:(value:unknown)=>value===fixture.github}));
vi.mock("./browser-oauth",()=>({isTrustedBrowserObservation:(value:unknown)=>value===fixture.railway}));
// Only this test supplies a synthetic independent-recovery capability.
vi.mock("./devtest-recovery-plan",()=>({createDevtestRecoveryPlan:()=>fixture.recovery,isTrustedDevtestRecovery:(value:unknown)=>fixture.trustRecovery&&value===fixture.recovery}));
const servers:ReturnType<typeof createLocalStatusServer>[]=[],pass="synthetic-local-password-12345";
afterEach(async()=>{await Promise.all(servers.splice(0).map(server=>new Promise<void>(done=>server.close(()=>done()))));vi.useRealTimers()});

async function setup(){
  const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==="development-test")!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+25000).toISOString(),candidate="a".repeat(40);
  fixture.connected=true;fixture.storeCalls=0;fixture.trustRecovery=true;
  fixture.github={instanceId:target.id,status:"VERIFIED_SOURCE",repository:"BogdanCruceru/barrels-hub",ref:"refs/heads/codex/approval-no-self-20261030",sha:candidate,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:target.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"b".repeat(40),state:"SUCCESS"},web:{serviceId:target.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:"c".repeat(40),state:"SUCCESS"}}};
  fixture.recovery={provenance:"VERIFIED",targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,candidateSha:candidate,observedAt,expiresAt:new Date(now+120000).toISOString(),evidenceDigest:"d".repeat(64),checks:["backup_coverage","backup_integrity","object_storage","restore_test","schema_compatibility","web_configuration","recovery_and_rollback"].map(id=>({id,status:"PASS"}))};
  const oauth={begin:async()=>"",close:()=>{fixture.connected=false},state:()=>fixture.connected?"CONNECTED" as const:"DISCONNECTED" as const,read:async()=>fixture.railway};
  const server=createLocalStatusServer(pass,"synthetic",undefined,oauth,undefined,()=>{fixture.storeCalls++;throw Error("REAL_JOURNAL_NOT_ALLOWED")},()=>({status:"NO_JOURNAL",operations:[],authorizedToDeploy:false}));servers.push(server);await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  const address=server.address();if(!address||typeof address==="string")throw Error("BIND_INVALID");const host=`127.0.0.1:${address.port}`;
  const send=(path:string,method="GET",headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:"127.0.0.1",port:address.port,path,method,headers:{host,...headers}},res=>{let body="";res.on("data",chunk=>body+=chunk);res.on("end",()=>done({status:res.statusCode!,body,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0]??""}))});req.on("error",fail);req.end()});
  const nav={"sec-fetch-site":"none","sec-fetch-mode":"navigate","sec-fetch-dest":"document",authorization:"Basic "+Buffer.from("operator:"+pass).toString("base64")};const cookie=(await send("/","GET",nav)).cookie;fixture.connected=true;
  const headers={"sec-fetch-site":"same-origin","sec-fetch-mode":"cors","sec-fetch-dest":"empty",cookie},postHeaders={...headers,origin:`http://${host}`,"x-update-manager-request":"1","content-length":"0"};
  return {candidate,now,send,get:(path:string)=>send(path,"GET",headers),post:(path:string)=>send(path,"POST",postHeaders),headers,postHeaders};
}

describe("DevTest Web-only approval in one authenticated synthetic operator session",()=>{
  it("requires authenticated session, CSRF and independent recovery evidence",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    const {cookie: _cookie, ...anonymous}=s.postHeaders;expect((await s.send(path,'POST',anonymous)).status).toBe(401);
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
    const accepted=await s.post(path);expect(accepted.status).toBe(200);expect(JSON.parse(accepted.body)).toMatchObject({state:'SESSION_APPROVAL_ONLY',persisted:false,authorizedToDeploy:false});expect((await s.post(path)).status).toBe(409);
    report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('SESSION_CONFIRMED');
    vi.setSystemTime(s.now+31000);report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');
    for(const proof of [fixture.github,fixture.railway]){proof.observedAt=new Date(s.now+31000).toISOString();proof.expiresAt=new Date(s.now+56000).toISOString()}
    await s.get('/github-candidate');await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report).toMatchObject({operatorApproval:'SESSION_CONFIRMED',authorizedToDeploy:false});
    fixture.railway.services.web.id='44444444-4444-4444-4444-444444444444';await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(0);
  });
  it("revokes on target change or logout and does not expose a Web execution route",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    await s.get('/release-candidate-refs/client-production');expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');
    expect((await s.post('/devtest-web-execute')).status).toBe(405);expect((await s.post('/logout')).status).toBe(200);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(0);
  });
  it("revokes when another candidate is selected through the existing release view",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    await s.get('/release-candidate-view?target=development-test&scope=WEB_ONLY&candidate='+'f'.repeat(40));
    expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(0);
  });
  it("expires approval with recovery evidence and rejects an expired operator session",async()=>{
    vi.useFakeTimers({toFake:['Date']});const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    vi.setSystemTime(s.now+120001);expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect((await s.post(path)).status).toBe(403);
    vi.setSystemTime(s.now+15*60000+1);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(0);
  });
});
