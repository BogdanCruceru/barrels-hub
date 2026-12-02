import type { ReleaseGitEvidence } from "./release-git-evidence";
import {
  approvedReleaseTarget, deploymentConsistency, duration, infrastructureConsistency, isDeployment, isInfrastructure,
  isMigration, isRecovery, migrationConsistency, recoveryConsistency, utc, whole,
  type Deployment, type Infrastructure, type Migration, type Recovery, type Timed,
} from "./release-operational-evidence";
import { changedServices, classifyRelease, matchesComparisons, policies, requiredCoverage, requiredPostChecks, type Comparison } from "./release-classification";
import {
  choiceList, compatibilityProfiles, coverage, digestPattern, effects, equalMembers, evidenceKinds, isChoice, isReleaseManifest,
  isRevision, postChecks, releaseDigest, type Coverage, type Effect, type EvidenceKind, type PostCheck, type ReleaseManifest, type ReleaseMode,
} from "./release-manifest";
import { id, obj, sha, shape, text, validateRegistry } from "./validator";

const outcomes = ["PASS", "BLOCKED", "UNKNOWN", "NOT_EXECUTED"] as const;
type Outcome = typeof outcomes[number];
const provenanceKinds = ["DOCUMENTED_HISTORY", "LOCAL_ARTIFACT", "GIT_DIFF"] as const;
type Provenance = { kind: typeof provenanceKinds[number]; commitSha: string; path: string | null; sha256: string };
type Data = {
  changes: { comparisons: Comparison[]; reviewedEffects: Effect[] };
  compatibility: { profile: ReleaseManifest["compatibilityProfile"]; coverage: Coverage[] };
  infrastructure: Infrastructure;
  authorization: { scope: "EXACT_TARGET_RELEASE" };
  preparation: Timed;
  downtime: Timed;
  recovery: Recovery;
  migration: Migration;
  deployment: Deployment;
  verification: { checks: PostCheck[] };
  physicalAcceptance: { passed: number; total: number };
};
type Binding = {
  manifestDigest: string;
  repository: string;
  ref: string;
  sourceSha: string;
  targetId: string;
  baseline: ReleaseManifest["baseline"];
  candidate: ReleaseManifest["candidate"];
};
type Receipt = { [K in EvidenceKind]: {
  id: string;
  kind: K;
  manifestDigest: string;
  sourceSha: string;
  targetId: string;
  observedAt: string;
  expiresAt: string | null;
  provenance: Provenance;
  outcome: Outcome;
  data: Data[K] | null;
  digest: string;
} }[EvidenceKind];
type Evidence = { version: 1; binding: Binding; receipts: Receipt[] };

type Finding = { id: string; status: Outcome; message: string };
type EvidenceFinding = {
  stage: EvidenceKind;
  receiptId: string | null;
  status: Outcome;
  recordedOutcome: Outcome | null;
  declaredOutcome: Outcome | null;
  authenticity: "DECLARED" | "VERIFIED_HISTORICAL" | "VERIFIED_GIT_INVENTORY" | "UNVERIFIED";
  provenance: Provenance | null;
  observedAt: string | null;
  expiresAt: string | null;
  receiptDigest: string | null;
  message: string;
  details?: Data["physicalAcceptance"] | Timed | (Deployment & Timed) | Recovery;
};
type Release = {
  id: string;
  targetId: string;
  manifestDigest: string;
  repository: string;
  sourceSha: string;
  ref: string;
  baseline: ReleaseManifest["baseline"];
  candidate: ReleaseManifest["candidate"];
  rollback: ReleaseManifest["rollback"];
  declaredClass: ReleaseManifest["updateClass"];
  classification: ReturnType<typeof classifyRelease>;
  compatibilityProfile: ReleaseManifest["compatibilityProfile"];
  recoveryProfile: ReleaseManifest["recoveryProfile"];
  requiredCoverage: Coverage[];
  requiredPostChecks: PostCheck[];
  comparedServices: { service: string; baseSha: string; candidateSha: string; paths: number }[];
};
export type ReleaseReport = {
  mode: ReleaseMode;
  result: "CHECKS_PASSED" | "CHECKS_UNMET" | "INPUT_INVALID" | "INTERNAL_ERROR";
  status: "PASS" | "BLOCKED" | "UNKNOWN";
  liveEligibility: "NOT_EVALUATED";
  execution: "NOT_EXECUTED";
  authorizedToDeploy: false;
  checks: Finding[];
  errors?: string[];
  release?: Release;
  evidence?: EvidenceFinding[];
};

