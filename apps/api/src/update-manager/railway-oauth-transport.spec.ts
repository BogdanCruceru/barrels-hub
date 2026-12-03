import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { checkDevtestProjectGrant, createRailwayOAuthTransport, isTrustedRailwayReport, readActiveDeployments, readDevtestWebSettings, readDevtestWebConfigSettings, readDevtestWebDeploymentEvidence, isTrustedDevtestWebSettings, readDevtestWebHistory, isTrustedDevtestWebHistory } from "./railway-oauth-transport";

const target = APPROVED_READ_ONLY_TARGETS[0]!;
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const postBody = new URLSearchParams({ grant_type: "authorization_code", code: "synthetic", client_id: "rlwy_oaci_synthetic", redirect_uri: "http://127.0.0.1:43187/oauth/callback", code_verifier: "a".repeat(43) }).toString();
function provider() {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { variables: { serviceId: string; environmentId: string } };
    const serviceId = body.variables.serviceId;
    return response({ data: { service: { id: serviceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId, environmentId: target.environmentId, activeDeployments: [{ id: serviceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } } });
  });
}

describe("Railway OAuth transport", () => {
  it("checks the DevTest grant without exposing or rejecting unrelated grants", async () => {
    const run=async(projects:unknown)=>checkDevtestProjectGrant('synthetic-private-token',vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{
      const body=JSON.parse(String(init?.body));expect(body.query).toContain('externalWorkspaces');expect(body.query).not.toMatch(/\bmutation\b|variablesForServiceDeployment/i);return response({data:{externalWorkspaces:projects}});
    }));
    const other='11111111-1111-4111-8111-111111111111';
    expect(await run([{projects:[{id:target.projectId}]}])).toBe('DEVTEST_GRANTED');
    expect(await run([{projects:[{id:target.projectId},{id:target.projectId.toUpperCase()}]},{projects:[{id:target.projectId}]}])).toBe('DEVTEST_GRANTED');
    const multi=await run([{projects:[{id:target.projectId},{id:target.projectId},{id:other}]}]);expect(multi).toBe('DEVTEST_GRANTED');expect(JSON.stringify(multi)).not.toContain(other);
    for(const projects of [[],[{projects:[]}],[{projects:[{id:other}]}]])expect(await run(projects)).toBe('DEVTEST_NOT_GRANTED');
    for(const projects of [[{}],null,[{projects:[{id:'not-a-uuid'}]}],[{projects:[{id:target.projectId},{id:null}]}]])expect(await run(projects)).toBe('INVALID_RESPONSE');
  });
  it("distinguishes permission, authentication and API errors without returning provider details", async () => {
    const run=async(value:unknown,status=200)=>checkDevtestProjectGrant('synthetic-private-token',vi.fn(async()=>response(value,status)));
    expect(await run({},401)).toBe('TOKEN_UNAUTHENTICATED');
    expect(await run({},403)).toBe('INSUFFICIENT_PERMISSION');
    expect(await run({errors:[{message:'synthetic-private-message',extensions:{code:'FORBIDDEN'}}]})).toBe('INSUFFICIENT_PERMISSION');
    expect(await run({errors:[{message:'synthetic-private-message',extensions:{code:'UNAUTHENTICATED'}}]})).toBe('TOKEN_UNAUTHENTICATED');
    for(const value of [{errors:[{message:'synthetic-private-message'}]},{errors:[]},{errors:[{extensions:{code:'FORBIDDEN'}},{extensions:{code:'OTHER'}}]}])expect(await run(value)).toBe('API_ERROR');
    expect(await run({},500)).toBe('API_ERROR');
    expect(await checkDevtestProjectGrant('synthetic-private-token',vi.fn(async()=>{throw Error('synthetic-private-error')}))).toBe('API_ERROR');
    expect(await checkDevtestProjectGrant('',vi.fn())).toBe('TOKEN_UNAUTHENTICATED');
  });
  it("posts only to the official token endpoint without client secret", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response({ access_token: "synthetic", token_type: "Bearer", expires_in: 10 }));
    await createRailwayOAuthTransport(fetcher)({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody });
    expect(fetcher).toHaveBeenCalledOnce(); const request = fetcher.mock.calls[0]!;
    expect(request[0]).toBe("https://backboard.railway.com/oauth/token");
    expect(request[1]).toMatchObject({ method: "POST", redirect: "error" });
    expect(String(request[1]?.body)).not.toContain("client_secret");
  });
  it("rejects arbitrary endpoints and sanitizes network errors", async () => {
    const fetcher = vi.fn(async () => { throw new Error("synthetic-private"); }), transport = createRailwayOAuthTransport(fetcher);
    await expect(transport({ endpoint: "https://example.invalid", body: postBody })).rejects.toThrow("INVALID_REQUEST");
    await expect(transport({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody })).rejects.toThrow("TOKEN_EXCHANGE_FAILED");
  });
  it.each([undefined, null, "synthetic-private-refresh"])("returns only access fields regardless of refresh field", async refresh => {
    const fetcher = vi.fn(async () => response({ access_token: "synthetic-access", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60, refresh_token: refresh, id_token: "synthetic-private-id" }));
    const value = await createRailwayOAuthTransport(fetcher)({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody });
    expect(value).toEqual({ access_token: "synthetic-access", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
    expect(JSON.stringify(value)).not.toContain("synthetic-private"); expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("DevTest Web service settings", () => {
  const payload = () => ({ data: { service: { id: target.webServiceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId: target.webServiceId, environmentId: target.environmentId, buildCommand: "pnpm --filter @barrels/web build", startCommand: "pnpm --filter @barrels/web dev", preDeployCommand: null as null | string[], rootDirectory: null, healthcheckPath: null, builder: "RAILPACK", dockerfilePath: null as string | null, railwayConfigFile: "/apps/web/railway.toml" as string | null } } });
  it("uses only the fixed Web identity and never treats a mock or setting as effective deployment config", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      expect(request.query).not.toMatch(/\bmutation\b/i);
      if (request.query.includes("DevtestWebSettings")) {
        expect(request.variables).toEqual({ serviceId: target.webServiceId, environmentId: target.environmentId });
        return response(payload());
      }
      if (request.query.includes("DevtestWebVariableNames")) {
        expect(request.variables).toEqual({ environmentId: target.environmentId });
        expect(request.query).not.toMatch(/\bvalue\b/i);
        return response({data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges:[{node:{name:"RAILWAY_DOCKERFILE_PATH",serviceId:target.webServiceId}}],pageInfo:{hasNextPage:false}}}}});
      }
      expect(request.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});
      return response({errors:[{message:"redacted"}]});
    });
    const result = await readDevtestWebSettings("synthetic-token", fetcher);
    expect(result).toMatchObject({ status: "OBSERVED", provenance: "UNVERIFIED", build: "EXPECTED_WEB_BUILD", start: "DEV_SERVER_SETTING", builder: "RAILPACK", dockerfile: "UNSET", dockerfileOverride: "PRESENT", configFile: "EXPECTED_SERVICE_FILE", effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false });
    expect(isTrustedDevtestWebSettings(result)).toBe(false);
    expect(JSON.stringify(result)).not.toContain("synthetic-token"); expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("classifies service paths without claiming an effective future configuration or leaking arbitrary values", async () => {
    const expected=payload();expected.data.serviceInstance.builder='DOCKERFILE';expected.data.serviceInstance.dockerfilePath='/Dockerfile.web';
    expect(await readDevtestWebSettings('synthetic-token',vi.fn(async()=>response(expected)))).toMatchObject({builder:'OTHER',dockerfile:'EXPECTED_SERVICE_PATH',configFile:'EXPECTED_SERVICE_FILE',effectiveDeploymentConfiguration:'UNKNOWN'});
    const other=payload();other.data.serviceInstance.dockerfilePath='synthetic-private-path';other.data.serviceInstance.railwayConfigFile='synthetic-private-config';
    const result=await readDevtestWebSettings('synthetic-token',vi.fn(async()=>response(other)));expect(result).toMatchObject({dockerfile:'OTHER_SERVICE_PATH',configFile:'OTHER_SERVICE_FILE',effectiveDeploymentConfiguration:'UNKNOWN'});expect(JSON.stringify(result)).not.toContain('synthetic-private');
    const predeploy=payload();predeploy.data.serviceInstance.preDeployCommand=['synthetic-private-command'];const unsafe=await readDevtestWebSettings('synthetic-token',vi.fn(async()=>response(predeploy)));expect(unsafe.preDeploy).toBe('PRESENT');expect(JSON.stringify(unsafe)).not.toContain('synthetic-private-command');
    const missing=payload();delete (missing.data.serviceInstance as Partial<typeof missing.data.serviceInstance>).preDeployCommand;expect((await readDevtestWebSettings('synthetic-token',vi.fn(async()=>response(missing)))).preDeploy).toBe('UNKNOWN');
  });
  it.each([
    { railwayConfigFile: null, classification: "UNSET" },
    { railwayConfigFile: "", classification: "UNSET" },
    { railwayConfigFile: "apps/web/railway.toml", classification: "EXPECTED_SERVICE_FILE" },
    { railwayConfigFile: "/apps/web/railway.toml", classification: "EXPECTED_SERVICE_FILE" },
    { railwayConfigFile: " ", classification: "OTHER_SERVICE_FILE" },
    { railwayConfigFile: "/unreviewed.toml", classification: "OTHER_SERVICE_FILE" },
  ])("classifies Railway config file $railwayConfigFile as $classification", async ({ railwayConfigFile, classification }) => {
    const raw = payload();
    raw.data.serviceInstance.railwayConfigFile = railwayConfigFile;
    const result = await readDevtestWebSettings("synthetic-token", async () => response(raw));
    expect(result).toMatchObject({ configFile: classification, effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false });
  });
  it("observes supported service settings without claiming an effective deployment configuration", async () => {
    const configured=payload();
    Object.assign(configured.data.serviceInstance,{buildCommand:null,startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,builder:'RAILPACK',dockerfilePath:'Dockerfile.web',railwayConfigFile:null});
    const active={id:'22222222-2222-2222-2222-222222222222',status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}};
    const names={data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges:[],pageInfo:{hasNextPage:false}}}}};
    const detailed=(extra:Record<string,unknown>={})=>({data:{...configured.data,environmentStagedChanges:null,serviceInstance:{...configured.data.serviceInstance,healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,activeDeployments:[active],...extra}}});
    const read=async(value:unknown)=>readDevtestWebSettings('synthetic-token',vi.fn(async (_url:string|URL|Request,init?:RequestInit)=>{
      const request=JSON.parse(String(init?.body));expect(request.query).not.toMatch(/\bmutation\b/i);
      if(request.query.includes('DevtestWebSettings'))return response(configured);
      if(request.query.includes('DevtestWebVariableNames'))return response(names);
      expect(request.query).toContain('DevtestSupportedWebSettings');return response(value);
    }));
    for (const [summaryFile, detailFile] of [[null, null], ["", ""], ["", null], [null, ""]] as const) {
      configured.data.serviceInstance.railwayConfigFile = summaryFile;
      expect(await read(detailed({ railwayConfigFile: detailFile }))).toMatchObject({
        configFile: "UNSET", supportedServiceSettings: "MATCH", supportedDeploymentId: active.id,
        supportedDeploymentSha: active.meta.commitHash, stagedChanges: "NONE",
        effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false,
      });
    }
    const staged=detailed();(staged.data as Record<string,unknown>).environmentStagedChanges={variable:'synthetic-private-value'};
    const stagedReport=await read(staged);expect(stagedReport.stagedChanges).toBe('PRESENT');expect(JSON.stringify(stagedReport)).not.toContain('synthetic-private-value');
    const missing=detailed();delete (missing.data as Partial<typeof missing.data>).environmentStagedChanges;
    expect((await read(missing)).stagedChanges).toBe('UNKNOWN');
    for(const value of [detailed({healthcheckTimeout:61}),detailed({restartPolicyMaxRetries:4}),detailed({startCommand:'unexpected'}),detailed({builder:'DOCKERFILE'}),detailed({dockerfilePath:null}),detailed({railwayConfigFile:'/unreviewed.toml'}),detailed({railwayConfigFile:undefined}),detailed({activeDeployments:[]}),detailed({serviceId:target.apiServiceId}),{errors:[{message:'synthetic-private'}]}]) {
      const report=await read(value);expect(report.supportedServiceSettings).toBe('UNKNOWN');expect(report.effectiveDeploymentConfiguration).toBe('UNKNOWN');expect(JSON.stringify(report)).not.toContain('synthetic-private');
    }
  });
  it("does not infer Dockerfile selection from RAILPACK when the path or override is unverified",async()=>{
    const configured=payload(),active={id:'22222222-2222-2222-2222-222222222222',status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}};
    Object.assign(configured.data.serviceInstance,{buildCommand:null,startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,builder:'RAILPACK',dockerfilePath:null,railwayConfigFile:null});
    const names={data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges:[],pageInfo:{hasNextPage:false}}}}};
    const fetcher=vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{const req=JSON.parse(String(init?.body));if(req.query.includes('DevtestWebSettings'))return response(configured);if(req.query.includes('DevtestWebVariableNames'))return response(names);return response({data:{...configured.data,environmentStagedChanges:null,serviceInstance:{...configured.data.serviceInstance,activeDeployments:[active]}}})});
    expect(await readDevtestWebSettings('synthetic-token',fetcher)).toMatchObject({builder:'RAILPACK',dockerfile:'UNSET',supportedServiceSettings:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
  });
  it("binds the verified Dockerfile override to the same active deployment without attesting its effective config",async()=>{
    const configured=payload(),active={id:'22222222-2222-2222-2222-222222222222',status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}};
    Object.assign(configured.data.serviceInstance,{buildCommand:null,startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,builder:'RAILPACK',dockerfilePath:null,railwayConfigFile:null});
    const metadata={data:{service:configured.data.service,environment:configured.data.environment,environmentStagedChanges:null,serviceInstance:{serviceId:target.webServiceId,environmentId:target.environmentId,activeDeployments:[{...active,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,snapshotId:null}],resolvedFileConfig:null}}};
    const run=async(override:string,providerId=active.id,metadataStage:unknown=null)=>{
      const fetcher=vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{const req=JSON.parse(String(init?.body));if(req.query.includes('DevtestWebSettings'))return response(configured);if(req.query.includes('DevtestWebDockerfileValue'))return response({data:{...configured.data,serviceInstance:{...configured.data.serviceInstance,activeDeployments:[{...active,id:providerId}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:override,SECRET:'synthetic-private-value'}}});if(req.query.includes('DevtestSupportedWebSettings'))return response({data:{...configured.data,environmentStagedChanges:null,serviceInstance:{...configured.data.serviceInstance,activeDeployments:[active]}}});return response({data:{...metadata.data,environmentStagedChanges:metadataStage}})});
      const result=await readDevtestWebConfigSettings('synthetic-private-token',fetcher);expect(JSON.stringify(result)).not.toContain('synthetic-private');return result;
    };
    expect(await run('Dockerfile.web')).toMatchObject({builder:'RAILPACK',dockerfileOverride:'VERIFIED_EXPECTED',supportedServiceSettings:'MATCH',supportedDeploymentId:active.id,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
    expect(await run('[REDACTED]')).toMatchObject({dockerfileOverride:'UNKNOWN',supportedServiceSettings:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN'});
    expect(await run('Dockerfile.web','44444444-4444-4444-4444-444444444444')).toMatchObject({dockerfileOverride:'PRESENT',supportedServiceSettings:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN'});
    expect(await run('Dockerfile.web',active.id,{secret:'synthetic-private-stage'})).toMatchObject({stagedChanges:'UNKNOWN',deploymentEvidence:{stagedChanges:'PRESENT'},effectiveDeploymentConfiguration:'UNKNOWN'});
  });
  it("requires complete variable-name metadata and does not infer a value from a name", async () => {
    const configured=payload();configured.data.serviceInstance.builder="RAILPACK";configured.data.serviceInstance.dockerfilePath="Dockerfile.web";
    const names=(edges:unknown[],hasNextPage=false)=>({data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges,pageInfo:{hasNextPage}}}}});
    const run=async(value:unknown)=>{let calls=0;const fetcher=vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{calls++;const request=JSON.parse(String(init?.body));if(calls===1)return response(configured);if(calls===2){expect(request.query).toContain('node { name serviceId }');expect(request.query).not.toMatch(/\bvalue\b|\bmutation\b/i);return response(value)}expect(request.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});return response({errors:[{message:'synthetic-private'}]})});const result=await readDevtestWebSettings('synthetic-token',fetcher);expect(calls).toBe(result.dockerfileOverride==='PRESENT'?3:2);return result;};
    expect((await run(names([{node:{name:'OTHER',serviceId:target.webServiceId}}]))).dockerfileOverride).toBe('ABSENT');
    expect((await run(names([{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:target.webServiceId}}]))).dockerfileOverride).toBe('PRESENT');
    const unexpectedValue=await run(names([{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:target.webServiceId,value:'synthetic-private-value'}}]));
    expect(unexpectedValue.dockerfileOverride).toBe('PRESENT');expect(JSON.stringify(unexpectedValue)).not.toContain('synthetic-private-value');
    expect((await run(names([{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:null}}]))).dockerfileOverride).toBe('PRESENT');
    expect((await run(names([{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:target.apiServiceId}}]))).dockerfileOverride).toBe('ABSENT');
    const wrongEnv=names([]);wrongEnv.data.environment.id='wrong';expect((await run(wrongEnv)).dockerfileOverride).toBe('UNKNOWN');
    expect((await run(names([],true))).dockerfileOverride).toBe('UNKNOWN');
    expect((await run({errors:[{message:'synthetic-secret'}]})).dockerfileOverride).toBe('UNKNOWN');
  });
  it("projects only the exact authenticated candidate setting and its active deployment", async () => {
    const configured=payload(), deployment={id:'22222222-2222-2222-2222-222222222222',status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}};
    const names={data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges:[{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:target.webServiceId}}],pageInfo:{hasNextPage:false}}}}};
    const value={data:{...configured.data,serviceInstance:{...configured.data.serviceInstance,activeDeployments:[deployment]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web',DATABASE_URL:'synthetic-private-database',OTHER_SECRET:'synthetic-private-value'}}};
    const fetcher=vi.fn(async (_url:string|URL|Request,init?:RequestInit)=>{
      const request=JSON.parse(String(init?.body));
      if(request.query.includes('DevtestWebSettings'))return response(configured);
      if(request.query.includes('DevtestWebVariableNames'))return response(names);
      expect(request.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});
      expect(request.query).toContain('variablesForServiceDeployment');expect(request.query).not.toMatch(/\bmutation\b/i);
      return response(value);
    });
    const output=vi.spyOn(console,'log'), errors=vi.spyOn(console,'error');
    try {
      const result=await readDevtestWebSettings('synthetic-private-token',fetcher);
      expect(result).toMatchObject({dockerfileOverride:'VERIFIED_EXPECTED',overrideDeploymentId:deployment.id,overrideDeploymentSha:deployment.meta.commitHash,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
      expect(isTrustedDevtestWebSettings(result)).toBe(false);expect(fetcher).toHaveBeenCalledTimes(3);
      const exposed=JSON.stringify([result,output.mock.calls,errors.mock.calls]);
      for(const secret of ['synthetic-private-token','synthetic-private-database','synthetic-private-value','DATABASE_URL','OTHER_SECRET'])expect(exposed).not.toContain(secret);
    } finally {output.mockRestore();errors.mockRestore();}
  });
  it("does not promote redacted, inconsistent, wrong-target or failed override observations", async () => {
    const configured=payload(), deployment={id:'22222222-2222-2222-2222-222222222222',status:'SUCCESS',meta:{commitHash:'b'.repeat(40)}};
    const names={data:{environment:{id:target.environmentId,projectId:target.projectId,variables:{edges:[{node:{name:'RAILWAY_DOCKERFILE_PATH',serviceId:target.webServiceId}}],pageInfo:{hasNextPage:false}}}}};
    const good=()=>({data:{...structuredClone(configured.data),serviceInstance:{...structuredClone(configured.data.serviceInstance),activeDeployments:[{...deployment}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web'}}});
    const scenarios:unknown[]=[];
    for(const path of [null,'[REDACTED]','other',undefined]) {const v=good();(v.data.variablesForServiceDeployment as {RAILWAY_DOCKERFILE_PATH:unknown}).RAILWAY_DOCKERFILE_PATH=path;scenarios.push(v);}
    const wrongService=good();wrongService.data.service.id=target.apiServiceId;scenarios.push(wrongService);
    const wrongEnvironment=good();wrongEnvironment.data.environment.id='wrong';scenarios.push(wrongEnvironment);
    const changed=good();changed.data.serviceInstance.rootDirectory='/different' as never;scenarios.push(changed);
    const noDeployment=good();noDeployment.data.serviceInstance.activeDeployments=[];scenarios.push(noDeployment);
    const duplicate=good();duplicate.data.serviceInstance.activeDeployments.push({...deployment});scenarios.push(duplicate);
    const failed=good();failed.data.serviceInstance.activeDeployments[0]!.status='FAILED';scenarios.push(failed);
    scenarios.push({errors:[{message:'synthetic-private-error'}]});
    for(const v of scenarios) {
      let count=0;const fetcher=vi.fn(async()=>response(++count===1?configured:count===2?names:v));
      const result=await readDevtestWebSettings('synthetic-private-token',fetcher);
      expect(result).toMatchObject({dockerfileOverride:'PRESENT',overrideDeploymentId:null,overrideDeploymentSha:null,authorizedToDeploy:false});
      expect(JSON.stringify(result)).not.toMatch(/synthetic-private/);
    }
    let count=0;const denied=vi.fn(async()=>++count===1?response(configured):count===2?response(names):response({},403));
    expect(await readDevtestWebSettings('synthetic-token',denied)).toMatchObject({dockerfileOverride:'PRESENT',overrideDeploymentId:null});
    count=0;const offline=vi.fn(async()=>{if(++count===1)return response(configured);if(count===2)return response(names);throw Error('synthetic-private-network-error')});
    const unavailable=await readDevtestWebSettings('synthetic-token',offline);expect(unavailable).toMatchObject({dockerfileOverride:'PRESENT',overrideDeploymentId:null});expect(JSON.stringify(unavailable)).not.toContain('synthetic-private-network-error');
  });
  it("fails closed on wrong identities, missing fields, provider errors and network failures", async () => {
    const wrong = payload(); wrong.data.environment.projectId = "wrong";
    const missing = payload(); delete (missing.data.serviceInstance as Partial<typeof missing.data.serviceInstance>).buildCommand;
    for (const fetcher of [vi.fn(async () => response(wrong)), vi.fn(async () => response(missing)), vi.fn(async () => response({ errors: [{ message: "synthetic-secret" }] })), vi.fn(async () => { throw Error("synthetic-secret"); })]) {
      const result = await readDevtestWebSettings("synthetic-token", fetcher);
      expect(result).toMatchObject({ status: "UNKNOWN", effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false });
      expect(JSON.stringify(result)).not.toMatch(/synthetic-secret|synthetic-token/);
    }
  });
});

describe("DevTest authenticated deployment metadata diagnostics", () => {
  const id='22222222-2222-2222-2222-222222222222', commit='b'.repeat(40), snapshot='33333333-3333-3333-3333-333333333333';
  const payload=()=>({data:{service:{id:target.webServiceId,projectId:target.projectId},environment:{id:target.environmentId,projectId:target.projectId},environmentStagedChanges:null as unknown,serviceInstance:{serviceId:target.webServiceId,environmentId:target.environmentId,activeDeployments:[{id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,status:'SUCCESS',snapshotId:snapshot,meta:{commitHash:commit,config:{secret:'synthetic-private-value'}}}],resolvedFileConfig:{deploymentId:id,commitHash:commit,configFile:'/apps/web/railway.toml' as string|null,fileManifest:{deploy:{startCommand:'synthetic-private-command'}}}}}});
  const run=async(value:unknown)=>readDevtestWebDeploymentEvidence('synthetic-private-token',vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{const request=JSON.parse(String(init?.body));expect(request.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId});expect(request.query).toContain('activeDeployments');expect(request.query).toContain('resolvedFileConfig');expect(request.query).not.toMatch(/\bmutation\b|variablesForServiceDeployment/i);return response(value)}));
  it('projects a fixed active deployment and matching file provenance without claiming effective settings',async()=>{
    const raw=payload();raw.data.environmentStagedChanges={hidden:'synthetic-private-stage'};
    const result=await run(raw);expect(result).toMatchObject({status:'OBSERVED',provenance:'UNVERIFIED',readStatus:'OBSERVED',deploymentId:id,deploymentSha:commit,metadata:'SOURCE_SHA_BOUND',metadataPresence:'PRESENT',manifestPresence:'NOT_PROVIDED',fileEvidence:'BOUND',fileManifestPresence:'HAS_ENTRIES',sufficiency:'INCOMPLETE',configFile:'ACTIVE_LEGACY_FILE',snapshot:'IDENTIFIER_ONLY',stagedChanges:'PRESENT',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});expect(isTrustedDevtestWebSettings(result)).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/synthetic-private|"fileManifest":/);
    const noFile=payload();noFile.data.serviceInstance.resolvedFileConfig.configFile=null;noFile.data.serviceInstance.resolvedFileConfig.fileManifest={} as never;
    expect(await run(noFile)).toMatchObject({configFile:'ACTIVE_NO_FILE',fileManifestPresence:'EMPTY',stagedChanges:'NONE',effectiveDeploymentConfiguration:'UNKNOWN'});
    const stale=payload();stale.data.serviceInstance.resolvedFileConfig.deploymentId=snapshot;
    expect(await run(stale)).toMatchObject({metadata:'SOURCE_SHA_BOUND',fileEvidence:'NOT_BOUND',fileManifestPresence:'UNREADABLE',configFile:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN'});
    const absent=payload();delete (absent.data as Partial<typeof absent.data>).environmentStagedChanges;
    expect((await run(absent)).stagedChanges).toBe('UNKNOWN');
  });
  it('reports only fixed presence categories for a deployment-bound serviceManifest',async()=>{
    const raw=payload();
    Object.assign(raw.data.serviceInstance.activeDeployments[0]!.meta,{serviceManifest:{rootDirectory:'synthetic-private-root',build:{builder:'DOCKERFILE',dockerfilePath:'synthetic-private-path',buildCommand:null},deploy:{startCommand:'synthetic-private-command',preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3},variables:{PASSWORD:'synthetic-private-secret'}}});
    const result=await run(raw);
    expect(result).toMatchObject({readStatus:'OBSERVED',metadataPresence:'PRESENT',manifestPresence:'PRESENT',fileEvidence:'BOUND',sufficiency:'UNVERIFIED',manifestFields:{builder:'PRESENT',dockerfilePath:'PRESENT',buildCommand:'NULL',rootDirectory:'PRESENT',startCommand:'PRESENT',preDeployCommand:'PRESENT',healthcheckPath:'PRESENT',healthcheckTimeout:'PRESENT',restartPolicyType:'PRESENT',restartPolicyMaxRetries:'PRESENT'},effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
    expect(JSON.stringify(result)).not.toMatch(/synthetic-private|PASSWORD|DOCKERFILE/);
    const partial=payload();Object.assign(partial.data.serviceInstance.activeDeployments[0]!.meta,{serviceManifest:{build:{builder:'synthetic-private-builder'},deploy:{}}});
    expect(await run(partial)).toMatchObject({manifestPresence:'PRESENT',sufficiency:'INCOMPLETE',manifestFields:{builder:'PRESENT',dockerfilePath:'NOT_PROVIDED',startCommand:'NOT_PROVIDED'},effectiveDeploymentConfiguration:'UNKNOWN'});
  });
  it('distinguishes a null provider result from an unreadable or unbound response',async()=>{
    const absent=payload();Object.assign(absent.data.serviceInstance.activeDeployments[0]!,{meta:null});Object.assign(absent.data.serviceInstance,{resolvedFileConfig:null});
    expect(await run(absent)).toMatchObject({status:'UNKNOWN',readStatus:'OBSERVED',metadataPresence:'NOT_PROVIDED',manifestPresence:'NOT_PROVIDED',fileEvidence:'NOT_PROVIDED',sufficiency:'INCOMPLETE',stagedChanges:'NONE',snapshot:'IDENTIFIER_ONLY',effectiveDeploymentConfiguration:'UNKNOWN'});
    const missing=payload();delete (missing.data.serviceInstance.activeDeployments[0] as Partial<typeof missing.data.serviceInstance.activeDeployments[0]>).meta;delete (missing.data.serviceInstance as Partial<typeof missing.data.serviceInstance>).resolvedFileConfig;
    expect(await run(missing)).toMatchObject({status:'UNKNOWN',readStatus:'OBSERVED',metadataPresence:'UNREADABLE',fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE',effectiveDeploymentConfiguration:'UNKNOWN'});
    const unbound=payload();unbound.data.serviceInstance.resolvedFileConfig.commitHash='c'.repeat(40);
    expect(await run(unbound)).toMatchObject({status:'OBSERVED',fileEvidence:'NOT_BOUND',configFile:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN'});
    const denied=await readDevtestWebDeploymentEvidence('synthetic-token',vi.fn(async()=>response({},403)));
    const offline=await readDevtestWebDeploymentEvidence('synthetic-token',vi.fn(async()=>{throw Error('synthetic-private-network')}));
    const invalid=await run({errors:[{message:'synthetic-private-error'}]});
    expect(denied).toMatchObject({readStatus:'ACCESS_DENIED',metadataPresence:'UNREADABLE',manifestFields:{builder:'UNREADABLE'},fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE'});
    expect(offline).toMatchObject({readStatus:'READ_FAILED',metadataPresence:'UNREADABLE',manifestFields:{builder:'UNREADABLE'},fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE'});
    expect(invalid).toMatchObject({readStatus:'INVALID_RESPONSE',metadataPresence:'UNREADABLE',manifestFields:{builder:'UNREADABLE'},fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE'});
    expect(JSON.stringify([denied,offline,invalid])).not.toContain('synthetic-private');
  });
  it('separates timeout, HTTP status, oversized response and invalid JSON without exposing provider data',async()=>{
    const timedOut=vi.fn(async()=>{const error=new Error('synthetic-private-timeout');error.name='TimeoutError';throw error});
    const timedOutStream=vi.fn(async()=>new Response(new ReadableStream({start(controller){controller.error(new DOMException('synthetic-private-stream','TimeoutError'))}})));
    const cases:[string,typeof fetch,number|null][]=[
      ['TIMEOUT',timedOut,null],
      ['TIMEOUT',timedOutStream,null],
      ['HTTP_ERROR',vi.fn(async()=>new Response('synthetic-private-http',{status:503})),503],
      ['RESPONSE_TOO_LARGE',vi.fn(async()=>new Response('x'.repeat(131073))),null],
      ['INVALID_JSON',vi.fn(async()=>new Response('{synthetic-private-json')),null],
      ['INVALID_JSON',vi.fn(async()=>new Response(null,{status:204})),null],
    ];
    for(const [readStatus,fetcher,httpStatus] of cases){
      const result=await readDevtestWebDeploymentEvidence('synthetic-private-token',fetcher);
      expect(result).toMatchObject({status:'UNKNOWN',readStatus,httpStatus,metadataPresence:'UNREADABLE',fileEvidence:'UNREADABLE',sufficiency:'UNREADABLE',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
      expect(JSON.stringify(result)).not.toContain('synthetic-private');
    }
    const prefix='{"data":{},"padding":"',suffix='"}',atLimit=prefix+'x'.repeat(131072-Buffer.byteLength(prefix+suffix))+suffix;
    expect((await readDevtestWebDeploymentEvidence('synthetic-token',vi.fn(async()=>new Response(atLimit)))).readStatus).toBe('TARGET_UNVERIFIED');
  });
  it('rejects wrong target, ambiguous deployment, invalid metadata and provider errors',async()=>{
    const samples:unknown[]=[];
    const wrongProject=payload();wrongProject.data.service.projectId='wrong';samples.push(wrongProject);
    const wrongEnv=payload();wrongEnv.data.environment.id='wrong';samples.push(wrongEnv);
    const wrongService=payload();wrongService.data.serviceInstance.activeDeployments[0]!.serviceId=target.apiServiceId;samples.push(wrongService);
    const wrongDeployment=payload();wrongDeployment.data.serviceInstance.activeDeployments[0]!.environmentId='wrong';samples.push(wrongDeployment);
    const duplicate=payload();duplicate.data.serviceInstance.activeDeployments.push(structuredClone(duplicate.data.serviceInstance.activeDeployments[0]!));samples.push(duplicate);
    const failed=payload();failed.data.serviceInstance.activeDeployments[0]!.status='FAILED';samples.push(failed);
    const invalidSha=payload();invalidSha.data.serviceInstance.activeDeployments[0]!.meta.commitHash='invalid';samples.push(invalidSha);
    samples.push({errors:[{message:'synthetic-private-error'}]});
    for(const sample of samples){const result=await run(sample);expect(result).toMatchObject({status:'UNKNOWN',metadata:'UNKNOWN',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});expect(JSON.stringify(result)).not.toContain('synthetic-private');}
    for(const fetcher of [vi.fn(async()=>response({},403)),vi.fn(async()=>{throw Error('synthetic-private-network')})]){const result=await readDevtestWebDeploymentEvidence('synthetic-private-token',fetcher);expect(result.status).toBe('UNKNOWN');expect(JSON.stringify(result)).not.toContain('synthetic-private');}
  });
  it('invalidates a prior override observation when deployment identity changes between reads',async()=>{
    const first={data:{service:{id:target.webServiceId,projectId:target.projectId},environment:{id:target.environmentId,projectId:target.projectId},serviceInstance:{serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:null,preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:'RAILPACK',dockerfilePath:null,railwayConfigFile:'/apps/web/railway.toml'}}};
    const vars={data:{...first.data,serviceInstance:{...first.data.serviceInstance,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:commit}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:'Dockerfile.web'}}};
    const later=payload();later.data.serviceInstance.activeDeployments[0]!.id=snapshot;
    const fetcher=vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{const req=JSON.parse(String(init?.body));return response(req.query.includes('DevtestWebSettings')?first:req.query.includes('DevtestWebDockerfileValue')?vars:later)});
    expect(await readDevtestWebConfigSettings('synthetic-token',fetcher)).toMatchObject({dockerfileOverride:'PRESENT',overrideDeploymentId:null,overrideDeploymentSha:null,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
  });
});

describe("DevTest Web provider rollback availability", () => {
  const current = "11111111-1111-1111-1111-111111111111", previous = "22222222-2222-2222-2222-222222222222";
  const payload = () => ({ data: { service: { id: target.webServiceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId: target.webServiceId, environmentId: target.environmentId, activeDeployments: [{ id: current, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] }, deployments: { edges: [{ node: { id: current, status: "SUCCESS", createdAt: "2026-01-02T00:00:00.000Z", meta: { commitHash: "a".repeat(40) }, canRollback: true } }, { node: { id: previous, status: "REMOVED", createdAt: "2026-01-01T00:00:00.000Z", meta: { commitHash: "b".repeat(40) }, canRollback: true } }], pageInfo: {hasNextPage:false} } } });
  it("checks the fixed target, current deployment and previous provider flag without making recovery claims", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      expect(request.variables).toEqual({ serviceId: target.webServiceId, environmentId: target.environmentId, input: { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.webServiceId } });
      expect(request.query).not.toMatch(/\bmutation\b/i); return response(payload());
    });
    const report = await readDevtestWebHistory("synthetic-token", fetcher);
    expect(report).toMatchObject({ status: "OBSERVED", provenance: "UNVERIFIED", current: { id: current, sha: "a".repeat(40), canRollback: true }, previous: { id: previous, sha: "b".repeat(40) }, historyCoverage:"ORDERED_PREFIX", authorizedToDeploy: false });
    expect(isTrustedDevtestWebHistory(report)).toBe(false); expect(fetcher).toHaveBeenCalledOnce(); expect(JSON.stringify(report)).not.toContain("synthetic-token");
  });
  it("keeps wrong targets, duplicate deployments and contradictory current SHA unknown", async () => {
    const wrong = payload(); wrong.data.service.projectId = "wrong";
    const duplicate = payload(); duplicate.data.deployments.edges.push(duplicate.data.deployments.edges[0]!);
    const conflict = payload(); conflict.data.deployments.edges[0]!.node.meta.commitHash = "c".repeat(40);
    const statusConflict = payload(); statusConflict.data.deployments.edges[0]!.node.status = "FAILED";
    for (const value of [wrong, duplicate, conflict, statusConflict]) expect((await readDevtestWebHistory("synthetic-token", vi.fn(async () => response(value)))).status).toBe("UNKNOWN");
    const unavailable = payload(); unavailable.data.deployments.edges[1]!.node.canRollback = false;
    expect((await readDevtestWebHistory("synthetic-token", vi.fn(async () => response(unavailable)))).previous).toBeNull();
    const failed = payload(); failed.data.deployments.edges[1]!.node.status = "FAILED";
    expect((await readDevtestWebHistory("synthetic-token", vi.fn(async () => response(failed)))).previous).toBeNull();
    const unordered=payload();unordered.data.deployments.edges.reverse();expect((await readDevtestWebHistory('synthetic-token',vi.fn(async()=>response(unordered)))).historyCoverage).toBe('UNKNOWN');
    const missingSha=payload();missingSha.data.deployments.edges[1]!.node.meta.commitHash='';const withUnknown=await readDevtestWebHistory('synthetic-token',vi.fn(async()=>response(missingSha)));expect(withUnknown.historyCoverage).toBe('ORDERED_PREFIX');expect(withUnknown.recent[1]?.sha).toBeNull();
    const truncated=payload();truncated.data.deployments.pageInfo.hasNextPage=true;expect((await readDevtestWebHistory('synthetic-token',vi.fn(async()=>response(truncated)))).historyCoverage).toBe('ORDERED_PREFIX');
  });
});

describe("active deployment read", () => {
  it("binds separate API and Web results to registry identities", async () => {
    const fetcher = provider(), result = await readActiveDeployments("synthetic-token", target.id, fetcher);
    expect(result.services.api?.id).toBe(target.apiServiceId); expect(result.services.web?.id).toBe(target.webServiceId);
    expect(result).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false }); expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain("synthetic-token");
    for (const [url, init] of fetcher.mock.calls) {
      expect(url).toBe("https://backboard.railway.com/graphql/v2");
      expect(init?.redirect).toBe("error");
      expect(String(init?.body)).not.toMatch(/\bmutation\b/i);
    }
  });
  it("never treats provider-shaped authenticity claims as verified evidence", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { variables: { serviceId: string } };
      const serviceId = request.variables.serviceId;
      return response({ authenticated: true, provenance: "AUTHENTICATED", data: { service: { id: serviceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId, environmentId: target.environmentId, activeDeployments: [{ id: serviceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } } });
    });
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.services.api).not.toBeNull(); expect(result.services.web).not.toBeNull();
    expect(result).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false });
    expect(isTrustedRailwayReport(result, target.id)).toBe(false);
    expect(isTrustedRailwayReport({ ...result, provenance: "VERIFIED" } as never, target.id)).toBe(false);
  });
  it("rejects unknown projects before any request", async () => {
    const fetcher = provider(); expect((await readActiveDeployments("synthetic", "unapproved", fetcher)).status).toBe("BLOCKED"); expect(fetcher).not.toHaveBeenCalled();
  });
  it("permits only the two approved service IDs for every approved project", async () => {
    for (const item of APPROVED_READ_ONLY_TARGETS) {
      const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as { variables: { serviceId: string; environmentId: string } };
        expect([item.apiServiceId, item.webServiceId]).toContain(request.variables.serviceId);
        expect(request.variables.environmentId).toBe(item.environmentId);
        return response({ errors: [] });
      });
      await readActiveDeployments("synthetic", item.id, fetcher); expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
  it("sanitizes network and malformed JSON errors", async () => {
    for (const fetcher of [vi.fn(async () => { throw new Error("synthetic-secret"); }), vi.fn(async () => new Response("not-json"))]) {
      const result = await readActiveDeployments("synthetic", target.id, fetcher);
      expect(result.services).toEqual({ api: null, web: null }); expect(JSON.stringify(result)).not.toContain("synthetic-secret");
    }
  });
  it("classifies explicit GraphQL permission errors without retaining details", async () => {
    const fetcher = vi.fn(async () => response({ errors: [{ extensions: { code: "FORBIDDEN" }, message: "synthetic-secret" }] }));
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.diagnostics).toContain("PERMISSION_DENIED"); expect(JSON.stringify(result)).not.toContain("synthetic-secret");
  });
  it.each(["errors", "multiple", "wrong-identity", "missing-sha", "http-401", "http-403"])("returns UNKNOWN for %s", async mode => {
    const fetcher = vi.fn(async () => {
      const data = { service: { id: target.apiServiceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId: target.apiServiceId, environmentId: target.environmentId, activeDeployments: [{ id: target.apiServiceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } };
      if (mode === "multiple") data.serviceInstance.activeDeployments.push(data.serviceInstance.activeDeployments[0]!);
      if (mode === "wrong-identity") data.service.projectId = "wrong";
      if (mode === "missing-sha") data.serviceInstance.activeDeployments[0]!.meta.commitHash = "";
      return response(mode === "errors" ? { errors: ["synthetic-private"], data } : { data }, mode === "http-401" ? 401 : mode === "http-403" ? 403 : 200);
    });
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.services).toEqual({ api: null, web: null }); expect(result.status).toBe("UNKNOWN");
    const code = mode === "errors" ? "GRAPHQL_FAILED" : mode === "wrong-identity" ? "IDENTITY_MISMATCH" : mode === "http-401" || mode === "http-403" ? "PERMISSION_DENIED" : "INCOMPLETE_RESPONSE";
    expect(result.diagnostics).toContain(code);
    expect(JSON.stringify(result)).not.toContain("synthetic-private");
  });
});
