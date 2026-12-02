export type Status = "READY" | "BLOCKED" | "UNKNOWN";
export type Check = { id: string; status: Status; basis: "local-validation" | "untrusted-declaration"; message: string };
export type Report = { status: Status; checks: Check[]; authorizedToDeploy: false; errors?: string[] };
type Obj = Record<string, unknown>;
export const id = /^[a-z][a-z0-9_-]{1,63}$/;
export const sha = /^[0-9a-f]{40}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const project = /^[a-z]{20}$/;
export function validBranch(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(value)) return false;
  if (value.endsWith(".") || value.endsWith("/") || value.includes("..") || value.includes("//") || value.includes("@{")) return false;
  return value.split("/").every(part => !part.startsWith(".") && !part.endsWith(".lock"));
}
export const obj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
export const shape = (v: unknown, keys: string[]): v is Obj => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
export const text = (v: unknown, pattern: RegExp): v is string => typeof v === "string" && pattern.test(v);
export const version = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 100000;
const nullableBoolean = (v: unknown) => v === null || typeof v === "boolean";
const identity = ["railwayProjectId", "railwayEnvironmentId", "apiServiceId", "webServiceId", "supabaseProjectId", "branch"];
const instanceKeys = ["id", "classification", ...identity, "critical"];
const manifestKeys = ["version", "releaseId", "targetId", "sourceSha", "apiSha", "webSha", "minSchema", "maxSchema", "origin", "migrations", "rollbackCompatible", "devtestAccepted"];
const evidenceKeys = ["observedAt", ...identity, "apiSha", "webSha", "schemaVersion", "schemaOrigin", "deploymentState", "stagedChanges", "backupVerified", "testsVerified"];
function validIdentity(v: Obj): boolean {
  return identity.slice(0, 4).every(k => text(v[k], uuid)) && text(v.supabaseProjectId, project) && validBranch(v.branch);
}
function invalid(errors: string[]): Report { return { status: "BLOCKED", checks: [], authorizedToDeploy: false, errors }; }
/** Shared by the two offline manifest versions. */
export function validateRegistry(registry: unknown): string[] {
  const errors: string[] = [];
  if (!shape(registry, ["version", "instances"]) || registry.version !== 1 || !Array.isArray(registry.instances) || registry.instances.length < 1 || registry.instances.length > 100) errors.push("registry_invalid");
  else {
    const seen = new Map<string, Set<string>>();
    for (const entry of registry.instances) {
      if (!shape(entry, instanceKeys) || !text(entry.id, id) || !["DEVTEST", "CLIENT_PRODUCTION", "COMMERCIAL"].includes(String(entry.classification)) || typeof entry.critical !== "boolean" || !validIdentity(entry)) { errors.push("instance_invalid"); continue; }
      for (const field of ["id", ...identity.slice(0, 5)]) {
        const value = String(entry[field]).toLowerCase();
        const set = seen.get(field) ?? new Set<string>();
        if (set.has(value)) errors.push("duplicate_" + field);
        set.add(value); seen.set(field, set);
      }
      const serviceSet = seen.get("all_services") ?? new Set<string>();
      for (const service of [entry.apiServiceId, entry.webServiceId]) { const key = String(service).toLowerCase(); if (serviceSet.has(key)) errors.push("duplicate_service"); serviceSet.add(key); }
      seen.set("all_services", serviceSet);
    }
  }
  return errors;
}

