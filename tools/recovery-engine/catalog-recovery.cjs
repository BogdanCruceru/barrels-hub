"use strict";

const { run, verifyCatalogCheckpoint } = require("./engine.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { canonical, check } = require("./local-files.cjs");
const { createSavedDevtestDriveCopy, createSyncedDevtestDriveCopy, createAssistedDevtestDriveCopy } = require("./drive-copy.cjs");

/** Bridges a claimed catalog phase to the existing protected Recovery Engine. */
function createCatalogRecovery({ manifest, drive, inspectConfiguration, custody, devtestQualification }) {
  const { isReleaseManifest, releaseDigest } = releaseModule("release-manifest");
  check(isReleaseManifest(manifest) && manifest.baseline.schema.origin === "LEGACY", "LAB_RELEASE_MANIFEST");
  const approved = structuredClone(manifest);
  const manifestDigest = releaseDigest(approved);
  const profile = profileFor(approved.targetId);
  const evidence = new WeakSet();
  async function recoveryDrive() {
    if (devtestQualification) {
      const connectedDrive = devtestQualification.drive;
      return connectedDrive.handoffDirectory ? createAssistedDevtestDriveCopy(connectedDrive) :
        createSyncedDevtestDriveCopy(connectedDrive);
    }
    if (drive) return drive;
    check(approved.targetId === "development-test", "LAB_DRIVE_GRANT_REQUIRED");
    const { createWindowsDevtestDriveRecoveryVault } = releaseModule("windows-credential-vault");
    return createSavedDevtestDriveCopy({ vault: createWindowsDevtestDriveRecoveryVault() });
  }
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  function verifyPhase(phase) {
    check(phase?.step === "RECOVERY" && phase.targetId === profile.id && phase.manifestDigest === manifestDigest &&
      canonical(phase.revision) === canonical(approved.baseline) && /^[a-f0-9]{64}$/.test(phase.configurationHash) &&
      uuid.test(phase.operationId) && uuid.test(phase.claimId), "LAB_RELEASE_EVIDENCE_BINDING");
  }
  function input(phase) {
    return { id: "cat_" + phase.claimId.replaceAll("-", "").slice(0, 26), profile: profile.id,
      version: approved.baseline.schema.version, purpose: "protected", releaseDigest: manifestDigest };
  }
  async function options(phase) {
    const source = devtestQualification?.source;
    const devtestSource = source && { ...source, verifyWriters: expected => source.verifyWriters(Object.freeze({
      operationId: phase.operationId, claimId: phase.claimId, targetId: phase.targetId,
      manifestDigest, configurationHash: phase.configurationHash, writerFenceId: expected,
    })) };
    return { drive: await recoveryDrive(), inspectConfiguration: () => inspectConfiguration(profile.id),
      configurationHash: phase.configurationHash, ...(devtestSource ? { devtestSource } : {}) };
  }
  async function recover(phase, verifyOnly) {
    verifyPhase(phase);
    const report = await run(input(phase), await custody(profile.id), null, approved,
      { ...await options(phase), verifyOnly });
    check(report.status === "PASS" && report.mode === "SYNTHETIC_RECOVERY_LAB" &&
        report.configurationHash === phase.configurationHash && report.restore?.isolation === "DOCKER_INTERNAL" &&
        report.restore.driveIndependentDownload === "VERIFIED" && report.restore.privateStorage === true &&
        report.independentCopy?.sha256 === report.archiveSha256 && /^[a-f0-9]{64}$/.test(report.restore.inventorySha256) &&
        uuid.test(report.writerFenceId),
    report.checks.find(item => item.status !== "PASS")?.code ?? "LAB_CATALOG_RESTORE_UNVERIFIED");
    const observation = Object.freeze({ ...phase, evidence: Object.freeze({
      archiveSha256: report.archiveSha256, downloadSha256: report.independentCopy.sha256,
      checkpointDataDigest: report.restore.inventorySha256, writerFenceId: report.writerFenceId, restored: true,
    }) });
    evidence.add(observation);
    return observation;
  }
  if (devtestQualification) {
    check(!drive && approved.targetId === "development-test" && approved.baseline.schema.version === 23 &&
      uuid.test(devtestQualification.source?.writerFenceId) && typeof devtestQualification.source?.verifyWriters === "function",
      "LAB_DEVTEST_BACKUP_QUALIFICATION_REQUIRED");
    // Hosted capture is deliberately exposed only as a qualification call.
    // The deploy coordinator cannot consume the report as a trusted phase observation.
    return Object.freeze({
      async qualify(phase, verifyOnly = false) {
        verifyPhase(phase);
        return run(input(phase), await custody(profile.id), null, approved, { ...await options(phase), verifyOnly });
      },
    });
  }
  return {
    async submit(phase, valid) {
      if (valid()) return recover(phase, false);
      return null;
    },
    observe: phase => recover(phase, true),
    async revalidateWriters(phase, writerFenceId) {
      verifyPhase(phase);
      if (!uuid.test(writerFenceId)) return false;
      return verifyCatalogCheckpoint(input(phase), await options(phase), writerFenceId);
    },
    trusted: observation => !!observation && typeof observation === "object" && evidence.has(observation),
  };
}

module.exports = { createCatalogRecovery };
