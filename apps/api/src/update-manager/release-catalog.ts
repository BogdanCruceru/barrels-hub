import { approvedGitHubRef, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { readStaticPresentation } from "./catalog-static-presentation";
import { classifyDevtestWebBehavior, isPassiveCandidateCss } from "./devtest-web-behavior";
import type { readDevtestPendingOperations } from "./devtest-approval-store";
import { assessDevtestWebDiff } from "./github-candidate";
import { evaluateRelease } from "./release-evidence";
import type { GitComparison } from "./release-git-evidence";
import { isReleaseManifest, isRevision, releaseDigest, repository, type ReleaseManifest } from "./release-manifest";
import { approvedReleaseTarget, uuid } from "./release-operational-evidence";
import { id, sha, shape, text } from "./validator";

export const catalogTarget = "development-test";
const target = approvedReleaseTarget(catalogTarget)!;
const candidateRef = approvedGitHubRef(catalogTarget)!;
type CatalogLocation = Readonly<{ repository: string; ref: string; path: string }>;
export const catalogLocation: CatalogLocation = Object.freeze({
  repository, ref: "refs/heads/codex/update-manager-web-catalog", path: "releases/web/development-test.json",
});
export function catalogLocationFor(targetId: unknown) {
  const target = approvedWebOnlyTarget(targetId);
  return target ? { ...catalogLocation, path: `releases/web/${target.id}.json` } : null;
}
const registry = { version: 1, instances: [{
  id: catalogTarget, classification: "DEVTEST", critical: false, branch: candidateRef.slice("refs/heads/".length),
  railwayProjectId: target.projectId, railwayEnvironmentId: target.environmentId,
  apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, supabaseProjectId: target.supabaseProjectId,
}] };

type Journal = ReturnType<typeof readDevtestPendingOperations>;
type CatalogBlob = { repository: string; ref: string; path: string; revision: string; contents: string };
type WebFile = {
  filename: string; status: "added" | "modified" | "removed"; additions: number; deletions: number;
  patch: string; contents: string; baselineContents?: string;
};
type CatalogProfile = "CSS_ONLY" | "PRESENTATION_ONLY_V1";
type CandidateObservation = {
  repository: string; ref: string; refSha: string; apiSourceSha: string;
  buildInputs: "MATCH" | "UNKNOWN"; coverage: CatalogProfile | "UNKNOWN"; comparison: unknown; files: readonly WebFile[]; evidence: unknown;
};
type TargetObservation = {
  targetId: string; revision: ReleaseManifest["baseline"]; webDeploymentId: string;
  webState: "SUCCESS" | "UNKNOWN"; apiState: "SUCCESS" | "UNKNOWN"; observedAt: number; expiresAt: number;
};
export type SyntheticCatalogSources = {
  readCatalog: (location: CatalogLocation) => Promise<CatalogBlob | null>;
  readCandidate: (ref: string, commit: string) => Promise<CandidateObservation | null>;
  readTarget: () => TargetObservation | null;
  readJournal: () => Journal;
};

type Reason = "NOT_IN_CATALOG" | "MANIFEST_INVALID" | "WRONG_TARGET" | "PROFILE_UNSUPPORTED" | "BASELINE_INCOMPATIBLE" |
  "EVIDENCE_MISSING" | "EVIDENCE_INSUFFICIENT_OR_EXPIRED" | "INSTALLED" | "ACTIVE_UNCONFIRMED" |
  "OPERATION_UNRESOLVED" | "OBSERVATION_UNAVAILABLE" | "READY" | "CATALOG_CHANGED";
type Binding = { revision: string; manifestDigest: string | null };
type Offer = { id: string; title: string; reason: Reason; sha: string | null; profile?: "PRESENTATION_ONLY_V1" };
type Selection = Offer & { manifestDigest: string | null };
export type CatalogReview = {
  manifest: ReleaseManifest; baselineDeploymentId: string; filesDigest: string; evidenceDigest: string;
};

export const catalogSimulationBoundary = Object.freeze({ simulated: true as const, authorizedToDeploy: false as const,
  liveEligibility: "NOT_EVALUATED" as const, execution: "NOT_EXECUTED" as const });
const boundary = catalogSimulationBoundary;
export const validOfferId = (value: unknown): value is string => text(value, id);
const isFreshTarget = (value: TargetObservation | null, now: number): value is TargetObservation =>
  !!value && value.targetId === catalogTarget && text(value.webDeploymentId, uuid) && isRevision(value.revision) &&
  value.apiState === "SUCCESS" && value.webState === "SUCCESS" && Number.isSafeInteger(value.observedAt) &&
  Number.isSafeInteger(value.expiresAt) && value.observedAt <= now && now < value.expiresAt &&
  value.expiresAt - value.observedAt <= 30_000;

export function webManifest(manifest: ReleaseManifest, ref = candidateRef): boolean {
  const { baseline, candidate, rollback, serviceRefs } = manifest;
  return manifest.updateClass === "WEB_ONLY" && manifest.compatibilityProfile === "WEB_REVIEW_V1" &&
    manifest.recoveryProfile === "WEB_IMAGE_V1" && manifest.affectedServices.length === 1 &&
    manifest.affectedServices[0] === "WEB" && manifest.migration === null && manifest.ref === ref &&
    (!serviceRefs || (!serviceRefs.API && (!serviceRefs.WEB || serviceRefs.WEB === ref))) &&
    baseline.apiSha === candidate.apiSha && baseline.webSha !== candidate.webSha && manifest.sourceSha === candidate.webSha &&
    releaseDigest(baseline.schema) === releaseDigest(candidate.schema) && releaseDigest(rollback) === releaseDigest(baseline);
}

export function catalogFilesDigest(files: readonly Pick<WebFile, "filename" | "contents">[]) {
  return releaseDigest(files.map(({ filename, contents }) => [filename, releaseDigest(contents)]).sort());
}

function isCatalogWebFile(file: WebFile, profile: CatalogProfile): boolean {
  if (file.status !== "added" && file.status !== "modified") return false;
  if (file.filename.endsWith(".css")) return isPassiveCandidateCss(file.contents);
  if (profile !== "PRESENTATION_ONLY_V1") return false;
  const candidate = readStaticPresentation(file.filename, file.contents);
  if (!candidate) return false;
  return file.status === "added" || (typeof file.baselineContents === "string" &&
    readStaticPresentation(file.filename, file.baselineContents)?.component === candidate.component);
}

function syntheticCompatibility(manifest: ReleaseManifest, proof: CandidateObservation, now: number) {
  const { baseline, candidate } = manifest;
  if (proof.repository !== repository || proof.ref !== candidateRef || proof.refSha !== candidate.webSha ||
    proof.apiSourceSha !== baseline.apiSha || proof.buildInputs !== "MATCH" ||
    (proof.coverage !== "CSS_ONLY" && proof.coverage !== "PRESENTATION_ONLY_V1") ||
    assessDevtestWebDiff(proof.comparison, baseline.webSha, candidate.webSha) !== "WEB_FILES_ONLY" ||
    !Array.isArray(proof.files)) return false;
  const compareFiles = (proof.comparison as { files: unknown[] }).files;
  const profile = proof.coverage;
  if (compareFiles.length !== proof.files.length || proof.files.some((file, index) => {
    const { contents: _, baselineContents: _baseline, ...diff } = file;
    return !isCatalogWebFile(file, profile) || releaseDigest(compareFiles[index]) !== releaseDigest(diff);
  })) return false;
  const behavior = classifyDevtestWebBehavior(compareFiles);
  if (behavior.status !== "BEHAVIOR" || (profile === "CSS_ONLY" ? behavior.categories.join() !== "CSS" :
    !behavior.categories.includes("REACT_UI") || behavior.categories.includes("WEB_LOGIC"))) return false;

  const comparison: GitComparison = {
    service: "WEB", ddl: false, baseSha: baseline.webSha, candidateSha: candidate.webSha,
    changes: proof.files.map(file => ({ path: file.filename, status: file.status === "added" ? "A" : "M" })),
  };
  const report = evaluateRelease(registry, manifest, proof.evidence, new Date(now), {
    git: { status: "VERIFIED", reason: "SYNTHETIC_GIT_ONLY", manifestDigest: releaseDigest(manifest),
      comparisons: [comparison], historicalReceipts: new Map() },
  });
  const compatibility = report.evidence?.find(finding => finding.stage === "compatibility");
  return report.result !== "INPUT_INVALID" && report.result !== "INTERNAL_ERROR" &&
    report.release?.classification.updateClass === "WEB_ONLY" && report.release.classification.effects.length === 0 &&
    report.checks.every(check => check.id === "execution_authorization" || check.status !== "BLOCKED") &&
    report.checks.some(check => check.id === "reviewed_effects" && check.status === "NOT_EXECUTED") &&
    !report.evidence?.some(finding => finding.status === "BLOCKED") &&
    compatibility?.receiptId === manifest.evidenceRefs.compatibility && compatibility?.status === "UNKNOWN" &&
    compatibility.authenticity === "DECLARED" && compatibility.declaredOutcome === "PASS";
}

export function parseCatalog(blob: CatalogBlob | null, location = catalogLocation) {
  if (!blob || blob.repository !== location.repository || blob.ref !== location.ref || blob.path !== location.path || !text(blob.revision, sha) ||
    typeof blob.contents !== "string" || Buffer.byteLength(blob.contents, "utf8") > 1024 * 1024) return null;
  let input: unknown;
  try { input = JSON.parse(blob.contents); } catch { return null; }
  if (!shape(input, ["version", "offers"]) || input.version !== 1 || !Array.isArray(input.offers) || input.offers.length > 32) return null;
  const entries = new Map<string, ReleaseManifest | null>();
  for (const entry of input.offers) {
    if (!shape(entry, ["id", "manifest"]) || !validOfferId(entry.id) || entries.has(entry.id)) return null;
    const manifest = isReleaseManifest(entry.manifest) && entry.manifest.releaseId === entry.id ? entry.manifest : null;
    entries.set(entry.id, manifest);
  }
  return { revision: blob.revision, entries };
}

function offer(id: string, manifest: ReleaseManifest | null, reason: Reason): Offer {
  return { id, title: manifest?.targetId === catalogTarget ? manifest.title : id, reason, sha: null };
}

export function createSyntheticReleaseCatalog(sources: SyntheticCatalogSources, now = Date.now) {
  const read = async () => parseCatalog(await sources.readCatalog(catalogLocation));
  const pending = () => {
    const journal = sources.readJournal();
    const operations = journal.operations.filter(item => (item.targetId ?? catalogTarget) === catalogTarget)
      .map(item => ({ targetId: catalogTarget, state: item.state }));
    return { status: journal.status, operations, ...boundary };
  };
  async function assess(offerId: string, manifest: ReleaseManifest | null): Promise<Offer & { review?: CatalogReview }> {
    const result = (reason: Reason) => offer(offerId, manifest, reason);
    if (!manifest) return result("MANIFEST_INVALID");
    if (manifest.targetId !== catalogTarget) return result("WRONG_TARGET");
    if (!webManifest(manifest)) return result("PROFILE_UNSUPPORTED");
    const targetState = (current: TargetObservation | null): Reason | null => {
      const journal = sources.readJournal();
      if (journal.status === "UNKNOWN" || !isFreshTarget(current, now())) return "OBSERVATION_UNAVAILABLE";
      if (journal.operations.some(item => (item.targetId ?? catalogTarget) === catalogTarget)) return "OPERATION_UNRESOLVED";
      if (releaseDigest(current.revision) === releaseDigest(manifest.candidate)) {
        const confirmed = journal.status === "AVAILABLE" && "confirmed" in journal &&
          journal.confirmed?.some(item => item.targetId === catalogTarget && item.scope === "WEB_ONLY" &&
            item.sha === manifest.candidate.webSha && item.deploymentId === current.webDeploymentId);
        return confirmed ? "INSTALLED" : "ACTIVE_UNCONFIRMED";
      }
      return releaseDigest(current.revision) !== releaseDigest(manifest.baseline) ? "BASELINE_INCOMPATIBLE" : null;
    };
    const before = targetState(sources.readTarget());
    if (before) return result(before);
    if (!manifest.evidenceRefs.compatibility) return result("EVIDENCE_MISSING");
    const proof = await sources.readCandidate(manifest.ref, manifest.candidate.webSha);
    const observed = sources.readTarget();
    const after = targetState(observed);
    if (after) return result(after);
    if (!proof?.evidence) return result("EVIDENCE_MISSING");
    if (!observed || !syntheticCompatibility(manifest, proof, now())) {
      return result("EVIDENCE_INSUFFICIENT_OR_EXPIRED");
    }
    return { ...result("READY"), sha: manifest.candidate.webSha,
      ...(proof.coverage === "PRESENTATION_ONLY_V1" ? { profile: proof.coverage } : {}),
      review: { manifest, baselineDeploymentId: observed.webDeploymentId, filesDigest: catalogFilesDigest(proof.files),
        evidenceDigest: releaseDigest([proof.coverage, proof.files, proof.evidence]) } };
  }
  async function list() {
    try {
      const snapshot = await read();
      if (snapshot) {
        const bindings = new Map<string, Binding>();
        const offers = await Promise.all([...snapshot.entries].map(async ([id, manifest]) => {
          bindings.set(id, { revision: snapshot.revision, manifestDigest: manifest ? releaseDigest(manifest) : null });
          const { sha: _, review: _review, ...display } = await assess(id, manifest);
          return display;
        }));
        return { bindings, body: { instanceId: catalogTarget, status: "AVAILABLE" as const, offers, ...boundary } };
      }
    } catch { /* An unreadable source never leaves an available offer. */ }
    return { bindings: new Map<string, Binding>(), body: { instanceId: catalogTarget, status: "UNKNOWN" as const, offers: [], ...boundary } };
  }
  async function resolve(offerId: string, binding?: Binding): Promise<{ selection: Selection & typeof boundary; review?: CatalogReview }> {
    const response = ({ review, ...result }: Offer & { review?: CatalogReview }, manifestDigest: string | null = null) =>
      ({ selection: { ...result, manifestDigest, ...boundary }, review });
    if (!validOfferId(offerId) || !binding) return response(offer(offerId, null, "NOT_IN_CATALOG"));
    try {
      const snapshot = await read();
      if (!snapshot) return response(offer(offerId, null, "OBSERVATION_UNAVAILABLE"));
      const manifest = snapshot.entries.get(offerId) ?? null, manifestDigest = manifest ? releaseDigest(manifest) : null;
      if (snapshot.revision !== binding.revision || !snapshot.entries.has(offerId) || manifestDigest !== binding.manifestDigest)
        return response(offer(offerId, null, "CATALOG_CHANGED"));
      const result = await assess(offerId, manifest);
      const after = await read();
      const latest = after?.entries.get(offerId) ?? null;
      if (!after || after.revision !== binding.revision || !after.entries.has(offerId) ||
        (latest ? releaseDigest(latest) : null) !== manifestDigest) return response(offer(offerId, null, "CATALOG_CHANGED"));
      return response(result, manifestDigest);
    } catch { return response(offer(offerId, null, "OBSERVATION_UNAVAILABLE")); }
  }
  const select = async (offerId: string, binding?: Binding) => (await resolve(offerId, binding)).selection;
  return { list, select, resolve, pending };
}
export type SyntheticReleaseCatalog = ReturnType<typeof createSyntheticReleaseCatalog>;
export type CatalogBindings = Awaited<ReturnType<SyntheticReleaseCatalog["list"]>>["bindings"];
