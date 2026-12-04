import { spawn } from "node:child_process";
import { request } from "node:https";
import { APPROVED_GITHUB_SOURCE_REFS, APPROVED_READ_ONLY_TARGETS, approvedGitHubRef, approvedWebOnlyTarget, passiveCatalogSelection, passiveCatalogSource, devtestCssCatalogRef } from "./approved-read-only-targets";
import { COMMERCIAL_IPHONE, matchesCommercialIphoneDiff } from './commercial-iphone-preparation';
import { isTrustedBrowserObservation } from "./browser-oauth";
import { invalidStatic, notStatic, staticIconInventory, unknownStatic, verifiedStatic, verifyStaticIconBlob, type StaticIconResult } from "./devtest-static-assets";
import { classifyDevtestWebBehavior, isDevtestCatalogAccentDelta, isPassiveCandidateCss, isPassiveCssValueDelta } from "./devtest-web-behavior";
import { collectGitHubCompatibility, collectGitHubPairedCompatibility } from "./github-compatibility-evidence";
import type { CatalogApiRelease } from "./catalog-api-release";
import { evidenceArchivePath, legacyDevtestCandidateRef, readVerifierPolicy } from './github-verifier-policy';
import { matchesClientIphoneDiff } from './client-iphone-policy';
import { createHash } from 'node:crypto';
import { API_CHANGED_FILES, COMMERCIAL_API_BEGIN as apiProfile } from './api-release-profile';

const REPO = "BogdanCruceru/barrels-hub", REPO_ID = 1332089315, REF = "refs/heads/codex/approval-no-self-20261030";
const REPO_PATH = "/repos/BogdanCruceru/barrels-hub";
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const COMPARE_PAGE_SIZE = 100, MAX_DEVTEST_COMPARE_COMMITS = 1000;
const pilotAccentPath = "apps/web/src/communications/communications.css";

