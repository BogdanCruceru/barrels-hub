import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { ApiReleaseJournal, hasValidApiJournal, isCompletedApiOperation, isSupersededApiOperation, readApiReleaseOperations } from './api-release-journal';
import { API_ACTION } from './api-release-profile';
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, existsSync, accessSync, constants, realpathSync } from "node:fs";
import { basename, dirname, join, parse, resolve } from "node:path";
import { tmpdir } from "node:os";
import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { consumeDevtestReconciliationReview } from "./devtest-execution-coordinator";
import type { DevtestWebSupersession } from "./devtest-web-supersession";

const target = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
const clientTarget = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "client-production")!;
const commercialTarget = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "commercial")!;
const clientWebAction = "PREPARE_CLIENT_WEB_ONLY";
const devtestWebAction = "PREPARE_DEVTEST_WEB_ONLY";
const sharedWebAction = "EXECUTE_WEB_ONLY";
// Appended to the existing approvals table; the operation id preserves the
// link to the original approval without replacing any journal history.
const renewalAction = (intentId: string) => `REAUTHORIZE_WEB_ONLY:${intentId}`;
const shaPattern = /^[a-f0-9]{40}$/;
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const iso = (n: number) => new Date(n).toISOString();
export type WebBaseline = { apiSha: string; apiDeploymentId: string; webSha: string; webDeploymentId: string };
export type DevtestWebConfirmation = Readonly<{ id: string; offerKey: string; sha: string; evidenceHash: string; confirmedAt: string }>;
// Preserve existing offer keys. The two new prefixes cannot be DevTest selections.
function confirmationMatchesTarget(offerKey: string, targetId: string) {
  const prefix = offerKey.split(":", 1)[0];
  return targetId === "development-test" ? prefix !== "commercial" && prefix !== "client-production" : prefix === targetId;
}
const confirmationKey = /^[a-z0-9][a-z0-9-]{0,80}(?::[a-z0-9][a-z0-9-]{0,80})?$/;
type WebReconciliation = Omit<NonNullable<ReturnType<typeof consumeDevtestReconciliationReview>>, "isCurrent">;
const catalogLaboratoryMode = Symbol("catalog-laboratory");
const catalogLaboratoryApplicationId = 0x42484c42;
const validBaseline = (b: WebBaseline) => !!b && shaPattern.test(b.apiSha) && shaPattern.test(b.webSha) && uuidPattern.test(b.apiDeploymentId) && uuidPattern.test(b.webDeploymentId) && b.apiDeploymentId !== b.webDeploymentId;

const supersessionSql = "CREATE TABLE devtest_web_supersessions (attempt_id TEXT PRIMARY KEY NOT NULL REFERENCES attempts(id), disposition TEXT NOT NULL CHECK(disposition='UNKNOWN_SUPERSEDED'), proof_json TEXT NOT NULL, approved_at TEXT NOT NULL)";
const devtestScope = [target.projectId, target.environmentId, target.apiServiceId, target.webServiceId];
const canonicalDate = (value: string) => Number.isFinite(Date.parse(value)) && iso(Date.parse(value)) === value;

function hasDevtestWebSupersessions(db: DatabaseSync) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='devtest_web_supersessions'").get();
  if (!table) return false;
  if (table.sql !== supersessionSql || db.prepare("PRAGMA foreign_key_check(devtest_web_supersessions)").get())
    throw Error("DEVTEST_WEB_SUPERSESSION_UNVERIFIED");
  return true;
}

function readDevtestWebSupersession(db: DatabaseSync, id: string): DevtestWebSupersession | null {
  if (!hasDevtestWebSupersessions(db)) return null;
  const receipt = db.prepare("SELECT * FROM devtest_web_supersessions WHERE attempt_id=?").get(id);
  if (!receipt) return null;
  const proof = JSON.parse(String(receipt.proof_json)) as DevtestWebSupersession;
  const baseline = proof?.baseline, approvedAt = String(receipt.approved_at);
  if (receipt.disposition !== "UNKNOWN_SUPERSEDED" || proof?.operationId !== id ||
      proof.source !== "RAILWAY_PROJECT_TOKEN" || proof.historyCoverage !== "ORDERED_PREFIX" ||
      proof.staged !== "EMPTY" || proof.deploymentsSettled !== true || !validBaseline(baseline) ||
      !uuidPattern.test(id) || !shaPattern.test(proof.candidateSha) || proof.candidateSha === baseline.webSha ||
      ![proof.webCreatedAt, proof.dispatchAt, proof.observedAt, approvedAt].every(canonicalDate) ||
      !(proof.webCreatedAt < proof.dispatchAt && proof.dispatchAt <= proof.observedAt &&
        proof.observedAt <= approvedAt && approvedAt <= iso(Date.now())))
    throw Error("DEVTEST_WEB_SUPERSESSION_UNVERIFIED");

  const original = db.prepare(`
    SELECT a.id FROM attempts a JOIN approvals p ON p.id=a.approval_id
    JOIN web_dispatches d ON d.attempt_id=a.id JOIN web_baselines b ON b.attempt_id=a.id
    WHERE a.id=? AND a.state='RECONCILIATION_REQUIRED' AND p.repository='BogdanCruceru/barrels-hub'
      AND p.action=? AND p.sha=? AND p.project_id=? AND p.environment_id=? AND p.api_service_id=? AND p.web_service_id=?
      AND d.dispatch_at=? AND d.provider_deployment_id IS NULL
      AND b.api_sha=? AND b.api_deployment_id=? AND b.web_sha=? AND b.web_deployment_id=?
  `).get(id, sharedWebAction, proof.candidateSha, ...devtestScope, proof.dispatchAt,
    baseline.apiSha, baseline.apiDeploymentId, baseline.webSha, baseline.webDeploymentId);
  if (!original) throw Error("DEVTEST_WEB_SUPERSESSION_UNVERIFIED");
  return proof;
}

