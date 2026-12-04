import { createHash, X509Certificate } from 'node:crypto';
import { fixedHttps } from './railway-exact-sha-http';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, apiSha, consoleProcess, nativeProcess, matchesCommercialPendingRetirement, type ApiBaseline } from './api-release-profile';
import type { ApiOperation } from './api-release-journal';

const target = approvedWebOnlyTarget(profile.targetId)!;
const object = (v: any): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const stable = (v: any): any => Array.isArray(v) ? v.map(stable) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
export const apiConfigurationHash = (v: unknown) => createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
const empty = (v: any): boolean => v === null || Array.isArray(v) && v.length === 0 || object(v) && Object.values(v).every(empty);
const settings = 'buildCommand startCommand preDeployCommand rootDirectory healthcheckPath healthcheckTimeout restartPolicyType restartPolicyMaxRetries builder dockerfilePath railwayConfigFile numReplicas watchPatterns';
const deployment = 'id projectId environmentId serviceId status deploymentStopped canRollback canRedeploy meta snapshotId instances { id status }';
const observationQuery = `query ApiReleaseObservation($projectId:String!,$environmentId:String!,$api:String!,$web:String!,$input:DeploymentListInput!) {
  service(id:$api){id projectId repoTriggers{edges{node{id}} pageInfo{hasNextPage}}}
  webService:service(id:$web){id projectId repoTriggers{edges{node{id}} pageInfo{hasNextPage}}}
  environment(id:$environmentId){id projectId}
  environmentStagedChanges(environmentId:$environmentId){id environmentId status variablesRedacted patch(decryptVariables:false)}
  api:serviceInstance(serviceId:$api,environmentId:$environmentId){serviceId environmentId ${settings} drainingSeconds overlapSeconds activeDeployments{${deployment}}}
  web:serviceInstance(serviceId:$web,environmentId:$environmentId){serviceId environmentId activeDeployments{id status meta}}
  variables(projectId:$projectId,environmentId:$environmentId,serviceId:$api)
  configuredVariables:variables(projectId:$projectId,environmentId:$environmentId,serviceId:$api,unrendered:true)
  deployments(input:$input,first:50){edges{node{id status serviceId environmentId createdAt}} pageInfo{hasNextPage}}
}`;

/** Existing TLS/project-token boundary; values stay private to this collector. */
export async function apiRailwayRequest(credentials: () => Promise<string>, query: string, variables: Record<string, unknown>, revalidate?:()=>boolean) {
  return await scopedApiRailwayRequest(target, credentials, query, variables, revalidate);
}

async function scopedApiRailwayRequest(
  fixed: typeof target, credentials: () => Promise<string>, query: string,
  variables: Record<string, unknown>, revalidate?: () => boolean,
) {
  let token = '';
  const request = (q: string, v: Record<string, unknown>) => ({ url: 'https://backboard.railway.com/graphql/v2', method: 'POST' as const,
    contentType: 'application/json' as const, body: JSON.stringify({ query: q, variables: v }) });
  try {
    token = await credentials();
    if (typeof token !== 'string' || !/^[^\s\x00-\x1f\x7f]{1,8192}$/.test(token)) throw Error('API_PROJECT_CREDENTIAL_REQUIRED');
    const identity = await fixedHttps(request('query { projectToken { projectId environmentId } }', {}), token, undefined, 'project');
    if (identity.kind !== 'response' || identity.status !== 200) throw Error('API_PROJECT_IDENTITY_UNVERIFIED');
    const identityBody = JSON.parse(identity.body);
    if (identityBody.errors || identityBody.data?.projectToken?.projectId !== fixed.projectId || identityBody.data?.projectToken?.environmentId !== fixed.environmentId)
      throw Error('API_PROJECT_IDENTITY_UNVERIFIED');
    if(revalidate&&!revalidate())throw Error('API_AUTHORIZATION_EXPIRED');
    const reply = await fixedHttps(request(query, variables), token, undefined, 'project');
    if (reply.kind !== 'response' || reply.status !== 200) throw Error('API_PROVIDER_UNCERTAIN');
    const body = JSON.parse(reply.body); if (!object(body) || Object.hasOwn(body, 'errors') || !object(body.data)) throw Error('API_PROVIDER_UNCERTAIN');
    return body.data;
  } catch { throw Error('API_PROVIDER_UNCERTAIN'); } finally { token = ''; }
}
const devtest = approvedWebOnlyTarget("development-test")!;
const nativeReadinessPath = "/api/v1/health/ready";
const nativeNodeCommand = "node apps/api/dist/main.js";