function verifiedCssBlob(value: unknown, expected: unknown) {
  if (!obj(value) || !sha(expected) || value.sha !== expected || value.encoding !== "base64" ||
    typeof value.content !== "string" || typeof value.size !== "number" || !Number.isSafeInteger(value.size) ||
    value.size < 1 || value.size > 256000 || value.content.length > 360000) return null;
  const encoded = value.content.replace(/\r?\n/g, "");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== value.size || bytes.toString("base64") !== encoded ||
    createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex") !== expected) return null;
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
// These are the reviewed build-input blobs, not release-candidate SHAs.
const REVIEWED_WEB_INPUTS = Object.freeze({ dockerfile: "e2da41984f56ab70af4a30a8580260886068c0c4", caddy: "880806f58fe509b159e844b4fdf3d91ae1f693ac", legacyConfig: "55de7d3e510a3587f5b3f92838cdcffda0153c0b" });
type Evidence = { status: "VERIFIED_SOURCE" | "NOT_PUBLISHED" | "UNKNOWN" | "CONFIGURATION_REQUIRED"; approvedForRelease: false; authorizedToDeploy: false; repository: string; ref: string | null; sha: string | null; observedAt: string | null; expiresAt: string | null; instanceId: string };
const verifiedCandidates = new WeakSet<object>();
const verifiedWebDiffs = new WeakSet<object>();
const verifiedApiSources = new WeakSet<object>();
export const isTrustedApiSource = (v: unknown) => !!v && typeof v === 'object' && verifiedApiSources.has(v);
export function matchesApiSourceComparison(v: any): boolean {
  return !!v && v.base_commit?.sha === apiProfile.baseline && v.merge_base_commit?.sha === apiProfile.baseline &&
    v.status === 'ahead' && v.total_commits === 1 && v.ahead_by === 1 && v.behind_by === 0 &&
    Array.isArray(v.commits) && v.commits.length === 1 && v.commits[0]?.sha === apiProfile.candidate &&
    Array.isArray(v.files) && v.files.length === API_CHANGED_FILES.length &&
    v.files.every((f: any) => f && typeof f.filename === 'string' &&
      f.status === (f.filename === 'docs/COMMERCIAL-BEGIN-SAFE-LOGS-20261116.md' ? 'added' : 'modified')) &&
    JSON.stringify(v.files.map((f: any) => f.filename).sort()) === JSON.stringify(API_CHANGED_FILES);
}
/** Reuses fixed GCM/TLS GitHub readers; this is API evidence, never Web CI evidence. */
export async function collectVerifiedApiSource() {
  const start = Date.now(); let token: string | undefined;
  try {
    const proof = await readVerifiedGitHubCandidate(apiProfile.targetId, apiProfile.id);
    if (!isTrustedGithubCandidate(proof) || proof.status !== 'VERIFIED_SOURCE' || proof.sha !== apiProfile.candidate) return null;
    token = await credential();
    const comparison = await api(`${REPO_PATH}/compare/${apiProfile.baseline}...${apiProfile.candidate}?per_page=100`, token, 2 * 1024 * 1024);
    const after = await api(`${REPO_PATH}/git/ref/${apiProfile.ref.slice(5)}`, token);
    if (!matchesApiSourceComparison(comparison) || !assessGitHubResponses({ id: REPO_ID, full_name: REPO, private: true }, after, after, apiProfile.ref) ||
        after.object.sha !== apiProfile.candidate || Date.now() >= start + 30_000) return null;
    const result = Object.freeze({ profileId: apiProfile.id, sha: apiProfile.candidate, observedAt: start,
      evidence: 'SOURCE_VERIFIED_LOCAL_TEST_EVIDENCE_REQUIRES_OPERATOR_ACCEPTANCE',
      compatibilityHash: createHash('sha256').update(JSON.stringify({ candidate: apiProfile.candidate, baseline: apiProfile.baseline,
        files: API_CHANGED_FILES, localTests: { focused: 240, postgresTls: 17 }, referenceTests: 315 })).digest('hex') });
    verifiedApiSources.add(result); return result;
  } catch { return null; } finally { token = undefined; }
}
export const isTrustedGithubCandidate = (value: unknown) => !!value && typeof value === "object" && verifiedCandidates.has(value);
export const isTrustedDevtestWebDiff = (value: unknown) => !!value && typeof value === "object" && verifiedWebDiffs.has(value);
export const isTrustedWebOnlyDiff = isTrustedDevtestWebDiff;
const unknown = (instanceId: string, ref: string | null, status: "UNKNOWN" | "CONFIGURATION_REQUIRED" = "UNKNOWN"): Evidence => ({ status, approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: null, observedAt: null, expiresAt: null, instanceId });

/** Provider-shaped JSON alone cannot create authenticated evidence. */
export function assessGitHubResponses(repository: unknown, before: unknown, after: unknown, expectedRef = REF): string | null {
  if (!obj(repository) || repository.id !== REPO_ID || repository.full_name !== REPO || typeof repository.private !== 'boolean') return null;
  const check = (v: unknown) => obj(v) && v.ref === expectedRef && obj(v.object) && v.object.type === "commit" && sha(v.object.sha) ? v.object.sha : null;
  const first = check(before), second = check(after); return first && first === second ? first : null;
}

/** GitHub compare is capped at 300 files. A full path inventory is required. */
export function assessDevtestWebDiff(raw: unknown, base: string, candidate: string, maxCommits = MAX_DEVTEST_COMPARE_COMMITS): "WEB_FILES_ONLY" | "BLOCKED" | "UNKNOWN" {
  if (!sha(base) || !sha(candidate) || base === candidate || !obj(raw) || !obj(raw.base_commit) || !obj(raw.merge_base_commit) || raw.base_commit.sha !== base || raw.merge_base_commit.sha !== base || raw.status !== "ahead" || !Number.isSafeInteger(raw.total_commits) || (raw.total_commits as number) < 1 || (raw.total_commits as number) > maxCommits || raw.ahead_by !== raw.total_commits || raw.behind_by !== 0 || !Array.isArray(raw.commits) || raw.commits.length !== raw.total_commits || !raw.commits.every(commit => obj(commit) && sha(commit.sha)) || new Set(raw.commits.map(commit => commit.sha)).size !== raw.commits.length || raw.commits.at(-1).sha !== candidate || !Array.isArray(raw.files) || raw.files.length >= 300) return "UNKNOWN";
  if (!raw.files.length) return "BLOCKED";
  const names = new Set<string>();
  let outsideWeb = false;
  for (const file of raw.files) {
    if (!obj(file) || typeof file.filename !== "string" || file.filename.length > 1024 || /[\\\x00-\x1f\x7f]/.test(file.filename) || file.filename.split("/").some(part => !part || part === "." || part === "..") || !["added", "modified", "removed"].includes(String(file.status)) || names.has(file.filename)) return "UNKNOWN";
    names.add(file.filename);
    if (!(file.filename === "apps/web/index.html" || file.filename.startsWith("apps/web/src/") || file.filename.startsWith("apps/web/public/")) || /(?:^|\/)(?:migrations?|schema|infra|config)(?:[.\/_-]|$)|\.(?:sql|prisma)$/i.test(file.filename)) outsideWeb = true;
  }
  return outsideWeb ? "BLOCKED" : "WEB_FILES_ONLY";
}

/** GitHub returns the complete changed-file list only on page one, capped at 300.
 * Commit pages are combined only when all immutable comparison metadata agrees.
 * This validates shape; only the fixed transport below can create trusted proof. */
export function combineDevtestComparePages(pages: unknown[], base: string, candidate: string): Record<string, unknown> | null {
  if (!Array.isArray(pages) || !pages.length || !obj(pages[0])) return null;
  const first = pages[0], total = first.total_commits;
  if (!sha(base) || !sha(candidate) || base === candidate || !Number.isSafeInteger(total) || (total as number) < 1 || (total as number) > MAX_DEVTEST_COMPARE_COMMITS || !obj(first.base_commit) || first.base_commit.sha !== base || !obj(first.merge_base_commit) || first.merge_base_commit.sha !== base || first.status !== "ahead" || first.ahead_by !== total || first.behind_by !== 0 || !Array.isArray(first.files) || first.files.length >= 300 || pages.length !== Math.ceil((total as number) / COMPARE_PAGE_SIZE)) return null;
  const commits: unknown[] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!obj(page) || !obj(page.base_commit) || page.base_commit.sha !== base || !obj(page.merge_base_commit) || page.merge_base_commit.sha !== base || page.status !== first.status || page.total_commits !== total || page.ahead_by !== total || page.behind_by !== 0 || !Array.isArray(page.commits) || page.commits.length !== Math.min(COMPARE_PAGE_SIZE, (total as number) - i * COMPARE_PAGE_SIZE)) return null;
    commits.push(...page.commits);
  }
  const combined = { ...first, commits };
  return assessDevtestWebDiff(combined, base, candidate) === "UNKNOWN" ? null : combined;
}

