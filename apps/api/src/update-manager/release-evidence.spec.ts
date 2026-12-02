import { describe, expect, it } from "vitest";
import compact from "./fixtures/release-phase1/compact-chat-devtest.json";
import commercial from "./fixtures/release-phase1/release-b-commercial.json";
import { classifyRelease, type Comparison } from "./release-classification";
import { evaluateRelease } from "./release-evidence";
import { collectReleaseGit, type ReleaseGitEvidence } from "./release-git-evidence";
import { releaseDigest, type ReleaseManifest, type ReleaseMode } from "./release-manifest";
import {
  approvedReleaseTarget, deploymentConsistency, isRecovery, migrationConsistency, recoveryConsistency,
  type Deployment, type Infrastructure, type Migration, type Recovery,
} from "./release-operational-evidence";

const now = new Date("2026-12-02T11:30:00.000Z");
const api = "a".repeat(40);
const web = "b".repeat(40);
const hash = "c".repeat(64);
const current = "CURRENT_RELEASE_PREPARATION";
const history = "HISTORICAL_REPLAY";

type Receipt = {
  id: string; kind: string; manifestDigest: string; sourceSha: string; targetId: string; observedAt: string;
  expiresAt: string | null; provenance: { kind: string; commitSha: string; path: string | null; sha256: string };
  outcome: string; data: unknown; digest: string;
};
type Fixture = {
  registry: typeof compact.registry;
  manifest: ReleaseManifest;
  evidence: { version: number; binding: typeof compact.evidence.binding; receipts: Receipt[] };
};
const fixture = (source: typeof compact | typeof commercial = compact): Fixture =>
  structuredClone(source) as unknown as Fixture;
function receipt(input: Fixture, kind: string): Receipt {
  const match = input.evidence.receipts.find(row => row.kind === kind);
  if (!match) throw Error("Missing test receipt " + kind);
  return match;
}
function resign(item: Receipt) {
  const { digest: ignored, ...payload } = item;
  item.digest = releaseDigest(payload);
}
function reseal(input: Fixture) {
  const manifestDigest = releaseDigest(input.manifest);
  const { repository, ref, sourceSha, targetId, baseline, candidate } = input.manifest;
  input.evidence.binding = { manifestDigest, repository, ref, sourceSha, targetId, baseline, candidate };
  for (const item of input.evidence.receipts) {
    Object.assign(item, { manifestDigest, sourceSha, targetId });
    resign(item);
  }
}
function recordChanges(input: Fixture, comparisons: Comparison[]) {
  const changes = receipt(input, "changes");
  changes.data = { comparisons, reviewedEffects: [] };
  changes.provenance.sha256 = releaseDigest(changes.data);
  resign(changes);
}

const cachedGit = new Map<string, ReleaseGitEvidence>();
function report(input = fixture(), mode: ReleaseMode = current) {
  const key = mode + ":" + releaseDigest(input.manifest);
  let git = cachedGit.get(key);
  if (!git) {
    git = collectReleaseGit(input.manifest, mode);
    cachedGit.set(key, git);
  }
  return evaluateRelease(input.registry, input.manifest, input.evidence, now, { mode, git });
}
type Report = ReturnType<typeof report>;
const check = (report: Report, id: string) => report.checks.find(item => item.id === id)?.status;
const stage = (report: Report, kind: string) => report.evidence?.find(item => item.stage === kind);
function assertOffline(result: Report) {
  expect(result).toMatchObject({ authorizedToDeploy: false, execution: "NOT_EXECUTED", liveEligibility: "NOT_EVALUATED" });
}

