import { DatabaseSync } from 'node:sqlite';
import { existsSync, lstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { API_ACTION, COMMERCIAL_API_BEGIN as profile, apiDigest, apiUuid, validApiBaseline, consoleProcess, type ApiBaseline } from './api-release-profile';

export type ApiStep = 'SIGNAL' | 'REMOVE' | 'DISPATCH';
export type ApiStepResult = 'RECORDED' | 'CONFIRMED' | 'UNKNOWN';
export type ApiMutationPermit = Readonly<{ kind:'API_MUTATION_PERMIT' }>;
const permits=new WeakMap<object,{used:boolean;id:string;step:ApiStep;journal:ApiReleaseJournal}>();
export function consumeApiMutationPermit(permit:unknown,operation:ApiOperation,step:ApiStep):boolean{
  const p=permit&&typeof permit==='object'?permits.get(permit):undefined;
  if(!p||p.used||p.id!==operation.id||p.step!==step)return false;
  const stored=p.journal.inspect(p.id);
  if(!stored||stored.status!=='RUNNING'||stored.windowEnds<=Date.now()||stored.windowEnds!==operation.windowEnds||stored.evidenceHash!==operation.evidenceHash||
    JSON.stringify(stored.baseline)!==JSON.stringify(operation.baseline)||!stored.steps.some(s=>s.kind===step&&s.outcome==='RECORDED'))return false;
  p.used=true;return true;
}
export type ApiOperation = Readonly<{
  id: string; approvalId: string; profileId: string; candidate: string; baseline: ApiBaseline;
  evidenceHash: string; checkpointHash: string; approvedAt: number; startBy: number; windowEnds: number;
  status: 'PREPARED' | 'RUNNING' | 'STOPPED' | 'VERIFIED_SUCCESS';
  steps: readonly Readonly<{ kind: ApiStep; recordedAt: number; outcome: ApiStepResult; deploymentId: string | null }>[];
}>;
const tables = {
  api_release_meta: 'CREATE TABLE api_release_meta (version INTEGER NOT NULL CHECK(version=1))',
  api_release_operations: "CREATE TABLE api_release_operations (attempt_id TEXT PRIMARY KEY NOT NULL REFERENCES attempts(id), profile_id TEXT NOT NULL, baseline_json TEXT NOT NULL, checkpoint_hash TEXT NOT NULL, start_by INTEGER NOT NULL, window_ends INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('PREPARED','RUNNING','STOPPED','VERIFIED_SUCCESS')))",
  api_release_steps: "CREATE TABLE api_release_steps (attempt_id TEXT NOT NULL REFERENCES api_release_operations(attempt_id), kind TEXT NOT NULL CHECK(kind IN ('SIGNAL','REMOVE','DISPATCH')), recorded_at INTEGER NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('RECORDED','CONFIRMED','UNKNOWN')), deployment_id TEXT, PRIMARY KEY(attempt_id,kind))",
  api_release_events: "CREATE TABLE api_release_events (attempt_id TEXT NOT NULL REFERENCES api_release_operations(attempt_id), observed_at INTEGER NOT NULL, evidence_hash TEXT NOT NULL, PRIMARY KEY(attempt_id,evidence_hash))",
};
const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
export function hasValidApiJournal(db: DatabaseSync): boolean {
  try {
    return Object.entries(tables).every(([name, sql]) => {
      const row = db.prepare('SELECT sql FROM sqlite_master WHERE type=\'table\' AND name=?').get(name);
      return typeof row?.sql === 'string' && normalize(row.sql) === normalize(sql);
    }) && db.prepare('SELECT version FROM api_release_meta').all().length === 1 &&
      db.prepare('SELECT version FROM api_release_meta').get()?.version === 1 &&
      db.prepare('PRAGMA foreign_key_check').all().length === 0;
  } catch { return false; }
}

/** Extends the SAME journal/approvals/attempts connection; never opens a second DB. */
export class ApiReleaseJournal {
  constructor(private readonly db: DatabaseSync, private readonly coreVersion: number, private readonly assertNoPending: () => void) {}
  available() { return this.coreVersion === 5 && hasValidApiJournal(this.db); }
  /** Explicit, transactional local upgrade only. Never invoked by a read or constructor. */
  enable(confirmation: string): void {
    if (this.coreVersion !== 5 || confirmation !== 'ENABLE_API_JOURNAL_V1') throw Error('API_JOURNAL_UPGRADE_REQUIRED');
    if (this.available()) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'api_release_%'").get() ||
          this.db.prepare("SELECT 1 FROM attempts WHERE state NOT IN ('VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE') LIMIT 1").get())
        throw Error('API_JOURNAL_UPGRADE_BLOCKED');
      for (const sql of Object.values(tables)) this.db.exec(sql);
      this.db.prepare('INSERT INTO api_release_meta VALUES (1)').run();
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_JOURNAL_UPGRADE_BLOCKED'); }
  }
  private require() { if (!this.available()) throw Error('API_JOURNAL_UNAVAILABLE'); }
  prepare(baseline: ApiBaseline, evidenceHash: string, checkpointHash: string, windowEnds: number, now = Date.now()): ApiOperation {
    this.require();
    if (!validApiBaseline(baseline) || !apiDigest(evidenceHash) || !apiDigest(checkpointHash) || !Number.isSafeInteger(now) ||
        !Number.isSafeInteger(windowEnds) || windowEnds <= now || windowEnds > now + 90 * 60_000) throw Error('API_APPROVAL_INVALID');
    const target = approvedWebOnlyTarget(profile.targetId)!;
    const id = randomUUID(), approvalId = randomUUID(), startBy = Math.min(now + 120_000, windowEnds);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.assertNoPending();
      // Includes existing Web operations. Empty queue counts are not authorization.
      const rows = this.db.prepare('SELECT a.id,a.state,p.project_id,p.environment_id,p.api_service_id,p.web_service_id FROM attempts a LEFT JOIN approvals p ON p.id=a.approval_id').all();
      if (rows.some(row => !row.project_id || ((row.project_id === target.projectId || row.environment_id === target.environmentId || row.api_service_id === target.apiServiceId || row.web_service_id === target.webServiceId) &&
          !['VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE'].includes(String(row.state))))) throw Error('API_PENDING_OPERATION');
      this.db.prepare('INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(approvalId, profile.repository, profile.candidate,
        target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, API_ACTION,
        new Date(now).toISOString(), new Date(windowEnds).toISOString(), evidenceHash);
      this.db.prepare('INSERT INTO attempts VALUES (?,?,?,?,?)').run(id, approvalId,
        `${target.id}:${API_ACTION}:${profile.candidate}`, 'PREPARED_NOT_EXECUTED', new Date(now).toISOString());
      const safeBaseline: ApiBaseline = {
        deploymentId: baseline.deploymentId, instanceId: baseline.instanceId, apiSha: baseline.apiSha,
        webDeploymentId: baseline.webDeploymentId, webSha: baseline.webSha, configurationHash: baseline.configurationHash,
        image: baseline.image, ...(consoleProcess(baseline.process) ? {storageObjects:baseline.storageObjects} : {}),
        process: consoleProcess(baseline.process) ? { kind: 'OPERATOR_CONSOLE_V1', instanceId: baseline.instanceId } :
          { pid: baseline.process.pid, startTicks: baseline.process.startTicks,
          executable: baseline.process.executable, cwd: baseline.process.cwd, argv: [...baseline.process.argv] },
      };
      this.db.prepare('INSERT INTO api_release_operations VALUES (?,?,?,?,?,?,?)').run(id, profile.id, JSON.stringify(safeBaseline), checkpointHash, startBy, windowEnds, 'PREPARED');
      this.db.exec('COMMIT'); return this.inspect(id)!;
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_OPERATION_BLOCKED'); }
  }
  inspect(id: string): ApiOperation | null {
    if (!this.available() || !apiUuid(id)) return null;
    const row = this.db.prepare('SELECT o.*,a.approval_id,a.created_at,p.* FROM api_release_operations o JOIN attempts a ON a.id=o.attempt_id JOIN approvals p ON p.id=a.approval_id WHERE o.attempt_id=?').get(id);
    const target = approvedWebOnlyTarget(profile.targetId)!;
    if (!row || row.action !== API_ACTION || row.sha !== profile.candidate || row.profile_id !== profile.id ||
        row.repository !== profile.repository || row.project_id !== target.projectId || row.environment_id !== target.environmentId ||
        row.api_service_id !== target.apiServiceId || row.web_service_id !== target.webServiceId ||
        !apiDigest(row.evidence_hash) || !apiDigest(row.checkpoint_hash)) return null;
    let baseline: ApiBaseline; try { baseline = JSON.parse(String(row.baseline_json)); } catch { return null; }
    if (!validApiBaseline(baseline) || !apiUuid(row.approval_id) || !Number.isSafeInteger(row.start_by) || !Number.isSafeInteger(row.window_ends)) return null;
    const steps = this.db.prepare('SELECT kind,recorded_at,outcome,deployment_id FROM api_release_steps WHERE attempt_id=? ORDER BY recorded_at,kind').all(id);
    if (steps.some(s => !['SIGNAL','REMOVE','DISPATCH'].includes(String(s.kind)) || !['RECORDED','CONFIRMED','UNKNOWN'].includes(String(s.outcome)) ||
        !Number.isSafeInteger(s.recorded_at) || (s.deployment_id !== null && !apiUuid(s.deployment_id)))) return null;
    return { id, approvalId: row.approval_id, profileId: profile.id, candidate: profile.candidate, baseline,
      evidenceHash: String(row.evidence_hash), checkpointHash: String(row.checkpoint_hash), approvedAt: Date.parse(String(row.created_at)),
      startBy: Number(row.start_by), windowEnds: Number(row.window_ends), status: row.status as ApiOperation['status'],
      steps: steps.map(s => ({ kind: s.kind as ApiStep, recordedAt: Number(s.recorded_at), outcome: s.outcome as ApiStepResult, deploymentId: s.deployment_id as string | null })) };
  }
  list(): ApiOperation[] {
    if (!this.available()) return [];
    return this.db.prepare('SELECT attempt_id FROM api_release_operations ORDER BY rowid').all()
      .map(row => this.inspect(String(row.attempt_id))).filter((v): v is ApiOperation => !!v);
  }
  /** The UNIQUE step is committed BEFORE its external effect. No reset/delete/retry API. */
  claim(id: string, step: ApiStep, now = Date.now()): ApiMutationPermit {
    this.require(); this.db.exec('BEGIN IMMEDIATE');
    try {
      const operation = this.inspect(id), previous: ApiStep | null = step === 'SIGNAL' ? null : step === 'REMOVE' ? 'SIGNAL' : 'REMOVE';
      if (!operation || !Number.isSafeInteger(now) || now >= operation.windowEnds ||
          !['PREPARED','RUNNING'].includes(operation.status) || (step === 'SIGNAL' && now >= operation.startBy) ||
          (previous && !operation.steps.some(s => s.kind === previous && s.outcome === 'CONFIRMED')) || operation.steps.some(s => s.kind === step))
        throw Error('API_STEP_BLOCKED');
      this.db.prepare('INSERT INTO api_release_steps VALUES (?,?,?,?,NULL)').run(id, step, now, 'RECORDED');
      this.db.prepare("UPDATE api_release_operations SET status='RUNNING' WHERE attempt_id=?").run(id);
      this.db.prepare("UPDATE attempts SET state='DISPATCH_RECORDED' WHERE id=?").run(id);
      this.db.exec('COMMIT');
      const permit=Object.freeze({kind:'API_MUTATION_PERMIT' as const});permits.set(permit,{used:false,id,step,journal:this});return permit;
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_STEP_BLOCKED'); }
  }
  confirm(id: string, step: ApiStep, deploymentId: string | null = null): void {
    this.require();
    if (!apiUuid(id) || (deploymentId !== null && !apiUuid(deploymentId)) || (step === 'DISPATCH' && !deploymentId)) throw Error('API_RECEIPT_BLOCKED');
    if (this.db.prepare("UPDATE api_release_steps SET outcome='CONFIRMED',deployment_id=? WHERE attempt_id=? AND kind=? AND outcome='RECORDED'").run(deploymentId, id, step).changes !== 1)
      throw Error('API_RECEIPT_BLOCKED');
  }
  stop(id: string): void {
    this.require(); this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.inspect(id)) throw Error('API_OPERATION_MISSING');
      this.db.prepare("UPDATE api_release_steps SET outcome='UNKNOWN' WHERE attempt_id=? AND outcome='RECORDED'").run(id);
      this.db.prepare("UPDATE api_release_operations SET status='STOPPED' WHERE attempt_id=? AND status<>'VERIFIED_SUCCESS'").run(id);
      this.db.prepare("UPDATE attempts SET state='RECONCILIATION_REQUIRED' WHERE id=? AND state<>'VERIFIED_SUCCESS'").run(id);
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_STOP_RECORD_FAILED'); }
  }
  complete(id: string, evidenceHash: string, now = Date.now()): void {
    this.require(); if (!apiDigest(evidenceHash) || !Number.isSafeInteger(now)) throw Error('API_RESULT_BLOCKED');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const operation = this.inspect(id);
      if (!operation || operation.steps.length !== 3 || operation.steps.some(s => s.outcome !== 'CONFIRMED') ||
          !operation.steps.some(s => s.kind === 'DISPATCH' && apiUuid(s.deploymentId))) throw Error('API_RESULT_BLOCKED');
      if (operation.status === 'VERIFIED_SUCCESS') { this.db.exec('COMMIT'); return; }
      this.db.prepare('INSERT INTO api_release_events VALUES (?,?,?)').run(id, now, evidenceHash);
      this.db.prepare("UPDATE api_release_operations SET status='VERIFIED_SUCCESS' WHERE attempt_id=?").run(id);
      this.db.prepare("UPDATE attempts SET state='VERIFIED_SUCCESS' WHERE id=?").run(id);
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_RESULT_BLOCKED'); }
  }
}

