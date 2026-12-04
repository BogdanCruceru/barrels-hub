import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, nativeProcess, type ApiBaseline } from './api-release-profile';
import type { CatalogApiRelease } from './catalog-api-release';
import { consumeApiMutationPermit, type ApiOperation, type ApiMutationPermit } from './api-release-journal';
import { collectVerifiedApiSource, isTrustedApiSource } from './github-candidate';
import { collectCommercialApiReadiness, isTrustedApiReadiness, collectAuthenticatedWebSmoke, isTrustedAuthenticatedWebSmoke } from './https-health-collector';
import { collectApiRecovery, type ApiRecoveryConfiguration } from './api-recovery-profile';
import { buildApiProcessCommand, runApiSsh, type ApiSshConfiguration, type ProcessInspection } from './api-process-transport';
import { apiRailwayRequest, readApiRailway, apiEnvironmentStable, inspectApiConfiguration, apiOldIdentity, apiWebUnchanged,
  readApiDrain, readApiStartupLogs, type ApiDrain } from './api-railway-observation';
import { createAssistedCommercialAdapter, createAutomaticCommercialAdapter } from './api-native-pilot-runtime';
import type { ApiColdStopProof } from './api-cold-recovery';

export type ApiPreflight = Readonly<{ profileId: string; observedAt: number; baseline: ApiBaseline; checkpointHash: string; manifestDigest?: string;
  recoveryExpiresAt: number; compatibilityHash: string; recoverySummary: unknown;
  checks: Record<'source'|'compatibility'|'identity'|'configuration'|'rollback'|'recovery'|'schema'|'workers'|'ssh', 'PASS'|'UNKNOWN'> & {operator?:'PASS'|'UNKNOWN'};
  processControl?: 'OPERATOR_CONSOLE_V1' | 'RAILWAY_NATIVE_V1';bootstrapRequired?:boolean }>;
export type ApiOperatorStep = Readonly<{ kind:'OPERATOR_CONSOLE_V1';operationId:string;command:string;issuedAt:number;expiresAt:number }>;
export type ApiPostcheck = Readonly<{ operationId: string; deploymentId: string; candidate: string; readiness: boolean;
  authenticated: boolean; workers: boolean; configuration: boolean; webUnchanged: boolean; oldRemoved: boolean; singleGeneration: boolean }>;
export type ApiSupersessionProof=Readonly<{previousId:string;previousEvidenceHash:string;observedAt:number;nextBaseline:ApiBaseline;
  evidenceHash:string;checkpointHash:string;unusedBusiness:true}> &
  (Readonly<{oldExited:true;oldColdStop?:never}>|Readonly<{oldExited?:never;oldColdStop:ApiColdStopProof}>);
