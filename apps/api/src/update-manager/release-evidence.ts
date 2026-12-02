import { approvedWebOnlyTarget } from "./approved-read-only-targets";
import { changedServices, classifyRelease, matchesComparisons, policies, requiredCoverage, requiredPostChecks, type Comparison } from "./release-classification";
import {
  choiceList, compatibilityProfiles, coverage, digestPattern, effects, equalMembers, evidenceKinds, isChoice, isReleaseManifest,
  isRevision, postChecks, releaseDigest, type Coverage, type Effect, type EvidenceKind, type PostCheck, type ReleaseManifest,
} from "./release-manifest";
import { id, obj, sha, shape, text, validateRegistry } from "./validator";

const outcomes = ["PASS", "BLOCKED", "UNKNOWN", "NOT_EXECUTED"] as const;
type Outcome = typeof outcomes[number];
const provenanceKinds = ["DOCUMENTED_HISTORY", "LOCAL_ARTIFACT", "GIT_DIFF"] as const;
type Provenance = { kind: typeof provenanceKinds[number]; commitSha: string; path: string | null; sha256: string };
type Deployment = { apiDeploymentId: string; webDeploymentId: string };
type Timed = { durationMs: number | null };
type Recovery = Timed & {
  archiveSha256: string;
  databaseDatasets: number;
  privateObjects: number;
};
type Data = {
  changes: { comparisons: Comparison[]; reviewedEffects: Effect[] };
  compatibility: { profile: ReleaseManifest["compatibilityProfile"]; coverage: Coverage[] };
  infrastructure: Deployment & { projectId: string; environmentId: string; apiServiceId: string; webServiceId: string; stagedChanges: boolean | null };
  authorization: { scope: "EXACT_TARGET_RELEASE" };
  preparation: Timed;
  downtime: Timed;
  recovery: Recovery;
  migration: Timed;
  deployment: Deployment & Timed;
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
};
export type ReleaseReport = {
  status: "BLOCKED";
  execution: "NOT_EXECUTED";
  authorizedToDeploy: false;
  checks: Finding[];
  errors?: string[];
  release?: Release;
  evidence?: EvidenceFinding[];
};

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pathPattern = /^[A-Za-z0-9._/-]{1,250}$/;
const utcPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
// Limits used by the existing offline snapshot and authenticated compatibility formats.
const freshFor = { infrastructure: 15 * 60_000, compatibility: 72 * 3_600_000 };

function gitPath(value: unknown): value is string {
  return text(value, pathPattern) && value.split("/").every(part => part && part !== "." && part !== "..");
}
function utc(value: unknown): value is string {
  return text(value, utcPattern) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}
