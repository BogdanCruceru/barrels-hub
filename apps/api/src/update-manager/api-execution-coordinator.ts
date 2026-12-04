import { createHash, randomUUID } from 'node:crypto';
import type { ApiReleaseJournal, ApiOperation } from './api-release-journal';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, validApiBaseline, consoleProcess, nativeProcess, matchesCommercialPendingRetirement } from './api-release-profile';
import { isApiRuntime, type ApiRuntime, type ApiPreflight, type ApiSupersessionProof } from './api-maintenance-runtime';
import { API_ASSISTED_SESSION_MIN_MS, API_OPERATION_AUTHORIZATION_MS, hasAssistedSessionBudget } from './api-maintenance-timing';
import type { ApiDrain } from './api-railway-observation';
import { catalogApiRelease, type CatalogApiRelease } from './catalog-api-release';
import { releaseDigest } from './release-manifest';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const diagnosticCodes=new Set(['API_PREFLIGHT_DRIFT','API_SIGNAL_UNCERTAIN','API_DRAIN_OR_EXIT_UNCONFIRMED','API_OLD_PROCESS_UNSAFE',
  'API_REMOVE_UNCERTAIN','API_DISPATCH_PREFLIGHT_FAILED','API_DISPATCH_UNCERTAIN','API_POSTCHECK_FAILED','API_PROVIDER_UNCERTAIN',
  'API_LIFECYCLE_DRIFT','API_CANDIDATE_FAILED','API_POSTCHECK_IDENTITY_FAILED','API_POSTCHECK_UNCONFIRMED','API_STEP_BLOCKED','API_RECEIPT_BLOCKED',
  'API_ASSISTED_TIME_REQUIRED','API_POSTCHECK_AUTH_REQUIRED','API_MIGRATION_UNVERIFIED','RECOVERY_UNVERIFIED']);
