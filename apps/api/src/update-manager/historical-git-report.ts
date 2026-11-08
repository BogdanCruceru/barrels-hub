/** Local tree comparison. Input SHA values are declarations, never live provider evidence. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { TextDecoder } from "node:util";
import { isFullGitSha } from "./github-railway-comparison";

type Category = "WEB" | "API" | "MIGRATION" | "CONFIGURATION" | "SECURITY" | "DOCUMENTATION" | "OTHER";
type Change = { status: "A" | "M" | "D" | "T"; path: string; categories: Category[]; additionalReview: boolean };
type Relation = "SAME" | "FROM_ANCESTOR" | "TO_ANCESTOR" | "DIVERGED" | "UNRELATED" | "UNKNOWN";
type RiskFinding = { path: string; signals: string[]; environmentNames: string[] };
type RiskAnalysis = { status: "UNKNOWN"; migrationOrder: "UNKNOWN"; numericVersionHintsAscending: number[]; migrationCandidates: { path: string; versionHints: number[] }[]; findings: RiskFinding[]; skipped: string[]; checks: string[]; limitation: string };
type Report = { provenance: "HISTORICAL / NOT LIVE VERIFIED"; status: "UNKNOWN"; authorizedToDeploy: false; from: string | null; to: string | null; ancestry: Relation; changes: Change[] | null; reason: string | null; warning: string; riskAnalysis: RiskAnalysis };
const label = "HISTORICAL / NOT LIVE VERIFIED" as const;
const blankRisk = (): RiskAnalysis => ({ status: "UNKNOWN", migrationOrder: "UNKNOWN", numericVersionHintsAscending: [], migrationCandidates: [], findings: [], skipped: [], checks: ["Verify live source and target identities and exact SHAs", "Verify target schema and ledger; review migration order and compatibility", "Review destructive SQL, constraints, permissions, authentication, API and configuration", "Verify backup, isolated restore, rollback and recovery coverage", "Obtain explicit approval and revalidate immediately before any separately authorized action"], limitation: "Heuristics only; numeric hints do not establish execution order; dynamic SQL, unchanged migration dependencies, secrets, live schema and compatibility are not verified." });
const empty = (from: string | null, to: string | null, reason: string): Report => ({ provenance: label, status: "UNKNOWN", authorizedToDeploy: false, from, to, ancestry: "UNKNOWN", changes: null, reason, warning: "Paths are hints only; review contents, schema, recovery and authorization separately.", riskAnalysis: blankRisk() });

/** Scans changed lines only; returns fixed labels and variable names, never source or values. */
export function scanHistoricalRisk(patch: string): { signals: string[]; environmentNames: string[] } {
  const lines = patch.split(/\r?\n/); let inHunk = false; const changed: string[] = [];
  for (const line of lines) { if (line.startsWith("@@ ")) { inHunk = true; continue; } if (inHunk && (line.startsWith("+") || line.startsWith("-"))) changed.push(line.slice(1)); }
  const s = changed.join("\n"), signals: string[] = [];
  for (const [label, pattern] of [
    ["DROP", /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|INDEX|CONSTRAINT|TYPE|FUNCTION|POLICY|VIEW|TRIGGER|DATABASE|ROLE)\b/i],
    ["DELETE", /\b(?:DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\b/i],
    ["CASCADE_DELETE", /\bON\s+DELETE\s+CASCADE\b/i],
    ["ALTER", /\bALTER\s+(?:TABLE|COLUMN|TYPE|SCHEMA|DATABASE|ROLE)\b/i],
    ["CONSTRAINT", /\b(?:CONSTRAINT|FOREIGN\s+KEY|PRIMARY\s+KEY|REFERENCES)\b|\bCHECK\s*\(/i],
    ["PERMISSION", /\b(?:GRANT|REVOKE)\b|\b(?:CREATE|ALTER|DROP)\s+POLICY\b|\bROW\s+LEVEL\s+SECURITY\b/i],
    ["DYNAMIC_SQL", /\b(?:EXECUTE|EXECUTE\s+IMMEDIATE)\b/i],
    ["AUTHENTICATION_OR_AUTHORIZATION", /\b(?:authenticate|authorize|authorization|authentication|permission|permissions|roles?|rbac|jwt)\b/i],
    ["ENVIRONMENT", /\bprocess\.env\b|\b(?:getenv|envvar|environmentvariable)\b/i],
  ] as const) if (pattern.test(s)) signals.push(label);
  const names = new Set<string>();
  for (const m of s.matchAll(/\bprocess\.env(?:\.([A-Z][A-Z0-9_]{0,99})|\[["']([A-Z][A-Z0-9_]{0,99})["']\])/g)) { const name = m[1] ?? m[2]; if (name) names.add(name); }
  return { signals, environmentNames: [...names].sort().slice(0, 100) };
}

/** Labels are conservative path hints, not content or security analysis. */
export function classifyHistoricalPath(path: string): { categories: Category[]; additionalReview: boolean } {
  const p = path.toLowerCase(), c: Category[] = [];
  if (p.startsWith("apps/web/")) c.push("WEB");
  if (p.startsWith("apps/api/")) c.push("API");
  if (/(^|\/)(migrations?|migrate[^/]*|schema[^/]*)(\/|$)|\.sql$/.test(p)) c.push("MIGRATION");
  if (/(^|\/)(docs?|documentation)(\/|$)|\.(md|mdx)$/.test(p)) c.push("DOCUMENTATION");
  if (/(auth|permissions?|polic(?:y|ies)|guards?|security|tls|jwt|rbac)/.test(p)) c.push("SECURITY");
  if (/(^|\/)(\.github|infra(?:structure)?|deploy(?:ment)?|config(?:uration)?)(\/|$)|(^|[\/._-])(railway|docker|config|env|deployment)([\/._-]|$)|(^|\/)(package\.json|pnpm-lock\.yaml|caddyfile)$/.test(p)) c.push("CONFIGURATION");
  if (!c.length) c.push("OTHER");
  return { categories: c, additionalReview: c.some(x => ["API", "WEB", "SECURITY", "MIGRATION", "CONFIGURATION", "OTHER"].includes(x)) };
}

/** Repository is local/trusted; no shell, fetch, hooks, external diff or text conversion. */
export function compareHistoricalGit(fromInput: unknown, toInput: unknown, repository = process.cwd()): Report {
  const from = isFullGitSha(fromInput) ? fromInput : null;
  const to = isFullGitSha(toInput) ? toInput : null;
  if (!from || !to) return empty(from, to, "INVALID_SHA");
  const executable = process.platform === "win32" ? join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: process.env.TEMP, TMP: process.env.TMP, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat" };
  const run = (...args: string[]) => spawnSync(executable, ["--no-lazy-fetch", "--no-replace-objects", "--no-optional-locks", "-c", "core.fsmonitor=false", ...args], { cwd: repository, env, shell: false, windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024, encoding: "buffer" });
  const text = (v: Uint8Array | null) => new TextDecoder("utf-8", { fatal: true }).decode(v ?? new Uint8Array());
  try {
    for (const id of [from, to]) { const object = run("cat-file", "-t", id); if (object.status !== 0 || text(object.stdout).trim() !== "commit") return empty(from, to, "COMMIT_UNAVAILABLE"); }
    const shallow = run("rev-parse", "--is-shallow-repository");
    if (shallow.status !== 0 || text(shallow.stdout).trim() !== "false") return empty(from, to, "HISTORY_INCOMPLETE");
    const grafts = run("rev-parse", "--git-path", "info/grafts"), graftPath = text(grafts.stdout).trim();
    if (grafts.status !== 0 || !graftPath || existsSync(isAbsolute(graftPath) ? graftPath : resolve(repository, graftPath))) return empty(from, to, "HISTORY_INCOMPLETE");
    const history = run("rev-list", "--quiet", "--missing=error", from, to, "--");
    if (history.status !== 0) return empty(from, to, "HISTORY_INCOMPLETE");
    let ancestry: Relation = "SAME";
    if (from !== to) {
      const forward = run("merge-base", "--is-ancestor", from, to), reverse = run("merge-base", "--is-ancestor", to, from);
      if (![0, 1].includes(forward.status ?? -1) || ![0, 1].includes(reverse.status ?? -1)) return empty(from, to, "HISTORY_UNAVAILABLE");
      if (forward.status === 0) ancestry = "FROM_ANCESTOR";
      else if (reverse.status === 0) ancestry = "TO_ANCESTOR";
      else { const base = run("merge-base", from, to); if (![0, 1].includes(base.status ?? -1)) return empty(from, to, "HISTORY_UNAVAILABLE"); ancestry = base.status === 0 ? "DIVERGED" : "UNRELATED"; }
    }
    const diff = run("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "--ignore-submodules=none", "--name-status", "-z", from, to, "--");
    if (diff.status !== 0) return empty(from, to, "DIFF_UNAVAILABLE");
    const output = text(diff.stdout), parts = output ? output.split("\0") : [];
    if (parts.length && parts.pop() !== "") return empty(from, to, "DIFF_INVALID");
    if (parts.length % 2 || parts.length > 20000) return empty(from, to, "DIFF_INVALID");
    const changes: Change[] = [];
    for (let i = 0; i < parts.length; i += 2) {
      const status = parts[i], path = parts[i + 1];
      if (!status || !["A", "M", "D", "T"].includes(status) || !path || path.length > 1024 || /[\x00-\x1f\x7f]/.test(path)) return empty(from, to, "DIFF_INVALID");
      changes.push({ status: status as Change["status"], path, ...classifyHistoricalPath(path) });
    }
    const riskAnalysis = blankRisk();
    for (const change of changes) {
      if (change.categories.includes("MIGRATION") || /^apps\/api\/src\/database\//i.test(change.path)) {
        const hints = [...change.path.matchAll(/(?:schema[-_]?v|migration[-_]?v?|migrate[-_]?v?)(\d{1,4})/gi), ...change.path.matchAll(/(?:^|\/)migrations?\/v?(\d{1,4})(?:[_.-]|$)/gi), ...change.path.matchAll(/(?:^|\/)migrat(?:e|ion)[^/]*[-_]v(\d{1,4})(?:[_.-]|$)/gi)].map(m => Number(m[1]));
        riskAnalysis.migrationCandidates.push({ path: change.path, versionHints: [...new Set(hints)].sort((a, b) => a - b) });
      }
    }
    riskAnalysis.numericVersionHintsAscending = [...new Set(riskAnalysis.migrationCandidates.flatMap(candidate => candidate.versionHints))].sort((a, b) => a - b);
    // Avoid reading likely secret-bearing files and cap work/output. No patch content leaves this function.
    for (const change of changes.slice(0, 100)) {
      if (/(^|\/)(\.env(?:\.|$)|secrets?(?:\/|\.)|credentials?(?:\/|\.))|\.(?:pem|key|p12|pfx)$/i.test(change.path)) { riskAnalysis.skipped.push(change.path); continue; }
      const patch = run("--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "--ignore-submodules=none", "--unified=0", from, to, "--", change.path);
      if (patch.status !== 0) { riskAnalysis.skipped.push(change.path); continue; }
      let content: string; try { content = text(patch.stdout); } catch { riskAnalysis.skipped.push(change.path); continue; }
      if (/^(?:Binary files .* differ|GIT binary patch|Submodule |(?:new file mode|deleted file mode) 160000|index [0-9a-f]+\.\.[0-9a-f]+ 160000)/m.test(content)) { riskAnalysis.skipped.push(change.path); continue; }
      const finding = scanHistoricalRisk(content);
      if (finding.signals.length || finding.environmentNames.length) riskAnalysis.findings.push({ path: change.path, ...finding });
    }
    if (changes.length > 100) riskAnalysis.skipped.push("ADDITIONAL_FILES_NOT_SCANNED");
    return { ...empty(from, to, ""), ancestry, changes, reason: null, riskAnalysis };
  } catch { return empty(from, to, "GIT_UNAVAILABLE"); }
}

if (require.main === module) {
  const report = process.argv.length === 4 ? compareHistoricalGit(process.argv[2], process.argv[3]) : empty(null, null, "INVALID_ARGUMENTS");
  process.stdout.write(JSON.stringify(report) + "\n");
  if (process.argv.length !== 4 || report.reason) process.exitCode = 1;
}