describe("historical fixtures and independently anchored evidence", () => {
  it.each([
    [compact, "WEB_ONLY", "NOT_EXECUTED", { passed: 18, total: 18 }],
    [commercial, "PROTECTED_MIGRATION_OR_DATA_CHANGE", "PASS", { passed: 26, total: 26 }],
  ] as const)("replays the original operation without live authority", (input, scope, migration, acceptance) => {
    const result = report(fixture(input), history);
    expect(result.errors).toBeUndefined();
    expect(result.release?.classification.updateClass).toBe(scope);
    expect(check(result, "classification")).toBe("PASS");
    expect(check(result, "source_inventory")).toBe("PASS");
    expect(check(result, "execution_authorization")).toBe("BLOCKED");
    expect(stage(result, "migration")?.recordedOutcome).toBe(migration);
    expect(stage(result, "physicalAcceptance")).toMatchObject({ authenticity: "VERIFIED_HISTORICAL", details: acceptance });
    expect(result.result).toBe("CHECKS_UNMET");
    assertOffline(result);
  });

  it("keeps historical documentation distinct from per-item recovery and exact deployment verification", () => {
    const result = report(fixture(commercial), history);
    expect(check(result, "recovery_coverage")).toBe("UNKNOWN");
    expect(check(result, "migration_consistency")).toBe("UNKNOWN");
    expect(check(result, "deployment_receipt")).toBe("UNKNOWN");
    expect(check(result, "compatibility_coverage")).toBe("BLOCKED");
    expect(check(result, "post_check_coverage")).toBe("BLOCKED");
    expect(stage(result, "recovery")).toMatchObject({
      authenticity: "VERIFIED_HISTORICAL", recordedOutcome: "PASS",
      details: { databaseDatasets: 64, privateObjects: 4 },
    });
  });

  it("does not substitute the archived diff digest for availability of the independent Git trees", () => {
    const input = fixture();
    const archived = collectReleaseGit(input.manifest, history);
    const result = evaluateRelease(input.registry, input.manifest, input.evidence, now, {
      mode: history, git: { ...archived, status: "UNKNOWN", reason: "INCOMPLETE_TREE_OBJECTS", comparisons: [] },
    });
    expect(check(result, "source_inventory")).toBe("UNKNOWN");
    expect(check(result, "classification")).toBe("UNKNOWN");
    expect(stage(result, "changes")).toMatchObject({ status: "UNKNOWN", recordedOutcome: null, authenticity: "DECLARED" });
    expect(stage(result, "physicalAcceptance")?.authenticity).toBe("VERIFIED_HISTORICAL");
  });

  it("does not certify current preparation even for an original historical receipt", () => {
    const result = report();
    expect(stage(result, "physicalAcceptance")).toMatchObject({ authenticity: "DECLARED", recordedOutcome: null, status: "UNKNOWN" });
    expect(check(result, "provider_authenticity")).toBe("NOT_EXECUTED");
    expect(check(result, "compatibility_coverage")).toBe("BLOCKED");
    assertOffline(result);
  });

  it("rejects Development/Test acceptance transplanted to Commercial with recalculated hashes", () => {
    const origin = fixture();
    const target = fixture(commercial);
    const original = receipt(origin, "physicalAcceptance");
    const destination = receipt(target, "physicalAcceptance");
    Object.assign(destination, { data: original.data, provenance: original.provenance });
    resign(destination);
    expect(stage(report(target, history), "physicalAcceptance")).toMatchObject({
      status: "BLOCKED", authenticity: "UNVERIFIED", recordedOutcome: null,
    });

    origin.manifest.targetId = "commercial";
    origin.registry = structuredClone(target.registry);
    reseal(origin);
    expect(stage(report(origin, history), "physicalAcceptance")).toMatchObject({
      status: "UNKNOWN", authenticity: "DECLARED", recordedOutcome: null,
    });
  });

  it("applies current freshness to the evidence type after changing the declared category", () => {
    const input = fixture();
    const compat = receipt(input, "compatibility");
    compat.observedAt = "2026-11-25T10:00:00.000Z";
    compat.expiresAt = "2026-11-26T10:00:00.000Z";
    compat.provenance.kind = "LOCAL_ARTIFACT";
    resign(compat);
    expect(stage(report(input), "compatibility")).toMatchObject({ status: "BLOCKED", message: "Receipt has expired." });
    expect(stage(report(input, history), "compatibility")).toMatchObject({ status: "BLOCKED", recordedOutcome: null });
    compat.provenance.kind = "DOCUMENTED_HISTORY";
    compat.expiresAt = null;
    resign(compat);
    expect(stage(report(input), "compatibility")).toMatchObject({
      status: "BLOCKED", message: "Freshness required for this evidence window.", recordedOutcome: null,
    });
    compat.observedAt = "2026-12-02T11:29:00.000Z";
    compat.expiresAt = "2026-12-02T11:35:00.000Z";
    resign(compat);
    expect(stage(report(input), "compatibility")).toMatchObject({ status: "UNKNOWN", authenticity: "DECLARED" });
    compat.outcome = "UNKNOWN";
    expect(stage(report(input), "compatibility")).toMatchObject({ status: "BLOCKED", message: "Receipt digest differs." });
  });
});