/** Local operator declarations only: never supplies release authority. */
export class DevtestApprovalStore {
  private db: DatabaseSync;
  private version: 1 | 2 | 3 | 4 | 5 = 1;
  private readonly laboratory: boolean;
  static openCatalogLaboratory(path = ":memory:") {
    if (path !== ":memory:") {
      const directory = dirname(path);
      if (resolve(path) !== path || basename(path) !== "catalog-lab.sqlite" ||
        !/^barrels-catalog-lab-[A-Za-z0-9]+$/.test(basename(directory)) ||
        realpathSync(dirname(directory)) !== realpathSync(tmpdir()) ||
        !lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink()) throw Error("LAB_JOURNAL_PATH_INVALID");
      try {
        const info = lstatSync(path);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw Error("LAB_JOURNAL_PATH_INVALID");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    return new DevtestApprovalStore(path, { newVersion: 5, laboratory: catalogLaboratoryMode });
  }
  apiOnly() {
    return new ApiReleaseJournal(this.db, this.version,
      (exceptId, targetId = 'commercial') => this.assertNoPendingWeb(targetId, exceptId), this.laboratory);
  }
  /** Any unresolved DevTest Web-affecting intent blocks another candidate or scope. */
  private assertNoPendingDevtestWeb() {
    const query = this.version === 4 ? "SELECT attempts.id FROM attempts LEFT JOIN approvals ON approvals.id=attempts.approval_id WHERE approvals.id IS NULL OR ((approvals.project_id=? OR approvals.environment_id=? OR approvals.web_service_id=?) AND (attempts.state NOT IN ('RECONCILED_SUCCESS','RECONCILED_FAILURE') OR NOT EXISTS (SELECT 1 FROM web_reconciliation_events e JOIN web_dispatches d ON d.attempt_id=e.attempt_id WHERE e.attempt_id=attempts.id AND e.outcome=attempts.state AND e.provider_deployment_id IS NOT NULL AND e.provider_deployment_id=d.provider_deployment_id AND length(e.evidence_hash)=64 AND e.evidence_hash NOT GLOB '*[^0-9a-f]*' AND e.observed_at>=d.dispatch_at AND (SELECT COUNT(*) FROM web_reconciliation_events x WHERE x.attempt_id=attempts.id AND x.outcome IN ('RECONCILED_SUCCESS','RECONCILED_FAILURE'))=1))) LIMIT 1" : "SELECT attempts.id FROM attempts LEFT JOIN approvals ON approvals.id=attempts.approval_id WHERE approvals.id IS NULL OR approvals.project_id=? OR approvals.environment_id=? OR approvals.web_service_id=? LIMIT 1";
    const pending = this.db.prepare(query).get(target.projectId, target.environmentId, target.webServiceId);
    if (pending) throw Error("INTENT_BLOCKED");
  }
  constructor(path: string, options?: { newVersion?: 4 | 5; laboratory?: typeof catalogLaboratoryMode }) {
    this.laboratory = options?.laboratory === catalogLaboratoryMode;
    const existed = path !== ":memory:" && existsSync(path);
    this.db = new DatabaseSync(path, { timeout: 0 });
    try {
      // Inspect existing mode without converting an existing journal in place.
      if (this.db.prepare("PRAGMA journal_mode").get()?.journal_mode !== (this.laboratory && path === ":memory:" ? "memory" : "delete")) throw Error("STORE_MODE_INVALID");
      const applicationId = this.db.prepare("PRAGMA application_id").get()?.application_id;
      if (applicationId !== (this.laboratory && existed ? catalogLaboratoryApplicationId : 0)) throw Error("STORE_SCOPE_INVALID");
      this.db.exec("PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;");
      const check = this.db.prepare("PRAGMA quick_check").all();
      if (check.length !== 1 || check[0]?.quick_check !== "ok") throw Error("STORE_CORRUPT");
      const version = this.db.prepare("PRAGMA user_version").get()?.user_version;
      // A new file may use v5; existing journals are never migrated implicitly.
      if (!existed && version === 0) {
        if (this.laboratory) this.db.exec(`PRAGMA application_id=${catalogLaboratoryApplicationId};`);
        const states = options?.newVersion === 5 ? "'PREPARED_NOT_EXECUTED','DISPATCH_RECORDED','RECONCILIATION_REQUIRED','VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE'" : "'PREPARED_NOT_EXECUTED','RECONCILIATION_REQUIRED','RECONCILED_SUCCESS','RECONCILED_FAILURE'";
        const outcomes = options?.newVersion === 5 ? "'OBSERVED_UNCERTAIN','VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE'" : "'OBSERVED_UNCERTAIN','RECONCILED_SUCCESS','RECONCILED_FAILURE'";
        this.db.exec(`BEGIN IMMEDIATE; CREATE TABLE approvals (id TEXT PRIMARY KEY, repository TEXT NOT NULL, sha TEXT NOT NULL, project_id TEXT NOT NULL, environment_id TEXT NOT NULL, api_service_id TEXT NOT NULL, web_service_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, evidence_hash TEXT NOT NULL); CREATE TABLE attempts (id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, scope_key TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK(state IN (${states})), created_at TEXT NOT NULL, FOREIGN KEY(approval_id) REFERENCES approvals(id)); CREATE TABLE web_dispatches (attempt_id TEXT NOT NULL PRIMARY KEY, dispatch_at TEXT NOT NULL, provider_deployment_id TEXT, FOREIGN KEY(attempt_id) REFERENCES attempts(id)); CREATE TABLE web_baselines (attempt_id TEXT NOT NULL PRIMARY KEY, api_sha TEXT NOT NULL, api_deployment_id TEXT NOT NULL, web_sha TEXT NOT NULL, web_deployment_id TEXT NOT NULL, FOREIGN KEY(attempt_id) REFERENCES attempts(id)); CREATE TABLE web_reconciliation_events (id TEXT NOT NULL PRIMARY KEY, attempt_id TEXT NOT NULL, observed_at TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN (${outcomes})), provider_deployment_id TEXT, evidence_hash TEXT NOT NULL, FOREIGN KEY(attempt_id) REFERENCES attempts(id), UNIQUE(attempt_id,evidence_hash)); PRAGMA user_version=${options?.newVersion === 5 ? 5 : 4}; COMMIT;`);
      }
      const approvals = this.db.prepare("PRAGMA table_info(approvals)").all(), attempts = this.db.prepare("PRAGMA table_info(attempts)").all();
      const index = this.db.prepare("PRAGMA index_list(attempts)").all().find(i => i.unique === 1 && i.origin === "u");
      const indexColumns = typeof index?.name === "string" ? this.db.prepare("SELECT name FROM pragma_index_info(?)").all(index.name) : [];
      const currentVersion = this.db.prepare("PRAGMA user_version").get()?.user_version;
      const dispatches = typeof currentVersion === "number" && currentVersion >= 2 ? this.db.prepare("PRAGMA table_info(web_dispatches)").all() : [];
      const dispatchForeignKeys = typeof currentVersion === "number" && currentVersion >= 2 ? this.db.prepare("PRAGMA foreign_key_list(web_dispatches)").all() : [];
      const baselines = typeof currentVersion === "number" && currentVersion >= 3 ? this.db.prepare("PRAGMA table_info(web_baselines)").all() : [];
      const baselineForeignKeys = typeof currentVersion === "number" && currentVersion >= 3 ? this.db.prepare("PRAGMA foreign_key_list(web_baselines)").all() : [];
      const events = currentVersion === 4 || currentVersion === 5 ? this.db.prepare("PRAGMA table_info(web_reconciliation_events)").all() : [];
      const eventForeignKeys = currentVersion === 4 || currentVersion === 5 ? this.db.prepare("PRAGMA foreign_key_list(web_reconciliation_events)").all() : [];
      const eventUnique = (currentVersion === 4 || currentVersion === 5) && this.db.prepare("PRAGMA index_list(web_reconciliation_events)").all().some(i=>i.unique===1 && i.origin==="u" && typeof i.name==="string" && this.db.prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno").all(i.name).map(c=>c.name).join(",")==="attempt_id,evidence_hash");
      if ((currentVersion !== 1 && currentVersion !== 2 && currentVersion !== 3 && currentVersion !== 4 && currentVersion !== 5) || approvals.map(c => c.name).join(",") !== "id,repository,sha,project_id,environment_id,api_service_id,web_service_id,action,created_at,expires_at,evidence_hash" || attempts.map(c => c.name).join(",") !== "id,approval_id,scope_key,state,created_at" || indexColumns.length !== 1 || indexColumns[0]?.name !== "scope_key" || (currentVersion >= 2 && (dispatches.map(c => c.name).join(",") !== "attempt_id,dispatch_at,provider_deployment_id" || dispatches[0]?.pk !== 1 || dispatches[0]?.notnull !== 1 || dispatches[1]?.notnull !== 1 || dispatchForeignKeys.length !== 1 || dispatchForeignKeys[0]?.table !== "attempts" || dispatchForeignKeys[0]?.from !== "attempt_id" || dispatchForeignKeys[0]?.to !== "id" || this.db.prepare("PRAGMA foreign_key_check(web_dispatches)").all().length !== 0)) || (currentVersion >= 3 && (baselines.map(c => c.name).join(",") !== "attempt_id,api_sha,api_deployment_id,web_sha,web_deployment_id" || baselines[0]?.pk !== 1 || baselines.some(c => c.notnull !== 1) || baselineForeignKeys.length !== 1 || baselineForeignKeys[0]?.table !== "attempts" || baselineForeignKeys[0]?.from !== "attempt_id" || baselineForeignKeys[0]?.to !== "id" || this.db.prepare("PRAGMA foreign_key_check(web_baselines)").all().length !== 0)) || ((currentVersion === 4 || currentVersion === 5) && (events.map(c=>c.name).join(",")!=="id,attempt_id,observed_at,outcome,provider_deployment_id,evidence_hash" || events[0]?.pk!==1 || [0,1,2,3,5].some(i=>events[i]?.notnull!==1) || !eventUnique || eventForeignKeys.length!==1 || eventForeignKeys[0]?.table!=="attempts" || eventForeignKeys[0]?.from!=="attempt_id" || eventForeignKeys[0]?.to!=="id" || this.db.prepare("PRAGMA foreign_key_check(web_reconciliation_events)").all().length!==0))) throw Error("STORE_SCHEMA_INVALID");
      this.version = currentVersion;
      this.db.exec("PRAGMA foreign_keys=ON;");
    } catch { this.db.close(); throw Error("STORE_UNAVAILABLE"); }
  }
  recordApproval(sha: string, expiresAt: number, evidenceHash: string, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 15 * 60_000) throw Error("INVALID_APPROVAL");
    const id = randomUUID();
    this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, "BogdanCruceru/barrels-hub", sha, target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, "DEPLOY_EXACT_SHA", iso(now), iso(expiresAt), evidenceHash);
    return { id, sha, expiresAt: iso(expiresAt), state: "OPERATOR_APPROVAL_RECORDED" as const, authorizedToDeploy: false as const };
  }
  /** Local preparation only; this record is not deployment authorization. */
  recordDevtestWebApproval(sha: string, expiresAt: number, evidenceHash: string, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 15 * 60_000) throw Error("INVALID_APPROVAL");
    const id = randomUUID();
    this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, "BogdanCruceru/barrels-hub", sha, target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, devtestWebAction, iso(now), iso(expiresAt), evidenceHash);
    return { id, sha, expiresAt: iso(expiresAt), action: devtestWebAction, approvedForRelease: false as const, authorizedToDeploy: false as const };
  }
  /** Atomically record the local confirmation and its single-use preparation intent. */
  recordDevtestWebOperation(sha: string, expiresAt: number, evidenceHash: string, now = Date.now(), baseline?: WebBaseline) {
    if (!shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 15 * 60_000) throw Error("INVALID_APPROVAL");
    // Existing journals are never upgraded implicitly; v3 preserves the baseline across restarts.
    if (this.version !== 3 && this.version !== 4) throw Error("JOURNAL_UPGRADE_REQUIRED");
    if (baseline && !validBaseline(baseline)) throw Error("INVALID_BASELINE");
    const approvalId = randomUUID(), intentId = randomUUID(), scopeKey = `development-test:${devtestWebAction}:${sha}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.assertNoPendingDevtestWeb();
      this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(approvalId, "BogdanCruceru/barrels-hub", sha, target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, devtestWebAction, iso(now), iso(expiresAt), evidenceHash);
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(intentId, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      if (baseline) this.db.prepare("INSERT INTO web_baselines VALUES (?,?,?,?,?)").run(intentId, baseline.apiSha, baseline.apiDeploymentId, baseline.webSha, baseline.webDeploymentId);
      this.db.exec("COMMIT");
      return { approvalId, intentId, state: "PREPARED_NOT_EXECUTED" as const, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** A separate durable key prevents a second Web-only preparation of the same SHA. */
  recordDevtestWebIntent(approvalId: string, sha: string, evidenceHash: string, expiresAt: number, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9-]{36}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now)) throw Error("INVALID_INTENT");
    const id = randomUUID(), scopeKey = `development-test:${devtestWebAction}:${sha}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const approval = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(approvalId);
      if (!approval || approval.repository !== "BogdanCruceru/barrels-hub" || approval.sha !== sha || approval.project_id !== target.projectId || approval.environment_id !== target.environmentId || approval.api_service_id !== target.apiServiceId || approval.web_service_id !== target.webServiceId || approval.action !== devtestWebAction || approval.evidence_hash !== evidenceHash || approval.expires_at !== iso(expiresAt) || expiresAt <= now) throw Error("APPROVAL_INVALID");
      this.assertNoPendingDevtestWeb();
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(id, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      this.db.exec("COMMIT");
      return { id, state: "PREPARED_NOT_EXECUTED" as const, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** Atomically consume one bound intent before any simulated transport call. */
  claimDevtestWebIntent(id: string, approvalId: string, sha: string, evidenceHash: string, expiresAt: number, now = Date.now()) {
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    if (!uuid.test(id) || !uuid.test(approvalId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now) || expiresAt <= now) throw Error("INTENT_BLOCKED");
    if (this.version !== 2 && this.version !== 3 && this.version !== 4) throw Error("JOURNAL_UPGRADE_REQUIRED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(id);
      const row = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(id);
      if (!intent || row?.scope_key !== `development-test:${devtestWebAction}:${sha}` || intent.state !== "PREPARED_NOT_EXECUTED" || intent.approvalId !== approvalId || intent.sha !== sha || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId || intent.action !== devtestWebAction || intent.evidenceHash !== evidenceHash || intent.expiresAt !== iso(expiresAt)) throw Error("INTENT_BLOCKED");
      const updated = this.db.prepare("UPDATE attempts SET state='RECONCILIATION_REQUIRED' WHERE id=? AND state='PREPARED_NOT_EXECUTED'").run(id);
      if (updated.changes !== 1) throw Error("INTENT_BLOCKED");
      // This is a pre-call fence, not proof that any HTTP request was sent.
      this.db.prepare("INSERT INTO web_dispatches (attempt_id, dispatch_at, provider_deployment_id) VALUES (?,?,NULL)").run(id, iso(now));
      this.db.exec("COMMIT");
      return { state: "RECONCILIATION_REQUIRED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** Records a local, unverified response ID once. It never resolves the uncertain operation. */
  recordDevtestWebReceipt(id: string, approvalId: string, sha: string, evidenceHash: string, deploymentId: string) {
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    if ((this.version !== 2 && this.version !== 3 && this.version !== 4) || !uuid.test(id) || !uuid.test(approvalId) || !uuid.test(deploymentId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash)) throw Error("RECEIPT_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(id);
      const scope = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(id);
      if (!intent || scope?.scope_key !== `development-test:${devtestWebAction}:${sha}` || intent.state !== "RECONCILIATION_REQUIRED" || intent.approvalId !== approvalId || intent.sha !== sha || intent.evidenceHash !== evidenceHash || intent.action !== devtestWebAction || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId) throw Error("RECEIPT_BLOCKED");
      const dispatch = this.db.prepare("SELECT web_dispatches.dispatch_at, attempts.created_at FROM web_dispatches JOIN attempts ON attempts.id=web_dispatches.attempt_id WHERE web_dispatches.attempt_id=?").get(id);
      const at = typeof dispatch?.dispatch_at === "string" ? Date.parse(dispatch.dispatch_at) : NaN, created = typeof dispatch?.created_at === "string" ? Date.parse(dispatch.created_at) : NaN;
      if (!Number.isFinite(at) || !Number.isFinite(created) || new Date(at).toISOString() !== dispatch?.dispatch_at || at < created) throw Error("RECEIPT_BLOCKED");
      const updated = this.db.prepare("UPDATE web_dispatches SET provider_deployment_id=? WHERE attempt_id=? AND provider_deployment_id IS NULL").run(deploymentId, id);
      if (updated.changes !== 1) throw Error("RECEIPT_BLOCKED");
      this.db.exec("COMMIT");
      return { state: "RECONCILIATION_REQUIRED" as const, provenance: "LOCAL_UNVERIFIED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("RECEIPT_BLOCKED"); }
  }
  supportsAuditedReconciliation() { return this.version === 4; }
  /** Atomically append an independently assembled review; uncertain outcomes stay fenced. */
  recordDevtestWebReconciliation(capability: unknown, now = Date.now()) {
    if (this.version !== 4 || !Number.isSafeInteger(now)) throw Error("JOURNAL_UPGRADE_REQUIRED");
    const review=consumeDevtestReconciliationReview(capability);
    if (!review || !uuidPattern.test(review.intentId) || !shaPattern.test(review.candidateSha) || !validBaseline(review.baseline) || !/^[a-f0-9]{64}$/.test(review.evidenceHash) || !["OBSERVED_UNCERTAIN","RECONCILED_SUCCESS","RECONCILED_FAILURE"].includes(review.outcome) || review.providerId!==null && !uuidPattern.test(review.providerId)) throw Error("RECONCILIATION_BLOCKED");
    const observed=Date.parse(review.observedAt);
    if (!Number.isFinite(observed) || new Date(observed).toISOString()!==review.observedAt || observed>now || now-observed>30000) throw Error("RECONCILIATION_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent=this.inspectIntent(review.intentId), baseline=this.inspectWebBaseline(review.intentId), dispatch=this.db.prepare("SELECT dispatch_at,provider_deployment_id FROM web_dispatches WHERE attempt_id=?").get(review.intentId);
      if (!intent || intent.state!=="RECONCILIATION_REQUIRED" || intent.action!==devtestWebAction || intent.repository!=="BogdanCruceru/barrels-hub" || intent.sha!==review.candidateSha || intent.projectId!==target.projectId || intent.environmentId!==target.environmentId || intent.apiServiceId!==target.apiServiceId || intent.webServiceId!==target.webServiceId || !baseline || JSON.stringify(baseline)!==JSON.stringify(review.baseline) || !dispatch || typeof dispatch.dispatch_at!=="string" || !Number.isFinite(Date.parse(dispatch.dispatch_at)) || Date.parse(dispatch.dispatch_at)>observed || dispatch.provider_deployment_id!==review.providerId || (review.outcome!=="OBSERVED_UNCERTAIN" && !review.providerId)) throw Error("RECONCILIATION_BLOCKED");
      const id=randomUUID();
      this.db.prepare("INSERT INTO web_reconciliation_events VALUES (?,?,?,?,?,?)").run(id,review.intentId,review.observedAt,review.outcome,review.providerId,review.evidenceHash);
      if (review.outcome!=="OBSERVED_UNCERTAIN") { const changed=this.db.prepare("UPDATE attempts SET state=? WHERE id=? AND state='RECONCILIATION_REQUIRED'").run(review.outcome,review.intentId); if(changed.changes!==1)throw Error("RECONCILIATION_BLOCKED"); }
      this.db.exec("COMMIT");
      return { eventId:id, state:review.outcome==="OBSERVED_UNCERTAIN"?"RECONCILIATION_REQUIRED" as const:review.outcome, provenance:"LOCAL_AUDIT_ONLY" as const, authorizedToDeploy:false as const, retry:"NEVER_AUTOMATIC" as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("RECONCILIATION_BLOCKED"); }
  }
  /** One retained DevTest confirmation in the same journal. The v5
   * dispatch and result tables keep their original shape for Desktop rollback.
   */
  readDevtestWebConfirmation(): DevtestWebConfirmation | null {
    if (this.version !== 5 || this.laboratory) throw Error("JOURNAL_UPGRADE_REQUIRED");
    if (!this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='devtest_web_confirmation'").get()) return null;
    const row = this.db.prepare("SELECT id, offer_key, sha, evidence_hash, confirmed_at FROM devtest_web_confirmation WHERE slot=1").get();
    if (!row) return null;
    const { id, offer_key: offerKey, sha, evidence_hash: evidenceHash, confirmed_at: confirmedAt } = row;
    if (typeof id !== "string" || !uuidPattern.test(id) || typeof offerKey !== "string" || !confirmationKey.test(offerKey) ||
      typeof sha !== "string" || !shaPattern.test(sha) || typeof evidenceHash !== "string" || !/^[a-f0-9]{64}$/.test(evidenceHash) ||
      typeof confirmedAt !== "string" || !Number.isFinite(Date.parse(confirmedAt)) || confirmedAt !== iso(Date.parse(confirmedAt)))
      throw Error("JOURNAL_UNAVAILABLE");
    return { id, offerKey, sha, evidenceHash, confirmedAt };
  }

  confirmDevtestWeb(offerKey: string, sha: string, evidenceHash: string, targetId = "development-test"): DevtestWebConfirmation {
    if (!confirmationMatchesTarget(offerKey, targetId) || !confirmationKey.test(offerKey) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash)) throw Error("INVALID_APPROVAL");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.assertNoPendingWeb(targetId, "", true);
      if (this.readDevtestWebConfirmation()) throw Error("INTENT_BLOCKED");
      this.db.exec("CREATE TABLE IF NOT EXISTS devtest_web_confirmation (slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL, offer_key TEXT NOT NULL, sha TEXT NOT NULL, evidence_hash TEXT NOT NULL, confirmed_at TEXT NOT NULL)");
      const confirmation = { id: randomUUID(), offerKey, sha, evidenceHash, confirmedAt: iso(Date.now()) };
      this.db.prepare("INSERT INTO devtest_web_confirmation VALUES (1,?,?,?,?,?)").run(
        confirmation.id, offerKey, sha, evidenceHash, confirmation.confirmedAt);
      this.db.exec("COMMIT");
      return confirmation;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  cancelDevtestWebConfirmation(id: string) {
    if (!uuidPattern.test(id) || this.readDevtestWebConfirmation()?.id !== id) return false;
    return this.db.prepare("DELETE FROM devtest_web_confirmation WHERE slot=1 AND id=?").run(id).changes === 1;
  }

  /** Consume the exact confirmation and commit the existing dispatch fence
   * atomically. The legacy expiry column is an archive field for this consumed
   * approval. Its timestamp is dispatch time and it grants no timed authority.
   */
  claimConfirmedDevtestWeb(id: string, sha: string, evidenceHash: string, baseline: WebBaseline, targetId = "development-test") {
    const target = approvedWebOnlyTarget(targetId);
    if (!target || !uuidPattern.test(id) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !validBaseline(baseline)) throw Error("INTENT_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.assertNoPendingWeb(target.id, "", true);
      const confirmation = this.readDevtestWebConfirmation(), dispatchAt = iso(Date.now());
      if (!confirmation || !confirmationMatchesTarget(confirmation.offerKey, target.id) || confirmation.id !== id || confirmation.sha !== sha || confirmation.evidenceHash !== evidenceHash ||
        Date.parse(confirmation.confirmedAt) > Date.parse(dispatchAt)) throw Error("INTENT_BLOCKED");
      this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, "BogdanCruceru/barrels-hub", sha,
        target.projectId, target.environmentId, target.apiServiceId, target.webServiceId, sharedWebAction,
        confirmation.confirmedAt, dispatchAt, evidenceHash);
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(id, id, `${target.id}:${sharedWebAction}:${sha}:${id}`,
        "DISPATCH_RECORDED", confirmation.confirmedAt);
      this.db.prepare("INSERT INTO web_baselines VALUES (?,?,?,?,?)").run(id, baseline.apiSha, baseline.apiDeploymentId, baseline.webSha, baseline.webDeploymentId);
      this.db.prepare("INSERT INTO web_dispatches VALUES (?,?,NULL)").run(id, dispatchAt);
      if (!this.cancelDevtestWebConfirmation(id)) throw Error("INTENT_BLOCKED");
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  /** The shared executor uses v5 only. Older journals remain unchanged and block it. */
  supportsSharedWebOnly() { return this.version === 5; }
  private assertNoPendingWeb(targetId: unknown, exceptId = "", allowDevtestSupersession = false) {
    const fixed = approvedWebOnlyTarget(targetId);
    if (!fixed || this.version !== 5) throw Error("JOURNAL_UPGRADE_REQUIRED");
    const pending = this.db.prepare("SELECT a.id FROM attempts a LEFT JOIN approvals p ON p.id=a.approval_id WHERE p.id IS NULL OR ((p.project_id=? OR p.environment_id=? OR p.web_service_id=?) AND a.id<>? AND (a.state NOT IN ('VERIFIED_SUCCESS','RECONCILED_FAILURE') OR NOT EXISTS (SELECT 1 FROM web_reconciliation_events e JOIN web_dispatches d ON d.attempt_id=e.attempt_id WHERE e.attempt_id=a.id AND e.outcome=a.state AND e.provider_deployment_id IS NOT NULL AND e.provider_deployment_id=d.provider_deployment_id AND length(e.evidence_hash)=64 AND e.evidence_hash NOT GLOB '*[^0-9a-f]*' AND e.observed_at>=d.dispatch_at AND (SELECT COUNT(*) FROM web_reconciliation_events x WHERE x.attempt_id=a.id AND x.outcome IN ('VERIFIED_SUCCESS','RECONCILED_FAILURE'))=1))) ").all(fixed.projectId, fixed.environmentId, fixed.webServiceId, exceptId);
    if (pending.some(row => !isCompletedApiOperation(this.db, String(row.id)) && !isSupersededApiOperation(this.db, String(row.id)) &&
      !(allowDevtestSupersession && fixed.id === target.id && readDevtestWebSupersession(this.db, String(row.id))))) throw Error("INTENT_BLOCKED");
  }

  /** Append only. The original Web attempt and dispatch fence stay intact. */
  supersedeDevtestWeb(proof: DevtestWebSupersession) {
    if (this.version !== 5 || this.laboratory) throw Error("DEVTEST_WEB_SUPERSESSION_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (!hasDevtestWebSupersessions(this.db)) this.db.exec(supersessionSql);
      this.assertNoPendingWeb(target.id, proof.operationId, true);
      if (this.readDevtestWebConfirmation()) throw Error("DEVTEST_WEB_SUPERSESSION_BLOCKED");
      this.db.prepare("INSERT INTO devtest_web_supersessions VALUES (?, 'UNKNOWN_SUPERSEDED', ?, ?)")
        .run(proof.operationId, JSON.stringify(proof), iso(Date.now()));
      if (!readDevtestWebSupersession(this.db, proof.operationId)) throw Error("DEVTEST_WEB_SUPERSESSION_UNVERIFIED");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Recheck a closed uncertainty on the next install until a later Web result is verified. */
  devtestWebSupersessionForNextDispatch() {
    if (this.version !== 5 || !hasDevtestWebSupersessions(this.db)) return null;
    const latest = this.db.prepare("SELECT attempt_id, approved_at FROM devtest_web_supersessions ORDER BY approved_at DESC LIMIT 1").get();
    if (!latest) return null;
    const closure = readDevtestWebSupersession(this.db, String(latest.attempt_id));
    const subsequent = this.db.prepare(`
      SELECT a.id FROM attempts a JOIN approvals p ON p.id=a.approval_id
      JOIN web_dispatches d ON d.attempt_id=a.id
      JOIN web_reconciliation_events e ON e.attempt_id=a.id AND e.outcome=a.state
      WHERE p.action=? AND p.project_id=? AND p.environment_id=? AND p.api_service_id=? AND p.web_service_id=?
        AND d.dispatch_at>? AND a.state IN ('VERIFIED_SUCCESS','RECONCILED_FAILURE')
        AND e.provider_deployment_id=d.provider_deployment_id AND e.observed_at>=d.dispatch_at
        AND length(e.evidence_hash)=64 AND e.evidence_hash NOT GLOB '*[^0-9a-f]*'
        AND (SELECT COUNT(*) FROM web_reconciliation_events x WHERE x.attempt_id=a.id
          AND x.outcome IN ('VERIFIED_SUCCESS','RECONCILED_FAILURE'))=1 LIMIT 1
    `).get(sharedWebAction, ...devtestScope, latest.approved_at as string);
    return subsequent ? null : closure;
  }

  /** One transaction creates a target-bound approval and a new durable operation. */
  recordWebOnlyOperation(targetId: unknown, sha: string, expiresAt: number, evidenceHash: string, baseline: WebBaseline, now = Date.now()) {
    if(targetId==='commercial'&&(sha!==COMMERCIAL_IPHONE.candidate||baseline.apiSha!==COMMERCIAL_IPHONE.baseline||baseline.webSha!==COMMERCIAL_IPHONE.baseline))throw Error('INVALID_APPROVAL');
    const fixed = approvedWebOnlyTarget(targetId);
    if (!fixed || this.version !== 5 || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !validBaseline(baseline) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 120000) throw Error("INVALID_APPROVAL");
    const approvalId = randomUUID(), intentId = randomUUID(), scopeKey = `${fixed.id}:${sharedWebAction}:${sha}:${intentId}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.assertNoPendingWeb(fixed.id);
      this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(approvalId, "BogdanCruceru/barrels-hub", sha, fixed.projectId, fixed.environmentId, fixed.apiServiceId, fixed.webServiceId, sharedWebAction, iso(now), iso(expiresAt), evidenceHash);
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(intentId, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      this.db.prepare("INSERT INTO web_baselines VALUES (?,?,?,?,?)").run(intentId, baseline.apiSha, baseline.apiDeploymentId, baseline.webSha, baseline.webDeploymentId);
      this.db.exec("COMMIT");
      return { approvalId, intentId, state: "PREPARED_NOT_EXECUTED" as const, targetId: fixed.id, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("INTENT_BLOCKED"); }
  }
  /** Append a fresh local approval for the same expired DevTest preparation. */
  renewPreparedWebOnlyOperation(sha: string, expiresAt: number, evidenceHash: string, baseline: WebBaseline, now = Date.now()) {
    const fixed = approvedWebOnlyTarget("development-test")!;
    if (this.version !== 5 || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !validBaseline(baseline) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 120000) throw Error("INVALID_APPROVAL");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const candidates = this.db.prepare("SELECT a.id FROM attempts a JOIN approvals p ON p.id=a.approval_id WHERE a.state='PREPARED_NOT_EXECUTED' AND p.project_id=? AND p.environment_id=? AND p.web_service_id=? LIMIT 2").all(fixed.projectId, fixed.environmentId, fixed.webServiceId);
      if (candidates.length !== 1 || typeof candidates[0]?.id !== "string" || !uuidPattern.test(candidates[0].id)) throw Error("INTENT_BLOCKED");
      const intentId = candidates[0].id, intent = this.inspectIntent(intentId), existingBaseline = this.inspectWebBaseline(intentId);
      this.assertNoPendingWeb(fixed.id, intentId);
      const scope = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(intentId);
      const dispatch = this.db.prepare("SELECT attempt_id FROM web_dispatches WHERE attempt_id=?").get(intentId);
      const oldExpiry = Date.parse(String(intent?.expiresAt));
      if (!intent || intent.state !== "PREPARED_NOT_EXECUTED" || intent.action !== sharedWebAction || intent.repository !== "BogdanCruceru/barrels-hub" || intent.sha !== sha || intent.projectId !== fixed.projectId || intent.environmentId !== fixed.environmentId || intent.apiServiceId !== fixed.apiServiceId || intent.webServiceId !== fixed.webServiceId || intent.evidenceHash !== evidenceHash || scope?.scope_key !== `${fixed.id}:${sharedWebAction}:${sha}:${intentId}` || !existingBaseline || JSON.stringify(existingBaseline) !== JSON.stringify(baseline) || dispatch || typeof intent.expiresAt !== "string" || !Number.isFinite(oldExpiry) || iso(oldExpiry) !== intent.expiresAt || oldExpiry > now) throw Error("INTENT_BLOCKED");
      const previous = this.db.prepare("SELECT created_at,expires_at FROM approvals WHERE action=?").all(renewalAction(intentId));
      if (previous.some(row => { const start = Date.parse(String(row.created_at)), end = Date.parse(String(row.expires_at)); return typeof row.created_at !== "string" || typeof row.expires_at !== "string" || !Number.isFinite(start) || !Number.isFinite(end) || iso(start) !== row.created_at || iso(end) !== row.expires_at || start > now || end <= start || end > now; })) throw Error("INTENT_BLOCKED");
      const approvalId = randomUUID();
      this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(approvalId, "BogdanCruceru/barrels-hub", sha, fixed.projectId, fixed.environmentId, fixed.apiServiceId, fixed.webServiceId, renewalAction(intentId), iso(now), iso(expiresAt), evidenceHash);
      this.db.exec("COMMIT");
      return { approvalId, intentId, state: "PREPARED_NOT_EXECUTED" as const, targetId: fixed.id, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("INTENT_BLOCKED"); }
  }
  /** A renewal is valid only for the unchanged original intent and DevTest. */
  matchesWebOnlyApproval(targetId: unknown, intentId: string, approvalId: string, sha: string, evidenceHash: string, expiresAt?: number) {
    const fixed = approvedWebOnlyTarget(targetId), intent = this.inspectIntent(intentId);
    if (!fixed || this.version !== 5 || !uuidPattern.test(intentId) || !uuidPattern.test(approvalId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !intent || intent.action !== sharedWebAction || intent.repository !== "BogdanCruceru/barrels-hub" || intent.sha !== sha || intent.projectId !== fixed.projectId || intent.environmentId !== fixed.environmentId || intent.apiServiceId !== fixed.apiServiceId || intent.webServiceId !== fixed.webServiceId || intent.evidenceHash !== evidenceHash) return false;
    if (intent.approvalId === approvalId) return expiresAt === undefined || Number.isSafeInteger(expiresAt) && intent.expiresAt === iso(expiresAt);
    if (fixed.id !== "development-test") return false;
    const row = this.db.prepare("SELECT * FROM approvals WHERE id=?").get(approvalId);
    const start = Date.parse(String(row?.created_at)), end = Date.parse(String(row?.expires_at));
    return !!row && row.action === renewalAction(intentId) && row.repository === "BogdanCruceru/barrels-hub" && row.sha === sha && row.project_id === fixed.projectId && row.environment_id === fixed.environmentId && row.api_service_id === fixed.apiServiceId && row.web_service_id === fixed.webServiceId && row.evidence_hash === evidenceHash && Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 120000 && (expiresAt === undefined || Number.isSafeInteger(expiresAt) && row.expires_at === iso(expiresAt));
  }
  /** The durable dispatch fence precedes any request; it does not prove a request left. */
  claimWebOnlyIntent(targetId: unknown, id: string, approvalId: string, sha: string, evidenceHash: string, expiresAt: number, now = Date.now()) {
    const fixed = approvedWebOnlyTarget(targetId);
    if (!fixed || this.version !== 5 || !uuidPattern.test(id) || !uuidPattern.test(approvalId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now) || expiresAt <= now) throw Error("INTENT_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(id), row = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(id), baseline = this.inspectWebBaseline(id);
      if (!intent || !baseline || row?.scope_key !== `${fixed.id}:${sharedWebAction}:${sha}:${id}` || intent.state !== "PREPARED_NOT_EXECUTED" || !this.matchesWebOnlyApproval(fixed.id, id, approvalId, sha, evidenceHash, expiresAt)) throw Error("INTENT_BLOCKED");
      if (this.db.prepare("UPDATE attempts SET state='DISPATCH_RECORDED' WHERE id=? AND state='PREPARED_NOT_EXECUTED'").run(id).changes !== 1) throw Error("INTENT_BLOCKED");
      this.db.prepare("INSERT INTO web_dispatches VALUES (?,?,NULL)").run(id, iso(now));
      this.db.exec("COMMIT");
      return { state: "DISPATCH_RECORDED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("INTENT_BLOCKED"); }
  }
  recordWebOnlyReceipt(targetId: unknown, id: string, approvalId: string, sha: string, evidenceHash: string, deploymentId: string) {
    const fixed = approvedWebOnlyTarget(targetId);
    if (!fixed || this.version !== 5 || !uuidPattern.test(id) || !uuidPattern.test(approvalId) || !uuidPattern.test(deploymentId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash)) throw Error("RECEIPT_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(id), scope = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(id);
      if (!intent || scope?.scope_key !== `${fixed.id}:${sharedWebAction}:${sha}:${id}` || intent.state !== "DISPATCH_RECORDED" || !this.matchesWebOnlyApproval(fixed.id, id, approvalId, sha, evidenceHash)) throw Error("RECEIPT_BLOCKED");
      if (this.db.prepare("UPDATE web_dispatches SET provider_deployment_id=? WHERE attempt_id=? AND provider_deployment_id IS NULL").run(deploymentId, id).changes !== 1) throw Error("RECEIPT_BLOCKED");
      this.db.exec("COMMIT"); return { state: "DISPATCH_RECORDED" as const, provenance: "LOCAL_UNVERIFIED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("RECEIPT_BLOCKED"); }
  }
  markWebOnlyUncertain(targetId: unknown, id: string) {
    const fixed = approvedWebOnlyTarget(targetId), intent = this.inspectIntent(id);
    if (!fixed || this.version !== 5 || !intent || intent.action !== sharedWebAction || intent.projectId !== fixed.projectId || intent.environmentId !== fixed.environmentId || intent.apiServiceId !== fixed.apiServiceId || intent.webServiceId !== fixed.webServiceId || intent.state !== "DISPATCH_RECORDED" || this.db.prepare("UPDATE attempts SET state='RECONCILIATION_REQUIRED' WHERE id=? AND state='DISPATCH_RECORDED'").run(id).changes !== 1) throw Error("INTENT_BLOCKED");
    return { state: "RECONCILIATION_REQUIRED" as const, authorizedToDeploy: false as const };
  }
  /** Only a fresh in-process review capability can close a shared operation. */
  recordWebOnlyReconciliation(capability: unknown, now = Date.now()) {
    return this.appendWebOnlyReconciliation(consumeDevtestReconciliationReview(capability), now);
  }

  /** Simulation can append only to the independently marked laboratory journal. */
  recordCatalogLaboratoryObservation(review: WebReconciliation, now = Date.now()) {
    if (!this.laboratory || review.targetId !== "development-test") throw Error("LAB_JOURNAL_REQUIRED");
    return this.appendWebOnlyReconciliation(review, now);
  }

  private appendWebOnlyReconciliation(review: WebReconciliation | null, now: number) {
    if (this.version !== 5 || !Number.isSafeInteger(now)) throw Error("JOURNAL_UPGRADE_REQUIRED");
    const fixed = approvedWebOnlyTarget(review?.targetId);
    if (!fixed || !review || !uuidPattern.test(review.intentId) || !shaPattern.test(review.candidateSha) || !validBaseline(review.baseline) || !/^[a-f0-9]{64}$/.test(review.evidenceHash) || !["OBSERVED_UNCERTAIN", "VERIFIED_SUCCESS", "RECONCILED_FAILURE"].includes(review.outcome) || review.providerId !== null && !uuidPattern.test(review.providerId)) throw Error("RECONCILIATION_BLOCKED");
    const observed = Date.parse(review.observedAt);
    if (!Number.isFinite(observed) || new Date(observed).toISOString() !== review.observedAt || observed > now || !review.operationScoped && now - observed > 30000) throw Error("RECONCILIATION_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(review.intentId), baseline = this.inspectWebBaseline(review.intentId), dispatch = this.db.prepare("SELECT dispatch_at,provider_deployment_id FROM web_dispatches WHERE attempt_id=?").get(review.intentId);
      if (!intent || !["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(String(intent.state)) || intent.action !== sharedWebAction || intent.repository !== "BogdanCruceru/barrels-hub" || intent.sha !== review.candidateSha || intent.projectId !== fixed.projectId || intent.environmentId !== fixed.environmentId || intent.apiServiceId !== fixed.apiServiceId || intent.webServiceId !== fixed.webServiceId || !baseline || JSON.stringify(baseline) !== JSON.stringify(review.baseline) || !dispatch || typeof dispatch.dispatch_at !== "string" || !Number.isFinite(Date.parse(dispatch.dispatch_at)) || Date.parse(dispatch.dispatch_at) > observed || dispatch.provider_deployment_id !== review.providerId || (review.outcome !== "OBSERVED_UNCERTAIN" && !review.providerId)) throw Error("RECONCILIATION_BLOCKED");
      const id = randomUUID(), state = review.outcome === "OBSERVED_UNCERTAIN" ? "RECONCILIATION_REQUIRED" : review.outcome;
      this.db.prepare("INSERT INTO web_reconciliation_events VALUES (?,?,?,?,?,?)").run(id, review.intentId, review.observedAt, review.outcome, review.providerId, review.evidenceHash);
      if (this.db.prepare("UPDATE attempts SET state=? WHERE id=? AND state IN ('DISPATCH_RECORDED','RECONCILIATION_REQUIRED')").run(state, review.intentId).changes !== 1) throw Error("RECONCILIATION_BLOCKED");
      this.db.exec("COMMIT");
      return { eventId: id, state, targetId: fixed.id, provenance: "LOCAL_AUDIT_ONLY" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch {} throw Error("RECONCILIATION_BLOCKED"); }
  }
  /** Local preparation only. It is not release approval or deployment authority. */
  recordClientWebApproval(sha: string, expiresAt: number, evidenceHash: string, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 15 * 60_000) throw Error("INVALID_APPROVAL");
    const id = randomUUID();
    this.db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, "BogdanCruceru/barrels-hub", sha, clientTarget.projectId, clientTarget.environmentId, clientTarget.apiServiceId, clientTarget.webServiceId, clientWebAction, iso(now), iso(expiresAt), evidenceHash);
    return { id, sha, expiresAt: iso(expiresAt), state: "LOCAL_PREPARATION_APPROVED" as const, approvedForRelease: false as const, authorizedToDeploy: false as const };
  }
  /** A distinct scope key makes duplicate preparation durable; it can never name an API deployment. */
  recordClientWebIntent(approvalId: string, sha: string, expectedEvidenceHash: string, expectedExpiry: number, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9-]{36}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(expectedEvidenceHash) || !Number.isSafeInteger(expectedExpiry)) throw Error("INVALID_INTENT");
    const id = randomUUID(), scopeKey = `client-production:${clientWebAction}:${sha}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const approval = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(approvalId);
      if (!approval || approval.repository !== "BogdanCruceru/barrels-hub" || approval.sha !== sha || approval.project_id !== clientTarget.projectId || approval.environment_id !== clientTarget.environmentId || approval.api_service_id !== clientTarget.apiServiceId || approval.web_service_id !== clientTarget.webServiceId || approval.action !== clientWebAction || approval.evidence_hash !== expectedEvidenceHash || approval.expires_at !== iso(expectedExpiry) || expectedExpiry <= now) throw Error("APPROVAL_INVALID");
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(id, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      this.db.exec("COMMIT");
      return { id, state: "PREPARED_NOT_EXECUTED" as const, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, approvedForRelease: false as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** Caller must already check the active authenticated session and evidence. */
  recordIntent(approvalId: string, sha: string, expectedEvidenceHash: string, expectedExpiry: number, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9-]{36}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(expectedEvidenceHash) || !Number.isSafeInteger(expectedExpiry)) throw Error("INVALID_INTENT");
    const id = randomUUID(), scopeKey = `development-test:DEPLOY_EXACT_SHA:${sha}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const approval = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(approvalId);
      if (!approval || approval.repository !== "BogdanCruceru/barrels-hub" || approval.sha !== sha || approval.project_id !== target.projectId || approval.environment_id !== target.environmentId || approval.api_service_id !== target.apiServiceId || approval.web_service_id !== target.webServiceId || approval.action !== "DEPLOY_EXACT_SHA" || approval.evidence_hash !== expectedEvidenceHash || approval.expires_at !== iso(expectedExpiry) || expectedExpiry <= now) throw Error("APPROVAL_INVALID");
      this.assertNoPendingDevtestWeb();
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(id, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      this.db.exec("COMMIT");
      return { id, state: "PREPARED_NOT_EXECUTED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** Conservative state transition for a future uncertainty; never retries or resolves it. */
  markUncertain(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("INVALID_INTENT");
    const result = this.db.prepare("UPDATE attempts SET state='RECONCILIATION_REQUIRED' WHERE id=? AND state='PREPARED_NOT_EXECUTED'").run(id);
    if (result.changes !== 1) throw Error("INTENT_BLOCKED");
    return { state: "RECONCILIATION_REQUIRED" as const, authorizedToDeploy: false as const };
  }
  /** Read-only inspection: journal contents never establish release authority. */
  inspectIntent(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) return null;
    const row = this.db.prepare("SELECT attempts.id, attempts.state, approvals.id AS approval_id, approvals.evidence_hash, approvals.sha, approvals.repository, approvals.project_id, approvals.environment_id, approvals.api_service_id, approvals.web_service_id, approvals.action, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id WHERE attempts.id=?").get(id);
    if (!row || !["PREPARED_NOT_EXECUTED", "RECONCILIATION_REQUIRED", ...(this.version >= 4 ? ["RECONCILED_SUCCESS", "RECONCILED_FAILURE"] : []), ...(this.version === 5 ? ["DISPATCH_RECORDED", "VERIFIED_SUCCESS"] : [])].includes(String(row.state))) return null;
    return { id: row.id, state: row.state, approvalId: row.approval_id, evidenceHash: row.evidence_hash, sha: row.sha, repository: row.repository, projectId: row.project_id, environmentId: row.environment_id, apiServiceId: row.api_service_id, webServiceId: row.web_service_id, action: row.action, expiresAt: row.expires_at };
  }
  /** Local baseline is not independently authenticated after a restart. */
  inspectWebBaseline(id: string): WebBaseline | null {
    if ((this.version !== 3 && this.version !== 4 && this.version !== 5) || !uuidPattern.test(id)) return null;
    const row = this.db.prepare("SELECT api_sha, api_deployment_id, web_sha, web_deployment_id FROM web_baselines WHERE attempt_id=?").get(id);
    const baseline = row && { apiSha: row.api_sha as string, apiDeploymentId: row.api_deployment_id as string, webSha: row.web_sha as string, webDeploymentId: row.web_deployment_id as string };
    return baseline && validBaseline(baseline) ? baseline : null;
  }
  isCatalogLaboratory() { return this.laboratory; }
  readCatalogLaboratoryState() {
    if (!this.laboratory) throw Error("LAB_JOURNAL_REQUIRED");
    const row = this.db.prepare("SELECT attempts.id, attempts.created_at, web_dispatches.dispatch_at, web_dispatches.provider_deployment_id FROM attempts LEFT JOIN web_dispatches ON attempts.id=web_dispatches.attempt_id ORDER BY attempts.rowid DESC LIMIT 1").get();
    const id = typeof row?.id === "string" ? row.id : null;
    return {
      id, intent: id ? this.inspectIntent(id) : null, baseline: id ? this.inspectWebBaseline(id) : null,
      dispatchAt: typeof row?.dispatch_at === "string" ? row.dispatch_at : null,
      createdAt: typeof row?.created_at === "string" ? row.created_at : null,
      providerDeploymentId: typeof row?.provider_deployment_id === "string" ? row.provider_deployment_id : null,
      dispatches: Number(this.db.prepare("SELECT COUNT(*) AS count FROM web_dispatches").get()?.count),
    };
  }
  close() { this.db.close(); }
}

/** Checks available to Node: not an ACL audit or a defence against path races. */
export function prepareDevtestJournalPath(base: string) {
  if (!base || !parse(base).root) throw Error("STORE_UNAVAILABLE");
  const dir = join(base, "BarrelHub", "UpdateManager", "DevTest");
  const checkDirectory = (path: string) => {
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error("STORE_UNAVAILABLE");
    accessSync(path, constants.R_OK | constants.W_OK);
  };
  checkDirectory(base);
  // Create one component at a time; reject existing junctions before descending.
  // This is not a defence against a compromised process with the same account.
  for (const path of [join(base, "BarrelHub"), join(base, "BarrelHub", "UpdateManager"), dir]) {
    try { checkDirectory(path); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw Error("STORE_UNAVAILABLE"); mkdirSync(path); checkDirectory(path); }
  }
  const file = join(dir, "release-intents.sqlite");
  try { const stat = lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw Error("STORE_UNAVAILABLE"); accessSync(file, constants.R_OK | constants.W_OK); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw Error("STORE_UNAVAILABLE"); }
  return file;
}

/** Fixed, per-user path. No browser-supplied path or secret is accepted. */
export function openDefaultDevtestApprovalStore() {
  const base = process.env.LOCALAPPDATA;
  if (process.platform !== "win32" || !base || !parse(base).root) throw Error("STORE_UNAVAILABLE");
  const file = prepareDevtestJournalPath(base);
  return new DevtestApprovalStore(file, { newVersion: 5 });
}

/** Reads an existing journal without creating, migrating or repairing it. */
export function readDevtestPendingOperations(file: string, includeConfirmed = false) {
  const result = (status: "NO_JOURNAL" | "UNKNOWN", operations: never[] = []) => ({ status, operations, authorizedToDeploy: false as const });
  let db: DatabaseSync | undefined;
  try {
    let stat; try { stat = lstatSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return result("NO_JOURNAL"); throw error; }
    if (!stat.isFile() || stat.isSymbolicLink()) return result("UNKNOWN");
    accessSync(file, constants.R_OK);
    db = new DatabaseSync(file, { readOnly: true, timeout: 0 });
    if (db.prepare("PRAGMA application_id").get()?.application_id !== 0) return result("UNKNOWN");
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if ((version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5) || db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") return result("UNKNOWN");
    if (version === 2 || version === 3 || version === 4 || version === 5) {
      const columns = db.prepare("PRAGMA table_info(web_dispatches)").all();
      const foreignKeys = db.prepare("PRAGMA foreign_key_list(web_dispatches)").all();
      if (columns.map(c => c.name).join(",") !== "attempt_id,dispatch_at,provider_deployment_id" || columns[0]?.pk !== 1 || columns[0]?.notnull !== 1 || columns[1]?.notnull !== 1 || foreignKeys.length !== 1 || foreignKeys[0]?.table !== "attempts" || foreignKeys[0]?.from !== "attempt_id" || foreignKeys[0]?.to !== "id" || db.prepare("PRAGMA foreign_key_check(web_dispatches)").all().length !== 0) return result("UNKNOWN");
    }
    if (version === 3 || version === 4 || version === 5) {
      const columns = db.prepare("PRAGMA table_info(web_baselines)").all(), foreignKeys = db.prepare("PRAGMA foreign_key_list(web_baselines)").all();
      if (columns.map(c => c.name).join(",") !== "attempt_id,api_sha,api_deployment_id,web_sha,web_deployment_id" || columns[0]?.pk !== 1 || columns.some(c => c.notnull !== 1) || foreignKeys.length !== 1 || foreignKeys[0]?.table !== "attempts" || foreignKeys[0]?.from !== "attempt_id" || foreignKeys[0]?.to !== "id" || db.prepare("PRAGMA foreign_key_check(web_baselines)").all().length !== 0) return result("UNKNOWN");
    }
    if (version === 4 || version === 5) {
      const columns=db.prepare("PRAGMA table_info(web_reconciliation_events)").all(), foreignKeys=db.prepare("PRAGMA foreign_key_list(web_reconciliation_events)").all();
      const unique=db.prepare("PRAGMA index_list(web_reconciliation_events)").all().some(i=>i.unique===1 && i.origin==="u" && typeof i.name==="string" && db!.prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno").all(i.name).map(c=>c.name).join(",")==="attempt_id,evidence_hash");
      if(columns.map(c=>c.name).join(",")!=="id,attempt_id,observed_at,outcome,provider_deployment_id,evidence_hash" || columns[0]?.pk!==1 || [0,1,2,3,5].some(i=>columns[i]?.notnull!==1) || !unique || foreignKeys.length!==1 || foreignKeys[0]?.table!=="attempts" || foreignKeys[0]?.from!=="attempt_id" || foreignKeys[0]?.to!=="id" || db.prepare("PRAGMA foreign_key_check(web_reconciliation_events)").all().length!==0) return result("UNKNOWN");
    }
    const dispatchFields = version >= 2 ? "web_dispatches.dispatch_at, web_dispatches.provider_deployment_id" : "NULL AS dispatch_at, NULL AS provider_deployment_id";
    const dispatchJoin = version >= 2 ? "LEFT JOIN web_dispatches ON web_dispatches.attempt_id=attempts.id" : "";
    const baselineFields = version >= 3 ? "web_baselines.api_sha, web_baselines.api_deployment_id, web_baselines.web_sha, web_baselines.web_deployment_id" : "NULL AS api_sha, NULL AS api_deployment_id, NULL AS web_sha, NULL AS web_deployment_id";
    const baselineJoin = version >= 3 ? "LEFT JOIN web_baselines ON web_baselines.attempt_id=attempts.id" : "";
    const rows = db.prepare(`SELECT attempts.id, attempts.approval_id, attempts.state, attempts.created_at, approvals.sha, approvals.repository, approvals.project_id, approvals.environment_id, approvals.api_service_id, approvals.web_service_id, approvals.action, approvals.expires_at, ${dispatchFields}, ${baselineFields} FROM attempts LEFT JOIN approvals ON approvals.id=attempts.approval_id ${dispatchJoin} ${baselineJoin} ORDER BY attempts.created_at, attempts.id LIMIT 101`).all();
    if (rows.length > 100) return result("UNKNOWN");
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString() === value;
    const operations: { id: string; targetId?: string; state: string; sha: string; createdAt: string; approvalExpiresAt: string; projectWeb?: true; reapprovalAvailableAt?: string; dispatchAt?: string; providerDeploymentId?: string | null; dispatchProvenance?: "LOCAL_UNVERIFIED"; baseline?: WebBaseline & { provenance: "LOCAL_UNVERIFIED" } }[] = [];
    const confirmed: {targetId:string;scope:'WEB_ONLY'|'API_ONLY';sha:string;deploymentId:string}[]=[];
    const unresolvedApiTargets=new Set<string>();
    for (const row of rows) {
      if (typeof row.id !== "string" || !uuid.test(row.id) || !["PREPARED_NOT_EXECUTED", "RECONCILIATION_REQUIRED", ...(version >= 4 ? ["RECONCILED_SUCCESS", "RECONCILED_FAILURE"] : []), ...(version === 5 ? ["DISPATCH_RECORDED", "VERIFIED_SUCCESS"] : [])].includes(String(row.state)) || typeof row.sha !== "string" || !shaPattern.test(row.sha) || row.repository !== "BogdanCruceru/barrels-hub" || !date(row.created_at) || !date(row.expires_at)) return result("UNKNOWN");
      if (version === 5 && row.action === API_ACTION) {
        if (!hasValidApiJournal(db) || !new ApiReleaseJournal(db, 5, () => { throw Error('READ_ONLY'); }).inspect(String(row.id))) return result("UNKNOWN");
        if(includeConfirmed){
          if(isCompletedApiOperation(db,String(row.id))){
            const api=new ApiReleaseJournal(db,5,()=>{throw Error('READ_ONLY')}).inspect(String(row.id))!;
            confirmed.push({targetId:'commercial',scope:'API_ONLY',sha:api.candidate,deploymentId:api.steps.find(s=>s.kind==='DISPATCH')!.deploymentId!});
          }else if(!isSupersededApiOperation(db,String(row.id)))unresolvedApiTargets.add('commercial');
        }
        continue; // API operations have their own read-only view in the same journal.
      }
      const sharedTarget = version === 5 && row.action === sharedWebAction ? [target, clientTarget, commercialTarget].find(fixed => row.project_id === fixed.projectId && row.environment_id === fixed.environmentId && row.api_service_id === fixed.apiServiceId && row.web_service_id === fixed.webServiceId) : undefined;
      if (version === 5 && row.action === sharedWebAction && !sharedTarget) return result("UNKNOWN");
      if (row.action === clientWebAction && row.project_id === clientTarget.projectId && row.environment_id === clientTarget.environmentId && row.api_service_id === clientTarget.apiServiceId && row.web_service_id === clientTarget.webServiceId) { if (row.dispatch_at !== null || row.provider_deployment_id !== null || row.api_sha !== null) return result("UNKNOWN"); continue; }
      if (!sharedTarget && (row.project_id !== target.projectId || row.environment_id !== target.environmentId || row.api_service_id !== target.apiServiceId || row.web_service_id !== target.webServiceId || !["DEPLOY_EXACT_SHA", devtestWebAction].includes(String(row.action)))) return result("UNKNOWN");
      if (row.dispatch_at !== null && (!date(row.dispatch_at) || Date.parse(row.dispatch_at) < Date.parse(row.created_at) || Date.parse(row.dispatch_at) > Date.now() || ![devtestWebAction, sharedWebAction].includes(String(row.action)) || !["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED", "VERIFIED_SUCCESS", "RECONCILED_SUCCESS", "RECONCILED_FAILURE"].includes(String(row.state)))) return result("UNKNOWN");
      if (row.provider_deployment_id !== null && (row.dispatch_at === null || typeof row.provider_deployment_id !== "string" || !uuid.test(row.provider_deployment_id))) return result("UNKNOWN");
      const baseline = row.api_sha === null ? null : { apiSha: row.api_sha as string, apiDeploymentId: row.api_deployment_id as string, webSha: row.web_sha as string, webDeploymentId: row.web_deployment_id as string };
      if (baseline && (![devtestWebAction, sharedWebAction].includes(String(row.action)) || !validBaseline(baseline))) return result("UNKNOWN");
      if (sharedTarget && !baseline) return result("UNKNOWN");
      // A durable confirmation is consumed under the same ID as its fence.
      const projectWeb = sharedTarget && row.dispatch_at && row.id === row.approval_id && row.expires_at === row.dispatch_at;
      if (sharedTarget?.id === "commercial" && !projectWeb && (row.sha !== COMMERCIAL_IPHONE.candidate || baseline?.webSha !== COMMERCIAL_IPHONE.baseline || baseline.apiSha !== COMMERCIAL_IPHONE.baseline)) return result("UNKNOWN");
      if (row.state === "VERIFIED_SUCCESS" || row.state === "RECONCILED_SUCCESS" || row.state === "RECONCILED_FAILURE") {
        if ((version !== 4 && version !== 5) || ![devtestWebAction, sharedWebAction].includes(String(row.action)) || !baseline || !row.dispatch_at || !row.provider_deployment_id) return result("UNKNOWN");
        const terminal=db.prepare("SELECT id,observed_at,outcome,provider_deployment_id,evidence_hash FROM web_reconciliation_events WHERE attempt_id=? AND outcome IN ('VERIFIED_SUCCESS','RECONCILED_SUCCESS','RECONCILED_FAILURE') LIMIT 2").all(row.id);
        if(terminal.length!==1 || typeof terminal[0]?.id!=="string" || !uuid.test(terminal[0].id) || terminal[0].outcome!==row.state || terminal[0].provider_deployment_id!==row.provider_deployment_id || !date(terminal[0].observed_at) || Date.parse(terminal[0].observed_at)<Date.parse(row.dispatch_at as string) || Date.parse(terminal[0].observed_at)>Date.now() || typeof terminal[0].evidence_hash!=="string" || !/^[a-f0-9]{64}$/.test(terminal[0].evidence_hash)) return result("UNKNOWN");
        if(includeConfirmed&&row.state!=='RECONCILED_FAILURE')confirmed.push({targetId:sharedTarget?.id??'development-test',scope:'WEB_ONLY',sha:row.sha,deploymentId:row.provider_deployment_id as string});
        continue;
      }
      if (row.state === "DISPATCH_RECORDED" && (!sharedTarget || !row.dispatch_at)) return result("UNKNOWN");
      if (sharedTarget?.id === target.id && readDevtestWebSupersession(db, row.id)) continue;
      let reapprovalAvailableAt: string | undefined;
      if (sharedTarget?.id === "development-test" && row.state === "PREPARED_NOT_EXECUTED") {
        const approvals = db.prepare("SELECT created_at,expires_at FROM approvals WHERE action=? LIMIT 101").all(renewalAction(row.id));
        if (approvals.length > 100 || approvals.some(a => !date(a.created_at) || !date(a.expires_at) || Date.parse(a.created_at as string) > Date.now() || Date.parse(a.expires_at as string) <= Date.parse(a.created_at as string) || Date.parse(a.expires_at as string) - Date.parse(a.created_at as string) > 120000)) return result("UNKNOWN");
        reapprovalAvailableAt = new Date(Math.max(Date.parse(row.expires_at), ...approvals.map(a => Date.parse(a.expires_at as string)))).toISOString();
      }
      operations.push({ id: row.id, ...(sharedTarget ? { targetId: sharedTarget.id } : {}), ...(projectWeb ? { projectWeb: true as const } : {}), state: String(row.state), sha: row.sha, createdAt: row.created_at, approvalExpiresAt: row.expires_at, ...(reapprovalAvailableAt ? { reapprovalAvailableAt } : {}), ...(baseline ? { baseline: { ...baseline, provenance: "LOCAL_UNVERIFIED" as const } } : {}), ...(typeof row.dispatch_at === "string" ? { dispatchAt: row.dispatch_at, providerDeploymentId: row.provider_deployment_id as string | null, dispatchProvenance: "LOCAL_UNVERIFIED" as const } : {}) });
    }
    return { status: "AVAILABLE" as const, operations, authorizedToDeploy: false as const,
      ...(includeConfirmed?{confirmed,unresolvedApiTargets:[...unresolvedApiTargets],
        unresolvedWebTargets:[...new Set(operations.map(o=>o.targetId??'development-test'))]}:{}) };
  } catch { return result("UNKNOWN"); } finally { db?.close(); }
}

/** Fixed LocalAppData path; absence never creates directories or a journal. */
export function readDefaultDevtestPendingOperations(includeConfirmed = false) {
  const base = process.env.LOCALAPPDATA;
  if (process.platform !== "win32" || !base || !parse(base).root) return { status: "UNKNOWN" as const, operations: [], authorizedToDeploy: false as const };
  try {
    for (const path of [base, join(base,"BarrelHub"), join(base,"BarrelHub","UpdateManager"), join(base,"BarrelHub","UpdateManager","DevTest")]) {
      try { const stat=lstatSync(path); if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error(); accessSync(path, constants.R_OK); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "NO_JOURNAL" as const, operations: [], authorizedToDeploy: false as const }; throw error; }
    }
    return readDevtestPendingOperations(join(base,"BarrelHub","UpdateManager","DevTest","release-intents.sqlite"),includeConfirmed);
  } catch { return { status: "UNKNOWN" as const, operations: [], authorizedToDeploy: false as const }; }
}

/** Same protected path and read-only validation as Web; no real journal migration. */
export function readDefaultApiPendingOperations() {
 const existing=readDefaultDevtestPendingOperations();
 if(existing.status!=="AVAILABLE")return{status:existing.status,available:false,operations:[]};
 const base=process.env.LOCALAPPDATA;
 if(!base)return{status:"UNKNOWN",available:false,operations:[]};
 return readApiReleaseOperations(join(base,"BarrelHub","UpdateManager","DevTest","release-intents.sqlite"));
}