/** A complete GitHub comparison can establish source parity only. The Web
 * behavior, running API build and live database compatibility remain unknown. */
export function assessDevtestApiSourceDiff(raw: unknown, apiSha: string, candidate: string): "MATCH" | "DIFFERENT" | "UNKNOWN" {
  if (!sha(apiSha) || !sha(candidate) || apiSha === candidate || !obj(raw) || !obj(raw.base_commit) || raw.base_commit.sha !== apiSha || !obj(raw.merge_base_commit) || raw.merge_base_commit.sha !== apiSha || raw.status !== "ahead" || !Number.isSafeInteger(raw.total_commits) || (raw.total_commits as number) < 1 || raw.ahead_by !== raw.total_commits || raw.behind_by !== 0 || !Array.isArray(raw.commits) || raw.commits.length !== 1 || !obj(raw.commits[0]) || !sha(raw.commits[0].sha) || raw.total_commits === 1 && raw.commits[0].sha !== candidate || !Array.isArray(raw.files) || raw.files.length >= 300) return "UNKNOWN";
  const names = new Set<string>();
  const safePath = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 1024 && !/[\\\x00-\x1f\x7f]/.test(value) && !value.split("/").some(part => !part || part === "." || part === "..");
  const apiPath = (path: string) => path.startsWith("apps/api/") || path.startsWith("packages/contracts/");
  let changed = false;
  for (const file of raw.files) {
    if (!obj(file) || !safePath(file.filename) || names.has(file.filename) || !["added", "modified", "removed", "renamed"].includes(String(file.status))) return "UNKNOWN";
    names.add(file.filename);
    if (file.status === "renamed" && !safePath(file.previous_filename)) return "UNKNOWN";
    if (apiPath(file.filename) || file.status === "renamed" && apiPath(file.previous_filename as string)) changed = true;
  }
  return changed ? "DIFFERENT" : "MATCH";
}

/** Check the candidate's immutable source trees. A match is configuration
 * evidence only: it says nothing about Web/API or recovery compatibility. */
export function assessDevtestBuildTrees(commit: unknown, root: unknown, apps: unknown, web: unknown, candidate: string): "MATCH" | "UNKNOWN" {
  if (!sha(candidate) || !obj(commit) || commit.sha !== candidate || !obj(commit.tree) || !sha(commit.tree.sha)) return "UNKNOWN";
  const tree = (value: unknown, expected: string) => obj(value) && value.sha === expected && value.truncated === false && Array.isArray(value.tree) && value.tree.every(entry => obj(entry) && typeof entry.path === "string" && !entry.path.includes("/") && !/[\\\x00-\x1f\x7f]/.test(entry.path)) && new Set(value.tree.map(entry => entry.path)).size === value.tree.length ? value.tree as Record<string, unknown>[] : null;
  const top = tree(root, commit.tree.sha);
  const item = (entries: Record<string, unknown>[] | null, path: string) => entries?.find(entry => entry.path === path);
  const blob = (entry: Record<string, unknown> | undefined, expected: string) => entry?.type === "blob" && entry.mode === "100644" && entry.sha === expected;
  const appsEntry = item(top, "apps");
  if (!top || item(top, "railway.toml") || item(top, "railway.json") || !blob(item(top, "Dockerfile.web"), REVIEWED_WEB_INPUTS.dockerfile) || !blob(item(top, "Caddyfile"), REVIEWED_WEB_INPUTS.caddy) || appsEntry?.type !== "tree" || !sha(appsEntry.sha)) return "UNKNOWN";
  const appsTree = tree(apps, appsEntry.sha), webEntry = item(appsTree, "web");
  if (!appsTree || item(appsTree, "railway.toml") || item(appsTree, "railway.json") || webEntry?.type !== "tree" || !sha(webEntry.sha)) return "UNKNOWN";
  const webTree = tree(web, webEntry.sha);
  return webTree && !item(webTree, "railway.json") && blob(item(webTree, "railway.toml"), REVIEWED_WEB_INPUTS.legacyConfig) ? "MATCH" : "UNKNOWN";
}