/** Provider read only. The saved API settings do not attest the running process or the writer fence. */
export function devtestNativeApiRequest(credentials: () => Promise<string>, query: string, variables: Record<string, unknown>, valid?: () => boolean) {
  return scopedApiRailwayRequest(devtest, credentials, query, variables, valid);
}

export async function collectDevtestApiLifecycle(credential: string) {
  const query = `query DevTestNativeLifecycle($environmentId:String!,$api:String!,$web:String!){
    environment(id:$environmentId){id projectId}
    environmentStagedChanges(environmentId:$environmentId){id environmentId status variablesRedacted patch(decryptVariables:false)}
    api:serviceInstance(serviceId:$api,environmentId:$environmentId){
      serviceId environmentId builder dockerfilePath startCommand healthcheckPath healthcheckTimeout drainingSeconds overlapSeconds numReplicas
      activeDeployments{id projectId environmentId serviceId status deploymentStopped meta canRollback canRedeploy instances{id status}}
    }
    web:serviceInstance(serviceId:$web,environmentId:$environmentId){
      serviceId environmentId activeDeployments{id projectId environmentId serviceId status meta}
    }
  }`;
  const input = { environmentId: devtest.environmentId, api: devtest.apiServiceId, web: devtest.webServiceId };
  const data = await scopedApiRailwayRequest(devtest, async () => credential, query, input);
  return inspectDevtestApiLifecycle(data);
}

export function inspectDevtestApiLifecycle(data: any) {
  const matches = (entry: any, serviceId: string) => entry?.serviceId === serviceId && entry.environmentId === devtest.environmentId;
  const active = (service: any, serviceId: string) => {
    if (!matches(service, serviceId) || !Array.isArray(service.activeDeployments) || service.activeDeployments.length !== 1) return null;
    const [item] = service.activeDeployments;
    return matches(item, serviceId) && item.projectId === devtest.projectId && item.status === "SUCCESS" &&
      apiUuid(item.id) && apiSha(item.meta?.commitHash) ? item : null;
  };
  if (data.environment?.id !== devtest.environmentId || data.environment.projectId !== devtest.projectId) return null;
  const api = active(data.api, devtest.apiServiceId), web = active(data.web, devtest.webServiceId);
  if (!api || !web || api.id === web.id || api.deploymentStopped !== false ||
      api.instances?.length !== 1 || !apiUuid(api.instances[0].id) || api.instances[0].status !== "RUNNING") return null;
  const staged = data.environmentStagedChanges;
  const stagedEmpty = staged === null || (staged?.environmentId === devtest.environmentId && staged.status === "STAGED" &&
    staged.variablesRedacted === false && object(staged.patch) && Object.keys(staged.patch).length === 0);
  const profile = (builder: unknown, dockerfile: unknown, deploy: any) => ({
    supportedBuilder: builder === "RAILPACK" || (builder === "DOCKERFILE" && dockerfile === "Dockerfile.api"),
    directNode: deploy?.startCommand === nativeNodeCommand,
    readiness: deploy?.healthcheckPath === nativeReadinessPath && deploy.healthcheckTimeout === 300,
    drain60: deploy?.drainingSeconds === 60, zeroOverlap: deploy?.overlapSeconds === 0,
  });
  const knownInteger = (value: unknown) => Number.isSafeInteger(value) ? Number(value) : null;
  const lifecycleValues = (builder: unknown, dockerfile: unknown, deploy: any) => ({
    builder: builder === "RAILPACK" || builder === "DOCKERFILE" ? builder : null,
    approvedDockerfile: dockerfile === "Dockerfile.api",
    start: deploy?.startCommand === nativeNodeCommand ? "NODE_DIRECT" :
      typeof deploy?.startCommand === "string" && /^(pnpm|npm|yarn)( |$)/.test(deploy.startCommand) ? "PACKAGE_SCRIPT" : null,
    health: deploy?.healthcheckPath === nativeReadinessPath ? "READINESS" :
      deploy?.healthcheckPath === "/api/v1/health/live" ? "LIVENESS" : null,
    healthcheckTimeout: knownInteger(deploy?.healthcheckTimeout),
    drainingSeconds: knownInteger(deploy?.drainingSeconds), overlapSeconds: knownInteger(deploy?.overlapSeconds),
  });
  const manifest = api.meta.serviceManifest;
  return {
    api: { id: api.id, sha: api.meta.commitHash }, web: { id: web.id, sha: web.meta.commitHash },
    stagedEmpty, singleReplica: data.api.numReplicas === 1, rollbackAvailable: api.canRollback === true && api.canRedeploy === true,
    saved: profile(data.api.builder, data.api.dockerfilePath, data.api),
    running: profile(manifest?.build?.builder, manifest?.build?.dockerfilePath, manifest?.deploy),
    lifecycle: { configuredReplicas: knownInteger(data.api.numReplicas), sameBuilder: data.api.builder === manifest?.build?.builder,
      saved: lifecycleValues(data.api.builder, data.api.dockerfilePath, data.api),
      running: lifecycleValues(manifest?.build?.builder, manifest?.build?.dockerfilePath, manifest?.deploy) },
  };
}

