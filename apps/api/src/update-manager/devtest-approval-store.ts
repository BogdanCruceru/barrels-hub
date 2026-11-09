import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, existsSync, accessSync, constants } from "node:fs";
import { join, parse } from "node:path";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

const target = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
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
