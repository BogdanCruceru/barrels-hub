import { catalogSourceForTarget } from "./approved-read-only-targets";
import { isTrustedWebOnlyDiff } from "./github-candidate";
import { isTrustedGitHubCompatibility } from "./github-compatibility-evidence";
import { catalogLocationFor, catalogTarget, parseCatalog, webManifest, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, type ReleaseManifest } from "./release-manifest";

export type OperationalCatalogOffer = Readonly<{ revision: string; digest: string; manifest: ReleaseManifest }>;

export function createOperationalReleaseCatalog(read: SyntheticCatalogSources["readCatalog"]) {
  const snapshot = async (targetId: string) => {
    const location = catalogLocationFor(targetId);
    return location ? parseCatalog(await read(location), location) : null;
  };

  return {
    async list(targetId: string = catalogTarget): Promise<OperationalCatalogOffer[] | null> {
      const current = await snapshot(targetId);
      const source = catalogSourceForTarget(targetId);
      if (!current || !source) return null;
      return [...current.entries.values()].filter((manifest): manifest is ReleaseManifest =>
        !!manifest && manifest.targetId === targetId && webManifest(manifest, source.ref) &&
        /^github-actions-[1-9][0-9]{0,15}$/.test(manifest.evidenceRefs.compatibility ?? "")).map(manifest =>
        ({ revision: current.revision, digest: releaseDigest(manifest), manifest }));
    },
    async isCurrent(offer: OperationalCatalogOffer) {
      const current = await snapshot(offer.manifest.targetId);
      const manifest = current?.entries.get(offer.manifest.releaseId);
      return !!current && current.revision === offer.revision && !!manifest && releaseDigest(manifest) === offer.digest;
    },
  };
}

export type OperationalReleaseCatalog = ReturnType<typeof createOperationalReleaseCatalog>;

/** Reuse the authenticated Web diff, including its collected Actions artifact. */
export function catalogCssEvidenceIssue(offer: OperationalCatalogOffer, value: unknown) {
  const diff = value as Record<string, any> | undefined;
  const manifest = offer.manifest;
  if (!diff || !isTrustedWebOnlyDiff(diff)) return "CATALOG_WEB_DIFF_UNVERIFIED";
  if (diff.targetId !== manifest.targetId || diff.ref !== manifest.ref ||
    diff.status !== "WEB_FILES_ONLY" || diff.baseSha !== manifest.baseline.webSha ||
    diff.candidateSha !== manifest.candidate.webSha) return "CATALOG_WEB_DIFF_MISMATCH";
  if (diff.apiSourceParity !== "MATCH" || diff.apiSourceSha !== manifest.baseline.apiSha) return "CATALOG_API_PARITY_UNVERIFIED";
  if (diff.reviewedBuildInputs !== "MATCH") return "CATALOG_BUILD_INPUTS_UNVERIFIED";
  if (diff.reviewedCiFiles !== 0) return "CATALOG_BUILD_INPUTS_UNVERIFIED";
  if (manifest.targetId === catalogTarget) {
    if (diff.passiveCss !== "VERIFIED" || diff.webBehavior?.status !== "BEHAVIOR" ||
      diff.webBehavior.categories.join() !== "CSS") return "CATALOG_PASSIVE_CSS_UNVERIFIED";
  } else if (manifest.targetId === "commercial" ? diff.commercialIphone !== true : diff.clientIphone !== true) {
    return "CATALOG_TARGET_RECOVERY_PROFILE_UNVERIFIED";
  }
  const proof = diff.compatibility;
  if (!isTrustedGitHubCompatibility(proof) || proof.status !== "VERIFIED") return "CATALOG_CI_EVIDENCE_UNVERIFIED";
  if (proof.candidateRef !== manifest.ref || proof.candidateSha !== manifest.candidate.webSha || proof.apiSha !== manifest.baseline.apiSha ||
    !proof.coverage.includes("CSS_ONLY") || manifest.evidenceRefs.compatibility !== "github-actions-" + proof.runId)
    return "CATALOG_CI_EVIDENCE_MISMATCH";
  return null;
}

export function matchesCatalogPassiveCss(offer: OperationalCatalogOffer, value: unknown): boolean {
  return catalogCssEvidenceIssue(offer, value) === null;
}
