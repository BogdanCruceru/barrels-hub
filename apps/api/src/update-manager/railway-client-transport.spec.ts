import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('node:https', () => ({ request: fixture.request }));
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '8.8.8.8', family: 4 }] }));
import { isTrustedClientIphoneConfiguration, readClientIphoneConfiguration, readProjectWebEvidence, readTrustedActiveDeployments, readTrustedWebOnlyHistory, isTrustedRailwayReport, isTrustedWebOnlyHistory } from './railway-oauth-transport';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { createBrowserOAuth, isTrustedBrowserObservation, isTrustedBrowserWebHistory } from './browser-oauth';
import { CLIENT_IPHONE as p, clientTarget as t, inspectClientIphoneConfiguration } from './client-iphone-policy';
import { collectClientIphoneRouteHealth } from './https-health-collector';

// Exercise the real fixed transport with HTTPS fully replaced, not the injected
// fetch seam. Only synthetic credentials/errors are used; no sockets are opened.
function mockHttps(kind: 'request' | 'response' | 'sync' | 'timeout' | 'status', code: unknown = 'UNKNOWN', status = 200) {
  fixture.request.mockImplementation((_url, options, callback) => {
    const error = Object.assign(new Error('isolated-private-message https://private.invalid/credential'), { code, hostname: 'isolated-private-host', address: 'isolated-private-address', token: 'isolated-private-token' });
    if (kind === 'sync') throw error;
    expect(options).toMatchObject({ method: 'POST', rejectUnauthorized: true, minVersion: 'TLSv1.2', timeout: 10000 });
    const req: any = new EventEmitter(); req.destroy = vi.fn();
    req.end = () => queueMicrotask(() => {
      if (kind === 'request') { req.emit('error', error); return; }
      if (kind === 'timeout') { req.emit('timeout'); return; }
      const res: any = new EventEmitter(); res.statusCode = status; callback(res);
      if (kind === 'response') { res.emit('error', error); return; }
      res.emit('data', Buffer.from('{"data":null}')); res.emit('end');
    });
    return req;
  });
}
beforeEach(() => { fixture.request.mockReset(); });

