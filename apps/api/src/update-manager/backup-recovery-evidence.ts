/** Offline metadata assessment only. Caller assertions are not authenticated evidence. */
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, open } from "node:fs/promises";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import type { Check } from "./validator";

type Status = "UNKNOWN" | "BLOCKED";
export type BackupRecoveryReport = { status: Status; authorizedToDeploy: false; provenance: "UNVERIFIED"; checks: Check[] };
type O = Record<string, unknown>;
const object = (v: unknown): v is O => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: readonly string[]): v is O => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const digest = (v: unknown) => v === null || typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const tri = (v: unknown) => v === null || typeof v === "boolean";
const timestamp = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const artifactNames = ["database", "files", "objectStorage", "auth", "manifest"] as const;
const coverageNames = ["database", "files", "objectStorage", "auth", "vault"] as const;
const artifact = (v: unknown): boolean => v === null || exact(v, ["present", "expectedSha256", "observedSha256"]) && tri(v.present) && digest(v.expectedSha256) && digest(v.observedSha256);
const restoreShape = (v: unknown): boolean => v === null || exact(v, ["instanceId", "backupId", "manifestSha256", "completedAt", "isolated", "outcome", "coverage"]) && typeof v.instanceId === "string" && v.instanceId.length <= 80 && typeof v.backupId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v.backupId) && digest(v.manifestSha256) && (v.completedAt === null || timestamp(v.completedAt)) && tri(v.isolated) && typeof v.outcome === "string" && ["SUCCESS", "FAILED", "UNKNOWN"].includes(v.outcome) && exact(v.coverage, coverageNames) && coverageNames.every(k => tri((v.coverage as O)[k]) || k === "vault" && (v.coverage as O)[k] === "NOT_APPLICABLE");

type LocalChecksum = Readonly<{ status: "MATCH" | "MISMATCH" | "UNKNOWN"; source: "LOCAL_FILE_BYTES_ONLY"; catalog: "READABLE" | "UNKNOWN"; observedAt: string; authorizedToDeploy: false }>;
const checkpointDir = "BarrelHub-DevTest-Checkpoint-20261110-125125-b26692c9186f450abea89d16178da68a";
const checkpointFile = "devtest-v20-2026-11-10T11-39-26-973Z-f13972db-991d-4ce2-b0c9-1b422b573868.dump";
const checkpointDigest = "8278a553efbe6aa765500526c74cc96c76777f24bfadd472d96ea97704f6abad";
const localProofs = new WeakSet<object>();
const checksumResult = (status: LocalChecksum["status"], catalog: LocalChecksum["catalog"] = "UNKNOWN", observedAt = new Date().toISOString()): LocalChecksum => Object.freeze({ status, source: "LOCAL_FILE_BYTES_ONLY", catalog, observedAt, authorizedToDeploy: false });
export const isKnownDevtestChecksum = (value: unknown): value is LocalChecksum => !!value && typeof value === "object" && localProofs.has(value);

/** Local bytes only; arbitrary paths or checksums do not make this a DevTest recovery proof. */
export async function inspectLocalBackupBytes(file: string, expected: string): Promise<LocalChecksum> {
  if (typeof file !== "string" || !isAbsolute(file) || !/^[a-f0-9]{64}$/.test(expected)) return checksumResult("UNKNOWN");
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const absolute = resolve(file), root = parse(absolute).root;
    const parts = relative(root, absolute).split(sep);
    let current = root;
    for (let i = 0; i < parts.length; i++) {
      current = join(current, parts[i]!);
      const info = await lstat(current);
      if (info.isSymbolicLink() || (i < parts.length - 1 ? !info.isDirectory() : !info.isFile())) return checksumResult("UNKNOWN");
    }
    const before = await lstat(absolute);
    handle = await open(absolute, "r");
    const opened = await handle.stat();
    const same = (a: typeof opened, b: typeof opened) => a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
    if (!same(before, opened) || opened.size < 1 || opened.size > 32 * 1024 * 1024) return checksumResult("UNKNOWN");
    const hash = createHash("sha256"), buffer = Buffer.allocUnsafe(64 * 1024);
    let size = 0;
    while (size < opened.size) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, opened.size - size), size);
      if (!bytesRead) return checksumResult("UNKNOWN");
      hash.update(buffer.subarray(0, bytesRead)); size += bytesRead;
    }
    const after = await handle.stat(), pathAfter = await lstat(absolute);
    if (!same(opened, after) || !same(opened, pathAfter) || pathAfter.isSymbolicLink()) return checksumResult("UNKNOWN");
    return checksumResult(hash.digest("hex") === expected ? "MATCH" : "MISMATCH");
  } catch { return checksumResult("UNKNOWN"); }
  finally { await handle?.close().catch(() => undefined); }
}