export function readApiRailway(credentials: () => Promise<string>, oldId?: string) {
  return readScopedApiRailway(target, credentials, oldId);
}
async function readScopedApiRailway(fixed: typeof target, credentials: () => Promise<string>, oldId?: string) {
  const data = await scopedApiRailwayRequest(fixed, credentials, observationQuery, { projectId: fixed.projectId, environmentId: fixed.environmentId,
    api: fixed.apiServiceId, web: fixed.webServiceId, input: { projectId: fixed.projectId, environmentId: fixed.environmentId, serviceId: fixed.apiServiceId } });
  if (data.service?.id !== fixed.apiServiceId || data.service?.projectId !== fixed.projectId ||
      data.webService?.id !== fixed.webServiceId || data.webService?.projectId !== fixed.projectId ||
      data.environment?.id !== fixed.environmentId || data.environment?.projectId !== fixed.projectId ||
      data.api?.serviceId !== fixed.apiServiceId || data.api?.environmentId !== fixed.environmentId ||
      data.web?.serviceId !== fixed.webServiceId || data.web?.environmentId !== fixed.environmentId) throw Error('API_IDENTITY_UNVERIFIED');
  if (oldId) {
    if (!apiUuid(oldId)) throw Error('API_IDENTITY_UNVERIFIED');
    const old = await scopedApiRailwayRequest(fixed, credentials, `query ApiOld($id:String!){old:deployment(id:$id){${deployment}} snapshot:deploymentSnapshot(deploymentId:$id){id variables variablesRedacted}}`, { id: oldId });
    data.old = old.old; data.snapshot = old.snapshot;
  }
  return data;
}
export function apiEnvironmentStable(data: any, allowDeploymentId?: string): boolean {
  return scopedApiEnvironmentStable(data, target, allowDeploymentId);
}
function scopedApiEnvironmentStable(data: any, fixed: typeof target, allowDeploymentId?: string) {
  const trigger = (s: any) => Array.isArray(s?.repoTriggers?.edges) && s.repoTriggers.edges.length === 0 && s.repoTriggers.pageInfo?.hasNextPage === false;
  const history = data?.deployments;
  const staged=data?.environmentStagedChanges;
  // A null leaf in a patch can DELETE configuration. Only the observed empty
  // patch object is absence of changes; recursive "empty" tests are unsafe here.
  const noStagedChanges = (fixed.id === devtest.id && staged === null) ||
    object(staged) && (staged.id === '<empty>' || typeof staged.id === 'string' && /^[a-zA-Z0-9:_-]{1,128}$/.test(staged.id)) &&
    staged.environmentId === fixed.environmentId && staged.status === 'STAGED' && staged.variablesRedacted === false &&
    object(staged.patch) && Object.keys(staged.patch).length === 0;
  return trigger(data?.service) && trigger(data?.webService) && noStagedChanges &&
    Array.isArray(history?.edges) && history.pageInfo?.hasNextPage === false &&
    history.edges.every((e: any) => e?.node?.environmentId === fixed.environmentId && e.node.serviceId === fixed.apiServiceId &&
      (e.node.id === allowDeploymentId || !['WAITING','QUEUED','BUILDING','DEPLOYING','INITIALIZING','REMOVING'].includes(e.node.status)));
}
// Exact provider names observed separately from unrendered application
// definitions. Unknown names are never discarded because of a RAILWAY_ prefix.
const generatedVariableNames=Object.freeze([
  'RAILWAY_PUBLIC_DOMAIN','RAILWAY_PRIVATE_DOMAIN','RAILWAY_PROJECT_NAME','RAILWAY_ENVIRONMENT_NAME','RAILWAY_SERVICE_NAME',
  'RAILWAY_PROJECT_ID','RAILWAY_ENVIRONMENT_ID','RAILWAY_SERVICE_ID','RAILWAY_STATIC_URL','RAILWAY_ENVIRONMENT',
  'RAILWAY_SERVICE_REPORT_TRACK_WEB_URL','RAILWAY_SERVICE_REPORT_TRACK_API_URL',
]);
function configurationVariables(data:any){
  const rendered=data?.variables,configured=data?.configuredVariables,snapshot=data?.snapshot;
  if(!object(rendered)||!object(configured)||!object(snapshot?.variables)||snapshot.variablesRedacted!==false||
    [rendered,configured,snapshot.variables].some(vars=>Object.values(vars).some(v=>typeof v!=='string'))||
    apiConfigurationHash(configured)!==apiConfigurationHash(snapshot.variables)||
    Object.keys(configured).some(key=>!Object.hasOwn(rendered,key)||rendered[key]!==configured[key])||
    generatedVariableNames.some(key=>!Object.hasOwn(rendered,key)||rendered[key].length===0)||
    rendered.RAILWAY_PROJECT_ID!==target.projectId||rendered.RAILWAY_ENVIRONMENT_ID!==target.environmentId||rendered.RAILWAY_SERVICE_ID!==target.apiServiceId)
    return null;
  const generated:Record<string,string>={};
  for(const [key,value] of Object.entries(rendered)){
    if(Object.hasOwn(configured,key))continue;
    if(!generatedVariableNames.includes(key))return null;
    generated[key]=value as string;
  }
  // Both sets remain bound to confirmation and every later safety boundary.
  return{application:configured,generated};
}
export function apiOldIdentity(old: any, baseline: ApiBaseline): boolean {
  return scopedOldIdentity(old, baseline, target);
}
function scopedOldIdentity(old: any, baseline: ApiBaseline, fixed: typeof target): boolean {
  return old?.id === baseline.deploymentId && old.projectId === fixed.projectId && old.environmentId === fixed.environmentId &&
    old.serviceId === fixed.apiServiceId && old.meta?.commitHash === (fixed.id === devtest.id ? baseline.apiSha : profile.baseline) && Array.isArray(old.instances) &&
    old.instances.length === 1 && old.instances[0]?.id === baseline.instanceId && !['FAILED','CRASHED'].includes(old.status);
}
/** Terminal Railway retirement of the pinned attempt. This proves replica removal, never an OS exit status. */
export function apiProviderRetired(old: unknown, operation: ApiOperation): boolean {
  return matchesCommercialPendingRetirement(operation) && operation.candidate === profile.candidate &&
    operation.steps[0]?.kind === 'REMOVE' && !operation.steps.some(step => step.kind === 'SIGNAL') &&
    object(old) && apiOldIdentity(old, operation.baseline) && old.status === 'REMOVED' &&
    old.deploymentStopped === true && old.instances[0].status === 'REMOVED';
}
export function apiWebUnchanged(data: any, baseline?: ApiBaseline): boolean {
  const web = data?.web?.activeDeployments;
  return Array.isArray(web) && web.length === 1 && apiUuid(web[0]?.id) && web[0].status === 'SUCCESS' &&
    web[0].meta?.commitHash === profile.web && (!baseline || web[0].id === baseline.webDeploymentId);
}
/** Snapshot/current equality is computed privately, never from browser booleans. */
export function inspectApiConfiguration(data: any): string | null {
  const a = data?.api, old = data?.old, projection=configurationVariables(data);
  if(!projection)return null;
  const variables=projection.application;
  if (!object(a) || !object(old?.meta?.serviceManifest) ||
      variables.DATA_STORE !== 'postgres' || variables.DATABASE_TLS_MODE !== 'verify-full' || !variables.DATABASE_TLS_CA_PEM ||
      variables.COMMERCIAL_STARTUP_MODE !== 'verify-legacy-v20' || ![undefined,'verify'].includes(variables.API_SCHEMA_POLICY) ||
      ![undefined,'normal'].includes(variables.API_RELEASE_MODE) || variables.WEB_PUSH_ENABLED !== 'true' ||
      variables.WEB_PUSH_DELIVERY_ENABLED !== 'true' || ![undefined,'false'].includes(variables.ATTACHMENTS_ENABLED) ||
      ![undefined,'false'].includes(variables.DEMO_USERS_ENABLED) || ![undefined,'report-track'].includes(variables.BRAND_PROFILE) ||
      a.restartPolicyType !== 'ON_FAILURE' || a.restartPolicyMaxRetries !== 10 || (a.numReplicas ?? 1) !== 1 ||
      a.railwayConfigFile || !empty(a.preDeployCommand)) return null;
  try {
    const ca = new X509Certificate(variables.DATABASE_TLS_CA_PEM);
    if (!ca.ca || Date.parse(ca.validFrom) > Date.now() || Date.parse(ca.validTo) <= Date.now() || variables.NODE_TLS_REJECT_UNAUTHORIZED === '0') return null;
  } catch { return null; }
  const manifest = old.meta.serviceManifest;
  if (!object(manifest.build) || !object(manifest.deploy) || manifest.build.builder !== a.builder ||
      (manifest.build.buildCommand ?? null) !== (a.buildCommand ?? null) || (manifest.deploy.startCommand ?? null) !== (a.startCommand ?? null) ||
      (manifest.deploy.restartPolicyType ?? 'ON_FAILURE') !== a.restartPolicyType ||
      (manifest.deploy.restartPolicyMaxRetries ?? 10) !== a.restartPolicyMaxRetries) return null;
  return apiConfigurationHash({ applicationVariables:variables,generatedVariables:projection.generated,
    settings: Object.fromEntries(settings.split(' ').map(key => [key, a[key] ?? null])), manifest });
}

