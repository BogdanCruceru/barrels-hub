import { DatabaseSync } from 'node:sqlite';
import { existsSync, lstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { API_ACTION, COMMERCIAL_API_BEGIN as profile, apiDigest, apiUuid, validApiBaseline, managedProcess, nativeProcess, matchesCommercialPendingRetirement, type ApiBaseline } from './api-release-profile';
import type { ApiSupersessionProof } from './api-maintenance-runtime';
import { API_ADMISSION_MS, API_ASSISTED_COMMAND_MS, API_OPERATION_AUTHORIZATION_MS } from './api-maintenance-timing';
import { validColdStopProof } from './api-cold-recovery';
import { catalogApiRelease, type CatalogApiRelease } from './catalog-api-release';

export type ApiStep = 'SIGNAL' | 'REMOVE' | 'DISPATCH';
export type ApiStepResult = 'RECORDED' | 'CONFIRMED' | 'UNKNOWN';
export type CatalogStep = 'RECOVERY' | 'MIGRATE' | 'WEB' | 'WEB_ROLLBACK' | 'RESTORE_SCHEMA' | 'API_ROLLBACK';
export type CatalogStepReceipt = Readonly<{
  step: CatalogStep; claimId: string; receiptHash: string | null;
  checkpointDataDigest?: string; writerFenceId?: string; providerDeploymentId?: string;
}>;
export function catalogDeploymentStep(step: CatalogStep) {
  return step === 'WEB' || step === 'WEB_ROLLBACK' || step === 'API_ROLLBACK';
}
export type ApiMutationPermit = Readonly<{ kind:'API_MUTATION_PERMIT' }>;
const permits=new WeakMap<object,{used:boolean;id:string;step:ApiStep;journal:ApiReleaseJournal;expiresAt:number}>();
export function consumeApiMutationPermit(permit:unknown,operation:ApiOperation,step:ApiStep,operational = false):boolean{
  const p=permit&&typeof permit==='object'?permits.get(permit):undefined;
  if(!p||p.used||p.id!==operation.id||p.step!==step||(operational&&p.journal.catalogLaboratory))return false;
  const stored=p.journal.inspect(p.id);
  if(!stored||stored.status!=='RUNNING'||p.expiresAt<=Date.now()||stored.windowEnds!==operation.windowEnds||stored.evidenceHash!==operation.evidenceHash||
    stored.approvalId!==operation.approvalId||stored.profileId!==operation.profileId||stored.targetId!==operation.targetId||
    stored.manifestDigest!==operation.manifestDigest||stored.candidate!==operation.candidate||stored.checkpointHash!==operation.checkpointHash||
    JSON.stringify(stored.baseline)!==JSON.stringify(operation.baseline)||!stored.steps.some(s=>s.kind===step&&s.outcome==='RECORDED'))return false;
  p.used=true;return true;
}
export type ApiOperation = Readonly<{
  id: string; approvalId: string; profileId: string; candidate: string; baseline: ApiBaseline;
  targetId?: string; manifestDigest?: string; paired?: true; protectedMigration?: true;
  evidenceHash: string; checkpointHash: string; approvedAt: number; startBy: number; windowEnds: number;
  status: 'PREPARED' | 'RUNNING' | 'STOPPED' | 'VERIFIED_SUCCESS';
  administrativeDisposition?:'UNKNOWN_SUPERSEDED';supersededBy?:ApiBaseline;
  steps: readonly Readonly<{ kind: ApiStep; recordedAt: number; outcome: ApiStepResult; deploymentId: string | null }>[];
}>;
const tables = {
  api_release_meta: 'CREATE TABLE api_release_meta (version INTEGER NOT NULL CHECK(version=1))',
  api_release_operations: "CREATE TABLE api_release_operations (attempt_id TEXT PRIMARY KEY NOT NULL REFERENCES attempts(id), profile_id TEXT NOT NULL, baseline_json TEXT NOT NULL, checkpoint_hash TEXT NOT NULL, start_by INTEGER NOT NULL, window_ends INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('PREPARED','RUNNING','STOPPED','VERIFIED_SUCCESS')))",
  api_release_steps: "CREATE TABLE api_release_steps (attempt_id TEXT NOT NULL REFERENCES api_release_operations(attempt_id), kind TEXT NOT NULL CHECK(kind IN ('SIGNAL','REMOVE','DISPATCH')), recorded_at INTEGER NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('RECORDED','CONFIRMED','UNKNOWN')), deployment_id TEXT, PRIMARY KEY(attempt_id,kind))",
  api_release_events: "CREATE TABLE api_release_events (attempt_id TEXT NOT NULL REFERENCES api_release_operations(attempt_id), observed_at INTEGER NOT NULL, evidence_hash TEXT NOT NULL, PRIMARY KEY(attempt_id,evidence_hash))",
};
const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
const catalogStepsSql = "CREATE TABLE api_catalog_steps (attempt_id TEXT NOT NULL REFERENCES api_release_operations(attempt_id), step TEXT NOT NULL CHECK(step IN ('RECOVERY','MIGRATE','WEB','WEB_ROLLBACK','RESTORE_SCHEMA','API_ROLLBACK')), claim_id TEXT NOT NULL UNIQUE, receipt_hash TEXT, checkpoint_data_digest TEXT, writer_fence_id TEXT, provider_deployment_id TEXT UNIQUE, PRIMARY KEY(attempt_id,step))";
const priorCatalogStepsSql = catalogStepsSql.replace(', writer_fence_id TEXT, provider_deployment_id TEXT UNIQUE', '');
const supersessionSql="CREATE TABLE api_release_supersessions (previous_attempt_id TEXT PRIMARY KEY NOT NULL REFERENCES api_release_operations(attempt_id), disposition TEXT NOT NULL CHECK(disposition='UNKNOWN_SUPERSEDED'), proof_json TEXT NOT NULL, approved_at INTEGER NOT NULL)";
function supersession(db:DatabaseSync,operation:ApiOperation):ApiSupersessionProof|null{
  const table=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='api_release_supersessions'").get();
  if(!table)return null;
  if(typeof table.sql!=='string'||normalize(table.sql)!==normalize(supersessionSql))throw Error('API_SUPERSESSION_UNVERIFIED');
  const row=db.prepare('SELECT * FROM api_release_supersessions WHERE previous_attempt_id=?').get(operation.id);
  if(!row)return null;
  const p=JSON.parse(String(row.proof_json)) as ApiSupersessionProof;
  if(row.disposition!=='UNKNOWN_SUPERSEDED'||operation.status!=='STOPPED'||operation.steps.length!==1||operation.steps[0]?.kind!=='SIGNAL'||
    operation.steps[0].outcome!=='UNKNOWN'||db.prepare('SELECT state FROM attempts WHERE id=?').get(operation.id)?.state!=='RECONCILIATION_REQUIRED'||
    p.previousId!==operation.id||p.previousEvidenceHash!==operation.evidenceHash||!apiDigest(p.evidenceHash)||
    !apiDigest(p.checkpointHash)||!validApiBaseline(p.nextBaseline)||!nativeProcess(p.nextBaseline.process)||p.nextBaseline.storageObjects!==0||
    p.nextBaseline.deploymentId===operation.baseline.deploymentId||p.nextBaseline.instanceId===operation.baseline.instanceId||p.unusedBusiness!==true||
    !((p.oldExited===true&&p.oldColdStop===undefined)||(p.oldExited===undefined&&validColdStopProof(p.oldColdStop,operation,p.nextBaseline,Number(row.approved_at))))||
    !Number.isSafeInteger(p.observedAt)||!Number.isSafeInteger(row.approved_at)||p.observedAt<operation.startBy+API_ASSISTED_COMMAND_MS||
    Number(row.approved_at)<p.observedAt||Number(row.approved_at)>p.observedAt+30000)throw Error('API_SUPERSESSION_UNVERIFIED');
  return p;
}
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
  constructor(private readonly db: DatabaseSync, private readonly coreVersion: number,
    private readonly assertNoPending: (exceptId?: string, targetId?: string) => void, readonly catalogLaboratory = false) {}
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
  prepare(baseline: ApiBaseline, evidenceHash: string, checkpointHash: string, windowEnds: number, now = Date.now(),
    offer?: CatalogApiRelease): ApiOperation {
    this.require();
    const catalog = offer && this.catalogLaboratory ? catalogApiRelease(offer.manifest) : null;
    if (offer && (!catalog || catalog.manifestDigest !== offer.manifestDigest || !nativeProcess(baseline.process))) throw Error('API_CATALOG_LAB_REQUIRED');
    const release = catalog ?? profile;
    if (!validApiBaseline(baseline, release) || !apiDigest(evidenceHash) || !apiDigest(checkpointHash) || !Number.isSafeInteger(now) ||
        (catalog ? windowEnds !== 0 : !Number.isSafeInteger(windowEnds) || windowEnds <= now || windowEnds > now + API_OPERATION_AUTHORIZATION_MS))
      throw Error('API_APPROVAL_INVALID');
    const target = approvedWebOnlyTarget(release.targetId)!;
    const id = randomUUID(), approvalId = randomUUID();
    const startBy = nativeProcess(baseline.process) ? windowEnds : Math.min(now + API_ADMISSION_MS, windowEnds);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const recovered=this.list().find(op=>op.administrativeDisposition==='UNKNOWN_SUPERSEDED'&&JSON.stringify(op.supersededBy)===JSON.stringify(baseline));
      this.assertNoPending(recovered?.id, target.id);
      // Includes existing Web operations. Empty queue counts are not authorization.
      const rows = this.db.prepare('SELECT a.id,a.state,p.project_id,p.environment_id,p.api_service_id,p.web_service_id FROM attempts a LEFT JOIN approvals p ON p.id=a.approval_id').all();
      if (rows.some(row => row.id!==recovered?.id&&(!row.project_id || ((row.project_id === target.projectId || row.environment_id === target.environmentId || row.api_service_id === target.apiServiceId || row.web_service_id === target.webServiceId) &&
          !['VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE'].includes(String(row.state)))))) throw Error('API_PENDING_OPERATION');
      this.db.prepare('INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(approvalId, release.repository, release.candidate,
        target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, API_ACTION,
        new Date(now).toISOString(), new Date(catalog ? now : windowEnds).toISOString(), evidenceHash);
      this.db.prepare('INSERT INTO attempts VALUES (?,?,?,?,?)').run(id, approvalId,
        `${target.id}:${API_ACTION}:${release.candidate}${nativeProcess(baseline.process)?':generation:'+baseline.deploymentId:''}`, 'PREPARED_NOT_EXECUTED', new Date(now).toISOString());
      const safeBaseline: ApiBaseline = {
        deploymentId: baseline.deploymentId, instanceId: baseline.instanceId, apiSha: baseline.apiSha,
        webDeploymentId: baseline.webDeploymentId, webSha: baseline.webSha, configurationHash: baseline.configurationHash,
        image: baseline.image, ...(managedProcess(baseline.process) ? {storageObjects:baseline.storageObjects} : {}),
        process: managedProcess(baseline.process) ? { kind: baseline.process.kind, instanceId: baseline.instanceId } :
          { pid: baseline.process.pid, startTicks: baseline.process.startTicks,
          executable: baseline.process.executable, cwd: baseline.process.cwd, argv: [...baseline.process.argv] },
      };
      if (catalog?.installOrder.length === 2 || catalog?.protectedMigration) {
        const definition = this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='api_catalog_steps'").get();
        if (!definition) this.db.exec(catalogStepsSql);
        else if (definition.sql !== catalogStepsSql) throw Error('API_CATALOG_JOURNAL_UNVERIFIED');
      }
      const payload = catalog ? { baseline: safeBaseline, manifest: catalog.manifest, digest: catalog.manifestDigest } : safeBaseline;
      this.db.prepare('INSERT INTO api_release_operations VALUES (?,?,?,?,?,?,?)').run(id, release.id, JSON.stringify(payload), checkpointHash, startBy, windowEnds, 'PREPARED');
      this.db.exec('COMMIT'); return this.inspect(id)!;
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_OPERATION_BLOCKED'); }
  }
  inspect(id: string): ApiOperation | null {
    if (!this.available() || !apiUuid(id)) return null;
    const row = this.db.prepare('SELECT o.*,a.approval_id,a.created_at,p.* FROM api_release_operations o JOIN attempts a ON a.id=o.attempt_id JOIN approvals p ON p.id=a.approval_id WHERE o.attempt_id=?').get(id);
    if (!row) return null;
    let payload;
    try { payload = JSON.parse(String(row.baseline_json)); } catch { return null; }
    const dynamic = row.profile_id === 'catalog-api-v2';
    const catalog = dynamic && this.catalogLaboratory ? catalogApiRelease(payload?.manifest) : null;
    if (dynamic && (!catalog || catalog.manifestDigest !== payload?.digest || row.start_by !== 0 || row.window_ends !== 0)) return null;
    const release = catalog ?? profile;
    const target = approvedWebOnlyTarget(release.targetId)!;
    if (row.action !== API_ACTION || row.sha !== release.candidate || row.profile_id !== release.id ||
        row.repository !== release.repository || row.project_id !== target.projectId || row.environment_id !== target.environmentId ||
        row.api_service_id !== target.apiServiceId || row.web_service_id !== target.webServiceId ||
        !apiDigest(row.evidence_hash) || !apiDigest(row.checkpoint_hash)) return null;
    const baseline: ApiBaseline = catalog ? payload.baseline : payload;
    if (!validApiBaseline(baseline, release) || (catalog && !nativeProcess(baseline.process)) ||
        !apiUuid(row.approval_id) || !Number.isSafeInteger(row.start_by) || !Number.isSafeInteger(row.window_ends)) return null;
    const steps = this.db.prepare('SELECT kind,recorded_at,outcome,deployment_id FROM api_release_steps WHERE attempt_id=? ORDER BY recorded_at,kind').all(id);
    if (steps.some(s => !['SIGNAL','REMOVE','DISPATCH'].includes(String(s.kind)) || !['RECORDED','CONFIRMED','UNKNOWN'].includes(String(s.outcome)) ||
        !Number.isSafeInteger(s.recorded_at) || (s.deployment_id !== null && !apiUuid(s.deployment_id)))) return null;
    return { id, approvalId: row.approval_id, profileId: release.id, candidate: release.candidate, baseline,
      ...(catalog ? { targetId: catalog.targetId, manifestDigest: catalog.manifestDigest } : {}),
      ...(catalog?.installOrder.length === 2 ? { paired: true as const } : {}),
      ...(catalog?.protectedMigration ? { protectedMigration: true as const } : {}),
      evidenceHash: String(row.evidence_hash), checkpointHash: String(row.checkpoint_hash), approvedAt: Date.parse(String(row.created_at)),
      startBy: Number(row.start_by), windowEnds: Number(row.window_ends), status: row.status as ApiOperation['status'],
      steps: steps.map(s => ({ kind: s.kind as ApiStep, recordedAt: Number(s.recorded_at), outcome: s.outcome as ApiStepResult, deploymentId: s.deployment_id as string | null })) };
  }
  catalogSteps(id: string): CatalogStepReceipt[] {
    const operation = this.inspect(id);
    const sql = this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='api_catalog_steps'").get()?.sql;
    const legacy = sql === priorCatalogStepsSql;
    if (!this.catalogLaboratory || (!operation?.paired && !operation?.protectedMigration) || (!legacy && sql !== catalogStepsSql))
      throw Error('API_CATALOG_JOURNAL_UNVERIFIED');
    const additional = legacy ? 'NULL AS writer_fence_id, NULL AS provider_deployment_id' : 'writer_fence_id, provider_deployment_id';
    const rows = this.db.prepare('SELECT step,claim_id,receipt_hash,checkpoint_data_digest,' + additional + ' FROM api_catalog_steps WHERE attempt_id=?').all(id);
    for (const row of rows) {
      const completed = row.receipt_hash !== null;
      const checkpoint = row.step === 'RECOVERY' && completed;
      const fencePhase = checkpoint || row.step === 'RESTORE_SCHEMA';
      const deployment = catalogDeploymentStep(row.step as CatalogStep);
      if (!apiUuid(row.claim_id) || (completed && !apiDigest(row.receipt_hash)) ||
          (checkpoint ? !apiDigest(row.checkpoint_data_digest) : row.checkpoint_data_digest !== null) ||
          (row.writer_fence_id === null ? !legacy && fencePhase && completed :
            !fencePhase || !apiUuid(row.writer_fence_id)) ||
          (row.provider_deployment_id === null ? !legacy && deployment && completed :
            !deployment || !apiUuid(row.provider_deployment_id))) throw Error('API_CATALOG_JOURNAL_UNVERIFIED');
    }
    return rows.map(row => ({ step: row.step as CatalogStep, claimId: row.claim_id as string, receiptHash: row.receipt_hash as string | null,
      ...(typeof row.checkpoint_data_digest === 'string' ? { checkpointDataDigest: row.checkpoint_data_digest } : {}),
      ...(typeof row.writer_fence_id === 'string' ? { writerFenceId: row.writer_fence_id } : {}),
      ...(typeof row.provider_deployment_id === 'string' ? { providerDeploymentId: row.provider_deployment_id } : {}) }));
  }
  supportsCatalogStepClaims(): boolean {
    return this.catalogLaboratory &&
      this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='api_catalog_steps'").get()?.sql === catalogStepsSql;
  }
  claimCatalogStep(id: string, step: CatalogStep): CatalogStepReceipt | null {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const operation = this.inspect(id);
      const rows = this.catalogSteps(id);
      const done = (kind: CatalogStep) => rows.some(row => row.step === kind && row.receiptHash);
      const existing = rows.some(row => row.step === step);
      if (!this.supportsCatalogStepClaims()) throw Error('API_CATALOG_JOURNAL_UNVERIFIED');
      const applied = operation?.status === 'VERIFIED_SUCCESS' && done('RECOVERY');
      const webCleared = !operation?.paired || done('WEB_ROLLBACK');
      const allowed = step === 'RECOVERY' ? operation?.targetId === 'development-test'
        ? operation.status === 'RUNNING' && operation.steps.length === 1 &&
          operation.steps[0]?.kind === 'REMOVE' && operation.steps[0].outcome === 'CONFIRMED'
        : operation?.status === 'PREPARED' && !operation.steps.length :
        step === 'MIGRATE' ? operation?.protectedMigration && operation.status === 'RUNNING' && done('RECOVERY') &&
          operation.steps.length === 1 && operation.steps[0]?.kind === 'REMOVE' && operation.steps[0].outcome === 'CONFIRMED' :
        step === 'WEB' ? applied && operation?.paired :
        step === 'WEB_ROLLBACK' ? applied && operation?.paired && done('WEB') :
        step === 'RESTORE_SCHEMA' ? applied && webCleared && operation?.protectedMigration && done('MIGRATE') :
        applied && webCleared && (!operation?.protectedMigration || done('RESTORE_SCHEMA'));
      if (existing || !allowed) { this.db.exec('ROLLBACK'); return null; }
      const claimId = randomUUID();
      this.db.prepare('INSERT INTO api_catalog_steps (attempt_id,step,claim_id) VALUES (?,?,?)').run(id, step, claimId);
      if (step === 'WEB_ROLLBACK' || step === 'RESTORE_SCHEMA')
        this.db.prepare("UPDATE attempts SET state='DISPATCH_RECORDED' WHERE id=?").run(id);
      this.db.exec('COMMIT');
      return { step, claimId, receiptHash: null };
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_CATALOG_STEP_BLOCKED'); }
  }
  /** Save the provider's acceptance before waiting for deployment or authenticated smoke. */
  recordCatalogDeployment(id: string, step: CatalogStep, claimId: string, deploymentId: string): void {
    if (!catalogDeploymentStep(step) || !apiUuid(deploymentId)) throw Error('API_CATALOG_DEPLOYMENT_UNVERIFIED');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.catalogSteps(id).find(item => item.step === step && item.claimId === claimId);
      if (!row || (row.providerDeploymentId && row.providerDeploymentId !== deploymentId) ||
          this.catalogSteps(id).some(item => item.step !== step && item.providerDeploymentId === deploymentId))
        throw Error('API_CATALOG_DEPLOYMENT_UNVERIFIED');
      const operation = this.inspect(id)!;
      if ([operation.baseline.deploymentId, operation.baseline.webDeploymentId].includes(deploymentId) ||
          operation.steps.some(item => item.deploymentId === deploymentId))
        throw Error('API_CATALOG_DEPLOYMENT_UNVERIFIED');
      if (!row.providerDeploymentId) this.db.prepare(
        'UPDATE api_catalog_steps SET provider_deployment_id=? WHERE attempt_id=? AND step=? AND claim_id=?')
        .run(deploymentId, id, step, claimId);
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_CATALOG_DEPLOYMENT_UNVERIFIED'); }
  }
  recordCatalogRestoreFence(id: string, claimId: string, writerFenceId: string): void {
    if (!apiUuid(writerFenceId)) throw Error('API_CATALOG_RESTORE_FENCE_UNVERIFIED');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.catalogSteps(id).find(item => item.step === 'RESTORE_SCHEMA' && item.claimId === claimId);
      if (!row || (row.writerFenceId && row.writerFenceId !== writerFenceId)) throw Error('API_CATALOG_RESTORE_FENCE_UNVERIFIED');
      if (!row.writerFenceId) this.db.prepare(
        'UPDATE api_catalog_steps SET writer_fence_id=? WHERE attempt_id=? AND step=? AND claim_id=?')
        .run(writerFenceId, id, 'RESTORE_SCHEMA', claimId);
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_CATALOG_RESTORE_FENCE_UNVERIFIED'); }
  }
  verifyCatalogStep(id: string, step: CatalogStep, claimId: string, receiptHash: string,
    checkpoint?: Readonly<{ dataDigest: string; writerFenceId: string }>): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.catalogSteps(id).find(item => item.step === step && item.claimId === claimId);
      if (!row || !apiDigest(receiptHash) ||
          (step === 'RECOVERY' ? !apiDigest(checkpoint?.dataDigest) || !apiUuid(checkpoint?.writerFenceId) : checkpoint !== undefined) ||
          (catalogDeploymentStep(step) && !row.providerDeploymentId) ||
          (step === 'RESTORE_SCHEMA' && !row.writerFenceId) ||
          (row.receiptHash && (row.receiptHash !== receiptHash || step === 'RECOVERY' &&
            (row.checkpointDataDigest !== checkpoint?.dataDigest || row.writerFenceId !== checkpoint?.writerFenceId))))
        throw Error('API_CATALOG_RECEIPT_BLOCKED');
      if (!row.receiptHash) {
        this.db.prepare('UPDATE api_catalog_steps SET receipt_hash=?, checkpoint_data_digest=?, writer_fence_id=? WHERE attempt_id=? AND step=? AND claim_id=?')
          .run(receiptHash, checkpoint?.dataDigest ?? null, checkpoint?.writerFenceId ?? row.writerFenceId ?? null, id, step, claimId);
        if (step === 'WEB' || step === 'API_ROLLBACK') {
          this.db.prepare("UPDATE attempts SET state=? WHERE id=?")
            .run(step === 'WEB' ? 'VERIFIED_SUCCESS' : 'RECONCILED_SUCCESS', id);
        }
      }
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_CATALOG_RECEIPT_BLOCKED'); }
  }
  list(): ApiOperation[] {
    if (!this.available()) return [];
    return this.db.prepare('SELECT attempt_id FROM api_release_operations ORDER BY rowid').all()
      .map(row => this.inspect(String(row.attempt_id))).filter((v): v is ApiOperation => !!v).map(op=>{
        const recovered=supersession(this.db,op);return recovered?{...op,administrativeDisposition:'UNKNOWN_SUPERSEDED' as const,supersededBy:recovered.nextBaseline}:op;
      });
  }
  /** Append only. The original state, claims, approval and uncertainty are preserved. */
  supersedeUnknown(proof:ApiSupersessionProof,consent:string,now=Date.now()):void{
    this.require();
    if(consent!=='SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE'||!Number.isSafeInteger(now)||proof.observedAt>now||proof.observedAt+30000<=now)throw Error('API_SUPERSESSION_BLOCKED');
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const operation=this.inspect(proof.previousId);if(!operation)throw Error('API_OPERATION_MISSING');
      if(supersession(this.db,operation))throw Error('API_SUPERSESSION_DUPLICATE');
      this.assertNoPending(operation.id);
      if(!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='api_release_supersessions'").get())this.db.exec(supersessionSql);
      this.db.prepare('INSERT INTO api_release_supersessions VALUES (?,?,?,?)').run(operation.id,'UNKNOWN_SUPERSEDED',JSON.stringify(proof),now);
      if(!supersession(this.db,operation))throw Error('API_SUPERSESSION_UNVERIFIED');
      this.db.exec('COMMIT');
    }catch{try{this.db.exec('ROLLBACK')}catch{}throw Error('API_SUPERSESSION_BLOCKED')}
  }
  /** The UNIQUE step is committed BEFORE its external effect. No reset/delete/retry API. */
  claim(id: string, step: ApiStep, now = Date.now()): ApiMutationPermit {
    this.require(); this.db.exec('BEGIN IMMEDIATE');
    try {
      const operation = this.inspect(id),native=!!operation&&nativeProcess(operation.baseline.process);
      const previous: ApiStep | null = step === 'SIGNAL' ? null : step === 'REMOVE' ? (native?null:'SIGNAL') : 'REMOVE';
      if (!operation || !Number.isSafeInteger(now) || (!operation.manifestDigest && now >= operation.windowEnds) ||
          !['PREPARED','RUNNING'].includes(operation.status) || (native&&step==='SIGNAL') ||
          ((operation.paired || operation.protectedMigration) && (step !== 'REMOVE' || operation.targetId !== 'development-test') &&
            !this.catalogSteps(id).some(row =>
            row.step === 'RECOVERY' && row.receiptHash && apiUuid(row.writerFenceId))) ||
          (operation.protectedMigration && step === 'DISPATCH' && !this.catalogSteps(id).some(row=>row.step==='MIGRATE'&&row.receiptHash)) ||
          (!operation.manifestDigest && (step === 'SIGNAL'||native&&step==='REMOVE') && now >= operation.startBy) ||
          (previous && !operation.steps.some(s => s.kind === previous && s.outcome === 'CONFIRMED')) || operation.steps.some(s => s.kind === step))
        throw Error('API_STEP_BLOCKED');
      this.db.prepare('INSERT INTO api_release_steps VALUES (?,?,?,?,NULL)').run(id, step, now, 'RECORDED');
      this.db.prepare("UPDATE api_release_operations SET status='RUNNING' WHERE attempt_id=?").run(id);
      this.db.prepare("UPDATE attempts SET state='DISPATCH_RECORDED' WHERE id=?").run(id);
      this.db.exec('COMMIT');
      return this.permit(id, step, operation.manifestDigest ? Infinity : operation.windowEnds);
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_STEP_BLOCKED'); }
  }
  private permit(id: string, step: ApiStep, expiresAt: number): ApiMutationPermit {
    const permit = Object.freeze({ kind: 'API_MUTATION_PERMIT' as const });
    permits.set(permit, { used: false, id, step, journal: this, expiresAt });
    return permit;
  }
  /** Fresh dispatch-only consent after independent drain/exit verification. Never reclaims Stop. */
  claimNativeContinuation(id: string, expiresAt: number, evidenceHash: string, now = Date.now(),
    proof: 'PROCESS_EXITED'|'PROVIDER_REMOVED' = 'PROCESS_EXITED'): ApiMutationPermit {
    this.require();
    if (!apiDigest(evidenceHash) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) ||
        expiresAt <= now || expiresAt > now + API_OPERATION_AUTHORIZATION_MS) throw Error('API_STEP_BLOCKED');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const operation = this.inspect(id);
      if (!operation || operation.manifestDigest || !nativeProcess(operation.baseline.process) || !['STOPPED','RUNNING'].includes(operation.status) ||
          operation.steps.length !== 1 || operation.steps[0]?.kind !== 'REMOVE' ||
          (proof==='PROVIDER_REMOVED'&&!matchesCommercialPendingRetirement(operation))) throw Error('API_STEP_BLOCKED');
      this.assertNoPending(id);
      const target = approvedWebOnlyTarget(profile.targetId)!;
      this.db.prepare('INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(), profile.repository, profile.candidate,
        target.projectId, target.environmentId, target.apiServiceId, target.webServiceId,
        `API_NATIVE_DISPATCH_CONTINUATION:${id}:${operation.steps[0].outcome}:${proof}`,
        new Date(now).toISOString(), new Date(expiresAt).toISOString(), evidenceHash);
      this.db.prepare("UPDATE api_release_steps SET outcome='CONFIRMED' WHERE attempt_id=? AND kind='REMOVE'").run(id);
      this.db.prepare('INSERT INTO api_release_steps VALUES (?,?,?,?,NULL)').run(id, 'DISPATCH', now, 'RECORDED');
      this.db.prepare("UPDATE api_release_operations SET status='RUNNING' WHERE attempt_id=?").run(id);
      this.db.prepare("UPDATE attempts SET state='DISPATCH_RECORDED' WHERE id=?").run(id);
      this.db.exec('COMMIT');
      return this.permit(id, 'DISPATCH', expiresAt);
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
      if (!operation || operation.steps.length !== (nativeProcess(operation.baseline.process)?2:3) || operation.steps.some(s => s.outcome !== 'CONFIRMED') ||
          (nativeProcess(operation.baseline.process)&&!operation.steps.some(s=>s.kind==='REMOVE'))||
          !operation.steps.some(s => s.kind === 'DISPATCH' && apiUuid(s.deploymentId))) throw Error('API_RESULT_BLOCKED');
      if (operation.status === 'VERIFIED_SUCCESS') { this.db.exec('COMMIT'); return; }
      this.db.prepare('INSERT INTO api_release_events VALUES (?,?,?)').run(id, now, evidenceHash);
      this.db.prepare("UPDATE api_release_operations SET status='VERIFIED_SUCCESS' WHERE attempt_id=?").run(id);
      if (!operation.paired) this.db.prepare("UPDATE attempts SET state='VERIFIED_SUCCESS' WHERE id=?").run(id);
      this.db.exec('COMMIT');
    } catch { try { this.db.exec('ROLLBACK'); } catch {} throw Error('API_RESULT_BLOCKED'); }
  }
}

