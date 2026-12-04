import { catalogSourceForTarget, passiveCatalogSource } from "./approved-read-only-targets";
import { isTrustedWebOnlyDiff } from "./github-candidate";
import { isTrustedGitHubCompatibility } from "./github-compatibility-evidence";
import { catalogLocationFor, catalogTarget, parseCatalog, webManifest, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, type ReleaseManifest } from "./release-manifest";
import { catalogApiRelease } from "./catalog-api-release";

export type OperationalCatalogOffer = Readonly<{ revision: string; digest: string; manifest: ReleaseManifest }>;

export function createOperationalReleaseCatalog(read: SyntheticCatalogSources["readCatalog"]) {
  const snapshot = async (targetId: string) => {
    const location = catalogLocationFor(targetId);
    const current = location ? parseCatalog(await read(location), location) : null;
    return current && [...current.entries.values()].every(Boolean) ? current : null;
  };

  return {
    async list(targetId: string = catalogTarget, includeDevtestApi = false): Promise<OperationalCatalogOffer[] | null> {
      const current = await snapshot(targetId);
      if (!current) return null;
      return [...current.entries.values()].filter((manifest): manifest is ReleaseManifest => {
        if (!manifest || manifest.targetId !== targetId) return false;
        if (includeDevtestApi && targetId === "development-test" && catalogApiRelease(manifest)) return true;
        return !!catalogSourceForTarget(targetId, manifest.ref) && webManifest(manifest, manifest.ref) &&
          /^github-actions-[1-9][0-9]{0,15}$/.test(manifest.evidenceRefs.compatibility ?? "");
      }).map(manifest => ({ revision: current.revision, digest: releaseDigest(manifest), manifest }));
    },
    async prepareApi(targetId: string, offerId: string) {
      const current = await snapshot(targetId);
      const offer = catalogApiRelease(current?.entries.get(offerId));
      if (!current || !offer || offer.targetId !== targetId) return null;
      return { revision: current.revision, offer, authorizedToDeploy: false as const };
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
  if (diff.passiveCss !== "VERIFIED" || diff.webBehavior?.status !== "BEHAVIOR" ||
    diff.webBehavior.categories.join() !== "CSS") return "CATALOG_PASSIVE_CSS_UNVERIFIED";
  const proof = diff.compatibility;
  if (!isTrustedGitHubCompatibility(proof) || proof.status !== "VERIFIED") return "CATALOG_CI_EVIDENCE_UNVERIFIED";
  if (proof.candidateRef !== manifest.ref || proof.candidateSha !== manifest.candidate.webSha || proof.apiSha !== manifest.baseline.apiSha ||
    (passiveCatalogSource(manifest.ref) && proof.webBaselineSha !== manifest.baseline.webSha) ||
    !proof.coverage.includes("CSS_ONLY") || manifest.evidenceRefs.compatibility !== "github-actions-" + proof.runId)
    return "CATALOG_CI_EVIDENCE_MISMATCH";
  return null;
}

export function matchesCatalogPassiveCss(offer: OperationalCatalogOffer, value: unknown): boolean {
  return catalogCssEvidenceIssue(offer, value) === null;
}
