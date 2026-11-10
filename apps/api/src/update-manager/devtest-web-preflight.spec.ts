import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";

const f=vi.hoisted(()=>({github:null as any,railway:null as any,connected:true,storeCalls:0}));
vi.mock("./github-candidate",()=>({readVerifiedGitHubCandidate:async()=>f.github,isTrustedGithubCandidate:(value:unknown)=>value===f.github}));
vi.mock("./browser-oauth",()=>({isTrustedBrowserObservation:(value:unknown)=>value===f.railway}));
vi.mock("./https-health-collector",()=>({collectDevtestWebSmoke:async()=>null,isTrustedDevtestWebSmoke:()=>false,collectHttpsHealth:async()=>({status:'UNKNOWN',authorizedToDeploy:false})}));
const servers:ReturnType<typeof createLocalStatusServer>[]=[], pass="synthetic-read-only-password";
afterEach(async()=>{await Promise.all(servers.splice(0).map(server=>new Promise<void>(done=>server.close(()=>done()))))});
async function setup(){
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==="development-test")!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+25000).toISOString(),sha="a".repeat(40);
  f.connected=true;f.storeCalls=0;f.github={instanceId:t.id,status:"VERIFIED_SOURCE",repository:"BogdanCruceru/barrels-hub",ref:"refs/heads/codex/approval-no-self-20261030",sha,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  f.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,provenance:"VERIFIED",source:"RAILWAY_OAUTH",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"b".repeat(40),state:"SUCCESS"},web:{serviceId:t.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha,state:"SUCCESS"}}};
  const oauth={begin:async()=>"",close:()=>{f.connected=false},state:()=>f.connected?"CONNECTED" as const:"DISCONNECTED" as const,read:async()=>f.railway};
  const server=createLocalStatusServer(pass,"synthetic",undefined,oauth,undefined,()=>{f.storeCalls++;throw Error("JOURNAL_NOT_ALLOWED")},()=>({status:"NO_JOURNAL",operations:[],authorizedToDeploy:false}));servers.push(server);await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  const address=server.address();if(!address||typeof address==="string")throw Error("BIND_INVALID");const host=`127.0.0.1:${address.port}`;
  const send=(path:string,method="GET",headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:"127.0.0.1",port:address.port,path,method,headers:{host,...headers}},res=>{let body="";res.on("data",chunk=>body+=chunk);res.on("end",()=>done({status:res.statusCode!,body,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0]??""}))});req.on("error",fail);req.end()});
  const nav={"sec-fetch-site":"none","sec-fetch-mode":"navigate","sec-fetch-dest":"document",authorization:"Basic "+Buffer.from("operator:"+pass).toString("base64")};const cookie=(await send("/","GET",nav)).cookie;f.connected=true;
  const headers={"sec-fetch-site":"same-origin","sec-fetch-mode":"cors","sec-fetch-dest":"empty",cookie};return {send,get:(path:string)=>send(path,"GET",headers),headers};
}
describe("authenticated DevTest Web-only preflight",()=>{
  it("reports the active SHA without approving, journaling or exposing an execution route",async()=>{
    const s=await setup();expect((await s.send('/devtest-web-preflight','GET',{'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'})).status).toBe(401);
    await s.get('/github-candidate');await s.get('/live-status/development-test');const result=JSON.parse((await s.get('/devtest-web-preflight')).body);
    expect(result).toMatchObject({scope:'WEB_ONLY',api:'UNCHANGED',candidateSha:'a'.repeat(40),currentWebSha:'a'.repeat(40),currentApiSha:'b'.repeat(40),updateStatus:'NO_UPDATE_NECESSARY',verdict:'BLOCKED',authorizedToDeploy:false,networkRequest:'NOT_SENT'});
    expect(result.stops).toEqual(expect.arrayContaining(['CANDIDATE_ALREADY_ACTIVE','BACKUP_UNVERIFIED','RESTORE_UNVERIFIED','SCHEMA_UNVERIFIED','WEB_CONFIGURATION_UNVERIFIED','REAL_EXECUTOR_DISABLED']));
    expect((await s.send('/devtest-web-execute','POST',{...s.headers,origin:'http://127.0.0.1','x-update-manager-request':'1','content-length':'0'})).status).toBe(405);expect(f.storeCalls).toBe(0);
  });
  it("keeps the GitHub proof separate when Railway is disconnected or mismatched",async()=>{
    const s=await setup();await s.get('/github-candidate');f.connected=false;let r=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(r).toMatchObject({evidence:{github:'VERIFIED',railway:'UNKNOWN'},updateStatus:'UNKNOWN',authorizedToDeploy:false});
    f.connected=true;f.railway.projectId='wrong';await s.get('/live-status/development-test');r=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(r.evidence.railway).toBe('UNKNOWN');expect(f.storeCalls).toBe(0);
  });
  it("does not infer order or approval from differing SHAs",async()=>{
    const s=await setup();f.github.sha='c'.repeat(40);await s.get('/github-candidate');await s.get('/live-status/development-test');const r=JSON.parse((await s.get('/devtest-web-preflight')).body);
    expect(r).toMatchObject({updateStatus:'DIFFERENT_ORDER_UNKNOWN',operatorApproval:'UNKNOWN',verdict:'BLOCKED',authorizedToDeploy:false});expect(r.stops).not.toContain('CANDIDATE_ALREADY_ACTIVE');expect(f.storeCalls).toBe(0);
  });
});
