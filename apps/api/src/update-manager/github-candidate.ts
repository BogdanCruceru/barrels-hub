import { spawn } from "node:child_process";
import { request } from "node:https";
import { APPROVED_GITHUB_SOURCE_REFS, approvedGitHubRef, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { isTrustedBrowserObservation } from "./browser-oauth";

const REPO = "BogdanCruceru/barrels-hub", REPO_ID = 1332089315, REF = "refs/heads/codex/approval-no-self-20261030";
const REPO_PATH = "/repos/BogdanCruceru/barrels-hub";
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
type Evidence = { status: "VERIFIED_SOURCE" | "NOT_PUBLISHED" | "UNKNOWN" | "CONFIGURATION_REQUIRED"; approvedForRelease: false; authorizedToDeploy: false; repository: string; ref: string | null; sha: string | null; observedAt: string | null; expiresAt: string | null; instanceId: string };
const verifiedCandidates = new WeakSet<object>();
const verifiedWebDiffs = new WeakSet<object>();
export const isTrustedGithubCandidate = (value: unknown) => !!value && typeof value === "object" && verifiedCandidates.has(value);
export const isTrustedDevtestWebDiff = (value: unknown) => !!value && typeof value === "object" && verifiedWebDiffs.has(value);
export const isTrustedWebOnlyDiff = isTrustedDevtestWebDiff;
const unknown = (instanceId: string, ref: string | null, status: "UNKNOWN" | "CONFIGURATION_REQUIRED" = "UNKNOWN"): Evidence => ({ status, approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: null, observedAt: null, expiresAt: null, instanceId });

/** Provider-shaped JSON alone cannot create authenticated evidence. */
export function assessGitHubResponses(repository: unknown, before: unknown, after: unknown, expectedRef = REF): string | null {
  if (!obj(repository) || repository.id !== REPO_ID || repository.full_name !== REPO || repository.private !== true) return null;
  const check = (v: unknown) => obj(v) && v.ref === expectedRef && obj(v.object) && v.object.type === "commit" && sha(v.object.sha) ? v.object.sha : null;
  const first = check(before), second = check(after); return first && first === second ? first : null;
}

/** GitHub compare is capped at 300 files. A full path inventory is required. */
export function assessDevtestWebDiff(raw: unknown, base: string, candidate: string): "WEB_FILES_ONLY" | "BLOCKED" | "UNKNOWN" {
  if (!sha(base) || !sha(candidate) || base === candidate || !obj(raw) || !obj(raw.base_commit) || !obj(raw.merge_base_commit) || raw.base_commit.sha !== base || raw.merge_base_commit.sha !== base || raw.status !== "ahead" || !Number.isSafeInteger(raw.total_commits) || (raw.total_commits as number) < 1 || (raw.total_commits as number) > 100 || raw.ahead_by !== raw.total_commits || raw.behind_by !== 0 || !Array.isArray(raw.commits) || raw.commits.length !== raw.total_commits || !obj(raw.commits.at(-1)) || raw.commits.at(-1).sha !== candidate || !Array.isArray(raw.files) || raw.files.length >= 300) return "UNKNOWN";
  if (!raw.files.length) return "BLOCKED";
  const names = new Set<string>();
  for (const file of raw.files) {
    if (!obj(file) || typeof file.filename !== "string" || file.filename.length > 1024 || /[\\\x00-\x1f\x7f]/.test(file.filename) || file.filename.split("/").some(part => !part || part === "." || part === "..") || !["added", "modified", "removed"].includes(String(file.status)) || names.has(file.filename)) return "UNKNOWN";
    names.add(file.filename);
    if (!(file.filename === "apps/web/index.html" || file.filename.startsWith("apps/web/src/") || file.filename.startsWith("apps/web/public/")) || /(?:^|\/)(?:migrations?|schema|infra|config)(?:[.\/_-]|$)|\.(?:sql|prisma)$/i.test(file.filename)) return "BLOCKED";
  }
  return "WEB_FILES_ONLY";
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
function api(path: string, token: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "api.github.com", port: 443, path, method: "GET", rejectUnauthorized: true, minVersion: "TLSv1.2", timeout: 10_000, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "Update-Manager-Read-Only", "x-github-api-version": "2022-11-28" } }, res => {
      const parts: Buffer[] = []; let size = 0; res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131072) req.destroy(); else parts.push(chunk); });
      res.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); res.on("end", () => { try { if (res.statusCode === 404) { reject(new GitHubNotFound()); return; } if (res.statusCode !== 200) throw new Error(); resolve(JSON.parse(Buffer.concat(parts).toString("utf8"))); } catch { reject(new Error("GITHUB_UNAVAILABLE")); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); req.end();
  });
}

