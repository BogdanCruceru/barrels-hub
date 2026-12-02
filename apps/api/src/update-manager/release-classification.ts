import { classifyHistoricalPath } from "./historical-change-path";
import { releaseDigest, type Coverage, type Effect, type PostCheck, type ReleaseClass, type ReleaseManifest, type Service } from "./release-manifest";

export type Comparison = {
  baseSha: string;
  candidateSha: string;
  changes: { path: string; status: "A" | "M" | "D" | "T" | "R"; previousPath?: string }[];
  ddl?: boolean;
};
type Classification = { updateClass: ReleaseClass; services: Service[]; effects: Effect[]; schemaRisk: boolean };

const pathEffects = [
  ["PWA", /(?:^|\/)(?:pwa[^/]*|service-worker[^/]*|sw\.[^/]+|manifest\.webmanifest)$/i],
  ["STORAGE", /(?:storage|attachments?|media|upload)/i],
  ["WORKERS", /^apps\/api\/.*(?:worker|outbox|push)/i],
  ["AUTHENTICATION", /(?:authenticat|auth[/._-]|login|logout|session|jwt)/i],
  ["AUTHORIZATION", /(?:authoriz|permissions?|roles|policy|policies|access|(?:^|[/._-])rls)/i],
  ["ROUTING", /(?:^|\/)(?:[^/]*rout(?:e|er|ing)[^/]*|Caddyfile|nginx\.conf)$/i],
] as const;
const documentation = /^(?:(?:docs\/|apps\/api\/src\/update-manager\/).*|[^/]+)\.(?:md|mdx)$/i;
const auxiliary = /^(?:tools\/(?:recovery-v\d+|release-b-lab)\/)|(?:^|\/)(?:fixtures|__tests__|__fixtures__)(?:\/|$)|\.(?:spec|test)\.[^/]+$/i;
const deps = /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|package-lock\.json|yarn\.lock|\.npmrc)$/i;
const build = /(?:^|\/)(?:Dockerfile(?:\.[^/]+)?|[^/]+\.Dockerfile|\.dockerignore|tsconfig(?:\.[^/]+)?\.json|vite\.config\.[^/]+|nest-cli\.json|Caddyfile|nginx\.conf)$/i;
const dbSchema = /^apps\/api\/src\/database\/(?:database-initialization(?:\.[^/]+)?|schema[^/]*|migrat[^/]*)(?:\/|$)/i;

export function changedServices(manifest: ReleaseManifest): Service[] {
  return (["API", "WEB"] as const).filter(service => {
    const key = service === "API" ? "apiSha" : "webSha";
    return manifest.baseline[key] !== manifest.candidate[key];
  });
}

/** Compare caller projections with the independently enumerated pair inventories. */
export function matchesComparisons(projected: Comparison[], observed: readonly Comparison[]): boolean {
  const keys = (comparisons: readonly Comparison[]) => new Set(comparisons.map(pair =>
    releaseDigest({
      baseSha: pair.baseSha, candidateSha: pair.candidateSha,
      changes: pair.changes.map(change => releaseDigest(change)).sort(),
    })));
  const expected = keys(observed);
  const supplied = keys(projected);
  return supplied.size === projected.length && supplied.size === expected.size &&
    [...supplied].every(pair => expected.has(pair));
}

