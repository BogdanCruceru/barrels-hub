import { createHash } from 'node:crypto';
import { APPROVED_READ_ONLY_TARGETS } from './approved-read-only-targets';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { inspectReadonlyStagedChanges } from './devtest-web-config-migration';

export const commercialTarget=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial')!;
const obj=(v:any):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:any)=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const id=(v:any)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function commercialConfigurationDigest(v:unknown):string{
  const sorted=(x:any):any=>Array.isArray(x)?x.map(sorted):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
  return createHash('sha256').update(JSON.stringify(sorted(v))).digest('hex');
}
export function commercialBaseline(raw:any){
  const d=obj(raw)&&!Object.hasOwn(raw,'errors')?raw.data:null,t=commercialTarget;
  if(d?.environment?.id!==t.environmentId||d.environment.projectId!==t.projectId||d.service?.id!==t.webServiceId||d.service.projectId!==t.projectId||d.apiService?.id!==t.apiServiceId||d.apiService.projectId!==t.projectId)return null;
  const active=(role:string,serviceId:string)=>{const s=d[role],a=s?.activeDeployments;return s?.serviceId===serviceId&&s.environmentId===t.environmentId&&Array.isArray(a)&&a.length===1&&uuid(a[0]?.id)&&a[0].status==='SUCCESS'&&a[0].meta?.commitHash===COMMERCIAL_IPHONE.baseline?a[0]:null;};
  const web=active('web',t.webServiceId),api=active('api',t.apiServiceId);return web&&api&&web.id!==api.id?{web,api}:null;
}
export function commercialPrivateNetwork(raw:any){
  const t=commercialTarget,d=obj(raw)&&!Object.hasOwn(raw,'errors')?raw.data:null,n=d?.privateNetworks;
  return d?.environment?.id===t.environmentId&&d.environment.projectId===t.projectId&&d.apiService?.id===t.apiServiceId&&d.apiService.projectId===t.projectId&&Array.isArray(n)&&n.length===1&&n[0]?.projectId===t.projectId&&n[0].environmentId===t.environmentId&&n[0].dnsName==='railway'&&n[0].deletedAt===null&&id(n[0].publicId)?n[0]:null;
}
function privateRoute(proxy:any,snapshot:any,evidence:any){
  const t=commercialTarget,b=commercialBaseline(snapshot),n=commercialPrivateNetwork(evidence?.raw),d=evidence?.raw?.data,e=evidence?.endpoint?.data?.privateNetworkEndpoint,a=d?.api,dep=a?.activeDeployments?.[0],vars=d?.apiSnapshot?.variables;
  if(!b||!n||Object.hasOwn(evidence?.endpoint??{},'errors')||a?.serviceId!==t.apiServiceId||a.environmentId!==t.environmentId||!id(a.id)||!Array.isArray(a.activeDeployments)||a.activeDeployments.length!==1||dep?.id!==b.api.id||dep.status!=='SUCCESS'||dep.meta?.commitHash!==COMMERCIAL_IPHONE.baseline||!id(dep.snapshotId)||d.apiSnapshot?.id!==dep.snapshotId||!obj(vars))return false;
  if(!obj(e)||!id(e.publicId)||e.serviceInstanceId!==a.id||e.syncStatus!=='ACTIVE'||e.deletedAt!==null||!(e.newDnsName===null||e.newDnsName===e.dnsName)||typeof e.dnsName!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(e.dnsName))return false;
  const host=e.dnsName+'.railway.internal';
  for(const [key,expected]of Object.entries({RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,RAILWAY_DEPLOYMENT_ID:b.api.id,RAILWAY_GIT_COMMIT_SHA:COMMERCIAL_IPHONE.baseline,RAILWAY_PRIVATE_DOMAIN:host}))if(Object.hasOwn(vars,key)&&vars[key]!==expected)return false;
  // Commercial has no Client missing-PORT or runtime-attribution exception.
  if(typeof vars.PORT!=='string'||!/^[1-9][0-9]{0,4}$/.test(vars.PORT)||Number(vars.PORT)>65535||Object.hasOwn(vars,'API_PORT')&&vars.API_PORT!==vars.PORT)return false;
  const domains=a.domains?.serviceDomains,matches=Array.isArray(domains)?domains.filter((v:any)=>v?.domain==='report-track-api-production.up.railway.app'):[];if(matches.length!==1||matches[0].targetPort!==Number(vars.PORT))return false;
  return proxy==='http://'+host+':'+vars.PORT||proxy==='http://'+host+':'+vars.PORT+'/';
}
export function inspectCommercialIphoneConfiguration(raw:any,settingsRaw:any,observedAt=new Date().toISOString(),internal?:{raw:any;endpoint:any}){
  let staged:'EMPTY'|'PRESENT'|'UNKNOWN'='UNKNOWN';
  const t=commercialTarget,reasons:string[]=[],b=commercialBaseline(raw),d=raw?.data,s=settingsRaw?.data,settings=s?.serviceInstance;
  const result=(digest:string|null=null)=>Object.freeze({targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:reasons.length?'UNKNOWN' as const:'MATCH' as const,reasons:Object.freeze([...new Set(reasons)]),observedAt,configurationDigest:digest,webDeploymentId:b?.web.id??null,webSha:b?.web.meta.commitHash??null,apiDeploymentId:b?.api.id??null,apiSha:b?.api.meta.commitHash??null,staged,authorizedToDeploy:false as const});
  if(!b||!obj(settingsRaw)||Object.hasOwn(settingsRaw,'errors')||s?.environment?.id!==t.environmentId||s.environment.projectId!==t.projectId||s.service?.id!==t.webServiceId||s.service.projectId!==t.projectId||settings?.serviceId!==t.webServiceId||settings.environmentId!==t.environmentId){reasons.push('IDENTITY_UNVERIFIED');return result();}
  try{const state=inspectReadonlyStagedChanges(d,t.environmentId);staged=state;if(state!=='EMPTY')reasons.push('STAGED_CHANGES')}catch{reasons.push('STAGED_CHANGES')}
  const w=d.environment.config?.services?.[t.webServiceId],vars=d.variablesForServiceDeployment;
  if(!obj(w)||!obj(vars)){reasons.push('CONFIGURATION_INCOMPLETE');return result();}
  if(Object.hasOwn(vars,'RAILWAY_DOCKERFILE_PATH'))reasons.push('DOCKERFILE_OVERRIDE_UNVERIFIED');
  const domains=d.api?.domains?.serviceDomains;
  const matches=Array.isArray(domains)?domains.filter((v:any)=>v?.domain==='report-track-api-production.up.railway.app'):[];
  const publicBinding=matches.length===1&&Number.isInteger(matches[0].targetPort)&&matches[0].targetPort>=1&&matches[0].targetPort<=65535;
  const proxy=vars.API_PROXY_UPSTREAM,publicProxy=publicBinding&&typeof proxy==='string'&&/^https:\/\/report-track-api-production\.up\.railway\.app(?::443)?\/?$/i.test(proxy);
  if(!publicProxy&&!privateRoute(proxy,raw,internal))reasons.push('COMMERCIAL_API_ROUTE_UNVERIFIED');
  if(!['/api/v1','https://report-track-api-production.up.railway.app/api/v1','https://report-track-web-production.up.railway.app/api/v1'].includes(vars.VITE_API_URL))reasons.push('COMMERCIAL_API_ROUTE_UNVERIFIED');
  if(w.source?.repo!=='BogdanCruceru/barrels-hub'||w.source.branch!=='commercial/v20-tls-release-20261105')reasons.push('SOURCE_CHANGED');
  const empty=(v:any)=>v===null||v==='';
  const legacy=w.configFile==='/apps/web/railway.toml';
  if(!empty(settings.railwayConfigFile)&&settings.railwayConfigFile!==w.configFile)reasons.push('CONFIGURATION_CONFLICT');
  // A legacy file is usable only before its support deadline and with an
  // authenticated, active-deployment-bound resolved manifest. Never infer it.
  const meta=b.web.meta,resolved=meta?.resolvedFileConfig;
  const effective=legacy?meta?.serviceManifest:w;
  if(legacy&&(!(Date.parse(observedAt)<Date.UTC(2026,11,1))||meta?.commitHash!==COMMERCIAL_IPHONE.baseline||!obj(resolved)||resolved.configFile!=='/apps/web/railway.toml'||!obj(resolved.config)||!obj(effective)))reasons.push('EFFECTIVE_CONFIGURATION_UNVERIFIED');
  if(!legacy&&!empty(w.configFile))reasons.push('LEGACY_CONFIG_FILE');
  const build=effective?.build,deploy=effective?.deploy;
  if(!(settings.builder==='DOCKERFILE'||legacy&&settings.builder==='RAILPACK')||build?.builder!=='DOCKERFILE'||!['Dockerfile.web','/Dockerfile.web'].includes(build.dockerfilePath)||!['Dockerfile.web','/Dockerfile.web',null].includes(settings.dockerfilePath))reasons.push('DOCKERFILE_SELECTION_UNVERIFIED');
  if((effective?.source?.rootDirectory??effective?.rootDirectory)!=='/'||![null,'/'].includes(settings.rootDirectory))reasons.push('ROOT_DIRECTORY');
  if(!empty(build?.buildCommand)||!empty(settings.buildCommand))reasons.push('BUILD_COMMAND');
  const start='caddy run --config /etc/caddy/Caddyfile --adapter caddyfile';if(deploy?.startCommand!==start||![null,start].includes(settings.startCommand))reasons.push('START_COMMAND');
  if(!Array.isArray(deploy?.preDeployCommand)||deploy.preDeployCommand.length||!(settings.preDeployCommand===null||Array.isArray(settings.preDeployCommand)&&!settings.preDeployCommand.length))reasons.push('PRE_DEPLOY_COMMAND');
  if(deploy?.healthcheckPath!=='/'||deploy.healthcheckTimeout!==60||![null,'/'].includes(settings.healthcheckPath)||![null,60].includes(settings.healthcheckTimeout))reasons.push('HEALTHCHECK');
  if(settings.restartPolicyType!=='ON_FAILURE'||![undefined,null,'ON_FAILURE'].includes(deploy?.restartPolicyType)||deploy?.restartPolicyMaxRetries!==3||![null,3].includes(settings.restartPolicyMaxRetries))reasons.push('RESTART_POLICY');
  if(legacy&&(!obj(resolved?.config)||!obj(effective)||commercialConfigurationDigest(resolved.config)!==commercialConfigurationDigest(effective)))reasons.push('EFFECTIVE_CONFIGURATION_UNVERIFIED');
  return result(reasons.length?null:commercialConfigurationDigest({profile:'COMMERCIAL_IPHONE_CONFIGURATION_V1',target:t,release:COMMERCIAL_IPHONE,raw,settingsRaw,internal:internal??null}));
}
