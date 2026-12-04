import type { ApiRuntime, ApiPreflight, ApiOperatorStep, NativeApiRuntimeOptions } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, nativeProcess, type ApiBaseline } from './api-release-profile';
import { catalogApiRelease, type CatalogApiRelease } from './catalog-api-release';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { collectCommercialColdStop,isTrustedColdStop,projectColdRecoveryData,type ApiColdStopProof } from './api-cold-recovery';
import type { ApiOperation, ApiMutationPermit } from './api-release-journal';
import { consumeApiMutationPermit } from './api-release-journal';
import { buildApiProcessCommand } from './api-process-transport';
import { API_ASSISTED_COMMAND_MS, API_ASSISTED_DRAIN_MS } from './api-maintenance-timing';
import { inspectCommercialDatabase, isApiDatabaseInspection } from './api-commercial-inspection';
import { collectVerifiedApiSource, isTrustedApiSource } from './github-candidate';
import { collectCommercialApiReadiness, collectDevtestVerificationReadiness, isTrustedApiReadiness,
  collectAuthenticatedWebSmoke, collectWebOnlySmoke, isTrustedDevtestWebSmoke, isTrustedAuthenticatedWebSmoke } from './https-health-collector';
import { collectApiRecovery } from './api-recovery-profile';
import { apiRailwayRequest, readApiRailway, apiEnvironmentStable, apiConfigurationHash, inspectNativePilotConfiguration, apiOperatorEnvironment,
  apiOldIdentity, apiProviderRetired, apiWebUnchanged, readApiDrain, readApiStartupLogs, inspectAutomaticApiConfiguration,
  devtestNativeApiRequest, collectDevtestApiLifecycle } from './api-railway-observation';

const target=approvedWebOnlyTarget(profile.targetId)!;
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

function nativeApiEffects(credentials: () => Promise<string>, release: typeof profile | CatalogApiRelease, automatic: boolean) {
  const fixed = approvedWebOnlyTarget(release.targetId)!;
  const catalog = 'manifestDigest' in release ? release : null;
  const request = catalog ? devtestNativeApiRequest : apiRailwayRequest;
  const matches = (operation: ApiOperation) => operation.profileId === release.id && operation.candidate === release.candidate &&
    operation.baseline.apiSha === release.baseline && operation.baseline.webSha === release.web &&
    operation.manifestDigest === catalog?.manifestDigest && operation.targetId === catalog?.targetId &&
    nativeProcess(operation.baseline.process) === automatic;
  return {
    async remove(operation: ApiOperation, permit: ApiMutationPermit, valid: () => boolean) {
      const allowed = () => valid() && (!!catalog || Date.now() < operation.windowEnds);
      if (!allowed() || !matches(operation) || !consumeApiMutationPermit(permit, operation, 'REMOVE', true)) return 'UNKNOWN' as const;
      const response = await request(credentials, automatic ? 'mutation ApiNativeStop($id:String!){deploymentStop(id:$id)}' :
        'mutation ApiRemove($id:String!){deploymentRemove(id:$id)}', { id: operation.baseline.deploymentId }, allowed);
      return Object.keys(response).length === 1 && response[automatic ? 'deploymentStop' : 'deploymentRemove'] === true ?
        'ACKNOWLEDGED' as const : 'UNKNOWN' as const;
    },
    async dispatch(operation: ApiOperation, permit: ApiMutationPermit, valid: () => boolean) {
      const allowed = () => valid() && (automatic || Date.now() < operation.windowEnds);
      if (!allowed() || !matches(operation) || !consumeApiMutationPermit(permit, operation, 'DISPATCH', true)) return { deploymentId: null };
      const response = await request(credentials,
        'mutation ApiDeploy($serviceId:String!,$environmentId:String!,$commitSha:String!){serviceInstanceDeployV2(serviceId:$serviceId,environmentId:$environmentId,commitSha:$commitSha)}',
        { serviceId: fixed.apiServiceId, environmentId: fixed.environmentId, commitSha: release.candidate }, allowed);
      return { deploymentId: Object.keys(response).length === 1 && apiUuid(response.serviceInstanceDeployV2) ?
        response.serviceInstanceDeployV2 : null };
    },
  };
}

