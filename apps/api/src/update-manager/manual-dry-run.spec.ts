import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import { runCli } from "./cli";
import { compareGitHubRailway } from "./github-railway-comparison";

// Reference only: this is not an approved release or an authenticated observation.
const referenceSha = "ef323e859a961782b859a0b871447852e2a8b648";
const project = "11111111-1111-4111-8111-111111111111";
const environment = "22222222-2222-4222-8222-222222222222";
const api = "33333333-3333-4333-8333-333333333333";
const web = "44444444-4444-4444-8444-444444444444";
const instance = { id: "synthetic-devtest", classification: "DEVTEST", railwayProjectId: project, railwayEnvironmentId: environment, apiServiceId: api, webServiceId: web, supabaseProjectId: "aaaaaaaaaaaaaaaaaaaa", branch: "example/main", critical: false };
const registry = { version: 1, instances: [instance] };
const manifest = { version: 1, releaseId: "synthetic-only", targetId: instance.id, sourceSha: referenceSha, apiSha: referenceSha, webSha: referenceSha, minSchema: 20, maxSchema: 20, origin: "LEGACY", migrations: "none", rollbackCompatible: null, devtestAccepted: true };
const evidence = { observedAt: "2026-11-06T18:00:00.000Z", railwayProjectId: project, railwayEnvironmentId: environment, apiServiceId: api, webServiceId: web, supabaseProjectId: instance.supabaseProjectId, branch: instance.branch, apiSha: referenceSha, webSha: referenceSha, schemaVersion: 20, schemaOrigin: "LEGACY", deploymentState: "SUCCESS", stagedChanges: false, backupVerified: null, testsVerified: null };
const declared = (serviceId: string) => ({ serviceId, repositoryId: "123", branch: instance.branch, expectedDeployedSha: referenceSha });
const github = () => ({ repositoryId: "123", branch: instance.branch, headSha: referenceSha });
const railway = (serviceId: string, deploymentId: string) => ({ serviceId, repositoryId: "123", branch: instance.branch, deployedSha: referenceSha, deploymentId, deploymentState: "SUCCESS" });
const comparison = () => ({ declaration: { instanceId: instance.id, projectId: project, environmentId: environment, api: declared(api), web: declared(web) }, github: { api: github(), web: github() }, railway: { projectId: project, environmentId: environment, api: railway(api, "55555555-5555-4555-8555-555555555555"), web: railway(web, "66666666-6666-4666-8666-666666666666"), stagedChanges: false } });
const cli = async (snapshot: unknown) => {
  const input = JSON.stringify({ registry, manifest, evidence: snapshot });
  const result = await runCli([], Readable.from([Buffer.from(input)]));
  return { code: result.code, report: JSON.parse(result.output) };
};

describe("manual preflight synthetic dry run", () => {
  it("keeps matching simulated provider, schema and missing backup evidence untrusted", async () => {
    const result = await cli(evidence);
    const compared = compareGitHubRailway(comparison());
    expect(result.code).toBe(1);
    expect(result.report.status).toBe("UNKNOWN");
    expect(result.report.checks.find((c: { id: string }) => c.id === "backupVerified").status).toBe("UNKNOWN");
    expect(compared.status).toBe("UNKNOWN");
    expect(compared.checks.find(c => c.id === "api-vs-web")?.reason).toBe("equal_unverified");
    expect(result.report.authorizedToDeploy).toBe(false);
    expect(compared.authorizedToDeploy).toBe(false);
    // Approval is a separate manual gate; neither component models or grants it.
  });

  it.each([
    ["different deployed SHA", "api.deployed-sha", (d: ReturnType<typeof comparison>) => { d.railway.api.deployedSha = "b".repeat(40); }],
    ["failed deployment", "api.deployment-state", (d: ReturnType<typeof comparison>) => { d.railway.api.deploymentState = "FAILED"; }],
    ["staged changes", "railway.staged", (d: ReturnType<typeof comparison>) => { d.railway.stagedChanges = true; }],
    ["wrong environment", "railway.environment", (d: ReturnType<typeof comparison>) => { d.railway.environmentId = api; }],
  ])("blocks %s", (_label, checkId, change) => {
    const d = comparison(); change(d);
    const result = compareGitHubRailway(d);
    expect(result.status).toBe("BLOCKED");
    expect(result.checks.find(c => c.id === checkId)?.status).toBe("BLOCKED");
    expect(result.authorizedToDeploy).toBe(false);
  });

  it("blocks an incompatible schema without claiming a live schema observation", async () => {
    const result = await cli({ ...evidence, schemaVersion: 19 });
    expect(result.report.status).toBe("BLOCKED");
    expect(result.report.checks.find((c: { id: string }) => c.id === "schema").status).toBe("BLOCKED");
    expect(result.report.authorizedToDeploy).toBe(false);
  });

  it("keeps an unknown deployment outcome unknown and unauthorized", () => {
    const d = comparison();
    const result = compareGitHubRailway({ ...d, railway: { ...d.railway, api: { ...d.railway.api, deploymentState: null } } });
    expect(result.status).toBe("UNKNOWN");
    expect(result.checks.find(c => c.id === "api.deployment-state")?.status).toBe("UNKNOWN");
    expect(result.authorizedToDeploy).toBe(false);
  });
});
