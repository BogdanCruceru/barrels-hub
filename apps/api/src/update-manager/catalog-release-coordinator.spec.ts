import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join, resolve, sep } from "node:path";
import { afterEach, expect, it } from "vitest";
import { approvedWebOnlyTarget } from "./approved-read-only-targets";
import { ApiExecutionCoordinator } from "./api-execution-coordinator";
import { createApiRuntimeSimulation } from "./api-maintenance-runtime";
import type { ApiBaseline } from "./api-release-profile";
import { catalogApiRelease } from "./catalog-api-release";
import type { ApiReleaseJournal } from "./api-release-journal";
import { CatalogReleaseCoordinator, type CatalogPhaseObservation, type CatalogReleaseTransport } from "./catalog-release-coordinator";
import { DevtestApprovalStore } from "./devtest-approval-store";
import { createExactShaHttpTestDouble, exerciseCatalogWebExactSha } from "./railway-exact-sha-http";
import type { ReleaseManifest, Revision } from "./release-manifest";

const valid = () => true;
const roots: string[] = [];
const stores: DevtestApprovalStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) try { store.close(); } catch { /* Already closed in restart tests. */ }
  for (const root of roots.splice(0)) {
    if (!resolve(root).startsWith(resolve(tmpdir()) + sep + "barrels-catalog-lab-")) throw Error("LAB_TEST_PATH_INVALID");
    rmSync(root, { force: true, recursive: true });
  }
});

