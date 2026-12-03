import { describe, expect, it, vi } from "vitest";
import { get, request } from "node:http";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { createLocalStatusServer } from "./local-status-server";

const provider = vi.hoisted(() => ({ responses: [] as unknown[], requests: [] as {query:string;variables:unknown}[] }));
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  return { request: (_url: string, _options: unknown, callback: (response: any) => void) => {
    const request = new EventEmitter() as any;
    request.end = (body: string) => {
      provider.requests.push(JSON.parse(body));
      const value = provider.responses.shift();
      queueMicrotask(() => {
        const mode=value && typeof value==='object' && '__test' in value ? value.__test : null;
        if(mode==='timeout'){request.emit('timeout');return;}
        if(mode==='network'){request.emit('error',new Error('synthetic-private-network'));return;}
        const response = new EventEmitter() as any; response.statusCode = mode==='http' ? 503 : mode==='denied' ? 403 : mode==='no-content' ? 204 : mode==='not-modified' ? 304 : 200;
        callback(response);
        if(mode!=='no-content'&&mode!=='not-modified')response.emit("data", mode==='oversized' ? Buffer.alloc(131073,120) : Buffer.from(mode==='invalid-json' ? '{synthetic-private-json' : mode==='http' ? '{"error":"synthetic-private-http"}' : JSON.stringify(value)));
        response.emit("end");
      });
    };
    request.destroy = () => request.emit("error", new Error("SYNTHETIC_NETWORK"));
    return request;
  } };
});

import { createBrowserOAuth, isTrustedBrowserWebSettings } from "./browser-oauth";
import { checkTrustedDevtestProjectGrant, isTrustedDevtestWebSettings, readTrustedDevtestWebSettings, readTrustedDevtestConfigSettings, readSavedDevtestConfiguration, readTrustedDevtestSelectionSettings } from "./railway-oauth-transport";
import { DEVTEST_MIGRATION_ADDITIONS } from "./devtest-web-config-migration";

