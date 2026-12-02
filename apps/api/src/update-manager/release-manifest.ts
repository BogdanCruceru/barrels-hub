import { createHash } from "node:crypto";
import { id, obj, sha, shape, text, validBranch, version } from "./validator";

export const repository = "BogdanCruceru/barrels-hub";
export const classes = ["DOCUMENTATION_ONLY", "WEB_ONLY", "API_ONLY", "API_AND_WEB", "PROTECTED_MIGRATION_OR_DATA_CHANGE", "UNKNOWN"] as const;
export type ReleaseClass = typeof classes[number];
export type ReleaseMode = "HISTORICAL_REPLAY" | "CURRENT_RELEASE_PREPARATION";
export const services = ["API", "WEB"] as const;
export type Service = typeof services[number];
export const compatibilityProfiles = ["DOCS_REVIEW_V1", "WEB_REVIEW_V1", "API_REVIEW_V1", "API_WEB_REVIEW_V1", "PROTECTED_REVIEW_V1", "UNSPECIFIED"] as const;
export const recoveryProfiles = ["NONE", "WEB_IMAGE_V1", "CODE_ROLLBACK_V1", "PROTECTED_CHECKPOINT_V1", "UNSPECIFIED"] as const;
export const effects = ["CONFIGURATION", "AUTHENTICATION", "AUTHORIZATION", "WORKERS", "STORAGE", "PWA", "API_CONTRACT", "DATA_CHANGE", "UPDATER_EXECUTION", "BUILD_INPUTS", "DEPENDENCIES", "ROUTING"] as const;
export type Effect = typeof effects[number];
export const coverage = ["DOCS_REVIEW", "WEB_BUILD", "API_BUILD", "API_CONTRACT", "SCHEMA_COMPATIBILITY", "MIGRATION_REHEARSAL", ...effects] as const;
export type Coverage = typeof coverage[number];
export const postChecks = ["WEB_ASSETS", "API_READY", "PROXIED_READY", "SCHEMA_LEDGER", ...effects] as const;
export type PostCheck = typeof postChecks[number];
export const evidenceKinds = [
  "changes", "compatibility", "infrastructure", "authorization", "preparation", "downtime",
  "recovery", "migration", "deployment", "verification", "physicalAcceptance",
] as const;
export type EvidenceKind = typeof evidenceKinds[number];

export type Schema = { origin: "LEGACY" | "CLEAN_BASELINE"; version: number };
export type Revision = { apiSha: string; webSha: string; schema: Schema };
export type ReleaseManifest = {
  version: 2;
  releaseId: string;
  title: string;
  description: string;
  repository: typeof repository;
  ref: string;
  serviceRefs?: Partial<Record<Service, string>>;
  sourceSha: string;
  targetId: string;
  baseline: Revision;
  candidate: Revision;
  affectedServices: Service[];
  migration: { versions: number[] } | null;
  updateClass: ReleaseClass;
  compatibilityProfile: typeof compatibilityProfiles[number];
  evidenceRefs: Partial<Record<EvidenceKind, string>>;
  recoveryProfile: typeof recoveryProfiles[number];
  rollback: Revision | null;
  postChecks: PostCheck[];
};

const manifestKeys = [
  "version", "releaseId", "title", "description", "repository", "ref", "sourceSha", "targetId",
  "baseline", "candidate", "affectedServices", "migration", "updateClass", "compatibilityProfile",
  "evidenceRefs", "recoveryProfile", "rollback", "postChecks",
];
const prose = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,!?()'’–-]*$/u;
export const digestPattern = /^[a-f0-9]{64}$/;
export function isChoice<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.some(choice => choice === value);
}
export function choiceList<T extends string>(value: unknown, values: readonly T[]): value is T[] {
  return Array.isArray(value) && value.length <= values.length &&
    value.every(item => isChoice(item, values)) && new Set(value).size === value.length;
}
export function equalMembers<T>(first: readonly T[], second: readonly T[]): boolean {
  return first.length === second.length && first.every(item => second.includes(item));
}
export function isSchema(value: unknown): value is Schema {
  return shape(value, ["origin", "version"]) && isChoice(value.origin, ["LEGACY", "CLEAN_BASELINE"]) &&
    version(value.version) && value.version > 0;
}
function isSourceRef(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("refs/heads/") &&
    validBranch(value.slice("refs/heads/".length));
}
export function isRevision(value: unknown): value is Revision {
  return shape(value, ["apiSha", "webSha", "schema"]) && text(value.apiSha, sha) &&
    text(value.webSha, sha) && isSchema(value.schema);
}
export function isReleaseManifest(value: unknown): value is ReleaseManifest {
  const keys = obj(value) && Object.hasOwn(value, "serviceRefs") ? [...manifestKeys, "serviceRefs"] : manifestKeys;
  return shape(value, keys) && value.version === 2 && text(value.releaseId, id) &&
    text(value.title, prose) && value.title.length <= 100 &&
    text(value.description, prose) && value.description.length <= 500 &&
    value.repository === repository && isSourceRef(value.ref) &&
    (!Object.hasOwn(value, "serviceRefs") || obj(value.serviceRefs) &&
      Object.entries(value.serviceRefs).every(([service, ref]) => isChoice(service, services) && isSourceRef(ref))) &&
    text(value.sourceSha, sha) && text(value.targetId, id) &&
    isRevision(value.baseline) && isRevision(value.candidate) && choiceList(value.affectedServices, services) &&
    (value.migration === null || (shape(value.migration, ["versions"]) && Array.isArray(value.migration.versions) &&
      value.migration.versions.length > 0 && value.migration.versions.length <= 100 &&
      value.migration.versions.every(item => version(item) && item > 0))) &&
    isChoice(value.updateClass, classes) && isChoice(value.compatibilityProfile, compatibilityProfiles) &&
    obj(value.evidenceRefs) && Object.entries(value.evidenceRefs).every(([kind, reference]) =>
      isChoice(kind, evidenceKinds) && text(reference, id)) &&
    new Set(Object.values(value.evidenceRefs)).size === Object.keys(value.evidenceRefs).length &&
    isChoice(value.recoveryProfile, recoveryProfiles) && (value.rollback === null || isRevision(value.rollback)) &&
    choiceList(value.postChecks, postChecks);
}

/** Hash only validated JSON shapes. Key order is irrelevant; array order is significant. */
export function releaseDigest(value: unknown): string {
  function canonical(item: unknown): string {
    if (Array.isArray(item)) return "[" + item.map(canonical).join(",") + "]";
    if (obj(item)) {
      return "{" + Object.keys(item).sort().map(key => JSON.stringify(key) + ":" + canonical(item[key])).join(",") + "}";
    }
    return JSON.stringify(item);
  }
  return createHash("sha256").update(canonical(value), "utf8").digest("hex");
}
