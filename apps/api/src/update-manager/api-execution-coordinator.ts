import { createHash, randomUUID } from 'node:crypto';
import type { ApiReleaseJournal, ApiOperation } from './api-release-journal';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, validApiBaseline, consoleProcess } from './api-release-profile';
import { isApiRuntime, type ApiRuntime, type ApiPreflight } from './api-maintenance-runtime';
import { API_ASSISTED_SESSION_MIN_MS, hasAssistedSessionBudget } from './api-maintenance-timing';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const diagnosticCodes=new Set(['API_PREFLIGHT_DRIFT','API_SIGNAL_UNCERTAIN','API_DRAIN_OR_EXIT_UNCONFIRMED','API_OLD_PROCESS_UNSAFE',
  'API_REMOVE_UNCERTAIN','API_DISPATCH_PREFLIGHT_FAILED','API_DISPATCH_UNCERTAIN','API_POSTCHECK_FAILED','API_PROVIDER_UNCERTAIN',
  'API_LIFECYCLE_DRIFT','API_CANDIDATE_FAILED','API_POSTCHECK_IDENTITY_FAILED','API_POSTCHECK_UNCONFIRMED','API_STEP_BLOCKED','API_RECEIPT_BLOCKED',
  'API_ASSISTED_TIME_REQUIRED']);
export const API_REQUIRED_CHECKS = Object.freeze([
  'source', 'compatibility', 'identity', 'configuration', 'rollback', 'recovery', 'schema', 'workers', 'ssh',
] as const);
type Review = { challenge: string; proof: ApiPreflight; expires: number };
const requiredChecks=(proof:ApiPreflight):Array<keyof ApiPreflight['checks']>=>proof.processControl==='OPERATOR_CONSOLE_V1'?
  [...API_REQUIRED_CHECKS.filter(k=>k!=='ssh'),'operator']:[...API_REQUIRED_CHECKS];
/** One coordinator, existing durable journal. All restart recovery is read-only. */
export class ApiExecutionCoordinator {
  private review?: Review;
  private running = false;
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
      validApiBaseline(proof.baseline) && /^[a-f0-9]{64}$/.test(proof.checkpointHash);
  }
  async prepare(validSession: () => boolean) {
    this.review = undefined;
    if (this.running || !validSession()) return this.result('BLOCKED', 'API_SESSION_OR_OPERATION_BLOCKED');
    const proof = await this.runtime.preflight();
    const stops = requiredChecks(proof).filter(key => proof.checks[key] !== 'PASS').map(key => `API_${key.toUpperCase()}_REQUIRED`);
    if(proof.processControl==='OPERATOR_CONSOLE_V1'&&proof.recoveryExpiresAt<Date.now()+API_ASSISTED_SESSION_MIN_MS)
      stops.push('API_ASSISTED_RECOVERY_TIME_REQUIRED');
    if (!this.journal.available()) stops.push('API_JOURNAL_UPGRADE_REQUIRED');
    if (this.journal.list().some(op => op.status !== 'VERIFIED_SUCCESS')) stops.push('API_RECONCILIATION_REQUIRED');
    if (!validSession() || !this.valid(proof) || stops.length) return { ...this.result('BLOCKED', 'API_PREFLIGHT_BLOCKED'), stops, assisted:proof.processControl==='OPERATOR_CONSOLE_V1' };
    const challenge = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    this.review = { challenge, proof, expires: Math.min(proof.observedAt + 30_000, Date.now() + 30_000) };
    return { ...this.result('REVIEW_REQUIRED', 'API_EXPLICIT_CONFIRMATION_REQUIRED'), challenge,
      baseline: proof.baseline, checks: proof.checks, recovery: proof.recoverySummary,
      maximumMaintenanceMinutes: 90, expiresAt: this.review.expires, assisted: proof.processControl==='OPERATOR_CONSOLE_V1' };
  }
  confirm(challenge: string, acceptance: string, validSession: () => boolean, now = Date.now()) {
    const review = this.review; this.review = undefined;
    if (!review || review.challenge !== challenge || review.expires <= now || !validSession() || !this.valid(review.proof, now) ||
        acceptance !== 'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED'||
        (review.proof.processControl==='OPERATOR_CONSOLE_V1'&&review.proof.recoveryExpiresAt<now+API_ASSISTED_SESSION_MIN_MS)) throw Error('API_CONFIRMATION_BLOCKED');
    return this.journal.prepare(review.proof.baseline, hash({ profile: profile.id, baseline: review.proof.baseline,
      checkpointHash: review.proof.checkpointHash, compatibility: review.proof.compatibilityHash }),
    review.proof.checkpointHash, Math.min(now + 90 * 60_000, review.proof.recoveryExpiresAt), now);
  }
  pending() {
    return { available: this.journal.available(), operations: this.journal.list().filter(op => op.status !== 'VERIFIED_SUCCESS'),
      scope: 'API_ONLY', mode: this.runtime.mode, authorizedToDeploy: false };
  }
  async execute(id: string, validSession: () => boolean, sessionExpiresAt?:number) {
    if (this.running) return this.result('BLOCKED', 'API_OPERATION_IN_PROGRESS', id);
    let operation = this.journal.inspect(id);
    // A fresh process cannot replay any previously claimed irreversible stage.
    if (!operation || operation.steps.length || operation.status !== 'PREPARED' || !validSession())
      return this.result('BLOCKED', 'API_RECONCILIATION_REQUIRED', id);
    this.running = true;
    try {
      const proof = await this.runtime.preflight();
      if(proof.processControl==='OPERATOR_CONSOLE_V1'&&(!hasAssistedSessionBudget(sessionExpiresAt)||
        operation.windowEnds<Date.now()+API_ASSISTED_SESSION_MIN_MS))throw Error('API_ASSISTED_TIME_REQUIRED');
      if (!validSession() || !this.valid(proof) || JSON.stringify(proof.baseline) !== JSON.stringify(operation.baseline) ||
          proof.checkpointHash !== operation.checkpointHash || Date.now() >= operation.startBy) throw Error('API_PREFLIGHT_DRIFT');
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
