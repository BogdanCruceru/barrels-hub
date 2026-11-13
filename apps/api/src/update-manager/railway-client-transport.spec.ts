import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('node:https', () => ({ request: fixture.request }));
import { isTrustedClientIphoneConfiguration, readClientIphoneConfiguration } from './railway-oauth-transport';
import { CLIENT_IPHONE as p, clientTarget as t } from './client-iphone-policy';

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
  fixture.request.mockImplementation((url,options,callback)=>{
    expect(url).toBe('https://backboard.railway.com/graphql/v2');
    expect(options).toMatchObject({method:'POST',rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:10000});
    const req:any=new EventEmitter();req.destroy=vi.fn();
    req.end=(body:string)=>queueMicrotask(()=>{const request=JSON.parse(body);requests.push(request);const kind=request.query.includes('ClientInternalApiEndpoint')?'endpoint':request.query.includes('ClientInternalApiRoute')?'internal':request.query.includes('ClientIphoneConfigurationSnapshot')?'raw':'settings';const res:any=new EventEmitter();res.statusCode=failures[kind]??200;callback(res);res.emit('data',Buffer.from(JSON.stringify({raw,settings,internal,endpoint}[kind])));res.emit('end');});
    return req;
  });
  return {raw,settings,requests,internal,endpoint,failures};
}
describe('Client fixed Railway transport diagnostics without live access', () => {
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