function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function duration(value: unknown): boolean {
  return value === null || whole(value, 0, Number.MAX_SAFE_INTEGER);
}
function deployment(value: Record<string, unknown>): boolean {
  return text(value.apiDeploymentId, uuid) && text(value.webDeploymentId, uuid) &&
    value.apiDeploymentId !== value.webDeploymentId;
}
function isComparison(value: unknown): value is Comparison {
  return shape(value, ["baseSha", "candidateSha", "changes"]) && text(value.baseSha, sha) &&
    text(value.candidateSha, sha) && value.baseSha !== value.candidateSha && Array.isArray(value.changes) &&
    value.changes.length > 0 && value.changes.length <= 1_000 &&
    value.changes.every(change => shape(change, ["path", "status"]) && gitPath(change.path) &&
      isChoice(change.status, ["A", "M", "D", "T"])) &&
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
    case "infrastructure":
      return shape(value, ["projectId", "environmentId", "apiServiceId", "webServiceId", "apiDeploymentId", "webDeploymentId", "stagedChanges"]) &&
        ["projectId", "environmentId", "apiServiceId", "webServiceId"].every(key => text(value[key], uuid)) &&
        deployment(value) && (value.stagedChanges === null || typeof value.stagedChanges === "boolean");
    case "authorization":
      return shape(value, ["scope"]) && value.scope === "EXACT_TARGET_RELEASE";
    case "recovery":
      return shape(value, ["durationMs", "archiveSha256", "databaseDatasets", "privateObjects"]) &&
        duration(value.durationMs) && text(value.archiveSha256, digestPattern) &&
        whole(value.databaseDatasets, 1, 100_000) && whole(value.privateObjects, 0, Number.MAX_SAFE_INTEGER);
    case "deployment":
      return shape(value, ["apiDeploymentId", "webDeploymentId", "durationMs"]) && deployment(value) && duration(value.durationMs);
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
function receiptBindingError(receipt: Receipt, manifest: ReleaseManifest, manifestDigest: string, now: number): string | null {
  const { digest, ...payload } = receipt;
  if (digest !== releaseDigest(payload)) return "Receipt digest differs.";
  if (manifest.evidenceRefs[receipt.kind] !== receipt.id || receipt.manifestDigest !== manifestDigest ||
      receipt.sourceSha !== manifest.sourceSha || receipt.targetId !== manifest.targetId) return "Receipt references a different manifest, candidate or target.";
  if (receipt.kind === "changes" && receipt.data && (receipt.provenance.commitSha !== manifest.sourceSha ||
      receipt.provenance.sha256 !== releaseDigest(receipt.data) || !matchesComparisons(manifest, receipt.data.comparisons))) {
    return "Change inventory differs from the declared source, baseline or candidate.";
  }
  const observed = Date.parse(receipt.observedAt);
  const expires = receipt.expiresAt === null ? null : Date.parse(receipt.expiresAt);
  if (observed > now || (expires !== null && expires <= observed)) return "Receipt has an invalid time interval.";
  if (expires !== null && expires <= now) return "Receipt has expired.";
  if (receipt.provenance.kind === "LOCAL_ARTIFACT" && (receipt.kind === "infrastructure" || receipt.kind === "compatibility")) {
    if (expires === null || now - observed > freshFor[receipt.kind]) return "Freshness required for this evidence window.";
  }
  return null;
}
function receiptDetails(receipt: Receipt): EvidenceFinding["details"] {
  switch (receipt.kind) {
    case "preparation": case "downtime": case "recovery": case "migration": case "deployment": case "physicalAcceptance":
      return receipt.data ?? undefined;
    default:
      return undefined;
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
function blocked(errors: string[]): ReleaseReport {
  return { status: "BLOCKED", execution: "NOT_EXECUTED", authorizedToDeploy: false, checks: [], errors };
}

/** A local projection only. Report input cannot establish provider provenance or write authority. */
export function evaluateRelease(registry: unknown, manifest: unknown, evidence: unknown, now = new Date()): ReleaseReport {
  const errors = validateRegistry(registry);
  if (!isReleaseManifest(manifest)) return blocked([...new Set([...errors, "manifest_invalid"])]);
  const supplied = isEvidence(evidence) ? evidence : null;
  if (evidence !== null && supplied === null) errors.push("evidence_invalid");
  if (!Number.isFinite(now.getTime())) errors.push("clock_invalid");
  if (errors.length) return blocked([...new Set(errors)]);

  const checks: Finding[] = [];
  const add = (id: string, status: Outcome, message: string) => checks.push({ id, status, message });
  const approved = approvedWebOnlyTarget(manifest.targetId);
  const entry = obj(registry) && Array.isArray(registry.instances) ?
    registry.instances.find((row: unknown) => obj(row) && row.id === manifest.targetId) : undefined;
  const targetMatches = approved && entry?.railwayProjectId === approved.projectId &&
    entry.railwayEnvironmentId === approved.environmentId && entry.apiServiceId === approved.apiServiceId &&
    entry.webServiceId === approved.webServiceId;
  add("target", targetMatches ? "PASS" : "BLOCKED", "Target must match the built-in project, environment and service bindings.");
  add("schema", consistentSchema(manifest) ? "PASS" : "BLOCKED", "Schema must stay unchanged or advance through the declared consecutive migrations within the same origin.");

  const manifestDigest = releaseDigest(manifest);
  const { repository, ref, sourceSha, targetId, baseline, candidate } = manifest;
  const binding: Binding = { manifestDigest, repository, ref, sourceSha, targetId, baseline, candidate };
  const expectedBinding = releaseDigest(binding);
  const bindingMatches = supplied !== null && releaseDigest(supplied.binding) === expectedBinding;
  add("evidence_binding", supplied === null ? "UNKNOWN" : bindingMatches ? "PASS" : "BLOCKED",
    "Evidence must match the manifest digest, source, target, schema and both baseline/candidate service SHAs.");

  const validated = new Map<EvidenceKind, Receipt>();
  const stages = evidenceKinds.map((stage): EvidenceFinding => {
    const receipt = supplied?.receipts.find(item => item.kind === stage);
    if (!receipt) return {
      stage, receiptId: manifest.evidenceRefs[stage] ?? null, status: "UNKNOWN", recordedOutcome: null,
      provenance: null, observedAt: null, expiresAt: null, receiptDigest: null, message: "No receipt supplied.",
    };
    const error = !targetMatches ? "Target binding is invalid." :
      !bindingMatches ? "Evidence bundle binding differs." : receiptBindingError(receipt, manifest, manifestDigest, now.getTime());
    if (!error) validated.set(stage, receipt);
    return {
      stage, receiptId: receipt.id, status: error ? "BLOCKED" : "PASS", recordedOutcome: error ? null : receipt.outcome,
      provenance: error ? null : receipt.provenance,
      observedAt: error ? null : receipt.observedAt, expiresAt: error ? null : receipt.expiresAt,
      receiptDigest: receipt.digest,
      message: error ?? "Local integrity and binding only. Provenance is declared.",
      details: error ? undefined : receiptDetails(receipt),
    };
  });

  function accepted<K extends EvidenceKind>(kind: K): (Data[K]) | null {
    const receipt = validated.get(kind);
    return receipt?.outcome === "PASS" ? receipt.data as Data[K] | null : null;
  }

  const changeProof = accepted("changes");
  const classification = classifyRelease(changeProof?.comparisons ?? [], changeProof?.reviewedEffects ?? []);
  const known = classification.updateClass !== "UNKNOWN";
  const declaredServices = manifest.affectedServices;
  const migration = manifest.migration !== null;
  const scopeMatches = known && classification.updateClass === manifest.updateClass &&
    equalMembers(declaredServices, changedServices(manifest)) &&
    equalMembers(declaredServices, classification.services) &&
    (!migration || (declaredServices.includes("API") && classification.updateClass === "PROTECTED_MIGRATION_OR_DATA_CHANGE"));
  add("classification", !known ? "UNKNOWN" : scopeMatches ? "PASS" : "BLOCKED",
    "Recorded diff and reviewed effects must agree with the declared class, changed services and migration scope.");

  const policy = classification.updateClass === "UNKNOWN" ? null : policies[classification.updateClass];
  const required = requiredCoverage(classification, migration);
  const requiredPost = requiredPostChecks(classification, migration);
  add("compatibility_profile", !policy ? "UNKNOWN" : policy.compatibility === manifest.compatibilityProfile ? "PASS" : "BLOCKED",
    "The selected offline compatibility profile must cover the inferred release class.");
  add("recovery_profile", !policy ? "UNKNOWN" : policy.recovery === manifest.recoveryProfile ? "PASS" : "BLOCKED",
    "The selected recovery profile must cover the inferred release class.");

  const rollbackMatches = manifest.rollback !== null && releaseDigest(manifest.rollback.schema) === releaseDigest(candidate.schema);
  const rollbackStatus = !policy ? "UNKNOWN" :
    (policy.recovery === "NONE" ? manifest.rollback === null : rollbackMatches) ? "PASS" : "BLOCKED";
  add("rollback_schema", rollbackStatus, "The rollback declaration must cover the committed candidate schema where applicable.");

  const compatibility = accepted("compatibility");
  const missingCoverage = compatibility ? required.filter(item => !compatibility.coverage.includes(item)) : [];
  add("compatibility_coverage", !compatibility || !policy ? "UNKNOWN" :
    compatibility.profile === manifest.compatibilityProfile && missingCoverage.length === 0 ? "PASS" : "BLOCKED",
    missingCoverage.length ? "Coverage missing for " + missingCoverage.join(", ") + "." :
      "The reported compatibility profile must cover all required effects.");
  const infrastructure = accepted("infrastructure");
  const infrastructureMatches = infrastructure && approved &&
    infrastructure.projectId === approved.projectId && infrastructure.environmentId === approved.environmentId &&
    infrastructure.apiServiceId === approved.apiServiceId && infrastructure.webServiceId === approved.webServiceId;
  add("infrastructure_observation", !infrastructure || !approved ? "UNKNOWN" :
    !infrastructureMatches || infrastructure.stagedChanges === true ? "BLOCKED" :
    infrastructure.stagedChanges === false ? "PASS" : "UNKNOWN",
    "The baseline observation must bind the exact target and identify a known unstaged configuration.");
  const deployed = accepted("deployment");
  add("deployment_receipt", !infrastructureMatches || !deployed || !scopeMatches ? "UNKNOWN" :
    (deployed.apiDeploymentId !== infrastructure.apiDeploymentId) === declaredServices.includes("API") &&
    (deployed.webDeploymentId !== infrastructure.webDeploymentId) === declaredServices.includes("WEB") ? "PASS" : "BLOCKED",
    "Reported deployment IDs must distinguish changed and unchanged services.");
  if (policy?.recovery === "PROTECTED_CHECKPOINT_V1") {
    add("recovery_coverage", accepted("recovery") ? "PASS" : "UNKNOWN",
      "Protected recovery requires a recorded archive digest and PostgreSQL and private Storage restore inventory.");
  }
  add("post_check_plan", !known ? "UNKNOWN" : requiredPost.every(check => manifest.postChecks.includes(check)) ? "PASS" : "BLOCKED",
    "The manifest must plan the post-release checks required by the inferred effects.");
  const verification = accepted("verification");
  const missingPost = verification ? manifest.postChecks.filter(check => !verification.checks.includes(check)) : [];
  add("post_check_coverage", !verification ? "UNKNOWN" : missingPost.length ? "BLOCKED" : "PASS",
    missingPost.length ? "Post-release evidence missing for " + missingPost.join(", ") + "." :
      "Reported verification must cover the manifest's post-release plan.");

  add("provider_authenticity", "NOT_EXECUTED", "Offline input, hashes and historical references establish no authenticated current provider observation.");
  add("execution_authorization", "BLOCKED", "Deployment authority cannot be granted by this offline flow.");

  return {
    status: "BLOCKED", execution: "NOT_EXECUTED", authorizedToDeploy: false, checks,
    release: {
      id: manifest.releaseId, targetId, manifestDigest, repository, sourceSha, ref, baseline, candidate,
      rollback: manifest.rollback, declaredClass: manifest.updateClass, classification,
      compatibilityProfile: manifest.compatibilityProfile, recoveryProfile: manifest.recoveryProfile,
      requiredCoverage: required, requiredPostChecks: requiredPost,
    },
    evidence: stages,
  };
}