/** Infer impact from both ends of a rename, scoped source changes and reviewed effects. */
export function classifyRelease(comparisons: readonly Comparison[], reviewedEffects: Effect[]): Classification {
  const changes = comparisons.flatMap(comparison => comparison.changes);
  const paths = new Set(changes.flatMap(change => change.previousPath ? [change.previousPath, change.path] : [change.path]));
  const effects = new Set(reviewedEffects);
  const scope = new Set<Service>();
  let schemaRisk = comparisons.some(comparison => comparison.ddl === true);
  let unknown = changes.some(change => change.status === "T");
  let onlyDocs = paths.size > 0;
  for (const path of paths) {
    if (documentation.test(path)) continue;
    onlyDocs = false;
    if (auxiliary.test(path)) continue;

    const { categories } = classifyHistoricalPath(path);
    const sharedContract = path.startsWith("packages/contracts/");
    const packageInput = deps.test(path);
    const buildInput = build.test(path);
    const inSharedRoot = !path.includes("/") && (buildInput || packageInput);
    const platformBuild = path === "Dockerfile.api" || path === "Dockerfile.web" || path === "Caddyfile" || path === "nginx.conf";
    const sharedInput = sharedContract || inSharedRoot && !platformBuild;
    const api = sharedInput || categories.includes("API") || path === "Dockerfile.api";
    const web = sharedInput || categories.includes("WEB") || path === "Dockerfile.web" || path === "Caddyfile" || path === "nginx.conf";
    if (api) scope.add("API");
    if (web) scope.add("WEB");
    if (sharedContract) effects.add("API_CONTRACT");
    if (path.startsWith("apps/api/src/update-manager/")) effects.add("UPDATER_EXECUTION");
    if (packageInput) effects.add("DEPENDENCIES");
    if (buildInput) effects.add("BUILD_INPUTS");
    if (categories.includes("MIGRATION") || dbSchema.test(path)) schemaRisk = true;
    if (categories.includes("CONFIGURATION") || buildInput || packageInput) effects.add("CONFIGURATION");
    for (const [effect, pattern] of pathEffects) if (pattern.test(path)) effects.add(effect);
    if (!api && !web && !categories.includes("MIGRATION")) unknown = true;
  }
  const inferredServices = (["API", "WEB"] as const).filter(service => scope.has(service));
  let updateClass: ReleaseClass = "UNKNOWN";
  if (paths.size && !unknown) {
    if (schemaRisk || effects.has("DATA_CHANGE")) updateClass = "PROTECTED_MIGRATION_OR_DATA_CHANGE";
    else if (onlyDocs && effects.size === 0) updateClass = "DOCUMENTATION_ONLY";
    else if (scope.size === 2) updateClass = "API_AND_WEB";
    else if (scope.has("API")) updateClass = "API_ONLY";
    else if (scope.has("WEB")) updateClass = "WEB_ONLY";
  }
  return { updateClass, services: inferredServices, effects: [...effects].sort(), schemaRisk };
}

export const policies = {
  DOCUMENTATION_ONLY: { compatibility: "DOCS_REVIEW_V1", recovery: "NONE" },
  WEB_ONLY: { compatibility: "WEB_REVIEW_V1", recovery: "WEB_IMAGE_V1" },
  API_ONLY: { compatibility: "API_REVIEW_V1", recovery: "CODE_ROLLBACK_V1" },
  API_AND_WEB: { compatibility: "API_WEB_REVIEW_V1", recovery: "CODE_ROLLBACK_V1" },
  PROTECTED_MIGRATION_OR_DATA_CHANGE: { compatibility: "PROTECTED_REVIEW_V1", recovery: "PROTECTED_CHECKPOINT_V1" },
} as const;

export function requiredCoverage(classification: Classification, migration: boolean): Coverage[] {
  const required = new Set<Coverage>(classification.effects);
  if (classification.updateClass === "DOCUMENTATION_ONLY") required.add("DOCS_REVIEW");
  if (classification.services.includes("API") || classification.schemaRisk) required.add("SCHEMA_COMPATIBILITY");
  if (classification.services.includes("API")) required.add("API_BUILD");
  if (classification.services.includes("WEB")) {
    required.add("WEB_BUILD");
    required.add("API_CONTRACT");
  }
  if (migration || classification.schemaRisk) required.add("MIGRATION_REHEARSAL");
  return [...required].sort();
}

export function requiredPostChecks(classification: Classification, migration: boolean): PostCheck[] {
  const required = new Set<PostCheck>(classification.effects);
  if (classification.services.includes("API")) {
    required.add("API_READY");
    required.add("PROXIED_READY");
  }
  if (classification.services.includes("WEB")) {
    required.add("WEB_ASSETS");
    required.add("PROXIED_READY");
  }
  if (migration || classification.schemaRisk) required.add("SCHEMA_LEDGER");
  return [...required].sort();
}