const pathPattern = /^[A-Za-z0-9._/-]{1,250}$/;
// Limits used by the existing offline snapshot and authenticated compatibility formats.
const freshFor = { infrastructure: 15 * 60_000, compatibility: 72 * 3_600_000 };

function gitPath(value: unknown): value is string {
  return text(value, pathPattern) && value.split("/").every(part => part && part !== "." && part !== "..");
}
function isComparison(value: unknown): value is Comparison {
  return shape(value, ["baseSha", "candidateSha", "changes"]) && text(value.baseSha, sha) &&
    text(value.candidateSha, sha) && value.baseSha !== value.candidateSha && Array.isArray(value.changes) &&
    value.changes.length > 0 && value.changes.length <= 1_000 &&
    value.changes.every(change =>
      shape(change, ["path", "status"]) && gitPath(change.path) && isChoice(change.status, ["A", "M", "D", "T"]) ||
      shape(change, ["path", "status", "previousPath"]) && gitPath(change.path) && gitPath(change.previousPath) &&
        change.path !== change.previousPath && change.status === "R") &&
    new Set(value.changes.map(change => change.path)).size === value.changes.length;
}
function validData(kind: EvidenceKind, value: unknown, outcome: Outcome): boolean {
  if (outcome === "NOT_EXECUTED") return value === null;
  if (value === null) return outcome !== "PASS";
  switch (kind) {
    case "changes":
      return shape(value, ["comparisons", "reviewedEffects"]) && choiceList(value.reviewedEffects, effects) &&
        Array.isArray(value.comparisons) && value.comparisons.length >= 1 && value.comparisons.length <= 2 &&
        value.comparisons.every(isComparison);
    case "compatibility":
      return shape(value, ["profile", "coverage"]) && isChoice(value.profile, compatibilityProfiles) &&
        choiceList(value.coverage, coverage);
    case "infrastructure": return isInfrastructure(value);
    case "authorization":
      return shape(value, ["scope"]) && value.scope === "EXACT_TARGET_RELEASE";
    case "recovery": return isRecovery(value);
    case "deployment": return isDeployment(value);
    case "migration": return isMigration(value);
    case "verification":
      return shape(value, ["checks"]) && choiceList(value.checks, postChecks);
    case "physicalAcceptance":
      return shape(value, ["passed", "total"]) && whole(value.total, 1, 10_000) && whole(value.passed, 0, value.total) &&
        (outcome !== "PASS" || value.passed === value.total);
    default:
      return shape(value, ["durationMs"]) && duration(value.durationMs);
  }
}
function isReceipt(value: unknown): value is Receipt {
  if (!shape(value, ["id", "kind", "manifestDigest", "sourceSha", "targetId", "observedAt", "expiresAt", "provenance", "outcome", "data", "digest"]) ||
      !text(value.id, id) || !isChoice(value.kind, evidenceKinds) || !text(value.manifestDigest, digestPattern) ||
      !text(value.sourceSha, sha) || !text(value.targetId, id) || !utc(value.observedAt) ||
      !(value.expiresAt === null || utc(value.expiresAt)) || !isChoice(value.outcome, outcomes) ||
      !text(value.digest, digestPattern) || !shape(value.provenance, ["kind", "commitSha", "path", "sha256"]) ||
      !isChoice(value.provenance.kind, provenanceKinds) || !text(value.provenance.commitSha, sha) ||
      !text(value.provenance.sha256, digestPattern)) return false;
  const diff = value.provenance.kind === "GIT_DIFF";
  return (diff ? value.kind === "changes" && value.provenance.path === null : gitPath(value.provenance.path)) &&
    (value.kind !== "changes" || diff) && validData(value.kind, value.data, value.outcome);
}
function isEvidence(value: unknown): value is Evidence {
  return shape(value, ["version", "binding", "receipts"]) && value.version === 1 &&
    shape(value.binding, ["manifestDigest", "repository", "ref", "sourceSha", "targetId", "baseline", "candidate"]) &&
    text(value.binding.manifestDigest, digestPattern) && typeof value.binding.repository === "string" &&
    value.binding.repository.length <= 100 && typeof value.binding.ref === "string" && value.binding.ref.length <= 211 &&
    text(value.binding.sourceSha, sha) && text(value.binding.targetId, id) && isRevision(value.binding.baseline) &&
    isRevision(value.binding.candidate) && Array.isArray(value.receipts) && value.receipts.length <= evidenceKinds.length &&
    value.receipts.every(isReceipt) && new Set(value.receipts.map(receipt => receipt.id)).size === value.receipts.length &&
    new Set(value.receipts.map(receipt => receipt.kind)).size === value.receipts.length;
}
function receiptBindingError(receipt: Receipt, manifest: ReleaseManifest, manifestDigest: string): string | null {
  const { digest, ...payload } = receipt;
  if (digest !== releaseDigest(payload)) return "Receipt digest differs.";
  if (manifest.evidenceRefs[receipt.kind] !== receipt.id || receipt.manifestDigest !== manifestDigest ||
      receipt.sourceSha !== manifest.sourceSha || receipt.targetId !== manifest.targetId) return "Receipt references a different manifest, candidate or target.";
  if (receipt.kind === "changes" && receipt.data && (receipt.provenance.commitSha !== manifest.sourceSha ||
      receipt.provenance.sha256 !== releaseDigest(receipt.data))) {
    return "Change inventory differs from the declared source, baseline or candidate.";
  }
  return null;
}
function freshnessError(receipt: Receipt, mode: ReleaseMode, now: number): string | null {
  const observed = Date.parse(receipt.observedAt);
  const expires = receipt.expiresAt === null ? null : Date.parse(receipt.expiresAt);
  if (observed > now || (expires !== null && expires <= observed)) return "Receipt has an invalid time interval.";
  if (mode === "CURRENT_RELEASE_PREPARATION" && expires !== null && expires <= now) return "Receipt has expired.";
  if (mode === "CURRENT_RELEASE_PREPARATION" && (receipt.kind === "infrastructure" || receipt.kind === "compatibility")) {
    const maxAge = freshFor[receipt.kind];
    if (expires === null || expires - observed > maxAge || now - observed > maxAge) {
      return "Freshness required for this evidence window.";
    }
  }
  return null;
}
function receiptDetails(receipt: Receipt): EvidenceFinding["details"] {
  if (!receipt.data) return undefined;
  switch (receipt.kind) {
    case "physicalAcceptance": return receipt.data;
    case "recovery": return {
      durationMs: receipt.data.durationMs, archiveSha256: receipt.data.archiveSha256,
      databaseDatasets: receipt.data.databaseDatasets, privateObjects: receipt.data.privateObjects,
    };
    case "preparation": case "downtime": case "migration": case "deployment":
      return { durationMs: receipt.data.durationMs };
    default: return undefined;
  }
}
function consistentSchema(manifest: ReleaseManifest): boolean {
  const { baseline, candidate, migration } = manifest;
  if (baseline.schema.origin !== candidate.schema.origin) return false;
  const delta = candidate.schema.version - baseline.schema.version;
  if (migration === null) return delta === 0;
  return delta > 0 && migration.versions.length === delta &&
    migration.versions.every((entry, index) => entry === baseline.schema.version + index + 1);
}
export function blockedRelease(
  errors: string[], mode: ReleaseMode, result: "INPUT_INVALID" | "INTERNAL_ERROR" = "INPUT_INVALID",
): ReleaseReport {
  return { mode, result, status: "BLOCKED", execution: "NOT_EXECUTED", authorizedToDeploy: false, liveEligibility: "NOT_EVALUATED", checks: [], errors };
}

