import { classifyHistoricalPath } from "./historical-change-path";
import { type Coverage, type Effect, type PostCheck, type ReleaseClass, type ReleaseManifest, type Service } from "./release-manifest";

export type Comparison = {
  baseSha: string;
  candidateSha: string;
  changes: { path: string; status: "A" | "M" | "D" | "T" }[];
};
type Classification = { updateClass: ReleaseClass; services: Service[]; effects: Effect[] };

const pathEffects = [
  ["PWA", /(?:^|\/)(?:pwa[^/]*|service-worker[^/]*|sw\.[^/]+|manifest\.webmanifest)$/i],
  ["STORAGE", /(?:storage|attachments?|media|upload)/i],
  ["WORKERS", /^apps\/api\/.*(?:worker|outbox|push)/i],
  ["AUTHENTICATION", /(?:authenticat|auth[/._-]|login|logout|session|jwt)/i],
  ["AUTHORIZATION", /(?:authoriz|permissions?|roles|policy|policies|access|(?:^|[/._-])rls)/i],
  ["CONFIGURATION", /(?:^|\/)(?:Dockerfile\.[^/]+|Caddyfile|package\.json|pnpm-lock\.yaml)$/i],
] as const;

export function changedServices(manifest: ReleaseManifest): Service[] {
  return (["API", "WEB"] as const).filter(service => {
    const key = service === "API" ? "apiSha" : "webSha";
    return manifest.baseline[key] !== manifest.candidate[key];
  });
}

/** Require complete, exact baseline/candidate comparison pairs for the affected services. */
export function matchesComparisons(manifest: ReleaseManifest, comparisons: Comparison[]): boolean {
  const relevantPairs = new Set(changedServices(manifest).map(service => {
    const key = service === "API" ? "apiSha" : "webSha";
    return manifest.baseline[key] + ":" + manifest.candidate[key];
  }));
  if (relevantPairs.size === 0) {
    const comparison = comparisons[0];
    return comparisons.length === 1 && comparison !== undefined &&
      [manifest.baseline.apiSha, manifest.baseline.webSha].includes(comparison.baseSha) &&
      comparison.candidateSha === manifest.sourceSha && comparison.baseSha !== comparison.candidateSha;
  }
  return comparisons.length === relevantPairs.size &&
    comparisons.every(({ baseSha, candidateSha }) => relevantPairs.delete(baseSha + ":" + candidateSha)) &&
    comparisons.some(comparison => comparison.candidateSha === manifest.sourceSha);
}

/** Classify the supplied actual change inventory and reviewed effects, never the claimed class. */
export function classifyRelease(comparisons: Comparison[], reviewedEffects: Effect[]): Classification {
  const paths = new Set(comparisons.flatMap(comparison => comparison.changes.map(change => change.path)));
  const effects = new Set(reviewedEffects);
  const scope = new Set<Service>();
  let migration = false;
  let unknown = comparisons.some(comparison => comparison.changes.some(change => change.status === "T"));
  let onlyDocs = paths.size > 0;
  for (const path of paths) {
    const { categories } = classifyHistoricalPath(path);
    if (/^(?:docs\/.*|[^/]+)\.(?:md|mdx)$/i.test(path)) continue;
    onlyDocs = false;

    // Release tooling and tests are kept in the diff, but cannot establish a changed service alone.
    if (/^(tools\/(?:recovery-v\d+|release-b-lab)\/|apps\/api\/src\/update-manager\/)/.test(path) ||
        /\.(?:spec|test)\.[^/]+$/.test(path)) continue;

    const sharedContract = path.startsWith("packages/contracts/");
    if (sharedContract || categories.includes("API") || path === "Dockerfile.api") scope.add("API");
    if (sharedContract || categories.includes("WEB") || path === "Dockerfile.web" || path === "Caddyfile") scope.add("WEB");
    if (sharedContract) effects.add("API_CONTRACT");
    if (categories.includes("MIGRATION")) migration = true;
    if (categories.includes("CONFIGURATION")) effects.add("CONFIGURATION");
    for (const [effect, pattern] of pathEffects) if (pattern.test(path)) effects.add(effect);

    if (!sharedContract && !categories.includes("API") && !categories.includes("WEB") &&
        !categories.includes("MIGRATION") && !["Dockerfile.api", "Dockerfile.web", "Caddyfile"].includes(path)) unknown = true;
  }
  const inferredServices = (["API", "WEB"] as const).filter(service => scope.has(service));
  let updateClass: ReleaseClass = "UNKNOWN";
  if (paths.size && !unknown) {
    if (migration || effects.has("DATA_CHANGE")) updateClass = "PROTECTED_MIGRATION_OR_DATA_CHANGE";
    else if (onlyDocs && effects.size === 0) updateClass = "DOCUMENTATION_ONLY";
    else if (scope.size === 2) updateClass = "API_AND_WEB";
    else if (scope.has("API")) updateClass = "API_ONLY";
    else if (scope.has("WEB")) updateClass = "WEB_ONLY";
  }
  return { updateClass, services: inferredServices, effects: [...effects].sort() };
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
  if (classification.services.includes("API")) {
    required.add("API_BUILD");
    required.add("SCHEMA_COMPATIBILITY");
  }
  if (classification.services.includes("WEB")) {
    required.add("WEB_BUILD");
    required.add("API_CONTRACT");
  }
  if (migration) required.add("MIGRATION_REHEARSAL");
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
  if (migration) required.add("SCHEMA_LEDGER");
  return [...required].sort();
}
