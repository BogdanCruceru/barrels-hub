import { createHash, randomBytes } from "node:crypto";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

export const DEVTEST_MIGRATION_TARGET = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
// This is the separately approved, one-time configuration migration, not a release policy.
const webId = "6295f3fd-6144-4455-a10b-a34a9009f9bc";
const webSha = "b11f5ff60486771beafc87734e4f55bef94d020d";
export const DEVTEST_MIGRATION_ADDITIONS = Object.freeze({
  build: Object.freeze({ dockerfilePath: "Dockerfile.web" }),
  deploy: Object.freeze({ startCommand: "caddy run --config /etc/caddy/Caddyfile --adapter caddyfile", healthcheckPath: "/", healthcheckTimeout: 60, restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 3, preDeployCommand: Object.freeze([]) }),
});
export type MigrationProvider = { read: () => Promise<unknown>; stage: () => Promise<unknown>; commit: () => Promise<unknown> };
export const MIGRATION_ERRORS = ["SESSION_REQUIRED", "BUSY", "INVALID_RESPONSE", "WRONG_TARGET", "DEPLOYMENT_CHANGED", "UNAUTHORIZED_CHANGESET", "REVIEW_EXPIRED", "CHANGESET_CHANGED", "RESULT_UNCERTAIN", "PROVIDER_UNAVAILABLE", "ALREADY_SAVED"] as const;
export type MigrationError = typeof MIGRATION_ERRORS[number];
export class MigrationFailure extends Error { constructor(readonly code: MigrationError) { super(code); } }
export type MigrationReview = Readonly<{ state: "REVIEWED"; action: "STAGE" | "SAVE"; reviewId: string; expiresAt: number; patchId: string; settings: Readonly<Record<string, string | number>>; authorizedToDeploy: false }>;
export type MigrationSaved = Readonly<{ state: "SAVED_WITHOUT_DEPLOYMENT"; webDeploymentId: string; webSha: string; api: "UNCHANGED"; newDeployments: 0; staged: "EMPTY"; authorizedToDeploy: false }>;
export type DevtestConfigMigration = { inspect: () => Promise<MigrationReview>; stage: (review: string) => Promise<MigrationReview>; save: (review: string) => Promise<MigrationSaved> };
const fail = (code: MigrationError): never => { throw new MigrationFailure(code); };
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const canonical = (v: any): string => JSON.stringify(v, (_key, value) => object(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
const digest = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const SAVED_CONFIGURATION_REASONS = ["READ_FAILED", "IDENTITY_UNVERIFIED", "INCOMPLETE_RESPONSE", "BUILDER", "ROOT_DIRECTORY", "DOCKERFILE_PATH", "BUILD_COMMAND", "START_COMMAND", "HEALTHCHECK_PATH", "HEALTHCHECK_TIMEOUT", "RESTART_POLICY", "RESTART_RETRIES", "PRE_DEPLOY_COMMAND", "LEGACY_CONFIG_FILE", "STAGED_CHANGES"] as const;
export type SavedConfigurationObservation = Readonly<{ status: "MATCH" | "MISMATCH" | "UNKNOWN"; reasons: readonly typeof SAVED_CONFIGURATION_REASONS[number][]; observedAt: string; staged: "EMPTY" | "PRESENT" | "UNKNOWN"; webDeploymentId: string | null; webSha: string | null; apiDeploymentId: string | null; apiSha: string | null; authorizedToDeploy: false; effectiveDeploymentConfiguration: "UNKNOWN" }>;
type Active = { id: string; sha: string };
type Snapshot = { config: Record<string, any>; patch: Record<string, any>; patchId: string | null; api: Active; web: Active; webRestartPolicy: "ON_FAILURE" | "ALWAYS" | "NEVER"; deployments: string[] };
function active(v: unknown, serviceId: string): Active {
  const t = DEVTEST_MIGRATION_TARGET;
  if (!object(v) || v.serviceId !== serviceId || v.environmentId !== t.environmentId || !Array.isArray(v.activeDeployments) || v.activeDeployments.length !== 1) return fail("WRONG_TARGET");
  const d = v.activeDeployments[0];
  if (!object(d) || !uuid(d.id) || d.status !== "SUCCESS" || !object(d.meta) || !sha(d.meta.commitHash)) return fail("INVALID_RESPONSE");
  return { id: d.id, sha: d.meta.commitHash };
}
function configurationScope(raw: unknown) {
  const t = DEVTEST_MIGRATION_TARGET;
  if (!object(raw) || Object.hasOwn(raw, "errors") || !object(raw.data)) return fail("INVALID_RESPONSE");
  const d = raw.data;
  if (!object(d.environment) || d.environment.id !== t.environmentId || d.environment.projectId !== t.projectId || !object(d.service) || d.service.id !== t.webServiceId || d.service.projectId !== t.projectId || !object(d.apiService) || d.apiService.id !== t.apiServiceId || d.apiService.projectId !== t.projectId) return fail("WRONG_TARGET");
  if (!object(d.environment.config) || !object(d.environment.config.services) || !object(d.environment.config.services[t.webServiceId]) || !object(d.environment.config.services[t.apiServiceId])) return fail("INVALID_RESPONSE");
  const api = active(d.api, t.apiServiceId), web = active(d.web, t.webServiceId);
  if (api.id === web.id) return fail("WRONG_TARGET");
  return { d, api, web };
}
function normalizeStagedPatch(value: Record<string, any>): Record<string, any> {
  const patch = clone(value);
  // Only known empty top-level resource maps are provider serialization noise.
  // Preserve all entries, scalar clears/false values and unknown containers.
  for (const key of ["services", "sharedVariables", "volumes", "buckets", "groups"]) if (object(patch[key]) && Object.keys(patch[key]).length === 0) delete patch[key];
  return patch;
}
function snapshot(raw: unknown, allowApplying = false): Snapshot {
  const t = DEVTEST_MIGRATION_TARGET, { d, api, web } = configurationScope(raw);
  if (!["ON_FAILURE", "ALWAYS", "NEVER"].includes(d.web.restartPolicyType)) return fail("INVALID_RESPONSE");
  if (web.id !== webId || web.sha !== webSha) return fail("DEPLOYMENT_CHANGED");
  if (!object(d.deployments) || !Array.isArray(d.deployments.edges) || !d.deployments.edges.length || d.deployments.edges.length > 50) return fail("INVALID_RESPONSE");
  let previousTime = Infinity;
  const deployments = d.deployments.edges.map((edge: unknown) => {
    if (!object(edge) || !object(edge.node) || !uuid(edge.node.id) || edge.node.environmentId !== t.environmentId || ![t.webServiceId, t.apiServiceId].includes(edge.node.serviceId)) return fail("WRONG_TARGET");
    const time = typeof edge.node.createdAt === "string" ? Date.parse(edge.node.createdAt) : NaN;
    if (!Number.isFinite(time) || time > previousTime || !["SUCCESS", "REMOVED", "FAILED", "CRASHED", "SKIPPED", "SLEEPING"].includes(edge.node.status)) return fail("INVALID_RESPONSE");
    previousTime = time;
    return edge.node.id as string;
  }).sort();
  if (new Set(deployments).size !== deployments.length || !deployments.includes(web.id) || !deployments.includes(api.id)) return fail("INVALID_RESPONSE");
  if (!Object.hasOwn(d, "environmentStagedChanges")) return fail("INVALID_RESPONSE");
  let patch: Record<string, any> = {}, patchId: string | null = null;
  if (d.environmentStagedChanges !== null) {
    const p = d.environmentStagedChanges;
    if (!object(p) || !uuid(p.id) || p.environmentId !== t.environmentId || !(p.status === "STAGED" || allowApplying && p.status === "APPLYING") || !object(p.patch)) return fail("INVALID_RESPONSE");
    patch = normalizeStagedPatch(p.patch); patchId = p.id;
    if (!Object.keys(patch).length) patchId = null;
  }
  return { config: d.environment.config, patch, patchId, api, web, webRestartPolicy: d.web.restartPolicyType, deployments };
}
function initialPatch(s: Snapshot): Record<string, any> {
  const id = DEVTEST_MIGRATION_TARGET.webServiceId, p = s.patch?.services?.[id];
  if (!s.patchId || !object(p) || p.source?.rootDirectory !== "/" || !["", null].includes(p.build?.buildCommand) || !Object.hasOwn(p, "configFile") || !["", null].includes(p.configFile)) return fail("UNAUTHORIZED_CHANGESET");
  return { services: { [id]: { source: { rootDirectory: "/" }, build: { buildCommand: p.build.buildCommand }, configFile: p.configFile } } };
}
function completedPatch(initial: Record<string, any>): Record<string, any> {
  const p = clone(initial), id = DEVTEST_MIGRATION_TARGET.webServiceId;
  p.services[id].build.dockerfilePath = DEVTEST_MIGRATION_ADDITIONS.build.dockerfilePath;
  p.services[id].deploy = clone(DEVTEST_MIGRATION_ADDITIONS.deploy);
  return p;
}
function completedPatchMatches(s: Snapshot, initial: Record<string, any>): boolean {
  const id = DEVTEST_MIGRATION_TARGET.webServiceId, expected = completedPatch(initial);
  const savedDeploy = s.config.services[id].deploy, stagedDeploy = s.patch.services[id].deploy;
  // Railway omits the platform default from raw config/patches. Require the
  // authenticated, identity-bound ServiceInstance to resolve ON_FAILURE too:
  // https://docs.railway.com/deployments/restart-policy
  // A conflicting native override must not be hidden by the legacy file.
  if (object(stagedDeploy) && !Object.hasOwn(stagedDeploy, "restartPolicyType") && object(savedDeploy)
    && [undefined, null, "ON_FAILURE"].includes(savedDeploy.restartPolicyType) && s.webRestartPolicy === "ON_FAILURE") {
    delete expected.services[id].deploy.restartPolicyType;
  }
  return same(s.patch, expected);
}
function mergedConfig(s: Snapshot): Record<string, any> {
  const config = clone(s.config), id = DEVTEST_MIGRATION_TARGET.webServiceId, p = s.patch.services[id], w = config.services[id];
  for (const key of ["source", "build", "deploy"]) if (p[key]) w[key] = { ...w[key], ...p[key] };
  w.configFile = p.configFile;
  return config;
}
function normalizeClears(config: Record<string, any>, webRestartPolicy: unknown) {
  const c = clone(config), w = c.services[DEVTEST_MIGRATION_TARGET.webServiceId];
  if (w.build?.buildCommand === "") w.build.buildCommand = null;
  if (w.configFile === "") w.configFile = null;
  if (w.deploy?.preDeployCommand === null || w.deploy && !Object.hasOwn(w.deploy, "preDeployCommand")) w.deploy.preDeployCommand = [];
  // Only this fixed Web field is normalized, with independently resolved proof.
  if (object(w.deploy) && [undefined, null].includes(w.deploy.restartPolicyType) && webRestartPolicy === "ON_FAILURE") w.deploy.restartPolicyType = "ON_FAILURE";
  return c;
}
function migratedWebIssues(config: Record<string, any>, resolvedRestart: unknown): SavedConfigurationObservation["reasons"] {
  const w = normalizeClears(config, resolvedRestart).services[DEVTEST_MIGRATION_TARGET.webServiceId];
  const checks = {
    BUILDER: w.build?.builder === "DOCKERFILE", ROOT_DIRECTORY: w.source?.rootDirectory === "/", DOCKERFILE_PATH: w.build?.dockerfilePath === "Dockerfile.web",
    BUILD_COMMAND: w.build?.buildCommand === null, START_COMMAND: w.deploy?.startCommand === DEVTEST_MIGRATION_ADDITIONS.deploy.startCommand,
    HEALTHCHECK_PATH: w.deploy?.healthcheckPath === "/", HEALTHCHECK_TIMEOUT: w.deploy?.healthcheckTimeout === 60,
    RESTART_POLICY: resolvedRestart === "ON_FAILURE" && w.deploy?.restartPolicyType === "ON_FAILURE", RESTART_RETRIES: w.deploy?.restartPolicyMaxRetries === 3,
    PRE_DEPLOY_COMMAND: same(w.deploy?.preDeployCommand, []), LEGACY_CONFIG_FILE: w.configFile === null,
  };
  return (Object.keys(checks) as (keyof typeof checks)[]).filter(key => !checks[key]);
}
/** Saved settings only. No historical SHA pin, migration review, mutation or release authority. */
export function inspectSavedDevtestConfiguration(raw: unknown, observedAt = new Date().toISOString()): SavedConfigurationObservation {
  const unknown = (reason: typeof SAVED_CONFIGURATION_REASONS[number]): SavedConfigurationObservation => Object.freeze({ status: "UNKNOWN", reasons: Object.freeze([reason]), observedAt, staged: "UNKNOWN", webDeploymentId: null, webSha: null, apiDeploymentId: null, apiSha: null, authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
  try {
    const { d, api, web } = configurationScope(raw);
    if (!Object.hasOwn(d, "environmentStagedChanges")) return unknown("INCOMPLETE_RESPONSE");
    let staged: "EMPTY" | "PRESENT" = "EMPTY";
    const p = d.environmentStagedChanges;
    if (p !== null) {
      if (!object(p) || p.environmentId !== DEVTEST_MIGRATION_TARGET.environmentId) return unknown("IDENTITY_UNVERIFIED");
      if (!uuid(p.id) || !["STAGED", "COMMITTED"].includes(p.status) || !object(p.patch)) return unknown("INCOMPLETE_RESPONSE");
      staged = Object.keys(normalizeStagedPatch(p.patch)).length ? "PRESENT" : "EMPTY";
      // EnvironmentPatchStatus also includes COMMITTED in Railway's schema.
      // A terminal status alone never proves staged 0: require an empty patch.
      // This read-only interpretation does not relax migration mutation checks.
      if (p.status === "COMMITTED" && staged !== "EMPTY") return unknown("INCOMPLETE_RESPONSE");
    }
    const reasons = [...migratedWebIssues(d.environment.config, d.web.restartPolicyType), ...(staged === "PRESENT" ? ["STAGED_CHANGES" as const] : [])];
    return Object.freeze({ status: reasons.length ? "MISMATCH" : "MATCH", reasons: Object.freeze(reasons), observedAt, staged, webDeploymentId: web.id, webSha: web.sha, apiDeploymentId: api.id, apiSha: api.sha, authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
  } catch (error) { return unknown(error instanceof MigrationFailure && error.code === "WRONG_TARGET" ? "IDENTITY_UNVERIFIED" : "INCOMPLETE_RESPONSE"); }
}
function savedConfigurationMatches(expected: Record<string, any>, after: Snapshot): boolean {
  const actual = normalizeClears(after.config, after.webRestartPolicy), wanted = clone(expected);
  const id = DEVTEST_MIGRATION_TARGET.webServiceId, web = actual.services[id], approved = wanted.services[id];
  // Only the post-save environment configuration may promote the reviewed
  // RAILPACK setting to Railway's persisted DOCKERFILE representation. This is
  // not an equivalence for ServiceInstance.builder, precommit reads or the API.
  if (approved.build?.builder === "RAILPACK" && web.build?.builder === "DOCKERFILE") {
    if (migratedWebIssues(after.config, after.webRestartPolicy).length) return false;
    approved.build.builder = "DOCKERFILE";
  }
  // Every other field/resource/value must still match the reviewed merge.
  return same(actual, wanted);
}
function unchanged(a: Snapshot, b: Snapshot, includePatch = true) {
  if (!same(a.api, b.api) || !same(a.web, b.web) || !same(a.deployments, b.deployments)) return fail("DEPLOYMENT_CHANGED");
  if (a.webRestartPolicy !== b.webRestartPolicy) return fail("CHANGESET_CHANGED");
  if (!same(a.config, b.config) || includePatch && (!same(a.patch, b.patch) || a.patchId !== b.patchId)) return fail("CHANGESET_CHANGED");
}

/** Two fixed configuration mutations only. No token, journal, executor or caller-supplied target. */
export function createDevtestConfigMigration(provider: MigrationProvider, valid: () => boolean, clock: () => number = Date.now): DevtestConfigMigration {
  let busy = false, uncertain = false, finished = false;
  let review: { id: string; expires: number; action: "STAGE" | "SAVE"; snapshot: Snapshot; hash: string } | undefined;
  const check = () => { if (!valid()) fail("SESSION_REQUIRED"); if (finished) fail("ALREADY_SAVED"); if (uncertain) fail("RESULT_UNCERTAIN"); };
  const read = async () => { check(); const s = snapshot(await provider.read()); check(); return s; };
  const issue = (s: Snapshot, action: "STAGE" | "SAVE"): MigrationReview => {
    const id = randomBytes(32).toString("hex"), expires = clock() + 60_000;
    review = { id, expires, action, snapshot: s, hash: digest(s) };
    return Object.freeze({ state: "REVIEWED", action, reviewId: id, expiresAt: expires, patchId: s.patchId!, settings: Object.freeze({ rootDirectory: "/", dockerfilePath: "Dockerfile.web", buildCommand: "NONE", startCommand: DEVTEST_MIGRATION_ADDITIONS.deploy.startCommand, healthcheckPath: "/", healthcheckTimeout: 60, restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 3, preDeployCommand: "NONE", legacyConfigFile: "NONE" }), authorizedToDeploy: false });
  };
  const consume = (id: string, action: "STAGE" | "SAVE") => {
    const r = review; review = undefined;
    if (!r || r.id !== id || r.action !== action || clock() >= r.expires) return fail("REVIEW_EXPIRED");
    return r;
  };
  const exclusive = async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy) return fail("BUSY"); busy = true;
    try { check(); return await work(); }
    catch (error) {
      review = undefined;
      if (uncertain && !(error instanceof MigrationFailure && ["DEPLOYMENT_CHANGED", "UNAUTHORIZED_CHANGESET"].includes(error.code))) return fail("RESULT_UNCERTAIN");
      if (error instanceof MigrationFailure) throw error;
      return fail("PROVIDER_UNAVAILABLE");
    }
    finally { busy = false; }
  };
  return Object.freeze({
    inspect: () => exclusive(async () => {
      review = undefined;
      const s = await read(), initial = initialPatch(s);
      if (same(s.patch, initial)) return issue(s, "STAGE");
      if (completedPatchMatches(s, initial)) return issue(s, "SAVE");
      return fail("UNAUTHORIZED_CHANGESET");
    }),
    stage: (id: string) => exclusive(async () => {
      const r = consume(id, "STAGE"), before = await read();
      if (digest(before) !== r.hash) return fail("CHANGESET_CHANGED");
      const initial = initialPatch(before);
      if (!same(before.patch, initial)) return fail("UNAUTHORIZED_CHANGESET");
      check(); if (clock() >= r.expires) return fail("REVIEW_EXPIRED");
      uncertain = true; // No automatic mutation retry, including an uncertain transport outcome.
      const receipt = await provider.stage();
      if (!valid()) return fail("RESULT_UNCERTAIN");
      if (!object(receipt) || Object.hasOwn(receipt, "errors") || receipt.data?.environmentStageChanges?.id !== before.patchId || receipt.data.environmentStageChanges.status !== "STAGED") return fail("RESULT_UNCERTAIN");
      const after = snapshot(await provider.read());
      if (!valid()) return fail("RESULT_UNCERTAIN");
      unchanged(before, after, false);
      if (after.patchId !== before.patchId || !completedPatchMatches(after, initial)) return fail("UNAUTHORIZED_CHANGESET");
      uncertain = false;
      return issue(after, "SAVE");
    }),
    save: (id: string) => exclusive(async () => {
      const r = consume(id, "SAVE"), before = await read();
      if (digest(before) !== r.hash) return fail("CHANGESET_CHANGED");
      if (!completedPatchMatches(before, initialPatch(before))) return fail("UNAUTHORIZED_CHANGESET");
      check(); if (clock() >= r.expires) return fail("REVIEW_EXPIRED");
      uncertain = true;
      const receipt = await provider.commit();
      if (!valid() || !object(receipt) || Object.hasOwn(receipt, "errors") || typeof receipt.data?.environmentPatchCommitStaged !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(receipt.data.environmentPatchCommitStaged)) return fail("RESULT_UNCERTAIN");
      const expected = normalizeClears(mergedConfig(before), "ON_FAILURE");
      // A commit returns a workflow ID. Poll reads only; never repeat the mutation.
      for (let attempt = 0; attempt < 5; attempt++) {
        const after = snapshot(await provider.read(), true);
        if (!valid()) return fail("RESULT_UNCERTAIN");
        if (!same(before.api, after.api) || !same(before.web, after.web) || !same(before.deployments, after.deployments)) return fail("DEPLOYMENT_CHANGED");
        if (after.webRestartPolicy !== "ON_FAILURE") return fail("RESULT_UNCERTAIN");
        if (!after.patchId && !Object.keys(after.patch).length && savedConfigurationMatches(expected, after)) {
          uncertain = false; finished = true;
          return Object.freeze({ state: "SAVED_WITHOUT_DEPLOYMENT", webDeploymentId: after.web.id, webSha: after.web.sha, api: "UNCHANGED", newDeployments: 0, staged: "EMPTY", authorizedToDeploy: false });
        }
        if (after.patchId !== before.patchId || !same(after.patch, before.patch) || !same(after.config, before.config)) return fail("RESULT_UNCERTAIN");
        if (attempt < 4) await new Promise<void>(resolve => setTimeout(resolve, 250));
      }
      return fail("RESULT_UNCERTAIN");
    }),
  });
}