export interface ApiRuntime {
  readonly mode: 'LIVE' | 'SIMULATED';
  readonly assistedCommandMs?: number;
  trusted(value: unknown): boolean;
  preflight(): Promise<ApiPreflight>;
  signal(operation: ApiOperation, permit:ApiMutationPermit, valid?:()=>boolean, sessionExpiresAt?:number): Promise<'ACKNOWLEDGED'|'UNKNOWN'>;
  waitForDrain(operation: ApiOperation, observing?:()=>boolean): Promise<ApiDrain>;
  safeBoundary(operation: ApiOperation, step: 'REMOVE'|'DISPATCH'): Promise<boolean>;
  remove(operation: ApiOperation, permit:ApiMutationPermit, valid?:()=>boolean): Promise<'ACKNOWLEDGED'|'UNKNOWN'>;
  waitForRemoval(operation: ApiOperation, observing?:()=>boolean): Promise<boolean>;
  dispatch(operation: ApiOperation, permit:ApiMutationPermit, valid?:()=>boolean): Promise<{ deploymentId: string | null }>;
  postcheck(operation: ApiOperation, deploymentId: string, observing?:()=>boolean, authenticatedSession?:()=>boolean): Promise<ApiPostcheck>;
  continuationExpiry?(operation: ApiOperation):Promise<number|null>;
  diagnose(operation: ApiOperation): Promise<unknown>;
  operatorStep?(id:string): ApiOperatorStep | null;
  supersession?(operation:ApiOperation):Promise<ApiSupersessionProof|null>;
}
const runtimes = new WeakSet<object>();
export const isApiRuntime = (v: unknown): v is ApiRuntime => !!v && typeof v === 'object' && runtimes.has(v);
const target = approvedWebOnlyTarget(profile.targetId)!;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const rawChecks = (): ApiPreflight['checks'] => ({ source:'UNKNOWN',compatibility:'UNKNOWN',identity:'UNKNOWN',configuration:'UNKNOWN',rollback:'UNKNOWN',recovery:'UNKNOWN',schema:'UNKNOWN',workers:'UNKNOWN',ssh:'UNKNOWN' });
export type NativeApiRuntimeOptions = Readonly<{
  credentials: () => Promise<string>; appSession: (signal?:AbortSignal) => Promise<{ token: string; userId: string; dispose?: () => Promise<boolean> }>;
  ssh?: ApiSshConfiguration; recovery?: ApiRecoveryConfiguration;
  /** Operator installation must explicitly enable future execution. No env-only browser opt-in. */
  executionEnabled: boolean;
}>;
/** Only this fixed adapter is admitted; no caller-supplied runtime or shell executor. */
export function createNativeCommercialPilotRuntime(options: Omit<NativeApiRuntimeOptions,'ssh'>): ApiRuntime {
  const runtime=createAssistedCommercialAdapter(options);runtimes.add(runtime);return runtime;
}
export function createAutomaticCommercialRuntime(options: Omit<NativeApiRuntimeOptions,'ssh'>): ApiRuntime {
  const runtime=createAutomaticCommercialAdapter(options);runtimes.add(runtime);return runtime;
}