async function readDevtestBuildTrees(candidate: string, token: string, valid: () => boolean): Promise<"MATCH" | "UNKNOWN"> {
  try {
    if (!valid()) return "UNKNOWN";
    const commit = await api(`${REPO_PATH}/git/commits/${candidate}`, token);
    if (!obj(commit) || commit.sha !== candidate || !obj(commit.tree) || !sha(commit.tree.sha)) return "UNKNOWN";
    if (!valid()) return "UNKNOWN";
    const root = await api(`${REPO_PATH}/git/trees/${commit.tree.sha}`, token);
    const findTree = (value: unknown, name: string) => obj(value) && Array.isArray(value.tree) ? value.tree.find(entry => obj(entry) && entry.path === name && entry.type === "tree" && sha(entry.sha))?.sha : null;
    const appsId = findTree(root, "apps"); if (!sha(appsId)) return "UNKNOWN";
    if (!valid()) return "UNKNOWN";
    const apps = await api(`${REPO_PATH}/git/trees/${appsId}`, token), webId = findTree(apps, "web"); if (!sha(webId) || !valid()) return "UNKNOWN";
    return assessDevtestBuildTrees(commit, root, apps, await api(`${REPO_PATH}/git/trees/${webId}`, token), candidate);
  } catch { return "UNKNOWN"; }
}

/** Verify the immutable candidate tree, file modes, blob identities and bytes.
 * No name or blob URL supplied by the browser is used for a request. */
async function readDevtestStaticIcons(compare: unknown, candidate: string, token: string, valid: () => boolean): Promise<StaticIconResult> {
  const files = staticIconInventory(compare);
  if (files === undefined) return unknownStatic;
  if (files === null) return notStatic;
  try {
    if (!valid()) return unknownStatic;
    const commit = await api(`${REPO_PATH}/git/commits/${candidate}`, token);
    if (!obj(commit) || commit.sha !== candidate || !obj(commit.tree) || !sha(commit.tree.sha)) return unknownStatic;
    const readTree = async (id: string): Promise<Record<string, unknown>[] | null> => {
      if (!valid()) return null;
      const tree = await api(`${REPO_PATH}/git/trees/${id}`, token);
      if (!obj(tree) || tree.sha !== id || tree.truncated !== false || !Array.isArray(tree.tree) || !tree.tree.every(e => obj(e) && typeof e.path === "string" && !e.path.includes("/") && !/[\\\x00-\x1f\x7f]/.test(e.path)) || new Set(tree.tree.map(e => e.path)).size !== tree.tree.length) return null;
      return tree.tree as Record<string, unknown>[];
    };
    const child = (entries: Record<string, unknown>[] | null, name: string) => entries?.find(e => e.path === name && e.type === "tree" && e.mode === "040000" && sha(e.sha))?.sha;
    const root = await readTree(commit.tree.sha), appsId = child(root, "apps"); if (!sha(appsId)) return unknownStatic;
    const apps = await readTree(appsId), webId = child(apps, "web"); if (!sha(webId)) return unknownStatic;
    const web = await readTree(webId), publicId = child(web, "public"); if (!sha(publicId)) return unknownStatic;
    const publicTree = await readTree(publicId); if (!publicTree) return unknownStatic;
    for (const file of files) {
      const entry = publicTree.find(e => e.path === file.name);
      if (!entry || entry.type !== "blob" || entry.mode !== "100644" || entry.sha !== file.blob) return unknownStatic;
      if (!valid()) return unknownStatic;
      const content = verifyStaticIconBlob(await api(`${REPO_PATH}/git/blobs/${file.blob}`, token, 2 * 1024 * 1024), file);
      if (content === "UNKNOWN") return unknownStatic;
      if (content === "INVALID_PNG") return invalidStatic;
    }
    return valid() ? verifiedStatic : unknownStatic;
  } catch { return unknownStatic; }
}

/** Only the already reviewed one-line diagnostic candidate can prove this narrow scope. */
export function assessDevtestReadinessMarker(raw: unknown, base: string, candidate: string): boolean {
  if (base !== "f2b73e6992f38c5693dbb401bc4f339f3b630551" || candidate !== "b11f5ff60486771beafc87734e4f55bef94d020d" || assessDevtestWebDiff(raw, base, candidate) !== "WEB_FILES_ONLY" || !obj(raw) || !Array.isArray(raw.files) || raw.files.length !== 1) return false;
  const file=raw.files[0];
  if (!obj(file) || file.filename!=="apps/web/index.html" || file.status!=="modified" || file.additions!==1 || file.deletions!==0 || file.changes!==1 || typeof file.patch!=="string" || file.patch.length>4096) return false;
  const lines=file.patch.split("\n"), added=lines.filter(line=>line.startsWith("+")&&!line.startsWith("+++")), removed=lines.filter(line=>line.startsWith("-")&&!line.startsWith("---"));
  return added.length===1 && removed.length===0 && added[0]!.slice(1).trim()==='<meta name="barrelhub-release-probe" content="web-only-candidate-20261110" />';
}

