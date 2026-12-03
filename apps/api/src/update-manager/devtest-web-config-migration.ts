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
export const SAVED_CONFIGURATION_FIELDS: readonly string[] = Object.freeze([
  "$", "errors", "data", "data.environment", "data.environment.id", "data.environment.projectId", "data.service", "data.service.id", "data.service.projectId", "data.apiService", "data.apiService.id", "data.apiService.projectId",
  "data.environment.config", "data.environment.config.services", "data.deployments",
  ...[DEVTEST_MIGRATION_TARGET.webServiceId, DEVTEST_MIGRATION_TARGET.apiServiceId].map(id => `data.environment.config.services.${id}`),
  `data.environment.config.services.${DEVTEST_MIGRATION_TARGET.webServiceId}.deploy`,
  ...["api", "web"].flatMap(key => [`data.${key}`, `data.${key}.serviceId`, `data.${key}.environmentId`, `data.${key}.activeDeployments`, `data.${key}.activeDeployments[0]`, `data.${key}.activeDeployments[0].id`, `data.${key}.activeDeployments[0].status`, `data.${key}.activeDeployments[0].meta`, `data.${key}.activeDeployments[0].meta.commitHash`]),
  "data.environmentStagedChanges", "data.environmentStagedChanges.environmentId", "data.environmentStagedChanges.id", "data.environmentStagedChanges.status", "data.environmentStagedChanges.patch",
]);
export const SAVED_CONFIGURATION_ISSUES = ["MISSING_FIELD", "NULL_VALUE", "EXPECTED_OBJECT", "EXPECTED_ARRAY", "EXPECTED_STRING", "EMPTY_ID", "ID_TOO_LONG", "INVALID_ID_CHARACTERS", "INVALID_UUID", "INVALID_SHA", "TARGET_MISMATCH", "EXPECTED_SINGLE_ACTIVE_DEPLOYMENT", "DEPLOYMENT_NOT_SUCCESS", "DUPLICATE_ACTIVE_DEPLOYMENT", "GRAPHQL_ERRORS_FIELD_PRESENT", "UNSUPPORTED_STATUS", "IN_PROGRESS", "COMMITTED_PATCH_NOT_EMPTY", "VALIDATION_FAILED"] as const;
type SavedConfigurationIssue = typeof SAVED_CONFIGURATION_ISSUES[number];
export type SavedConfigurationDiagnostic = Readonly<{ field: string; reason: SavedConfigurationIssue }>;
/** Never project provider-supplied paths, values, messages or extra properties. */
export function sanitizeSavedConfigurationDiagnostic(value: unknown): SavedConfigurationDiagnostic | null {
  return object(value) && SAVED_CONFIGURATION_FIELDS.includes(value.field) && SAVED_CONFIGURATION_ISSUES.includes(value.reason)
    ? Object.freeze({ field: value.field, reason: value.reason }) : null;
}
export type SavedConfigurationObservation = Readonly<{ status: "MATCH" | "MISMATCH" | "UNKNOWN"; reasons: readonly typeof SAVED_CONFIGURATION_REASONS[number][]; diagnostic: SavedConfigurationDiagnostic | null; observedAt: string; staged: "EMPTY" | "PRESENT" | "UNKNOWN"; deploymentsSettled?: true; webDeploymentId: string | null; webSha: string | null; apiDeploymentId: string | null; apiSha: string | null; authorizedToDeploy: false; effectiveDeploymentConfiguration: "UNKNOWN" }>;
type ResponseReject = (code: MigrationError, field: string, reason: SavedConfigurationIssue) => never;
class SavedResponseFailure extends MigrationFailure {
  readonly diagnostic: SavedConfigurationDiagnostic;
  constructor(code: MigrationError, field: string, reason: SavedConfigurationIssue) { super(code); this.diagnostic = Object.freeze({ field, reason }); }
}
const rejectSavedResponse: ResponseReject = (code, field, reason) => { throw new SavedResponseFailure(code, field, reason); };
const fieldIssue = (parent: Record<string, any>, key: string, invalid: SavedConfigurationIssue): SavedConfigurationIssue => !Object.hasOwn(parent, key) ? "MISSING_FIELD" : parent[key] === null ? "NULL_VALUE" : invalid;
const objectIssue = (value: unknown): SavedConfigurationIssue => value === undefined ? "MISSING_FIELD" : value === null ? "NULL_VALUE" : "EXPECTED_OBJECT";
// Railway's patch ID is opaque: preserve it exactly, without UUID inference,
// trimming, case folding or coercion. The size/character bounds are local
// input hygiene, not an assumed provider identifier alphabet or encoding.
function opaquePatchIdIssue(value: unknown): SavedConfigurationIssue | null {
  if (typeof value !== "string") return "EXPECTED_STRING";
  if (value.length === 0) return "EMPTY_ID";
  if (Buffer.byteLength(value, "utf8") > 1024) return "ID_TOO_LONG";
  if (/[\s\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) return "INVALID_ID_CHARACTERS";
  return null;
}
type Active = { id: string; sha: string };
type Snapshot = { config: Record<string, any>; patch: Record<string, any>; patchId: string | null; api: Active; web: Active; webRestartPolicy: "ON_FAILURE" | "ALWAYS" | "NEVER"; deployments: string[] };
function active(v: unknown, serviceId: string, binding: "api" | "web", reject: ResponseReject): Active {
  const t = DEVTEST_MIGRATION_TARGET, prefix = `data.${binding}`;
  if (!object(v)) return reject("WRONG_TARGET", prefix, objectIssue(v));
  if (v.serviceId !== serviceId) return reject("WRONG_TARGET", `${prefix}.serviceId`, fieldIssue(v, "serviceId", "TARGET_MISMATCH"));
  if (v.environmentId !== t.environmentId) return reject("WRONG_TARGET", `${prefix}.environmentId`, fieldIssue(v, "environmentId", "TARGET_MISMATCH"));
  if (!Array.isArray(v.activeDeployments)) return reject("WRONG_TARGET", `${prefix}.activeDeployments`, fieldIssue(v, "activeDeployments", "EXPECTED_ARRAY"));
  if (v.activeDeployments.length !== 1) return reject("WRONG_TARGET", `${prefix}.activeDeployments`, "EXPECTED_SINGLE_ACTIVE_DEPLOYMENT");
  const d = v.activeDeployments[0];
  const path = `${prefix}.activeDeployments[0]`;
  if (!object(d)) return reject("INVALID_RESPONSE", path, objectIssue(d));
  if (!uuid(d.id)) return reject("INVALID_RESPONSE", `${path}.id`, fieldIssue(d, "id", "INVALID_UUID"));
  if (d.status !== "SUCCESS") return reject("INVALID_RESPONSE", `${path}.status`, fieldIssue(d, "status", "DEPLOYMENT_NOT_SUCCESS"));
  if (!object(d.meta)) return reject("INVALID_RESPONSE", `${path}.meta`, fieldIssue(d, "meta", "EXPECTED_OBJECT"));
  if (!sha(d.meta.commitHash)) return reject("INVALID_RESPONSE", `${path}.meta.commitHash`, fieldIssue(d.meta, "commitHash", "INVALID_SHA"));
  return { id: d.id, sha: d.meta.commitHash };
}
function configurationScope(raw: unknown, reject: ResponseReject = fail) {
  const t = DEVTEST_MIGRATION_TARGET;
  if (!object(raw)) return reject("INVALID_RESPONSE", "$", objectIssue(raw));
  if (Object.hasOwn(raw, "errors")) return reject("INVALID_RESPONSE", "errors", "GRAPHQL_ERRORS_FIELD_PRESENT");
  if (!object(raw.data)) return reject("INVALID_RESPONSE", "data", fieldIssue(raw, "data", "EXPECTED_OBJECT"));
  const d = raw.data;
  for (const [key, id] of [["environment", t.environmentId], ["service", t.webServiceId], ["apiService", t.apiServiceId]] as const) {
    if (!object(d[key])) return reject("WRONG_TARGET", `data.${key}`, fieldIssue(d, key, "EXPECTED_OBJECT"));
    if (d[key].id !== id) return reject("WRONG_TARGET", `data.${key}.id`, fieldIssue(d[key], "id", "TARGET_MISMATCH"));
    if (d[key].projectId !== t.projectId) return reject("WRONG_TARGET", `data.${key}.projectId`, fieldIssue(d[key], "projectId", "TARGET_MISMATCH"));
  }
  if (!object(d.environment.config)) return reject("INVALID_RESPONSE", "data.environment.config", fieldIssue(d.environment, "config", "EXPECTED_OBJECT"));
  if (!object(d.environment.config.services)) return reject("INVALID_RESPONSE", "data.environment.config.services", fieldIssue(d.environment.config, "services", "EXPECTED_OBJECT"));
  for (const id of [t.webServiceId, t.apiServiceId]) if (!object(d.environment.config.services[id])) return reject("INVALID_RESPONSE", `data.environment.config.services.${id}`, fieldIssue(d.environment.config.services, id, "EXPECTED_OBJECT"));
  const api = active(d.api, t.apiServiceId, "api", reject), web = active(d.web, t.webServiceId, "web", reject);
  if (api.id === web.id) return reject("WRONG_TARGET", "data.web.activeDeployments[0].id", "DUPLICATE_ACTIVE_DEPLOYMENT");
  return { d, api, web };
}
function normalizeStagedPatch(value: Record<string, any>): Record<string, any> {
  const patch = clone(value);
  // Only known empty top-level resource maps are provider serialization noise.
  // Preserve all entries, scalar clears/false values and unknown containers.
  for (const key of ["services", "sharedVariables", "volumes", "buckets", "groups"]) if (object(patch[key]) && Object.keys(patch[key]).length === 0) delete patch[key];
  return patch;
}
/** Shared read-only interpretation; callers bind their already verified target.
 * Invalid/incomplete evidence throws and must never be treated as an empty patch.
 * Migration staging/commit validation remains separate and unchanged. */
export function inspectReadonlyStagedChanges(data: Record<string, any>, environmentId: string): 'EMPTY' | 'PRESENT' {
  const path = 'data.environmentStagedChanges';
  if (!Object.hasOwn(data, 'environmentStagedChanges')) return rejectSavedResponse('INVALID_RESPONSE', path, 'MISSING_FIELD');
  const p = data.environmentStagedChanges;
  if (p === null) return 'EMPTY';
  if (!object(p)) return rejectSavedResponse('WRONG_TARGET', path, objectIssue(p));
  if (p.environmentId !== environmentId) return rejectSavedResponse('WRONG_TARGET', `${path}.environmentId`, fieldIssue(p, 'environmentId', 'TARGET_MISMATCH'));
  const idIssue = opaquePatchIdIssue(p.id);
  if (idIssue) return rejectSavedResponse('INVALID_RESPONSE', `${path}.id`, fieldIssue(p, 'id', idIssue));
  if (!['STAGED', 'COMMITTED'].includes(p.status)) return rejectSavedResponse('INVALID_RESPONSE', `${path}.status`, fieldIssue(p, 'status', p.status === 'APPLYING' ? 'IN_PROGRESS' : 'UNSUPPORTED_STATUS'));
  if (!object(p.patch)) return rejectSavedResponse('INVALID_RESPONSE', `${path}.patch`, fieldIssue(p, 'patch', 'EXPECTED_OBJECT'));
  const staged = Object.keys(normalizeStagedPatch(p.patch)).length ? 'PRESENT' : 'EMPTY';
  if (p.status === 'COMMITTED' && staged !== 'EMPTY') return rejectSavedResponse('INVALID_RESPONSE', `${path}.patch`, 'COMMITTED_PATCH_NOT_EMPTY');
  return staged;
}
function settledDeployments(d: Record<string, any>, api: { id: string }, web: { id: string }) {
  const t = DEVTEST_MIGRATION_TARGET;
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
  return deployments;
}
function snapshot(raw: unknown, allowApplying = false): Snapshot {
  const t = DEVTEST_MIGRATION_TARGET, { d, api, web } = configurationScope(raw);
  if (!["ON_FAILURE", "ALWAYS", "NEVER"].includes(d.web.restartPolicyType)) return fail("INVALID_RESPONSE");
  if (web.id !== webId || web.sha !== webSha) return fail("DEPLOYMENT_CHANGED");
  const deployments = settledDeployments(d, api, web);
  if (!Object.hasOwn(d, "environmentStagedChanges")) return fail("INVALID_RESPONSE");
  let patch: Record<string, any> = {}, patchId: string | null = null;
  if (d.environmentStagedChanges !== null) {
    const p = d.environmentStagedChanges;
    if (!object(p) || opaquePatchIdIssue(p.id) !== null || p.environmentId !== t.environmentId || !(p.status === "STAGED" || allowApplying && p.status === "APPLYING") || !object(p.patch)) return fail("INVALID_RESPONSE");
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
export function inspectSavedDevtestConfiguration(raw: unknown, observedAt = new Date().toISOString(), checkDeployments = false): SavedConfigurationObservation {
  const unknown = (reason: typeof SAVED_CONFIGURATION_REASONS[number], diagnostic: SavedConfigurationDiagnostic): SavedConfigurationObservation => Object.freeze({ status: "UNKNOWN", reasons: Object.freeze([reason]), diagnostic: sanitizeSavedConfigurationDiagnostic(diagnostic), observedAt, staged: "UNKNOWN", webDeploymentId: null, webSha: null, apiDeploymentId: null, apiSha: null, authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
  let evaluatingField = "$";
  try {
    const { d, api, web } = configurationScope(raw, rejectSavedResponse);
    evaluatingField = 'data.environmentStagedChanges.patch';
    const staged = inspectReadonlyStagedChanges(d, DEVTEST_MIGRATION_TARGET.environmentId);
    evaluatingField = "data.environment.config";
    const deploy = d.environment.config.services[DEVTEST_MIGRATION_TARGET.webServiceId].deploy;
    // These truthy primitives already fail during clear/default normalization.
    // Locate that rejection without changing the missing/null setting policy.
    if (deploy && typeof deploy !== "object") return rejectSavedResponse("INVALID_RESPONSE", `data.environment.config.services.${DEVTEST_MIGRATION_TARGET.webServiceId}.deploy`, "EXPECTED_OBJECT");
    const reasons = [...migratedWebIssues(d.environment.config, d.web.restartPolicyType), ...(staged === "PRESENT" ? ["STAGED_CHANGES" as const] : [])];
    if (checkDeployments) {
      evaluatingField = 'data.deployments';
      settledDeployments(d, api, web);
    }
    return Object.freeze({ status: reasons.length ? "MISMATCH" : "MATCH", reasons: Object.freeze(reasons), diagnostic: null, observedAt, staged, ...(checkDeployments ? { deploymentsSettled: true as const } : {}), webDeploymentId: web.id, webSha: web.sha, apiDeploymentId: api.id, apiSha: api.sha, authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
  } catch (error) { return unknown(error instanceof MigrationFailure && error.code === "WRONG_TARGET" ? "IDENTITY_UNVERIFIED" : "INCOMPLETE_RESPONSE", error instanceof SavedResponseFailure ? error.diagnostic : { field: evaluatingField, reason: "VALIDATION_FAILED" }); }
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