/** Real transport implementation. Constructing/importing it performs no I/O. */
export function createNativeApiRuntime(options: NativeApiRuntimeOptions): ApiRuntime {
  const proofs = new WeakSet<object>();
  let lastStorageObjects:number|null=null;
  const seal = <T extends object>(v: T): T => { proofs.add(v); return Object.freeze(v); };
  const inspect = async (id: string, deployment: string, sha: string) =>
    await runApiSsh(options.ssh, id, buildApiProcessCommand(id, deployment, sha)) as ProcessInspection;
  const runtime: ApiRuntime = {
    mode: 'LIVE', trusted: v => !!v && typeof v === 'object' && proofs.has(v),
    async preflight() {
      const observedAt = Date.now(), checks = rawChecks();
      let baseline = {} as ApiBaseline, checkpointHash = '', compatibilityHash = '', recoverySummary: unknown = null, recoveryExpiresAt = 0;
      try {
        const [source, initial, readiness] = await Promise.all([collectVerifiedApiSource(), readApiRailway(options.credentials), collectCommercialApiReadiness()]);
        if (source && isTrustedApiSource(source) && source.observedAt + 30_000 > Date.now()) {
          checks.source = checks.compatibility = 'PASS'; compatibilityHash = source.compatibilityHash;
        }
        const active = initial.api.activeDeployments;
        if (!Array.isArray(active) || active.length !== 1 || active[0]?.meta?.commitHash !== profile.baseline || active[0].status !== 'SUCCESS' ||
            !apiUuid(active[0]?.id) || !Array.isArray(active[0].instances) || active[0].instances.length !== 1 ||
            active[0].instances[0]?.status !== 'RUNNING' || !apiUuid(active[0].instances[0]?.id) || !apiWebUnchanged(initial) ||
            !apiEnvironmentStable(initial) || !isTrustedApiReadiness(readiness) || !readiness?.direct || !readiness.proxy) throw Error('API_BASELINE_UNVERIFIED');
        checks.identity = 'PASS';
        const data = await readApiRailway(options.credentials, active[0].id);
        const configurationHash = inspectApiConfiguration(data);
        if (configurationHash) checks.configuration = 'PASS';
        if (data.old?.canRollback === true && data.old?.canRedeploy === true && data.snapshot?.variablesRedacted === false) checks.rollback = 'PASS';
        const process = await inspect(active[0].instances[0].id, active[0].id, profile.baseline);
        lastStorageObjects=process.storageObjects;
        if(process.stdoutPipe&&process.signalPermission)checks.ssh = 'PASS'; if (process.schema && process.tls) checks.schema = 'PASS';
        if (process.push && process.attachmentsDisabled && process.uncertainWork === 0) checks.workers = 'PASS';
        const recovery = await collectApiRecovery(options.recovery, process.storageObjects);
        if (recovery) { checks.recovery = 'PASS'; checkpointHash = recovery.hash; recoverySummary = recovery.summary; recoveryExpiresAt = recovery.expiresAt; }
        baseline = { deploymentId: active[0].id, instanceId: active[0].instances[0].id, apiSha: profile.baseline,
          webDeploymentId: initial.web.activeDeployments[0].id, webSha: profile.web, configurationHash: configurationHash ?? '',
          image: /^sha256:[a-f0-9]{64}$/.test(active[0].meta?.imageDigest) ? active[0].meta.imageDigest : `deployment:${active[0].id}`, process: process.process };
        if (!options.executionEnabled) checks.ssh = 'UNKNOWN';
      } catch { /* Missing evidence stays UNKNOWN; raw errors/variables never escape. */ }
      return seal({ profileId: profile.id, observedAt, baseline, checks, checkpointHash, compatibilityHash, recoverySummary, recoveryExpiresAt });
    },
    async signal(operation,permit,valid=()=>true) {
      if (!valid() || !options.executionEnabled || !consumeApiMutationPermit(permit,operation,'SIGNAL',true)) return 'UNKNOWN';
      try {
        const value: any = await runApiSsh(options.ssh, operation.baseline.instanceId,
          buildApiProcessCommand(operation.baseline.instanceId, operation.baseline.deploymentId, profile.baseline,
            { operationId: operation.id, process: operation.baseline.process, windowEnds: operation.windowEnds }));
        return value?.status === 'ACKNOWLEDGED' && value.operationId === operation.id ? 'ACKNOWLEDGED' : 'UNKNOWN';
      } catch { return 'UNKNOWN'; }
    },
    async waitForDrain(operation) {
      const end = Math.min(Date.now() + 60_000, operation.windowEnds);
      while (Date.now() < end) {
        const proof = await readApiDrain(options.credentials, operation);
        if (proof.contradictions || proof.relaunch || proof.status === 'COMPLETE') return seal(proof);
        await sleep(1500);
      }
      throw Error('API_DRAIN_OR_EXIT_UNCONFIRMED');
    },
    async safeBoundary(operation, step) {
      const [data, source,recovery] = await Promise.all([readApiRailway(options.credentials, operation.baseline.deploymentId), collectVerifiedApiSource(),
        lastStorageObjects===null?Promise.resolve(null):collectApiRecovery(options.recovery,lastStorageObjects)]);
      if (!options.executionEnabled || Date.now() >= operation.windowEnds || !source || !isTrustedApiSource(source) ||
          !recovery||recovery.hash!==operation.checkpointHash||recovery.expiresAt<=Date.now()||
          !apiOldIdentity(data.old, operation.baseline) || !apiWebUnchanged(data, operation.baseline) || !apiEnvironmentStable(data) ||
          inspectApiConfiguration(data) !== operation.baseline.configurationHash || data.old.instances[0]?.status !== 'EXITED' ||
          data.old.deploymentStopped !== true || !(data.old.canRollback === true || data.old.canRedeploy === true) ||
          !Array.isArray(data.api.activeDeployments)) return false;
      if (step === 'REMOVE') {
        const drain=await readApiDrain(options.credentials,operation);
        return drain.status==='COMPLETE'&&!drain.relaunch&&!drain.contradictions&&data.api.activeDeployments.every((d: any) => d.id === operation.baseline.deploymentId);
      }
      return data.old.status === 'REMOVED' && data.api.activeDeployments.length === 0;
    },
    async remove(operation,permit,valid=()=>true) {
      if (!valid() || !options.executionEnabled || !consumeApiMutationPermit(permit,operation,'REMOVE',true)) return 'UNKNOWN';
      const response = await apiRailwayRequest(options.credentials, 'mutation ApiRemove($id:String!){deploymentRemove(id:$id)}', { id: operation.baseline.deploymentId },()=>valid()&&Date.now()<operation.windowEnds);
      return Object.keys(response).length===1&&response.deploymentRemove === true ? 'ACKNOWLEDGED' : 'UNKNOWN';
    },
    async waitForRemoval(operation) {
      const end = Math.min(Date.now() + 60_000, operation.windowEnds);
      while (Date.now() < end) {
        const data = await readApiRailway(options.credentials, operation.baseline.deploymentId);
        if (!apiOldIdentity(data.old, operation.baseline) || !apiWebUnchanged(data, operation.baseline) || !apiEnvironmentStable(data) ||
            data.old.instances[0]?.status !== 'EXITED') return false;
        if (data.old.status === 'REMOVED' && data.old.deploymentStopped === true && data.api.activeDeployments.length === 0 &&
            (data.old.canRedeploy === true || data.old.canRollback === true) && inspectApiConfiguration(data) === operation.baseline.configurationHash) return true;
        await sleep(1500);
      }
      return false;
    },
    async dispatch(operation,permit,valid=()=>true) {
      if (!valid() || !options.executionEnabled || Date.now() >= operation.windowEnds || !consumeApiMutationPermit(permit,operation,'DISPATCH',true)) return { deploymentId: null };
      const value = await apiRailwayRequest(options.credentials,
        'mutation ApiDeploy($serviceId:String!,$environmentId:String!,$commitSha:String!){serviceInstanceDeployV2(serviceId:$serviceId,environmentId:$environmentId,commitSha:$commitSha)}',
        { serviceId: target.apiServiceId, environmentId: target.environmentId, commitSha: profile.candidate },()=>valid()&&Date.now()<operation.windowEnds);
      return { deploymentId: Object.keys(value).length===1&&apiUuid(value.serviceInstanceDeployV2) ? value.serviceInstanceDeployV2 : null };
    },
    async postcheck(operation, deploymentId, valid=()=>true) {
      // A maintenance deadline limits mutations, not later read-only diagnosis.
      const end = Date.now() + 10 * 60_000;
      let data: any;
      while (valid() && Date.now() < end) {
        data = await readApiRailway(options.credentials, operation.baseline.deploymentId);
        const active = data.api.activeDeployments;
        if (!apiOldIdentity(data.old, operation.baseline) || data.old.status !== 'REMOVED' || data.old.instances[0]?.status !== 'EXITED' ||
            !apiWebUnchanged(data, operation.baseline) || !apiEnvironmentStable(data, deploymentId) || !Array.isArray(active) ||
            active.length > 1 || active.some((d: any) => d.id !== deploymentId || d.meta?.commitHash !== profile.candidate)) throw Error('API_POSTCHECK_IDENTITY_FAILED');
        if (active.length === 1 && active[0].status === 'SUCCESS') break;
        if (active.some((d: any) => ['FAILED','CRASHED','REMOVED'].includes(d.status))) throw Error('API_CANDIDATE_FAILED');
        await sleep(2000);
      }
      const active = data?.api?.activeDeployments;
      if (!valid() || !Array.isArray(active) || active.length !== 1 || active[0].status !== 'SUCCESS' || active[0].instances?.length !== 1 ||
          active[0].instances[0].status !== 'RUNNING') throw Error('API_POSTCHECK_UNCONFIRMED');
      let app: Awaited<ReturnType<NativeApiRuntimeOptions['appSession']>> | undefined;
      const abort=new AbortController(), cancellation=setInterval(()=>{if(!valid())abort.abort()},250);
      try {
        app = await options.appSession(abort.signal);
        const [process,readiness,authenticated,logs]=await Promise.all([
          inspect(active[0].instances[0].id,deploymentId,profile.candidate),collectCommercialApiReadiness(),
          collectAuthenticatedWebSmoke(profile.targetId,app),readApiStartupLogs(options.credentials,deploymentId,active[0].instances[0].id,
            operation.steps.find(s=>s.kind==='DISPATCH')!.recordedAt)]);
        // Reobserve AFTER authenticated checks; neither a healthy public page nor
        // a changed provider generation can substitute for authenticated acceptance.
        const after = await readApiRailway(options.credentials, operation.baseline.deploymentId);
        return seal({ operationId: operation.id, deploymentId, candidate: profile.candidate,
          readiness: !!readiness && isTrustedApiReadiness(readiness) && readiness.observedAt+30000>Date.now() && readiness.direct && readiness.proxy,
          authenticated: isTrustedAuthenticatedWebSmoke(authenticated) && authenticated.status === 'AUTHENTICATED_SMOKE_OK',
          workers: process.tls && process.schema && process.push && process.attachmentsDisabled && process.uncertainWork === 0 && logs,
          configuration: inspectApiConfiguration(after) === operation.baseline.configurationHash,
          webUnchanged: apiWebUnchanged(after, operation.baseline), oldRemoved: apiOldIdentity(after.old,operation.baseline) && after.old.status === 'REMOVED' &&
            after.old.deploymentStopped === true && after.old.instances?.[0]?.status === 'EXITED',
          singleGeneration: valid() && apiEnvironmentStable(after,deploymentId) && after.api.activeDeployments?.length === 1 &&
            after.api.activeDeployments[0]?.id === deploymentId && after.api.activeDeployments[0]?.status === 'SUCCESS' &&
            after.api.activeDeployments[0]?.meta?.commitHash === profile.candidate && after.api.activeDeployments[0]?.instances?.length === 1 &&
            after.api.activeDeployments[0].instances[0]?.id === active[0].instances[0].id && after.api.activeDeployments[0].instances[0]?.status === 'RUNNING' });
      } finally { clearInterval(cancellation);abort.abort();await app?.dispose?.().catch(() => false); }
    },
    async diagnose(operation) {
      const data = await readApiRailway(options.credentials, operation.baseline.deploymentId);
      return { oldIdentity: apiOldIdentity(data.old, operation.baseline), oldStatus: data.old?.status,
        oldInstances: Array.isArray(data.old?.instances) ? data.old.instances.map((i: any) => ({ id: i.id, status: i.status })) : null,
        webUnchanged: apiWebUnchanged(data, operation.baseline), readOnly: true };
    },
  };
  runtimes.add(runtime); return Object.freeze(runtime);
}