/** Offline catalog listing is not an isolated restore or a current backup. */
export async function inspectLocalBackupCatalog(file: string, expected: string): Promise<LocalChecksum> {
  const before = await inspectLocalBackupBytes(file, expected);
  if (before.status !== "MATCH") return before;
  const readable = await new Promise<boolean>(resolve => {
    let settled = false, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: boolean) => { if (settled) return; settled = true; if (timer) clearTimeout(timer); resolve(value); };
    try {
      const child = spawn("C:\\Program Files\\PostgreSQL\\17\\bin\\pg_restore.exe", ["--list", file], { shell: false, windowsHide: true, stdio: "ignore", env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } });
      timer = setTimeout(() => { try { child.kill(); } catch { /* Remains an unknown diagnostic. */ } finish(false); }, 5000);
      child.once("error", () => finish(false));
      child.once("close", (code, signal) => finish(code === 0 && signal === null));
    } catch { finish(false); }
  });
  const after = await inspectLocalBackupBytes(file, expected);
  if (after.status !== "MATCH") return checksumResult(after.status, "UNKNOWN", before.observedAt);
  return checksumResult("MATCH", readable ? "READABLE" : "UNKNOWN", before.observedAt);
}

/** Fixed local checkpoint; this evidence never proves target, freshness or restore. */
export async function collectKnownDevtestChecksum(): Promise<LocalChecksum> {
  const base = process.env.LOCALAPPDATA;
  // Offline tests use synthetic files through inspectLocalBackupBytes, never the operator's checkpoint.
  const value = !base || !isAbsolute(base) || process.env.VITEST ? checksumResult("UNKNOWN") : await inspectLocalBackupCatalog(join(base, checkpointDir, checkpointFile), checkpointDigest);
  localProofs.add(value);
  return value;
}

/** Hashes only caller-supplied in-memory chunks. It cannot authenticate a manifest or file. */
export function checkSuppliedArtifactDigest(chunks: unknown, expectedSha256: unknown, maxBytes: unknown): { status: Status; authorizedToDeploy: false; reason: string } {
  const result = (status: Status, reason: string) => ({ status, authorizedToDeploy: false as const, reason });
  if (chunks === null || expectedSha256 === null) return result("UNKNOWN", "BYTES_OR_CHECKSUM_MISSING");
  if (!Array.isArray(chunks) || chunks.length > 100000 || typeof expectedSha256 !== "string" || !digest(expectedSha256) || typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes < 0) return result("BLOCKED", "INVALID_INPUT");
  const hash = createHash("sha256"); let size = 0;
  for (const chunk of chunks) { if (!(chunk instanceof Uint8Array)) return result("BLOCKED", "INVALID_INPUT"); size += chunk.byteLength; if (!Number.isSafeInteger(size) || size > maxBytes) return result("UNKNOWN", "BYTE_LIMIT_EXCEEDED"); hash.update(chunk); }
  return hash.digest("hex") === expectedSha256 ? result("UNKNOWN", "MATCH_UNAUTHENTICATED") : result("BLOCKED", "CHECKSUM_MISMATCH");
}