describe("independent local inventory and binding", () => {
  it("blocks a 1/105 Commercial Web inventory after all input hashes are recalculated", () => {
    const input = fixture(commercial);
    const changes = receipt(input, "changes").data as { comparisons: Comparison[] };
    const webPair = changes.comparisons.find(pair => pair.baseSha === input.manifest.baseline.webSha)!;
    expect(webPair.changes).toHaveLength(105);
    const sourceFile = webPair.changes.find(change => change.path === "apps/web/src/styles.css")!;
    input.manifest.affectedServices = ["WEB"];
    input.manifest.candidate.apiSha = input.manifest.baseline.apiSha;
    input.manifest.candidate.schema = input.manifest.baseline.schema;
    input.manifest.migration = null;
    input.manifest.updateClass = "WEB_ONLY";
    input.manifest.compatibilityProfile = "WEB_REVIEW_V1";
    input.manifest.recoveryProfile = "WEB_IMAGE_V1";
    recordChanges(input, [{ ...webPair, changes: [sourceFile] }]);
    reseal(input);
    const result = report(input);
    expect(result.release?.comparedServices).toMatchObject([{ service: "WEB", paths: 105 }]);
    expect(result.release?.classification.updateClass).toBe("PROTECTED_MIGRATION_OR_DATA_CHANGE");
    expect(stage(result, "changes")?.status).toBe("BLOCKED");
    expect(check(result, "classification")).toBe("BLOCKED");
  });

  it("blocks an incorrect declaration even with an independently complete inventory", () => {
    const input = fixture(commercial);
    input.manifest.updateClass = "WEB_ONLY";
    reseal(input);
    const result = report(input);
    expect(stage(result, "changes")?.status).toBe("PASS");
    expect(result.release?.comparedServices).toMatchObject([{ service: "API", paths: 110 }, { service: "WEB", paths: 105 }]);
    expect(check(result, "classification")).toBe("BLOCKED");
  });

  it("leaves classification UNKNOWN when only stdin claims are available", () => {
    const input = fixture();
    const result = evaluateRelease(input.registry, input.manifest, input.evidence, now);
    expect(result.release?.classification.updateClass).toBe("UNKNOWN");
    expect(check(result, "source_inventory")).toBe("UNKNOWN");
    expect(stage(result, "changes")?.status).toBe("UNKNOWN");
    assertOffline(result);
  });

  it("blocks the Commercial Supabase project on Development/Test despite matching Railway IDs", () => {
    const input = fixture();
    input.registry.instances[0]!.supabaseProjectId = commercial.registry.instances[0]!.supabaseProjectId;
    expect(check(report(input), "target")).toBe("BLOCKED");
    expect(stage(report(input), "physicalAcceptance")?.recordedOutcome).toBeNull();
  });

  it("rejects a fresh infrastructure claim pointing to the wrong PostgreSQL or Storage project", () => {
    const input = fixture();
    const infrastructure = receipt(input, "infrastructure");
    const wrongProject = commercial.registry.instances[0]!.supabaseProjectId;
    infrastructure.data = {
      ...infrastructure.data as Infrastructure,
      stagedChanges: false,
      configurationDigest: hash,
      dataLocation: { postgresProjectId: wrongProject, storageProjectId: wrongProject, postgresTls: "verify-full", storageVisibility: "PRIVATE" },
    };
    infrastructure.observedAt = "2026-12-02T11:29:00.000Z";
    infrastructure.expiresAt = "2026-12-02T11:35:00.000Z";
    resign(infrastructure);
    const result = report(input);
    expect(check(result, "target")).toBe("PASS");
    expect(check(result, "infrastructure_observation")).toBe("BLOCKED");
    expect(stage(result, "infrastructure")?.authenticity).toBe("DECLARED");
  });

  it("blocks a synthetic API SHA and leaves a syntactically valid unconfirmed ref UNKNOWN", () => {
    const input = fixture(commercial);
    input.manifest.candidate.apiSha = api;
    reseal(input);
    expect(check(report(input), "source_inventory")).toBe("BLOCKED");
    input.manifest.candidate.apiSha = input.manifest.candidate.webSha;
    input.manifest.ref = "refs/heads/codex/no-observed-ref-phase-1-1";
    reseal(input);
    const result = report(input);
    expect(check(result, "source_inventory")).toBe("UNKNOWN");
    expect(result.release?.classification.updateClass).toBe("UNKNOWN");
  });

  it.each([
    ["candidate", (input: Fixture) => { input.evidence.binding.candidate.webSha = web; }],
    ["baseline", (input: Fixture) => { input.evidence.binding.baseline.apiSha = api; }],
    ["target", (input: Fixture) => { input.evidence.binding.targetId = "client-production"; }],
    ["schema", (input: Fixture) => { input.evidence.binding.baseline.schema.version = 22; }],
  ] as const)("blocks a different %s in the evidence bundle", (_, mutate) => {
    const input = fixture();
    mutate(input);
    const result = report(input);
    expect(check(result, "evidence_binding")).toBe("BLOCKED");
    expect(stage(result, "deployment")?.recordedOutcome).toBeNull();
  });

  it("rejects arbitrary executable fields and a missing manifest field without echo", () => {
    const input = fixture();
    const { title: omitted, ...missing } = input.manifest;
    expect(evaluateRelease(input.registry, missing, null, now).errors).toContain("manifest_invalid");
    const result = evaluateRelease(input.registry, { ...input.manifest, command: "untrusted-example" }, null, now);
    expect(result.errors).toContain("manifest_invalid");
    expect(JSON.stringify(result)).not.toContain("untrusted-example");
  });
});