/** Accept unknown at the only evaluation boundary; input is never trusted as live evidence. */
export function evaluate(registry: unknown, manifest: unknown, evidence: unknown, now = new Date()): Report {
  const errors = validateRegistry(registry);
  if (!shape(manifest, manifestKeys) || manifest.version !== 1 || !text(manifest.releaseId, id) || !text(manifest.targetId, id) || !["sourceSha", "apiSha", "webSha"].every(k => text(manifest[k], sha)) || !version(manifest.minSchema) || !version(manifest.maxSchema) || (manifest.minSchema as number) > (manifest.maxSchema as number) || !["LEGACY", "CLEAN_BASELINE"].includes(String(manifest.origin)) || !["none", "required"].includes(String(manifest.migrations)) || !nullableBoolean(manifest.rollbackCompatible) || typeof manifest.devtestAccepted !== "boolean") errors.push("manifest_invalid");
  if (evidence !== null && (!shape(evidence, evidenceKeys) || !validIdentity(evidence) || typeof evidence.observedAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(evidence.observedAt) || !Number.isFinite(Date.parse(evidence.observedAt)) || new Date(evidence.observedAt).toISOString() !== evidence.observedAt || !["apiSha", "webSha"].every(k => text(evidence[k], sha)) || !version(evidence.schemaVersion) || !["LEGACY", "CLEAN_BASELINE"].includes(String(evidence.schemaOrigin)) || !["SUCCESS", "IN_PROGRESS", "FAILED"].includes(String(evidence.deploymentState)) || typeof evidence.stagedChanges !== "boolean" || !nullableBoolean(evidence.backupVerified) || !nullableBoolean(evidence.testsVerified))) errors.push("evidence_invalid");
  if (!Number.isFinite(now.getTime())) errors.push("clock_invalid");
  if (errors.length || !obj(registry) || !obj(manifest) || !Array.isArray(registry.instances)) return invalid([...new Set(errors)]);
  const checks: Check[] = [];
  const add = (id: string, status: Status, basis: Check["basis"], message: string) => checks.push({ id, status, basis, message });
  const instance = registry.instances.find((v: Obj) => v.id === manifest.targetId) as Obj | undefined;
  if (!instance) return { status: "BLOCKED", checks: [{ id: "target", status: "BLOCKED", basis: "local-validation", message: "Target absent from registry." }], authorizedToDeploy: false };
  add("target", "READY", "local-validation", "Target present in local registry; identity not verified.");
  add("migration", manifest.migrations === "required" ? "BLOCKED" : "UNKNOWN", "untrusted-declaration", "Migration declaration is unverified; this tool performs no migration.");
  add("rollback", manifest.rollbackCompatible === false ? "BLOCKED" : "UNKNOWN", "untrusted-declaration", "Rollback compatibility is not independently verified.");
  add("acceptance", manifest.devtestAccepted === false ? "BLOCKED" : "UNKNOWN", "untrusted-declaration", "Acceptance is not independently verified.");
  if (evidence === null) add("evidence", "UNKNOWN", "untrusted-declaration", "No evidence supplied.");
  else if (obj(evidence)) {
    const age = now.getTime() - Date.parse(String(evidence.observedAt));
    add("freshness", "UNKNOWN", "untrusted-declaration", age < 0 || age > 900000 ? "Timestamp is future or stale." : "Timestamp is recent but authenticity is unknown.");
    for (const field of identity) add("identity:" + field, (field === "branch" ? evidence[field] === instance[field] : String(evidence[field]).toLowerCase() === String(instance[field]).toLowerCase()) ? "UNKNOWN" : "BLOCKED", "untrusted-declaration", "Comparison uses unverified local input.");
    add("schema", (evidence.schemaVersion as number) >= (manifest.minSchema as number) && (evidence.schemaVersion as number) <= (manifest.maxSchema as number) && evidence.schemaOrigin === manifest.origin ? "UNKNOWN" : "BLOCKED", "untrusted-declaration", "Schema comparison uses unverified local input.");
    add("deployment", evidence.deploymentState === "SUCCESS" ? "UNKNOWN" : "BLOCKED", "untrusted-declaration", "Deployment state is unverified.");
    add("staged", evidence.stagedChanges ? "BLOCKED" : "UNKNOWN", "untrusted-declaration", "Staged state is unverified.");
    for (const field of ["backupVerified", "testsVerified"]) add(field, evidence[field] === false ? "BLOCKED" : "UNKNOWN", "untrusted-declaration", "Boolean assertion is not evidence.");
    add("artifact", "UNKNOWN", "untrusted-declaration", "SHA format does not prove artifact provenance or compatibility.");
  }
  add("provider-authenticity", "UNKNOWN", "untrusted-declaration", "No provider or authenticated evidence is queried.");
  return { status: checks.some(c => c.status === "BLOCKED") ? "BLOCKED" : "UNKNOWN", checks, authorizedToDeploy: false };
}
