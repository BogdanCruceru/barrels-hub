"use strict";

const { run } = require("./engine.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { canonical, check } = require("./local-files.cjs");
const { createSavedDevtestDriveCopy } = require("./drive-copy.cjs");

/** Bridges a claimed catalog phase to the existing protected Recovery Engine. */
function createCatalogRecovery({ manifest, drive, inspectConfiguration, custody }) {
  const { isReleaseManifest, releaseDigest } = releaseModule("release-manifest");
  check(isReleaseManifest(manifest) && manifest.baseline.schema.origin === "LEGACY", "LAB_RELEASE_MANIFEST");
  const approved = structuredClone(manifest);
  const manifestDigest = releaseDigest(approved);
  const profile = profileFor(approved.targetId);
  const evidence = new WeakSet();
  async function recoveryDrive() {
    if (drive) return drive;
    check(approved.targetId === "development-test", "LAB_DRIVE_GRANT_REQUIRED");
    const { createWindowsDevtestDriveRecoveryVault } = releaseModule("windows-credential-vault");
    return createSavedDevtestDriveCopy({ vault: createWindowsDevtestDriveRecoveryVault() });
  }
  async function recover(phase, verifyOnly) {
    check(phase?.step === "RECOVERY" && phase.targetId === profile.id && phase.manifestDigest === manifestDigest &&
      canonical(phase.revision) === canonical(approved.baseline) && /^[a-f0-9]{64}$/.test(phase.configurationHash) &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(phase.claimId), "LAB_RELEASE_EVIDENCE_BINDING");
    const id = "cat_" + phase.claimId.replaceAll("-", "").slice(0, 26);
    const configuration = () => inspectConfiguration(profile.id);
    const report = await run({ id, profile: profile.id, version: approved.baseline.schema.version,
      purpose: "protected", releaseDigest: manifestDigest }, await custody(profile.id), null, approved,
    { drive: await recoveryDrive(), verifyOnly, inspectConfiguration: configuration, configurationHash: phase.configurationHash });
    check(report.status === "PASS" && report.mode === "SYNTHETIC_RECOVERY_LAB" &&
        report.configurationHash === phase.configurationHash && report.restore?.isolation === "DOCKER_INTERNAL" &&
        report.restore.driveIndependentDownload === "VERIFIED" && report.restore.privateStorage === true &&
        report.independentCopy?.sha256 === report.archiveSha256 && /^[a-f0-9]{64}$/.test(report.restore.inventorySha256),
    report.checks.find(item => item.status !== "PASS")?.code ?? "LAB_CATALOG_RESTORE_UNVERIFIED");
    const observation = Object.freeze({ ...phase, evidence: Object.freeze({
      archiveSha256: report.archiveSha256, downloadSha256: report.independentCopy.sha256,
      checkpointDataDigest: report.restore.inventorySha256, restored: true,
    }) });
    evidence.add(observation);
    return observation;
  }
  return {
    async submit(phase, valid) {
      if (valid()) return recover(phase, false);
      return null;
    },
    observe: phase => recover(phase, true),
    trusted: observation => !!observation && typeof observation === "object" && evidence.has(observation),
  };
}

module.exports = { createCatalogRecovery };
