import { describe, expect, it } from 'vitest';
import { CLIENT_IPHONE as p, clientTarget as t, inspectClientIphoneConfiguration, matchesClientIphoneDiff } from './client-iphone-policy';
import { isTrustedClientIphoneConfiguration, readClientIphoneConfiguration } from './railway-oauth-transport';

export function configurationFixture() {
  const active = (serviceId: string, id: string) => ({ serviceId, environmentId: t.environmentId, activeDeployments: [{ id, status: 'SUCCESS', meta: { commitHash: p.baseline } }] });
  const scope = { service: { id: t.webServiceId, projectId: t.projectId }, environment: { id: t.environmentId, projectId: t.projectId } };
  const settings: any = { ...scope, serviceInstance: { serviceId: t.webServiceId, environmentId: t.environmentId, rootDirectory: null, buildCommand: null, startCommand: null, preDeployCommand: [], healthcheckPath: '/', healthcheckTimeout: 60, restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 3, railwayConfigFile: null } };
  const data: any = { variablesForServiceDeployment:{API_PROXY_UPSTREAM:"https://balanced-solace-production-8717.up.railway.app",VITE_API_URL:"/api/v1"}, ...scope, environment: { ...scope.environment, config: { services: { [t.webServiceId]: { source: { repo: 'BogdanCruceru/barrels-hub', branch: p.sourceBranch }, build: { builder: 'DOCKERFILE', dockerfilePath: '/Dockerfile.web' }, deploy: { healthcheckPath: '/' }, variables: {} } }, sharedVariables: {} } }, apiService: { id: t.apiServiceId, projectId: t.projectId }, web: active(t.webServiceId, p.webId), api: active(t.apiServiceId, p.apiId), environmentStagedChanges: null };
  return { raw: { data }, settings: { data: settings }, data, service: settings.serviceInstance, web: data.environment.config.services[t.webServiceId] };
}
describe('approved Client iPhone configuration and exact patch boundary', () => {
  it('accepts the native Dockerfile plus explicit effective fields without certifying a restore', () => { const f = configurationFixture(), r = inspectClientIphoneConfiguration(f.raw,f.settings); expect(r.status).toBe('MATCH'); expect(r.diagnostics).toEqual([]); expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/); expect(isTrustedClientIphoneConfiguration(r)).toBe(false); });
  const identityFields = [
    ...['environment.id','environment.projectId','service.id','service.projectId','apiService.id','apiService.projectId'].map(field => ({request:'SNAPSHOT',field})),
    ...['environment.id','environment.projectId','service.id','service.projectId'].map(field => ({request:'SETTINGS',field})),
  ];
  it.each(identityFields)('identifies the exact rejected $request data.$field without returning its value', ({request,field}) => {
    for (const [value,reason] of [[undefined,'MISSING'],[null,'NULL'],[42,'INVALID_TYPE'],['isolated-private-identity','MISMATCH']]) {
      const f=configurationFixture(),raw=structuredClone(f.raw),settings=structuredClone(f.settings);
      const [scope,key]=field.split('.') as [string,string],data=request==='SNAPSHOT'?raw.data:settings.data;
      if(value===undefined)delete data[scope][key];else data[scope][key]=value;
      const r=inspectClientIphoneConfiguration(raw,settings);
      expect(r.status).toBe('UNKNOWN');expect(r.reasons).toEqual(['IDENTITY_UNVERIFIED']);expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
      expect(r.diagnostics).toEqual([{request,field:'data.'+field,reason,httpStatus:null}]);expect(JSON.stringify(r)).not.toContain('isolated-private-identity');
    }
  });
  it.each(['SNAPSHOT','SETTINGS'])('distinguishes envelope and scope failures in %s without GraphQL messages', request => {
    for(const [field,value,reason] of [['response',null,'NULL'],['response',[],'INVALID_TYPE'],['data',undefined,'MISSING'],['data',null,'NULL'],['data.environment',[],'INVALID_TYPE'],['data.service',undefined,'MISSING'],['errors',[],'GRAPHQL_ERROR'],['errors',[{message:'isolated-private-graphql',path:['isolated-private-field']}],'GRAPHQL_ERROR']] as const){
      const f=configurationFixture();let raw:any=structuredClone(f.raw),settings:any=structuredClone(f.settings);
      let response=request==='SNAPSHOT'?raw:settings;
      if(field==='response'){if(request==='SNAPSHOT')raw=value;else settings=value;}
      else {const parts=field.split('.');for(const part of parts.slice(0,-1))response=response[part];if(value===undefined)delete response[parts.at(-1)!];else response[parts.at(-1)!]=value;}
      const r=inspectClientIphoneConfiguration(raw,settings);expect(r.reasons).toEqual(['IDENTITY_UNVERIFIED']);expect(r.diagnostics).toEqual([{request,field,reason,httpStatus:null}]);expect(JSON.stringify(r)).not.toContain('isolated-private');
    }
  });
  it.each([
    (f: any) => { f.data.api.activeDeployments[0].meta.commitHash = p.candidate; },
    (f: any) => { f.data.service.projectId = 'foreign'; },
    (f: any) => { delete f.data.environmentStagedChanges; },
    (f: any) => { f.data.environmentStagedChanges = { id:'opaque_patch',environmentId:t.environmentId,status:'STAGED',patch:{services:{foreign:{}}} }; },
    (f: any) => { f.data.environmentStagedChanges = {}; },
    (f: any) => { f.web.build.builder = 'RAILPACK'; },
    (f: any) => { f.web.build.dockerfilePath = 'Dockerfile.api'; },
    (f: any) => { delete f.service.rootDirectory; },
    (f: any) => { f.service.buildCommand = 'unapproved'; },
    (f: any) => { f.service.startCommand = 'node arbitrary'; },
    (f: any) => { f.service.preDeployCommand = ['migration']; },
    (f: any) => { f.service.healthcheckPath = '/other'; },
    (f: any) => { f.service.railwayConfigFile = '/apps/web/railway.toml'; },
    (f: any) => { f.web.variables.RAILWAY_DOCKERFILE_PATH = { value:'redacted' }; },
    (f: any) => { f.web.source.branch = 'main'; },
    (f: any) => { f.raw.errors = []; },
    (f: any) => { f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM = 'https://barrelsapi-production.up.railway.app'; },
    (f: any) => { f.data.variablesForServiceDeployment.VITE_API_URL = 'https://unapproved.invalid'; },
    (f: any) => { delete f.data.variablesForServiceDeployment; },
  ])('blocks drift, missing evidence and sensitive configuration (%#)', change => { const f = configurationFixture(); change(f); expect(inspectClientIphoneConfiguration(f.raw,f.settings).status).toBe('UNKNOWN'); });
  it('recognizes an empty staged envelope with an opaque ID', () => { const f = configurationFixture(); f.data.environmentStagedChanges = { id:'opaque-patch_01',environmentId:t.environmentId,status:'STAGED',patch:{services:{},sharedVariables:{}} }; expect(inspectClientIphoneConfiguration(f.raw,f.settings).status).toBe('MATCH'); });
  it.each(['opaque:patch/+_=-.case','ă'.repeat(200),'a'.repeat(1024)])('reuses the opaque staged ID policy and empty-map normalization (%#)',id=>{
    for(const status of ['STAGED','COMMITTED']){const f=configurationFixture();f.data.environmentStagedChanges={id,environmentId:t.environmentId,status,patch:{services:{},sharedVariables:{},volumes:{},buckets:{},groups:{}}};const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('MATCH');expect(r.staged).toBe('EMPTY');expect(r.authorizedToDeploy).toBe(false);expect(JSON.stringify(r)).not.toContain(id);}
  });
  it.each([
    (f:any)=>delete f.data.environmentStagedChanges,
    ...[undefined,null,[],false].map(patch=>(f:any)=>{f.data.environmentStagedChanges={id:'opaque:patch',environmentId:t.environmentId,status:'STAGED',patch};}),
    ...['','space id','invisible\u200b','a'.repeat(1025)].map(id=>(f:any)=>{f.data.environmentStagedChanges={id,environmentId:t.environmentId,status:'STAGED',patch:{}};}),
    (f:any)=>{f.data.environmentStagedChanges={id:'opaque:patch',environmentId:'foreign',status:'STAGED',patch:{}};},
    ...['APPLYING','UNKNOWN',null].map(status=>(f:any)=>{f.data.environmentStagedChanges={id:'opaque:patch',environmentId:t.environmentId,status,patch:{}};}),
    ...[{services:{foreign:{}}},{services:null},{sharedVariables:false},{volumes:[]},{unapproved:{}}].map(patch=>(f:any)=>{f.data.environmentStagedChanges={id:'opaque:patch',environmentId:t.environmentId,status:'STAGED',patch};}),
    (f:any)=>{f.data.environmentStagedChanges={id:'opaque:patch',environmentId:t.environmentId,status:'COMMITTED',patch:{services:{foreign:{}}}};},
  ])('keeps real changes, invalid envelopes and incomplete staged evidence blocking (%#)',change=>{const f=configurationFixture();change(f);const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('STAGED_CHANGES');expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(r.staged).toBe('UNKNOWN');});
  it.each(['API_PROXY_UPSTREAM','VITE_API_URL'] as const)('identifies each rejected API route field %s without returning its value',key=>{
    for(const [value,reason] of [[undefined,'MISSING'],[null,'NULL'],[42,'INVALID_TYPE'],[{value:'isolated-private-route'},'INVALID_TYPE'],['https://isolated-private-route.invalid/secret','UNAPPROVED_ROUTE']] as const){
      const f=configurationFixture(),vars=f.data.variablesForServiceDeployment;if(value===undefined)delete vars[key];else vars[key]=value;
      const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.diagnostics).toEqual([{request:'SNAPSHOT',field:'data.variablesForServiceDeployment.'+key,reason,httpStatus:null}]);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(JSON.stringify(r)).not.toContain('isolated-private');
    }
  });
  it.each([[undefined,'MISSING'],[null,'NULL'],[[],'INVALID_TYPE'],['isolated-private-map','INVALID_TYPE']] as const)('identifies missing or unreadable rendered variables (%#)',(value,reason)=>{
    const f=configurationFixture();if(value===undefined)delete f.data.variablesForServiceDeployment;else f.data.variablesForServiceDeployment=value;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.diagnostics).toEqual([{request:'SNAPSHOT',field:'data.variablesForServiceDeployment',reason,httpStatus:null}]);expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it.each([
    ['healthcheckPath',undefined,'MISSING'],['healthcheckPath',null,'NULL'],['healthcheckPath',42,'INVALID_TYPE'],['healthcheckPath','/isolated-private-path','UNEXPECTED_PATH'],
    ['healthcheckTimeout',undefined,'MISSING'],['healthcheckTimeout',null,'NULL'],['healthcheckTimeout','60','INVALID_TYPE'],['healthcheckTimeout',{},'INVALID_TYPE'],['healthcheckTimeout',1.5,'NOT_INTEGER'],['healthcheckTimeout',Number.MAX_SAFE_INTEGER+1,'NOT_INTEGER'],['healthcheckTimeout',0,'OUT_OF_RANGE'],['healthcheckTimeout',301,'OUT_OF_RANGE'],
  ])('identifies rejected healthcheck field %s (%#)',(key,value,reason)=>{
    const f=configurationFixture();if(value===undefined)delete f.service[key as string];else f.service[key as string]=value;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('HEALTHCHECK');expect(r.diagnostics).toEqual([{request:'SETTINGS',field:'data.serviceInstance.'+key,reason,httpStatus:null}]);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it.each([1,60,300])('keeps the existing permitted timeout %s',timeout=>{const f=configurationFixture();f.service.healthcheckTimeout=timeout;const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('MATCH');expect(r.diagnostics).toEqual([]);});
  it('reports all four independent route/health subreasons with immutable safe diagnostics',()=>{
    const f=configurationFixture();f.data.variablesForServiceDeployment={API_PROXY_UPSTREAM:null,VITE_API_URL:42};f.service.healthcheckPath='/isolated-private-path';f.service.healthcheckTimeout=301;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.diagnostics.map(d=>[d.field,d.reason])).toEqual([['data.variablesForServiceDeployment.API_PROXY_UPSTREAM','NULL'],['data.variablesForServiceDeployment.VITE_API_URL','INVALID_TYPE'],['data.serviceInstance.healthcheckPath','UNEXPECTED_PATH'],['data.serviceInstance.healthcheckTimeout','OUT_OF_RANGE']]);expect(Object.isFrozen(r.diagnostics)).toBe(true);expect(r.diagnostics.every(Object.isFrozen)).toBe(true);expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('uses only fixed Client read queries; injected JSON never seals evidence', async () => {
    const f = configurationFixture(), calls: any[] = []; f.data.variablesForServiceDeployment.PRIVATE_TEST_VALUE = 'synthetic-private-value';
    const fetcher: any = async (_url: string, init: any) => { const body=JSON.parse(init.body); calls.push({...body,headers:init.headers}); return new Response(JSON.stringify(body.query.includes('Snapshot') ? f.raw : f.settings), {status:200}); };
    const r = await readClientIphoneConfiguration('isolated-fixture',fetcher,'project');
    expect(calls).toHaveLength(2); expect(calls.every(c=>!c.query.includes('mutation') && c.variables.environmentId===t.environmentId)).toBe(true);
    expect(r.status).toBe('MATCH'); expect(isTrustedClientIphoneConfiguration(r)).toBe(false);
    expect(JSON.stringify(r)).not.toContain('isolated-fixture'); expect(JSON.stringify(r)).not.toContain('synthetic-private-value'); expect(calls.every(c=>c.headers['Project-Access-Token']==='isolated-fixture'&&!c.headers.authorization)).toBe(true); expect(calls.find(c=>c.query.includes('Snapshot')).query).toContain('variablesForServiceDeployment(projectId: $projectId, environmentId: $environmentId, serviceId: $web)');
  });
  it('blocks a rejected read without exposing provider output', async () => { const r=await readClientIphoneConfiguration('isolated-fixture',async()=>new Response('private body',{status:403})); expect(r.status).toBe('UNKNOWN'); expect(JSON.stringify(r)).not.toContain('private body'); });
  it.each(['SNAPSHOT','SETTINGS'])('preserves sanitized read failures for %s without retries', async request => {
    const failures:[string,number|null,()=>Response|never][]=[
      ['HTTP_ERROR',400,()=>new Response('isolated-private-body',{status:400})],
      ['HTTP_ERROR',503,()=>new Response('isolated-private-body',{status:503})],
      ['ACCESS_DENIED',401,()=>new Response('isolated-private-body',{status:401})],
      ['ACCESS_DENIED',403,()=>new Response('isolated-private-body',{status:403})],
      ['TIMEOUT',null,()=>{throw Object.assign(new Error('isolated-private-timeout'),{name:'TimeoutError'});}],
      ['INVALID_JSON',null,()=>new Response('isolated-private-invalid-json')],
      ['RESPONSE_TOO_LARGE',null,()=>new Response('isolated-private-body'.repeat(10000))],
      ['READ_FAILED',null,()=>{throw new Error('isolated-private-network');}],
      ['READ_FAILED',null,()=>new Response(new ReadableStream({start(controller){controller.error(new Error('isolated-private-stream'));}}))],
    ];
    for(const [reason,httpStatus,fail] of failures){
      const f=configurationFixture();let calls=0;
      const r=await readClientIphoneConfiguration('isolated-fixture',async(_url,init)=>{
        calls++;const snapshot=JSON.parse(init!.body as string).query.includes('Snapshot');
        return (snapshot?'SNAPSHOT':'SETTINGS')===request?fail():new Response(JSON.stringify(snapshot?f.raw:f.settings));
      });
      expect(calls).toBe(2);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toEqual(['IDENTITY_UNVERIFIED']);expect(r.configurationDigest).toBeNull();expect(r.diagnostics).toEqual([{request,field:null,reason,httpStatus,...(reason==='READ_FAILED'?{transport:{phase:'UNKNOWN',code:'UNKNOWN'}}:{})}]);
      expect(isTrustedClientIphoneConfiguration(r)).toBe(false);expect(JSON.stringify(r)).not.toContain('isolated-private');expect(JSON.stringify(r)).not.toContain('isolated-fixture');
    }
  });
  it('reports both parallel failures in query order and never attempts to read an unusable credential',async()=>{
    let calls=0;
    const fetcher:any=async(_url:any,init:any)=>{calls++;if(JSON.parse(init.body).query.includes('Snapshot')){await Promise.resolve();throw new Error('private');}return new Response('private',{status:400});};
    const r=await readClientIphoneConfiguration('isolated-fixture',fetcher);
    expect(calls).toBe(2);expect(r.diagnostics).toEqual([{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'UNKNOWN',code:'UNKNOWN'}},{request:'SETTINGS',field:null,reason:'HTTP_ERROR',httpStatus:400}]);expect(Object.isFrozen(r.diagnostics)).toBe(true);expect(r.diagnostics.every(Object.isFrozen)).toBe(true);
    const invalid=await readClientIphoneConfiguration('invalid\ncredential',fetcher);expect(calls).toBe(2);expect(invalid.reasons).toEqual(['IDENTITY_UNVERIFIED']);expect(invalid.diagnostics).toEqual([{request:'CREDENTIAL',field:null,reason:'CREDENTIAL_UNAVAILABLE',httpStatus:null}]);
  });
  it('requires the complete exact accepted two-file diff', () => {
    const c:any={base_commit:{sha:p.baseline},merge_base_commit:{sha:p.baseline},status:'ahead',ahead_by:1,behind_by:0,total_commits:1,commits:[{sha:p.candidate}],files:Object.entries(p.files).map(([filename,v])=>({filename,...v}))};
    expect(matchesClientIphoneDiff(c,p.baseline,p.candidate)).toBe(true);
    for(const change of [(x:any)=>x.files.push({filename:'apps/web/src/auth.ts'}),(x:any)=>x.files[0].sha='a'.repeat(40),(x:any)=>x.base_commit.sha=p.candidate,(x:any)=>x.total_commits=2]) { const copy=structuredClone(c); change(copy); expect(matchesClientIphoneDiff(copy,p.baseline,p.candidate)).toBe(false); }
  });
});
