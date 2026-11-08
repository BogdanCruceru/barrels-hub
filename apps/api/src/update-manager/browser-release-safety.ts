import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessPreReleaseSafety } from "./pre-release-safety";
import { createReleasePlan } from "./release-plan";
import { isFullGitSha } from "./github-railway-comparison";

/** Inputs are internal projections from the session-bound OAuth controller, not browser JSON. */
export function createBrowserReleaseSafety(candidate: string | null, observations: unknown[], now = new Date(), repository = process.cwd()) {
  const ids = ["development-test", "client-production"] as const;
  const active = ids.map((id, index) => {
    const target = APPROVED_READ_ONLY_TARGETS.find(x => x.id === id)!;
    const r = observations[index] as Record<string, any> | null;
    const timestamp = typeof r?.observedAt === "string" ? Date.parse(r.observedAt) : NaN;
    const expiry = typeof r?.expiresAt === "string" ? Date.parse(r.expiresAt) : NaN;
    const ok = r?.instanceId === id && r.provenance === "VERIFIED" && r.source === "RAILWAY_OAUTH" && r.authorizedToDeploy === false && r.projectId === target.projectId && r.environmentId === target.environmentId && Number.isFinite(timestamp) && Number.isFinite(expiry) && timestamp <= now.getTime() && expiry > now.getTime() && expiry - timestamp <= 30_000 && r.services?.api?.serviceId === target.apiServiceId && r.services?.web?.serviceId === target.webServiceId && r.services.api.id !== r.services.web.id && [r.services.api, r.services.web].every(s => typeof s?.id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s.id) && isFullGitSha(s.sha) && s.state === "SUCCESS");
    return ok ? { instanceId: id, source: "RAILWAY_OAUTH", provenance: "VERIFIED", projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, apiDeploymentId: r!.services.api.id as string, webDeploymentId: r!.services.web.id as string, observedAt: r!.observedAt, expiresAt: r!.expiresAt, api: r!.services.api.sha as string, web: r!.services.web.sha as string } : { instanceId: id, source: "UNKNOWN", provenance: "UNVERIFIED", projectId: null, environmentId: null, apiServiceId: null, webServiceId: null, apiDeploymentId: null, webDeploymentId: null, observedAt: null, expiresAt: null, api: null, web: null };
  });
  const candidateSha = isFullGitSha(candidate) ? candidate : null;
  const target = active[1]!;
  const git = candidateSha && target.api && target.web ? { api: { from: target.api, to: candidateSha }, web: { from: target.web, to: candidateSha } } : undefined;
  const safetyInput = { targetId: "client-production", ...(git ? { git } : {}) };
  const safety = assessPreReleaseSafety(safetyInput, now, repository);
  const plan = createReleasePlan({ safety: safetyInput, rollback: null }, now, repository);
  return { source: "development-test", target: "client-production", candidate: candidateSha ? { sha: candidateSha, provenance: "MANUAL_UNAPPROVED" } : null, observations: active, safety, plan, verdict: "BLOCKED" as const, authorizedToDeploy: false as const };
}