/** No file, database, provider, network or deployment operations are performed. */
export function assessBackupRecovery(targetId: unknown, input: unknown, policy: unknown, now = new Date()): BackupRecoveryReport {
  const checks: Check[] = [];
  const add = (id: string, status: Status, message: string) => checks.push({ id, status, basis: "untrusted-declaration", message });
  const result = (): BackupRecoveryReport => ({ status: checks.some(c => c.status === "BLOCKED") ? "BLOCKED" : "UNKNOWN", authorizedToDeploy: false, provenance: "UNVERIFIED", checks });
  const target = typeof targetId === "string" ? APPROVED_READ_ONLY_TARGETS.find(x => x.id === targetId) : undefined;
  if (!target) { add("target", "BLOCKED", "Target is not in the approved registry."); return result(); }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || !exact(policy, ["maxBackupAgeMs", "maxRestoreAgeMs"]) || ![policy.maxBackupAgeMs, policy.maxRestoreAgeMs].every(v => v === null || typeof v === "number" && Number.isSafeInteger(v) && v > 0)) { add("policy", "BLOCKED", "Invalid clock or freshness policy."); return result(); }
  if (input === null) { add("backup", "UNKNOWN", "No evidence supplied."); return result(); }
  if (!exact(input, ["instanceId", "projectId", "environmentId", "backupId", "capturedAt", "artifacts", "restore", "recoveryPlan", "rollbackCompatible"]) || typeof input.instanceId !== "string" || typeof input.projectId !== "string" || typeof input.environmentId !== "string" || typeof input.backupId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(input.backupId) || !(input.capturedAt === null || timestamp(input.capturedAt)) || !exact(input.artifacts, artifactNames) || !artifactNames.every(k => artifact((input.artifacts as O)[k])) || !restoreShape(input.restore) || !tri(input.recoveryPlan) || !tri(input.rollbackCompatible)) { add("input", "BLOCKED", "Invalid metadata; no values are returned."); return result(); }
  if (input.instanceId !== target.id || input.projectId !== target.projectId || input.environmentId !== target.environmentId) add("identity", "BLOCKED", "Declared instance or Railway identity contradicts the approved target.");
  else add("identity", "UNKNOWN", "Identity matches declarations only; database and provider identity are unverified.");
  const fresh = (id: string, at: unknown, max: unknown) => {
    if (at === null || max === null) { add(id, "UNKNOWN", "Timestamp or operator-approved freshness limit is missing."); return; }
    const age = now.getTime() - Date.parse(at as string);
    add(id, "UNKNOWN", age < 0 || age > (max as number) ? "Timestamp is future or stale." : "Declared timestamp is within the limit but unverified.");
  };
  fresh("backup-freshness", input.capturedAt, policy.maxBackupAgeMs);
  const artifacts = input.artifacts as O;
  for (const name of artifactNames) {
    const a = artifacts[name];
    if (!object(a)) { add("artifact:" + name, "UNKNOWN", "Existence and integrity are unverified."); continue; }
    if (typeof a.expectedSha256 === "string" && typeof a.observedSha256 === "string" && a.expectedSha256 !== a.observedSha256) { add("artifact:" + name, "BLOCKED", "Declared checksum mismatch."); continue; }
    if (a.present === null) { add("artifact:" + name, "UNKNOWN", "Existence and integrity are unverified."); continue; }
    if (a.present === false) { add("artifact:" + name, "BLOCKED", "Required artifact declared missing."); continue; }
    add("artifact:" + name, "UNKNOWN", "Presence and checksum values are declarations, not verified file observations.");
  }
  if (input.restore === null) add("restore", "UNKNOWN", "No isolated restore evidence supplied.");
  else {
    const restore = input.restore as O, manifest = artifacts.manifest as O | null;
    if (restore.instanceId !== target.id || restore.backupId !== input.backupId || typeof restore.manifestSha256 === "string" && typeof manifest?.expectedSha256 === "string" && restore.manifestSha256 !== manifest.expectedSha256) add("restore-binding", "BLOCKED", "Restore declaration contradicts target, checkpoint or manifest identity.");
    else add("restore-binding", "UNKNOWN", "Restore identity and manifest binding are not authenticated.");
    if (restore.outcome === "FAILED" || restore.isolated === false) add("restore", "BLOCKED", "Restore failed or was not isolated.");
    else add("restore", "UNKNOWN", "Restore success and isolation are not independently verified.");
    fresh("restore-freshness", restore.completedAt, policy.maxRestoreAgeMs);
    if (typeof restore.completedAt === "string" && typeof input.capturedAt === "string" && Date.parse(restore.completedAt) < Date.parse(input.capturedAt)) add("restore-order", "BLOCKED", "Restore predates the declared checkpoint.");
    for (const name of coverageNames) add("restore-coverage:" + name, (restore.coverage as O)[name] === false ? "BLOCKED" : "UNKNOWN", "Restore scope and results require independent verification.");
  }
  for (const [id, value] of [["recovery-plan", input.recoveryPlan], ["rollback-compatibility", input.rollbackCompatible]] as const) add(id, value === false ? "BLOCKED" : "UNKNOWN", "Declaration alone cannot verify recovery or rollback compatibility.");
  add("provenance", "UNKNOWN", "No authenticated evidence, physical existence, complete storage coverage or restore is verified.");
  return result();
}
