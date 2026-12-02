import { randomUUID } from "node:crypto";
import { DevtestApprovalStore } from "./devtest-approval-store";
import { approvedReleaseTarget } from "./release-operational-evidence";
import { catalogSimulationBoundary, catalogTarget, type CatalogReview, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, type Revision } from "./release-manifest";
import { createExactShaHttpTestDouble, exerciseWebOnlyExactSha } from "./railway-exact-sha-http";

export type LabScenario = "success" | "timeout-applied" | "failed" | "ambiguous";
export type LabArtifact = {
  revision: Revision; markup: string; css: string; filesDigest: string;
};
type Active = { artifact: LabArtifact; deploymentId: string };
export type CatalogLabOptions = {
  journalPath?: string;
  // Simulated provider state is supplied separately from journal history on restart.
  activeCandidateDeploymentId?: string;
  onFakeDispatch?: (observation: { activeCandidateDeploymentId: string | null }) => void;
};

const target = approvedReleaseTarget(catalogTarget)!;
const baselineId = "fa000000-0000-4000-8000-000000000001";
const apiId = "fa000000-0000-4000-8000-000000000002";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function createSyntheticWebLab(scenario: LabScenario, previous: LabArtifact, next: LabArtifact,
  identity: { offerId: string; manifestDigest: string }, options: CatalogLabOptions = {}, now = Date.now) {
  const recoveredId = options.activeCandidateDeploymentId;
  if (recoveredId && (!uuid.test(recoveredId) || recoveredId === baselineId || recoveredId === apiId)) throw Error("LAB_OBSERVATION_INVALID");
  const journal = DevtestApprovalStore.openCatalogLaboratory(options.journalPath);
  const baseline: Active = { artifact: structuredClone(previous), deploymentId: baselineId };
  const candidate = structuredClone(next);
  let active: Active = recoveredId ? { artifact: candidate, deploymentId: recoveredId } : baseline;
  let sending = false, rolledBack = false, rollbacks = 0;
  const baselineBinding = { apiSha: previous.revision.apiSha, apiDeploymentId: apiId,
    webSha: previous.revision.webSha, webDeploymentId: baselineId };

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
  const operation = () => {
    const row = journal.readCatalogLaboratoryState();
    if (row.id && (!row.intent || row.intent.action !== "EXECUTE_WEB_ONLY" ||
      row.intent.projectId !== target.projectId || row.intent.environmentId !== target.environmentId ||
      row.intent.webServiceId !== target.webServiceId || row.intent.apiServiceId !== target.apiServiceId ||
      row.intent.sha !== candidate.revision.webSha || row.intent.evidenceHash !== identity.manifestDigest ||
      releaseDigest(row.baseline) !== releaseDigest(baselineBinding))) throw Error("LAB_JOURNAL_BINDING_INVALID");
    return row;
  };
  try { operation(); } catch (error) { journal.close(); throw error; }
  const pending = (state: unknown) => ["PREPARED_NOT_EXECUTED", "DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(String(state));
  const readTarget: SyntheticCatalogSources["readTarget"] = () => {
    const seen = observe(), seenAt = now();
    return { targetId: catalogTarget, revision: structuredClone(seen.revision), webDeploymentId: seen.deploymentId,
      webState: "SUCCESS", apiState: "SUCCESS", observedAt: seenAt, expiresAt: seenAt + 30_000 };
  };
  const readJournal: SyntheticCatalogSources["readJournal"] = () => {
    const current = operation(), state = current.intent?.state;
    const isPending = !!current.id && pending(state);
    return {
      status: "AVAILABLE", authorizedToDeploy: false,
      operations: isPending ? [{
        id: current.id!, targetId: catalogTarget, sha: candidate.revision.webSha, state: String(state),
        createdAt: current.createdAt!, approvalExpiresAt: String(current.intent?.expiresAt),
      }] : [],
      confirmed: state === "VERIFIED_SUCCESS" && current.providerDeploymentId ? [{
        targetId: catalogTarget, scope: "WEB_ONLY", sha: candidate.revision.webSha, deploymentId: current.providerDeploymentId,
      }] : [],
      unresolvedApiTargets: [], unresolvedWebTargets: isPending ? [catalogTarget] : [],
    };
  };

  function status() {
    const evidence = observe(), current = operation(), state = current.intent?.state;
    const displayState = !state ? null : pending(state) ? "RECONCILIATION_REQUIRED" :
      state === "VERIFIED_SUCCESS" && !matches(candidate, current.providerDeploymentId ?? "") ?
        rolledBack ? "ROLLED_BACK" : "ACTIVE_WEB_CHANGED" : String(state);
    return {
      ...catalogSimulationBoundary, scope: "WEB_ONLY" as const, targetId: catalogTarget,
      retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const,
      operation: current.id ? { id: current.id, ...identity, state: displayState, sending,
        candidateSha: candidate.revision.webSha, baselineSha: baselineBinding.webSha } : null,
      observed: { webSha: evidence.revision.webSha, deploymentId: evidence.deploymentId, apiSha: evidence.apiSha,
        schema: structuredClone(evidence.schema), assetsDigest: evidence.assetsDigest, readiness: evidence.readiness },
      dispatches: current.dispatches, rollbacks,
    };
  }

  function canInstall(review: CatalogReview) {
    const { manifest, baselineDeploymentId, filesDigest } = review;
    return !sending && !pending(operation().intent?.state) && manifest.targetId === catalogTarget &&
      manifest.releaseId === identity.offerId && releaseDigest(manifest) === identity.manifestDigest &&
      manifest.updateClass === "WEB_ONLY" && manifest.affectedServices.length === 1 && manifest.affectedServices[0] === "WEB" &&
      manifest.migration === null && filesDigest === candidate.filesDigest &&
      releaseDigest(manifest.baseline) === releaseDigest(baseline.artifact.revision) &&
      releaseDigest(manifest.rollback) === releaseDigest(baseline.artifact.revision) &&
      releaseDigest(manifest.candidate) === releaseDigest(candidate.revision) && matches(baseline.artifact, baselineDeploymentId);
  }

  async function install(review: CatalogReview, isCurrent: () => boolean) {
    if (!isCurrent() || !canInstall(review) || !isCurrent()) return false;
    const { manifest, baselineDeploymentId } = review;
    const start = now(), expiry = start + 120_000;
    const expectedDeploymentId = randomUUID();
    let intentId: string | undefined;
    sending = true;
    try {
      const prepared = journal.recordWebOnlyOperation(catalogTarget, manifest.candidate.webSha, expiry, identity.manifestDigest, baselineBinding, start);
      intentId = prepared.intentId;
      journal.claimWebOnlyIntent(catalogTarget, intentId, prepared.approvalId, manifest.candidate.webSha, identity.manifestDigest, expiry, now());

      const fake = createExactShaHttpTestDouble(scenario === "timeout-applied" || scenario === "ambiguous" ? { kind: "timeout" } :
        { kind: "response", status: scenario === "failed" ? 503 : 200,
          body: JSON.stringify({ data: { serviceInstanceDeployV2: expectedDeploymentId } }) });
      const reply = await exerciseWebOnlyExactSha({
        targetId: catalogTarget, projectId: target.projectId, environmentId: target.environmentId,
        serviceId: target.webServiceId, sha: manifest.candidate.webSha,
      }, fake, async () => isCurrent() && now() < expiry && matches(baseline.artifact, baselineDeploymentId));
      if (fake.calls().length !== 1) {
        journal.markWebOnlyUncertain(catalogTarget, intentId);
        return false;
      }
      rolledBack = false;
      const applied = scenario === "success" || scenario === "timeout-applied";
      if (applied) active = { artifact: candidate, deploymentId: expectedDeploymentId };
      options.onFakeDispatch?.({ activeCandidateDeploymentId: applied ? expectedDeploymentId : null });

      // The laboratory has a separate fixture for correlated provider evidence.
      // An uncorrelated timeout leaves the existing dispatch row without a provider ID.
      const linked = reply.deploymentId ?? (scenario === "timeout-applied" || scenario === "failed" ? expectedDeploymentId : null);
      if (linked) journal.recordWebOnlyReceipt(catalogTarget, intentId, prepared.approvalId, manifest.candidate.webSha, identity.manifestDigest, linked);
      if (!reply.deploymentId) journal.markWebOnlyUncertain(catalogTarget, intentId);
      return true;
    } catch {
      if (intentId) { try { journal.markWebOnlyUncertain(catalogTarget, intentId); } catch { /* The existing fence still blocks replay. */ } }
      return false;
    } finally { sending = false; }
  }

  function reconcile(id: string) {
    const current = operation(), state = current.intent?.state, linked = current.providerDeploymentId;
    if (current.id !== id || sending || !current.dispatchAt) return false;
    if (!pending(state)) return true;
    const outcome = linked && matches(candidate, linked) ? "VERIFIED_SUCCESS" :
      linked && scenario === "failed" && matches(baseline.artifact, baselineId) ? "RECONCILED_FAILURE" : "OBSERVED_UNCERTAIN";
    const observedAt = new Date(now()).toISOString();
    const evidenceHash = releaseDigest([id, linked, outcome, observedAt, observe()]);
    try {
      journal.recordCatalogLaboratoryObservation({ intentId: id, targetId: catalogTarget, candidateSha: candidate.revision.webSha,
        baseline: baselineBinding, providerId: linked, outcome, observedAt, evidenceHash }, now());
      return true;
    } catch { return outcome === "OBSERVED_UNCERTAIN" && operation().intent?.state === "RECONCILIATION_REQUIRED"; }
  }

  function rollback(id: string) {
    const current = operation();
    if (current.id !== id || current.intent?.state !== "VERIFIED_SUCCESS" ||
      !current.providerDeploymentId || !matches(candidate, current.providerDeploymentId)) return false;
    active = baseline;
    rollbacks++;
    rolledBack = matches(baseline.artifact, baselineId);
    return rolledBack;
  }

  function web() {
    const { markup, css } = active.artifact;
    return { ...status().observed, markup, css };
  }

  return { readTarget, readJournal, status, canInstall, install, reconcile, rollback, web, close: () => journal.close() };
}

export type SyntheticWebLab = ReturnType<typeof createSyntheticWebLab>;