/** Exact, separately authorized next-deployment settings; application definitions remain strict. */
export function inspectNativePilotConfiguration(data: any): string | null {
  const a=data?.api,manifest=data?.old?.meta?.serviceManifest;
  if(!object(a)||!object(manifest?.deploy)||data.old.meta.commitHash!==profile.baseline||
    a.startCommand!=='node apps/api/dist/main.js'||a.healthcheckPath!=='/api/v1/health/ready'||a.healthcheckTimeout!==300||
    a.drainingSeconds!==60||a.overlapSeconds!==0||manifest.deploy.startCommand!=='pnpm --filter @barrels/api start'||
    (manifest.deploy.drainingSeconds??0)!==0||(manifest.deploy.healthcheckPath??null)!==null) return null;
  const original={...data,api:{...a,startCommand:manifest.deploy.startCommand,healthcheckPath:null,
    healthcheckTimeout:manifest.deploy.healthcheckTimeout??null,drainingSeconds:manifest.deploy.drainingSeconds??null,
    overlapSeconds:manifest.deploy.overlapSeconds??null}};
  const originalHash=inspectApiConfiguration(original);
  return originalHash?apiConfigurationHash({originalHash,pilot:{startCommand:a.startCommand,healthcheckPath:a.healthcheckPath,
    healthcheckTimeout:a.healthcheckTimeout,drainingSeconds:a.drainingSeconds,overlapSeconds:a.overlapSeconds}}):null;
}
/** Hash and names only leave this collector; no application values enter a packet/journal. */
export function apiOperatorEnvironment(data:any):{hash:string;keys:string[]}|null{
  const projection=configurationVariables(data);if(!projection)return null;
  return {hash:apiConfigurationHash(projection.application),keys:Object.keys(projection.application).sort()};
}
/** Saved settings alone cannot qualify the running generation for native stop. */
export function inspectAutomaticApiConfiguration(data:any):string|null{
  const a=data?.api,m=data?.old?.meta?.serviceManifest?.deploy;
  if(!m||data.old.meta.commitHash!==profile.baseline||a.startCommand!=='node apps/api/dist/main.js'||
    a.healthcheckPath!=='/api/v1/health/ready'||a.healthcheckTimeout!==300||a.drainingSeconds!==60||a.overlapSeconds!==0||
    m.startCommand!==a.startCommand||m.healthcheckPath!==a.healthcheckPath||m.healthcheckTimeout!==300||
    m.drainingSeconds!==60||m.overlapSeconds!==0)return null;
  return inspectApiConfiguration(data);
}

