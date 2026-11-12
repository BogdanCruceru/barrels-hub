import { describe, expect, it, vi } from "vitest";
import { get } from "node:http";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalOAuthSession } from "./railway-oauth-local";

const provider = vi.hoisted(() => ({ responses: [] as unknown[], requests: [] as {query:string;variables:unknown}[] }));
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  return { request: (_url: string, _options: unknown, callback: (response: any) => void) => {
    const request = new EventEmitter() as any;
    request.end = (body: string) => {
      provider.requests.push(JSON.parse(body));
      const value = provider.responses.shift();
      queueMicrotask(() => {
        const response = new EventEmitter() as any; response.statusCode = 200;
        callback(response); response.emit("data", Buffer.from(JSON.stringify(value))); response.emit("end");
      });
    };
    request.destroy = () => request.emit("error", new Error("SYNTHETIC_NETWORK"));
    return request;
  } };
});

import { createBrowserOAuth, isTrustedBrowserWebSettings } from "./browser-oauth";
import { checkTrustedDevtestProjectGrant, isTrustedDevtestWebSettings, readTrustedDevtestWebSettings, readTrustedDevtestConfigSettings } from "./railway-oauth-transport";

describe("DevTest Railway configuration evidence boundary", () => {
  it("uses a multi-project grant only to inspect the fixed DevTest Web target", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==="development-test")!,other='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222',sha='b'.repeat(40);
    const grant={data:{externalWorkspaces:[{projects:[{id:other}]},{projects:[{id:target.projectId},{id:target.projectId}]}]}};
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:null,preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:'RAILPACK',dockerfilePath:null,railwayConfigFile:'/apps/web/railway.toml'};
    const service={id:target.webServiceId,projectId:target.projectId},environment={id:target.environmentId,projectId:target.projectId};
    const metadata={data:{service,environment,environmentStagedChanges:null,serviceInstance:{serviceId:target.webServiceId,environmentId:target.environmentId,activeDeployments:[{id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,status:'SUCCESS',meta:{commitHash:sha},snapshotId:null}],resolvedFileConfig:{deploymentId:id,commitHash:sha,configFile:'/apps/web/railway.toml',fileManifest:{deploy:{}}}}}};
    provider.requests=[];provider.responses=[grant,grant,{data:{service,environment,serviceInstance:instance}},{data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web',DATABASE_URL:'synthetic-private-value'}}},metadata];
    const session=createLocalOAuthSession('rlwy_oaci_synthetic',async()=>({access_token:'synthetic-private-token',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,undefined,()=>true,readTrustedDevtestConfigSettings,undefined,undefined,{verifyGrant:checkTrustedDevtestProjectGrant});
    const log=vi.spyOn(console,'log'),error=vi.spyOn(console,'error');
    try {
      const flow=await session.begin(),url=new URL(flow.authorizationUrl);
      const status=await new Promise<number>((done,fail)=>get({hostname:'127.0.0.1',port:43187,path:`/oauth/callback?code=synthetic&state=${url.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`,agent:false,headers:{host:'127.0.0.1:43187'}},r=>{r.resume();r.on('end',()=>done(r.statusCode??0))}).on('error',fail));
      expect(status).toBe(200);expect(await flow.completed).toBe(true);expect(session.grantStatus()).toBe('DEVTEST_GRANTED');
      for(const instance of ['development-test','client-production','commercial']){expect(await session.read(instance)).toMatchObject({status:'UNKNOWN',authorizedToDeploy:false});expect(await session.readHistory(instance)).toBeNull();}expect(provider.requests).toHaveLength(1);
      const proof=await session.readSettings();expect(proof).toMatchObject({dockerfileOverride:'VERIFIED_EXPECTED',authorizedToDeploy:false});expect(isTrustedDevtestWebSettings(proof)).toBe(true);
      expect(provider.requests).toHaveLength(5);expect(provider.requests.slice(0,2).every(r=>r.query.includes('externalWorkspaces')&&r.variables===undefined)).toBe(true);
      expect(provider.requests[2]?.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId});
      expect(provider.requests[3]?.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});
      expect(provider.requests[4]?.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId});expect(proof?.deploymentEvidence).toMatchObject({metadata:'SOURCE_SHA_BOUND',configFile:'ACTIVE_LEGACY_FILE',effectiveDeploymentConfiguration:'UNKNOWN'});
      expect(provider.requests.every(r=>!(/\bmutation\b|DevtestWebVariableNames/i.test(r.query)))).toBe(true);
      expect(JSON.stringify([proof,session.grantStatus(),provider.requests,log.mock.calls,error.mock.calls])).not.toMatch(/synthetic-private|DATABASE_URL|11111111-1111-4111-8111-111111111111/);
    } finally {await session.close();log.mockRestore();error.mockRestore();}
  });
  it("does not read service configuration when DevTest is absent from the grant", async () => {
    provider.requests=[];provider.responses=[{data:{externalWorkspaces:[{projects:[{id:'11111111-1111-4111-8111-111111111111'}]}]}}];
    const session=createLocalOAuthSession('rlwy_oaci_synthetic',async()=>({access_token:'synthetic-private-token',token_type:'Bearer',scope:'openid project:member',expires_in:60}),Date.now,undefined,()=>true,readTrustedDevtestConfigSettings,undefined,undefined,{verifyGrant:checkTrustedDevtestProjectGrant});
    try {
      const flow=await session.begin(),url=new URL(flow.authorizationUrl);
      await new Promise<void>((done,fail)=>get({hostname:'127.0.0.1',port:43187,path:`/oauth/callback?code=synthetic&state=${url.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`,agent:false,headers:{host:'127.0.0.1:43187'}},r=>{r.resume();r.on('end',done)}).on('error',fail));
      expect(await flow.completed).toBe(false);expect(session.grantStatus()).toBe('DEVTEST_NOT_GRANTED');expect(await session.readSettings()).toBeNull();
      expect(provider.requests).toHaveLength(1);expect(provider.requests[0]?.query).toContain('externalWorkspaces');expect(JSON.stringify(provider.requests)).not.toContain('11111111-1111-4111-8111-111111111111');
    } finally {await session.close();}
  });
  it("uses only the fixed DevTest Web service for the configuration credential", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==="development-test")!,id="22222222-2222-2222-2222-222222222222",sha="b".repeat(40);
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:null,preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:"RAILPACK",dockerfilePath:null,railwayConfigFile:"/apps/web/railway.toml"};
    const service={id:target.webServiceId,projectId:target.projectId},environment={id:target.environmentId,projectId:target.projectId};
    for(const expected of [true,false]) {
      provider.requests=[];provider.responses=[{data:{service,environment,serviceInstance:instance}},{data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:"SUCCESS",meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:expected?"Dockerfile.web":"[REDACTED]",OTHER:"synthetic-private"}}},{errors:[{message:'synthetic-private-error'}]}];
      const proof=await readTrustedDevtestConfigSettings("synthetic-private-token");
      expect(proof.dockerfileOverride).toBe(expected?"VERIFIED_EXPECTED":"UNKNOWN");expect(isTrustedDevtestWebSettings(proof)).toBe(true);
      expect(provider.requests).toHaveLength(3);expect(provider.requests.every(r=>!r.query.includes("DevtestWebVariableNames")&&!/\bmutation\b/i.test(r.query))).toBe(true);
      expect(provider.requests[1]?.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});expect(JSON.stringify(proof)).not.toContain("synthetic-private");
    }
  });
  it("binds the fixed provider response to the active browser session without exposing the variables map", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==="development-test")!;
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:"pnpm --filter @barrels/web build",startCommand:"pnpm --filter @barrels/web dev",preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:"RAILPACK",dockerfilePath:null,railwayConfigFile:"/apps/web/railway.toml"};
    const service={id:target.webServiceId,projectId:target.projectId}, environment={id:target.environmentId,projectId:target.projectId};
    const id="22222222-2222-2222-2222-222222222222", sha="b".repeat(40);
    provider.requests=[];provider.responses=[
      {data:{service,environment,serviceInstance:instance}},
      {data:{environment:{...environment,variables:{edges:[{node:{name:"RAILWAY_DOCKERFILE_PATH",serviceId:target.webServiceId}}],pageInfo:{hasNextPage:false}}}}},
      {data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:"SUCCESS",meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:"Dockerfile.web",DATABASE_URL:"synthetic-private-database"}}},
    ];
    let valid=true;
    const fake={begin:async()=>({authorizationUrl:"synthetic",completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>valid,expiresAt:()=>valid?Date.now()+60000:null,readSettings:async()=>readTrustedDevtestWebSettings("synthetic-private-token")} as unknown as ReturnType<typeof createLocalOAuthSession>;
    const oauth=createBrowserOAuth(()=>fake), log=vi.spyOn(console,"log"), error=vi.spyOn(console,"error");
    try {
      await oauth.begin(()=>valid);await Promise.resolve();
      const proof=await oauth.readWebSettings!(()=>valid,Date.now()+10000) as Record<string,unknown>;
      expect(isTrustedBrowserWebSettings(proof)).toBe(true);
      expect(proof).toMatchObject({targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,source:"RAILWAY_OAUTH",scope:"SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE",dockerfileOverride:"VERIFIED_EXPECTED",overrideDeploymentId:id,overrideDeploymentSha:sha,authorizedToDeploy:false});
      expect(Date.parse(proof.expiresAt as string)-Date.now()).toBeLessThanOrEqual(10000);
      expect(provider.requests).toHaveLength(3);expect(provider.requests[2]?.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});
      const exposed=JSON.stringify([proof,log.mock.calls,error.mock.calls]);expect(exposed).not.toMatch(/synthetic-private|DATABASE_URL/);
      expect(isTrustedDevtestWebSettings({...proof})).toBe(false);valid=false;expect(await oauth.readWebSettings!(()=>valid,Date.now()+10000)).toBeNull();
    } finally {oauth.close();log.mockRestore();error.mockRestore();}
  });
  it("projects matching native service settings without attesting effective deployment settings", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='development-test')!,id='22222222-2222-2222-2222-222222222222',sha='b'.repeat(40);
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',preDeployCommand:null,rootDirectory:null,healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,builder:'RAILPACK',dockerfilePath:'Dockerfile.web',railwayConfigFile:null};
    const service={id:target.webServiceId,projectId:target.projectId},environment={id:target.environmentId,projectId:target.projectId};
    provider.requests=[];provider.responses=[{data:{service,environment,serviceInstance:instance}},{data:{environment:{...environment,variables:{edges:[],pageInfo:{hasNextPage:false}}}}},{data:{service,environment,environmentStagedChanges:null,serviceInstance:{...instance,healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:sha}}]}}}];
    let valid=true;const fake={begin:async()=>({authorizationUrl:'synthetic',completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>valid,expiresAt:()=>valid?Date.now()+60000:null,readSettings:async()=>readTrustedDevtestWebSettings('synthetic-private-token')} as unknown as ReturnType<typeof createLocalOAuthSession>;
    const oauth=createBrowserOAuth(()=>fake);
    try {
      await oauth.begin(()=>valid);await Promise.resolve();
      const proof=await oauth.readWebSettings!(()=>valid,Date.now()+10000) as Record<string,unknown>;
      expect(isTrustedBrowserWebSettings(proof)).toBe(true);
      expect(proof).toMatchObject({supportedServiceSettings:'MATCH',supportedDeploymentId:id,supportedDeploymentSha:sha,stagedChanges:'NONE',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
      expect(provider.requests.at(-1)?.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId});
      expect(JSON.stringify(proof)).not.toContain('synthetic-private-token');
    } finally {oauth.close();}
  });
});
