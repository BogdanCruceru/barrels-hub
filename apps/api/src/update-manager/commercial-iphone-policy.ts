import { createHash } from 'node:crypto';
import { APPROVED_READ_ONLY_TARGETS } from './approved-read-only-targets';
import type { WebBaseline } from './devtest-approval-store';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { inspectReadonlyStagedChanges } from './devtest-web-config-migration';
import { isTrustedCommercialIphoneRouteHealth } from './https-health-collector';

export const commercialTarget=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial')!;
const obj=(v:any):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:any)=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const id=(v:any)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function commercialConfigurationDigest(v:unknown):string{
  const sorted=(x:any):any=>Array.isArray(x)?x.map(sorted):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
  return createHash('sha256').update(JSON.stringify(sorted(v))).digest('hex');
}
export function commercialBaseline(raw:any, expected?: WebBaseline){
  const d=obj(raw)&&!Object.hasOwn(raw,'errors')?raw.data:null,t=commercialTarget;
  if(d?.environment?.id!==t.environmentId||d.environment.projectId!==t.projectId||d.service?.id!==t.webServiceId||d.service.projectId!==t.projectId||d.apiService?.id!==t.apiServiceId||d.apiService.projectId!==t.projectId)return null;
  const active=(role:'api'|'web',serviceId:string)=>{const s=d[role],a=s?.activeDeployments;return s?.serviceId===serviceId&&s.environmentId===t.environmentId&&Array.isArray(a)&&a.length===1&&uuid(a[0]?.id)&&a[0].status==='SUCCESS'&&a[0].meta?.commitHash===(expected ? expected[role+'Sha' as 'apiSha'|'webSha'] : COMMERCIAL_IPHONE.baseline)&&
    (!expected || a[0].id===expected[role+'DeploymentId' as 'apiDeploymentId'|'webDeploymentId'])?a[0]:null;};
  const web=active('web',t.webServiceId),api=active('api',t.apiServiceId);return web&&api&&web.id!==api.id?{web,api}:null;
}
export function commercialPrivateNetwork(raw:any){
  const t=commercialTarget,d=obj(raw)&&!Object.hasOwn(raw,'errors')?raw.data:null,n=d?.privateNetworks;
  return d?.environment?.id===t.environmentId&&d.environment.projectId===t.projectId&&d.apiService?.id===t.apiServiceId&&d.apiService.projectId===t.projectId&&Array.isArray(n)&&n.length===1&&n[0]?.projectId===t.projectId&&n[0].environmentId===t.environmentId&&n[0].dnsName==='railway'&&n[0].deletedAt===null&&id(n[0].publicId)?n[0]:null;
}
export type CommercialIphoneRelease = Readonly<{ baseline: string; candidate: string }>;
export type CommercialInternalRouteEvidence = { raw: any; endpoint: any; fallback?: { release: CommercialIphoneRelease; health: unknown; after: { raw: any; settings: any; internal?: { raw: any; endpoint: any } } } };
export const isExactCommercialIphoneRelease = (release: CommercialIphoneRelease | undefined) => release?.baseline === COMMERCIAL_IPHONE.baseline && release.candidate === COMMERCIAL_IPHONE.candidate;
function missingPortProof(raw:any,settings:any,evidence:CommercialInternalRouteEvidence|undefined,observedAt:string){
  const f=evidence?.fallback,h=f?.health;
  if(!f||!isExactCommercialIphoneRelease(f.release)||!isTrustedCommercialIphoneRouteHealth(h)||h.status!=='PASS')return null;
  const start=Date.parse(observedAt),sampled=Date.parse(h.observedAt),end=Date.parse(h.expiresAt),now=Date.now();
  if(![start,sampled,end].every(Number.isFinite)||start>sampled||sampled>now||now-start>30000||now>=end||end-sampled!==30000)return null;
  const before={raw,settings,internal:{raw:evidence!.raw,endpoint:evidence!.endpoint}};
  if(commercialConfigurationDigest(before)!==commercialConfigurationDigest(f.after))return null;
  return Object.freeze({source:'AUTHENTICATED_COMMERCIAL_TARGET_PORT_AND_WEB_READY',release:{baseline:f.release.baseline,candidate:f.release.candidate},stableConfigurationDigest:commercialConfigurationDigest(before),health:{source:h.source,path:h.path,httpStatus:h.httpStatus,contract:h.contract,noStore:h.noStore,runtimeAttribution:h.runtimeAttribution}});
}
function privateRoute(proxy:any,snapshot:any,evidence:any,fallback:ReturnType<typeof missingPortProof>,expected?:WebBaseline){
  const t=commercialTarget,b=commercialBaseline(snapshot,expected),n=commercialPrivateNetwork(evidence?.raw),d=evidence?.raw?.data,e=evidence?.endpoint?.data?.privateNetworkEndpoint,a=d?.api,dep=a?.activeDeployments?.[0],vars=d?.apiSnapshot?.variables;
  if(!b||!n||Object.hasOwn(evidence?.endpoint??{},'errors')||a?.serviceId!==t.apiServiceId||a.environmentId!==t.environmentId||!id(a.id)||!Array.isArray(a.activeDeployments)||a.activeDeployments.length!==1||dep?.id!==b.api.id||dep.status!=='SUCCESS'||dep.meta?.commitHash!==b.api.meta.commitHash||!id(dep.snapshotId)||d.apiSnapshot?.id!==dep.snapshotId||!obj(vars))return false;
  if(!obj(e)||!id(e.publicId)||e.serviceInstanceId!==a.id||e.syncStatus!=='ACTIVE'||e.deletedAt!==null||!(e.newDnsName===null||e.newDnsName===e.dnsName)||typeof e.dnsName!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(e.dnsName))return false;
  const host=e.dnsName+'.railway.internal';
  for(const [key,expected]of Object.entries({RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,RAILWAY_DEPLOYMENT_ID:b.api.id,RAILWAY_GIT_COMMIT_SHA:b.api.meta.commitHash,RAILWAY_PRIVATE_DOMAIN:host}))if(Object.hasOwn(vars,key)&&vars[key]!==expected)return false;
  const domains=a.domains?.serviceDomains,matches=Array.isArray(domains)?domains.filter((v:any)=>v?.domain==='report-track-api-production.up.railway.app'):[];
  let port:string;
  if(Object.hasOwn(vars,'PORT')){
    if(typeof vars.PORT!=='string'||!/^[1-9][0-9]{0,4}$/.test(vars.PORT)||Number(vars.PORT)>65535)return false;
    port=vars.PORT;
  }else{
    if(!fallback||matches.length!==1||!Number.isSafeInteger(matches[0].targetPort)||matches[0].targetPort!==COMMERCIAL_IPHONE.approvedApiTargetPort)return false;
    port=String(matches[0].targetPort);
  }
  if(Object.hasOwn(vars,'API_PORT')&&vars.API_PORT!==port||matches.length!==1||matches[0].targetPort!==Number(port))return false;
  return proxy==='http://'+host+':'+port||proxy==='http://'+host+':'+port+'/';
}
type ConfigurationCheck = Readonly<{ field: string; status: 'PASS'|'MISSING_EVIDENCE'|'CONTRADICTORY_EVIDENCE'|'MISMATCH'; source: 'MATCHING_EVIDENCE'|'NATIVE_SETTINGS'|'SERVICE_SETTINGS'|'ACTIVE_MANIFEST'|null; historicalManifest?: 'PREVIOUS_DEPLOYMENT' }>;
export function inspectCommercialConfigurationSettings(w:any,settings:any,active:any,observedAt:string,expectedWebSha:string=COMMERCIAL_IPHONE.baseline){
  const meta=active.meta;
  const reasons:string[]=[],checks:ConfigurationCheck[]=[];
  const record=(field:string,reason:string,status:ConfigurationCheck['status'],source:ConfigurationCheck['source']=null)=>{checks.push(Object.freeze({field,status,source}));if(status!=='PASS')reasons.push(reason)};
  const required=['builder','dockerfilePath','rootDirectory','buildCommand','startCommand','preDeployCommand','healthcheckPath','healthcheckTimeout','restartPolicyType','restartPolicyMaxRetries','railwayConfigFile'];
  if(required.some(k=>!Object.hasOwn(settings,k))||['source','build','deploy'].some(k=>w[k]!==undefined&&!obj(w[k]))||meta.serviceManifest!=null&&(!obj(meta.serviceManifest)||['source','build','deploy'].some(k=>meta.serviceManifest[k]!==undefined&&!obj(meta.serviceManifest[k])))){
    record('RESPONSE','CONFIGURATION_INCOMPLETE','MISSING_EVIDENCE');return {reasons,checks};
  }
  const file=(v:any)=>v===null||v===''?null:v==='apps/web/railway.toml'?'/apps/web/railway.toml':v;
  const fileValues=(w.configFile!=null&&w.configFile!==''&&(settings.railwayConfigFile===null||settings.railwayConfigFile==='')?[w.configFile]:[w.configFile,settings.railwayConfigFile]).filter(v=>v!==undefined).map(file);
  const legacy=fileValues.includes('/apps/web/railway.toml'),manifest=obj(meta.serviceManifest)?meta.serviceManifest:null;
  const subset=(a:any,b:any):boolean=>obj(a)?obj(b)&&Object.entries(a).every(([k,v])=>Object.hasOwn(b,k)&&subset(v,b[k])):a!==undefined&&b!==undefined&&commercialConfigurationDigest(a)===commercialConfigurationDigest(b);
  const resolved=meta.resolvedFileConfig;
  const resolvedManifest=obj(resolved?.config)&&Object.keys(resolved.config).length?resolved.config:obj(resolved?.fileManifest)?resolved.fileManifest:null;
  const resolvedShape=obj(resolved)&&['config','fileManifest'].every(k=>!Object.hasOwn(resolved,k)||resolved[k]===null||obj(resolved[k]));
  const fileBound=resolvedShape&&file(resolved.configFile)==='/apps/web/railway.toml'&&resolvedManifest&&Object.keys(resolvedManifest).length>0&&manifest&&(!Object.hasOwn(resolved,'deploymentId')||resolved.deploymentId===active.id)&&(!Object.hasOwn(resolved,'commitHash')||resolved.commitHash===expectedWebSha)&&subset(resolvedManifest,manifest)&&(!obj(resolved.config)||subset(resolved.config,manifest))&&(!obj(resolved.fileManifest)||subset(resolved.fileManifest,manifest));
  if(!fileValues.length)record('CONFIG_FILE','CONFIGURATION_INCOMPLETE','MISSING_EVIDENCE');
  else if(fileValues.some(v=>v!==fileValues[0]))record('CONFIG_FILE','CONFIGURATION_CONFLICT','CONTRADICTORY_EVIDENCE');
  else if(legacy&&!(Date.parse(observedAt)<Date.UTC(2026,11,1)))record('CONFIG_FILE','EFFECTIVE_CONFIGURATION_UNVERIFIED','MISMATCH');
  else if(legacy&&!fileBound)record('CONFIG_FILE','EFFECTIVE_CONFIGURATION_UNVERIFIED','MISSING_EVIDENCE');
  else if(!legacy&&fileValues[0]!==null)record('CONFIG_FILE','LEGACY_CONFIG_FILE','MISMATCH');
  else record('CONFIG_FILE','', 'PASS',legacy?'ACTIVE_MANIFEST':w.configFile!==undefined?'MATCHING_EVIDENCE':'SERVICE_SETTINGS');
  const native=legacy?manifest:w;
  type Entry={source:Exclude<ConfigurationCheck['source'],null|'MATCHING_EVIDENCE'>;value:any};
  const entries=(nativeValue:any,serviceValue:any,manifestValue:any):Entry[]=>legacy?[{source:'ACTIVE_MANIFEST',value:nativeValue},{source:'SERVICE_SETTINGS',value:serviceValue}]:[{source:'NATIVE_SETTINGS',value:nativeValue},{source:'SERVICE_SETTINGS',value:serviceValue},{source:'ACTIVE_MANIFEST',value:manifestValue}];
  const evaluate=(field:string,reason:string,values:Entry[],expected:(v:any)=>boolean,normalize:(v:any)=>any=v=>v,inheritNull=true)=>{
    // The observed immutable Commercial baseline has 10 retries. A config-only
    // save must not rewrite that historical snapshot. Two explicit current
    // settings must independently prove the approved 3 before it can be ignored.
    if(!legacy&&field==='RESTART_RETRIES'&&values.some(v=>v.source==='NATIVE_SETTINGS'&&v.value===3)&&values.some(v=>v.source==='SERVICE_SETTINGS'&&v.value===3)&&values.some(v=>v.source==='ACTIVE_MANIFEST'&&v.value===10)){
      checks.push(Object.freeze({field,status:'PASS',source:'MATCHING_EVIDENCE',historicalManifest:'PREVIOUS_DEPLOYMENT'}));return;
    }
    const present=values.filter(v=>v.value!==undefined&&(!inheritNull||v.value!==null)).map(v=>({...v,value:normalize(v.value)}));
    const valid=present.filter(v=>expected(v.value));
    if(!present.length)record(field,reason,'MISSING_EVIDENCE');
    else if(valid.length!==present.length)record(field,reason,valid.length||new Set(present.map(v=>commercialConfigurationDigest(v.value))).size>1?'CONTRADICTORY_EVIDENCE':'MISMATCH');
    else record(field,'','PASS',present.length>1?'MATCHING_EVIDENCE':present[0]!.source);
  };
  // RAILPACK is not Dockerfile proof. Only a bound active manifest can resolve
  // that ambiguous service representation, with the exact Dockerfile path.
  const path=(v:any)=>v==='/Dockerfile.web'?'Dockerfile.web':v;
  const manifestSelection=manifest?.build?.builder==='DOCKERFILE'&&path(manifest.build.dockerfilePath)==='Dockerfile.web';
  const builders=entries(native?.build?.builder,settings.builder,manifest?.build?.builder);
  const ambiguous=builders.some(v=>v.value==='RAILPACK');
  evaluate('BUILDER','DOCKERFILE_SELECTION_UNVERIFIED',builders.filter(v=>!(manifestSelection&&v.value==='RAILPACK')),v=>v==='DOCKERFILE');
  if(ambiguous&&!manifestSelection){reasons.push('DOCKERFILE_SELECTION_UNVERIFIED');if(builders.every(v=>v.value==null||v.value==='RAILPACK'||v.value==='DOCKERFILE')){const i=checks.length-1;checks[i]=Object.freeze({...checks[i]!,status:'MISSING_EVIDENCE',source:null});}}
  evaluate('DOCKERFILE_PATH','DOCKERFILE_SELECTION_UNVERIFIED',entries(native?.build?.dockerfilePath,settings.dockerfilePath,manifest?.build?.dockerfilePath),v=>v==='Dockerfile.web',path);
  const root=(value:any)=>value?.source?.rootDirectory??value?.rootDirectory;
  if([native,manifest].some(v=>v?.source?.rootDirectory!=null&&v.rootDirectory!=null&&v.source.rootDirectory!==v.rootDirectory))record('ROOT_DIRECTORY','ROOT_DIRECTORY','CONTRADICTORY_EVIDENCE');
  else evaluate('ROOT_DIRECTORY','ROOT_DIRECTORY',entries(root(native),settings.rootDirectory,root(manifest)),v=>v==='/');
  const empty=(v:any)=>v===null||v===''?'EMPTY':v;
  evaluate('BUILD_COMMAND','BUILD_COMMAND',entries(native?.build?.buildCommand,settings.buildCommand,manifest?.build?.buildCommand),v=>v==='EMPTY',empty,false);
  evaluate('START_COMMAND','START_COMMAND',entries(native?.deploy?.startCommand,settings.startCommand,manifest?.deploy?.startCommand),v=>v==='caddy run --config /etc/caddy/Caddyfile --adapter caddyfile');
  evaluate('PRE_DEPLOY_COMMAND','PRE_DEPLOY_COMMAND',entries(native?.deploy?.preDeployCommand,settings.preDeployCommand,manifest?.deploy?.preDeployCommand),v=>Array.isArray(v)&&v.length===0,v=>v===null?[]:v,false);
  evaluate('HEALTHCHECK_PATH','HEALTHCHECK',entries(native?.deploy?.healthcheckPath,settings.healthcheckPath,manifest?.deploy?.healthcheckPath),v=>v==='/');
  evaluate('HEALTHCHECK_TIMEOUT','HEALTHCHECK',entries(native?.deploy?.healthcheckTimeout,settings.healthcheckTimeout,manifest?.deploy?.healthcheckTimeout),v=>v===60);
  evaluate('RESTART_POLICY','RESTART_POLICY',entries(native?.deploy?.restartPolicyType,settings.restartPolicyType,manifest?.deploy?.restartPolicyType),v=>v==='ON_FAILURE');
  evaluate('RESTART_RETRIES','RESTART_POLICY',entries(native?.deploy?.restartPolicyMaxRetries,settings.restartPolicyMaxRetries,manifest?.deploy?.restartPolicyMaxRetries),v=>v===3);
  return {reasons,checks};
}
export function inspectCommercialIphoneConfiguration(raw:any,settingsRaw:any,observedAt=new Date().toISOString(),internal?:CommercialInternalRouteEvidence,expected?:WebBaseline){
  let staged:'EMPTY'|'PRESENT'|'UNKNOWN'='UNKNOWN';
  const t=commercialTarget,reasons:string[]=[],checks:ConfigurationCheck[]=[],b=commercialBaseline(raw,expected),d=raw?.data,s=settingsRaw?.data,settings=s?.serviceInstance;
  const result=(digest:string|null=null)=>Object.freeze({targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:reasons.length?'UNKNOWN' as const:'MATCH' as const,reasons:Object.freeze([...new Set(reasons)]),configurationChecks:Object.freeze(checks),observedAt,configurationDigest:digest,webDeploymentId:b?.web.id??null,webSha:b?.web.meta.commitHash??null,apiDeploymentId:b?.api.id??null,apiSha:b?.api.meta.commitHash??null,staged,authorizedToDeploy:false as const});
  if(!b||!obj(settingsRaw)||Object.hasOwn(settingsRaw,'errors')||s?.environment?.id!==t.environmentId||s.environment.projectId!==t.projectId||s.service?.id!==t.webServiceId||s.service.projectId!==t.projectId||settings?.serviceId!==t.webServiceId||settings.environmentId!==t.environmentId){reasons.push('IDENTITY_UNVERIFIED');return result();}
  try{const state=inspectReadonlyStagedChanges(d,t.environmentId);staged=state;if(state!=='EMPTY')reasons.push('STAGED_CHANGES')}catch{reasons.push('STAGED_CHANGES')}
  const w=d.environment.config?.services?.[t.webServiceId],vars=d.variablesForServiceDeployment;
  if(!obj(w)||!obj(vars)){reasons.push('CONFIGURATION_INCOMPLETE');return result();}
  if(Object.hasOwn(vars,'RAILWAY_DOCKERFILE_PATH'))reasons.push('DOCKERFILE_OVERRIDE_UNVERIFIED');
  const domains=d.api?.domains?.serviceDomains;
  const matches=Array.isArray(domains)?domains.filter((v:any)=>v?.domain==='report-track-api-production.up.railway.app'):[];
  const publicBinding=matches.length===1&&Number.isInteger(matches[0].targetPort)&&matches[0].targetPort>=1&&matches[0].targetPort<=65535;
  const proxy=vars.API_PROXY_UPSTREAM,publicProxy=publicBinding&&typeof proxy==='string'&&/^https:\/\/report-track-api-production\.up\.railway\.app(?::443)?\/?$/i.test(proxy);
  const fallback=missingPortProof(raw,settingsRaw,internal,observedAt);
  if(!publicProxy&&!privateRoute(proxy,raw,internal,fallback,expected))reasons.push('COMMERCIAL_API_ROUTE_UNVERIFIED');
  if(!['/api/v1','https://report-track-api-production.up.railway.app/api/v1','https://report-track-web-production.up.railway.app/api/v1'].includes(vars.VITE_API_URL))reasons.push('COMMERCIAL_API_ROUTE_UNVERIFIED');
  if(w.source?.repo!=='BogdanCruceru/barrels-hub'||w.source.branch!=='commercial/v20-tls-release-20261105')reasons.push('SOURCE_CHANGED');
  const evaluated=inspectCommercialConfigurationSettings(w,settings,b.web,observedAt,b.web.meta.commitHash);reasons.push(...evaluated.reasons);checks.push(...evaluated.checks);
  const stableInternal=internal?{raw:internal.raw,endpoint:internal.endpoint}:null;
  return result(reasons.length?null:commercialConfigurationDigest({profile:'COMMERCIAL_IPHONE_CONFIGURATION_V2',target:t,release:expected??COMMERCIAL_IPHONE,raw,settingsRaw,internal:stableInternal,portProof:fallback}));
}