/** The only verified path uses the fixed credential helper and TLS transport above. */
export async function readVerifiedGitHubCandidate(instanceId: string = "development-test", selection: string = "source"): Promise<Evidence> {
  if (!Object.hasOwn(APPROVED_GITHUB_SOURCE_REFS, instanceId)) return unknown(instanceId, null);
  const ref = approvedGitHubRef(instanceId, selection);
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
      if (!assessGitHubResponses(repository, sourceBefore, sourceAfter, sourceRef) || end < start || end - start >= 30_000) return unknown(instanceId, ref);
      const absent: Evidence = { status: "NOT_PUBLISHED", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: null, observedAt: new Date(start).toISOString(), expiresAt: new Date(start + 30_000).toISOString(), instanceId };
      verifiedCandidates.add(absent); return absent;
    }
    const first = assessGitHubResponses(repository, before, before, ref);
    if (!first) return unknown(instanceId, ref);
    const object = await api(`${REPO_PATH}/git/commits/${first}`, token), after = await api(refPath, token);
    const commit = assessGitHubResponses(repository, before, after, ref), end = Date.now();
    if (!commit || !obj(object) || object.sha !== commit || end < start || end - start >= 30_000) return unknown(instanceId, ref);
    const result: Evidence = { status: "VERIFIED_SOURCE", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref, sha: commit, observedAt: new Date(start).toISOString(), expiresAt: new Date(start + 30_000).toISOString(), instanceId }; verifiedCandidates.add(result); return result;
  } catch { return unknown(instanceId, ref); } finally { token = undefined; }
}

/** Fixed target, current Railway Web SHA and allowlisted ref; never accepts JSON as proof. */
export async function readVerifiedWebOnlyDiff(targetId: unknown, candidateProof: unknown, railwayProof: unknown, selection: string, sessionExpiresAt: number, validSession: () => boolean) {
  const target = approvedWebOnlyTarget(targetId), gh = candidateProof as Evidence | undefined, rail = railwayProof as Record<string, any> | undefined;
  if (!target) return { status: "UNKNOWN" as const, authorizedToDeploy: false as const };
  const ref = approvedGitHubRef(target.id, selection);
  const now = Date.now(), fresh = (start: unknown, end: unknown) => typeof start === "string" && typeof end === "string" && Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end)) && Date.parse(start) <= now && Date.parse(end) > now && Date.parse(end) - Date.parse(start) <= 30000 && Date.parse(end) <= sessionExpiresAt;
  const unknown = () => ({ status: "UNKNOWN" as const, authorizedToDeploy: false as const });
  if (!ref || !Number.isSafeInteger(sessionExpiresAt) || sessionExpiresAt <= now || !validSession() || !gh || !isTrustedGithubCandidate(gh) || gh.instanceId !== target.id || gh.repository !== REPO || gh.ref !== ref || gh.status !== "VERIFIED_SOURCE" || !sha(gh.sha) || gh.authorizedToDeploy !== false || gh.approvedForRelease !== false || !fresh(gh.observedAt, gh.expiresAt) || !rail || !isTrustedBrowserObservation(rail, target.id) || rail.instanceId !== target.id || rail.projectId !== target.projectId || rail.environmentId !== target.environmentId || rail.source !== "RAILWAY_OAUTH" || rail.provenance !== "VERIFIED" || rail.authorizedToDeploy !== false || rail.services?.web?.serviceId !== target.webServiceId || rail.services?.web?.state !== "SUCCESS" || !sha(rail.services?.web?.sha) || !fresh(rail.observedAt, rail.expiresAt)) return unknown();
  const base = rail.services.web.sha as string, candidate = gh.sha, started = now;
  if (base === candidate) return unknown();
  let token: string | undefined;
  try {
    token = await credential();
    const repository = await api(REPO_PATH, token), path = `${REPO_PATH}/git/ref/${ref.slice("refs/".length)}`;
    const before = await api(path, token), compare = await api(`${REPO_PATH}/compare/${base}...${candidate}?per_page=100`, token), after = await api(path, token);
    const end = Date.now(), expires = Math.min(Date.parse(gh.expiresAt!), Date.parse(rail.expiresAt), sessionExpiresAt, started + 30000);
    if (!validSession() || end < started || end >= expires || assessGitHubResponses(repository, before, after, ref) !== candidate) return unknown();
    const status = assessDevtestWebDiff(compare, base, candidate);
    if (status === "UNKNOWN") return unknown();
    const proof = Object.freeze({ status, staticReadinessMarkerOnly: assessDevtestReadinessMarker(compare,base,candidate), targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, webServiceId: target.webServiceId, apiServiceId: target.apiServiceId, baseSha: base, candidateSha: candidate, ref, observedAt: new Date(started).toISOString(), expiresAt: new Date(expires).toISOString(), source: "GITHUB_API" as const, authorizedToDeploy: false as const });
    verifiedWebDiffs.add(proof); return proof;
  } catch { return unknown(); } finally { token = undefined; }
}

/** Compatibility wrapper for the existing DevTest dashboard. */
export function readVerifiedDevtestWebDiff(candidateProof: unknown, railwayProof: unknown, selection: string, sessionExpiresAt: number, validSession: () => boolean) {
  return readVerifiedWebOnlyDiff("development-test", candidateProof, railwayProof, selection, sessionExpiresAt, validSession);
}