/** Fixed GCM invocation. Credential output is bounded, parsed in memory, never logged or persisted. */
function credential(): Promise<string> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, PATH: "C:\\Program Files\\Git\\ucrt64\\bin;C:\\Windows\\System32", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never", GIT_TRACE: "0", GIT_CURL_VERBOSE: "0" };
    const child = spawn("C:\\Program Files\\Git\\cmd\\git.exe", ["-c", "credential.helper=", "-c", "credential.helper=manager", "credential", "fill"], { cwd: "C:\\Program Files\\Git", env, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let data = "", failed = false; const timer = setTimeout(() => { failed = true; child.kill(); }, 10_000);
    child.stdout.setEncoding("utf8"); child.stdout.on("data", (s: string) => { data += s; if (data.length > 16384) { failed = true; child.kill(); } });
    child.on("error", () => { clearTimeout(timer); reject(new Error("CREDENTIAL_UNAVAILABLE")); });
    child.on("close", code => { clearTimeout(timer); const lines = data.split(/\r?\n/), values = lines.filter(x => x.startsWith("password=")); const token = values.length === 1 ? values[0]!.slice(9) : ""; data = ""; if (failed || code !== 0 || !lines.includes("protocol=https") || !lines.includes("host=github.com") || !/^[\x21-\x7e]{1,8192}$/.test(token)) reject(new Error("CREDENTIAL_UNAVAILABLE")); else resolve(token); });
    child.stdin.on("error", () => {}); child.stdin.end("protocol=https\nhost=github.com\n\n");
  });
}

class GitHubNotFound extends Error {}
export function readGitHubApiJson(path: string, token: string, maxBytes = 131072, allowMissing = false): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "api.github.com", port: 443, path, method: "GET", rejectUnauthorized: true, minVersion: "TLSv1.2", timeout: 10_000, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "Update-Manager-Read-Only", "x-github-api-version": "2022-11-28" } }, res => {
      const parts: Buffer[] = []; let size = 0; res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > maxBytes) req.destroy(); else parts.push(chunk); });
      res.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); res.on("end", () => { try { if (res.statusCode === 404) { if (allowMissing) resolve(null); else reject(new GitHubNotFound()); return; } if (res.statusCode !== 200) throw new Error(); resolve(JSON.parse(Buffer.concat(parts).toString("utf8"))); } catch { reject(new Error("GITHUB_UNAVAILABLE")); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); req.end();
  });
}
/** Reuse the local GitHub reader without passing its credential to callers. */
export async function withLocalGitHubReader<T>(read: (get: (path: string, limit?: number) => Promise<unknown>) => Promise<T>): Promise<T> {
  const token = await credential();
  return read((path, limit) => readGitHubApiJson(path, token, limit));
}
export async function readVerifiedGitHubPairedCompatibility(offer: CatalogApiRelease, catalogRevision: string, valid: () => boolean) {
  try {
    if (!valid()) return null;
    return await collectGitHubPairedCompatibility(offer, catalogRevision, await credential(), valid);
  } catch { return null; }
}

/** Exports a local receipt only through the same authenticated CI reader used by Desktop. */
export async function exportDevtestCompatibilityReceipt(candidate: string, apiSha: string, runId: number, profile: string,
  sourceRef?: string, webBaselineSha?: string) {
  const ref = profile === 'css' ? devtestCssCatalogRef : profile === 'legacy' ? legacyDevtestCandidateRef
    : profile === 'catalog' && sourceRef && passiveCatalogSource(sourceRef) && sha(webBaselineSha) ? sourceRef : null;
  if (!ref || (profile !== 'catalog' && (sourceRef !== undefined || webBaselineSha !== undefined))) throw Error('EVIDENCE_SOURCE_UNAPPROVED');
  const path = evidenceArchivePath(candidate, ref);
  if (!sha(apiSha) || !Number.isSafeInteger(runId) || runId < 1) throw Error('EVIDENCE_SOURCE_UNAPPROVED');
  let receipt: unknown;
  const evidence = await collectGitHubCompatibility(candidate, apiSha, await credential(), () => true, ref,
    { runId, save: value => { receipt = value; } }, webBaselineSha);
  if (evidence.status !== 'VERIFIED' || !receipt) throw Error(evidence.reason);
  return { path, receipt };
}
const api = readGitHubApiJson;

async function apiRequestForSource(apiSha: string, candidate: string, token: string, valid: () => boolean): Promise<unknown> {
  if (!valid()) return null;
  return api(`${REPO_PATH}/compare/${apiSha}...${candidate}?per_page=1`, token, 2 * 1024 * 1024);
}

