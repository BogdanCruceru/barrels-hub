import { compareGitHubRailway } from "./github-railway-comparison";
import { evaluate } from "./validator";

type Obj = Record<string, unknown>;
type Role = "api" | "web";
type Request = { operation: "GITHUB_HEAD" | "RAILWAY_DEPLOYMENTS"; role: Role; instanceId: string; projectId: string; environmentId: string; serviceId: string; repositoryId: string; branch: string };
// This interface represents synthetic fixtures, not CLI JSON or authenticated evidence.
export type MockProvider = (request: Readonly<Request>) => Promise<unknown>;
type Target = { id: string; railwayProjectId: string; railwayEnvironmentId: string; apiServiceId: string; webServiceId: string; branch: string };
type Binding = { instanceId: string; apiRepositoryId: string; webRepositoryId: string };
type Result = { status: "UNKNOWN" | "BLOCKED"; authorizedToDeploy: false; provenance: "SIMULATED_UNVERIFIED"; reasons: string[]; services: Record<Role, { githubHeadSha: string | null; active: Deployment | null; latest: Deployment | null }> };
type Deployment = { id: string; sha: string; state: "SUCCESS" | "FAILED" | "IN_PROGRESS" };
const object = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const shape = (v: unknown, keys: string[]): v is Obj => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const repo = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,19}$/.test(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const deployment = (v: unknown): v is Deployment => shape(v, ["id", "sha", "state"]) && uuid(v.id) && sha(v.sha) && typeof v.state === "string" && ["SUCCESS", "FAILED", "IN_PROGRESS"].includes(v.state);
const fresh = (v: unknown, now: number, age: number): boolean => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v && Date.parse(v) <= now && now - Date.parse(v) <= age;
const empty = (): Result => ({ status: "UNKNOWN", authorizedToDeploy: false, provenance: "SIMULATED_UNVERIFIED", reasons: ["PROVENANCE_UNVERIFIED"], services: { api: { githubHeadSha: null, active: null, latest: null }, web: { githubHeadSha: null, active: null, latest: null } } });
const block = (r: Result, reason: string) => { r.status = "BLOCKED"; r.reasons.push(reason); };

/** Trusted local caller supplies its approved registry and fixed fixture provider; never expose this factory to a browser. */
export function createMockStatusReader(registry: unknown, bindings: unknown, provider: MockProvider, maxAgeMs = 900_000, timeoutMs = 1_000) {
  // Reuse the existing registry validator with an inert syntactically valid manifest.
  const manifest = { version: 1, releaseId: "synthetic-release", targetId: "synthetic-target", sourceSha: "a".repeat(40), apiSha: "a".repeat(40), webSha: "a".repeat(40), minSchema: 0, maxSchema: 0, origin: "LEGACY", migrations: "none", rollbackCompatible: null, devtestAccepted: false };
  const validation = evaluate(registry, manifest, null);
  if (validation.errors || !object(registry) || !Array.isArray(registry.instances) || !Array.isArray(bindings) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30_000 || typeof provider !== "function") throw new Error("INVALID_READER_CONFIGURATION");
  const targets = structuredClone(registry.instances) as Target[];
  const mapping = new Map<string, Binding>();
  for (const b of bindings) {
    if (!shape(b, ["instanceId", "apiRepositoryId", "webRepositoryId"]) || typeof b.instanceId !== "string" || !targets.some(t => t.id === b.instanceId) || !repo(b.apiRepositoryId) || !repo(b.webRepositoryId) || mapping.has(b.instanceId)) throw new Error("INVALID_READER_CONFIGURATION");
    mapping.set(b.instanceId, { instanceId: b.instanceId, apiRepositoryId: b.apiRepositoryId, webRepositoryId: b.webRepositoryId });
  }
  async function read(request: unknown, now = new Date()): Promise<Result> {
    const result = empty();
    if (!shape(request, ["instanceId"]) || typeof request.instanceId !== "string" || !Number.isFinite(now.getTime())) { block(result, "INVALID_REQUEST"); return result; }
    const target = targets.find(t => t.id === request.instanceId), binding = mapping.get(request.instanceId);
    if (!target || !binding) { block(result, "TARGET_NOT_APPROVED"); return result; }
    const gh: Record<Role, Obj | null> = { api: null, web: null }, rw: Record<Role, Obj | null> = { api: null, web: null };
    for (const role of ["api", "web"] as const) {
      const serviceId = role === "api" ? target.apiServiceId : target.webServiceId;
      const repositoryId = role === "api" ? binding.apiRepositoryId : binding.webRepositoryId;
      for (const operation of ["GITHUB_HEAD", "RAILWAY_DEPLOYMENTS"] as const) {
        const req: Readonly<Request> = Object.freeze({ operation, role, instanceId: target.id, projectId: target.railwayProjectId, environmentId: target.railwayEnvironmentId, serviceId, repositoryId, branch: target.branch });
        let timer: ReturnType<typeof setTimeout> | undefined;
        let response: unknown;
        try { response = await Promise.race([provider(req), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("TIMEOUT")), timeoutMs); })]); }
        catch { result.reasons.push(role + "_" + operation + "_UNAVAILABLE_OR_TIMEOUT"); continue; }
        finally { if (timer) clearTimeout(timer); }
        if (!shape(response, ["status", "data"]) || typeof response.status !== "string" || !["OK", "HTTP_401", "HTTP_403", "UNAVAILABLE"].includes(response.status)) { result.reasons.push(role + "_" + operation + "_INVALID_RESPONSE"); continue; }
        if (response.status !== "OK") { result.reasons.push(role + "_" + operation + "_" + response.status); continue; }
        const data = response.data;
        if (operation === "GITHUB_HEAD") {
          if (!shape(data, ["repositoryId", "branch", "headSha", "observedAt"]) || !repo(data.repositoryId) || typeof data.branch !== "string" || !sha(data.headSha) || !fresh(data.observedAt, now.getTime(), maxAgeMs)) { result.reasons.push(role + "_GITHUB_INCOMPLETE_OR_STALE"); continue; }
          if (data.repositoryId !== repositoryId || data.branch !== target.branch) { block(result, role + "_GITHUB_IDENTITY_MISMATCH"); continue; }
          gh[role] = { repositoryId: data.repositoryId, branch: data.branch, headSha: data.headSha };
          result.services[role].githubHeadSha = data.headSha;
        } else {
          if (!shape(data, ["projectId", "environmentId", "serviceId", "repositoryId", "branch", "active", "latest", "stagedChanges", "observedAt"]) || !uuid(data.projectId) || !uuid(data.environmentId) || !uuid(data.serviceId) || !repo(data.repositoryId) || typeof data.branch !== "string" || !(data.active === null || deployment(data.active)) || !(data.latest === null || deployment(data.latest)) || !(data.stagedChanges === null || typeof data.stagedChanges === "boolean") || !fresh(data.observedAt, now.getTime(), maxAgeMs)) { result.reasons.push(role + "_RAILWAY_INCOMPLETE_OR_STALE"); continue; }
          if (data.projectId.toLowerCase() !== target.railwayProjectId.toLowerCase() || data.environmentId.toLowerCase() !== target.railwayEnvironmentId.toLowerCase() || data.serviceId.toLowerCase() !== serviceId.toLowerCase() || data.repositoryId !== repositoryId || data.branch !== target.branch) { block(result, role + "_RAILWAY_IDENTITY_MISMATCH"); continue; }
          const active = data.active as Deployment | null, latest = data.latest as Deployment | null;
          if (!active || !latest || data.stagedChanges === null) result.reasons.push(role + "_RAILWAY_INCOMPLETE");
          if (data.stagedChanges === true) block(result, role + "_STAGED_CHANGES");
          if (active && latest && active.id.toLowerCase() === latest.id.toLowerCase() && (active.sha !== latest.sha || active.state !== latest.state)) block(result, role + "_DEPLOYMENT_CONTRADICTION");
          if (latest && latest.state !== "SUCCESS") block(result, role + "_LATEST_NOT_SUCCESS");
          result.services[role].active = active ? { id: active.id, sha: active.sha, state: active.state } : null;
          result.services[role].latest = latest ? { id: latest.id, sha: latest.sha, state: latest.state } : null;
          rw[role] = { serviceId: data.serviceId, repositoryId: data.repositoryId, branch: data.branch, deployedSha: active?.sha ?? null, deploymentId: active?.id ?? null, deploymentState: active?.state ?? null };
        }
      }
    }
    const declaration = { instanceId: target.id, projectId: target.railwayProjectId, environmentId: target.railwayEnvironmentId, api: { serviceId: target.apiServiceId, repositoryId: binding.apiRepositoryId, branch: target.branch, expectedDeployedSha: null }, web: { serviceId: target.webServiceId, repositoryId: binding.webRepositoryId, branch: target.branch, expectedDeployedSha: null } };
    const comparison = compareGitHubRailway({ declaration, github: gh, railway: { projectId: target.railwayProjectId, environmentId: target.railwayEnvironmentId, api: rw.api, web: rw.web, stagedChanges: null } });
    if (comparison.status === "BLOCKED") block(result, "COMPARISON_BLOCKED");
    return result;
  }
  return Object.freeze({ read });
}