function setup(targetId: string, migration?: "PAIRED" | "API_ONLY") {
  const root = mkdtempSync(join(tmpdir(), "barrels-catalog-lab-"));
  roots.push(root);
  const path = join(root, "catalog-lab.sqlite");
  const target = approvedWebOnlyTarget(targetId)!;
  const schema = { origin: "LEGACY" as const, version: migration ? 22 : 23 };
  const baseline = { apiSha: "1".repeat(40), webSha: "2".repeat(40), schema };
  const paired = migration !== "API_ONLY";
  const candidate = { apiSha: "3".repeat(40), webSha: paired ? "4".repeat(40) : baseline.webSha, schema: { ...schema, version: 23 } };
  const manifest: ReleaseManifest = {
    version: 2, releaseId: "paired-lab", title: "Synthetic release", description: "Test a paired release",
    repository: "BogdanCruceru/barrels-hub", targetId, ref: `refs/heads/candidate/api/${targetId}/lab`,
    sourceSha: candidate.apiSha, ...(paired ? { serviceRefs: { WEB: `refs/heads/candidate/web/${targetId}/lab` } } : {}), baseline, candidate,
    migration: migration ? { versions: [23] } : null,
    updateClass: migration ? "PROTECTED_MIGRATION_OR_DATA_CHANGE" : "API_AND_WEB",
    affectedServices: paired ? ["API", "WEB"] : ["API"], rollback: baseline,
    compatibilityProfile: migration ? "PROTECTED_REVIEW_V1" : "API_WEB_REVIEW_V1",
    recoveryProfile: migration ? "PROTECTED_CHECKPOINT_V1" : "CODE_ROLLBACK_V1",
    postChecks: migration ? ["API_READY", "SCHEMA_LEDGER"] : ["API_READY", "WEB_ASSETS"],
    evidenceRefs: { compatibility: "synthetic-compatibility", recovery: "synthetic-checkpoint", ...(migration ? { migration: "synthetic-rehearsal" } : {}) },
  };
  const offer = catalogApiRelease(manifest)!;
  const instanceId = randomUUID();
  const observed: ApiBaseline = { deploymentId: randomUUID(), instanceId, apiSha: baseline.apiSha, webDeploymentId: randomUUID(),
    webSha: baseline.webSha, configurationHash: "5".repeat(64), image: "sha256:" + "6".repeat(64),
    process: { kind: "RAILWAY_NATIVE_V1", instanceId }, storageObjects: 5 };
  const seen = new WeakSet<object>();
  const receipts = new Map<string, CatalogPhaseObservation>();
  const calls: string[] = [];
  const suppressed = new Set<string>();
  let badConfig = false;
  let newData = false;
  let writerFenceId = randomUUID();
  let restoreWriterFenceId: string | undefined;
  let webAcceptanceLost = false;
  const deploymentReadbacks: Array<string | undefined> = [];
  let current = true;
  let active: Revision = baseline;
  let latestJournal: ApiReleaseJournal;
  const transport: CatalogReleaseTransport = {
    async submit(phase, allowed, restoreAdmission, recordDeployment) {
      expect(allowed()).toBe(true);
      expect(active).toEqual(phase.expectedBefore);
      calls.push(phase.step);
      if (phase.step === "RECOVERY") {
        if (phase.targetId === "development-test") {
          const stopped = latestJournal.inspect(phase.operationId)!;
          expect(stopped.steps.map(step => [step.kind, step.outcome])).toEqual([["REMOVE", "CONFIRMED"]]);
        }
        receipts.set(phase.claimId, { ...phase, evidence: { archiveSha256: "7".repeat(64), downloadSha256: "7".repeat(64),
          checkpointDataDigest: "8".repeat(64), writerFenceId, restored: true } });
        return;
      }
      if (phase.step === "MIGRATE" || phase.step === "RESTORE_SCHEMA") {
        expect(phase.checkpointReceipt).toMatch(/^[a-f0-9]{64}$/);
        const api = latestJournal.inspect(phase.operationId)!;
        if (phase.step === "MIGRATE") expect(api.steps.map(step => [step.kind, step.outcome])).toEqual([["REMOVE", "CONFIRMED"]]);
        if (phase.step === "RESTORE_SCHEMA") expect(restoreAdmission?.observedDataDigest).toBe(phase.checkpointDataDigest);
        active = phase.revision;
        receipts.set(phase.claimId, { ...phase, evidence: { schemaObservation: { schema: active.schema,
          ledger: Array.from({ length: active.schema.version }, (_, i) => i + 1) },
          checkpointReceipt: phase.checkpointReceipt!, writerFenceId: phase.step === "MIGRATE" ?
            writerFenceId : restoreAdmission!.writerFenceId,
          ...(phase.step === "RESTORE_SCHEMA" ? { restoredDataDigest: phase.checkpointDataDigest } : {}) } });
        if (suppressed.has(phase.step)) throw Error("Simulated loss of commit acknowledgement");
        return;
      }
      const id = randomUUID();
      if (phase.step === "WEB" || phase.step === "WEB_ROLLBACK") {
        const transport = createExactShaHttpTestDouble(
          { kind: "response", status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: id } }) },
          { kind: "response", status: 200, body: JSON.stringify({ data: { projectToken: { projectId: target.projectId, environmentId: target.environmentId } } }) },
        );
        const result = await exerciseCatalogWebExactSha(offer, phase.step === "WEB_ROLLBACK", transport, async () => allowed());
        expect(result.deploymentId).toBe(id);
        expect(transport.calls()).toHaveLength(1);
      }
      if (phase.step !== "WEB" || !webAcceptanceLost) recordDeployment!(id);
      active = phase.revision;
      receipts.set(phase.claimId, { ...phase, evidence: { deploymentId: id, authenticated: true } });
      if (suppressed.has(phase.step)) throw Error("Simulated response lost after provider accepted the request");
    },
    async assessRestore(phase) {
      const { operationId, claimId, targetId, manifestDigest, configurationHash, checkpointReceipt } = phase;
      restoreWriterFenceId = randomUUID();
      const proof = { operationId, claimId, targetId, manifestDigest, configurationHash, checkpointReceipt: checkpointReceipt!,
        observedDataDigest: (newData ? "9" : "8").repeat(64), writerFenceId: restoreWriterFenceId,
        scope: "POSTGRES_AND_PRIVATE_STORAGE" as const, exclusive: true as const };
      seen.add(proof);
      return proof;
    },
    async revalidateWriters(phase, expected) {
      return expected === (phase.step === "RESTORE_SCHEMA" ? restoreWriterFenceId : writerFenceId);
    },
    async observe(phase, deploymentId, restoreFenceId) {
      if (phase.step === "WEB") deploymentReadbacks.push(deploymentId);
      if (suppressed.has(phase.step)) return null;
      const original = receipts.get(phase.claimId);
      if (!original) return null;
      if ("deploymentId" in original.evidence) expect(deploymentId).toBe(original.evidence.deploymentId);
      if (phase.step === "RESTORE_SCHEMA" && "schemaObservation" in original.evidence)
        expect(restoreFenceId).toBe(original.evidence.writerFenceId);
      expect(active).toEqual(original.revision);
      const seenPhase = badConfig && phase.step === "RECOVERY" ? { ...original, configurationHash: "0".repeat(64) } : original;
      seen.add(seenPhase);
      return seenPhase;
    },
    trusted(observation) { return !!observation && typeof observation === "object" && seen.has(observation); },
  };
  const open = (options: Parameters<typeof createApiRuntimeSimulation>[1] = {}) => {
    const store = DevtestApprovalStore.openCatalogLaboratory(path);
    stores.push(store);
    const journal = store.apiOnly();
    latestJournal = journal;
    journal.enable("ENABLE_API_JOURNAL_V1");
    const runtime = createApiRuntimeSimulation(observed, { ...options, catalog: offer,
      onDispatch(operation) {
        expect(active.schema).toEqual(candidate.schema);
        active = { ...active, apiSha: operation.candidate };
      } });
    const coordinator = new CatalogReleaseCoordinator(journal, runtime.runtime, offer, transport, transport, async () => current);
    return { store, journal, runtime, coordinator };
  };
  return { open, path, calls, suppressed, manifest, deploymentReadbacks, addPostCheckpointWrite: () => { newData = true; },
    rotateWriterFence: () => { writerFenceId = randomUUID(); },
    rotateRestoreFence: () => { restoreWriterFenceId = randomUUID(); },
    loseWebAcceptance: () => { webAcceptanceLost = true; },
    drift: () => { badConfig = true; }, catalogChanged: () => { current = false; } };
}
async function install(coordinator: CatalogReleaseCoordinator) {
  const review = await coordinator.prepare(valid);
  if (!("challenge" in review) || typeof review.challenge !== "string") throw Error("Expected paired review");
  return coordinator.confirm(review.challenge, "API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED", valid);
}

