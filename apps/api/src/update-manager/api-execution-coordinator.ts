import { createHash, randomUUID } from 'node:crypto';
import type { ApiReleaseJournal, ApiOperation } from './api-release-journal';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, validApiBaseline, consoleProcess, nativeProcess } from './api-release-profile';
import { isApiRuntime, type ApiRuntime, type ApiPreflight, type ApiSupersessionProof } from './api-maintenance-runtime';
import { API_ADMISSION_MS, API_ASSISTED_SESSION_MIN_MS, API_NATIVE_CONFIRMATION_MS, hasAssistedSessionBudget, hasNativeSessionBudget } from './api-maintenance-timing';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const diagnosticCodes=new Set(['API_PREFLIGHT_DRIFT','API_SIGNAL_UNCERTAIN','API_DRAIN_OR_EXIT_UNCONFIRMED','API_OLD_PROCESS_UNSAFE',
  'API_REMOVE_UNCERTAIN','API_DISPATCH_PREFLIGHT_FAILED','API_DISPATCH_UNCERTAIN','API_POSTCHECK_FAILED','API_PROVIDER_UNCERTAIN',
  'API_LIFECYCLE_DRIFT','API_CANDIDATE_FAILED','API_POSTCHECK_IDENTITY_FAILED','API_POSTCHECK_UNCONFIRMED','API_STEP_BLOCKED','API_RECEIPT_BLOCKED',
  'API_ASSISTED_TIME_REQUIRED','API_NATIVE_SESSION_TOO_SHORT']);
export const API_REQUIRED_CHECKS = Object.freeze([
  'source', 'compatibility', 'identity', 'configuration', 'rollback', 'recovery', 'schema', 'workers', 'ssh',
] as const);
type Review = { challenge: string; proof: ApiPreflight; expires: number; binding: string };
const reviewBinding = (proof: ApiPreflight) => hash({
  profile: proof.profileId, baseline: proof.baseline, checkpointHash: proof.checkpointHash,
  compatibility: proof.compatibilityHash, processControl: proof.processControl,
});
const requiredChecks=(proof:ApiPreflight):Array<keyof ApiPreflight['checks']>=>proof.processControl==='RAILWAY_NATIVE_V1'?
  [...API_REQUIRED_CHECKS.filter(k=>k!=='ssh')]:proof.processControl==='OPERATOR_CONSOLE_V1'?
  [...API_REQUIRED_CHECKS.filter(k=>k!=='ssh'),'operator']:[...API_REQUIRED_CHECKS];
/** One coordinator and durable journal. Restart reconciliation is read-only;
 * the separate, explicitly confirmed supersession only appends an audit record. */
