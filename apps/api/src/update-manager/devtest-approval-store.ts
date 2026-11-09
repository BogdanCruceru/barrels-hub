import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, existsSync, accessSync, constants } from "node:fs";
import { join, parse } from "node:path";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

const target = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
const clientTarget = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "client-production")!;
const clientWebAction = "PREPARE_CLIENT_WEB_ONLY";
const devtestWebAction = "PREPARE_DEVTEST_WEB_ONLY";
const shaPattern = /^[a-f0-9]{40}$/;
const iso = (n: number) => new Date(n).toISOString();

/** Local operator declarations only: never supplies release authority. */
export class DevtestApprovalStore {
  private db: DatabaseSync;
  constructor(path: string) {
    const existed = existsSync(path);
    this.db = new DatabaseSync(path, { timeout: 0 });
    try {
      // Inspect existing mode without converting an existing journal in place.
      if (this.db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") throw Error("STORE_MODE_INVALID");
      this.db.exec("PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;");
      const check = this.db.prepare("PRAGMA quick_check").all();
      if (check.length !== 1 || check[0]?.quick_check !== "ok") throw Error("STORE_CORRUPT");
      const version = this.db.prepare("PRAGMA user_version").get()?.user_version;
      if (!existed && version === 0) this.db.exec("BEGIN IMMEDIATE; CREATE TABLE approvals (id TEXT PRIMARY KEY, repository TEXT NOT NULL, sha TEXT NOT NULL, project_id TEXT NOT NULL, environment_id TEXT NOT NULL, api_service_id TEXT NOT NULL, web_service_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, evidence_hash TEXT NOT NULL); CREATE TABLE attempts (id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, scope_key TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK(state IN ('PREPARED_NOT_EXECUTED','RECONCILIATION_REQUIRED')), created_at TEXT NOT NULL, FOREIGN KEY(approval_id) REFERENCES approvals(id)); PRAGMA user_version=1; COMMIT;");
      const approvals = this.db.prepare("PRAGMA table_info(approvals)").all(), attempts = this.db.prepare("PRAGMA table_info(attempts)").all();
      const index = this.db.prepare("PRAGMA index_list(attempts)").all().find(i => i.unique === 1 && i.origin === "u");
      const indexColumns = typeof index?.name === "string" ? this.db.prepare("SELECT name FROM pragma_index_info(?)").all(index.name) : [];
      if (this.db.prepare("PRAGMA user_version").get()?.user_version !== 1 || approvals.map(c => c.name).join(",") !== "id,repository,sha,project_id,environment_id,api_service_id,web_service_id,action,created_at,expires_at,evidence_hash" || attempts.map(c => c.name).join(",") !== "id,approval_id,scope_key,state,created_at" || indexColumns.length !== 1 || indexColumns[0]?.name !== "scope_key") throw Error("STORE_SCHEMA_INVALID");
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
  /** A separate durable key prevents a second Web-only preparation of the same SHA. */
  recordDevtestWebIntent(approvalId: string, sha: string, evidenceHash: string, expiresAt: number, now = Date.now()) {
    if (!shaPattern.test(sha) || !/^[a-f0-9-]{36}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now)) throw Error("INVALID_INTENT");
    const id = randomUUID(), scopeKey = `development-test:${devtestWebAction}:${sha}`;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const approval = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(approvalId);
      if (!approval || approval.repository !== "BogdanCruceru/barrels-hub" || approval.sha !== sha || approval.project_id !== target.projectId || approval.environment_id !== target.environmentId || approval.api_service_id !== target.apiServiceId || approval.web_service_id !== target.webServiceId || approval.action !== devtestWebAction || approval.evidence_hash !== evidenceHash || approval.expires_at !== iso(expiresAt) || expiresAt <= now) throw Error("APPROVAL_INVALID");
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?)").run(id, approvalId, scopeKey, "PREPARED_NOT_EXECUTED", iso(now));
      this.db.exec("COMMIT");
      return { id, state: "PREPARED_NOT_EXECUTED" as const, scope: "WEB_ONLY" as const, api: "UNCHANGED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
  }
  /** Atomically consume one bound intent before any simulated transport call. */
  claimDevtestWebIntent(id: string, approvalId: string, sha: string, evidenceHash: string, expiresAt: number, now = Date.now()) {
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    if (!uuid.test(id) || !uuid.test(approvalId) || !shaPattern.test(sha) || !/^[a-f0-9]{64}$/.test(evidenceHash) || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now) || expiresAt <= now) throw Error("INTENT_BLOCKED");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const intent = this.inspectIntent(id);
      const row = this.db.prepare("SELECT scope_key FROM attempts WHERE id=?").get(id);
      if (!intent || row?.scope_key !== `development-test:${devtestWebAction}:${sha}` || intent.state !== "PREPARED_NOT_EXECUTED" || intent.approvalId !== approvalId || intent.sha !== sha || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId || intent.action !== devtestWebAction || intent.evidenceHash !== evidenceHash || intent.expiresAt !== iso(expiresAt)) throw Error("INTENT_BLOCKED");
      const updated = this.db.prepare("UPDATE attempts SET state='RECONCILIATION_REQUIRED' WHERE id=? AND state='PREPARED_NOT_EXECUTED'").run(id);
      if (updated.changes !== 1) throw Error("INTENT_BLOCKED");
      this.db.exec("COMMIT");
      return { state: "RECONCILIATION_REQUIRED" as const, authorizedToDeploy: false as const };
    } catch { try { this.db.exec("ROLLBACK"); } catch { /* preserve original failure */ } throw Error("INTENT_BLOCKED"); }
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
    if (!row || (row.state !== "PREPARED_NOT_EXECUTED" && row.state !== "RECONCILIATION_REQUIRED")) return null;
    return { id: row.id, state: row.state, approvalId: row.approval_id, evidenceHash: row.evidence_hash, sha: row.sha, repository: row.repository, projectId: row.project_id, environmentId: row.environment_id, apiServiceId: row.api_service_id, webServiceId: row.web_service_id, action: row.action, expiresAt: row.expires_at };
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
  return new DevtestApprovalStore(file);
}

/** Reads an existing journal without creating, migrating or repairing it. */
export function readDevtestPendingOperations(file: string) {
  const result = (status: "NO_JOURNAL" | "UNKNOWN", operations: never[] = []) => ({ status, operations, authorizedToDeploy: false as const });
  let db: DatabaseSync | undefined;
  try {
    let stat; try { stat = lstatSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return result("NO_JOURNAL"); throw error; }
    if (!stat.isFile() || stat.isSymbolicLink()) return result("UNKNOWN");
    accessSync(file, constants.R_OK);
    db = new DatabaseSync(file, { readOnly: true, timeout: 0 });
    if (db.prepare("PRAGMA user_version").get()?.user_version !== 1 || db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") return result("UNKNOWN");
    const rows = db.prepare("SELECT attempts.id, attempts.state, attempts.created_at, approvals.sha, approvals.repository, approvals.project_id, approvals.environment_id, approvals.api_service_id, approvals.web_service_id, approvals.action, approvals.expires_at FROM attempts LEFT JOIN approvals ON approvals.id=attempts.approval_id ORDER BY attempts.created_at, attempts.id LIMIT 101").all();
    if (rows.length > 100) return result("UNKNOWN");
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString() === value;
    const operations: { id: string; state: string; sha: string; createdAt: string; approvalExpiresAt: string }[] = [];
    for (const row of rows) {
      if (typeof row.id !== "string" || !uuid.test(row.id) || !["PREPARED_NOT_EXECUTED", "RECONCILIATION_REQUIRED"].includes(String(row.state)) || typeof row.sha !== "string" || !shaPattern.test(row.sha) || row.repository !== "BogdanCruceru/barrels-hub" || !date(row.created_at) || !date(row.expires_at)) return result("UNKNOWN");
      if (row.action === clientWebAction && row.project_id === clientTarget.projectId && row.environment_id === clientTarget.environmentId && row.api_service_id === clientTarget.apiServiceId && row.web_service_id === clientTarget.webServiceId) continue;
      if (row.project_id !== target.projectId || row.environment_id !== target.environmentId || row.api_service_id !== target.apiServiceId || row.web_service_id !== target.webServiceId || !["DEPLOY_EXACT_SHA", devtestWebAction].includes(String(row.action))) return result("UNKNOWN");
      operations.push({ id: row.id, state: String(row.state), sha: row.sha, createdAt: row.created_at, approvalExpiresAt: row.expires_at });
    }
    return { status: "AVAILABLE" as const, operations, authorizedToDeploy: false as const };
  } catch { return result("UNKNOWN"); } finally { db?.close(); }
}

/** Fixed LocalAppData path; absence never creates directories or a journal. */
export function readDefaultDevtestPendingOperations() {
  const base = process.env.LOCALAPPDATA;
  if (process.platform !== "win32" || !base || !parse(base).root) return { status: "UNKNOWN" as const, operations: [], authorizedToDeploy: false as const };
  try {
    for (const path of [base, join(base,"BarrelHub"), join(base,"BarrelHub","UpdateManager"), join(base,"BarrelHub","UpdateManager","DevTest")]) {
      try { const stat=lstatSync(path); if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error(); accessSync(path, constants.R_OK); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "NO_JOURNAL" as const, operations: [], authorizedToDeploy: false as const }; throw error; }
    }
    return readDevtestPendingOperations(join(base,"BarrelHub","UpdateManager","DevTest","release-intents.sqlite"));
  } catch { return { status: "UNKNOWN" as const, operations: [], authorizedToDeploy: false as const }; }
}
