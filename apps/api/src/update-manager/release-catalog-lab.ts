import { randomUUID } from "node:crypto";
import { approvedReleaseTarget } from "./release-operational-evidence";
import { catalogSimulationBoundary, catalogTarget, type CatalogReview, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, type Revision } from "./release-manifest";
import { createExactShaHttpTestDouble, exerciseWebOnlyExactSha } from "./railway-exact-sha-http";

export type LabScenario = "success" | "timeout-applied" | "failed" | "ambiguous";
export type LabArtifact = {
  revision: Revision; markup: string; css: string; filesDigest: string;
};
type Active = { artifact: LabArtifact; deploymentId: string };
type LabState = "RECONCILIATION_REQUIRED" | "VERIFIED_SUCCESS" | "RECONCILED_FAILURE" | "ROLLED_BACK";
type Operation = {
  id: string; offerId: string; manifestDigest: string; createdAt: string; state: LabState;
  before: Active; expectedDeploymentId: string; receipt: "SUCCESS" | "FAILED" | "UNKNOWN"; sending: boolean;
};

const target = approvedReleaseTarget(catalogTarget)!;

export function createSyntheticWebLab(scenario: LabScenario, previous: LabArtifact, next: LabArtifact, now = Date.now) {
  const baseline: Active = { artifact: structuredClone(previous), deploymentId: randomUUID() };
  const candidate = structuredClone(next);
  let active = baseline, current: Operation | null = null, dispatches = 0, rollbacks = 0;

  const observe = () => ({
    deploymentId: active.deploymentId, revision: active.artifact.revision,
    assetsDigest: releaseDigest([active.artifact.markup, active.artifact.css]),
    apiSha: baseline.artifact.revision.apiSha, schema: baseline.artifact.revision.schema,
    readiness: "READY" as const,
  });
  const matches = (artifact: LabArtifact, deploymentId: string) => {
    const evidence = observe();
    return evidence.deploymentId === deploymentId && releaseDigest(evidence.revision) === releaseDigest(artifact.revision) &&
      evidence.assetsDigest === releaseDigest([artifact.markup, artifact.css]) &&
      evidence.apiSha === artifact.revision.apiSha && releaseDigest(evidence.schema) === releaseDigest(artifact.revision.schema);
  };
  const readTarget: SyntheticCatalogSources["readTarget"] = () => {
    const seen = observe(), seenAt = now();
    return { targetId: catalogTarget, revision: structuredClone(seen.revision), webDeploymentId: seen.deploymentId,
      webState: "SUCCESS", apiState: "SUCCESS", observedAt: seenAt, expiresAt: seenAt + 30_000 };
  };
  const readJournal: SyntheticCatalogSources["readJournal"] = () => ({
    status: "AVAILABLE", authorizedToDeploy: false,
    operations: current?.state === "RECONCILIATION_REQUIRED" ? [{
      id: current.id, targetId: catalogTarget, sha: candidate.revision.webSha, state: current.state,
      createdAt: current.createdAt, approvalExpiresAt: current.createdAt,
    }] : [],
    confirmed: current?.state === "VERIFIED_SUCCESS" ? [{
      targetId: catalogTarget, scope: "WEB_ONLY", sha: candidate.revision.webSha, deploymentId: current.expectedDeploymentId,
    }] : [],
    unresolvedApiTargets: [], unresolvedWebTargets: current?.state === "RECONCILIATION_REQUIRED" ? [catalogTarget] : [],
  });

  function status() {
    const evidence = observe(), operation = current;
    return {
      ...catalogSimulationBoundary, scope: "WEB_ONLY" as const, targetId: catalogTarget,
      retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const,
      operation: operation ? { id: operation.id, offerId: operation.offerId, manifestDigest: operation.manifestDigest,
        state: operation.state, sending: operation.sending, candidateSha: candidate.revision.webSha,
        baselineSha: operation.before.artifact.revision.webSha } : null,
      observed: { webSha: evidence.revision.webSha, deploymentId: evidence.deploymentId, apiSha: evidence.apiSha,
        schema: structuredClone(evidence.schema), assetsDigest: evidence.assetsDigest, readiness: evidence.readiness },
      dispatches, rollbacks,
    };
  }

  function canInstall(review: CatalogReview) {
    const { manifest, baselineDeploymentId, filesDigest } = review;
    return current?.state !== "RECONCILIATION_REQUIRED" && manifest.targetId === catalogTarget &&
      manifest.updateClass === "WEB_ONLY" && manifest.affectedServices.length === 1 && manifest.affectedServices[0] === "WEB" &&
      manifest.migration === null && filesDigest === candidate.filesDigest &&
      releaseDigest(manifest.baseline) === releaseDigest(baseline.artifact.revision) &&
      releaseDigest(manifest.rollback) === releaseDigest(baseline.artifact.revision) &&
      releaseDigest(manifest.candidate) === releaseDigest(candidate.revision) && matches(baseline.artifact, baselineDeploymentId);
  }

  async function install(review: CatalogReview, isCurrent: () => boolean) {
    if (!isCurrent() || !canInstall(review)) return false;
    const { manifest, baselineDeploymentId } = review;
    const prior = current, expectedDeploymentId = randomUUID();
    const operation: Operation = {
      id: randomUUID(), offerId: manifest.releaseId, manifestDigest: releaseDigest(manifest),
      createdAt: new Date(now()).toISOString(), state: "RECONCILIATION_REQUIRED", before: active,
      expectedDeploymentId, receipt: "UNKNOWN", sending: true,
    };
    current = operation;
    const fake = createExactShaHttpTestDouble(scenario === "timeout-applied" || scenario === "ambiguous" ? { kind: "timeout" } :
      { kind: "response", status: scenario === "failed" ? 503 : 200,
        body: JSON.stringify({ data: { serviceInstanceDeployV2: expectedDeploymentId } }) });
    try {
      await exerciseWebOnlyExactSha({
        targetId: catalogTarget, projectId: target.projectId, environmentId: target.environmentId,
        serviceId: target.webServiceId, sha: manifest.candidate.webSha,
      }, fake, async () => isCurrent() && current === operation && matches(baseline.artifact, baselineDeploymentId));
      if (fake.calls().length !== 1) {
        current = prior;
        return false;
      }
      dispatches++;
      if (scenario === "failed") operation.receipt = "FAILED";
      if (scenario === "success" || scenario === "timeout-applied") {
        operation.receipt = "SUCCESS";
        active = { artifact: candidate, deploymentId: expectedDeploymentId };
      }
      return true;
    } finally { operation.sending = false; }
  }

  function reconcile(id: string) {
    const operation = current;
    if (!operation || operation.id !== id || operation.sending) return false;
    if (operation.state === "RECONCILIATION_REQUIRED") {
      if (operation.receipt === "SUCCESS" && matches(candidate, operation.expectedDeploymentId)) operation.state = "VERIFIED_SUCCESS";
      else if (operation.receipt === "FAILED" && matches(operation.before.artifact, operation.before.deploymentId))
        operation.state = "RECONCILED_FAILURE";
    }
    return true;
  }

  function rollback(id: string) {
    const operation = current;
    if (!operation || operation.id !== id || operation.state !== "VERIFIED_SUCCESS" ||
      !matches(candidate, operation.expectedDeploymentId)) return false;
    active = operation.before;
    rollbacks++;
    if (matches(operation.before.artifact, operation.before.deploymentId)) {
      operation.state = "ROLLED_BACK";
      return true;
    }
    operation.state = "RECONCILIATION_REQUIRED";
    operation.receipt = "UNKNOWN";
    return false;
  }

  function web() {
    const { markup, css } = active.artifact;
    return { ...status().observed, markup, css };
  }

  return { readTarget, readJournal, status, canInstall, install, reconcile, rollback, web };
}

export type SyntheticWebLab = ReturnType<typeof createSyntheticWebLab>;
