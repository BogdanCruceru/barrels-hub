import { ApiExecutionCoordinator } from "./api-execution-coordinator";
import type { ApiRuntime } from "./api-maintenance-runtime";
import { catalogDeploymentStep, type ApiOperation, type ApiReleaseJournal, type CatalogStep, type CatalogStepReceipt } from "./api-release-journal";
import { apiDigest, apiUuid } from "./api-release-profile";
import { catalogApiRelease, type CatalogApiRelease } from "./catalog-api-release";
import { releaseDigest, type Revision } from "./release-manifest";
import { schemaMatches } from "./release-operational-evidence";
import { createDevtestCatalogApiTransport, isTrustedDevtestCatalogVerification } from "./api-native-pilot-runtime";
import { isTrustedPairedCompatibility, type PairedObservation } from "./github-compatibility-evidence";

type Phase = Readonly<{
  operationId: string; claimId: string; step: CatalogStep; targetId: string; manifestDigest: string;
  configurationHash: string; expectedBefore: Revision; revision: Revision; checkpointReceipt?: string;
  checkpointDataDigest?: string; checkpointWriterFenceId?: string;
}>;
type RestoreAdmission = Readonly<{
  operationId: string; claimId: string; targetId: string; manifestDigest: string; configurationHash: string;
  checkpointReceipt: string; observedDataDigest: string; writerFenceId: string;
  scope: "POSTGRES_AND_PRIVATE_STORAGE"; exclusive: true;
}>;
export type CatalogPhaseObservation = Phase & Readonly<{
  evidence: { archiveSha256: string; downloadSha256: string; checkpointDataDigest: string; writerFenceId: string; restored: true } |
    { deploymentId: string; authenticated: true } |
    { schemaObservation: Parameters<typeof schemaMatches>[0]; writerFenceId: string; checkpointReceipt: string; restoredDataDigest?: string };
}>;
export type CatalogReleaseTransport = Readonly<{
  /** A restore submits only under the same exclusive writer fence assessed below. */
  submit(phase: Phase, valid: () => boolean, restoreAdmission?: RestoreAdmission,
    recordDeployment?: (deploymentId: string) => void): Promise<CatalogPhaseObservation | null | void>;
  assessRestore?(phase: Phase): Promise<RestoreAdmission | null>;
  revalidateWriters?(phase: Phase, writerFenceId: string): Promise<boolean>;
  observe(phase: Phase, deploymentId?: string, restoreFenceId?: string): Promise<CatalogPhaseObservation | null>;
  trusted(observation: unknown): boolean;
}>;

/** Reuses the existing API operation. The same journal fences the additional phases. */
export class CatalogReleaseCoordinator {
  private readonly api: ApiExecutionCoordinator;
  private readonly offer: CatalogApiRelease;

  /** The operational reader cannot submit, create a claim, or open the journal. */
  static async reviewDevtest(offer: CatalogApiRelease, acquireExisting: () => Promise<string>,
    collectCompatibility?: () => Promise<PairedObservation | null>,
    readExistingAccess?: () => { token: string; userId: string } | null,
    valid: () => boolean = () => true) {
    const transport = createDevtestCatalogApiTransport(offer, acquireExisting);
    const [observed, compatibility] = await Promise.all([transport.observe(), collectCompatibility?.()]);
    const verified = !!compatibility && isTrustedPairedCompatibility(compatibility) &&
      compatibility.status === "VERIFIED" && compatibility.manifestDigest === offer.manifestDigest;
    const stops = ["API_OPERATIONAL_TRANSPORT_REQUIRED", ...(verified ? [] : ["API_COMPATIBILITY_REQUIRED"]), "API_WRITER_FENCE_UNVERIFIED",
      "API_OPERATIONAL_RECOVERY_REQUIRED", ...(offer.protectedMigration ? ["API_MIGRATION_TRANSPORT_REQUIRED"] : [])];
    if (!observed || observed.api.sha !== offer.baseline || observed.web.sha !== offer.web)
      stops.push("API_BASELINE_UNVERIFIED");
    if (observed && (!observed.stagedEmpty || !observed.singleReplica || !observed.lifecycle.sameBuilder ||
        !Object.values(observed.saved).every(Boolean) || !Object.values(observed.running).every(Boolean)))
      stops.push("API_NATIVE_CONFIGURATION_REQUIRED");
    if (observed && !observed.rollbackAvailable) stops.push("API_ROLLBACK_REQUIRED");
    const candidateRunning = observed?.api.sha === offer.candidate && offer.installOrder.length === 2;
    const access = candidateRunning ? readExistingAccess?.() : null;
    const phase = observed?.web.sha === offer.manifest.candidate.webSha ? "FINAL" : "INTERMEDIATE";
    const proof = observed && candidateRunning && access ? await transport.verifyCandidate({
      apiDeploymentId: observed.api.id, webDeploymentId: observed.web.id, phase, access,
    }, valid) : null;
    const verification = isTrustedDevtestCatalogVerification(proof) ? proof : null;
    if (candidateRunning && !verification)
      stops.push(access ? "API_CANDIDATE_VERIFICATION_UNPROVEN" : "API_VERIFICATION_BEARER_UNAVAILABLE");
    return { observed, stops, verification, compatibility: verified ? compatibility : {
      status: "BLOCKED", reason: compatibility?.reason ?? "PAIRED_EVIDENCE_UNAVAILABLE",
    }, ready: false as const, authorizedToDeploy: false as const };
  }