export const API_REQUIRED_CHECKS = Object.freeze([
  'source', 'compatibility', 'identity', 'configuration', 'rollback', 'recovery', 'schema', 'workers', 'ssh',
] as const);
type Review = { challenge: string; proof: ApiPreflight; expires: number | null; binding: string };
const reviewBinding = (proof: ApiPreflight) => hash({
  profile: proof.profileId, baseline: proof.baseline, checkpointHash: proof.checkpointHash,
  compatibility: proof.compatibilityHash, processControl: proof.processControl, manifestDigest: proof.manifestDigest,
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
  private readonly catalog: CatalogApiRelease | null;
  constructor(private readonly journal: ApiReleaseJournal, private readonly runtime: ApiRuntime, offer?: CatalogApiRelease,
    private readonly migrate?: (operation: ApiOperation, valid: () => boolean) => Promise<boolean>,
    private readonly catalogWritersFenced?: (operation: ApiOperation) => Promise<boolean>,
    private readonly checkpointAfterDrain?: (operation: ApiOperation, valid: () => boolean) => Promise<boolean>) {
    if (!isApiRuntime(runtime)) throw Error('API_RUNTIME_UNTRUSTED');
    this.catalog = offer ? catalogApiRelease(offer.manifest) : null;
    if (offer && (!this.catalog || this.catalog.manifestDigest !== offer.manifestDigest ||
        runtime.mode !== 'SIMULATED' || !journal.catalogLaboratory)) throw Error('API_CATALOG_LAB_REQUIRED');
    if (this.catalog?.protectedMigration && !migrate) throw Error('API_MIGRATION_TRANSPORT_REQUIRED');
    if (this.catalog && (this.catalog.installOrder.length === 2 || this.catalog.protectedMigration) && !catalogWritersFenced)
      throw Error('API_CATALOG_WRITER_FENCE_REQUIRED');
  }
  private get release() { return this.catalog ?? profile; }
  private matches(operation: ApiOperation | null): operation is ApiOperation {
    return !!operation && operation.profileId === this.release.id && operation.candidate === this.release.candidate &&
      operation.manifestDigest === this.catalog?.manifestDigest &&
      (!this.catalog || operation.targetId === this.catalog.targetId);
  }
  private evidenceHash(proof: ApiPreflight) {
    const binding = { profile: this.release.id, baseline: proof.baseline, checkpointHash: proof.checkpointHash,
      compatibility: proof.compatibilityHash };
    return this.catalog ? releaseDigest({ ...binding, manifestDigest: this.catalog.manifestDigest }) : hash(binding);
  }
  private result(state: string, reason: string, id: string | null = null) {
    return { scope: 'API_ONLY', targetId: this.release.targetId, candidate: this.release.candidate, state, reason,
      id, mode: this.runtime.mode, authorizedToDeploy: false, retry: false, rollback: 'SEPARATE_AUTHORIZATION' };
  }
  private valid(proof: ApiPreflight, now = Date.now()) {
    return this.runtime.trusted(proof) && proof.profileId === this.release.id &&
      proof.manifestDigest === this.catalog?.manifestDigest && proof.observedAt <= now &&
      proof.observedAt + 30_000 > now && requiredChecks(proof).every(key => proof.checks[key] === 'PASS') &&
      (consoleProcess(proof.baseline?.process??{}) === (proof.processControl==='OPERATOR_CONSOLE_V1')) &&
      (nativeProcess(proof.baseline?.process??{}) === (proof.processControl==='RAILWAY_NATIVE_V1')) &&
      (!this.catalog || nativeProcess(proof.baseline.process)) &&
      validApiBaseline(proof.baseline, this.release) && /^[a-f0-9]{64}$/.test(proof.checkpointHash);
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
    const challenge = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    // Consent is bound to an authenticated session. Fresh evidence is collected after OK.
    const intentExpiry = automatic ? sessionExpiresAt ?? Date.now() : proof.observedAt + 30_000;
    this.review = { challenge, proof, expires: this.catalog ? null : Math.min(intentExpiry, sessionExpiresAt ?? Infinity), binding: reviewBinding(proof) };
    return { ...this.result('REVIEW_REQUIRED', 'API_EXPLICIT_CONFIRMATION_REQUIRED'), challenge,
      baseline: proof.baseline, checks: proof.checks, recovery: proof.recoverySummary,
      ...(this.catalog ? { manifestDigest: this.catalog.manifestDigest } : { maximumMaintenanceMinutes: 90 }),
      expiresAt: this.review.expires, assisted: proof.processControl==='OPERATOR_CONSOLE_V1',automatic:proof.processControl==='RAILWAY_NATIVE_V1' };
  }
  async confirm(challenge: string, acceptance: string, validSession: () => boolean, now = Date.now(), _sessionExpiresAt?: number) {
    if (this.running) throw Error('API_OPERATION_IN_PROGRESS');
    const review = this.review;
    if (!validSession()) throw Error('API_LOCAL_SESSION_REQUIRED');
    if (!review || review.challenge !== challenge) throw Error('API_CONFIRMATION_BLOCKED');
    this.review = undefined;
    if (review.expires !== null && review.expires <= now) throw Error('API_CONFIRMATION_EXPIRED');
    const native = review.proof.processControl === 'RAILWAY_NATIVE_V1';
    const expected = native ? 'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED' : 'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED';
    if (acceptance !== expected) throw Error('API_CONFIRMATION_BLOCKED');

    let proof = review.proof;
    this.running = true;
    try {
      if (native) {
        try { proof = await this.runtime.preflight(); } catch { throw Error('API_CONFIRMATION_EVIDENCE_UNAVAILABLE'); }
        now = Date.now();
        if (!validSession()) throw Error('API_LOCAL_SESSION_REQUIRED');
        if (review.expires !== null && review.expires <= now) throw Error('API_CONFIRMATION_EXPIRED');
        if (!this.valid(proof, now) || proof.bootstrapRequired || reviewBinding(proof) !== review.binding)
          throw Error('API_CONFIRMATION_EVIDENCE_CHANGED');
        if (proof.recoveryExpiresAt <= now) throw Error('API_NATIVE_RECOVERY_TIME_REQUIRED');
      } else if (!this.valid(proof, now) ||
        (proof.processControl === 'OPERATOR_CONSOLE_V1' && proof.recoveryExpiresAt < now + API_ASSISTED_SESSION_MIN_MS)) {
        throw Error('API_CONFIRMATION_BLOCKED');
      }
      return this.journal.prepare(proof.baseline, this.evidenceHash(proof), proof.checkpointHash,
        this.catalog ? 0 : Math.min(now + API_OPERATION_AUTHORIZATION_MS, proof.recoveryExpiresAt), now, this.catalog ?? undefined);
    } finally { this.running = false; }
  }
  pending() {
    return { available: this.journal.available(), operations: this.journal.list().filter(op => this.matches(op) && op.status !== 'VERIFIED_SUCCESS'&&op.administrativeDisposition!=='UNKNOWN_SUPERSEDED'),
      scope: 'API_ONLY', mode: this.runtime.mode, authorizedToDeploy: false };
  }
  async reviewSupersession(id:string,valid:()=>boolean){
    this.recoveryReview=undefined;
    this.review=undefined;
    const operation=this.journal.inspect(id);
    if(this.catalog||this.running||!valid()||!this.matches(operation)||this.journal.list().some(op=>op.id===id&&op.administrativeDisposition==='UNKNOWN_SUPERSEDED'))return this.result('BLOCKED','API_RECOVERY_REVIEW_BLOCKED',id);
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
  private nativeDrainVerified(operation: ApiOperation, drain: ApiDrain, continuation = false): boolean {
    const ended = drain.processExit === 'EXITED' ||
      (continuation && drain.providerRetirement === 'REMOVED' && matchesCommercialPendingRetirement(operation));
    return this.runtime.trusted(drain) && drain.operationId === operation.id && drain.status === 'COMPLETE' &&
      drain.pending === 0 && drain.unresolved === 0 && drain.oldInstance === operation.baseline.instanceId &&
      ended && !drain.relaunch && !drain.contradictions && drain.signalMarkers === 0;
  }
  async execute(id: string, validSession: () => boolean, sessionExpiresAt?:number, observing=()=>true, notRevoked=observing) {
    if (this.running) return this.result('BLOCKED', 'API_OPERATION_IN_PROGRESS', id);
    let operation = this.journal.inspect(id);
    // A fresh process cannot replay any previously claimed irreversible stage.
    if (!this.matches(operation) || operation.steps.length || operation.status !== 'PREPARED' || !validSession())
      return this.result('BLOCKED', 'API_RECONCILIATION_REQUIRED', id);
    const native = nativeProcess(operation.baseline.process);
    const { startBy, windowEnds } = operation;
    const canMutate = native ? () => observing() && notRevoked() && (!!this.catalog || Date.now() < windowEnds) : validSession;
    const startExpired = () => !this.catalog && Date.now() >= startBy;
    let ownsUnfinishedStep = false;
    this.running = true;
    try {
      const proof = await this.runtime.preflight();
      if(proof.processControl==='OPERATOR_CONSOLE_V1'&&(!hasAssistedSessionBudget(sessionExpiresAt)||
        operation.windowEnds<Date.now()+API_ASSISTED_SESSION_MIN_MS))throw Error('API_ASSISTED_TIME_REQUIRED');
      const baselineFingerprint = this.catalog ? releaseDigest : JSON.stringify;
      if (!canMutate() || !this.valid(proof) || baselineFingerprint(proof.baseline) !== baselineFingerprint(operation.baseline) ||
          proof.checkpointHash !== operation.checkpointHash ||
          (this.catalog && this.evidenceHash(proof) !== operation.evidenceHash) || startExpired()) throw Error('API_PREFLIGHT_DRIFT');
      if(native){
        if(!await this.runtime.safeBoundary(operation,'REMOVE') ||
            (!this.checkpointAfterDrain && this.catalogWritersFenced && !await this.catalogWritersFenced(operation))) throw Error('API_OLD_PROCESS_UNSAFE');
        if(!canMutate()||startExpired())throw Error('API_PREFLIGHT_DRIFT');
        const stopPermit=this.journal.claim(id,'REMOVE');ownsUnfinishedStep = true;operation=this.journal.inspect(id)!;
        if(await this.runtime.remove(operation,stopPermit,canMutate)!=='ACKNOWLEDGED')throw Error('API_REMOVE_UNCERTAIN');
        const drain=await this.runtime.waitForDrain(operation,observing);
        if(!this.nativeDrainVerified(operation,drain)||!await this.runtime.waitForRemoval(operation,observing)||!observing())
          throw Error('API_DRAIN_OR_EXIT_UNCONFIRMED');
        this.journal.confirm(id,'REMOVE');
        ownsUnfinishedStep = false;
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
      if(native&&!canMutate())return this.result('AWAITING_DISPATCH_CONFIRMATION','API_OPERATION_AUTHORIZATION_EXPIRED',id);
      if (this.checkpointAfterDrain) {
        operation = this.journal.inspect(id)!;
        if (!canMutate() || !await this.checkpointAfterDrain(operation, canMutate)) throw Error('RECOVERY_UNVERIFIED');
      }
      const safeDispatch=await this.runtime.safeBoundary(operation, 'DISPATCH');
      if(native&&!canMutate())return this.result('AWAITING_DISPATCH_CONFIRMATION','API_OPERATION_AUTHORIZATION_EXPIRED',id);
      if (!canMutate() || !safeDispatch) throw Error('API_DISPATCH_PREFLIGHT_FAILED');
      return await this.dispatchAndVerify(id, canMutate, native ? observing : validSession, validSession, () => { ownsUnfinishedStep = true; });
    } catch (error) {
      const code = error instanceof Error && diagnosticCodes.has(error.message) ? error.message : 'API_OPERATION_UNCERTAIN';
      if(code==='API_POSTCHECK_AUTH_REQUIRED')return this.result('AWAITING_AUTHENTICATION',code,id);
      if (this.catalog && this.journal.inspect(id)?.steps.length === 0) return this.result('NOT_SENT', code, id);
      if(observing() && (!this.catalog || ownsUnfinishedStep))this.journal.stop(id);
      return this.result('RECONCILIATION_REQUIRED', code, id);
    } finally { this.running = false; }
  }
  private async dispatchAndVerify(id: string, canMutate: () => boolean, observing: () => boolean, authenticated: () => boolean, claimed: () => void) {
    const binding = this.journal.inspect(id);
    if (!this.matches(binding) || !canMutate()) throw Error('API_DISPATCH_PREFLIGHT_FAILED');
    if (this.catalog?.protectedMigration && (!this.migrate || !await this.migrate(binding, canMutate) ||
        !await this.runtime.safeBoundary(binding, 'DISPATCH'))) throw Error('API_MIGRATION_UNVERIFIED');
    if ((this.catalogWritersFenced && !await this.catalogWritersFenced(binding)) || !canMutate())
      throw Error('API_DISPATCH_PREFLIGHT_FAILED');
    const permit = this.journal.claim(id, 'DISPATCH');
    claimed();
    const operation = this.journal.inspect(id)!;
    const receipt = await this.runtime.dispatch(operation, permit, canMutate);
    if (!apiUuid(receipt.deploymentId)) throw Error('API_DISPATCH_UNCERTAIN');
    this.journal.confirm(id, 'DISPATCH', receipt.deploymentId);
    return this.verify(this.journal.inspect(id)!, receipt.deploymentId, observing, authenticated);
  }
  async resumeCatalog(id: string, valid: () => boolean) {
    const operation = this.journal.inspect(id);
    if (!this.catalog || !this.matches(operation) || !valid() || this.running)
      return this.result('BLOCKED', 'API_CATALOG_RESUME_BLOCKED', id);
    if (!operation.steps.length && operation.status === 'PREPARED') return this.execute(id, valid, undefined, valid, valid);
    if (operation.steps.length !== 1 || operation.steps[0]?.kind !== 'REMOVE' || operation.steps[0].outcome !== 'CONFIRMED' ||
        operation.status !== 'RUNNING') return this.reconcile(id, valid);
    this.running = true;
    let claimed = false;
    try {
      const drain = await this.runtime.waitForDrain(operation, () => false);
      if (!valid() || !this.nativeDrainVerified(operation, drain))
        return this.result('RECONCILIATION_REQUIRED', 'API_DISPATCH_PREFLIGHT_FAILED', id);
      if (this.checkpointAfterDrain && !await this.checkpointAfterDrain(operation, valid))
        return this.result('RECONCILIATION_REQUIRED', 'RECOVERY_UNVERIFIED', id);
      if (!valid() || !await this.runtime.safeBoundary(operation, 'DISPATCH') || !valid())
        return this.result('RECONCILIATION_REQUIRED', 'API_DISPATCH_PREFLIGHT_FAILED', id);
      return await this.dispatchAndVerify(id, valid, valid, valid, () => { claimed = true; });
    } catch (error) {
      if (claimed) this.journal.stop(id);
      const code = error instanceof Error && diagnosticCodes.has(error.message) ? error.message :
        claimed ? 'API_DISPATCH_UNCERTAIN' : 'API_DISPATCH_PREFLIGHT_FAILED';
      return this.result('RECONCILIATION_REQUIRED', code, id);
    } finally { this.running = false; }
  }
  private async verify(operation: ApiOperation, deploymentId: string, observing: () => boolean, authenticatedSession=observing) {
    if(!observing())throw Error('API_POSTCHECK_FAILED');
    const proof = await this.runtime.postcheck(operation, deploymentId, observing, authenticatedSession);
    if(!authenticatedSession())throw Error('API_POSTCHECK_AUTH_REQUIRED');
    if (!observing() || !this.runtime.trusted(proof) || proof.operationId !== operation.id || proof.deploymentId !== deploymentId ||
        proof.candidate !== this.release.candidate || !proof.readiness || !proof.authenticated || !proof.workers ||
        !proof.configuration || !proof.webUnchanged || !proof.oldRemoved || !proof.singleGeneration)
      throw Error('API_POSTCHECK_FAILED');
    this.journal.complete(operation.id, hash(proof));
    return this.result('VERIFIED_SUCCESS', this.runtime.mode === 'SIMULATED' ? 'SIMULATED_RESULT_ONLY' : 'API_RESULT_VERIFIED', operation.id);
  }
  /** Re-observe the EXISTING receipt. Never signals, removes, deploys or rolls back. */
  async reconcile(id: string, validSession: () => boolean, observing=validSession) {
    if (this.running || !validSession()) return this.result('BLOCKED', 'API_OPERATION_IN_PROGRESS', id);
    const operation = this.journal.inspect(id), receipt = operation?.steps.find(step => step.kind === 'DISPATCH');
    if (!this.matches(operation)) return this.result('BLOCKED', 'API_OPERATION_MISSING', id);
    if (this.catalog && !operation.steps.length) return this.result('NOT_SENT', 'API_DISPATCH_NOT_CLAIMED', id);
    if (!receipt || !apiUuid(receipt.deploymentId) || receipt.outcome !== 'CONFIRMED') {
      const diagnostic = await this.runtime.diagnose(operation).catch(() => ({ readOnly: true, status: 'UNKNOWN' }));
      const mayContinue = !this.catalog && !receipt && nativeProcess(operation.baseline.process) && operation.steps.length===1 &&
        operation.steps[0]?.kind==='REMOVE' && !!diagnostic && typeof diagnostic==='object' &&
        'status' in diagnostic && diagnostic.status==='STOPPED_BEFORE_DISPATCH';
      return { ...this.result(mayContinue?'AWAITING_DISPATCH_CONFIRMATION':'RECONCILIATION_REQUIRED',
        mayContinue?'API_NATIVE_STOP_OBSERVED':'API_NO_CONFIRMED_DISPATCH_RECEIPT', id), operation, diagnostic };
    }
    this.running = true;
    try { return await this.verify(operation, receipt.deploymentId, nativeProcess(operation.baseline.process)?observing:validSession,validSession); }
    catch(error) {
      if(error instanceof Error&&error.message==='API_POSTCHECK_AUTH_REQUIRED')return this.result('AWAITING_AUTHENTICATION',error.message,id);
      if(observing())this.journal.stop(id);
      return this.result('RECONCILIATION_REQUIRED', 'API_POSTCHECK_UNCONFIRMED', id);
    }
    finally { this.running = false; }
  }

  async continueNativeDispatch(id: string, validSession: () => boolean, sessionExpiresAt: number, observing: () => boolean) {
    if (this.running || !validSession()) return this.result('BLOCKED', 'API_SESSION_OR_OPERATION_BLOCKED', id);
    let operation = this.journal.inspect(id);
    if (this.catalog || !this.matches(operation) || !nativeProcess(operation.baseline.process) || operation.steps.length!==1 ||
        operation.steps[0]?.kind!=='REMOVE') return this.result('BLOCKED','API_RECONCILIATION_REQUIRED',id);
    this.running = true;
    let claimed = false;
    try {
      const drain = await this.runtime.waitForDrain(operation,()=>false);
      if (!this.nativeDrainVerified(operation,drain,true) || !validSession())
        return this.result('RECONCILIATION_REQUIRED','API_DRAIN_OR_EXIT_UNCONFIRMED',id);
      const recoveryExpiry = await this.runtime.continuationExpiry?.(operation);
      if (!recoveryExpiry || recoveryExpiry<=Date.now() || !validSession())
        return this.result('AWAITING_DISPATCH_CONFIRMATION','API_NATIVE_RECOVERY_TIME_REQUIRED',id);
      if (!await this.runtime.safeBoundary(operation,'DISPATCH'))
        return this.result('RECONCILIATION_REQUIRED','API_DISPATCH_PREFLIGHT_FAILED',id);
      const now = Date.now();
      const expires = Math.min(recoveryExpiry,sessionExpiresAt,now+API_OPERATION_AUTHORIZATION_MS);
      const canDispatch = () => validSession() && observing() && Date.now()<expires;
      if (!canDispatch())return this.result('AWAITING_DISPATCH_CONFIRMATION','API_OPERATION_AUTHORIZATION_EXPIRED',id);
      const proof = drain.processExit === 'EXITED' ? 'PROCESS_EXITED' : 'PROVIDER_REMOVED';
      const permit = this.journal.claimNativeContinuation(id,expires,hash({id,original:operation.evidenceHash,originalStop:operation.steps[0],drain,expires}),now,proof);
      claimed = true;
      operation=this.journal.inspect(id)!;
      const receipt=await this.runtime.dispatch(operation,permit,canDispatch);
      if(!apiUuid(receipt.deploymentId))throw Error('API_DISPATCH_UNCERTAIN');
      this.journal.confirm(id,'DISPATCH',receipt.deploymentId);
      return await this.verify(this.journal.inspect(id)!,receipt.deploymentId,observing,validSession);
    } catch(error) {
      if(error instanceof Error&&error.message==='API_POSTCHECK_AUTH_REQUIRED')return this.result('AWAITING_AUTHENTICATION',error.message,id);
      if(claimed&&observing())this.journal.stop(id);
      const code=error instanceof Error&&diagnosticCodes.has(error.message)?error.message:'API_DISPATCH_UNCERTAIN';
      return this.result('RECONCILIATION_REQUIRED',claimed?code:'API_DISPATCH_PREFLIGHT_FAILED',id);
    } finally { this.running = false; }
  }
}
