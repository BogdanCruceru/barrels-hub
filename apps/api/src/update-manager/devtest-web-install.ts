import { createHash } from "node:crypto";
import { approvedWebOnlyTarget, catalogSourceForTarget, devtestCssCatalogSelection, namedReleaseCandidates } from "./approved-read-only-targets";
import { collectDevtestProjectObservations } from "./browser-oauth";
import { unchangedDevtestWebBaseline, type DevtestWebSupersession } from "./devtest-web-supersession";
import { inspectDevtestWebOnly } from "./devtest-execution-coordinator";
import { isTrustedGithubCandidate, readVerifiedGitHubCandidate, readVerifiedWebOnlyDiff } from "./github-candidate";
import { collectWebOnlySmoke } from "./https-health-collector";
import { catalogCssEvidenceIssue, type OperationalCatalogOffer, type OperationalReleaseCatalog } from "./operational-release-catalog";

export const devtestWebTarget = approvedWebOnlyTarget("development-test")!;
export const devtestWebMode = "LIVE_DEVTEST_CONFIGURED";
export type DevtestWebOffer = Readonly<{ selection: string; catalog?: OperationalCatalogOffer }>;
export const devtestOfferTarget = (offer: DevtestWebOffer) => approvedWebOnlyTarget(offer.catalog?.manifest.targetId ?? devtestWebTarget.id);
export const devtestOfferKey = ({ selection, catalog }: DevtestWebOffer) =>
  catalog ? (catalog.manifest.targetId === devtestWebTarget.id ? selection : catalog.manifest.targetId) + ":" + catalog.manifest.releaseId : selection;

const beforeSend = (reason: string, conditionsChanged = false) => ({ ready: false as const, reason, conditionsChanged });
const approvalStops = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]);