  constructor(private readonly journal: ApiReleaseJournal, runtime: ApiRuntime, offer: CatalogApiRelease,
    private readonly transport: CatalogReleaseTransport, private readonly recovery: CatalogReleaseTransport,
    private readonly current: () => Promise<boolean>) {
    const binding = catalogApiRelease(offer.manifest);
    if (!binding || binding.manifestDigest !== offer.manifestDigest ||
        (binding.installOrder.length !== 2 && !binding.protectedMigration)) throw Error("COMPOSITE_CATALOG_MANIFEST_REQUIRED");
    this.offer = binding;
    this.api = new ApiExecutionCoordinator(journal, runtime, binding,
      (operation, valid) => this.advance(operation, "MIGRATE", valid),
      operation => this.checkpointWritersStillFenced(operation),
      binding.targetId === "development-test" ? async (operation, valid) =>
        valid() && await this.current() && await this.advance(operation, "RECOVERY", valid) : undefined);
  }
  private operation(id: string) {
    const operation = this.journal.inspect(id);
    return (operation?.paired || operation?.protectedMigration) && operation.targetId === this.offer.targetId &&
      operation.manifestDigest === this.offer.manifestDigest ? operation : null;
  }
  async prepare(valid: () => boolean) {
    if (!valid() || !await this.current()) return { state: "BLOCKED" as const, reason: "CATALOG_CHANGED" };
    return this.api.prepare(valid);
  }
  async confirm(challenge: string, acceptance: string, valid: () => boolean) {
    if (!valid() || !await this.current()) throw Error("CATALOG_CHANGED");
    const operation = await this.api.confirm(challenge, acceptance, valid);
    if (!await this.current()) return { state: "BLOCKED" as const, reason: "CATALOG_CHANGED", id: operation.id };
    return this.resume(operation.id, valid);
  }
  private phase(operation: ApiOperation, row: CatalogStepReceipt): Phase {
    const { baseline, candidate } = this.offer.manifest;
    const intermediate: Revision = { ...baseline, apiSha: candidate.apiSha, schema: candidate.schema };
    const schemaRestored: Revision = { ...intermediate, schema: baseline.schema };
    const revision = row.step === "WEB" ? candidate : row.step === "WEB_ROLLBACK" ? intermediate :
      row.step === "MIGRATE" ? { ...baseline, schema: candidate.schema } :
      row.step === "RESTORE_SCHEMA" ? schemaRestored : baseline;
    const expectedBefore = row.step === "WEB_ROLLBACK" ? candidate :
      row.step === "WEB" || row.step === "RESTORE_SCHEMA" ? intermediate :
      row.step === "API_ROLLBACK" ? schemaRestored : baseline;
    const checkpoint = row.step === "MIGRATE" || row.step === "RESTORE_SCHEMA"
      ? this.journal.catalogSteps(operation.id).find(item => item.step === "RECOVERY") : null;
    return { operationId: operation.id, claimId: row.claimId, step: row.step, targetId: this.offer.targetId,
      manifestDigest: this.offer.manifestDigest, configurationHash: operation.baseline.configurationHash, expectedBefore, revision,
      ...(checkpoint?.receiptHash ? { checkpointReceipt: checkpoint.receiptHash, checkpointDataDigest: checkpoint.checkpointDataDigest,
        checkpointWriterFenceId: checkpoint.writerFenceId } : {}) };
  }
  private async checkpointWritersStillFenced(operation: ApiOperation) {
    const checkpoint = this.journal.catalogSteps(operation.id).find(row => row.step === "RECOVERY");
    if (!checkpoint?.receiptHash || !apiUuid(checkpoint.writerFenceId) || !this.recovery.revalidateWriters) return false;
    try {
      return await this.recovery.revalidateWriters(this.phase(operation, checkpoint), checkpoint.writerFenceId) === true;
    } catch { return false; }
  }
  private async advance(operation: ApiOperation, step: CatalogStep, valid: () => boolean) {
    const existing = this.journal.catalogSteps(operation.id).find(row => row.step === step);
    if (existing?.receiptHash) return true;
    if (!valid() || (step === "MIGRATE" && !existing && !await this.checkpointWritersStillFenced(operation))) return false;
    if (!valid()) return false;
    const fresh = existing ? null : this.journal.claimCatalogStep(operation.id, step);
    const row = existing ?? fresh;
    if (!row) return false;
    const phase = this.phase(operation, row);
    const transport = step === "RECOVERY" ? this.recovery : this.transport;
    let submitted: CatalogPhaseObservation | null | void = undefined;
    try {
      if (fresh && valid()) {
        const admission = step === "RESTORE_SCHEMA" ? await transport.assessRestore?.(phase) : undefined;
        if (step === "RESTORE_SCHEMA" && (!admission || !transport.trusted(admission) ||
            admission.operationId !== phase.operationId || admission.claimId !== phase.claimId ||
            admission.targetId !== phase.targetId || admission.manifestDigest !== phase.manifestDigest ||
            admission.configurationHash !== phase.configurationHash || admission.checkpointReceipt !== phase.checkpointReceipt ||
            admission.scope !== "POSTGRES_AND_PRIVATE_STORAGE" || admission.exclusive !== true || !apiUuid(admission.writerFenceId) ||
            !apiDigest(phase.checkpointDataDigest) || admission.observedDataDigest !== phase.checkpointDataDigest)) return false;
        if (admission && valid()) this.journal.recordCatalogRestoreFence(operation.id, row.claimId, admission.writerFenceId);
        if (valid()) submitted = await transport.submit(phase, valid, admission ?? undefined,
          catalogDeploymentStep(step)
            ? deploymentId => this.journal.recordCatalogDeployment(operation.id, step, row.claimId, deploymentId)
            : undefined);
      }
    } catch { /* An uncertain send permits only exact readback. */ }
    try {
      const recorded = this.journal.catalogSteps(operation.id).find(item => item.claimId === row.claimId);
      if (!recorded || (catalogDeploymentStep(step) && !recorded.providerDeploymentId) ||
          (step === "RESTORE_SCHEMA" && !recorded.writerFenceId)) return false;
      const observed = submitted ?? await transport.observe(phase, recorded.providerDeploymentId,
        step === "RESTORE_SCHEMA" ? recorded.writerFenceId : undefined);
      if (!valid() || !observed || !transport.trusted(observed)) return false;
      const { evidence, ...binding } = observed;
      if (releaseDigest(binding) !== releaseDigest(phase)) return false;
      const verified = step === "RECOVERY" ? "archiveSha256" in evidence && apiDigest(evidence.archiveSha256) &&
          evidence.archiveSha256 === evidence.downloadSha256 && apiDigest(evidence.checkpointDataDigest) && apiUuid(evidence.writerFenceId) &&
          evidence.restored === true :
        step === "MIGRATE" || step === "RESTORE_SCHEMA" ?
          "schemaObservation" in evidence && apiUuid(evidence.writerFenceId) && apiDigest(phase.checkpointReceipt) &&
          evidence.checkpointReceipt === phase.checkpointReceipt && schemaMatches(evidence.schemaObservation, phase.revision.schema) &&
          (step === "MIGRATE" ? evidence.writerFenceId === phase.checkpointWriterFenceId :
            evidence.writerFenceId === recorded.writerFenceId && apiDigest(phase.checkpointDataDigest) &&
              evidence.restoredDataDigest === phase.checkpointDataDigest) :
          "deploymentId" in evidence && evidence.deploymentId === recorded.providerDeploymentId && evidence.authenticated === true;
      if (!verified) return false;
      this.journal.verifyCatalogStep(operation.id, step, row.claimId, releaseDigest(observed),
        step === "RECOVERY" && "checkpointDataDigest" in evidence ?
          { dataDigest: evidence.checkpointDataDigest, writerFenceId: evidence.writerFenceId } : undefined);
      return true;
    } catch { return false; }
  }
  private result(id: string, state: string, reason: string) {
    return { id, targetId: this.offer.targetId, state, reason, simulated: true, authorizedToDeploy: false };
  }
  async resume(id: string, valid: () => boolean) {
    const operation = this.operation(id);
    if (!operation || !valid()) return this.result(id, "BLOCKED", "CATALOG_OPERATION_UNAVAILABLE");
    if (!this.journal.supportsCatalogStepClaims()) return this.result(id, "RECONCILIATION_REQUIRED", "CATALOG_JOURNAL_INCOMPATIBLE");
    const rows = this.journal.catalogSteps(id);
    if (rows.some(row => row.step === "WEB_ROLLBACK" || row.step === "RESTORE_SCHEMA")) return this.rollback(operation, valid);
    if (!(await this.current())) return this.result(id, "BLOCKED", "CATALOG_CHANGED");
    if (this.offer.targetId !== "development-test") {
      if (!await this.advance(operation, "RECOVERY", valid)) return this.result(id, "RECONCILIATION_REQUIRED", "RECOVERY_UNVERIFIED");
    } else {
      const checkpoint = rows.find(row => row.step === "RECOVERY");
      if (checkpoint && !operation.steps.length && (!checkpoint.receiptHash || !await this.checkpointWritersStillFenced(operation)))
        return this.result(id, "RECONCILIATION_REQUIRED", "RECOVERY_UNVERIFIED");
    }
    if (operation.status !== "VERIFIED_SUCCESS") {
      const result = await this.api.resumeCatalog(id, valid);
      if (result.state !== "VERIFIED_SUCCESS") return this.result(id, result.state, result.reason);
    }
    if (!await this.current()) return this.result(id, "BLOCKED", "CATALOG_CHANGED");
    if (operation.paired) {
      const web = this.journal.catalogSteps(id).find(row => row.step === "WEB");
      if (!web && !await this.checkpointWritersStillFenced(operation))
        return this.result(id, "RECONCILIATION_REQUIRED", "CHECKPOINT_WRITER_FENCE_LOST");
      if (!await this.advance(operation, "WEB", valid)) return this.result(id, "RECONCILIATION_REQUIRED", "WEB_UNVERIFIED");
    }
    return this.result(id, "VERIFIED_SUCCESS", "CATALOG_RELEASE_VERIFIED");
  }
  async resumePending(valid: () => boolean) {
    const results = [];
    for (const candidate of this.journal.list()) {
      if (!valid()) break;
      if (!this.operation(candidate.id)) continue;
      const phases = this.journal.catalogSteps(candidate.id);
      if (phases.some(phase => phase.step === "API_ROLLBACK" && phase.receiptHash)) continue;
      if (!candidate.paired && candidate.status === "VERIFIED_SUCCESS" &&
          !phases.some(phase => phase.step === "RESTORE_SCHEMA")) continue;
      if (phases.some(phase => phase.step === "WEB" && phase.receiptHash) &&
          !phases.some(phase => phase.step === "WEB_ROLLBACK")) continue;
      results.push(await this.resume(candidate.id, valid));
    }
    return results;
  }
  async confirmRollback(id: string, acceptance: string, valid: () => boolean) {
    const operation = this.operation(id);
    if (!operation || !valid() || acceptance !== "CATALOG_ROLLBACK_CONFIRMED")
      return this.result(id, "BLOCKED", "CATALOG_ROLLBACK_CONFIRMATION_REQUIRED");
    if (!this.journal.supportsCatalogStepClaims()) return this.result(id, "RECONCILIATION_REQUIRED", "CATALOG_JOURNAL_INCOMPATIBLE");
    if (operation.status !== "VERIFIED_SUCCESS" ||
        operation.paired && !this.journal.catalogSteps(id).some(row => row.step === "WEB" && row.receiptHash))
      return this.result(id, "RECONCILIATION_REQUIRED", "CATALOG_INSTALL_UNVERIFIED");
    return this.rollback(operation, valid);
  }
  private async rollback(operation: ApiOperation, valid: () => boolean) {
    if (operation.paired && !await this.advance(operation, "WEB_ROLLBACK", valid))
      return this.result(operation.id, "RECONCILIATION_REQUIRED", "WEB_ROLLBACK_UNVERIFIED");
    if (operation.protectedMigration) {
      if (!await this.advance(operation, "RESTORE_SCHEMA", valid))
        return this.result(operation.id, "RECONCILIATION_REQUIRED", "SCHEMA_RESTORE_UNVERIFIED");
      const rows = this.journal.catalogSteps(operation.id);
      if (!rows.some(row => row.step === "API_ROLLBACK")) {
        const restored = rows.find(row => row.step === "RESTORE_SCHEMA");
        const fenced = restored && apiUuid(restored.writerFenceId) && this.transport.revalidateWriters &&
          await this.transport.revalidateWriters(this.phase(operation, restored), restored.writerFenceId).catch(() => false);
        if (!fenced) return this.result(operation.id, "RECONCILIATION_REQUIRED", "RESTORE_WRITER_FENCE_LOST");
      }
    }
    if (!await this.advance(operation, "API_ROLLBACK", valid))
      return this.result(operation.id, "RECONCILIATION_REQUIRED", "API_ROLLBACK_UNVERIFIED");
    return this.result(operation.id, "ROLLED_BACK", "CATALOG_ROLLBACK_VERIFIED");
  }
}