it.each(["development-test", "commercial", "client-production"])("reuses the journal across install and rollback restart for %s", async target => {
  const fixture = setup(target);
  const first = fixture.open({ postcheck: "FAILED" });
  const partial = await install(first.coordinator);
  expect(partial).toMatchObject({ state: "RECONCILIATION_REQUIRED" });
  expect(fixture.calls).toEqual(["RECOVERY"]);
  expect(first.runtime.calls().filter(call => call === "DISPATCH")).toEqual(["DISPATCH"]);
  first.store.close();

  fixture.suppressed.add("WEB");
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "WEB_UNVERIFIED", id: partial.id }]);
  expect(second.runtime.calls()).toEqual(["POSTCHECK"]);
  expect(fixture.calls).toEqual(["RECOVERY", "WEB"]);
  second.store.close();

  fixture.suppressed.delete("WEB");
  const third = fixture.open();
  expect(await third.coordinator.resume(partial.id!, valid)).toMatchObject({ state: "VERIFIED_SUCCESS" });
  const persistedWeb = third.journal.catalogSteps(partial.id!).find(step => step.step === "WEB");
  expect(persistedWeb?.providerDeploymentId).toMatch(/^[a-f0-9-]{36}$/);
  expect(fixture.deploymentReadbacks.every(id => id === persistedWeb?.providerDeploymentId)).toBe(true);
  expect(await third.coordinator.confirmRollback(partial.id!, "wrong", valid)).toMatchObject({ state: "BLOCKED" });
  fixture.suppressed.add("WEB_ROLLBACK");
  expect(await third.coordinator.confirmRollback(partial.id!, "CATALOG_ROLLBACK_CONFIRMED", valid)).toMatchObject({ reason: "WEB_ROLLBACK_UNVERIFIED" });
  expect(fixture.calls).toEqual(["RECOVERY", "WEB", "WEB_ROLLBACK"]);
  third.store.close();

  fixture.suppressed.delete("WEB_ROLLBACK");
  const fourth = fixture.open();
  expect(await fourth.coordinator.resumePending(valid)).toMatchObject([{ state: "ROLLED_BACK", authorizedToDeploy: false }]);
  expect(await fourth.coordinator.resumePending(valid)).toEqual([]);
  expect(await fourth.coordinator.resume(partial.id!, valid)).toMatchObject({ state: "ROLLED_BACK" });
  expect(fixture.calls).toEqual(["RECOVERY", "WEB", "WEB_ROLLBACK", "API_ROLLBACK"]);
  expect(fourth.journal.catalogSteps(partial.id!).every(step => step.receiptHash)).toBe(true);
});

