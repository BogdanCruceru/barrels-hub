"use strict";

const { run, verifyCatalogCheckpoint, devtestConfiguration, devtestCustody } = require("./engine.cjs");
const { devtestArchiveCustody } = require("./archive.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { canonical, check, digest } = require("./local-files.cjs");
const { createSavedDevtestDriveCopy, createSyncedDevtestDriveCopy, createAssistedDevtestDriveCopy } = require("./drive-copy.cjs");

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{40}$/;
const hash = /^[a-f0-9]{64}$/;

/** Projection for archive recovery. Provider secrets never enter this record. */
async function readDevtestRecoveryConfiguration(acquireExisting, baseline) {
  const { approvedReleaseTarget } = releaseModule("release-operational-evidence");
  const { devtestNativeApiRequest } = releaseModule("api-railway-observation");
  const target = approvedReleaseTarget("development-test");
  check(target && [baseline?.apiDeploymentId, baseline?.webDeploymentId].every(value => uuid.test(value)) &&
    baseline.apiDeploymentId !== baseline.webDeploymentId && [baseline.apiSha, baseline.webSha].every(value => sha.test(value)),
  "LAB_RECOVERY_CONFIGURATION_UNVERIFIED");
  const fields = "id projectId environmentId serviceId meta";
  const data = await devtestNativeApiRequest(acquireExisting,
    "query DevTestRecoveryConfiguration($api:String!,$web:String!){api:deployment(id:$api){" + fields +
    "} web:deployment(id:$web){" + fields + "}}",
    { api: baseline.apiDeploymentId, web: baseline.webDeploymentId });
  function project(entry, serviceId, deploymentId, expectedSha, kind) {
    check(entry?.id === deploymentId && entry.projectId === target.projectId && entry.environmentId === target.environmentId &&
      entry.serviceId === serviceId && entry.meta?.commitHash === expectedSha, "LAB_RECOVERY_CONFIGURATION_UNVERIFIED");
    const manifest = entry.meta.serviceManifest;
    const health = manifest?.deploy?.healthcheckPath;
    return { deploymentId, sha: expectedSha, dockerfile: manifest?.build?.dockerfilePath,
      health: kind === "web" ? "WEB" : health === "/api/v1/health/ready" ? "READINESS" :
        health === "/api/v1/health/live" ? "LIVENESS" : null };
  }
  return devtestConfiguration({ projectId: target.projectId, environmentId: target.environmentId,
    supabaseProjectId: target.supabaseProjectId, storageBucket: "barrels-hub-attachments", custody: devtestCustody,
    api: project(data.api, target.apiServiceId, baseline.apiDeploymentId, baseline.apiSha, "api"),
    web: project(data.web, target.webServiceId, baseline.webDeploymentId, baseline.webSha, "web") });
}

/** Run only during authorized provisioning, before the writer cut. Reuses DPAPI afterwards. */
async function prepareDevtestArchiveCustody(signal) {
  const { createWindowsDevtestRecoveryArchiveVault } = releaseModule("windows-credential-vault");
  const { requestWindowsDevtestArchivePassword } = releaseModule("windows-devtest-prompt");
  await devtestArchiveCustody(createWindowsDevtestRecoveryArchiveVault(), () => requestWindowsDevtestArchivePassword(signal));
  return { status: "SAVED", targetId: "development-test" };
}

/** A checkpoint-only qualification can use the same engine without a deployable offer. */
async function qualifyDevtestBackup({ id, approvalDigest, baseline, drive, writerFenceId, verifyWriters, configurationHash }) {
  check(hash.test(approvalDigest) && hash.test(configurationHash) && uuid.test(writerFenceId) &&
    typeof verifyWriters === "function", "LAB_DEVTEST_BACKUP_QUALIFICATION_REQUIRED");
  check(await verifyWriters(writerFenceId) === writerFenceId, "LAB_WRITER_GUARD_INVALIDATED");
  const { createWindowsDevtestRecoveryArchiveVault, createWindowsDevtestProjectCredentialVault } = releaseModule("windows-credential-vault");
  const { devtestNativeApiRequest } = releaseModule("api-railway-observation");
  const { approvedReleaseTarget } = releaseModule("release-operational-evidence");
  const target = approvedReleaseTarget("development-test");
  const projectVault = createWindowsDevtestProjectCredentialVault();
  const acquireExisting = async () => {
    const saved = await projectVault.load();
    check(saved, "LAB_DEVTEST_PROJECT_TOKEN_REQUIRED");
    return saved;
  };
  const readRecoveryConfiguration = () => readDevtestRecoveryConfiguration(acquireExisting, baseline);
  check(digest(await readRecoveryConfiguration()) === configurationHash, "LAB_RECOVERY_CONFIGURATION_DRIFT");
  const confirmation = await devtestArchiveCustody(createWindowsDevtestRecoveryArchiveVault());
  const assisted = createAssistedDevtestDriveCopy(drive);
  const scope = { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.apiServiceId };
  const profile = await devtestNativeApiRequest(acquireExisting,
    "query DevTestBackupCustody($projectId:String!,$environmentId:String!,$serviceId:String!){" +
    "serviceInstance(serviceId:$serviceId,environmentId:$environmentId){serviceId environmentId} " +
    "variables(projectId:$projectId,environmentId:$environmentId,serviceId:$serviceId)}", scope);
  const values = profile.variables;
  check(profile.serviceInstance?.serviceId === scope.serviceId && profile.serviceInstance.environmentId === scope.environmentId &&
    typeof values?.DATABASE_URL === "string" && values.SUPABASE_STORAGE_S3_ENDPOINT ===
      "https://" + target.supabaseProjectId + ".storage.supabase.co/storage/v1/s3", "LAB_DEVTEST_BACKUP_CUSTODY");
  const source = { writerFenceId, verifyWriters, databaseUrl: values.DATABASE_URL,
    caFile: "C:/Backups/BarrelHub/Development-Test/Certificates/prod-ca-2021.crt",
    s3: { project: target.supabaseProjectId, region: values.SUPABASE_STORAGE_S3_REGION, credentials: {
      accessKeyId: values.SUPABASE_STORAGE_S3_ACCESS_KEY_ID, secretAccessKey: values.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY,
    } } };
  return run({ id, profile: "development-test", version: 23, purpose: "protected", releaseDigest: approvalDigest },
    confirmation, null, null, { drive: assisted, inspectConfiguration: async () => digest(await readRecoveryConfiguration()),
      configurationHash, readRecoveryConfiguration, devtestSource: source });
}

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
      configurationHash: phase.configurationHash, ...(devtestSource ? {
        devtestSource, readRecoveryConfiguration: devtestQualification.readRecoveryConfiguration,
      } : {}) };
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

module.exports = { createCatalogRecovery, readDevtestRecoveryConfiguration, prepareDevtestArchiveCustody, qualifyDevtestBackup };