/** The only verified path uses the fixed credential helper and TLS transport above. */
export async function readVerifiedGitHubCandidate(instanceId: string = "development-test", selection: string = "source", operation = false, catalogRef?: string): Promise<Evidence> {
  operation = operation && !!approvedWebOnlyTarget(instanceId);
  if (!Object.hasOwn(APPROVED_GITHUB_SOURCE_REFS, instanceId)) return unknown(instanceId, null);
  const ref = approvedGitHubRef(instanceId, selection, operation ? catalogRef : undefined);
  if (!ref) return unknown(instanceId, null, "CONFIGURATION_REQUIRED");
  // Paths derive only from the fixed registry, never from browser input.
  const refPath = `${REPO_PATH}/git/ref/${ref.slice("refs/".length)}`;
  const start = Date.now(); let token: string | undefined;
  try {
    token = await credential(); const repository = await api(REPO_PATH, token);
    let before: unknown;
    try { before = await api(refPath, token); }
    catch (error) {
      if (selection === "source" || !(error instanceof GitHubNotFound)) return unknown(instanceId, ref);
      // A private GitHub repo may mask permission failures as 404. Confirm that
      // this credential can read the known source ref, then repeat the absence.
      const sourceRef = approvedGitHubRef(instanceId), sourcePath = sourceRef && `${REPO_PATH}/git/ref/${sourceRef.slice("refs/".length)}`;
      if (!sourceRef || !sourcePath) return unknown(instanceId, ref);
      const sourceBefore = await api(sourcePath, token);
      if (!assessGitHubResponses(repository, sourceBefore, sourceBefore, sourceRef)) return unknown(instanceId, ref);
      try { await api(refPath, token); return unknown(instanceId, ref); } catch (second) { if (!(second instanceof GitHubNotFound)) return unknown(instanceId, ref); }
      const sourceAfter = await api(sourcePath, token), end = Date.now();
      if (!assessGitHubResponses(repository, sourceBefore, sourceAfter, sourceRef) || end < start || (!operation && end - start >= 30_000)) return unknown(instanceId, ref);
      const absent: Evidence = { status: "NOT_PUBLISHED", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: null, observedAt: new Date(start).toISOString(), expiresAt: operation ? null : new Date(start + 30_000).toISOString(), instanceId };
      verifiedCandidates.add(absent); return absent;
    }
    const first = assessGitHubResponses(repository, before, before, ref);
    if (!first) return unknown(instanceId, ref);
    const object = await api(`${REPO_PATH}/git/commits/${first}`, token), after = await api(refPath, token);
    const commit = assessGitHubResponses(repository, before, after, ref), end = Date.now();
    if (!commit || !obj(object) || object.sha !== commit || end < start || (!operation && end - start >= 30_000)) return unknown(instanceId, ref);
    const result: Evidence = { status: "VERIFIED_SOURCE", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: commit, observedAt: new Date(start).toISOString(), expiresAt: operation ? null : new Date(start + 30_000).toISOString(), instanceId }; verifiedCandidates.add(result); return result;
  } catch { return unknown(instanceId, ref); } finally { token = undefined; }
}