export class ApiExecutionCoordinator {
  private review?: Review;
  private running = false;
  private recoveryReview?:{challenge:string;proof:ApiSupersessionProof};
  constructor(private readonly journal: ApiReleaseJournal, private readonly runtime: ApiRuntime) {
    if (!isApiRuntime(runtime)) throw Error('API_RUNTIME_UNTRUSTED');
  }
  private result(state: string, reason: string, id: string | null = null) {
    return { scope: 'API_ONLY', targetId: profile.targetId, candidate: profile.candidate, state, reason,
      id, mode: this.runtime.mode, authorizedToDeploy: false, retry: false, rollback: 'SEPARATE_AUTHORIZATION' };
  }
  private valid(proof: ApiPreflight, now = Date.now()) {
    return this.runtime.trusted(proof) && proof.profileId === profile.id && proof.observedAt <= now &&
      proof.observedAt + 30_000 > now && requiredChecks(proof).every(key => proof.checks[key] === 'PASS') &&
      (consoleProcess(proof.baseline?.process??{}) === (proof.processControl==='OPERATOR_CONSOLE_V1')) &&
      (nativeProcess(proof.baseline?.process??{}) === (proof.processControl==='RAILWAY_NATIVE_V1')) &&
      validApiBaseline(proof.baseline) && /^[a-f0-9]{64}$/.test(proof.checkpointHash);
  }
  async prepare(validSession: () => boolean, sessionExpiresAt?: number) {
    if (this.running || !validSession()) return this.result('BLOCKED', 'API_SESSION_OR_OPERATION_BLOCKED');
    this.review = undefined;
    this.recoveryReview=undefined;
    const proof = await this.runtime.preflight();
    const stops = requiredChecks(proof).filter(key => proof.checks[key] !== 'PASS').map(key => `API_${key.toUpperCase()}_REQUIRED`);
    if(proof.bootstrapRequired)stops.push('API_NATIVE_BASELINE_REQUIRED');
    if(proof.processControl==='OPERATOR_CONSOLE_V1'&&proof.recoveryExpiresAt<Date.now()+API_ASSISTED_SESSION_MIN_MS)
      stops.push('API_ASSISTED_RECOVERY_TIME_REQUIRED');
    if (!this.journal.available()) stops.push('API_JOURNAL_UPGRADE_REQUIRED');
    if (this.journal.list().some(op => op.status !== 'VERIFIED_SUCCESS'&&!(op.administrativeDisposition==='UNKNOWN_SUPERSEDED'&&
      JSON.stringify(op.supersededBy)===JSON.stringify(proof.baseline)))) stops.push('API_RECONCILIATION_REQUIRED');
    const automatic = proof.processControl === 'RAILWAY_NATIVE_V1';
    if (!validSession() || !this.valid(proof) || stops.length) return { ...this.result('BLOCKED', 'API_PREFLIGHT_BLOCKED'), stops, assisted:proof.processControl==='OPERATOR_CONSOLE_V1',automatic };
    if (automatic) {
      if (!hasNativeSessionBudget(sessionExpiresAt, API_ADMISSION_MS)) return this.result('BLOCKED', 'API_NATIVE_SESSION_TOO_SHORT');
      if (!hasNativeSessionBudget(proof.recoveryExpiresAt, API_ADMISSION_MS)) return this.result('BLOCKED', 'API_NATIVE_RECOVERY_TIME_REQUIRED');
    }
    const challenge = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    // The dialog is an intent window. Native approval still requires new 30-second evidence after OK.
    const intentExpiry = automatic ? Date.now() + API_NATIVE_CONFIRMATION_MS : proof.observedAt + 30_000;
    this.review = { challenge, proof, expires: Math.min(intentExpiry, sessionExpiresAt ?? Infinity), binding: reviewBinding(proof) };
    return { ...this.result('REVIEW_REQUIRED', 'API_EXPLICIT_CONFIRMATION_REQUIRED'), challenge,
      baseline: proof.baseline, checks: proof.checks, recovery: proof.recoverySummary,
      maximumMaintenanceMinutes: 90, expiresAt: this.review.expires, assisted: proof.processControl==='OPERATOR_CONSOLE_V1',automatic:proof.processControl==='RAILWAY_NATIVE_V1' };
  }
  async confirm(challenge: string, acceptance: string, validSession: () => boolean, now = Date.now(), sessionExpiresAt?: number) {
    if (this.running) throw Error('API_OPERATION_IN_PROGRESS');
    const review = this.review;
    if (!validSession()) throw Error('API_LOCAL_SESSION_REQUIRED');
    if (!review || review.challenge !== challenge) throw Error('API_CONFIRMATION_BLOCKED');
    this.review = undefined;
    if (review.expires <= now) throw Error('API_CONFIRMATION_EXPIRED');
    const native = review.proof.processControl === 'RAILWAY_NATIVE_V1';
    const expected = native ? 'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED' : 'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED';
    if (acceptance !== expected) throw Error('API_CONFIRMATION_BLOCKED');

    let proof = review.proof;
    this.running = true;
    try {
      if (native) {
        if (!hasNativeSessionBudget(sessionExpiresAt, API_ADMISSION_MS, now)) throw Error('API_NATIVE_SESSION_TOO_SHORT');
        try { proof = await this.runtime.preflight(); } catch { throw Error('API_CONFIRMATION_EVIDENCE_UNAVAILABLE'); }
        now = Date.now();
        if (!validSession()) throw Error('API_LOCAL_SESSION_REQUIRED');
        if (review.expires <= now) throw Error('API_CONFIRMATION_EXPIRED');
        if (!hasNativeSessionBudget(sessionExpiresAt, API_ADMISSION_MS, now)) throw Error('API_NATIVE_SESSION_TOO_SHORT');
        if (!this.valid(proof, now) || proof.bootstrapRequired || reviewBinding(proof) !== review.binding)
          throw Error('API_CONFIRMATION_EVIDENCE_CHANGED');
        if (!hasNativeSessionBudget(proof.recoveryExpiresAt, API_ADMISSION_MS, now)) throw Error('API_NATIVE_RECOVERY_TIME_REQUIRED');
      } else if (!this.valid(proof, now) ||
        (proof.processControl === 'OPERATOR_CONSOLE_V1' && proof.recoveryExpiresAt < now + API_ASSISTED_SESSION_MIN_MS)) {
        throw Error('API_CONFIRMATION_BLOCKED');
      }
      return this.journal.prepare(proof.baseline, hash({ profile: profile.id, baseline: proof.baseline,
        checkpointHash: proof.checkpointHash, compatibility: proof.compatibilityHash }),
      proof.checkpointHash, Math.min(now + 90 * 60_000, proof.recoveryExpiresAt), now);
    } finally { this.running = false; }
  }
  pending() {
    return { available: this.journal.available(), operations: this.journal.list().filter(op => op.status !== 'VERIFIED_SUCCESS'&&op.administrativeDisposition!=='UNKNOWN_SUPERSEDED'),
      scope: 'API_ONLY', mode: this.runtime.mode, authorizedToDeploy: false };
  }
  async reviewSupersession(id:string,valid:()=>boolean){
    this.recoveryReview=undefined;
    this.review=undefined;
    const operation=this.journal.inspect(id);
    if(this.running||!valid()||!operation||this.journal.list().some(op=>op.id===id&&op.administrativeDisposition==='UNKNOWN_SUPERSEDED'))return this.result('BLOCKED','API_RECOVERY_REVIEW_BLOCKED',id);
    const proof=await this.runtime.supersession?.(operation);
    if(!valid()||!proof||!this.runtime.trusted(proof)||proof.previousId!==id||proof.observedAt+30000<=Date.now())
      return this.result('BLOCKED','API_VERIFIED_NEW_GENERATION_REQUIRED',id);
    const challenge=randomUUID();this.recoveryReview={challenge,proof};
    return {...this.result('RECOVERY_REVIEW_REQUIRED','API_SUPERSESSION_CONFIRMATION_REQUIRED',id),challenge,nextBaseline:proof.nextBaseline,
      reviewBinding:hash({profileId:profile.id,previousId:id,previousEvidenceHash:proof.previousEvidenceHash,
        nextBaseline:proof.nextBaseline,checkpointHash:proof.checkpointHash}),
      disposition:'UNKNOWN_SUPERSEDED',expiresAt:proof.observedAt+30000};
  }
  confirmSupersession(challenge:string,consent:string,valid:()=>boolean){
    const review=this.recoveryReview;this.recoveryReview=undefined;
    if(this.running||!valid()||!review||review.challenge!==challenge||!this.runtime.trusted(review.proof))throw Error('API_SUPERSESSION_REVIEW_INVALID');
    if(review.proof.observedAt+30000<=Date.now())throw Error('API_SUPERSESSION_REVIEW_EXPIRED');
    if(consent!=='SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE')throw Error('API_RECOVERY_CONFIRMATION_REQUIRED');
    try{this.journal.supersedeUnknown(review.proof,consent)}catch{throw Error('API_SUPERSESSION_JOURNAL_BLOCKED')}
    return {...this.result('UNKNOWN_SUPERSEDED','API_HISTORICAL_UNCERTAINTY_RETAINED',review.proof.previousId),installation:'NOT_STARTED'};
  }
  async execute(id: string, validSession: () => boolean, sessionExpiresAt?:number) {
    if (this.running) return this.result('BLOCKED', 'API_OPERATION_IN_PROGRESS', id);
    let operation = this.journal.inspect(id);
    // A fresh process cannot replay any previously claimed irreversible stage.
    if (!operation || operation.steps.length || operation.status !== 'PREPARED' || !validSession())
      return this.result('BLOCKED', 'API_RECONCILIATION_REQUIRED', id);
    if (nativeProcess(operation.baseline.process) && !hasNativeSessionBudget(sessionExpiresAt, 0))
      return this.result('BLOCKED', 'API_NATIVE_SESSION_TOO_SHORT', id);
    this.running = true;
    try {
      const proof = await this.runtime.preflight();
      if(proof.processControl==='OPERATOR_CONSOLE_V1'&&(!hasAssistedSessionBudget(sessionExpiresAt)||
        operation.windowEnds<Date.now()+API_ASSISTED_SESSION_MIN_MS))throw Error('API_ASSISTED_TIME_REQUIRED');
      if (!validSession() || !this.valid(proof) || JSON.stringify(proof.baseline) !== JSON.stringify(operation.baseline) ||
          proof.checkpointHash !== operation.checkpointHash || Date.now() >= operation.startBy) throw Error('API_PREFLIGHT_DRIFT');
      if(nativeProcess(operation.baseline.process)){
        if(!await this.runtime.safeBoundary(operation,'REMOVE'))throw Error('API_OLD_PROCESS_UNSAFE');
        if(Date.now()>=operation.startBy)throw Error('API_PREFLIGHT_DRIFT');
        if(!validSession() || !hasNativeSessionBudget(sessionExpiresAt, 0)) throw Error('API_NATIVE_SESSION_TOO_SHORT');
        const stopPermit=this.journal.claim(id,'REMOVE');operation=this.journal.inspect(id)!;
        if(await this.runtime.remove(operation,stopPermit,validSession)!=='ACKNOWLEDGED')throw Error('API_REMOVE_UNCERTAIN');
        const drain=await this.runtime.waitForDrain(operation);
        if(!validSession()||!this.runtime.trusted(drain)||drain.operationId!==id||drain.status!=='COMPLETE'||drain.pending!==0||drain.unresolved!==0||
          drain.oldInstance!==operation.baseline.instanceId||drain.processExit!=='EXITED'||drain.relaunch||drain.contradictions||drain.signalMarkers!==0||
          !await this.runtime.waitForRemoval(operation))throw Error('API_DRAIN_OR_EXIT_UNCONFIRMED');
        this.journal.confirm(id,'REMOVE');
      }else{
      const signalPermit = this.journal.claim(id, 'SIGNAL');
      operation = this.journal.inspect(id)!;
      // SIGTERM itself closes admission and stops new worker scheduling. No
      // separate maintenance deployment or restart-policy mutation is needed.
      if (await this.runtime.signal(operation, signalPermit, validSession,sessionExpiresAt) !== 'ACKNOWLEDGED') throw Error('API_SIGNAL_UNCERTAIN');
      const drain = await this.runtime.waitForDrain(operation);
      if (!validSession() || !this.runtime.trusted(drain) || drain.operationId !== id || drain.status !== 'COMPLETE' ||
          drain.pending !== 0 || drain.unresolved !== 0 || drain.oldInstance !== operation.baseline.instanceId ||
          drain.processExit !== 'EXITED' || drain.relaunch || drain.contradictions || drain.signalMarkers !== 1)
        throw Error('API_DRAIN_OR_EXIT_UNCONFIRMED');
      this.journal.confirm(id, 'SIGNAL');
      const safeRemove=await this.runtime.safeBoundary(operation, 'REMOVE');
      if (!validSession() || !safeRemove) throw Error('API_OLD_PROCESS_UNSAFE');
      const removePermit = this.journal.claim(id, 'REMOVE');
      operation = this.journal.inspect(id)!;
      if (await this.runtime.remove(operation, removePermit, validSession) !== 'ACKNOWLEDGED' || !(await this.runtime.waitForRemoval(operation))) throw Error('API_REMOVE_UNCERTAIN');
      this.journal.confirm(id, 'REMOVE');
      }
      const safeDispatch=await this.runtime.safeBoundary(operation, 'DISPATCH');
      if (!validSession() || !safeDispatch) throw Error('API_DISPATCH_PREFLIGHT_FAILED');
      const dispatchPermit = this.journal.claim(id, 'DISPATCH');
      operation = this.journal.inspect(id)!;
      const receipt = await this.runtime.dispatch(operation, dispatchPermit, validSession);
      if (!apiUuid(receipt.deploymentId)) throw Error('API_DISPATCH_UNCERTAIN');
      this.journal.confirm(id, 'DISPATCH', receipt.deploymentId);
      operation = this.journal.inspect(id)!;
      return await this.verify(operation, receipt.deploymentId, validSession);
    } catch (error) {
      this.journal.stop(id);
      const code = error instanceof Error && diagnosticCodes.has(error.message) ? error.message : 'API_OPERATION_UNCERTAIN';
      return this.result('RECONCILIATION_REQUIRED', code, id);
    } finally { this.running = false; }
  }
  private async verify(operation: ApiOperation, deploymentId: string, validSession: () => boolean) {
    if(!validSession())throw Error('API_POSTCHECK_FAILED');
    const proof = await this.runtime.postcheck(operation, deploymentId, validSession);
    if (!validSession() || !this.runtime.trusted(proof) || proof.operationId !== operation.id || proof.deploymentId !== deploymentId ||
        proof.candidate !== profile.candidate || !proof.readiness || !proof.authenticated || !proof.workers ||
        !proof.configuration || !proof.webUnchanged || !proof.oldRemoved || !proof.singleGeneration)
      throw Error('API_POSTCHECK_FAILED');
    this.journal.complete(operation.id, hash(proof));
    return this.result('VERIFIED_SUCCESS', this.runtime.mode === 'SIMULATED' ? 'SIMULATED_RESULT_ONLY' : 'API_RESULT_VERIFIED', operation.id);
  }
  /** Re-observe the EXISTING receipt. Never signals, removes, deploys or rolls back. */
  async reconcile(id: string, validSession: () => boolean) {
    if (this.running || !validSession()) return this.result('BLOCKED', 'API_OPERATION_IN_PROGRESS', id);
    const operation = this.journal.inspect(id), receipt = operation?.steps.find(step => step.kind === 'DISPATCH');
    if (!operation) return this.result('BLOCKED', 'API_OPERATION_MISSING', id);
    if (!receipt || !apiUuid(receipt.deploymentId) || receipt.outcome !== 'CONFIRMED')
      return { ...this.result('RECONCILIATION_REQUIRED', 'API_NO_CONFIRMED_DISPATCH_RECEIPT', id), operation,
        diagnostic: await this.runtime.diagnose(operation).catch(() => ({ readOnly: true, status: 'UNKNOWN' })) };
    this.running = true;
    try { return await this.verify(operation, receipt.deploymentId, validSession); }
    catch { this.journal.stop(id); return this.result('RECONCILIATION_REQUIRED', 'API_POSTCHECK_UNCONFIRMED', id); }
    finally { this.running = false; }
  }
}