it("fences an unverified recovery configuration and a changed catalog before deployment", async () => {
  const fixture = setup("development-test");
  fixture.drift();
  const first = fixture.open();
  const result = await install(first.coordinator);
  expect(result).toMatchObject({ reason: "RECOVERY_UNVERIFIED" });
  expect(first.runtime.calls().filter(call => call === "REMOVE")).toEqual(["REMOVE"]);
  expect(first.runtime.calls()).not.toContain("DISPATCH");
  fixture.catalogChanged();
  expect(await first.coordinator.resume(result.id!, valid)).toMatchObject({ reason: "CATALOG_CHANGED" });
  expect(fixture.calls).toEqual(["RECOVERY"]);
});

it("blocks migration and API dispatch after restart when the checkpoint fence was replaced", async () => {
  const fixture = setup("development-test", "PAIRED");
  const first = fixture.open({ boundary: "DISPATCH" });
  const partial = await install(first.coordinator);
  expect(partial).toMatchObject({ reason: "API_DISPATCH_PREFLIGHT_FAILED" });
  expect(first.journal.catalogSteps(partial.id!)).toMatchObject([{ step: "RECOVERY", writerFenceId: expect.any(String) }]);
  first.store.close();
  fixture.rotateWriterFence();
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "API_MIGRATION_UNVERIFIED" }]);
  expect(second.runtime.calls()).not.toContain("DISPATCH");
  expect(fixture.calls).toEqual(["RECOVERY"]);
});

it("reconciles an already committed migration without dispatching API after fence loss", async () => {
  const fixture = setup("development-test", "PAIRED");
  fixture.suppressed.add("MIGRATE");
  const first = fixture.open();
  const result = await install(first.coordinator);
  expect(result).toMatchObject({ reason: "API_MIGRATION_UNVERIFIED" });
  expect(first.journal.catalogSteps(result.id!).find(step => step.step === "MIGRATE")?.receiptHash).toBeNull();
  first.store.close();
  fixture.rotateWriterFence();
  fixture.suppressed.delete("MIGRATE");
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "API_DISPATCH_PREFLIGHT_FAILED" }]);
  expect(second.journal.catalogSteps(result.id!).find(step => step.step === "MIGRATE")?.receiptHash).toMatch(/^[a-f0-9]{64}$/);
  expect(second.runtime.calls()).not.toContain("DISPATCH");
  expect(fixture.calls).toEqual(["RECOVERY", "MIGRATE"]);
});

