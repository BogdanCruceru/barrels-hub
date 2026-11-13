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
function internalRouteFixture() {
  const f=configurationFixture(),api={...structuredClone(f.data.api),id:'isolated-api-instance'};api.activeDeployments[0].snapshotId='isolated-api-snapshot';
  const evidence:any={raw:{data:{environment:{id:t.environmentId,projectId:t.projectId},apiService:{id:t.apiServiceId,projectId:t.projectId},api,apiSnapshot:{id:'isolated-api-snapshot',variables:{PORT:'8080',RAILWAY_PRIVATE_DOMAIN:'isolated-api.railway.internal',RAILWAY_DEPLOYMENT_ID:p.apiId,RAILWAY_GIT_COMMIT_SHA:p.baseline}},privateNetworks:[{publicId:'isolated-network',projectId:t.projectId,environmentId:t.environmentId,dnsName:'railway',deletedAt:null}]}},endpoint:{data:{privateNetworkEndpoint:{publicId:'isolated-endpoint',serviceInstanceId:api.id,dnsName:'isolated-api',newDnsName:null,syncStatus:'ACTIVE',deletedAt:null}}}};
  f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://isolated-api.railway.internal:8080/';
  return {...f,evidence,assess:()=>inspectClientIphoneConfiguration(f.raw,f.settings,undefined,evidence)};
}
describe('approved Client iPhone configuration and exact patch boundary', () => {
  it('accepts private HTTP only with endpoint identity and an exact active API deployment snapshot',()=>{
    const f=internalRouteFixture(),r=f.assess();expect(r.status).toBe('MATCH');expect(r.diagnostics).toEqual([]);expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/);expect(r.authorizedToDeploy).toBe(false);expect(isTrustedClientIphoneConfiguration(r)).toBe(false);
    expect(JSON.stringify(r)).not.toContain('isolated-');expect(JSON.stringify(r)).not.toContain('8080');
    expect(inspectClientIphoneConfiguration(f.raw,f.settings).reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');
    f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM.slice(0,-1);expect(f.assess().configurationDigest).toBe(r.configurationDigest);
  });
  it.each([
    (f:any)=>f.evidence.raw.errors=[],(f:any)=>f.evidence.endpoint.errors=[],
    (f:any)=>f.evidence.raw.data.environment.id='foreign', (f:any)=>f.evidence.raw.data.environment.projectId='foreign',
    (f:any)=>f.evidence.raw.data.apiService.id=t.webServiceId, (f:any)=>f.evidence.raw.data.apiService.projectId='foreign',
    (f:any)=>f.evidence.raw.data.privateNetworks=null,(f:any)=>f.evidence.raw.data.privateNetworks=[],
    (f:any)=>f.evidence.raw.data.privateNetworks.push(structuredClone(f.evidence.raw.data.privateNetworks[0])),
    ...['projectId','environmentId','dnsName','deletedAt'].map(key=>(f:any)=>f.evidence.raw.data.privateNetworks[0][key]='foreign'),
    (f:any)=>f.evidence.raw.data.privateNetworks[0].publicId='',
    (f:any)=>f.evidence.raw.data.api.serviceId=t.webServiceId,(f:any)=>f.evidence.raw.data.api.environmentId='foreign',(f:any)=>delete f.evidence.raw.data.api.id,
    (f:any)=>f.evidence.raw.data.api.activeDeployments=[],(f:any)=>f.evidence.raw.data.api.activeDeployments.push(structuredClone(f.evidence.raw.data.api.activeDeployments[0])),
    (f:any)=>f.evidence.raw.data.api.activeDeployments[0].id=p.webId,(f:any)=>f.evidence.raw.data.api.activeDeployments[0].status='BUILDING',
    (f:any)=>f.evidence.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate,(f:any)=>f.evidence.raw.data.api.activeDeployments[0].snapshotId='foreign',
    (f:any)=>f.data.api.activeDeployments[0].meta.commitHash=p.candidate,
    (f:any)=>delete f.evidence.raw.data.apiSnapshot,(f:any)=>f.evidence.raw.data.apiSnapshot.variables=null,
    ...[undefined,null,8080,'08080','8080junk','0','65536',''].map(value=>(f:any)=>{if(value===undefined)delete f.evidence.raw.data.apiSnapshot.variables.PORT;else f.evidence.raw.data.apiSnapshot.variables.PORT=value;}),
    ...['RAILWAY_PROJECT_ID','RAILWAY_ENVIRONMENT_ID','RAILWAY_SERVICE_ID','RAILWAY_DEPLOYMENT_ID','RAILWAY_GIT_COMMIT_SHA','RAILWAY_PRIVATE_DOMAIN'].map(key=>(f:any)=>f.evidence.raw.data.apiSnapshot.variables[key]='foreign'),
    ...['serviceInstanceId','syncStatus','newDnsName','deletedAt','dnsName'].map(key=>(f:any)=>f.evidence.endpoint.data.privateNetworkEndpoint[key]='foreign'),
    (f:any)=>f.evidence.endpoint.data.privateNetworkEndpoint.publicId='',
    (f:any)=>delete f.evidence.endpoint.data.privateNetworkEndpoint,
  ])('blocks absent, ambiguous, foreign, changed or pending internal route evidence (%#)',change=>{
    const f=internalRouteFixture();change(f);const r=f.assess();expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);expect(JSON.stringify(r)).not.toContain('isolated-api');
  });
  it.each(['http://other.railway.internal:8080/','http://isolated-api.railway.internal:3000/','http://isolated-api.railway.internal/','https://isolated-api.railway.internal:8080/','http://isolated-api.railway.internal:8080/api','http://isolated-api.railway.internal:8080/?','http://user@isolated-api.railway.internal:8080/','http://isolated-api.railway.internal:8080/x/../','http://isolated-api.railway.internal.:8080/','http://isolated-api.railway.internal:08080/'])('does not infer identity from internal suffix or normalize unsafe route syntax (%#)',proxy=>{
    const f=internalRouteFixture();f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=proxy;expect(f.assess().reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');
  });
  it('binds private route provenance to the review fingerprint and preserves every unrelated gate',()=>{
    const f=internalRouteFixture(),first=f.assess();f.evidence.endpoint.data.privateNetworkEndpoint.publicId='changed-endpoint';expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationDigest).not.toBe(first.configurationDigest);
    f.service.healthcheckTimeout=null;expect(f.assess().reasons).toContain('HEALTHCHECK');f.service.healthcheckTimeout=60;
    f.data.environmentStagedChanges={};expect(f.assess().reasons).toContain('STAGED_CHANGES');f.data.environmentStagedChanges=null;
    f.data.api.activeDeployments[0].id=p.webId;expect(f.assess().reasons).toContain('BASELINE_CHANGED');
  });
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
      const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.diagnostics).toEqual([{request:'SNAPSHOT',field:'data.variablesForServiceDeployment.'+key,reason,httpStatus:null,...(key==='API_PROXY_UPSTREAM'&&typeof value==='string'?{uri:{form:'HTTPS_URL',host:'OTHER',port:'DEFAULT',issue:'NON_ROOT_PATH'}}:{})}]);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(JSON.stringify(r)).not.toContain('isolated-private');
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
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('HEALTHCHECK');expect(r.diagnostics).toEqual([{request:'SETTINGS',field:'data.serviceInstance.'+key,reason,httpStatus:null,...(key==='healthcheckTimeout'&&value===null?{timeoutFallback:{check:'SERVICE_MANIFEST_OBJECT',reason:'MISSING'}}:{})}]);expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it.each([1,60,300])('keeps the existing permitted timeout %s',timeout=>{const f=configurationFixture();f.service.healthcheckTimeout=timeout;const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('MATCH');expect(r.diagnostics).toEqual([]);});
  const apiHost='balanced-solace-production-8717.up.railway.app';
  it.each(['https://'+apiHost,'https://'+apiHost+'/','https://'+apiHost+':443','https://'+apiHost+':443/','HTTPS://'+apiHost.toUpperCase()+':443/'])('normalizes only the approved HTTPS endpoint (%#)',proxy=>{
    const f=configurationFixture(),before=inspectClientIphoneConfiguration(f.raw,f.settings);f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=proxy;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('MATCH');expect(r.configurationDigest).toBe(before.configurationDigest);expect(JSON.stringify(r)).not.toContain(proxy);
  });
  it.each([
    'http://'+apiHost,'https://'+apiHost+':80/','https://'+apiHost+':444/','https://'+apiHost+':0443/',
    'https://'+apiHost+'.invalid/','https://foreign.invalid/','https://'+apiHost+'.','https://'+apiHost+'@foreign.invalid/',
    'https://user:isolated-private@'+apiHost+'/','https://@'+apiHost+'/','https://'+apiHost+'/api/v1','https://'+apiHost+'/x/../',
    'https://'+apiHost+'/?','https://'+apiHost+'/#','https://'+apiHost+'/?isolated-private=1','https://'+apiHost+'/%2e/',
    'https://'+apiHost+'\\',' https://'+apiHost,'https://'+apiHost+'\n',apiHost,apiHost+':80','service.railway.internal:3000',
  ])('keeps changed/ambiguous destinations and unsafe syntax blocked (%#)',proxy=>{
    const f=configurationFixture();f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=proxy;const r=inspectClientIphoneConfiguration(f.raw,f.settings);
    expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('CLIENT_API_ROUTE_UNVERIFIED');expect(r.configurationDigest).toBeNull();expect(r.diagnostics[0]?.reason).toBe('UNAPPROVED_ROUTE');expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('fingerprints the legacy authority separately from HTTPS and binds the rendered API URL',()=>{
    const f=configurationFixture(),https=inspectClientIphoneConfiguration(f.raw,f.settings);f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=apiHost+':443';
    const legacy=inspectClientIphoneConfiguration(f.raw,f.settings);expect(legacy.status).toBe('MATCH');expect(legacy.configurationDigest).not.toBe(https.configurationDigest);
    f.data.variablesForServiceDeployment.VITE_API_URL='https://'+apiHost+'/api/v1';const changed=inspectClientIphoneConfiguration(f.raw,f.settings);expect(changed.status).toBe('MATCH');expect(changed.configurationDigest).not.toBe(legacy.configurationDigest);
  });
  it.each([
    ['http://'+apiHost,'HTTP_URL','APPROVED_PUBLIC','DEFAULT','SCHEME'],
    ['service.railway.internal:3000','AUTHORITY','RAILWAY_INTERNAL','OTHER','HOST'],
    ['http://service.railway.internal:3000/','HTTP_URL','RAILWAY_INTERNAL','OTHER','SCHEME'],
    ['https://foreign.invalid/','HTTPS_URL','OTHER','DEFAULT','HOST'],
    ['https://'+apiHost+':444/','HTTPS_URL','APPROVED_PUBLIC','OTHER','PORT'],
    [apiHost,'AUTHORITY','APPROVED_PUBLIC','DEFAULT','AUTHORITY_NOT_ALLOWED'],
    ['//'+apiHost+':443/','SCHEME_RELATIVE','APPROVED_PUBLIC','PORT_443','SCHEME'],
    ['ftp://'+apiHost+'/','OTHER_SCHEME','APPROVED_PUBLIC','DEFAULT','SCHEME'],
    ['https://user:isolated-private@'+apiHost+'/','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','USERINFO'],
    ['https://@'+apiHost+'/','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','USERINFO'],
    ['https://'+apiHost+'/?','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','QUERY_OR_FRAGMENT'],
    ['https://'+apiHost+'/#isolated-private','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','QUERY_OR_FRAGMENT'],
    ['https://'+apiHost+'/x/../','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','NON_ROOT_PATH'],
    ['https://%62'+apiHost.slice(1)+'/','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','ENCODING'],
    ['https://'+apiHost+':0443/','HTTPS_URL','APPROVED_PUBLIC','DEFAULT','SYNTAX'],
    ['https://[isolated-private','HTTPS_URL','UNKNOWN','UNKNOWN','UNPARSABLE'],
    ['', 'UNKNOWN','UNKNOWN','UNKNOWN','EMPTY'],
    ['isolated-private'.repeat(200),'UNKNOWN','UNKNOWN','UNKNOWN','TOO_LONG'],
    ['https://'+apiHost+'\n','UNKNOWN','UNKNOWN','UNKNOWN','INVALID_CHARACTERS'],
    ['https://'+apiHost+'/ă','UNKNOWN','UNKNOWN','UNKNOWN','INVALID_CHARACTERS'],
    ['https://'+apiHost+'\\','UNKNOWN','UNKNOWN','UNKNOWN','BACKSLASH'],
  ])('classifies rejected URI structure only, with admission unchanged (%#)',(proxy,form,host,port,issue)=>{
    const f=configurationFixture();f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM=proxy;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings),uri=r.diagnostics[0]?.uri;
    expect(uri).toEqual({form,host,port,issue});expect(Object.isFrozen(uri)).toBe(true);
    expect(r.status).toBe('UNKNOWN');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
    const safe=JSON.stringify(uri);for(const privateValue of [apiHost,'service.railway.internal','foreign.invalid','3000','444','isolated-private'])expect(safe).not.toContain(privateValue);
  });
  function metadataFixture(timeout=60) {
    const f=configurationFixture();f.service.healthcheckTimeout=null;
    const deploy:any={healthcheckPath:'/',healthcheckTimeout:timeout};f.data.web.activeDeployments[0].meta.serviceManifest={deploy,PRIVATE_FIXTURE:'isolated-private-meta'};
    return {...f,deploy};
  }
  it.each([1,60,300])('uses an explicit bound metadata timeout %s only for the null override',timeout=>{
    const f=metadataFixture(timeout),r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('MATCH');expect(r.diagnostics).toEqual([]);expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/);expect(r.authorizedToDeploy).toBe(false);expect(isTrustedClientIphoneConfiguration(r)).toBe(false);expect(JSON.stringify(r)).not.toContain('isolated-private-meta');
  });
  it.each([
    [(f:any)=>delete f.data.web.activeDeployments[0].meta.serviceManifest,'SERVICE_MANIFEST_OBJECT','MISSING'],
    [(f:any)=>f.data.web.activeDeployments[0].meta.serviceManifest=null,'SERVICE_MANIFEST_OBJECT','NULL'],
    [(f:any)=>f.data.web.activeDeployments[0].meta.serviceManifest='{"deploy":{"healthcheckTimeout":60}}','SERVICE_MANIFEST_OBJECT','INVALID_TYPE'],
    [(f:any)=>f.data.web.activeDeployments[0].meta.serviceManifest=[],'SERVICE_MANIFEST_OBJECT','INVALID_TYPE'],
    [(f:any)=>delete f.data.web.activeDeployments[0].meta.serviceManifest.deploy,'MANIFEST_DEPLOY_OBJECT','MISSING'],
    [(f:any)=>delete f.deploy.healthcheckTimeout,'MANIFEST_HEALTHCHECK_TIMEOUT','MISSING'],
    ...[[null,'NULL'],['60','INVALID_TYPE'],[0,'OUT_OF_RANGE'],[301,'OUT_OF_RANGE'],[1.5,'NOT_INTEGER']].map(([value,reason])=>[(f:any)=>f.deploy.healthcheckTimeout=value,'MANIFEST_HEALTHCHECK_TIMEOUT',reason]),
    [(f:any)=>f.deploy.healthcheckPath='/isolated-private','MANIFEST_HEALTHCHECK_PATH','UNEXPECTED_PATH'],
    [(f:any)=>delete f.deploy.healthcheckPath,'MANIFEST_HEALTHCHECK_PATH','MISSING'],
    [(f:any)=>f.data.web.serviceId=t.apiServiceId,'WEB_SERVICE','MISMATCH'],
    [(f:any)=>f.data.web.environmentId='foreign','ENVIRONMENT','MISMATCH'],
    [(f:any)=>f.data.web.activeDeployments[0].id=p.apiId,'DEPLOYMENT_ID','MISMATCH'],
    [(f:any)=>f.data.web.activeDeployments[0].status='BUILDING','DEPLOYMENT_STATUS','NOT_SUCCESS'],
    [(f:any)=>f.data.web.activeDeployments[0].meta.commitHash=p.candidate,'COMMIT_SHA','MISMATCH'],
    [(f:any)=>f.data.web.activeDeployments[0].meta=null,'METADATA_OBJECT','NULL'],
    [(f:any)=>f.data.web.activeDeployments.push(structuredClone(f.data.web.activeDeployments[0])),'ACTIVE_DEPLOYMENTS','NOT_SINGLE_ACTIVE'],
    [(f:any)=>f.data.web.activeDeployments=null,'ACTIVE_DEPLOYMENTS','NULL'],
    [(f:any)=>delete f.data.web.activeDeployments,'ACTIVE_DEPLOYMENTS','MISSING'],
    [(f:any)=>f.data.web.activeDeployments={PRIVATE_FIXTURE:'isolated-private'},'ACTIVE_DEPLOYMENTS','INVALID_TYPE'],
    [(f:any)=>f.web.deploy.healthcheckTimeout=120,'NATIVE_TIMEOUT_MATCH','CONFLICT'],
    [(f:any)=>f.web.deploy.healthcheckTimeout='60','NATIVE_TIMEOUT_MATCH','CONFLICT'],
    [(f:any)=>f.web.deploy=[],'NATIVE_DEPLOY_OBJECT','INVALID_TYPE'],
  ] as [((f:any)=>void),string,string][])('reports the first failed metadata condition and never invents a timeout (%#)',(change,check,reason)=>{
    const f=metadataFixture();change(f);const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('HEALTHCHECK');expect(r.configurationDigest).toBeNull();expect(r.authorizedToDeploy).toBe(false);
    const diagnostic=r.diagnostics.find(d=>d.field==='data.serviceInstance.healthcheckTimeout');expect(diagnostic?.timeoutFallback).toEqual({check,reason});expect(Object.isFrozen(diagnostic?.timeoutFallback)).toBe(true);expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('stops fallback diagnostics at the first failed guard even with several failures',()=>{
    const f=metadataFixture();f.data.web.environmentId='isolated-private';f.data.web.activeDeployments[0].meta=null;f.web.deploy=[];
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.diagnostics.find(d=>d.timeoutFallback)?.timeoutFallback).toEqual({check:'ENVIRONMENT',reason:'MISMATCH'});
    expect(r.reasons).toContain('BASELINE_CHANGED');expect(r.reasons).toContain('HEALTHCHECK');expect(r.configurationDigest).toBeNull();
  });
  it.each([undefined,'60',0,301,1.5])('does not use metadata to repair an invalid explicit timeout (%#)',value=>{
    const f=metadataFixture();if(value===undefined)delete f.service.healthcheckTimeout;else f.service.healthcheckTimeout=value;
    const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.status).toBe('UNKNOWN');expect(r.reasons).toContain('HEALTHCHECK');expect(r.configurationDigest).toBeNull();expect(r.diagnostics.every(d=>d.timeoutFallback===undefined)).toBe(true);
  });
  it('retains all unrelated native conflicts and accepts only the proven inherited timeout',()=>{
    const f=metadataFixture();f.web.deploy.healthcheckTimeout=60;expect(inspectClientIphoneConfiguration(f.raw,f.settings).status).toBe('MATCH');
    f.web.deploy.startCommand='isolated-private-command';const r=inspectClientIphoneConfiguration(f.raw,f.settings);expect(r.reasons).toContain('CONFIGURATION_CONFLICT');expect(r.configurationDigest).toBeNull();expect(JSON.stringify(r)).not.toContain('isolated-private-command');
  });
  it('binds the exact metadata value and provenance into the configuration fingerprint',()=>{
    const f=metadataFixture(),first=inspectClientIphoneConfiguration(f.raw,f.settings);f.deploy.healthcheckTimeout=120;const changed=inspectClientIphoneConfiguration(f.raw,f.settings);
    expect(first.status).toBe('MATCH');expect(changed.status).toBe('MATCH');expect(changed.configurationDigest).not.toBe(first.configurationDigest);
    f.data.web.activeDeployments[0].meta.serviceManifest.PRIVATE_FIXTURE='other-isolated-private-meta';expect(inspectClientIphoneConfiguration(f.raw,f.settings).configurationDigest).toBe(changed.configurationDigest);
    f.service.healthcheckTimeout=120;const direct=inspectClientIphoneConfiguration(f.raw,f.settings);expect(direct.status).toBe('MATCH');expect(direct.configurationDigest).not.toBe(changed.configurationDigest);
  });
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