describe("ordinary saved-configuration check", () => {
  it("projects trusted read-only results, serializes checks and rejects stale sessions without reading the journal", async () => {
    const t=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='development-test')!,webId='22222222-2222-4222-8222-222222222222',apiId='33333333-3333-4333-8333-333333333333',pass='synthetic-read-only-password-long';
    const raw=()=>({data:{environment:{id:t.environmentId,projectId:t.projectId,config:{services:{[t.webServiceId]:{source:{rootDirectory:'/'},build:{builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web',buildCommand:''},deploy:{...DEVTEST_MIGRATION_ADDITIONS.deploy},configFile:'',variables:{PRIVATE:'synthetic-private-value'}},[t.apiServiceId]:{}}}},service:{id:t.webServiceId,projectId:t.projectId},apiService:{id:t.apiServiceId,projectId:t.projectId},web:{serviceId:t.webServiceId,environmentId:t.environmentId,restartPolicyType:'ON_FAILURE',activeDeployments:[{id:webId,status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}}]},api:{serviceId:t.apiServiceId,environmentId:t.environmentId,activeDeployments:[{id:apiId,status:'SUCCESS',meta:{commitHash:'a'.repeat(40)}}]},environmentStagedChanges:null}});
    let gate:Promise<void>|null=null;const expiry=Date.now()+45000;
    const legacy=vi.fn(async()=>null),readSaved=vi.fn(async()=>{if(gate)await gate;return readSavedDevtestConfiguration('synthetic-private-token');});
    const base={begin:async()=>({authorizationUrl:'synthetic',completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>Date.now()<expiry,expiresAt:()=>expiry};
    const viewer=base as unknown as ReturnType<typeof createLocalOAuthSession>,member={...base,readSavedConfiguration:readSaved,readSettings:legacy} as unknown as ReturnType<typeof createLocalOAuthSession>;
    const oauth=createBrowserOAuth(()=>viewer,()=>member),journal=vi.fn(()=>{throw Error('REAL_JOURNAL_FORBIDDEN');});
    const server=createLocalStatusServer(pass,'synthetic',undefined,oauth,undefined,journal,journal);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const addr=server.address();if(!addr||typeof addr==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${addr.port}`,origin=`http://${host}`;
    const send=(path:string,method='GET',headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:addr.port,path,method,headers:{host,...headers}},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.on('error',fail);req.end();});
    try{
      expect((await send('/oauth/devtest-config/check')).status).toBe(403);
      const cookie=(await send('/','GET',{'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')})).cookie;
      const headers={cookie,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'},post={...headers,origin,'x-update-manager-request':'1','content-length':'0'};
      expect((await send('/oauth/devtest-config/check','GET',headers)).status).toBe(403);
      await send('/oauth/start','POST',post);await vi.waitFor(()=>expect(oauth.state()).toBe('CONNECTED'));await send('/oauth/devtest-config/start','POST',post);await vi.waitFor(()=>expect(oauth.devtestConfigState!()).toBe('CONNECTED'));
      const emptyPatch=raw() as any;
      emptyPatch.data.environmentStagedChanges={id:'synthetic-private-opaque-patch',environmentId:t.environmentId,status:'COMMITTED',patch:{services:{},sharedVariables:{},volumes:{},buckets:{},groups:{}}};
      provider.requests=[];provider.responses=[emptyPatch];
      const result=JSON.parse((await send('/oauth/devtest-config/check','GET',headers)).body);
      expect(result).toMatchObject({savedConfiguration:{status:'MATCH',staged:'EMPTY',reasons:[],projectId:t.projectId,serviceId:t.webServiceId,webDeploymentId:webId,apiDeploymentId:apiId,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false},authorizedToDeploy:false});
      expect(Date.parse(result.savedConfiguration.reviewExpiresAt)).toBeLessThanOrEqual(expiry);expect(Date.parse(result.savedConfiguration.expiresAt)-Date.parse(result.savedConfiguration.observedAt)).toBeLessThanOrEqual(30000);
      const incomplete=raw() as any;incomplete.data.environmentStagedChanges={id:{value:'synthetic-private-id'},environmentId:t.environmentId,status:'STAGED',patch:{}};provider.responses=[incomplete];
      const rejected=JSON.parse((await send('/oauth/devtest-config/check','GET',headers)).body);
      expect(rejected).toMatchObject({savedConfiguration:{status:'UNKNOWN',reasons:['INCOMPLETE_RESPONSE'],diagnostic:{field:'data.environmentStagedChanges.id',reason:'EXPECTED_STRING'},staged:'UNKNOWN',authorizedToDeploy:false}});
      provider.responses=[{errors:[{message:'synthetic-private-message',path:['synthetic-private-path'],extensions:{secret:'synthetic-private-error-value'}}]}];
      const graphql=JSON.parse((await send('/oauth/devtest-config/check','GET',headers)).body);
      expect(graphql).toMatchObject({savedConfiguration:{status:'UNKNOWN',reasons:['INCOMPLETE_RESPONSE'],diagnostic:{field:'errors',reason:'GRAPHQL_ERRORS_FIELD_PRESENT'}}});
      expect(JSON.stringify([rejected,graphql])).not.toMatch(/synthetic-private|PRIVATE/);
      const bad=raw();bad.data.environment.config.services[t.webServiceId]!.build!.dockerfilePath='synthetic-private-path';provider.responses=[bad];
      expect(JSON.parse((await send('/oauth/devtest-config/check','GET',headers)).body)).toMatchObject({savedConfiguration:{status:'MISMATCH',reasons:['DOCKERFILE_PATH']}});
      provider.responses=[{__test:'http'}];expect(JSON.parse((await send('/oauth/devtest-config/check','GET',headers)).body)).toMatchObject({savedConfiguration:{status:'UNKNOWN',reasons:['READ_FAILED']}});
      let release!:()=>void;gate=new Promise<void>(r=>{release=r;});provider.responses=[raw()];const count=readSaved.mock.calls.length,pending=send('/oauth/devtest-config/check','GET',headers);await vi.waitFor(()=>expect(readSaved).toHaveBeenCalledTimes(count+1));
      expect((await send('/oauth/devtest-config/check','GET',headers)).status).toBe(409);expect((await send('/oauth/devtest-config/migration/review','POST',post)).status).toBe(409);
      release();expect((await pending).status).toBe(200);gate=null;
      gate=new Promise<void>(r=>{release=r;});provider.responses=[raw()];const next=readSaved.mock.calls.length,stale=send('/oauth/devtest-config/check','GET',headers);await vi.waitFor(()=>expect(readSaved).toHaveBeenCalledTimes(next+1));
      await send('/logout','POST',post);release();expect((await stale).status).toBe(403);gate=null;
      expect(provider.requests).toHaveLength(7);expect(provider.requests.every(r=>r.query.trim().startsWith('query DevtestConfigurationMigrationSnapshot'))).toBe(true);
      expect(provider.requests.every(r=>!r.query.includes('resolvedFileConfig')&&!/\bmutation\b/.test(r.query))).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/synthetic-private|PRIVATE/);expect(legacy).not.toHaveBeenCalled();expect(journal).not.toHaveBeenCalled();
    }finally{oauth.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
  });
});

describe("DevTest Railway configuration evidence boundary", () => {
  it("reuses scoped Dockerfile override proof without legacy metadata or staged-shape queries", async () => {
    const t=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='development-test')!,service={id:t.webServiceId,projectId:t.projectId},environment={id:t.environmentId,projectId:t.projectId};
    const instance={serviceId:t.webServiceId,environmentId:t.environmentId,buildCommand:null,startCommand:'synthetic-caddy',preDeployCommand:null,rootDirectory:'/',healthcheckPath:'/',builder:'RAILPACK',dockerfilePath:'Dockerfile.web',railwayConfigFile:''};
    const active={id:'22222222-2222-4222-8222-222222222222',status:'SUCCESS',meta:{commitHash:'a'.repeat(40)}};
    provider.requests=[];provider.responses=[{data:{service,environment,serviceInstance:instance}},{data:{service,environment,serviceInstance:{...instance,railwayConfigFile:null,activeDeployments:[active]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web',PRIVATE:'synthetic-private-value'}}}];
    const proof=await readTrustedDevtestSelectionSettings('synthetic-private-token');
    expect(isTrustedDevtestWebSettings(proof)).toBe(true);expect(proof).toMatchObject({configFile:'UNSET',dockerfile:'EXPECTED_SERVICE_PATH',dockerfileOverride:'VERIFIED_EXPECTED',overrideDeploymentSha:'a'.repeat(40),effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
    expect(provider.requests).toHaveLength(2);expect(provider.requests.every(r=>!r.query.includes('resolvedFileConfig')&&!r.query.includes('environmentStagedChanges')&&!/\bmutation\b/.test(r.query))).toBe(true);
    expect(JSON.stringify(proof)).not.toMatch(/synthetic-private|PRIVATE/);

    for (const railwayConfigFile of [undefined, "/unreviewed.toml"]) {
      provider.responses = [
        { data: { service, environment, serviceInstance: instance } },
        { data: { service, environment, serviceInstance: { ...instance, railwayConfigFile, activeDeployments: [active] },
          variablesForServiceDeployment: { RAILWAY_DOCKERFILE_PATH: "Dockerfile.web" } } },
      ];
      const rejected = await readTrustedDevtestSelectionSettings("synthetic-token");
      expect(rejected).toMatchObject({ configFile: "UNSET", dockerfileOverride: "UNKNOWN", authorizedToDeploy: false });
    }
  });
  it("returns authenticated deployment diagnostics through the standalone check without exposing provider values", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='development-test')!,id='22222222-2222-4222-8222-222222222222',sha='b'.repeat(40),pass='synthetic-operator-password-123456';
    const service={id:target.webServiceId,projectId:target.projectId},environment={id:target.environmentId,projectId:target.projectId};
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:null,preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:'RAILPACK',dockerfilePath:null,railwayConfigFile:'/apps/web/railway.toml'};
    const settings={data:{service,environment,serviceInstance:instance}},override={data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web',SECRET:'synthetic-private-variable'}}};
    const metadata={data:{service,environment,environmentStagedChanges:null,serviceInstance:{serviceId:target.webServiceId,environmentId:target.environmentId,activeDeployments:[{id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,status:'SUCCESS',meta:{commitHash:sha,serviceManifest:{build:{builder:'DOCKERFILE',dockerfilePath:'synthetic-private-path'},deploy:{startCommand:'synthetic-private-command'}}},snapshotId:null}],resolvedFileConfig:{deploymentId:id,commitHash:sha,configFile:'/apps/web/railway.toml',fileManifest:{secret:'synthetic-private-manifest'}}}}};
    const fakeBase={begin:async()=>({authorizationUrl:'synthetic',completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>true,expiresAt:()=>Date.now()+60000};
    const viewer=fakeBase as unknown as ReturnType<typeof createLocalOAuthSession>,config={...fakeBase,readSettings:async()=>readTrustedDevtestConfigSettings('synthetic-private-token')} as unknown as ReturnType<typeof createLocalOAuthSession>;
    const oauth=createBrowserOAuth(()=>viewer,()=>config);oauth.readSavedDevtestConfiguration=undefined; // Exercise the legacy adapter projection only.
    const server=createLocalStatusServer(pass,'synthetic',undefined,oauth,undefined,()=>{throw Error('UNEXPECTED_JOURNAL')},()=>{throw Error('UNEXPECTED_JOURNAL')});
    const log=vi.spyOn(console,'log'),error=vi.spyOn(console,'error');
    try {
      await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');
      const host=`127.0.0.1:${address.port}`,origin=`http://${host}`;
      const send=(path:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path,method,headers:{host,...headers}},res=>{let body='';res.setEncoding('utf8');res.on('data',part=>body+=part);res.on('end',()=>done({status:res.statusCode??0,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.on('error',fail);req.end()});
      const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')};
      const cookie=(await send('/','GET',nav)).cookie,read={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie},post={...read,origin,'x-update-manager-request':'1','content-length':'0'};
      expect((await send('/oauth/start','POST',post)).status).toBe(200);await vi.waitFor(()=>expect(oauth.state()).toBe('CONNECTED'));
      expect((await send('/oauth/devtest-config/start','POST',post)).status).toBe(200);await vi.waitFor(()=>expect(oauth.devtestConfigState!()).toBe('CONNECTED'));
      provider.requests=[];provider.responses=[settings,override,metadata];
      const result=await send('/oauth/devtest-config/check','GET',read);expect(result.status).toBe(200);
      expect(JSON.parse(result.body)).toMatchObject({status:'MATCH',diagnostic:{source:'RAILWAY_OAUTH',targetId:'development-test',readStatus:'OBSERVED',deploymentBound:true,deploymentId:id,deploymentSha:sha,metadataPresence:'PRESENT',manifestPresence:'PRESENT',manifestFields:{builder:'PRESENT',dockerfilePath:'PRESENT',startCommand:'PRESENT',healthcheckPath:'NOT_PROVIDED'},fileEvidence:'BOUND',fileManifestPresence:'HAS_ENTRIES',configFile:'ACTIVE_LEGACY_FILE',stagedChanges:'NONE',sufficiency:'INCOMPLETE',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false},authorizedToDeploy:false});
      expect(provider.requests).toHaveLength(3);expect(provider.requests.every(r=>!/\bmutation\b/i.test(r.query))).toBe(true);expect(provider.requests.at(-1)?.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId});
      expect(JSON.stringify([result.body,log.mock.calls,error.mock.calls])).not.toMatch(/synthetic-private|DOCKERFILE|synthetic-private-manifest/);
      provider.requests=[];provider.responses=[settings,override,{errors:[{message:'synthetic-private-provider-error'}]}];
      const failed=JSON.parse((await send('/oauth/devtest-config/check','GET',read)).body);expect(failed).toMatchObject({status:'MATCH',diagnostic:{readStatus:'INVALID_RESPONSE',metadataPresence:'UNREADABLE',manifestFields:{builder:'UNREADABLE'},fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE',effectiveDeploymentConfiguration:'UNKNOWN'}});expect(JSON.stringify(failed)).not.toContain('synthetic-private');
      for(const [mode,readStatus,httpStatus] of [['timeout','TIMEOUT',null],['http','HTTP_ERROR',503],['denied','ACCESS_DENIED',null],['not-modified','HTTP_ERROR',304],['oversized','RESPONSE_TOO_LARGE',null],['invalid-json','INVALID_JSON',null],['no-content','INVALID_JSON',null],['network','READ_FAILED',null]] as const){
        provider.requests=[];provider.responses=[settings,override,{__test:mode}];
        const diagnosis=JSON.parse((await send('/oauth/devtest-config/check','GET',read)).body);
        expect(diagnosis).toMatchObject({status:'MATCH',diagnostic:{readStatus,httpStatus,metadataPresence:'UNREADABLE',fileEvidence:'UNREADABLE',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false},authorizedToDeploy:false});
        expect(provider.requests).toHaveLength(3);expect(JSON.stringify(diagnosis)).not.toContain('synthetic-private');
      }
    } finally {oauth.close();server.closeAllConnections();if(server.listening)await new Promise<void>(done=>server.close(()=>done()));log.mockRestore();error.mockRestore();}
  });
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
