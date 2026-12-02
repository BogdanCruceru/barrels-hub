import { devtestCssCatalogRef } from "./approved-read-only-targets";
import { isTrustedWebOnlyDiff } from "./github-candidate";
import { isTrustedGitHubCompatibility } from "./github-compatibility-evidence";
import { catalogLocation, catalogTarget, parseCatalog, webManifest, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, type ReleaseManifest } from "./release-manifest";

export type OperationalCatalogOffer = Readonly<{ revision: string; digest: string; manifest: ReleaseManifest }>;

export function createOperationalReleaseCatalog(read: SyntheticCatalogSources["readCatalog"]) {
  const snapshot = async () => parseCatalog(await read(catalogLocation));
  const eligible = (manifest: ReleaseManifest | null): manifest is ReleaseManifest =>
    !!manifest && manifest.targetId === catalogTarget && webManifest(manifest, devtestCssCatalogRef) &&
    /^github-actions-[1-9][0-9]{0,15}$/.test(manifest.evidenceRefs.compatibility ?? "");

  return {
    async list(): Promise<OperationalCatalogOffer[] | null> {
      const current = await snapshot();
      if (!current) return null;
      return [...current.entries.values()].filter(eligible).map(manifest =>
        ({ revision: current.revision, digest: releaseDigest(manifest), manifest }));
    },
    async isCurrent(offer: OperationalCatalogOffer) {
      const current = await snapshot();
      const manifest = current?.entries.get(offer.manifest.releaseId);
      return !!current && current.revision === offer.revision && !!manifest && releaseDigest(manifest) === offer.digest;
    },
  };
}

export type OperationalReleaseCatalog = ReturnType<typeof createOperationalReleaseCatalog>;

/** Reuse the authenticated Web diff, including its collected Actions artifact. */
export function matchesCatalogPassiveCss(offer: OperationalCatalogOffer, value: unknown): boolean {
  const diff = value as any;
  const manifest = offer.manifest;
  if (!isTrustedWebOnlyDiff(diff) || diff.targetId !== catalogTarget || diff.ref !== manifest.ref ||
    diff.status !== "WEB_FILES_ONLY" || diff.baseSha !== manifest.baseline.webSha ||
    diff.candidateSha !== manifest.candidate.webSha || diff.apiSourceParity !== "MATCH" ||
    diff.apiSourceSha !== manifest.baseline.apiSha || diff.reviewedBuildInputs !== "MATCH" ||
    diff.reviewedCiFiles !== 0 || diff.passiveCss !== "VERIFIED" || diff.webBehavior?.status !== "BEHAVIOR" ||
    diff.webBehavior.categories.join() !== "CSS") return false;
  const proof = diff.compatibility;
  return isTrustedGitHubCompatibility(proof) && proof.status === "VERIFIED" &&
    proof.candidateSha === manifest.candidate.webSha && proof.apiSha === manifest.baseline.apiSha &&
    proof.coverage.includes("CSS_ONLY") && manifest.evidenceRefs.compatibility === "github-actions-" + proof.runId;
}