describe("recovery, migration and deployment consistency", () => {
  const target = approvedReleaseTarget("commercial")!;
  function recoveryWithEmptyStorage(): Recovery {
    const base = { datasets: [{ id: "public.tasks", sha256: hash }], objects: [] };
    return {
      durationMs: null, archiveSha256: hash, databaseDatasets: 1, privateObjects: 0,
      inventory: {
        checkpoint: { ...base, id: "checkpoint-one", scope: "POSTGRES_AND_PRIVATE_STORAGE", archiveSha256: hash, supabaseProjectId: target.supabaseProjectId },
        independentCopy: { id: "copy-one", checkpointId: "checkpoint-one", archiveSha256: hash },
        restore: { ...structuredClone(base), outcome: "PASS", isolated: true, checkpointId: "checkpoint-one", copyId: "copy-one", archiveSha256: hash },
      },
    };
  }

  it("blocks rewritten historical recovery counts and rejects a partial restore with 1 dataset and 0 objects", () => {
    const input = fixture(commercial);
    const saved = receipt(input, "recovery");
    saved.data = { ...saved.data as Recovery, databaseDatasets: 1, privateObjects: 0 };
    resign(saved);
    expect(check(report(input, history), "recovery_coverage")).toBe("BLOCKED");

    const recovery = recoveryWithEmptyStorage();
    recovery.inventory!.checkpoint.datasets.push({ id: "public.roles", sha256: hash });
    recovery.inventory!.checkpoint.objects.push({ id: "private/file", sha256: hash, bytes: 42 });
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
    recovery.databaseDatasets = 2;
    recovery.privateObjects = 1;
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
  });

  it("accepts empty Storage parity only with an exact checkpoint and independent restored copy", () => {
    const recovery = recoveryWithEmptyStorage();
    expect(isRecovery(recovery)).toBe(true);
    expect(recoveryConsistency(recovery, target)).toBe("PASS");
    const supplied = fixture(commercial);
    receipt(supplied, "recovery").data = recovery;
    resign(receipt(supplied, "recovery"));
    expect(check(report(supplied), "recovery_coverage")).toBe("UNKNOWN");
    recovery.inventory!.restore.copyId = "different-copy";
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
    expect(recoveryConsistency({ ...recovery, inventory: undefined }, target)).toBe("UNKNOWN");
  });

  it("requires per-item restore identity, inventory hashes and successful isolation outcome", () => {
    const recovery = recoveryWithEmptyStorage();
    const { checkpoint, restore } = recovery.inventory!;
    checkpoint.objects.push({ id: "private/document", sha256: hash, bytes: 42 });
    restore.objects.push({ ...checkpoint.objects[0]! });
    recovery.privateObjects = 1;
    expect(recoveryConsistency(recovery, target)).toBe("PASS");
    restore.objects[0]!.sha256 = "d".repeat(64);
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
    restore.objects[0]!.sha256 = hash;
    restore.objects[0]!.bytes = 41;
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
    restore.objects[0]!.bytes = 42;
    restore.outcome = "PARTIAL";
    expect(recoveryConsistency(recovery, target)).toBe("BLOCKED");
  });

  it("rejects API/Web deployment ID inversion in the original replay and in structured observations", () => {
    const input = fixture(commercial);
    const observed = receipt(input, "deployment");
    const output = observed.data as Deployment;
    const baseline = receipt(input, "infrastructure").data as Infrastructure;
    const originalIds = [output.apiDeploymentId, output.webDeploymentId] as const;
    [output.apiDeploymentId, output.webDeploymentId] = [originalIds[1], originalIds[0]];
    resign(observed);
    expect(check(report(input, history), "deployment_receipt")).toBe("BLOCKED");

    baseline.configurationDigest = hash;
    output.services = {
      API: {
        targetId: target.id, serviceId: target.apiServiceId, deploymentId: originalIds[0],
        baselineDeploymentId: baseline.apiDeploymentId, candidateSha: input.manifest.candidate.apiSha,
        baselineSha: input.manifest.baseline.apiSha, configurationDigest: hash, baselineObservationDigest: hash,
      },
      WEB: {
        targetId: target.id, serviceId: target.webServiceId, deploymentId: originalIds[1],
        baselineDeploymentId: baseline.webDeploymentId, candidateSha: input.manifest.candidate.webSha,
        baselineSha: input.manifest.baseline.webSha, configurationDigest: hash, baselineObservationDigest: hash,
      },
    };
    output.schemaObservation = { schema: input.manifest.candidate.schema, ledger: Array.from({ length: 23 }, (_, i) => i + 1) };
    expect(deploymentConsistency(output, baseline, hash, input.manifest)).toBe("BLOCKED");
    [output.apiDeploymentId, output.webDeploymentId] = originalIds;
    expect(deploymentConsistency(output, baseline, hash, input.manifest)).toBe("PASS");
    output.services.API.configurationDigest = "d".repeat(64);
    expect(deploymentConsistency(output, baseline, hash, input.manifest)).toBe("BLOCKED");
  });

  it("rejects a NOT_EXECUTED migration with a deployment on the schema target", () => {
    const input = fixture(commercial);
    const migration = receipt(input, "migration");
    migration.outcome = "NOT_EXECUTED";
    migration.data = null;
    resign(migration);
    const result = report(input);
    expect(check(result, "migration_consistency")).toBe("BLOCKED");
    expect(check(result, "deployment_receipt")).toBe("BLOCKED");
    expect(check(result, "post_check_coverage")).toBe("BLOCKED");
  });

  it("requires a consecutive target ledger and chronologically consistent receipts", () => {
    const input = fixture(commercial);
    const schemaObservation = { schema: input.manifest.candidate.schema, ledger: Array.from({ length: 23 }, (_, i) => i + 1) };
    const migration: Migration = { durationMs: null, committedAt: "2026-12-01T10:01:00.000Z", schemaObservation };
    const deployed = receipt(input, "deployment").data as Deployment;
    deployed.schemaObservation = structuredClone(schemaObservation);
    deployed.startedAt = "2026-12-01T10:02:00.000Z";
    const evaluate = () => migrationConsistency(input.manifest,
      { outcome: "PASS", data: migration, observedAt: "2026-12-01T10:01:30.000Z" },
      { outcome: "PASS", data: deployed, observedAt: "2026-12-01T10:03:00.000Z" },
      "2026-12-01T10:00:00.000Z");
    expect(evaluate()).toBe("PASS");
    deployed.startedAt = "2026-12-01T10:00:59.000Z";
    expect(evaluate()).toBe("BLOCKED");
    deployed.startedAt = "2026-12-01T10:02:00.000Z";
    migration.schemaObservation!.ledger[22] = 22;
    expect(evaluate()).toBe("BLOCKED");
  });

  it("blocks empty post-release plans and evidence for inferred requirements", () => {
    const input = fixture();
    input.manifest.postChecks = [];
    receipt(input, "verification").data = { checks: [] };
    reseal(input);
    const result = report(input);
    expect(check(result, "post_check_plan")).toBe("BLOCKED");
    expect(check(result, "post_check_coverage")).toBe("BLOCKED");
  });
});

describe("known source effects", () => {
  const infer = (paths: string[]) => classifyRelease([{ baseSha: api, candidateSha: web, changes: paths.map(path => ({ path, status: "M" })) }], []);
  it("includes the Update Manager executor alongside Web and omits only true auxiliary files", () => {
    expect(infer(["apps/web/src/main.tsx", "apps/api/src/update-manager/api-execution-coordinator.ts"]))
      .toMatchObject({ updateClass: "API_AND_WEB", effects: ["UPDATER_EXECUTION"] });
    expect(infer(["apps/web/src/main.tsx", "apps/api/src/update-manager/fixtures/case.json", "apps/api/src/update-manager/cli.spec.ts"]))
      .toMatchObject({ updateClass: "WEB_ONLY", effects: [] });
  });

  it("recognizes shared contracts, build inputs, dependencies, configuration and routing", () => {
    const outcome = infer(["packages/contracts/src/types.ts", "Dockerfile.api", "pnpm-lock.yaml", "Caddyfile"]);
    expect(outcome).toMatchObject({ updateClass: "API_AND_WEB", effects: ["API_CONTRACT", "BUILD_INPUTS", "CONFIGURATION", "DEPENDENCIES", "ROUTING"] });
  });
});
