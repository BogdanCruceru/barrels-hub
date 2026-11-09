import { spawn } from "node:child_process";
import { request } from "node:https";

const REPO = "BogdanCruceru/barrels-hub", REPO_ID = 1332089315, REF = "refs/heads/codex/approval-no-self-20261030";
const paths = ["/repos/BogdanCruceru/barrels-hub", "/repos/BogdanCruceru/barrels-hub/git/ref/heads/codex/approval-no-self-20261030"] as const;
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
type Evidence = { status: "VERIFIED_SOURCE" | "UNKNOWN"; approvedForRelease: false; authorizedToDeploy: false; repository: string; ref: string; sha: string | null; observedAt: string | null; expiresAt: string | null };
const verifiedCandidates = new WeakSet<object>();
export const isTrustedGithubCandidate = (value: unknown) => !!value && typeof value === "object" && verifiedCandidates.has(value);
const unknown = (): Evidence => ({ status: "UNKNOWN", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref: REF, sha: null, observedAt: null, expiresAt: null });

/** Provider-shaped JSON alone cannot create authenticated evidence. */
export function assessGitHubResponses(repository: unknown, before: unknown, after: unknown): string | null {
  if (!obj(repository) || repository.id !== REPO_ID || repository.full_name !== REPO || repository.private !== true) return null;
  const check = (v: unknown) => obj(v) && v.ref === REF && obj(v.object) && v.object.type === "commit" && sha(v.object.sha) ? v.object.sha : null;
  const first = check(before), second = check(after); return first && first === second ? first : null;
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

function api(path: typeof paths[number], token: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "api.github.com", port: 443, path, method: "GET", rejectUnauthorized: true, minVersion: "TLSv1.2", timeout: 10_000, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "Update-Manager-Read-Only", "x-github-api-version": "2022-11-28" } }, res => {
      const parts: Buffer[] = []; let size = 0; res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131072) req.destroy(); else parts.push(chunk); });
      res.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); res.on("end", () => { try { if (res.statusCode !== 200) throw new Error(); resolve(JSON.parse(Buffer.concat(parts).toString("utf8"))); } catch { reject(new Error("GITHUB_UNAVAILABLE")); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => reject(new Error("GITHUB_UNAVAILABLE"))); req.end();
  });
}

/** The only verified path uses the fixed credential helper and TLS transport above. */
export async function readVerifiedGitHubCandidate(): Promise<Evidence> {
  const start = Date.now(); let token: string | undefined;
  try {
    token = await credential(); const repository = await api(paths[0], token), before = await api(paths[1], token), after = await api(paths[1], token); const commit = assessGitHubResponses(repository, before, after); const end = Date.now();
    if (!commit || end < start || end - start >= 30_000) return unknown();
    const result: Evidence = { status: "VERIFIED_SOURCE", approvedForRelease: false, authorizedToDeploy: false, repository: REPO, ref: REF, sha: commit, observedAt: new Date(start).toISOString(), expiresAt: new Date(start + 30_000).toISOString() }; verifiedCandidates.add(result); return result;
  } catch { return unknown(); } finally { token = undefined; }
}