/** Same durable terminal proof used by cross-scope Web admission, not a state label alone. */
export function isCompletedApiOperation(db: DatabaseSync, id: string): boolean {
  const operation = new ApiReleaseJournal(db, 5, () => { throw Error('READ_ONLY'); }).inspect(id);
  if (!operation || operation.status !== 'VERIFIED_SUCCESS' || operation.steps.length !== (nativeProcess(operation.baseline.process)?2:3) ||
      (nativeProcess(operation.baseline.process)&&!operation.steps.some(s=>s.kind==='REMOVE'))||
      operation.steps.some(s => s.outcome !== 'CONFIRMED') || !operation.steps.some(s => s.kind === 'DISPATCH' && apiUuid(s.deploymentId))) return false;
  const events = db.prepare('SELECT evidence_hash,observed_at FROM api_release_events WHERE attempt_id=?').all(id);
  return events.length === 1 && apiDigest(events[0]!.evidence_hash) && Number.isSafeInteger(events[0]!.observed_at) &&
    Number(events[0]!.observed_at) >= Math.max(...operation.steps.map(s => s.recordedAt));
}
export function isSupersededApiOperation(db:DatabaseSync,id:string):boolean{
  const operation=new ApiReleaseJournal(db,5,()=>{throw Error('READ_ONLY')}).inspect(id);
  return !!operation&&!!supersession(db,operation);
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