/** Same durable terminal proof used by cross-scope Web admission, not a state label alone. */
export function isCompletedApiOperation(db: DatabaseSync, id: string): boolean {
  const operation = new ApiReleaseJournal(db, 5, () => { throw Error('READ_ONLY'); }).inspect(id);
  if (!operation || operation.status !== 'VERIFIED_SUCCESS' || operation.steps.length !== 3 ||
      operation.steps.some(s => s.outcome !== 'CONFIRMED') || !operation.steps.some(s => s.kind === 'DISPATCH' && apiUuid(s.deploymentId))) return false;
  const events = db.prepare('SELECT evidence_hash,observed_at FROM api_release_events WHERE attempt_id=?').all(id);
  return events.length === 1 && apiDigest(events[0]!.evidence_hash) && Number.isSafeInteger(events[0]!.observed_at) &&
    Number(events[0]!.observed_at) >= Math.max(...operation.steps.map(s => s.recordedAt));
}

/** Existing journal only. No constructor, mkdir, schema upgrade or repair. */
export function readApiReleaseOperations(file: string) {
  let db: DatabaseSync | undefined;
  try {
    if (!existsSync(file)) return { status:'NO_JOURNAL',available:false,operations:[] as ApiOperation[] };
    const stat=lstatSync(file); if(!stat.isFile()||stat.isSymbolicLink())throw Error('UNSAFE_JOURNAL');
    db=new DatabaseSync(file,{readOnly:true,timeout:0});db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;');
    if(db.prepare('PRAGMA quick_check').all().some(r=>r.quick_check!=='ok')||db.prepare('PRAGMA user_version').get()?.user_version!==5)throw Error('UNSUPPORTED_JOURNAL');
    const journal=new ApiReleaseJournal(db,5,()=>{throw Error('READ_ONLY')});
    return {status:'AVAILABLE',available:journal.available(),operations:journal.list()};
  }catch{return{status:'UNKNOWN',available:false,operations:[] as ApiOperation[]}}
  finally{db?.close()}
}