it("retains the verified restore but fences API rollback if the restore guard was lost", async () => {
  const fixture = setup("development-test", "PAIRED");
  const first = fixture.open();
  const installed = await install(first.coordinator);
  expect(installed.state).toBe("VERIFIED_SUCCESS");
  fixture.suppressed.add("RESTORE_SCHEMA");
  expect(await first.coordinator.confirmRollback(installed.id!, "CATALOG_ROLLBACK_CONFIRMED", valid))
    .toMatchObject({ reason: "SCHEMA_RESTORE_UNVERIFIED" });
  first.store.close();
  fixture.suppressed.delete("RESTORE_SCHEMA");
  fixture.rotateRestoreFence();
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "RESTORE_WRITER_FENCE_LOST" }]);
  const rows = second.journal.catalogSteps(installed.id!);
  expect(rows.find(row => row.step === "RESTORE_SCHEMA")).toMatchObject({ receiptHash: expect.any(String) });
  expect(rows.some(row => row.step === "API_ROLLBACK")).toBe(false);
  expect(fixture.calls).not.toContain("API_ROLLBACK");
});

it("preserves earlier laboratory receipts and refuses to resume effects from the older journal schema", async () => {
  const fixture = setup("development-test", "PAIRED");
  const first = fixture.open({ boundary: "DISPATCH" });
  const partial = await install(first.coordinator);
  first.store.close();
  const db = new DatabaseSync(fixture.path);
  try {
    const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name='api_catalog_steps'").get()!;
    const previous = String(sql).replace(", writer_fence_id TEXT, provider_deployment_id TEXT UNIQUE", "");
    db.exec("ALTER TABLE api_catalog_steps RENAME TO new_steps");
    db.exec(previous);
    db.exec("INSERT INTO api_catalog_steps SELECT attempt_id,step,claim_id,receipt_hash,checkpoint_data_digest FROM new_steps");
  } finally { db.close(); }
  const second = fixture.open();
  expect(second.journal.catalogSteps(partial.id!)).toMatchObject([{ step: "RECOVERY", receiptHash: expect.any(String) }]);
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "CATALOG_JOURNAL_INCOMPATIBLE" }]);
  expect(second.runtime.calls()).toEqual([]);
  expect(fixture.calls).toEqual(["RECOVERY"]);
});

it("retains a Web claim without a provider ID and never substitutes an active SHA on restart", async () => {
  const fixture = setup("development-test");
  fixture.loseWebAcceptance();
  const first = fixture.open();
  const result = await install(first.coordinator);
  expect(result).toMatchObject({ reason: "WEB_UNVERIFIED" });
  expect(first.journal.catalogSteps(result.id!).find(row => row.step === "WEB")?.providerDeploymentId).toBeUndefined();
  first.store.close();
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ reason: "WEB_UNVERIFIED" }]);
  expect(fixture.deploymentReadbacks).toEqual([]);
  expect(fixture.calls).toEqual(["RECOVERY", "WEB"]);
});

it("resumes a DevTest Stop confirmed before checkpoint capture without sending Stop again", async () => {
  const fixture = setup("development-test");
  const first = fixture.open();
  const binding = catalogApiRelease(fixture.manifest)!;
  const executor = new ApiExecutionCoordinator(first.journal, first.runtime.runtime, binding, undefined, async () => true);
  const review = await executor.prepare(valid);
  if (!("challenge" in review) || !review.challenge) throw Error("Expected paired review");
  const op = await executor.confirm(review.challenge, "API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED", valid);
  first.journal.claim(op.id, "REMOVE");
  first.journal.confirm(op.id, "REMOVE");
  expect(first.journal.catalogSteps(op.id)).toEqual([]);
  first.store.close();

  const restarted = fixture.open();
  expect(await restarted.coordinator.resumePending(valid)).toMatchObject([{ id: op.id, state: "VERIFIED_SUCCESS" }]);
  expect(restarted.runtime.calls()).toEqual(["DRAIN", "BOUNDARY_DISPATCH", "DISPATCH", "POSTCHECK"]);
  expect(fixture.calls).toEqual(["RECOVERY", "WEB"]);
});