it.each(['commercial','client-production'] as const)('scopes project reads to the approved %s services and rejects foreign results', async id => {
  const target = approvedWebOnlyTarget(id)!;
  let foreign = false;
  fixture.request.mockImplementation((url, options, callback) => {
    expect(url).toBe('https://backboard.railway.com/graphql/v2');
    expect(options.headers).toEqual({ 'Project-Access-Token': 'synthetic-only', 'content-type': 'application/json' });
    const req = new EventEmitter() as EventEmitter & { end: (body: string) => void; destroy: () => void };
    req.destroy = () => {};
    req.end = body => queueMicrotask(() => {
      const {query, variables} = JSON.parse(body);
      const {serviceId, environmentId} = variables;
      expect(query).toMatch(/^query /);
      expect(environmentId).toBe(target.environmentId);
      expect([target.apiServiceId, target.webServiceId]).toContain(serviceId);
      if (variables.input) expect(variables.input).toEqual({ projectId: target.projectId, environmentId, serviceId: target.webServiceId });
      const projectId = foreign ? '11111111-1111-4111-8111-111111111111' : target.projectId;
      const active = {id:serviceId,status:'SUCCESS',meta:{commitHash:'a'.repeat(40)}};
      const data = {service:{id:serviceId,projectId},environment:{id:environmentId,projectId},
        serviceInstance:{serviceId,environmentId,activeDeployments:[active]},
        deployments:{edges:[{node:{...active,createdAt:new Date(Date.now()-1000).toISOString(),canRollback:true}}],pageInfo:{hasNextPage:false}}};
      const reply = Object.assign(new EventEmitter(), {statusCode:200});
      callback(reply);
      reply.emit('data', Buffer.from(JSON.stringify({data})));reply.emit('end');
    });
    return req;
  });
  const reader = () => readProjectWebEvidence('synthetic-only', id, 'reconciliation');
  const first = await reader();
  expect(fixture.request).toHaveBeenCalledTimes(3);
  expect(first.active?.services).toMatchObject({api:{sha:'a'.repeat(40)},web:{sha:'a'.repeat(40)}});
  expect(first.history).toMatchObject({status:'OBSERVED',current:{canRollback:true}});
  foreign = true;
  const rejected = await reader();
  expect(rejected.active?.services).toMatchObject({api:null,web:null});
  expect(rejected.history?.status).toBe('UNKNOWN');
});
function mockClientConfiguration() {
  const scope={service:{id:t.webServiceId,projectId:t.projectId},environment:{id:t.environmentId,projectId:t.projectId}};
  const active=(serviceId:string,id:string)=>({serviceId,environmentId:t.environmentId,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:p.baseline}}]});
  const raw:any={data:{...scope,environment:{...scope.environment,config:{services:{[t.webServiceId]:{source:{repo:'BogdanCruceru/barrels-hub',branch:p.sourceBranch},build:{builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web'},variables:{}}}}},apiService:{id:t.apiServiceId,projectId:t.projectId},web:active(t.webServiceId,p.webId),api:active(t.apiServiceId,p.apiId),environmentStagedChanges:null,variablesForServiceDeployment:{API_PROXY_UPSTREAM:'https://balanced-solace-production-8717.up.railway.app',VITE_API_URL:'/api/v1',PRIVATE_FIXTURE:'isolated-private-variable'}}};
  const settings:any={data:{...scope,serviceInstance:{serviceId:t.webServiceId,environmentId:t.environmentId,rootDirectory:'/',buildCommand:null,startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,railwayConfigFile:null}}};
  const requests:any[]=[];
  const api:any={...structuredClone(raw.data.api),id:'isolated-api-instance'};api.activeDeployments[0].snapshotId='isolated-api-snapshot';
  const internal:any={data:{environment:scope.environment,apiService:raw.data.apiService,api,apiSnapshot:{id:'isolated-api-snapshot',variables:{PORT:'8080',PRIVATE_FIXTURE:'isolated-private-secret'}},privateNetworks:[{publicId:'isolated-network',projectId:t.projectId,environmentId:t.environmentId,dnsName:'railway',deletedAt:null}]}};
  const endpoint:any={data:{privateNetworkEndpoint:{publicId:'isolated-endpoint',serviceInstanceId:api.id,dnsName:'isolated-api',newDnsName:null,syncStatus:'ACTIVE',deletedAt:null}}};
  const failures:any={};
  const health:any={status:200,contentType:'application/json',cacheControl:'no-store',body:JSON.stringify({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}}),after:()=>{}};
  fixture.request.mockImplementation((url,options,callback)=>{
    if (typeof url === 'object') {
      expect(url).toMatchObject({hostname:'romantic-respect-production-2bb8.up.railway.app',method:'GET',path:'/api/v1/health/ready',family:4,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false});
      expect(url.headers.authorization).toBeUndefined();expect(url.headers['Project-Access-Token']).toBeUndefined();
      const req:any=new EventEmitter();req.end=()=>queueMicrotask(()=>{const res:any=new EventEmitter();res.statusCode=health.status;res.headers={'content-type':health.contentType,'cache-control':health.cacheControl};res.destroy=()=>{};options(res);res.emit('data',Buffer.from(health.body));res.emit('end');health.after();});return req;
    }
    expect(url).toBe('https://backboard.railway.com/graphql/v2');
    expect(options).toMatchObject({method:'POST',rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:10000});
    const req:any=new EventEmitter();req.destroy=vi.fn();
    req.end=(body:string)=>queueMicrotask(()=>{const request=JSON.parse(body);requests.push(request);const kind=request.query.includes('ClientInternalApiEndpoint')?'endpoint':request.query.includes('ClientInternalApiRoute')?'internal':request.query.includes('ClientIphoneConfigurationSnapshot')?'raw':'settings';const res:any=new EventEmitter();res.statusCode=failures[kind]??200;callback(res);res.emit('data',Buffer.from(JSON.stringify({raw,settings,internal,endpoint}[kind])));res.emit('end');});
    return req;
  });
  return {raw,settings,requests,internal,endpoint,failures,health};
}
function missingPortFixture() {
  const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-api.railway.internal:8080/';
  delete f.internal.data.apiSnapshot.variables.PORT;
  f.internal.data.api.domains={serviceDomains:[{domain:'balanced-solace-production-8717.up.railway.app',targetPort:8080}]};
  return f;
}
const release={baseline:p.baseline,candidate:p.candidate};
function mockProgressReads(state='DEPLOYING') {
  const f:any={state,sha:p.candidate,project:t.projectId,apiState:'SUCCESS',requests:[]};
  fixture.request.mockImplementation((_url,options,callback)=>{
    expect(options.headers.authorization).toBe('Bearer isolated-fixture');
    const req:any=new EventEmitter();req.destroy=()=>{};
    req.end=(body:string)=>queueMicrotask(()=>{
      const q=JSON.parse(body),sid=q.variables.serviceId,isWeb=sid===t.webServiceId;f.requests.push(q);
      const web={id:'33333333-3333-3333-3333-333333333333',status:f.state,meta:{commitHash:f.sha}},active=isWeb?web:{id:p.apiId,status:f.apiState,meta:{commitHash:p.baseline}};
      const data:any={service:{id:sid,projectId:f.project},environment:{id:t.environmentId,projectId:f.project},serviceInstance:{serviceId:sid,environmentId:t.environmentId,activeDeployments:[active]}};
      if(q.query.includes('DevtestWebHistory'))data.deployments={edges:[{node:{...web,createdAt:new Date(Date.now()-1000).toISOString(),canRollback:false}},{node:{id:p.webId,status:'REMOVED',createdAt:new Date(Date.now()-60000).toISOString(),meta:{commitHash:p.baseline},canRollback:true}}],pageInfo:{hasNextPage:false}};
      const res:any=new EventEmitter();res.statusCode=200;callback(res);res.emit('data',Buffer.from(JSON.stringify({data})));res.emit('end');
    });return req;
  });return f;
}
describe('Client fixed Railway transport diagnostics without live access', () => {
  it('preserves native proof provenance for exact Client DEPLOYING and SUCCESS through the existing OAuth projection',async()=>{
    const f=mockProgressReads();
    for(const state of ['DEPLOYING','SUCCESS']){
      f.state=state;const rail=await readTrustedActiveDeployments('isolated-fixture',t.id),history=await readTrustedWebOnlyHistory('isolated-fixture',t.id);
      expect(isTrustedRailwayReport(rail,t.id)).toBe(true);expect(isTrustedWebOnlyHistory(history,t.id)).toBe(true);expect(rail.services.web?.state).toBe(state);expect(rail.services.api?.state).toBe('SUCCESS');expect(history.recent[0]?.status).toBe(state);
      expect(isTrustedRailwayReport({...rail},t.id)).toBe(false);expect(isTrustedWebOnlyHistory({...history},t.id)).toBe(false);
      const hooks=createBrowserOAuth(()=>({begin:async()=>({authorizationUrl:'https://isolated.invalid',completed:Promise.resolve(true)}),isAuthenticated:()=>true,expiresAt:()=>Date.now()+60000,read:async()=>rail,readHistory:async()=>history,close:async()=>{}} as any));
      await hooks.begin(()=>true);const projected=await hooks.read(t.id,()=>true,Date.now()+60000),projectedHistory=await hooks.readWebHistory!(()=>true,Date.now()+60000,t.id);
      expect(isTrustedBrowserObservation(projected,t.id)).toBe(true);expect(isTrustedBrowserWebHistory(projectedHistory)).toBe(true);expect((projected as any).services.web.state).toBe(state);hooks.close();
    }
    expect(f.requests.every((q:any)=>!q.query.includes('mutation')&&q.variables.environmentId===t.environmentId)).toBe(true);
  });
  it.each(['FAILED','CRASHED','BUILDING','foreign-sha','foreign-project','api-deploying','other-target'])('does not grant a Client progress proof for %s',async mode=>{
    const f=mockProgressReads();if(mode==='foreign-sha')f.sha=p.baseline;else if(mode==='foreign-project')f.project='foreign';else if(mode==='api-deploying')f.apiState='DEPLOYING';else if(mode!=='other-target')f.state=mode;
    const target=mode==='other-target'?'development-test':t.id;
    const rail=await readTrustedActiveDeployments('isolated-fixture',target),history=await readTrustedWebOnlyHistory('isolated-fixture',target);
    expect(isTrustedRailwayReport(rail,target)).toBe(false);expect(rail.diagnostics.length).toBeGreaterThan(0);
    // API failure does not erase an independent history read; it still blocks
    // trusted active proof and the coordinator's unchanged-API requirement.
    if(mode!=='api-deploying')expect(isTrustedWebOnlyHistory(history,target)).toBe(false);
  });
  it('seals the exact missing-PORT fallback only after one Web ready GET and stable complete Railway rereads',async()=>{
    const f=missingPortFixture();const first=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);
    expect(first.status).toBe('MATCH');expect(first.staged).toBe('EMPTY');expect(first.authorizedToDeploy).toBe(false);expect(isTrustedClientIphoneConfiguration(first)).toBe(true);expect(isTrustedClientIphoneConfiguration({...first})).toBe(false);
    expect(fixture.request).toHaveBeenCalledTimes(9);expect(f.requests).toHaveLength(8);expect(f.requests.every(q=>!q.query.includes('mutation'))).toBe(true);
    expect(f.requests[2].query).toContain('domains { serviceDomains { domain targetPort } }');expect(f.requests.slice(4)).toEqual([f.requests[0],f.requests[1],f.requests[2],f.requests[3]]);
    expect(JSON.stringify(first)).not.toContain('isolated-');expect(JSON.stringify(first)).not.toContain('8080');
    // Fresh observation timestamps do not invalidate a still-identical review.
    expect((await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release)).configurationDigest).toBe(first.configurationDigest);
    f.endpoint.data.privateNetworkEndpoint.publicId='new-endpoint';
    const changed=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(changed.status).toBe('MATCH');expect(changed.configurationDigest).not.toBe(first.configurationDigest);
    f.internal.data.apiSnapshot.variables.PORT='8080';const explicit=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(explicit.status).toBe('MATCH');expect(explicit.configurationDigest).not.toBe(changed.configurationDigest);
  });
  it.each([undefined,{baseline:p.candidate,candidate:p.candidate},{baseline:p.baseline,candidate:'f'.repeat(40)}])('does not probe or apply the exception outside the exact approved release (%#)',async pair=>{
    missingPortFixture();const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',pair);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(fixture.request).toHaveBeenCalledTimes(4);
  });
  it.each([null,8080,'','08080','65536','3000'])('never falls back for an explicit invalid or contradictory PORT (%#)',async port=>{
    const f=missingPortFixture();f.internal.data.apiSnapshot.variables.PORT=port;const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(r.status).toBe('UNKNOWN');expect(fixture.request).toHaveBeenCalledTimes(4);
  });
  it.each([
    (f:any)=>delete f.internal.data.api.domains,(f:any)=>f.internal.data.api.domains.serviceDomains=[],
    (f:any)=>f.internal.data.api.domains.serviceDomains.push(structuredClone(f.internal.data.api.domains.serviceDomains[0])),
    (f:any)=>f.internal.data.api.domains.serviceDomains[0].domain='foreign.invalid',
    ...[null,'8080',0,65536,8081].map(port=>(f:any)=>f.internal.data.api.domains.serviceDomains[0].targetPort=port),
    ...[null,8080,'3000','08080',''].map(port=>(f:any)=>f.internal.data.apiSnapshot.variables.API_PORT=port),
    (f:any)=>f.internal.data.apiService.projectId='foreign',(f:any)=>f.internal.data.environment.id='foreign',
    (f:any)=>f.internal.data.api.serviceId=t.webServiceId,(f:any)=>f.internal.data.api.activeDeployments[0].meta.commitHash=p.candidate,
    (f:any)=>f.internal.data.apiSnapshot.id='foreign', (f:any)=>f.endpoint.data.privateNetworkEndpoint.serviceInstanceId='foreign',
    (f:any)=>f.endpoint.data.privateNetworkEndpoint.syncStatus='PENDING',
    (f:any)=>f.raw.data.web.activeDeployments[0].meta.commitHash=p.candidate,
    (f:any)=>f.raw.data.environmentStagedChanges={},(f:any)=>f.settings.data.serviceInstance.buildCommand='unapproved',
  ])('keeps missing, ambiguous, foreign or contradictory provider evidence blocked (%#)',async change=>{
    const f=missingPortFixture();change(f);const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
  });
  it.each([
    (f:any)=>f.health.status=503,(f:any)=>f.health.status=302,(f:any)=>f.health.body='{}',
    (f:any)=>f.health.body='not-json',(f:any)=>f.health.contentType='text/html',
    (f:any)=>f.health.cacheControl='max-age=0',(f:any)=>f.health.cacheControl='x-no-store',
  ])('blocks unsuccessful, redirected, malformed or cacheable Web health without retry (%#)',async change=>{
    const f=missingPortFixture();change(f);const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(fixture.request).toHaveBeenCalledTimes(5);
  });
  it.each([
    (f:any)=>f.raw.data.api.activeDeployments[0].id='changed',
    (f:any)=>f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://foreign.railway.internal:8080/',
    (f:any)=>f.raw.data.environment.config.services[t.webServiceId].variables.changed={value:'isolated-private'},
    (f:any)=>f.settings.data.serviceInstance.healthcheckTimeout=120,
    (f:any)=>f.internal.data.api.domains.serviceDomains[0].targetPort=8081,
    (f:any)=>f.internal.data.apiSnapshot.variables.PORT='8080',
    (f:any)=>f.endpoint.data.privateNetworkEndpoint.publicId='changed',
    (f:any)=>f.raw.data.environmentStagedChanges={},
  ])('blocks before/after drift in every proof input (%#)',async change=>{
    const f=missingPortFixture();f.health.after=()=>change(f);const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.configurationDigest).toBeNull();expect(fixture.request).toHaveBeenCalledTimes(9);
  });
  it.each(['raw','settings','internal','endpoint'])('blocks a failed post-health %s read without retry',async key=>{
    const f=missingPortFixture();f.health.after=()=>f.failures[key]=403;const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(fixture.request).toHaveBeenCalledTimes(9);
  });
  it('blocks expired observations and untrusted injected reads',async()=>{
    const f=missingPortFixture();let clock:ReturnType<typeof vi.spyOn>|undefined;f.health.after=()=>{clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+31000);};
    try {expect((await readClientIphoneConfiguration('isolated-fixture',undefined,'project',release)).status).toBe('UNKNOWN');}finally{clock?.mockRestore();}
    fixture.request.mockClear();const r=await readClientIphoneConfiguration('isolated-fixture',async(_url,init)=>{const query=JSON.parse(String(init?.body)).query;return new Response(JSON.stringify(query.includes('ClientInternalApiEndpoint')?f.endpoint:query.includes('ClientInternalApiRoute')?f.internal:query.includes('ClientIphoneConfigurationSnapshot')?f.raw:f.settings));},'project',release);
    expect(r.status).toBe('UNKNOWN');expect(isTrustedClientIphoneConfiguration(r)).toBe(false);expect(fixture.request).not.toHaveBeenCalled();
  });
  it('rejects forged or cloned health evidence, and binds accepted provenance without raw response values',async()=>{
    const f=missingPortFixture(),observedAt=new Date().toISOString(),health=await collectClientIphoneRouteHealth();
    const evidence={raw:f.internal,endpoint:f.endpoint,fallback:{release,health,after:{snapshot:structuredClone(f.raw),settings:structuredClone(f.settings),raw:structuredClone(f.internal),endpoint:structuredClone(f.endpoint)}}};
    const first=inspectClientIphoneConfiguration(f.raw,f.settings,observedAt,evidence);expect(first.status).toBe('MATCH');expect(isTrustedClientIphoneConfiguration(first)).toBe(false);
    const cloned={...evidence,fallback:{...evidence.fallback,health:{...health}}};expect(inspectClientIphoneConfiguration(f.raw,f.settings,observedAt,cloned).status).toBe('UNKNOWN');
    // Object property order is immaterial; all observed values remain bound.
    const reverse=(v:any):any=>Array.isArray(v)?v.map(reverse):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).reverse().map(([k,x])=>[k,reverse(x)])):v;
    evidence.fallback.after=reverse(evidence.fallback.after);expect(inspectClientIphoneConfiguration(f.raw,f.settings,observedAt,evidence).configurationDigest).toBe(first.configurationDigest);
    f.internal.data.apiSnapshot.variables.API_PORT='8080';evidence.fallback.after.raw=structuredClone(f.internal);const changed=inspectClientIphoneConfiguration(f.raw,f.settings,observedAt,evidence);expect(changed.status).toBe('MATCH');expect(changed.configurationDigest).not.toBe(first.configurationDigest);
  });
  it('permits only the fixed Client read requests with the Project Token and seals sanitized provider evidence', async () => {
    const f=mockClientConfiguration();
    const r = await readClientIphoneConfiguration('isolated-fixture', undefined, 'project');
    expect(fixture.request).toHaveBeenCalledTimes(2);expect(r.status).toBe('MATCH');expect(r.diagnostics).toEqual([]);expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/);expect(r.authorizedToDeploy).toBe(false);
    for(const [,options] of fixture.request.mock.calls){expect(Object.keys(options.headers).sort()).toEqual(['Project-Access-Token','content-type']);expect(options.headers['Project-Access-Token']).toBe('isolated-fixture');}
    expect(f.requests.every(q=>!q.query.includes('mutation')&&q.variables.environmentId===t.environmentId)).toBe(true);
    const snapshot=f.requests.find(q=>q.query.includes('ClientIphoneConfigurationSnapshot'));expect(snapshot.variables).toEqual({projectId:t.projectId,environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId,input:{projectId:t.projectId,environmentId:t.environmentId}});
    expect(isTrustedClientIphoneConfiguration(r)).toBe(true); expect(isTrustedClientIphoneConfiguration({...r})).toBe(false);
    expect(JSON.stringify(r)).not.toContain('isolated-fixture');expect(JSON.stringify(r)).not.toContain('isolated-private-variable');
  });
  it('binds the project-backed Client configuration to the current Web and API generations independently', async () => {
    const f=mockClientConfiguration();
    const web=f.raw.data.web.activeDeployments[0], api=f.raw.data.api.activeDeployments[0];
    const expected={webDeploymentId:'22222222-2222-4222-8222-222222222222',apiDeploymentId:'11111111-1111-4111-8111-111111111111',
      webSha:'b'.repeat(40),apiSha:'a'.repeat(40)};
    Object.assign(web,{id:expected.webDeploymentId,meta:{commitHash:expected.webSha}});
    Object.assign(api,{id:expected.apiDeploymentId,meta:{commitHash:expected.apiSha}});
    const observe=()=>readClientIphoneConfiguration('isolated-fixture',undefined,'project',undefined,expected);
    const verified=await observe();
    expect(verified).toMatchObject({status:'MATCH',...expected});
    expect(isTrustedClientIphoneConfiguration(verified)).toBe(true);
    api.meta.commitHash=expected.webSha;
    expect(await observe()).toMatchObject({status:'UNKNOWN',reasons:expect.arrayContaining(['BASELINE_CHANGED'])});
  });
  it('keeps the default OAuth adapter Bearer-only and does not reinterpret its credential',async()=>{
    mockClientConfiguration();const r=await readClientIphoneConfiguration('isolated-fixture');expect(r.status).toBe('MATCH');
    for(const [,options] of fixture.request.mock.calls){expect(Object.keys(options.headers).sort()).toEqual(['authorization','content-type']);expect(options.headers.authorization).toBe('Bearer isolated-fixture');}
  });
  it('reads normalized proxy and bound timeout evidence through the existing two fixed Client queries',async()=>{
    const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='https://balanced-solace-production-8717.up.railway.app:443/';f.settings.data.serviceInstance.healthcheckTimeout=null;
    f.raw.data.web.activeDeployments[0].meta.serviceManifest={deploy:{healthcheckPath:'/',healthcheckTimeout:60},PRIVATE_FIXTURE:'isolated-private-meta'};
    const first=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');expect(first.status).toBe('MATCH');expect(isTrustedClientIphoneConfiguration(first)).toBe(true);expect(fixture.request).toHaveBeenCalledTimes(2);expect(first.authorizedToDeploy).toBe(false);expect(JSON.stringify(first)).not.toContain('isolated-private');
    f.raw.data.web.activeDeployments[0].meta.serviceManifest.deploy.healthcheckTimeout=120;
    const changed=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');expect(changed.status).toBe('MATCH');expect(changed.configurationDigest).not.toBe(first.configurationDigest);expect(fixture.request).toHaveBeenCalledTimes(4);
    expect(f.requests.every(q=>!q.query.includes('mutation')&&!q.query.includes('resolvedFileConfig'))).toBe(true);
  });
  it('preserves categorical URI and first fallback failure when the private proof is insufficient',async()=>{
    const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-private.railway.internal:3000/';f.settings.data.serviceInstance.healthcheckTimeout=null;
    f.raw.data.web.activeDeployments[0].meta.serviceManifest={deploy:{healthcheckPath:'/',healthcheckTimeout:'isolated-private-timeout'}};
    const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');
    expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(isTrustedClientIphoneConfiguration(r)).toBe(true);expect(isTrustedClientIphoneConfiguration({...r})).toBe(false);
    expect(r.diagnostics).toEqual([
      {request:'SNAPSHOT',field:'data.variablesForServiceDeployment.API_PROXY_UPSTREAM',reason:'UNAPPROVED_ROUTE',httpStatus:null,uri:{form:'HTTP_URL',host:'RAILWAY_INTERNAL',port:'OTHER',issue:'SCHEME'}},
      {request:'SETTINGS',field:'data.serviceInstance.healthcheckTimeout',reason:'NULL',httpStatus:null,timeoutFallback:{check:'MANIFEST_HEALTHCHECK_TIMEOUT',reason:'INVALID_TYPE'}},
    ]);
    expect(fixture.request).toHaveBeenCalledTimes(4);expect(f.requests.every(q=>!q.query.includes('mutation'))).toBe(true);expect(r.authorizedToDeploy).toBe(false);expect(JSON.stringify(r)).not.toContain('isolated-private');expect(JSON.stringify(r)).not.toContain('3000');
  });
  it('collects and seals exact Client API snapshot and endpoint evidence without exposing variables',async()=>{
    const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-api.railway.internal:8080/';
    const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');expect(r.status).toBe('MATCH');expect(isTrustedClientIphoneConfiguration(r)).toBe(true);expect(isTrustedClientIphoneConfiguration({...r})).toBe(false);expect(fixture.request).toHaveBeenCalledTimes(4);
    expect(f.requests[2].variables).toEqual({environmentId:t.environmentId,api:t.apiServiceId,deploymentId:p.apiId});expect(f.requests[3].variables).toEqual({environmentId:t.environmentId,api:t.apiServiceId,privateNetworkId:'isolated-network'});
    expect(f.requests.every(q=>!q.query.includes('mutation'))).toBe(true);expect(JSON.stringify(r)).not.toContain('isolated-');expect(r.authorizedToDeploy).toBe(false);
  });
  it.each(['internal','endpoint'])('fails closed without retry when the %s proof read is denied',async key=>{
    const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-api.railway.internal:8080/';f.failures[key]=403;
    const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.configurationDigest).toBeNull();expect(fixture.request).toHaveBeenCalledTimes(key==='internal'?3:4);expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it.each(['mutation','target','extra','network'])('rejects a substituted endpoint %s before HTTPS',async mode=>{
    const f=mockClientConfiguration();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-api.railway.internal:8080/';const serialize=JSON.stringify;
    const spy=vi.spyOn(JSON,'stringify').mockImplementation(value=>{if(value?.query?.includes('ClientInternalApiEndpoint')){const q=structuredClone(value);if(mode==='mutation')q.query=q.query.replace('query ','mutation ');else if(mode==='target')q.variables.api=t.webServiceId;else if(mode==='extra')q.variables.extra=true;else q.variables.privateNetworkId='invalid network';return serialize(q);}return serialize(value);});
    let r;try{r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');}finally{spy.mockRestore();}
    expect(fixture.request).toHaveBeenCalledTimes(3);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.configurationDigest).toBeNull();
  });
  it.each([
    (q:any)=>q.query=q.query.replace('query ','mutation '),
    (q:any)=>q.query='query Unapproved { me { id } }',
    (q:any)=>q.variables.environmentId='foreign-environment',
    (q:any)=>q.variables.projectId='foreign-project',
    (q:any)=>q.variables[q.variables.web?'web':'serviceId']='foreign-service',
    (q:any)=>q.variables.api='foreign-api',
    (q:any)=>q.variables.input={projectId:'foreign-project',environmentId:t.environmentId},
    (q:any)=>q.variables.input={projectId:t.projectId,environmentId:'foreign-environment'},
    (q:any)=>q.variables.unapproved=true,
  ])('rejects a substituted query, target or extra input before HTTPS (%#)',async change=>{
    // Tamper only with the generated request at the serializer seam. The private
    // adapter compares against immutable request bodies captured at module load.
    const serialize=JSON.stringify;
    const spy=vi.spyOn(JSON,'stringify').mockImplementation(value=>{if(value?.query){const q=structuredClone(value);change(q);return serialize(q);}return serialize(value);});
    let r;
    try{r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');}finally{spy.mockRestore();}
    expect(fixture.request).not.toHaveBeenCalled();expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
    expect(r.diagnostics.every(d=>d.reason==='READ_FAILED'&&d.transport?.phase==='REQUEST_VALIDATION'&&d.transport.code==='REQUEST_SHAPE_REJECTED')).toBe(true);
  });
  it.each(['','invalid\ncredential','invalid credential','a'.repeat(8193)])('rejects malformed Project Token input before HTTPS (%#)',async credential=>{
    const r=await readClientIphoneConfiguration(credential,undefined,'project');expect(fixture.request).not.toHaveBeenCalled();expect(r.diagnostics[0]?.reason).toBe('CREDENTIAL_UNAVAILABLE');
  });
  it.each([
    (f:any)=>f.raw.data.environment.projectId='foreign',
    (f:any)=>f.raw.data.apiService.id='foreign',
    (f:any)=>f.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate,
    (f:any)=>f.settings.data.serviceInstance.buildCommand='unapproved',
    (f:any)=>f.raw.data.environmentStagedChanges={},
  ])('retains all response identity, baseline and configuration controls for Project Token reads (%#)',async change=>{
    const f=mockClientConfiguration();change(f);const r=await readClientIphoneConfiguration('isolated-fixture',undefined,'project');expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
  });
  const codes = ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','EPIPE','ENETUNREACH','EHOSTUNREACH','EACCES','EPERM','EPROTO','CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID','ABORT_ERR'];
  it.each(codes)('preserves allowlisted %s at the request and response stages without private details or retries', async code => {
    for (const credentialKind of ['bearer','project'] as const) for (const kind of ['request','response','sync'] as const) {
      fixture.request.mockReset(); mockHttps(kind, code);
      const r = await readClientIphoneConfiguration('isolated-fixture',undefined,credentialKind);
      expect(fixture.request).toHaveBeenCalledTimes(2); expect(r.status).toBe('UNKNOWN'); expect(r.configurationDigest).toBeNull(); expect(r.authorizedToDeploy).toBe(false);
      expect(r.diagnostics).toEqual(['SNAPSHOT','SETTINGS'].map(request => ({request,field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:kind==='response'?'RESPONSE_READ':'REQUEST',code}})));
      expect(r.diagnostics.every(d => Object.isFrozen(d.transport))).toBe(true); expect(JSON.stringify(r)).not.toContain('isolated-private'); expect(JSON.stringify(r)).not.toContain('isolated-fixture');
    }
  });
  it.each(['isolated-private-code', undefined, 42, {raw:'isolated-private-code'}])('keeps unknown transport codes private (%#)', async code => {
    mockHttps('request', code); const r = await readClientIphoneConfiguration('isolated-fixture');
    expect(r.diagnostics.every(d => d.transport?.code==='UNKNOWN' && d.transport.phase==='REQUEST')).toBe(true); expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('distinguishes local response construction failure', async () => {
    mockHttps('status', undefined, 0); const r = await readClientIphoneConfiguration('isolated-fixture');
    expect(r.diagnostics.every(d => d.transport?.phase==='RESPONSE_BUILD' && d.transport.code==='RESPONSE_BUILD_FAILED')).toBe(true);
  });
  it('does not relabel timeouts or HTTP failures as transport subcauses', async () => {
    for (const credentialKind of ['bearer','project'] as const) for (const kind of ['timeout','request','status'] as const) {
      fixture.request.mockReset(); mockHttps(kind,'ETIMEDOUT',403); const r = await readClientIphoneConfiguration('isolated-fixture',undefined,credentialKind);
      expect(r.diagnostics.every(d => d.reason===(kind==='status'?'ACCESS_DENIED':'TIMEOUT') && d.transport===undefined)).toBe(true); expect(fixture.request).toHaveBeenCalledTimes(2);
    }
  });
  it('recognizes a bounded nested code but never exception text or unknown nested data', async () => {
    const fail = (error: unknown) => readClientIphoneConfiguration('isolated-fixture', async () => { throw error; });
    const nested = await fail(new Error('isolated-private-message',{cause:{code:'ENOTFOUND',address:'isolated-private-address'}}));
    expect(nested.diagnostics.every(d => d.transport?.phase==='UNKNOWN' && d.transport.code==='ENOTFOUND')).toBe(true);
    const deep = await fail({cause:{cause:{cause:{code:'ENOTFOUND'}}}});
    expect(deep.diagnostics.every(d => d.transport?.code==='UNKNOWN')).toBe(true);
    const cyclic:any={code:'isolated-private-code'};cyclic.cause=cyclic;
    expect((await fail(cyclic)).diagnostics.every(d => d.transport?.code==='UNKNOWN')).toBe(true);
    expect(JSON.stringify(nested)).not.toContain('isolated-private');
  });
});