/** Sealed simulator has NO credential/network callbacks. Never authentic Railway proof. */
export function createApiRuntimeSimulation(baseline: ApiBaseline, options: { missing?: keyof ApiPreflight['checks'];
  signal?: 'UNKNOWN'|'THROW'; drain?: 'INCOMPLETE'|'RELAUNCH'|'THROW'; remove?: 'UNKNOWN'; dispatch?: 'UNKNOWN'|'THROW';
  postcheck?: 'FAILED'|'THROW'; postFailure?:'authenticated'|'workers'|'configuration'|'webUnchanged'|'oldRemoved'|'singleGeneration'; boundary?: 'REMOVE'|'DISPATCH';supersession?:boolean; catalog?: CatalogApiRelease;
  onDispatch?: (operation: ApiOperation) => void } = {}) {
  const release = options.catalog ?? profile;
  const calls: string[] = [], proofs = new WeakSet<object>();
  const seal = <T extends object>(v: T): T => { proofs.add(v); return Object.freeze(v); };
  const runtime: ApiRuntime = {
    mode: 'SIMULATED', trusted: v => !!v && typeof v === 'object' && proofs.has(v),
    async preflight() { calls.push('PREFLIGHT'); const checks = Object.fromEntries(Object.keys(rawChecks()).map(k => [k, options.missing === k ? 'UNKNOWN' : 'PASS'])) as ApiPreflight['checks'];
      return seal({ profileId: release.id, observedAt: Date.now(), baseline, checks, checkpointHash:'c'.repeat(64), recoveryExpiresAt:Date.now()+90*60_000,
        ...(options.catalog ? { manifestDigest: options.catalog.manifestDigest } : {}),
        compatibilityHash:'d'.repeat(64),recoverySummary:{fullRestore:'NOT_TESTED',source:'SIMULATED'},
        ...(nativeProcess(baseline.process)?{processControl:'RAILWAY_NATIVE_V1' as const}:{}) }); },
    async signal(operation,permit) { if(!consumeApiMutationPermit(permit,operation,'SIGNAL'))return 'UNKNOWN';calls.push('SIGNAL'); if(options.signal==='THROW')throw Error('synthetic'); return options.signal==='UNKNOWN'?'UNKNOWN':'ACKNOWLEDGED'; },
    async waitForDrain(operation) { calls.push('DRAIN'); if(options.drain==='THROW')throw Error('synthetic'); return seal({operationId:operation.id,status:options.drain?'UNVERIFIED':'COMPLETE',pending:options.drain==='INCOMPLETE'?1:0,unresolved:0,
      oldInstance:baseline.instanceId,processExit:options.drain==='INCOMPLETE'?'UNVERIFIED':'EXITED',relaunch:options.drain==='RELAUNCH',contradictions:false,signalMarkers:nativeProcess(baseline.process)?0:1,appCloseEvidence:'COMPOSITE_ONLY',numericExitCodeVerified:false} as ApiDrain); },
    async safeBoundary(_operation,step) { calls.push(`BOUNDARY_${step}`); return options.boundary!==step; },
    async continuationExpiry(){return Date.now()+90*60_000;},
    async remove(operation,permit) { if(!consumeApiMutationPermit(permit,operation,'REMOVE'))return 'UNKNOWN';calls.push('REMOVE'); return options.remove==='UNKNOWN'?'UNKNOWN':'ACKNOWLEDGED'; },
    async waitForRemoval() { calls.push('REMOVED'); return true; },
    async dispatch(operation,permit) {
      if (!consumeApiMutationPermit(permit,operation,'DISPATCH')) return {deploymentId:null};
      calls.push('DISPATCH');
      if (options.dispatch === 'THROW') throw Error('synthetic');
      if (options.dispatch === 'UNKNOWN') return {deploymentId:null};
      options.onDispatch?.(operation);
      return {deploymentId:'77777777-7777-4777-8777-777777777777'};
    },
    async postcheck(operation,deploymentId) { calls.push('POSTCHECK'); if(options.postcheck==='THROW')throw Error('synthetic');const proof={operationId:operation.id,deploymentId,candidate:release.candidate,readiness:options.postcheck!=='FAILED',authenticated:true,workers:true,configuration:true,webUnchanged:true,oldRemoved:true,singleGeneration:true};if(options.postFailure)proof[options.postFailure]=false;return seal(proof); },
    async diagnose() { calls.push('DIAGNOSE'); return {readOnly:true,source:'SIMULATED'}; },
    async supersession(operation){calls.push('SUPERSESSION_READ');return options.supersession?seal({previousId:operation.id,previousEvidenceHash:operation.evidenceHash,
      observedAt:Date.now(),nextBaseline:baseline,evidenceHash:'e'.repeat(64),checkpointHash:'c'.repeat(64),unusedBusiness:true as const,oldExited:true as const}):null;},
  };
  runtimes.add(runtime); return { runtime:Object.freeze(runtime), calls:()=>calls.slice() };
}