export async function collectDevtestWebReview(
  offer: DevtestWebOffer, catalogReader: OperationalReleaseCatalog | undefined,
  credential: string, valid: () => boolean, approvedSha?: string, supersession?: DevtestWebSupersession | null,
) {
  const { selection, catalog } = offer;
  const target = devtestOfferTarget(offer);
  if (!target || catalog && catalogSourceForTarget(target.id, catalog.manifest.ref)?.selection !== selection ||
      !catalog && selection === devtestCssCatalogSelection) return beforeSend("SOURCE_NOT_APPROVED");
  const [github, railway] = await Promise.all([
    readVerifiedGitHubCandidate(target.id, selection, true, catalog?.manifest.ref),
    collectDevtestProjectObservations(credential, "release", !!supersession, target.id, catalog?.manifest.baseline),
  ]);
  if (!valid()) return beforeSend("FRESH_REVIEW_REQUIRED");
  if (supersession && unchangedDevtestWebBaseline(railway, supersession.baseline, supersession.dispatchAt) !== supersession.webCreatedAt)
    return beforeSend("RAILWAY_HISTORY_CHANGED_AFTER_CLOSURE");
  if (!railway.railway) return beforeSend("PROJECT_DEPLOYMENTS_UNVERIFIED");
  if (!railway.history) return beforeSend("PROJECT_ROLLBACK_HISTORY_UNVERIFIED");
  if (railway.history.recent.some(item => ["WAITING", "NEEDS_APPROVAL", "QUEUED", "INITIALIZING", "BUILDING", "DEPLOYING"].includes(item.status)))
    return beforeSend("RAILWAY_WEB_OPERATION_IN_PROGRESS");
  if (github.status === "NOT_PUBLISHED") return beforeSend("SOURCE_NOT_APPROVED", true);
  if (!isTrustedGithubCandidate(github) || github.status !== "VERIFIED_SOURCE" || !github.sha) return beforeSend("GITHUB_EVIDENCE_REQUIRED");
  const named = namedReleaseCandidates(target.id).find(item => item.selection === selection);
  if (named && named.sha !== github.sha || approvedSha && approvedSha !== github.sha) return beforeSend("CONDITIONS_CHANGED", true);
  const current = railway.railway, { api, web } = current.services;
  if (github.sha === web.sha) return beforeSend("CANDIDATE_ALREADY_ACTIVE", true);
  if (catalog && (catalog.manifest.candidate.webSha !== github.sha ||
      catalog.manifest.baseline.webSha !== web.sha || catalog.manifest.baseline.apiSha !== api.sha))
    return beforeSend("CONDITIONS_CHANGED", true);
  if (!railway.savedConfiguration || railway.savedConfiguration.status === "UNKNOWN") return beforeSend("PROJECT_SAVED_CONFIGURATION_UNVERIFIED");
  if (target.id === devtestWebTarget.id && (!railway.settings || railway.settings.dockerfileOverride === "UNKNOWN")) return beforeSend("PROJECT_DOCKERFILE_OVERRIDE_UNVERIFIED");
  const [diff, smoke] = await Promise.all([
    readVerifiedWebOnlyDiff(target.id, github, current, selection, undefined, valid, catalog?.manifest.ref),
    collectWebOnlySmoke(target.id),
  ]);
  if (!valid()) return beforeSend("FRESH_REVIEW_REQUIRED");
  const [afterBatch, offers] = await Promise.all([
    collectDevtestProjectObservations(credential, "active", false, target.id),
    catalog ? catalogReader?.list(target.id) : undefined,
  ]);
  if (!valid()) return beforeSend("FRESH_REVIEW_REQUIRED");
  if (catalog) {
    if (!offers) return beforeSend("CATALOG_EVIDENCE_UNAVAILABLE");
    const currentOffer = offers.find(item => item.manifest.releaseId === catalog.manifest.releaseId);
    if (!currentOffer || currentOffer.revision !== catalog.revision || currentOffer.digest !== catalog.digest)
      return beforeSend("CONDITIONS_CHANGED", true);
  }
  const after = afterBatch.railway;
  if (!after) return beforeSend("PROJECT_DEPLOYMENTS_UNVERIFIED");
  if (api.id !== after.services.api.id || api.sha !== after.services.api.sha || web.id !== after.services.web.id || web.sha !== after.services.web.sha)
    return beforeSend("CONDITIONS_CHANGED", true);
  if (catalog) {
    const issue = catalogCssEvidenceIssue(catalog, diff);
    if (issue) return beforeSend(issue);
  }
  const check = await inspectDevtestWebOnly({ ...target, targetId: target.id, shared: true,
    intentId: undefined, claim: null, selection, candidateSha: github.sha, expectedApiSha: api.sha, expectedWebSha: web.sha,
    githubProof: github, railwayProof: current, sessionConnected: true, catalogDigest: catalog?.digest, catalogOffer: catalog,
    recoveryContext: { github, railway: current, diff, history: railway.history, settings: railway.settings,
      savedConfiguration: railway.savedConfiguration, afterRailway: after, smoke, selection, sessionConnected: true },
  }, null);
  const stops = check.stops.filter(stop => !approvalStops.has(stop));
  if (!check.evidenceHash || stops.length || (target.id === devtestWebTarget.id ? check.webOnlyPolicy?.healthMechanism !== "PUBLIC_TLS_SHELL_ASSET" && check.webOnlyPolicy?.health !== "PASS" : check.webOnlyPolicy?.health !== "PASS")) {
    return { ...beforeSend(stops[0] ?? "SAFETY_EVIDENCE_REQUIRED"), stops, recovery: check.webOnlyPolicy };
  }
  const baseline = { apiSha: api.sha, apiDeploymentId: api.id, webSha: web.sha, webDeploymentId: web.id };
  return { ready: true as const, candidateSha: github.sha, baseline, recovery: check.webOnlyPolicy,
    evidenceHash: createHash("sha256").update(JSON.stringify({ policy: check.evidenceHash, catalog: catalog?.revision, superseded: supersession?.operationId })).digest("hex") };
}
