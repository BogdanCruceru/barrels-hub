import { devtestCssCatalogRef, devtestCssCatalogSelection } from "./approved-read-only-targets";
import type { OperationalCatalogOffer } from "./operational-release-catalog";
import { catalogTarget, validOfferId, webManifest } from "./release-catalog";
import { digestPattern, releaseDigest } from "./release-manifest";
import { uuid } from "./release-operational-evidence";
import { shape, sha, text } from "./validator";

const keys = ["version", "offerId", "catalogRevision", "manifestDigest", "apiSha", "webBaselineSha",
  "webCandidateSha", "apiDeploymentId", "webDeploymentId", "expiresAt"];
type Approval = Readonly<{
  version: 1;
  offerId: string;
  catalogRevision: string;
  manifestDigest: string;
  apiSha: string;
  webBaselineSha: string;
  webCandidateSha: string;
  apiDeploymentId: string;
  webDeploymentId: string;
  expiresAt: string;
}>;
const approvals = new WeakMap<object, Approval>();

/** Trusted local launch configuration. Neither the catalog nor HTTP can supply it. */
export function readDevtestCatalogPilot(raw: string | undefined, now = Date.now()): object | null {
  if (!raw || Buffer.byteLength(raw, "utf8") > 2048) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!shape(value, keys) || value.version !== 1 || !validOfferId(value.offerId) ||
      !text(value.manifestDigest, digestPattern) || !text(value.catalogRevision, sha) ||
      !text(value.apiSha, sha) || !text(value.webBaselineSha, sha) || !text(value.webCandidateSha, sha) ||
      value.webBaselineSha === value.webCandidateSha || !text(value.apiDeploymentId, uuid) ||
      !text(value.webDeploymentId, uuid) || value.apiDeploymentId === value.webDeploymentId ||
      typeof value.expiresAt !== "string") return null;
    const end = Date.parse(value.expiresAt);
    if (!Number.isFinite(end) || end <= now || new Date(end).toISOString() !== value.expiresAt) return null;
    const grant = Object.freeze({});
    approvals.set(grant, Object.freeze(value as Approval));
    return grant;
  } catch { return null; }
}

export function devtestCatalogPilotDeadline(grant: object | null | undefined, targetId: unknown, selection: unknown,
  offer: OperationalCatalogOffer | undefined, apiDeploymentId: unknown, webDeploymentId: unknown, now = Date.now()): number | null {
  if (!offer || targetId !== catalogTarget || selection !== devtestCssCatalogSelection || !grant) return null;
  const approved = approvals.get(grant), { manifest, revision, digest } = offer;
  if (!approved || manifest.targetId !== catalogTarget || !webManifest(manifest, devtestCssCatalogRef) ||
    digest !== releaseDigest(manifest) || approved.offerId !== manifest.releaseId || approved.catalogRevision !== revision ||
    approved.manifestDigest !== digest || approved.apiSha !== manifest.baseline.apiSha ||
    approved.webBaselineSha !== manifest.baseline.webSha || approved.webCandidateSha !== manifest.candidate.webSha ||
    approved.apiDeploymentId !== apiDeploymentId || approved.webDeploymentId !== webDeploymentId) return null;
  const end = Date.parse(approved.expiresAt);
  return end > now ? end : null;
}