/** The Git observation is supplied by the fixed local collector, outside stdin. */
export function evaluateRelease(
  registry: unknown, manifest: unknown, evidence: unknown, now = new Date(),
  options: { mode?: ReleaseMode; git?: ReleaseGitEvidence } = {},
): ReleaseReport {
  const mode = options.mode ?? "CURRENT_RELEASE_PREPARATION";
  const history = mode === "HISTORICAL_REPLAY";
  const errors = validateRegistry(registry);
  if (!isReleaseManifest(manifest)) return blockedRelease([...new Set([...errors, "manifest_invalid"])], mode);
  const supplied = isEvidence(evidence) ? evidence : null;
  if (evidence !== null && supplied === null) errors.push("evidence_invalid");
  if (!Number.isFinite(now.getTime())) errors.push("clock_invalid");
  if (errors.length) return blockedRelease([...new Set(errors)], mode);

  const checks: Finding[] = [];
  const add = (id: string, status: Outcome, message: string) => checks.push({ id, status, message });
  const approved = approvedReleaseTarget(manifest.targetId);
  const entry = obj(registry) && Array.isArray(registry.instances) ?
    registry.instances.find((row: unknown) => obj(row) && row.id === manifest.targetId) : undefined;
  const targetMatches = approved && entry?.railwayProjectId === approved.projectId &&
    entry.railwayEnvironmentId === approved.environmentId && entry.apiServiceId === approved.apiServiceId &&
    entry.webServiceId === approved.webServiceId && entry.supabaseProjectId === approved.supabaseProjectId;
  add("target", targetMatches ? "PASS" : "BLOCKED", "Registry must match the approved Railway services and Supabase project.");
  add("schema", consistentSchema(manifest) ? "PASS" : "BLOCKED",
    "Declared schema must stay unchanged or advance through consecutive migrations within the same origin.");

  const manifestDigest = releaseDigest(manifest);
  const { repository, ref, sourceSha, targetId, baseline, candidate } = manifest;
  const binding: Binding = { manifestDigest, repository, ref, sourceSha, targetId, baseline, candidate };
  const bindingMatches = supplied !== null && releaseDigest(supplied.binding) === releaseDigest(binding);
  add("evidence_binding", supplied === null ? "NOT_EXECUTED" : bindingMatches ? "PASS" : "BLOCKED",
    "Transport integrity binds the bundle to the manifest, exact source, target, schema and service baselines.");

  const git = options.git?.manifestDigest === manifestDigest ? options.git : undefined;
  const independent = git?.status === "VERIFIED";
  const observed = independent ? git.comparisons : [];
  add("source_inventory", independent ? "PASS" : git?.status === "BLOCKED" ? "BLOCKED" : "UNKNOWN",
    independent ? "Complete local Git trees verified separately per service." :
      "Independent Git inventory or ref unavailable: " + (git?.reason ?? "NO_CHECKOUT_OBSERVATION") + ".");

  const claims = new Map<EvidenceKind, Receipt>();
  const verified = new Map<EvidenceKind, Receipt>();
  const stages = evidenceKinds.map((stage): EvidenceFinding => {
    const receipt = supplied?.receipts.find(item => item.kind === stage);
    if (!receipt) return {
      stage, receiptId: manifest.evidenceRefs[stage] ?? null, status: "UNKNOWN", recordedOutcome: null,
      declaredOutcome: null, authenticity: "UNVERIFIED", provenance: null,
      observedAt: null, expiresAt: null, receiptDigest: null, message: "No receipt supplied.",
    };
    const integrityError = !targetMatches ? "Target binding is invalid." :
      !bindingMatches ? "Evidence bundle binding differs." : receiptBindingError(receipt, manifest, manifestDigest);
    if (!integrityError) claims.set(stage, receipt);
    const expectedHistorical = history ? git?.historicalReceipts.get(stage) : undefined;
    const laboratoryRecovery = receipt.kind === "recovery" && receipt.data?.environment === "LABORATORY";
    const matchesArchive = !laboratoryRecovery && !!expectedHistorical && expectedHistorical === receipt.digest;
    const matchesInventory = receipt.kind === "changes" && receipt.outcome === "PASS" && receipt.data !== null &&
      independent && matchesComparisons(receipt.data.comparisons, observed);
    const error = integrityError ?? freshnessError(receipt, mode, now.getTime()) ??
      (stage === "changes" && independent && !matchesInventory ? "Supplied inventory differs from the independently enumerated Git trees." : null) ??
      (expectedHistorical && !matchesArchive ? "Receipt differs from the pinned original historical projection." : null);
    const authenticity = error ? "UNVERIFIED" : matchesInventory ? "VERIFIED_GIT_INVENTORY" :
      stage !== "changes" && matchesArchive ? "VERIFIED_HISTORICAL" : "DECLARED";
    if (authenticity === "VERIFIED_HISTORICAL") verified.set(stage, receipt);
    return {
      stage, receiptId: receipt.id, status: error ? "BLOCKED" : authenticity.startsWith("VERIFIED") ? "PASS" : "UNKNOWN",
      recordedOutcome: authenticity === "VERIFIED_HISTORICAL" ? receipt.outcome : null,
      declaredOutcome: integrityError ? null : receipt.outcome, authenticity,
      provenance: integrityError ? null : receipt.provenance,
      observedAt: integrityError ? null : receipt.observedAt, expiresAt: integrityError ? null : receipt.expiresAt,
      receiptDigest: receipt.digest,
      message: error ?? (authenticity === "VERIFIED_HISTORICAL" ? "Pinned historical projection and document verified." :
        authenticity === "VERIFIED_GIT_INVENTORY" ? "Path inventory verified. Review claims remain separate." :
          laboratoryRecovery ? "Synthetic laboratory recovery only. Real recovery remains unverified." :
            "Transport integrity only. Independent provenance has not been established."),
      details: authenticity === "VERIFIED_HISTORICAL" ? receiptDetails(receipt) : undefined,
    };
  });

  function claim<K extends EvidenceKind>(kind: K): Extract<Receipt, { kind: K }> | undefined {
    return claims.get(kind) as Extract<Receipt, { kind: K }> | undefined;
  }
  function passed<K extends EvidenceKind>(kind: K): Data[K] | null {
    const receipt = claim(kind);
    return receipt?.outcome === "PASS" ? receipt.data as Data[K] | null : null;
  }
  function operational(kind: EvidenceKind, status: Outcome): Outcome {
    if (stages.some(stage => stage.stage === kind && stage.status === "BLOCKED")) return "BLOCKED";
    return status === "PASS" && !verified.has(kind) ? "UNKNOWN" : status;
  }

  const changeReceipt = claim("changes");
  const inventoryConflict = stages.some(stage => stage.stage === "changes" && stage.status === "BLOCKED");
  const reviewedEffects = !inventoryConflict && history && changeReceipt?.digest === git?.historicalReceipts.get("changes") ?
    changeReceipt?.data?.reviewedEffects ?? [] : [];
  const classification = classifyRelease(observed, reviewedEffects);
  const additionalClaims = !inventoryConflict && changeReceipt?.data ?
    changeReceipt.data.reviewedEffects.filter(effect => !classification.effects.includes(effect)) : [];
  const known = classification.updateClass !== "UNKNOWN";
  const declaredServices = manifest.affectedServices;
  const migration = manifest.migration !== null;
  const scopeMatches = known && classification.updateClass === manifest.updateClass &&
    equalMembers(declaredServices, changedServices(manifest)) &&
    equalMembers(declaredServices, classification.services) &&
    (!migration || (declaredServices.includes("API") && classification.updateClass === "PROTECTED_MIGRATION_OR_DATA_CHANGE"));
  add("classification", inventoryConflict || git?.status === "BLOCKED" ? "BLOCKED" :
    !known ? "UNKNOWN" : scopeMatches ? "PASS" : "BLOCKED",
    "Independently observed Git changes, affected services and declared scope must agree.");
  add("reviewed_effects", additionalClaims.length ? "UNKNOWN" : "NOT_EXECUTED",
    additionalClaims.length ? "Additional effects need independent review: " + additionalClaims.join(", ") + "." :
      "No additional effect relies on a caller-only review assertion.");
  add("migration_scope", !known || classification.schemaRisk && !migration ? "UNKNOWN" : "PASS",
    "Database initialization, schema, migrator or DDL changes require a rehearsal and ledger review even when no migration is declared.");

  const policy = classification.updateClass === "UNKNOWN" ? null : policies[classification.updateClass];
  const required = requiredCoverage(classification, migration);
  const requiredPost = requiredPostChecks(classification, migration);
  const docsOnly = classification.updateClass === "DOCUMENTATION_ONLY";
  add("compatibility_profile", !policy ? "UNKNOWN" : policy.compatibility === manifest.compatibilityProfile ? "PASS" : "BLOCKED",
    "The offline compatibility profile must cover the inferred release class.");
  add("recovery_profile", !policy ? "UNKNOWN" : policy.recovery === manifest.recoveryProfile ? "PASS" : "BLOCKED",
    "The recovery profile must cover the inferred release class.");
  const rollbackMatches = manifest.rollback !== null && releaseDigest(manifest.rollback.schema) === releaseDigest(candidate.schema);
  const rollbackStatus = !policy ? "UNKNOWN" :
    (policy.recovery === "NONE" ? manifest.rollback === null : rollbackMatches) ? "PASS" : "BLOCKED";
  add("rollback_schema", rollbackStatus, "The declared rollback must cover the committed candidate schema where applicable.");

  const compatibility = passed("compatibility");
  const missingCoverage = compatibility ? required.filter(item => !compatibility.coverage.includes(item)) : [];
  add("compatibility_coverage", docsOnly && !compatibility ? "NOT_EXECUTED" :
    operational("compatibility", !compatibility || !policy ? "UNKNOWN" :
      compatibility.profile === manifest.compatibilityProfile && missingCoverage.length === 0 ? "PASS" : "BLOCKED"),
    missingCoverage.length ? "Coverage missing for " + missingCoverage.join(", ") + "." :
      "Source-bound compatibility evidence needs independent provenance.");
  const infrastructure = passed("infrastructure");
  add("infrastructure_observation", docsOnly && !infrastructure ? "NOT_EXECUTED" :
    operational("infrastructure", infrastructureConsistency(infrastructure, approved)),
    "Check exact target, PostgreSQL and private Storage project, configuration and observed deployment state.");

  if (policy?.recovery === "PROTECTED_CHECKPOINT_V1") {
    const recovery = recoveryConsistency(passed("recovery"), approved);
    add("recovery_coverage", operational("recovery", recovery),
      "Full coverage requires matching checkpoint, independently downloaded archive and isolated restore inventories.");
  }
  const deployed = passed("deployment");
  const migrationResult = migrationConsistency(manifest, claim("migration"), claim("deployment"), claim("infrastructure")?.observedAt);
  add("migration_consistency", operational("migration", migrationResult === "PASS" && !verified.has("deployment") ? "UNKNOWN" : migrationResult),
    "Check required migration, committed schema, consecutive ledger and deployment chronology together.");
  const deploymentResult = deploymentConsistency(deployed, infrastructure, claim("infrastructure")?.digest ?? null, manifest);
  const incompatibleDeployment = deploymentResult === "BLOCKED" || migrationResult === "BLOCKED" ||
    stages.some(stage => (stage.stage === "deployment" || stage.stage === "migration") && stage.status === "BLOCKED");
  add("deployment_receipt", incompatibleDeployment ? "BLOCKED" : !history && !deployed ? "NOT_EXECUTED" :
    docsOnly && !deployed ? "NOT_EXECUTED" : operational("deployment",
      deploymentResult === "PASS" && (!verified.has("infrastructure") || migration && migrationResult !== "PASS") ? "UNKNOWN" : deploymentResult),
    "Bind each deployment to its target, role, service ID, baseline, candidate, configuration and applicable observation.");

  const planComplete = requiredPost.every(check => manifest.postChecks.includes(check));
  add("post_check_plan", !known ? "UNKNOWN" : planComplete ? "PASS" : "BLOCKED",
    "The plan must include the post-release checks inferred from the changes and profile.");
  const verification = passed("verification");
  const missingPost = verification ? [...new Set([...requiredPost, ...manifest.postChecks])].filter(check => !verification.checks.includes(check)) : [];
  add("post_check_coverage", (known && !planComplete) || incompatibleDeployment ? "BLOCKED" :
    docsOnly && !manifest.postChecks.length || !history && !verification ? "NOT_EXECUTED" :
      operational("verification", !known || !verification ? "UNKNOWN" : missingPost.length ? "BLOCKED" : "PASS"),
    missingPost.length ? "Post-release evidence missing for " + missingPost.join(", ") + "." :
      "Verify against the inferred checks and the declared plan without inferring results from an empty plan.");

  add("provider_authenticity", "NOT_EXECUTED", "Live provider observation and eligibility are outside this offline evaluation.");
  add("execution_authorization", "BLOCKED", "No deployment authority can be granted by this offline flow.");

  const offlineChecks = checks.filter(check => check.id !== "execution_authorization");
  const missingHistory = history && !docsOnly && stages.some(stage =>
    ["deployment", "verification"].includes(stage.stage) && stage.status === "UNKNOWN");
  const status = offlineChecks.some(check => check.status === "BLOCKED") || stages.some(stage => stage.status === "BLOCKED") ? "BLOCKED" :
    offlineChecks.some(check => check.status === "UNKNOWN") || missingHistory ? "UNKNOWN" : "PASS";

  return {
    mode, status, result: status === "PASS" ? "CHECKS_PASSED" : "CHECKS_UNMET", execution: "NOT_EXECUTED", authorizedToDeploy: false, liveEligibility: "NOT_EVALUATED", checks,
    release: {
      id: manifest.releaseId, targetId, manifestDigest, repository, sourceSha, ref, baseline, candidate,
      rollback: manifest.rollback, declaredClass: manifest.updateClass, classification,
      compatibilityProfile: manifest.compatibilityProfile, recoveryProfile: manifest.recoveryProfile,
      requiredCoverage: required, requiredPostChecks: requiredPost,
      comparedServices: observed.map(pair => ({ service: pair.service, baseSha: pair.baseSha, candidateSha: pair.candidateSha, paths: pair.changes.length })),
    },
    evidence: stages,
  };
}