export type ApiDrain = Readonly<{ operationId: string; status: 'COMPLETE' | 'UNVERIFIED'; pending: number | null; unresolved: number | null;
  oldInstance: string; processExit: 'EXITED' | 'UNVERIFIED'; relaunch: boolean; contradictions: boolean; signalMarkers: number;
  appCloseEvidence: 'COMPOSITE_ONLY'; numericExitCodeVerified: false; oldProcess?:string; providerRetirement?: 'REMOVED' }>;
/** In-memory projection only. Raw provider messages/attributes are never retained. */
export function inspectApiDrain(rows: unknown, operation: ApiOperation, old: any): ApiDrain {
  const result: ApiDrain = { operationId: operation.id, status: 'UNVERIFIED', pending: null, unresolved: null,
    oldInstance: operation.baseline.instanceId, processExit: 'UNVERIFIED', relaunch: false, contradictions: false,
    signalMarkers: 0, appCloseEvidence: 'COMPOSITE_ONLY', numericExitCodeVerified: false };
  const native=nativeProcess(operation.baseline.process);
  const fixed = operation.targetId === devtest.id ? devtest : target;
  const signal = operation.steps.find(s => s.kind === (native?'REMOVE':'SIGNAL'));
  if (!signal || !Array.isArray(rows) || rows.length >= 500 || !scopedOldIdentity(old, operation.baseline, fixed)) return { ...result, contradictions: true };
  let markers = 0, drain: any = null, markerTime = Infinity, contradictions = false;
  for (const row of rows) {
    const tags = row?.tags, time = Date.parse(row?.timestamp);
    if (!tags || tags.projectId !== fixed.projectId || tags.environmentId !== fixed.environmentId || tags.serviceId !== fixed.apiServiceId ||
        tags.deploymentId !== operation.baseline.deploymentId || tags.deploymentInstanceId !== operation.baseline.instanceId || !Number.isFinite(time) ||
        time < signal.recordedAt || time > Date.now() + 5000) { contradictions = true; continue; }
    const fields: Record<string, unknown> = {}, keys = new Set<string>();
    const add = (key: string, value: unknown) => { if (keys.has(key)) contradictions = true; keys.add(key); fields[key] = value; };
    if (typeof row.message === 'string' && row.message.trim().startsWith('{')) {
      try { const message = JSON.parse(row.message); if (object(message)) for (const [k,v] of Object.entries(message)) add(k,v); }
      catch { contradictions = true; }
    }
    if (Array.isArray(row.attributes)) for (const attribute of row.attributes) {
      if (typeof attribute?.key !== 'string') { contradictions = true; continue; }
      let value: unknown = attribute.value; try { value = JSON.parse(attribute.value); } catch {}
      add(attribute.key, value);
    }
    if(native&&fields.event==='release_operator_signal')contradictions=true;
    if (fields.event === 'release_operator_signal' && fields.operation === operation.id) {
      if(consoleProcess(operation.baseline.process)&&(fields.protocol!=='OPERATOR_CONSOLE_V1'||fields.evidenceHash!==operation.evidenceHash||
        !Number.isSafeInteger(fields.pid)||(fields.pid as number)<=0||typeof fields.startTicks!=='string'||!/^\d{1,20}$/.test(fields.startTicks)))contradictions=true;
      markers++; markerTime = Math.min(markerTime, time);
    }
    if (fields.event === 'release_drain') {
      if (drain || fields.status !== 'COMPLETE' || fields.pending !== 0 || fields.unresolved !== 0 || (!native&&time < markerTime)) contradictions = true;
      drain = fields;
    }
    if (fields.level === 'error' || fields.level === 'ERROR' || fields.event === 'release_unresolved' || fields.event === 'database_operation_failed' || fields.event === 'attachment_processing_cycle_failed' ||
        fields.status === 'INCOMPLETE' || (typeof row.message === 'string' && /shutdown failed|release gate CLOSED|Ciclul Web Push delivery a eșuat|Starting Nest application|Nest application successfully started|Schema LEGACY v\d+ verificata|\bERROR\b|\bFATAL\b/i.test(row.message))) contradictions = true;
  }
  const relaunch = ['CRASHED','RESTARTING'].includes(old.instances[0].status);
  const exited = old.instances[0].status === 'EXITED' && old.deploymentStopped === true;
  const retired = apiProviderRetired(old, operation);
  return { ...result, signalMarkers: markers, contradictions, relaunch, oldProcess:old.instances[0].status,
    ...(retired ? { providerRetirement: 'REMOVED' as const } : {}),
    processExit: exited ? 'EXITED' : 'UNVERIFIED', pending: drain?.pending ?? null, unresolved: drain?.unresolved ?? null,
    status: drain && markers === (native?0:1) && !contradictions && !relaunch && (exited || retired) ? 'COMPLETE' : 'UNVERIFIED' };
}
export async function readApiDrain(credentials: () => Promise<string>, operation: ApiOperation,expectedActiveGeneration?:string) {
  const signal = operation.steps.find(s => s.kind === (nativeProcess(operation.baseline.process)?'REMOVE':'SIGNAL')); if (!signal) throw Error('API_SIGNAL_RECORD_MISSING');
  const fixed = operation.targetId === devtest.id ? devtest : target;
  const data = await scopedApiRailwayRequest(fixed, credentials, `query ApiDrain($id:String!,$start:DateTime!,$end:DateTime!){deploymentLogs(deploymentId:$id,startDate:$start,endDate:$end,limit:500){timestamp message attributes{key value} tags{projectId environmentId serviceId deploymentId deploymentInstanceId}}}`, {
    id: operation.baseline.deploymentId, start: new Date(signal.recordedAt).toISOString(), end: new Date().toISOString(),
  });
  const observed = await readScopedApiRailway(fixed, credentials, operation.baseline.deploymentId);
  const webCurrent = observed.web?.activeDeployments;
  const unchanged = fixed.id === devtest.id ?
    Array.isArray(webCurrent) && webCurrent.length === 1 && webCurrent[0].status === 'SUCCESS' &&
      webCurrent[0].id === operation.baseline.webDeploymentId && webCurrent[0].meta?.commitHash === operation.baseline.webSha :
    apiWebUnchanged(observed, operation.baseline);
  if (!unchanged || !scopedApiEnvironmentStable(observed, fixed) ||
      !Array.isArray(observed.api.activeDeployments) || observed.api.activeDeployments.some((d: any) => d.id !== (expectedActiveGeneration??operation.baseline.deploymentId)) ||
      (expectedActiveGeneration!==undefined&&(!apiUuid(expectedActiveGeneration)||observed.api.activeDeployments.length!==1))) throw Error('API_LIFECYCLE_DRIFT');
  const drain = inspectApiDrain(data.deploymentLogs, operation, observed.old);
  if (drain.providerRetirement === 'REMOVED' && expectedActiveGeneration === undefined &&
      observed.api.activeDeployments.length !== 0) return { ...drain, status: 'UNVERIFIED' as const };
  return drain;
}

