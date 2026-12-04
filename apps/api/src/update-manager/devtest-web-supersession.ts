import { collectDevtestProjectObservations, isTrustedBrowserObservation, isTrustedBrowserSavedConfiguration, isTrustedBrowserWebHistory } from "./browser-oauth";
import type { WebBaseline } from "./devtest-approval-store";

type RailwayReads = Awaited<ReturnType<typeof collectDevtestProjectObservations>>;
type UncertainWebOperation = Readonly<{
  id: string;
  targetId?: string;
  state: string;
  sha: string;
  dispatchAt?: string;
  providerDeploymentId?: string | null;
  baseline?: WebBaseline;
}>;

export type DevtestWebSupersession = Readonly<{
  operationId: string;
  candidateSha: string;
  dispatchAt: string;
  baseline: WebBaseline;
  webCreatedAt: string;
  source: "RAILWAY_PROJECT_TOKEN";
  historyCoverage: "ORDERED_PREFIX";
  staged: "EMPTY";
  deploymentsSettled: true;
  observedAt: string;
}>;

export function unchangedDevtestWebBaseline(
  reads: RailwayReads, baseline: WebBaseline, dispatchAt: string,
) {
  const { railway, history, savedConfiguration: saved } = reads;
  if (!railway || !history || !saved ||
      !isTrustedBrowserObservation(railway, "development-test") ||
      !isTrustedBrowserWebHistory(history) || !isTrustedBrowserSavedConfiguration(saved) ||
      saved.staged !== "EMPTY" || !("deploymentsSettled" in saved) || saved.deploymentsSettled !== true ||
      history.historyCoverage !== "ORDERED_PREFIX") return null;
  const { api, web } = railway.services, newest = history.recent[0];
  if (api.state !== "SUCCESS" || api.id !== baseline.apiDeploymentId || api.sha !== baseline.apiSha ||
      web.state !== "SUCCESS" || web.id !== baseline.webDeploymentId || web.sha !== baseline.webSha ||
      saved.apiDeploymentId !== api.id || saved.apiSha !== api.sha ||
      saved.webDeploymentId !== web.id || saved.webSha !== web.sha ||
      history.current?.id !== web.id || history.current.sha !== web.sha ||
      !newest || newest.id !== web.id || newest.sha !== web.sha || newest.status !== "SUCCESS" ||
      !(Date.parse(newest.createdAt) < Date.parse(dispatchAt)) ||
      history.recent.some(entry => !["SUCCESS", "REMOVED", "FAILED", "CRASHED", "SKIPPED", "SLEEPING"].includes(entry.status)))
    return null;
  return newest.createdAt;
}

export async function inspectDevtestWebSupersession(operation: UncertainWebOperation, credential: string) {
  if (operation.targetId !== "development-test" || operation.state !== "RECONCILIATION_REQUIRED" ||
      operation.providerDeploymentId !== null || !operation.baseline || operation.sha === operation.baseline.webSha ||
      !operation.dispatchAt) return null;
  const reads = await collectDevtestProjectObservations(credential, "reconciliation");
  const { apiSha, apiDeploymentId, webSha, webDeploymentId } = operation.baseline;
  const baseline = { apiSha, apiDeploymentId, webSha, webDeploymentId };
  const webCreatedAt = unchangedDevtestWebBaseline(reads, baseline, operation.dispatchAt);
  if (!webCreatedAt) return null;
  return {
    operationId: operation.id, candidateSha: operation.sha, dispatchAt: operation.dispatchAt,
    baseline, webCreatedAt, source: "RAILWAY_PROJECT_TOKEN", historyCoverage: "ORDERED_PREFIX",
    staged: "EMPTY", deploymentsSettled: true, observedAt: new Date().toISOString(),
  } satisfies DevtestWebSupersession;
}

export function sameDevtestWebSupersession(approved: DevtestWebSupersession, current: DevtestWebSupersession) {
  const conditions = ({ observedAt: _observedAt, ...proof }: DevtestWebSupersession) => JSON.stringify(proof);
  return conditions(approved) === conditions(current);
}