it("re-observes the drained generation and continues an unsent dispatch after restart", async () => {
  const fixture = setup("development-test");
  const first = fixture.open({ boundary: "DISPATCH" });
  const partial = await install(first.coordinator);
  expect(partial).toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "API_DISPATCH_PREFLIGHT_FAILED" });
  expect(first.runtime.calls().filter(call => call === "REMOVE")).toEqual(["REMOVE"]);
  expect(first.runtime.calls()).not.toContain("DISPATCH");
  first.store.close();
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ state: "VERIFIED_SUCCESS", id: partial.id }]);
  expect(second.runtime.calls()).toEqual(["DRAIN", "BOUNDARY_DISPATCH", "DISPATCH", "POSTCHECK"]);
});

it.each(["PAIRED", "API_ONLY"] as const)("reconciles an uncertain migration commit and proves restoration before API rollback for %s", async scope => {
  const fixture = setup("development-test", scope);
  expect(catalogApiRelease({ ...fixture.manifest, migration: { versions: [24] } })).toBeNull();
  fixture.suppressed.add("MIGRATE");
  const first = fixture.open();
  const partial = await install(first.coordinator);
  expect(partial).toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "API_MIGRATION_UNVERIFIED" });
  expect(fixture.calls).toEqual(["RECOVERY", "MIGRATE"]);
  expect(first.runtime.calls()).not.toContain("DISPATCH");
  first.store.close();

  fixture.suppressed.delete("MIGRATE");
  fixture.suppressed.add("RESTORE_SCHEMA");
  const second = fixture.open();
  expect(await second.coordinator.resumePending(valid)).toMatchObject([{ state: "VERIFIED_SUCCESS", id: partial.id }]);
  expect(second.runtime.calls().filter(call => call === "DISPATCH")).toEqual(["DISPATCH"]);
  expect(await second.coordinator.confirmRollback(partial.id!, "CATALOG_ROLLBACK_CONFIRMED", valid))
    .toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "SCHEMA_RESTORE_UNVERIFIED" });
  expect(fixture.calls).not.toContain("API_ROLLBACK");
  second.store.close();

  fixture.suppressed.delete("RESTORE_SCHEMA");
  const final = fixture.open();
  expect(await final.coordinator.resumePending(valid)).toMatchObject([{ state: "ROLLED_BACK", id: partial.id }]);
  expect(fixture.calls).toEqual(scope === "PAIRED"
    ? ["RECOVERY", "MIGRATE", "WEB", "WEB_ROLLBACK", "RESTORE_SCHEMA", "API_ROLLBACK"]
    : ["RECOVERY", "MIGRATE", "RESTORE_SCHEMA", "API_ROLLBACK"]);
});

it.each(["PAIRED", "API_ONLY"] as const)("fences post-checkpoint data before submitting a restore for %s", async scope => {
  const fixture = setup("development-test", scope);
  const first = fixture.open();
  const installed = await install(first.coordinator);
  expect(installed).toMatchObject({ state: "VERIFIED_SUCCESS" });
  fixture.addPostCheckpointWrite();
  expect(await first.coordinator.confirmRollback(installed.id!, "CATALOG_ROLLBACK_CONFIRMED", valid))
    .toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "SCHEMA_RESTORE_UNVERIFIED" });
  first.store.close();
  expect(await fixture.open().coordinator.resumePending(valid)).toMatchObject([{ reason: "SCHEMA_RESTORE_UNVERIFIED" }]);
  expect(fixture.calls).not.toContain("RESTORE_SCHEMA");
  expect(fixture.calls).not.toContain("API_ROLLBACK");
});