export async function readApiStartupLogs(credentials:()=>Promise<string>,deploymentId:string,instanceId:string,start:number):Promise<boolean>{
  const data=await apiRailwayRequest(credentials,`query ApiStartupLogs($id:String!,$start:DateTime!,$end:DateTime!){deploymentLogs(deploymentId:$id,startDate:$start,endDate:$end,limit:500){timestamp message attributes{key value} tags{projectId environmentId serviceId deploymentId deploymentInstanceId}}}`,
    {id:deploymentId,start:new Date(start).toISOString(),end:new Date().toISOString()});
  const rows=data.deploymentLogs;if(!Array.isArray(rows)||!rows.length||rows.length>=500)return false;
  let schema=false;
  for(const row of rows){
    if(row?.tags?.projectId!==target.projectId||row.tags.environmentId!==target.environmentId||row.tags.serviceId!==target.apiServiceId||
      row.tags.deploymentId!==deploymentId||row.tags.deploymentInstanceId!==instanceId||!Number.isFinite(Date.parse(row.timestamp))||Date.parse(row.timestamp)<start)return false;
    const fields:Record<string,unknown>={};
    if(Array.isArray(row.attributes))for(const a of row.attributes){
      if(typeof a?.key!=='string'||Object.hasOwn(fields,a.key))return false;
      let v=a.value;try{v=JSON.parse(v)}catch{}fields[a.key]=v;
    }
    const message=typeof row.message==='string'?row.message:typeof fields.message==='string'?fields.message:'';
    if(/Schema LEGACY v20 verificata/.test(message))schema=true;
    if(fields.level==='error'||fields.level==='ERROR'||['release_unresolved','database_operation_failed','attachment_processing_cycle_failed'].includes(String(fields.event))||
      /shutdown failed|release gate CLOSED|Ciclul Web Push delivery a eșuat|\bERROR\b|\bFATAL\b/.test(message))return false;
  }
  return schema;
}
