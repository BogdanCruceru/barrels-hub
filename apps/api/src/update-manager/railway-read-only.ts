import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { APPROVED_READ_ONLY_TARGETS, type ApprovedTarget } from "./approved-read-only-targets";

type Role = "api" | "web";
type RawRunner = (args: readonly string[]) => Promise<string>;
type FailureCode = "CLI_LAUNCH_UNAVAILABLE" | "CLI_LAUNCH_DENIED" | "CLI_TIMEOUT" | "PROVIDER_ACCESS_DENIED" | "CLI_EXECUTION_FAILED" | "JSON_INVALID";
class ReadFailure extends Error { constructor(readonly diagnostic: FailureCode) { super(diagnostic); } }
/** Only exact, allowlisted categories leave this boundary; no raw error text is returned. */
export function classifyRailwayFailure(error: unknown, stderr: unknown = ""): FailureCode {
  if (error instanceof ReadFailure) return error.diagnostic;
  if (error instanceof SyntaxError) return "JSON_INVALID";
  if (!object(error)) return "CLI_EXECUTION_FAILED";
  if (error.killed === true || error.code === "ETIMEDOUT") return "CLI_TIMEOUT";
  if (error.code === "ENOENT") return "CLI_LAUNCH_UNAVAILABLE";
  if (error.code === "EACCES" || error.code === "EPERM") return "CLI_LAUNCH_DENIED";
  if (typeof stderr === "string" && /\b(?:http(?:\s+status)?|status(?:\s+code)?)\s*[:=]?\s*(?:401|403)\b/i.test(stderr)) return "PROVIDER_ACCESS_DENIED";
  return "CLI_EXECUTION_FAILED";
}
type Observation = { id: string; state: string; createdAt: string; sha: string | null };
type Report = { instanceId: string | null; status: "UNKNOWN" | "BLOCKED"; authorizedToDeploy: false; source: "RAILWAY_CLI_LOCAL" | "SIMULATED_UNVERIFIED"; observedAt: string | null; reasons: string[]; services: Record<Role, { serviceId: string | null; active: null; latest: Observation | null }> };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const states = new Set(["SUCCESS", "FAILED", "CRASHED", "BUILDING", "DEPLOYING", "INITIALIZING", "WAITING", "QUEUED", "REMOVED", "REMOVING", "SKIPPED", "SLEEPING"]);
const empty = (source: Report["source"]): Report => ({ instanceId: null, status: "UNKNOWN", authorizedToDeploy: false, source, observedAt: null, reasons: [], services: { api: { serviceId: null, active: null, latest: null }, web: { serviceId: null, active: null, latest: null } } });
const edges = (v: unknown): unknown[] | null => object(v) && Array.isArray(v.edges) ? v.edges.map(x => object(x) ? x.node : null) : null;
function identity(data: unknown, target: ApprovedTarget): boolean {
  if (!object(data) || data.id !== target.projectId) return false;
  const envs = edges(data.environments), services = edges(data.services);
  if (!envs || !services) return false;
  const count = (list: unknown[], id: string) => list.filter(x => object(x) && x.id === id).length;
  return count(envs, target.environmentId) === 1 && count(services, target.apiServiceId) === 1 && count(services, target.webServiceId) === 1;
}
function observation(raw: unknown): Observation | null {
  if (!Array.isArray(raw) || raw.length !== 1 || !object(raw[0])) return null;
  const row = raw[0], meta = row.meta;
  if (!uuid(row.id) || typeof row.status !== "string" || !states.has(row.status) || typeof row.createdAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(row.createdAt) || !Number.isFinite(Date.parse(row.createdAt)) || !object(meta)) return null;
  if (meta.commitHash !== null && meta.commitHash !== undefined && (typeof meta.commitHash !== "string" || !/^[a-f0-9]{40}$/.test(meta.commitHash))) return null;
  return { id: row.id, state: row.status, createdAt: row.createdAt, sha: typeof meta.commitHash === "string" ? meta.commitHash : null };
}
function makeReader(run: RawRunner, source: Report["source"]) {
  return async (input: unknown): Promise<Report> => {
    const report = empty(source);
    if (!object(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, "instanceId") || typeof input.instanceId !== "string") { report.status = "BLOCKED"; report.reasons.push("INVALID_REQUEST"); return report; }
    const target = APPROVED_READ_ONLY_TARGETS.find(row => row.id === input.instanceId);
    if (!target) { report.status = "BLOCKED"; report.reasons.push("TARGET_NOT_APPROVED"); return report; }
    report.instanceId = target.id;
    let project: unknown;
    try { project = JSON.parse(await run(["status", "--project", target.projectId, "--environment", target.environmentId, "--json"])); }
    catch (error) { report.reasons.push("IDENTITY_" + classifyRailwayFailure(error)); return report; }
    if (!identity(project, target)) { report.status = "BLOCKED"; report.reasons.push("IDENTITY_UNVERIFIED"); return report; }
    for (const role of ["api", "web"] as const) {
      const id = role === "api" ? target.apiServiceId : target.webServiceId;
      report.services[role].serviceId = id;
      try {
        const parsed: unknown = JSON.parse(await run(["deployment", "list", "--project", target.projectId, "--environment", target.environmentId, "--service", id, "--limit", "1", "--json"]));
        const latest = observation(parsed);
        if (!latest) report.reasons.push(role.toUpperCase() + "_RESPONSE_INCOMPLETE");
        else { report.services[role].latest = latest; if (!latest.sha) report.reasons.push(role + "_SHA_UNKNOWN"); }
      } catch (error) { report.reasons.push(role.toUpperCase() + "_" + classifyRailwayFailure(error)); }
    }
    report.observedAt = new Date().toISOString();
    report.reasons.push("ACTIVE_DEPLOYMENT_UNKNOWN");
    return report;
  };
}
// Production executable is fixed; never resolve a browser-supplied command or invoke a shell.
const executable = join(homedir(), "AppData", "Roaming", "npm", "node_modules", "@railway", "cli", "bin", "railway.exe");
const railway: RawRunner = args => new Promise((resolve, reject) => {
  execFile(executable, [...args], { shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" }, (error, stdout, stderr) => error ? reject(new ReadFailure(classifyRailwayFailure(error, stderr))) : resolve(stdout));
});
export const readRailwayStatus = makeReader(railway, "RAILWAY_CLI_LOCAL");
/** Test-only transport: fixture results can never be labeled as Railway observations. */
export const createRailwayFixtureReader = (runner: RawRunner) => makeReader(runner, "SIMULATED_UNVERIFIED");
