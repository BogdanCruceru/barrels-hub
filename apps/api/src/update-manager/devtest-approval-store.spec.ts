import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { DevtestApprovalStore, prepareDevtestJournalPath, readDevtestPendingOperations } from "./devtest-approval-store";
import { DatabaseSync } from "node:sqlite";
import { isTrustedBrowserObservation } from "./browser-oauth";
import { isTrustedGithubCandidate } from "./github-candidate";
const root = () => mkdtempSync(join(process.cwd(), ".approval-sqlite-test-"));
const sha = "a".repeat(40), start = Date.parse("2026-11-09T12:00:00.000Z");
describe("DevTest local durable intent journal", () => {
  it("atomically binds one Web-only approval and intent and rejects a duplicate after reopen", () => {
    const file=join(root(),"journal.sqlite"), one=new DevtestApprovalStore(file), two=new DevtestApprovalStore(file);
    try {
      const operation=one.recordDevtestWebOperation(sha,start+60000,"b".repeat(64),start);
      expect(operation).toMatchObject({state:"PREPARED_NOT_EXECUTED",scope:"WEB_ONLY",api:"UNCHANGED",authorizedToDeploy:false});
      expect(one.inspectIntent(operation.intentId)).toMatchObject({approvalId:operation.approvalId,sha,action:"PREPARE_DEVTEST_WEB_ONLY",evidenceHash:"b".repeat(64)});
      expect(()=>two.recordDevtestWebOperation(sha,start+60000,"b".repeat(64),start)).toThrow("INTENT_BLOCKED");
      const inspect=new DatabaseSync(file,{readOnly:true});try{expect(inspect.prepare("SELECT count(*) AS n FROM approvals").get()?.n).toBe(1);expect(inspect.prepare("SELECT count(*) AS n FROM attempts").get()?.n).toBe(1)}finally{inspect.close()}
      expect(()=>one.recordDevtestWebOperation("wrong",start+60000,"b".repeat(64),start)).toThrow("INVALID_APPROVAL");
    } finally {one.close();two.close()}
    const reopened=new DevtestApprovalStore(file);try{expect(()=>reopened.recordDevtestWebOperation(sha,start+60000,"b".repeat(64),start)).toThrow("INTENT_BLOCKED")}finally{reopened.close()}
  });
  it("reads no-journal, rejects corruption and fails closed under an exclusive writer", () => {
    const dir=root(), absent=join(dir,'missing.sqlite'); expect(readDevtestPendingOperations(absent)).toMatchObject({status:'NO_JOURNAL',authorizedToDeploy:false});
    const bad=join(dir,'bad.sqlite'); writeFileSync(bad,'synthetic-corrupt'); expect(readDevtestPendingOperations(bad)).toMatchObject({status:'UNKNOWN',authorizedToDeploy:false}); expect(readFileSync(bad,'utf8')).toBe('synthetic-corrupt');
    const file=join(dir,'journal.sqlite'), store=new DevtestApprovalStore(file); store.close();
    const lock=new DatabaseSync(file); try { lock.exec('BEGIN EXCLUSIVE'); expect(readDevtestPendingOperations(file)).toMatchObject({status:'UNKNOWN',authorizedToDeploy:false}); lock.exec('ROLLBACK'); } finally { lock.close(); }
    expect(readDevtestPendingOperations(file)).toMatchObject({status:'AVAILABLE',operations:[],authorizedToDeploy:false});
  });
  it("uses a dedicated path and rejects missing bases, non-files and junctions", () => {
    const base = root(), file = prepareDevtestJournalPath(base);
    expect(file).toBe(join(base, "BarrelHub", "UpdateManager", "DevTest", "release-intents.sqlite"));
    mkdirSync(file);
    expect(() => prepareDevtestJournalPath(base)).toThrow();
    expect(() => prepareDevtestJournalPath(join(root(), "missing"))).toThrow();
    const redirected = root(), destination = root();
    symlinkSync(destination, join(redirected, "BarrelHub"), "junction");
    expect(() => prepareDevtestJournalPath(redirected)).toThrow();
  });
  it("does not promote hand-crafted or simulated provider JSON to authenticated evidence", () => {
    expect(isTrustedGithubCandidate({ status: "VERIFIED_SOURCE", sha })).toBe(false);
    expect(isTrustedBrowserObservation({ provenance: "VERIFIED", source: "RAILWAY_OAUTH" }, "development-test")).toBe(false);
  });
  it("persists a bound approval and blocks a duplicate across reopen", () => {
    const file = join(root(), "journal.sqlite"), one = new DevtestApprovalStore(file);
    const approval = one.recordApproval(sha, start + 60000, "b".repeat(64), start);
    expect(approval.authorizedToDeploy).toBe(false);
    const intent = one.recordIntent(approval.id, sha, "b".repeat(64), start + 60000, start);
    expect(intent).toMatchObject({ state: "PREPARED_NOT_EXECUTED", authorizedToDeploy: false });
    expect(one.markUncertain(intent.id)).toEqual({ state: "RECONCILIATION_REQUIRED", authorizedToDeploy: false }); one.close();
    const two = new DevtestApprovalStore(file);
    expect(() => two.recordIntent(approval.id, sha, "b".repeat(64), start + 60000, start)).toThrow("INTENT_BLOCKED"); two.close();
    expect(readFileSync(file).includes(Buffer.from("synthetic-password"))).toBe(false);
  });
  it("rejects expiry, incorrect SHA and corrupted state without resetting it", () => {
    const dir = root(), file = join(dir, "journal.sqlite"), store = new DevtestApprovalStore(file);
    expect(() => store.recordApproval("bad", start + 60000, "b".repeat(64), start)).toThrow("INVALID_APPROVAL");
    const approval = store.recordApproval(sha, start + 1000, "b".repeat(64), start);
    expect(() => store.recordIntent(approval.id, sha, "b".repeat(64), start + 1000, start + 1001)).toThrow("INTENT_BLOCKED");
    expect(() => store.recordIntent(approval.id, "b".repeat(40), "b".repeat(64), start + 1000, start)).toThrow("INTENT_BLOCKED"); store.close();
    writeFileSync(file, "synthetic-corrupt"); expect(() => new DevtestApprovalStore(file)).toThrow(); expect(readFileSync(file, "utf8")).toBe("synthetic-corrupt");
  });
  it("recovers an interrupted transaction without publishing a partial intent", () => {
    const file = join(root(), "journal.sqlite"), store = new DevtestApprovalStore(file), approval = store.recordApproval(sha, start + 60000, "b".repeat(64), start);
    const script = `const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);d.exec('BEGIN IMMEDIATE');d.prepare('INSERT INTO attempts VALUES (?,?,?,?,?)').run('uncommitted',process.argv[2],'development-test:DEPLOY_EXACT_SHA:'+process.argv[3],'PREPARED_NOT_EXECUTED','synthetic');process.exit(0)`;
    const child = spawnSync(process.execPath, ["-e", script, file, approval.id, sha], { stdio: "ignore", timeout: 10000 }); expect(child.status).toBe(0);
    expect(store.recordIntent(approval.id, sha, "b".repeat(64), start + 60000, start).state).toBe("PREPARED_NOT_EXECUTED"); store.close();
  });
  it("fails closed while another process holds a write transaction", async () => {
    const file = join(root(), "journal.sqlite"), store = new DevtestApprovalStore(file), approval = store.recordApproval(sha, start + 60000, "b".repeat(64), start);
    const child = spawn(process.execPath, ["-e", `const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);d.exec('BEGIN IMMEDIATE');console.log('READY');process.stdin.once('data',()=>{d.exec('ROLLBACK');d.close();process.exit(0)})`, file], { stdio: ["pipe", "pipe", "ignore"] });
    try {
      await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => reject(Error("TIMEOUT")), 5000); child.stdout.once("data", () => { clearTimeout(timer); resolve(); }); child.once("error", reject); });
      expect(() => store.recordIntent(approval.id, sha, "b".repeat(64), start + 60000, start)).toThrow();
      const done = new Promise(resolve => child.once("exit", resolve)); child.stdin.end("stop"); expect(await done).toBe(0);
      expect(store.recordIntent(approval.id, sha, "b".repeat(64), start + 60000, start).state).toBe("PREPARED_NOT_EXECUTED");
    } finally { if (child.exitCode === null) child.kill(); store.close(); }
  }, 10000);
});
