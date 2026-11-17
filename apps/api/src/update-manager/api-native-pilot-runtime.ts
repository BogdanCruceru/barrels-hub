import type { ApiRuntime, ApiPreflight, ApiOperatorStep, NativeApiRuntimeOptions } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, type ApiBaseline } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { consumeApiMutationPermit } from './api-release-journal';
import { buildApiProcessCommand } from './api-process-transport';
import { API_ASSISTED_COMMAND_MS, API_ASSISTED_DRAIN_MS } from './api-maintenance-timing';
import { inspectCommercialDatabase, isApiDatabaseInspection } from './api-commercial-inspection';
import { collectVerifiedApiSource, isTrustedApiSource } from './github-candidate';
import { collectCommercialApiReadiness, isTrustedApiReadiness, collectAuthenticatedWebSmoke, isTrustedAuthenticatedWebSmoke } from './https-health-collector';
import { collectApiRecovery } from './api-recovery-profile';
import { apiRailwayRequest, readApiRailway, apiEnvironmentStable, apiConfigurationHash, inspectNativePilotConfiguration, apiOperatorEnvironment,
  apiOldIdentity, apiWebUnchanged, readApiDrain, readApiStartupLogs } from './api-railway-observation';

const target=approvedWebOnlyTarget(profile.targetId)!;
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
/** Constructing this fixed pilot adapter performs no I/O; no SSH/WSS implementation is used. */
export function createAssistedCommercialAdapter(options:Omit<NativeApiRuntimeOptions,'ssh'>):ApiRuntime {
  const proofs=new WeakSet<object>();
  const seal=<T extends object>(v:T):T=>{proofs.add(v);return Object.freeze(v)};
  let handoff:{step:ApiOperatorStep;valid:()=>boolean}|undefined;
  const sourceValid=(source:Awaited<ReturnType<typeof collectVerifiedApiSource>>)=>!!source&&isTrustedApiSource(source)&&source.observedAt<=Date.now()&&source.observedAt+30000>Date.now();
  const runtime:ApiRuntime={
    mode:'LIVE',assistedCommandMs:API_ASSISTED_COMMAND_MS,trusted:v=>!!v&&typeof v==='object'&&proofs.has(v),
    async preflight(){
      const observedAt=Date.now(),checks:ApiPreflight['checks']={source:'UNKNOWN',compatibility:'UNKNOWN',identity:'UNKNOWN',configuration:'UNKNOWN',
        rollback:'UNKNOWN',recovery:'UNKNOWN',schema:'UNKNOWN',workers:'UNKNOWN',ssh:'UNKNOWN',operator:'UNKNOWN'};
      let baseline={} as ApiBaseline,checkpointHash='',compatibilityHash='',recoverySummary:unknown=null,recoveryExpiresAt=0;
      if(options.executionEnabled)try{
        const [source,initial,ready]=await Promise.all([collectVerifiedApiSource(),readApiRailway(options.credentials),collectCommercialApiReadiness()]);
        if(sourceValid(source)){checks.source=checks.compatibility='PASS';compatibilityHash=source!.compatibilityHash}
        const active=initial.api.activeDeployments;
        if(!Array.isArray(active)||active.length!==1||active[0].meta?.commitHash!==profile.baseline||active[0].status!=='SUCCESS'||
          !apiUuid(active[0].id)||active[0].instances?.length!==1||!apiUuid(active[0].instances[0].id)||active[0].instances[0].status!=='RUNNING'||
          !apiWebUnchanged(initial)||!apiEnvironmentStable(initial)||!isTrustedApiReadiness(ready)||!ready?.direct||!ready.proxy||ready.observedAt+30000<=Date.now())throw Error('API_BASELINE_UNVERIFIED');
        checks.identity='PASS';
        const data=await readApiRailway(options.credentials,active[0].id),configurationHash=inspectNativePilotConfiguration(data);
        if(data.old?.id!==active[0].id||data.old.instances?.length!==1||data.old.instances[0].id!==active[0].instances[0].id||data.old.instances[0].status!=='RUNNING'||
          data.api.activeDeployments?.length!==1||data.api.activeDeployments[0].id!==active[0].id)throw Error('API_BASELINE_UNVERIFIED');
        if(!configurationHash)throw Error('API_NATIVE_CONFIGURATION_REQUIRED');checks.configuration='PASS';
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
          process:{kind:'OPERATOR_CONSOLE_V1',instanceId:active[0].instances[0].id}};
      }catch{/* Required evidence stays UNKNOWN. No errors, variables or credentials are returned. */}
      return seal({profileId:profile.id,observedAt,baseline,checks,checkpointHash,compatibilityHash,recoverySummary,recoveryExpiresAt,processControl:'OPERATOR_CONSOLE_V1' as const});
    },
    operatorStep(id){return handoff?.step.operationId===id&&handoff.valid()&&Date.now()<handoff.step.expiresAt?handoff.step:null},
    async signal(operation,permit,valid=()=>true,sessionExpiresAt){
      if(!valid()||!options.executionEnabled||!consumeApiMutationPermit(permit,operation,'SIGNAL'))return 'UNKNOWN';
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
    async waitForDrain(operation){return seal(await readApiDrain(options.credentials,operation))},
    async safeBoundary(operation,step){
      const storageObjects=operation.baseline.storageObjects;
      if(!options.executionEnabled||Date.now()>=operation.windowEnds||typeof storageObjects!=='number'||!Number.isSafeInteger(storageObjects)||storageObjects<0)return false;
      const [data,source,recovery]=await Promise.all([readApiRailway(options.credentials,operation.baseline.deploymentId),collectVerifiedApiSource(),collectApiRecovery(options.recovery,storageObjects)]);
      if(!sourceValid(source)||!recovery||recovery.hash!==operation.checkpointHash||recovery.expiresAt<=Date.now()||
        !apiOldIdentity(data.old,operation.baseline)||!apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||
        inspectNativePilotConfiguration(data)!==operation.baseline.configurationHash||data.old.instances[0].status!=='EXITED'||
        data.old.deploymentStopped!==true||!(data.old.canRollback===true||data.old.canRedeploy===true)||!Array.isArray(data.api.activeDeployments))return false;
      const drain=await readApiDrain(options.credentials,operation);
      if(drain.status!=='COMPLETE'||drain.contradictions||drain.relaunch)return false;
      if(step==='REMOVE')return data.api.activeDeployments.every((d:any)=>d.id===operation.baseline.deploymentId);
      if(data.old.status!=='REMOVED'||data.api.activeDeployments.length!==0)return false;
      const database=await inspectCommercialDatabase(data.variables);
      return isApiDatabaseInspection(database)&&database.storageObjects===storageObjects&&database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0;
    },
    async remove(operation,permit,valid=()=>true){
      if(!valid()||!options.executionEnabled||!consumeApiMutationPermit(permit,operation,'REMOVE'))return 'UNKNOWN';
      const response=await apiRailwayRequest(options.credentials,'mutation ApiRemove($id:String!){deploymentRemove(id:$id)}',
        {id:operation.baseline.deploymentId},()=>valid()&&Date.now()<operation.windowEnds);
      return Object.keys(response).length===1&&response.deploymentRemove===true?'ACKNOWLEDGED':'UNKNOWN';
    },
    async waitForRemoval(operation){
      const end=Math.min(Date.now()+60000,operation.windowEnds);
      while(Date.now()<end){
        const data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        if(!apiOldIdentity(data.old,operation.baseline)||!apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data)||data.old.instances[0].status!=='EXITED')return false;
        if(data.old.status==='REMOVED'&&data.old.deploymentStopped===true&&data.api.activeDeployments.length===0&&
          (data.old.canRedeploy===true||data.old.canRollback===true)&&inspectNativePilotConfiguration(data)===operation.baseline.configurationHash)return true;
        await sleep(1000);
      }return false;
    },
    async dispatch(operation,permit,valid=()=>true){
      if(!valid()||!options.executionEnabled||Date.now()>=operation.windowEnds||!consumeApiMutationPermit(permit,operation,'DISPATCH'))return {deploymentId:null};
      const response=await apiRailwayRequest(options.credentials,'mutation ApiDeploy($serviceId:String!,$environmentId:String!,$commitSha:String!){serviceInstanceDeployV2(serviceId:$serviceId,environmentId:$environmentId,commitSha:$commitSha)}',
        {serviceId:target.apiServiceId,environmentId:target.environmentId,commitSha:profile.candidate},()=>valid()&&Date.now()<operation.windowEnds);
      return {deploymentId:Object.keys(response).length===1&&apiUuid(response.serviceInstanceDeployV2)?response.serviceInstanceDeployV2:null};
    },
    async postcheck(operation,deploymentId,valid=()=>true){
      const end=Date.now()+10*60000;let data:any;
      while(valid()&&Date.now()<end){
        data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        const active=data.api.activeDeployments;
        if(!apiOldIdentity(data.old,operation.baseline)||data.old.status!=='REMOVED'||data.old.instances[0].status!=='EXITED'||
          !apiWebUnchanged(data,operation.baseline)||!apiEnvironmentStable(data,deploymentId)||!Array.isArray(active)||active.length>1||
          active.some((d:any)=>d.id!==deploymentId||d.meta?.commitHash!==profile.candidate||['FAILED','CRASHED','REMOVED'].includes(d.status)))throw Error('API_POSTCHECK_IDENTITY_FAILED');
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
      const abort=new AbortController(),cancellation=setInterval(()=>{if(!valid())abort.abort()},250);
      try{
        app=await options.appSession(abort.signal);
        const [database,ready,authenticated,logs]=await Promise.all([inspectCommercialDatabase(data.variables),collectCommercialApiReadiness(),
          collectAuthenticatedWebSmoke(profile.targetId,app),readApiStartupLogs(options.credentials,deploymentId,candidate.instances[0].id,operation.steps.find(s=>s.kind==='DISPATCH')!.recordedAt)]);
        const after=await readApiRailway(options.credentials,operation.baseline.deploymentId);
        return seal({operationId:operation.id,deploymentId,candidate:profile.candidate,
          readiness:!!ready&&isTrustedApiReadiness(ready)&&ready.observedAt+30000>Date.now()&&ready.direct&&ready.proxy,
          authenticated:isTrustedAuthenticatedWebSmoke(authenticated)&&authenticated.status==='AUTHENTICATED_SMOKE_OK',
          workers:isApiDatabaseInspection(database)&&database.uncertainWork===0&&database.outboxWork===0&&database.activeTransactions===0&&database.preparedTransactions===0&&database.storageObjects===operation.baseline.storageObjects&&logs,
          configuration:inspectNativePilotConfiguration(after)===operation.baseline.configurationHash,
          webUnchanged:apiWebUnchanged(after,operation.baseline),oldRemoved:apiOldIdentity(after.old,operation.baseline)&&after.old.status==='REMOVED'&&
            after.old.deploymentStopped===true&&after.old.instances[0].status==='EXITED',
          singleGeneration:valid()&&apiEnvironmentStable(after,deploymentId)&&after.api.activeDeployments.length===1&&after.api.activeDeployments[0].id===deploymentId&&
            after.api.activeDeployments[0].status==='SUCCESS'&&after.api.activeDeployments[0].meta?.commitHash===profile.candidate&&
            after.api.activeDeployments[0].instances?.length===1&&after.api.activeDeployments[0].instances[0].id===candidate.instances[0].id&&after.api.activeDeployments[0].instances[0].status==='RUNNING'});
      }finally{clearInterval(cancellation);abort.abort();await app?.dispose?.().catch(()=>false)}
    },
    async diagnose(operation){
      const data=await readApiRailway(options.credentials,operation.baseline.deploymentId);
      const identity=apiOldIdentity(data.old,operation.baseline),signal=operation.steps.find(s=>s.kind==='SIGNAL');
      const drain=signal?await readApiDrain(options.credentials,operation):null;
      return {readOnly:true,status:!identity?'IDENTITY_DRIFT':!signal?'NO_SIGNAL_CLAIM':drain?.signalMarkers===0?'SIGNAL_UNCONFIRMED':
          drain?.status==='COMPLETE'?'STOPPED_BEFORE_DISPATCH':'DRAIN_OR_EXIT_UNCONFIRMED',
        oldIdentity:identity,oldStatus:data.old?.status,oldProcess:identity?data.old.instances[0].status:'UNKNOWN',
        webUnchanged:apiWebUnchanged(data,operation.baseline),signalMarkers:drain?.signalMarkers??null,
        drain:drain?.status??'UNVERIFIED',processExit:drain?.processExit??'UNVERIFIED',
        relaunch:drain?.relaunch??false,contradictions:drain?.contradictions??false,
        // Conservative upper bound also covers older two-minute packets. Not proof of no effect.
        commandExpired:Date.now()>=operation.startBy+API_ASSISTED_COMMAND_MS};
    }
  };
  return Object.freeze(runtime);
}