type DevtestVerificationInput = Readonly<{
  apiDeploymentId: string; webDeploymentId: string; phase: "INTERMEDIATE" | "FINAL";
  access: { token: string; userId: string };
}>;
const devtestVerificationProofs = new WeakSet<object>();
export const isTrustedDevtestCatalogVerification = (value: unknown) =>
  !!value && typeof value === "object" && devtestVerificationProofs.has(value);

/** Construct the real provider transport from an exact, resolved DevTest manifest. Laboratory claims cannot authorize it. */
export function createDevtestCatalogApiTransport(offer: CatalogApiRelease, acquireExisting: () => Promise<string>) {
  const binding = catalogApiRelease(offer.manifest);
  if (binding?.targetId !== 'development-test' || binding.manifestDigest !== offer.manifestDigest) throw Error('CATALOG_CHANGED');
  return { ...nativeApiEffects(acquireExisting, binding, true), async observe() {
    try { return await collectDevtestApiLifecycle(await acquireExisting()); } catch { return null; }
  }, async observeDrain(operation: ApiOperation) {
    if (operation.targetId !== binding.targetId || operation.manifestDigest !== binding.manifestDigest ||
        operation.baseline.apiSha !== binding.baseline || operation.candidate !== binding.candidate) throw Error('CATALOG_CHANGED');
    return await readApiDrain(acquireExisting, operation);
  }, async verifyCandidate(input: DevtestVerificationInput, valid: () => boolean) {
    if (binding.protectedMigration || binding.installOrder.length !== 2 ||
      !apiUuid(input.apiDeploymentId) || !apiUuid(input.webDeploymentId) || !valid()) return null;
    const final = input.phase === "FINAL";
    if (!final && input.phase !== "INTERMEDIATE") return null;
    const expectedWeb = final ? binding.manifest.candidate.webSha : binding.web;
    const scoped = (value: Awaited<ReturnType<typeof collectDevtestApiLifecycle>>) =>
      !!value && value.api.id === input.apiDeploymentId && value.api.sha === binding.candidate &&
      value.web.id === input.webDeploymentId && value.web.sha === expectedWeb &&
      value.stagedEmpty && value.singleReplica && value.lifecycle.sameBuilder &&
      value.lifecycle.running.builder === "DOCKERFILE" && Object.values(value.saved).every(Boolean) &&
      Object.values(value.running).every(Boolean);
    try {
      if (!scoped(await collectDevtestApiLifecycle(await acquireExisting())) || !valid()) return null;
      const [ready, smoke, assets] = await Promise.all([
        collectDevtestVerificationReadiness(),
        // The caller supplies an already issued bearer. Neither this check nor a retry signs in.
        collectAuthenticatedWebSmoke("development-test", input.access),
        collectWebOnlySmoke("development-test"),
      ]);
      if (!ready || !isTrustedApiReadiness(ready) || !ready.direct || !ready.proxy ||
        !isTrustedAuthenticatedWebSmoke(smoke) || smoke.status !== "AUTHENTICATED_SMOKE_OK" ||
        !isTrustedDevtestWebSmoke(assets) || assets.status !== "PUBLIC_WEB_SMOKE_OK" ||
        !scoped(await collectDevtestApiLifecycle(await acquireExisting())) || !valid()) return null;
      const proof = Object.freeze({ manifestDigest: binding.manifestDigest, apiDeploymentId: input.apiDeploymentId,
        webDeploymentId: input.webDeploymentId, phase: input.phase, authenticated: true as const,
        candidateWritersPaused: true as const, authorizedToDeploy: false as const });
      devtestVerificationProofs.add(proof);
      return proof;
    } catch { return null; }
  } };
}
/** Constructing this fixed pilot adapter performs no I/O; no SSH/WSS implementation is used. */
export function createAssistedCommercialAdapter(options:Omit<NativeApiRuntimeOptions,'ssh'>):ApiRuntime {
  return createCommercialAdapter(options,false);
}
export function createAutomaticCommercialAdapter(options:Omit<NativeApiRuntimeOptions,'ssh'>):ApiRuntime {
  return createCommercialAdapter(options,true);
}
function createCommercialAdapter(options:Omit<NativeApiRuntimeOptions,'ssh'>,automatic:boolean):ApiRuntime {
  const effects = nativeApiEffects(options.credentials, profile, automatic);
  const proofs=new WeakSet<object>();
  const seal=<T extends object>(v:T):T=>{proofs.add(v);return Object.freeze(v)};
  let handoff:{step:ApiOperatorStep;valid:()=>boolean}|undefined;
  const sourceValid=(source:Awaited<ReturnType<typeof collectVerifiedApiSource>>)=>!!source&&isTrustedApiSource(source)&&source.observedAt<=Date.now()&&source.observedAt+30000>Date.now();
  const configuration=automatic?inspectAutomaticApiConfiguration:inspectNativePilotConfiguration;
  const processEnded = (old: any, operation: ApiOperation) =>
    old.deploymentStopped === true && (old.instances[0].status === 'EXITED' || (automatic && apiProviderRetired(old, operation)));
  const processControl=automatic?'RAILWAY_NATIVE_V1' as const:'OPERATOR_CONSOLE_V1' as const;
  const preflight=async(cold?:{operation:ApiOperation;proof:ApiColdStopProof}):Promise<ApiPreflight>=>{
      const observedAt=Date.now(),checks:ApiPreflight['checks']={source:'UNKNOWN',compatibility:'UNKNOWN',identity:'UNKNOWN',configuration:'UNKNOWN',
        rollback:'UNKNOWN',recovery:'UNKNOWN',schema:'UNKNOWN',workers:'UNKNOWN',ssh:'UNKNOWN',operator:'UNKNOWN'};
      let baseline={} as ApiBaseline,checkpointHash='',compatibilityHash='',recoverySummary:unknown=null,recoveryExpiresAt=0;
      let bootstrapRequired=false;
      if(options.executionEnabled)try{
        const [source,initialRaw,ready]=await Promise.all([collectVerifiedApiSource(),readApiRailway(options.credentials,cold?.operation.baseline.deploymentId),collectCommercialApiReadiness()]);
        const initial=cold?projectColdRecoveryData(initialRaw,cold.operation,cold.proof):initialRaw;
        if(!initial)throw Error('API_COLD_RECOVERY_UNVERIFIED');
        if(sourceValid(source)){checks.source=checks.compatibility='PASS';compatibilityHash=source!.compatibilityHash}
        const active=initial.api.activeDeployments;
        if(!Array.isArray(active)||active.length!==1||active[0].meta?.commitHash!==profile.baseline||active[0].status!=='SUCCESS'||
          !apiUuid(active[0].id)||active[0].instances?.length!==1||!apiUuid(active[0].instances[0].id)||active[0].instances[0].status!=='RUNNING'||
          !apiWebUnchanged(initial)||!apiEnvironmentStable(initial)||!isTrustedApiReadiness(ready)||!ready?.direct||!ready.proxy||ready.observedAt+30000<=Date.now())throw Error('API_BASELINE_UNVERIFIED');
        checks.identity='PASS';
        const raw=await readApiRailway(options.credentials,active[0].id),data=cold?projectColdRecoveryData(raw,cold.operation,cold.proof):raw;
        if(!data)throw Error('API_COLD_RECOVERY_UNVERIFIED');
        const configurationHash=configuration(data);
        if(data.old?.id!==active[0].id||data.old.instances?.length!==1||data.old.instances[0].id!==active[0].instances[0].id||data.old.instances[0].status!=='RUNNING'||
          data.api.activeDeployments?.length!==1||data.api.activeDeployments[0].id!==active[0].id)throw Error('API_BASELINE_UNVERIFIED');
        if(!configurationHash){bootstrapRequired=automatic;throw Error('API_NATIVE_CONFIGURATION_REQUIRED')}checks.configuration='PASS';
        if(data.old?.canRollback===true&&data.old?.canRedeploy===true&&data.snapshot?.variablesRedacted===false)checks.rollback='PASS';
        const database=await inspectCommercialDatabase(data.variables);
        if(!isApiDatabaseInspection(database)||database.observedAt+30000<=Date.now())throw Error('API_SCHEMA_UNVERIFIED');
        checks.schema='PASS';const storageObjects=database.storageObjects;
        if(database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0)checks.workers='PASS';
        const recovery=await collectApiRecovery(options.recovery,storageObjects);
        if(recovery){checks.recovery='PASS';checkpointHash=recovery.hash;recoverySummary=recovery.summary;recoveryExpiresAt=recovery.expiresAt}
        if(apiOperatorEnvironment(data))checks.operator='PASS';
        baseline={deploymentId:active[0].id,instanceId:active[0].instances[0].id,apiSha:profile.baseline,
          webDeploymentId:initial.web.activeDeployments[0].id,webSha:profile.web,configurationHash,
          image:/^sha256:[a-f0-9]{64}$/.test(active[0].meta?.imageDigest)?active[0].meta.imageDigest:`deployment:${active[0].id}`,
          storageObjects,
          process:{kind:processControl,instanceId:active[0].instances[0].id}};
      }catch{/* Required evidence stays UNKNOWN. No errors, variables or credentials are returned. */}
      return seal({profileId:profile.id,observedAt,baseline,checks,checkpointHash,compatibilityHash,recoverySummary,recoveryExpiresAt,processControl,bootstrapRequired});
    };
  const runtime:ApiRuntime={
    mode:'LIVE',...(!automatic?{assistedCommandMs:API_ASSISTED_COMMAND_MS}:{}),trusted:v=>!!v&&typeof v==='object'&&proofs.has(v),
    preflight:()=>preflight(),
    operatorStep(id){return handoff?.step.operationId===id&&handoff.valid()&&Date.now()<handoff.step.expiresAt?handoff.step:null},
    async signal(operation,permit,valid=()=>true,sessionExpiresAt){
      if(automatic)return 'UNKNOWN';
      if(!valid()||!options.executionEnabled||!consumeApiMutationPermit(permit,operation,'SIGNAL',true))return 'UNKNOWN';
      try{
        const data=await readApiRailway(options.credentials,operation.baseline.deploymentId),env=apiOperatorEnvironment(data);
        if(!valid()||!env||!apiOldIdentity(data.old,operation.baseline)||!apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||
          data.old.instances[0].status!=='RUNNING'||inspectNativePilotConfiguration(data)!==operation.baseline.configurationHash)return 'UNKNOWN';
        const issuedAt=Date.now(),expiresAt=issuedAt+API_ASSISTED_COMMAND_MS;
        // startBy authorizes STARTING the one-use handoff, not its execution expiry.
        // Never issue a shortened packet or rely on a session auto-renewal.
        if(issuedAt>=operation.startBy||expiresAt+API_ASSISTED_DRAIN_MS>operation.windowEnds||
          !Number.isSafeInteger(sessionExpiresAt)||expiresAt+API_ASSISTED_DRAIN_MS>sessionExpiresAt!)return 'UNKNOWN';
        const command=buildApiProcessCommand(operation.baseline.instanceId,operation.baseline.deploymentId,profile.baseline,
          {operationId:operation.id,process:operation.baseline.process,approvedAt:operation.approvedAt,windowEnds:expiresAt,
            evidenceHash:operation.evidenceHash,environmentHash:env.hash,environmentKeys:env.keys});
        handoff={valid,step:Object.freeze({kind:'OPERATOR_CONSOLE_V1',operationId:operation.id,command,issuedAt,expiresAt})};
        const drainDeadline=expiresAt+API_ASSISTED_DRAIN_MS;
        while(valid()&&Date.now()<drainDeadline){
          const drain=await readApiDrain(options.credentials,operation);
          if(drain.contradictions||drain.relaunch)return 'UNKNOWN';
          if(drain.status==='COMPLETE')return 'ACKNOWLEDGED';
          if(Date.now()>=expiresAt&&drain.signalMarkers===0)return 'UNKNOWN';
          await sleep(1000);
        }
        return 'UNKNOWN';
      }catch{return 'UNKNOWN'}finally{handoff=undefined}
    },
    async waitForDrain(operation,observing=()=>true){
      if(!automatic)return seal(await readApiDrain(options.credentials,operation));
      let drain=await readApiDrain(options.credentials,operation);
      // A terminal provider state with missing evidence is explicitly unverified.
      // A transitional replica is observed without imposing an operation deadline.
      while(drain.status!=='COMPLETE'&&!drain.contradictions&&!drain.relaunch&&
        ['RUNNING','STOPPING','STOP_REQUESTED'].includes(drain.oldProcess??'')&&observing()){
        await sleep(1000);drain=await readApiDrain(options.credentials,operation);
      }
      return seal(drain);
    },
    async safeBoundary(operation,step){
      const storageObjects=operation.baseline.storageObjects;
      if(!options.executionEnabled||(!automatic&&Date.now()>=operation.windowEnds)||typeof storageObjects!=='number'||!Number.isSafeInteger(storageObjects)||storageObjects<0)return false;
      const [data,source,recovery]=await Promise.all([readApiRailway(options.credentials,operation.baseline.deploymentId),collectVerifiedApiSource(),collectApiRecovery(options.recovery,storageObjects)]);
      if(!sourceValid(source)||!recovery||recovery.hash!==operation.checkpointHash||recovery.expiresAt<=Date.now()||
        !apiOldIdentity(data.old,operation.baseline)||!apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||
        configuration(data)!==operation.baseline.configurationHash||
        !(data.old.canRollback===true||data.old.canRedeploy===true)||!Array.isArray(data.api.activeDeployments))return false;
      if(automatic&&step==='REMOVE'){
        if(data.old.instances[0].status!=='RUNNING'||data.old.deploymentStopped===true||data.api.activeDeployments.length!==1||
          data.api.activeDeployments[0].id!==operation.baseline.deploymentId)return false;
        const database=await inspectCommercialDatabase(data.variables);
        return isApiDatabaseInspection(database)&&database.storageObjects===storageObjects&&database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0;
      }
      if(!processEnded(data.old,operation))return false;
      const drain=await readApiDrain(options.credentials,operation);
      if(drain.status!=='COMPLETE'||drain.contradictions||drain.relaunch)return false;
      if(step==='REMOVE')return data.api.activeDeployments.every((d:any)=>d.id===operation.baseline.deploymentId);
      if((!automatic&&data.old.status!=='REMOVED')||data.api.activeDeployments.length!==0)return false;
      const database=await inspectCommercialDatabase(data.variables);
      return isApiDatabaseInspection(database)&&database.storageObjects===storageObjects&&database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0;
    },
    async remove(operation,permit,valid=()=>true){
      return effects.remove(operation, permit, () => options.executionEnabled && valid());
    },
    async waitForRemoval(operation,observing=()=>true){
      const end=Math.min(Date.now()+60000,operation.windowEnds);
      while(observing()&&(automatic||Date.now()<end)){
        const data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        if(!apiOldIdentity(data.old,operation.baseline)||!apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||data.old.instances[0].status!=='EXITED')return false;
        if(!Array.isArray(data.api.activeDeployments)||data.api.activeDeployments.some((d:any)=>d.id!==operation.baseline.deploymentId)||
          configuration(data)!==operation.baseline.configurationHash)return false;
        if((automatic||data.old.status==='REMOVED')&&data.old.deploymentStopped===true&&data.api.activeDeployments.length===0&&
          (data.old.canRedeploy===true||data.old.canRollback===true)&&configuration(data)===operation.baseline.configurationHash)return true;
        await sleep(1000);
      }return false;
    },
    async continuationExpiry(operation){
      if(!automatic||!options.executionEnabled||typeof operation.baseline.storageObjects!=='number')return null;
      const recovery=await collectApiRecovery(options.recovery,operation.baseline.storageObjects);
      return recovery?.hash===operation.checkpointHash?recovery.expiresAt:null;
    },
    async dispatch(operation,permit,valid=()=>true){
      return effects.dispatch(operation, permit, () => options.executionEnabled && valid());
    },
    async postcheck(operation,deploymentId,valid=()=>true,authenticatedSession=valid){
      const end=Date.now()+10*60000;let data:any;
      while(valid()&&(automatic||Date.now()<end)){
        data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        const active=data.api.activeDeployments;
        if(!apiOldIdentity(data.old,operation.baseline)||(!automatic&&data.old.status!=='REMOVED')||!processEnded(data.old,operation)||
          !apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data,deploymentId)||!Array.isArray(active)||active.length>1||
          active.some((d:any)=>d.id!==deploymentId||d.meta?.commitHash!==profile.candidate||['FAILED','CRASHED','REMOVED'].includes(d.status)))throw Error('API_POSTCHECK_IDENTITY_FAILED');
        const history=data.deployments?.edges?.find((edge:any)=>edge.node?.id===deploymentId)?.node;
        if(automatic&&history&&['FAILED','CRASHED','REMOVED','SKIPPED'].includes(history.status))throw Error('API_CANDIDATE_FAILED');
        if(active.length===1&&active[0].status==='SUCCESS')break;await sleep(1500);
      }
      const active=data?.api?.activeDeployments;
      if(!valid()||active?.length!==1||active[0].status!=='SUCCESS'||active[0].instances?.length!==1||active[0].instances[0].status!=='RUNNING')throw Error('API_POSTCHECK_UNCONFIRMED');
      const candidate=active[0],deploy=candidate.meta?.serviceManifest?.deploy;
      if(deploy?.startCommand!=='node apps/api/dist/main.js'||deploy.healthcheckPath!=='/api/v1/health/ready'||deploy.drainingSeconds!==60||deploy.overlapSeconds!==0)throw Error('API_POSTCHECK_UNCONFIRMED');
      const candidateSnapshot=await readApiRailway(options.credentials,deploymentId);
      const expectedManifest={...data.old.meta.serviceManifest,deploy:{...data.old.meta.serviceManifest.deploy,startCommand:'node apps/api/dist/main.js',
        healthcheckPath:'/api/v1/health/ready',healthcheckTimeout:300,drainingSeconds:60,overlapSeconds:0}};
      if(candidateSnapshot.old?.id!==deploymentId||candidateSnapshot.old.meta?.commitHash!==profile.candidate||candidateSnapshot.snapshot?.variablesRedacted!==false||
        apiConfigurationHash(candidateSnapshot.snapshot.variables)!==apiConfigurationHash(data.snapshot.variables)||
        apiConfigurationHash(candidate.meta.serviceManifest)!==apiConfigurationHash(expectedManifest))throw Error('API_POSTCHECK_UNCONFIRMED');
      let app:Awaited<ReturnType<NativeApiRuntimeOptions['appSession']>>|undefined;
      if(!authenticatedSession())throw Error('API_POSTCHECK_AUTH_REQUIRED');
      const abort=new AbortController(),cancellation=setInterval(()=>{if(!valid()||!authenticatedSession())abort.abort()},250);
      try{
        app=await options.appSession(abort.signal);
        const [database,ready,authenticated,logs]=await Promise.all([inspectCommercialDatabase(data.variables),collectCommercialApiReadiness(),
          collectAuthenticatedWebSmoke(profile.targetId,app),readApiStartupLogs(options.credentials,deploymentId,candidate.instances[0].id,operation.steps.find(s=>s.kind==='DISPATCH')!.recordedAt)]);
        const after=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        return seal({operationId:operation.id,deploymentId,candidate:profile.candidate,
          readiness:!!ready&&isTrustedApiReadiness(ready)&&ready.observedAt+30000>Date.now()&&ready.direct&&ready.proxy,
          authenticated:isTrustedAuthenticatedWebSmoke(authenticated)&&authenticated.status==='AUTHENTICATED_SMOKE_OK',
          workers:isApiDatabaseInspection(database)&&database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0&&database.storageObjects===operation.baseline.storageObjects&&logs,
          configuration:configuration(after)===operation.baseline.configurationHash,
          webUnchanged:apiWebUnchanged(after,operation.baseline),oldRemoved:apiOldIdentity(after.old,operation.baseline)&&(automatic||after.old.status==='REMOVED')&&
            processEnded(after.old,operation),
          singleGeneration:valid()&&apiEnvironmentStable(after,deploymentId)&&after.api.activeDeployments.length===1&&after.api.activeDeployments[0].id===deploymentId&&
            after.api.activeDeployments[0].status==='SUCCESS'&&after.api.activeDeployments[0].meta?.commitHash===profile.candidate&&
            after.api.activeDeployments[0].instances?.length===1&&after.api.activeDeployments[0].instances[0].id===candidate.instances[0].id&&after.api.activeDeployments[0].instances[0].status==='RUNNING'});
      }catch(error){if(!authenticatedSession())throw Error('API_POSTCHECK_AUTH_REQUIRED');throw error}
      finally{clearInterval(cancellation);abort.abort();await app?.dispose?.().catch(()=>false)}
    },
    async diagnose(operation){
      const data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
      const native=nativeProcess(operation.baseline.process);
      const identity=apiOldIdentity(data.old,operation.baseline),signal=operation.steps.find(s=>s.kind===(native?'REMOVE':'SIGNAL'));
      const drain=signal?await readApiDrain(options.credentials,operation):null;
      const retired=drain?.status==='COMPLETE'&&apiEnvironmentStable(data)&&apiWebUnchanged(data,operation.baseline)&&
        Array.isArray(data.api.activeDeployments)&&data.api.activeDeployments.length===0;
      return {readOnly:true,status:!identity?'IDENTITY_DRIFT':!signal?'NO_SIGNAL_CLAIM':native?(retired?'STOPPED_BEFORE_DISPATCH':'NATIVE_STOP_UNCONFIRMED'):drain?.signalMarkers===0?'SIGNAL_UNCONFIRMED':
          drain?.status==='COMPLETE'?'STOPPED_BEFORE_DISPATCH':'DRAIN_OR_EXIT_UNCONFIRMED',
        oldIdentity:identity,oldStatus:data.old?.status,oldProcess:identity?data.old.instances[0].status:'UNKNOWN',
        webUnchanged:apiWebUnchanged(data,operation.baseline),signalMarkers:drain?.signalMarkers??null,
        drain:drain?.status??'UNVERIFIED',processExit:drain?.processExit??'UNVERIFIED',providerRetirement:drain?.providerRetirement??null,
        relaunch:drain?.relaunch??false,contradictions:drain?.contradictions??false,
        // Conservative upper bound also covers older two-minute packets. Not proof of no effect.
        commandExpired:!native&&Date.now()>=operation.startBy+API_ASSISTED_COMMAND_MS};
    },
    async supersession(operation){
      if(!automatic||operation.id!=='f63ec923-6ac8-4047-b802-e3a8341ab87b'||operation.status!=='STOPPED'||
        operation.steps.length!==1||operation.steps[0]?.kind!=='SIGNAL'||operation.steps[0].outcome!=='UNKNOWN'||Date.now()<operation.startBy+API_ASSISTED_COMMAND_MS)return null;
      const before=await readApiRailway(options.credentials,operation.baseline.deploymentId);
      const needsCold=before.old?.instances?.[0]?.status!=='EXITED'||before.api.activeDeployments?.some((d:any)=>d.id===operation.baseline.deploymentId);
      const cold=needsCold?await collectCommercialColdStop(options.credentials,operation):null;
      if(needsCold&&(!cold||!isTrustedColdStop(cold)||!cold.replacementDeploymentId))return null;
      const current=await preflight(cold?{operation,proof:cold}:undefined);
      if(!runtime.trusted(current)||current.processControl!=='RAILWAY_NATIVE_V1'||
        ['source','compatibility','identity','configuration','rollback','recovery','schema','workers'].some(k=>current.checks[k as keyof typeof current.checks]!=='PASS')||
        current.baseline.deploymentId===operation.baseline.deploymentId||current.baseline.instanceId===operation.baseline.instanceId)return null;
      const data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
      const projected=cold?projectColdRecoveryData(data,operation,cold):data;
      if(!projected||!apiOldIdentity(data.old,operation.baseline)||data.old.deploymentStopped!==true||(!cold&&data.old.instances[0].status!=='EXITED')||
        !apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||projected.api.activeDeployments.length!==1||
        projected.api.activeDeployments[0].id!==current.baseline.deploymentId||inspectNativePilotConfiguration(data)!==operation.baseline.configurationHash)return null;
      const [database,history]=await Promise.all([inspectCommercialDatabase(data.variables,true),cold?Promise.resolve({contradictions:false,relaunch:false,coldEvidenceHash:cold.evidenceHash}):readApiDrain(options.credentials,operation,current.baseline.deploymentId)]);
      if(!isApiDatabaseInspection(database)||database.unusedBusiness!==true||database.uncertainWork||database.outboxWork||database.activeTransactions||database.preparedTransactions||
        history.contradictions||history.relaunch||current.observedAt+30000<=Date.now())return null;
      if(cold&&cold.observedAt+30000<=Date.now())return null;
      return seal({previousId:operation.id,previousEvidenceHash:operation.evidenceHash,observedAt:cold?.observedAt??Date.now(),nextBaseline:current.baseline,
        evidenceHash:apiConfigurationHash({previous:operation.evidenceHash,next:current.baseline,databaseObservedAt:database.observedAt,history}),
        checkpointHash:current.checkpointHash,unusedBusiness:true as const,...(cold?{oldColdStop:cold}:{oldExited:true as const})});
    }
  };
  return Object.freeze(runtime);
}