/** Fixed target, current Railway Web SHA and allowlisted ref; never accepts JSON as proof. */
async function collectVerifiedWebOnlyDiff(targetId: unknown, candidateProof: unknown, railwayProof: unknown, selection: string, sessionExpiresAt: number | undefined, validSession: () => boolean, commercialPreparation=false, catalogRef?: string) {
  const target = commercialPreparation && targetId==='commercial' ? APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial') : approvedWebOnlyTarget(targetId), gh = candidateProof as Evidence | undefined, rail = railwayProof as Record<string, any> | undefined;
  if (!target) return { status: "UNKNOWN" as const, authorizedToDeploy: false as const };
  const ref = approvedGitHubRef(target.id, selection, catalogRef);
  const operation = rail?.source === "RAILWAY_PROJECT_TOKEN";
  const passiveCatalog = selection === passiveCatalogSelection;
  if (passiveCatalog && !operation) return { status: "UNKNOWN" as const, authorizedToDeploy: false as const };
  const now = Date.now(), fresh = (start: unknown, end: unknown) => typeof start === "string" && Number.isFinite(Date.parse(start)) && Date.parse(start) <= now &&
    (operation || typeof end === "string" && Number.isFinite(Date.parse(end)) && Date.parse(end) > now && Date.parse(end) - Date.parse(start) <= 30000 && Date.parse(end) <= (sessionExpiresAt ?? 0));
  const unknown = () => ({ status: "UNKNOWN" as const, authorizedToDeploy: false as const });
  if (!ref || !operation && (!Number.isSafeInteger(sessionExpiresAt) || (sessionExpiresAt ?? 0) <= now) || !validSession() || !gh || !isTrustedGithubCandidate(gh) || gh.instanceId !== target.id || gh.repository !== REPO || gh.ref !== ref || gh.status !== "VERIFIED_SOURCE" || !sha(gh.sha) || gh.authorizedToDeploy !== false || gh.approvedForRelease !== false || !fresh(gh.observedAt, gh.expiresAt) || !rail || !isTrustedBrowserObservation(rail, target.id) || rail.instanceId !== target.id || rail.projectId !== target.projectId || rail.environmentId !== target.environmentId || rail.source !== (operation ? "RAILWAY_PROJECT_TOKEN" : "RAILWAY_OAUTH") || rail.provenance !== "VERIFIED" || rail.authorizedToDeploy !== false || rail.services?.web?.serviceId !== target.webServiceId || rail.services?.web?.state !== "SUCCESS" || !sha(rail.services?.web?.sha) || !fresh(rail.observedAt, rail.expiresAt)) return unknown();
  const base = rail.services.web.sha as string, candidate = gh.sha, started = now;
  if(commercialPreparation && !passiveCatalog && (candidate!==COMMERCIAL_IPHONE.candidate || base!==COMMERCIAL_IPHONE.baseline || rail.services?.api?.serviceId!==target.apiServiceId || rail.services.api.state!=='SUCCESS' || !uuid(rail.services.api.id) || rail.services.api.sha!==COMMERCIAL_IPHONE.baseline))return unknown();
  if (base === candidate) return unknown();
  const expires = () => Math.min(Date.parse(gh.expiresAt!), Date.parse(rail.expiresAt), sessionExpiresAt ?? 0, started + 30000);
  const valid = () => validSession() && (operation || Date.now() < expires());
  let token: string | undefined;
  try {
    token = await credential();
    const repository = await api(REPO_PATH, token), path = `${REPO_PATH}/git/ref/${ref.slice("refs/".length)}`;
    const paged = target.id === "development-test" || passiveCatalog;
    const compareLimit = paged ? 2 * 1024 * 1024 : 131072;
    const before = await api(path, token), first = await api(`${REPO_PATH}/compare/${base}...${candidate}?per_page=100`, token, compareLimit);
    let compare: unknown = first;
    if (paged) {
      if (!obj(first) || !Number.isSafeInteger(first.total_commits) || (first.total_commits as number) < 1 || (first.total_commits as number) > MAX_DEVTEST_COMPARE_COMMITS || !Array.isArray(first.files) || first.files.length >= 300) return unknown();
      const pages: unknown[] = [first];
      for (let page = 2; page <= Math.ceil((first.total_commits as number) / COMPARE_PAGE_SIZE); page++) {
        if (!valid()) return unknown();
        pages.push(await api(`${REPO_PATH}/compare/${base}...${candidate}?per_page=100&page=${page}`, token, compareLimit));
      }
      compare = combineDevtestComparePages(pages, base, candidate);
    }
    // The full provider inventory is validated before separating only exact-byte
    // approved CI inputs. API, contracts, manifests and arbitrary tools stay blocked.
    let reviewedCiFiles = 0;
    let legacyCiPolicy: Awaited<ReturnType<typeof readVerifierPolicy>> = null;
    if (!passiveCatalog && target.id === 'development-test' && obj(compare) && Array.isArray(compare.files) && assessDevtestWebDiff(compare, base, candidate) === 'BLOCKED') {
      const ci = compare.files.filter((f: any) => obj(f) && (f.filename === '.github/workflows/devtest-web-compatibility.yml' || typeof f.filename === 'string' && f.filename.startsWith('tools/devtest-web-evidence/')));
      if (ci.length && ref !== devtestCssCatalogRef) {
        legacyCiPolicy = await readVerifierPolicy((path, limit) => api(path, token!, limit));
        if (!legacyCiPolicy) return unknown();
        const sourceFiles = legacyCiPolicy.legacySourceFiles;
        const checked = await Promise.all(ci.map(async (f: any) => {
          const expected = sourceFiles[f.filename];
          if (!expected || !['added', 'modified'].includes(f.status) || !sha(f.sha) || !valid()) return false;
          const blob = await api(`${REPO_PATH}/git/blobs/${f.sha}`, token!, 512000);
          return blob?.sha === f.sha && blob.encoding === 'base64' && typeof blob.content === 'string' && blob.size <= 256000 && createHash('sha256').update(Buffer.from(blob.content.replace(/\n/g, ''), 'base64')).digest('hex') === expected;
        }));
        if (checked.every(Boolean)) { reviewedCiFiles = ci.length; const excluded = new Set(ci); compare = { ...compare, files: compare.files.filter(f => !excluded.has(f)) }; }
      }
    }
    const status = assessDevtestWebDiff(compare, base, candidate, paged ? MAX_DEVTEST_COMPARE_COMMITS : COMPARE_PAGE_SIZE);
    if (status === "UNKNOWN") return unknown();
    const apiService = rail.services?.api, apiBound = (target.id === "development-test" || operation) && status === "WEB_FILES_ONLY" && apiService?.serviceId === target.apiServiceId && apiService?.state === "SUCCESS" && uuid(apiService?.id) && sha(apiService?.sha);
    const apiSource = async (): Promise<"MATCH" | "DIFFERENT" | "UNKNOWN"> => {
      if (!apiBound || !valid()) return "UNKNOWN";
      if (apiService.sha === candidate) return "MATCH";
      try { return assessDevtestApiSourceDiff(await apiRequestForSource(apiService.sha, candidate, token!, valid), apiService.sha, candidate); } catch { return "UNKNOWN"; }
    };
    const clientIphone = target.id === "client-production" && matchesClientIphoneDiff(compare, base, candidate);
    const commercialIphone = commercialPreparation && matchesCommercialIphoneDiff(compare, base, candidate);
    // A complete passive-only diff preserves the current build inputs.
    const webBehavior = paged && status === "WEB_FILES_ONLY" && obj(compare) ? classifyDevtestWebBehavior(compare.files) : null;
    const buildInputs = passiveCatalog
      ? Promise.resolve(webBehavior?.status === "BEHAVIOR" && webBehavior.categories.join() === "CSS" ? "MATCH" as const : "UNKNOWN" as const)
      : target.id === "development-test" && status === "WEB_FILES_ONLY"
      ? readDevtestBuildTrees(candidate, token, valid)
      : Promise.resolve((clientIphone || commercialIphone) ? "MATCH" as const : "UNKNOWN" as const);
    const [reviewedBuildInputs, apiSourceParity, staticIcons] = await Promise.all([buildInputs, apiSource(),
      !passiveCatalog && target.id === "development-test" && status === "WEB_FILES_ONLY" ? readDevtestStaticIcons(compare, candidate, token, valid) : Promise.resolve(unknownStatic)]);
    let passiveCss: 'VERIFIED' | 'UNKNOWN' = 'UNKNOWN';
    if (webBehavior?.status === 'BEHAVIOR' && webBehavior.categories.includes('CSS') && obj(compare) && Array.isArray(compare.files)) {
      const cssFiles = compare.files.filter((f: any) => f.filename.endsWith('.css'));
      const css = await Promise.all(cssFiles.map(async (f: any) => {
        if (!sha(f.sha) || !valid()) return false;
        const blob = await api(`${REPO_PATH}/git/blobs/${f.sha}`, token!, 512000);
        if (passiveCatalog) {
          if (f.status !== "modified" || f.previous_filename ||
              !/^apps\/web\/src\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.css$/.test(f.filename)) return false;
          const next = verifiedCssBlob(blob, f.sha);
          const prior = await api(`${REPO_PATH}/contents/${f.filename}?ref=${base}`, token!, 512000);
          const previous = prior?.type === "file" && prior.path === f.filename ? verifiedCssBlob(prior, prior.sha) : null;
          return valid() && previous !== null && next !== null && isPassiveCssValueDelta(previous, next);
        }
        if (blob?.sha === f.sha && blob.encoding === 'base64' && typeof blob.content === 'string' && blob.size <= 256000 &&
          isPassiveCandidateCss(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(blob.content.replace(/\n/g, ''), 'base64')))) return true;
        if (ref !== devtestCssCatalogRef || status !== "WEB_FILES_ONLY" || webBehavior.categories.join() !== "CSS" ||
          reviewedCiFiles !== 0 || cssFiles.length !== 1 || f.filename !== pilotAccentPath || f.status !== "modified" ||
          f.additions !== 1 || f.deletions !== 1 || !valid()) return false;
        // The narrow legacy rule uses authenticated complete bytes on both sides.
        const next = verifiedCssBlob(blob, f.sha);
        if (next === null) return false;
        const prior = await api(`${REPO_PATH}/contents/${pilotAccentPath}?ref=${base}`, token!, 512000);
        if (!valid() || prior?.type !== "file" || prior.path !== pilotAccentPath) return false;
        const previous = verifiedCssBlob(prior, prior.sha);
        return previous !== null && isDevtestCatalogAccentDelta(previous, next);
      }));
      if (css.length && css.every(Boolean)) passiveCss = 'VERIFIED';
    }
    const compatibility = apiBound && (webBehavior?.status === "BEHAVIOR" || operation && target.id !== "development-test") &&
      (!passiveCatalog || passiveCss === "VERIFIED") &&
      apiSourceParity === "MATCH" && reviewedBuildInputs === "MATCH"
      ? await collectGitHubCompatibility(candidate, apiService.sha, token, valid, passiveCatalog || target.id !== "development-test" || ref === devtestCssCatalogRef ? ref : undefined,
        undefined, passiveCatalog ? base : undefined) : null;
    const after = await api(path, token);
    if (!valid() || Date.now() < started || assessGitHubResponses(repository, before, after, ref) !== candidate ||
        (legacyCiPolicy && !await legacyCiPolicy.isCurrent())) return unknown();
    const proof = Object.freeze({ status, clientIphone, ...(commercialPreparation ? { commercialIphone } : {}), reviewedCiFiles, staticReadinessMarkerOnly: assessDevtestReadinessMarker(compare,base,candidate), staticIcons, webBehavior, passiveCss, compatibility, reviewedBuildInputs, apiSourceParity, apiSourceSha: apiBound || commercialPreparation ? apiService.sha : null, apiSourceDeploymentId: apiBound || commercialPreparation ? apiService.id : null, targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, webServiceId: target.webServiceId, apiServiceId: target.apiServiceId, baseSha: base, candidateSha: candidate, ref, observedAt: new Date(started).toISOString(), expiresAt: operation ? null : new Date(expires()).toISOString(), source: "GITHUB_API" as const, authorizedToDeploy: false as const });
    verifiedWebDiffs.add(proof); return proof;
  } catch { return unknown(); } finally { token = undefined; }
}

/** Compatibility wrapper for the existing DevTest dashboard. */
export function readVerifiedWebOnlyDiff(targetId: unknown,candidateProof: unknown,railwayProof: unknown,selection: string,sessionExpiresAt: number | undefined,validSession:()=>boolean,catalogRef?:string){
  return collectVerifiedWebOnlyDiff(targetId,candidateProof,railwayProof,selection,sessionExpiresAt,validSession,targetId==='commercial',catalogRef);
}
/** Exact Commercial inventory proof; separate release and recovery gates remain mandatory. */
export function readVerifiedCommercialIphoneDiff(candidateProof: unknown,railwayProof: unknown,selection: string,sessionExpiresAt: number,validSession:()=>boolean){
  return collectVerifiedWebOnlyDiff('commercial',candidateProof,railwayProof,selection,sessionExpiresAt,validSession,true);
}
export function readVerifiedDevtestWebDiff(candidateProof: unknown, railwayProof: unknown, selection: string, sessionExpiresAt: number, validSession: () => boolean) {
  return readVerifiedWebOnlyDiff("development-test", candidateProof, railwayProof, selection, sessionExpiresAt, validSession);
}
