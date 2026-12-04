"use strict";

const fs = require("node:fs");
const path = require("node:path");
const R = require("./lab.cjs");
const pg = require("./pg-storage.cjs");
const { registerCapture, assertCapture } = require("./trust.cjs");
const archive = require("./archive.cjs");
const { schemaVerifiers, schemaSource } = require("./schema-verifiers.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { canonical, check, digest, fileProof, publish, readyId, readJson, regular, safeDirectory, pinDirectory, writeJson } = require("./local-files.cjs");

const stages = ["capture", "seal", "copy", "restore"];
const interruptions = ["after-capture", "after-seal", "before-seal-receipt", "before-restore"];
const allowedInputs = ["id", "profile", "version", "purpose", "releaseDigest"];
const memberName = /^(?:database\.dump|object-[0-9]{6}\.bin)$/;
const hex = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
class Uncertain extends Error {}

// The operator can describe exactly how to reconnect to the recovered instance.
// Free-form config and secret values never enter the checkpoint.
const devtestCustody = Object.freeze({
  postgres: "RAILWAY_DATABASE_URL",
  storage: "RAILWAY_SUPABASE_STORAGE_S3_CREDENTIALS",
  application: "WINDOWS_DPAPI_DEVTEST_APP_LOGIN",
  railway: "WINDOWS_DPAPI_DEVTEST_PROJECT_TOKEN",
  archive: "WINDOWS_DPAPI_DEVTEST_RECOVERY_ARCHIVE",
});
function devtestConfiguration(value) {
  function shape(v, keys) {
    return v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join(",") === keys;
  }
  function service(v, api) {
    return shape(v, "deploymentId,dockerfile,health,sha") && uuid.test(v.deploymentId) &&
      typeof v.sha === "string" && /^[a-f0-9]{40}$/.test(v.sha) &&
      v.dockerfile === (api ? "Dockerfile.api" : "Dockerfile.web") && (api ? ["LIVENESS", "READINESS"].includes(v.health) : v.health === "WEB");
  }
  check(shape(value, "api,custody,environmentId,projectId,storageBucket,supabaseProjectId,web") &&
    value.projectId === "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941" &&
    value.environmentId === "d1e67287-4880-47c7-aae5-f98f48141298" &&
    value.supabaseProjectId === "ogjorcenpvkrknjvarve" && value.storageBucket === "barrels-hub-attachments" &&
    service(value.api, true) && service(value.web, false) && value.api.deploymentId !== value.web.deploymentId &&
    canonical(value.custody) === canonical(devtestCustody),
  "LAB_RECOVERY_CONFIGURATION_UNVERIFIED");
  return value;
}

function prepareOperation(input, lab, integration) {
  check(input && Object.keys(input).every(key => allowedInputs.includes(key)), "LAB_OPERATION_FIELDS");
  const id = readyId(input.id);
  check(!lab.historicalOperation(id), "LAB_HISTORICAL_CHECKPOINT_UNATTESTED");
  const profile = profileFor(input.profile);
  check([22, 23].includes(input.version), "LAB_SCHEMA_PROFILE");
  check(["protected", "periodic"].includes(input.purpose), "LAB_BACKUP_PURPOSE");
  const releaseDigest = input.releaseDigest ?? null;
  check(releaseDigest === null || input.purpose === "protected" && typeof releaseDigest === "string" && hex.test(releaseDigest),
    "LAB_RELEASE_BINDING");
  const operations = safeDirectory(path.join(R.root, "operations"), !integration?.verifyOnly);
  const directory = safeDirectory(path.join(operations, id), !integration?.verifyOnly);
  if (integration) check(input.purpose === "protected" && releaseDigest &&
    typeof integration.inspectConfiguration === "function" && hex.test(integration.configurationHash) &&
    typeof integration.drive?.folderId === "string" && /^[A-Za-z0-9_-]{10,160}$/.test(integration.drive.folderId),
    "LAB_RECOVERY_CONFIGURATION_UNVERIFIED");
  if (integration?.devtestSource) check(profile.id === "development-test" && input.version === 23 &&
    uuid.test(integration.devtestSource.writerFenceId) && typeof integration.devtestSource.verifyWriters === "function" &&
    typeof integration.readRecoveryConfiguration === "function",
    "LAB_DEVTEST_BACKUP_QUALIFICATION_REQUIRED");
  const descriptor = { format: 1, id, profile, origin: "LEGACY", version: input.version, purpose: input.purpose,
    releaseDigest, laboratory: lab.isolationDigest,
    ...(integration?.devtestSource ? { captureSource: "DEVTEST_HOSTED_SOURCE", writerFenceId: integration.devtestSource.writerFenceId } : {}),
    ...(integration ? { configurationHash: integration.configurationHash, driveFolder: integration.drive.folderId } : {}),
    ...(integration?.drive?.assisted ? { assistedDrive: true } : {}) };
  check(!descriptor.assistedDrive || !!descriptor.captureSource, "LAB_DEVTEST_BACKUP_QUALIFICATION_REQUIRED");
  const pin = pinDirectory(directory);
  const verifyDirectory = (targets = []) => { pin(); lab.privateFiles([directory, ...targets]); pin(); };
  verifyDirectory();
  return { ...descriptor, directory, operationDigest: digest(descriptor), descriptor, verifyDirectory };
}

function acquire(operation) {
  const lock = path.join(operation.directory, "running.lock");
  try { publish(lock, operation.operationDigest + "\n"); }
  catch (error) {
    if (error.code === "EEXIST") throw new Uncertain("LAB_OPERATION_LOCKED_OR_INTERRUPTED");
    throw error;
  }
  return () => { operation.verifyDirectory([lock]); fs.unlinkSync(lock); };
}
function writtenOperation(operation) {
  const file = path.join(operation.directory, "operation.json");
  if (!fs.existsSync(file)) writeJson(file, operation.descriptor);
  operation.verifyDirectory([file]);
  check(canonical(readJson(file)) === canonical(operation.descriptor), "LAB_OPERATION_IDENTITY_DRIFT");
}
function readReceipt(file, expected) {
  const { receiptDigest, ...body } = readJson(file);
  check(receiptDigest === digest(body) &&
    Object.keys(expected).every(key => body[key] === expected[key]) &&
    Number.isFinite(Date.parse(body.completedAt)) && Number.isSafeInteger(body.durationMs) && body.durationMs >= 0,
    "LAB_STAGE_RECEIPT_DRIFT");
  return { ...body, receiptDigest };
}

async function stage(operation, name, previous, work, verify, recover = null, beforeReceipt = () => {}) {
  const expected = { stage: name, operationDigest: operation.operationDigest, previous };
  const receiptFile = path.join(operation.directory, name + ".receipt.json");
  const intentFile = path.join(operation.directory, name + ".intent.json");
  const attempt = fs.existsSync(intentFile);
  operation.verifyDirectory([intentFile, receiptFile].filter(file => fs.existsSync(file)));
  if (attempt) check(canonical(readJson(intentFile)) === canonical(expected), "LAB_STAGE_INTENT_DRIFT");
  if (fs.existsSync(receiptFile)) {
    check(attempt, "LAB_STAGE_INTENT_MISSING");
    const receipt = readReceipt(receiptFile, expected);
    const actual = await verify(receipt.proof);
    check(canonical(receipt.proof) === canonical(actual), "LAB_STAGE_EFFECT_DRIFT");
    return receipt;
  }
  if (!attempt) writeJson(intentFile, expected);
  const start = Date.now();
  let proof;
  try {
    if (attempt && !recover) throw new Uncertain("LAB_STAGE_UNRECONCILED_" + name.toUpperCase());
    proof = await (attempt ? recover() : work());
  } catch (error) {
    if (error?.message === "LAB_CHECKPOINT_PAYLOAD_BOUND" || error?.message === "LAB_SUBPROCESS_OUTPUT_BOUND") throw error;
    throw new Uncertain(errorCode(error));
  }
  beforeReceipt();
  const body = { ...expected, completedAt: new Date().toISOString(), durationMs: Date.now() - start, reconciled: attempt, proof };
  const receipt = { ...body, receiptDigest: digest(body) };
  operation.verifyDirectory();
  writeJson(receiptFile, receipt);
  return receipt;
}

function verifyPayload(operation, proof) {
  const directory = safeDirectory(path.join(operation.directory, "payload"));
  archive.safeNames(Object.keys(proof.members));
  operation.verifyDirectory([directory, ...Object.keys(proof.members).map(name => path.join(directory, name))]);
  check(canonical(fs.readdirSync(directory).sort()) === canonical(Object.keys(proof.members).sort()),
    "LAB_CHECKPOINT_MEMBER_SET");
  let size = 0;
  for (const [member, expected] of Object.entries(proof.members)) {
    const bytes = regular(path.join(directory, member), archive.maxPayload);
    size += bytes.length;
    pg.ensurePayloadBound(size);
    check(canonical(fileProof(bytes)) === canonical(expected), "LAB_CHECKPOINT_MEMBER_HASH");
  }
  validateCheckpoint(operation, proof, readJson(path.join(directory, "checkpoint.json"), archive.maxPayload));
  return proof;
}

function validateCheckpoint(operation, proof, manifest) {
  check(manifest.format === 1 && manifest.environment === (operation.captureSource ?? "LABORATORY") && manifest.id === operation.id &&
    manifest.profile === operation.profile.id && manifest.purpose === operation.purpose &&
    manifest.releaseDigest === operation.releaseDigest && manifest.configurationHash === operation.configurationHash &&
    manifest.consistency === (operation.captureSource ? "DEVTEST_PROTECTED_CAPTURE" :
      proof.guard ? "LAB_SIMULATED_PROTECTED" : "OBSERVED_WINDOW") &&
    manifest.operationDigest === operation.operationDigest && digest(manifest) === proof.manifestDigest &&
    canonical(manifest.guard) === canonical(proof.guard) && canonical(manifest.source) === canonical({ origin: "LEGACY", version: operation.version }),
    "LAB_CHECKPOINT_IDENTITY");
  if (operation.captureSource) check(digest(devtestConfiguration(manifest.recoveryConfiguration)) === operation.configurationHash,
    "LAB_RECOVERY_CONFIGURATION_DRIFT");
  const { ["checkpoint.json"]: checkpoint, ...files } = proof.members;
  check(checkpoint && canonical(files) === canonical(manifest.files) &&
    canonical(Object.keys(files).sort()) === canonical(["database.dump", ...manifest.objects.map(item => item.file)].sort()),
    "LAB_CHECKPOINT_INVENTORY");
  pg.verifyStoragePlan(manifest);
  return manifest;
}

async function createPayload(lab, operation, verifiers, preflight, devtestSource, verifyExternalFence, recoveryConfiguration) {
  const directory = safeDirectory(path.join(operation.directory, "payload"), true);
  operation.verifyDirectory([directory]);
  const pin = pinDirectory(directory);
  check(fs.readdirSync(directory).length === 0, "LAB_CHECKPOINT_PAYLOAD_ALREADY_EXISTS");
  const members = Object.create(null);
  let length = 0;
  const save = (member, bytes) => {
    check(memberName.test(member) && !Object.hasOwn(members, member), "LAB_CHECKPOINT_MEMBER_NAME");
    length += bytes.length;
    pg.ensurePayloadBound(length);
    pin();
    publish(path.join(directory, member), bytes);
    members[member] = fileProof(bytes);
  };
  const capture = devtestSource
    ? await pg.captureDevtestCheckpoint({ ...devtestSource, lab, verifiers, save,
        verifyWriters: async () => { await verifyExternalFence(); return true; } })
    : await pg.capture(lab, operation, verifiers, preflight.guard, save);
  const manifest = { format: 1, operationDigest: operation.operationDigest, id: operation.id,
    profile: operation.profile.id, purpose: operation.purpose, source: { origin: "LEGACY", version: operation.version },
    releaseDigest: operation.releaseDigest, environment: operation.captureSource ?? "LABORATORY", guard: preflight.guard,
    consistency: devtestSource ? "DEVTEST_PROTECTED_CAPTURE" :
      preflight.guard ? "LAB_SIMULATED_PROTECTED" : "OBSERVED_WINDOW",
    ...(operation.configurationHash ? { configurationHash: operation.configurationHash } : {}),
    ...(recoveryConfiguration ? { recoveryConfiguration } : {}),
    ...capture, files: members };
  const bytes = Buffer.from(canonical(manifest) + "\n");
  pg.ensurePayloadBound(length + bytes.length);
  pin();
  publish(path.join(directory, "checkpoint.json"), bytes);
  return { guard: preflight.guard, manifestDigest: digest(manifest), payloadBytes: length + bytes.length,
    members: { ...members, "checkpoint.json": fileProof(bytes) } };
}

function errorCode(error) {
  if (error?.code === "ENOENT") return "LAB_ARTIFACT_MISSING";
  if (error?.code === "EEXIST") return "LAB_ARTIFACT_ALREADY_EXISTS";
  if (error?.code === "ENOSPC") return "LAB_LOCAL_CAPACITY";
  if (error?.code === "ENOBUFS") return "LAB_SUBPROCESS_OUTPUT_BOUND";
  const code = error?.message;
  return typeof code === "string" && /^(?:LAB_[A-Z0-9_]+|PARITY_[a-zA-Z0-9_]+|PUSH_CUTOVER_MARKER|S3_[A-Z_]+|OBJECT_(?:HASH|LENGTH)|RESTORED_OBJECT_[A-Z_]+|APPLICATION_SCHEMA_OR_RLS|FOREIGN_KEY_ORPHANS)$/.test(code)
    ? code : "LAB_INTERNAL_ERROR";
}

function report(status, checks, operation = null, details = {}) {
  return { mode: operation?.captureSource ? "DEVTEST_RECOVERY_QUALIFICATION_ONLY" : "SYNTHETIC_RECOVERY_LAB",
    result: status === "PASS" ? "CHECKS_PASSED" : "CHECKS_UNMET",
    status, authorizedToDeploy: false, execution: "NOT_EXECUTED", liveEligibility: "NOT_EVALUATED",
    ...(operation ? { operation: { id: operation.id, profile: operation.profile.id,
      schema: "LEGACY", version: operation.version, purpose: operation.purpose, digest: operation.operationDigest } } : {}),
    checks, ...details };
}

/** Recheck the protected capture authority and fence without re-running archive checks. */
async function verifyCatalogCheckpoint(input, integration, expectedFenceId) {
  const lab = R.open();
  const operation = prepareOperation(input, lab, { ...integration, verifyOnly: true });
  const captureFile = path.join(operation.directory, "capture.receipt.json");
  operation.verifyDirectory([captureFile]);
  const receipt = readReceipt(captureFile, {
    stage: "capture", operationDigest: operation.operationDigest, previous: operation.operationDigest,
  });
  check(receipt.proof.guard?.revision === expectedFenceId, "LAB_WRITER_GUARD_INVALIDATED");
  await assertCapture(lab, operation, receipt.proof.manifestDigest, receipt.proof);
  const configurationHash = await integration.inspectConfiguration();
  return configurationHash === operation.configurationHash;
}

async function run(input, confirmation, interrupt = null, evidenceManifest = null, integration = null) {
  const checks = [];
  let password, operation, release;
  let activeStage = "preflight";
  try {
    check(interrupt === null || interruptions.includes(interrupt), "LAB_INTERRUPTION_POINT");
    // Confirm before opening the lab or writing even an operation descriptor.
    password = archive.custody(confirmation);
    const lab = R.open();
    operation = prepareOperation(input, lab, integration);
    if (evidenceManifest) validateEvidenceBinding(operation, evidenceManifest);
    release = acquire(operation);
    // Evidence mode reads only effects from an existing operation.
    if (integration?.verifyOnly || evidenceManifest && !integration) check(stages.every(name => fs.existsSync(path.join(operation.directory, name + ".receipt.json"))),
      "LAB_EVIDENCE_REQUIRES_VERIFIED_RESTORE");
    writtenOperation(operation);
    archive.preflightCodec(lab);
    const verifiers = schemaVerifiers(R.root);
    const captureFile = path.join(operation.directory, "capture.receipt.json");
    const sealFile = path.join(operation.directory, "seal.receipt.json");
    const copyReady = fs.existsSync(path.join(operation.directory, "copy.receipt.json"));
    if (fs.existsSync(captureFile)) operation.verifyDirectory([captureFile]);
    const previousCapture = fs.existsSync(captureFile) ? readReceipt(captureFile, {
      stage: "capture", operationDigest: operation.operationDigest, previous: operation.operationDigest,
    }) : null;
    check(!copyReady || previousCapture && fs.existsSync(sealFile), "LAB_CHECKPOINT_RECEIPT_CHAIN_MISSING");
    const devtestSource = integration?.devtestSource;
    const verifyExternalFence = devtestSource && (async () => {
      const expected = operation.writerFenceId;
      check(await devtestSource.verifyWriters(expected) === expected &&
        (!previousCapture || previousCapture.proof.guard?.revision === expected), "LAB_WRITER_GUARD_INVALIDATED");
      return { revision: expected, scope: "DEVTEST_WRITER_FENCE" };
    });
    if (previousCapture && !devtestSource) await assertCapture(lab, operation, previousCapture.proof.manifestDigest, previousCapture.proof);
    const preflight = await pg.preflight(lab, operation, verifiers, previousCapture?.proof.guard ?? null, copyReady, verifyExternalFence);
    checks.push({ id: "preflight", status: "PASS", proof: preflight });
    const checkConfiguration = async () => {
      if (!integration) return;
      if (devtestSource) {
        const configuration = devtestConfiguration(await integration.readRecoveryConfiguration());
        check(digest(configuration) === operation.configurationHash, "LAB_RECOVERY_CONFIGURATION_DRIFT");
        return configuration;
      }
      check(await integration.inspectConfiguration() === operation.configurationHash, "LAB_RECOVERY_CONFIGURATION_DRIFT");
    };
    const guarded = async work => {
      check(lab.guardNetwork() === lab.networkId, "LAB_NETWORK_REPLACED");
      await checkConfiguration();
      const verify = verifyExternalFence ?? (() => pg.checkGuard(lab, operation, preflight.guard));
      await verify();
      const result = await work();
      await verify();
      await checkConfiguration();
      check(lab.guardNetwork() === lab.networkId, "LAB_NETWORK_REPLACED");
      return result;
    };
    const stop = point => {
      if (interrupt === point) throw new Uncertain("LAB_SIMULATED_INTERRUPTION_" + point.toUpperCase().replaceAll("-", "_"));
    };
    const completed = (receipt, reused) =>
      checks.push({ id: receipt.stage, status: "PASS", receiptDigest: receipt.receiptDigest, reused,
        reconciled: receipt.reconciled });

    activeStage = "capture";
    const captured = await stage(operation, "capture", operation.operationDigest,
      () => guarded(async () => {
        const configuration = devtestSource ? await checkConfiguration() : undefined;
        const proof = verifyPayload(operation, await createPayload(lab, operation, verifiers, preflight,
          devtestSource, verifyExternalFence, configuration));
        if (!devtestSource) await registerCapture(lab, operation, proof);
        return proof;
      }),
      proof => copyReady ? proof : verifyPayload(operation, proof));
    if (!copyReady) {
      completed(captured, !!previousCapture);
      stop("after-capture");
    }

    activeStage = "seal";
    const sealReused = fs.existsSync(sealFile);
    const inspectSeal = () => guarded(() => archive.inspectSealed(lab, operation, captured.proof.members, password));
    const sealed = await stage(operation, "seal", captured.receiptDigest,
      () => guarded(() => archive.seal(lab, operation, captured.proof.members, password)),
      proof => copyReady ? proof : inspectSeal(), inspectSeal,
      () => stop("before-seal-receipt"));
    if (!copyReady) {
      completed(sealed, sealReused);
      stop("after-seal");
    }

    activeStage = "copy";
    let decrypted, checkpoint;
    const open = copy => {
      operation.verifyDirectory([path.join(operation.directory, "independent", "restore.7z")]);
      decrypted = archive.openCopy(lab, operation, copy, captured.proof.members, password);
      checkpoint = validateCheckpoint(operation, captured.proof, JSON.parse(decrypted["checkpoint.json"].toString("utf8")));
      return copy;
    };
    const inspectCopy = () => guarded(async () => open(integration
      ? await archive.readDriveCopy(operation, sealed.proof, integration.drive)
      : archive.verifyCopy(operation, sealed.proof)));
    const copy = await stage(operation, "copy", sealed.receiptDigest,
      () => guarded(async () => open(integration
        ? await archive.readDriveCopy(operation, sealed.proof, integration.drive, true)
        : archive.copyIndependently(operation, sealed.proof))),
      () => guarded(async () => open(integration
        ? await archive.readDriveCopy(operation, sealed.proof, integration.drive)
        : archive.readIndependent(operation, sealed.proof))), inspectCopy);
    if (copyReady) {
      // Earlier artifacts are re-proven by the independent ciphertext and its embedded checkpoint.
      completed(captured, true);
      completed(sealed, true);
    }
    completed(copy, copyReady);

    activeStage = "restore";
    stop("before-restore");
    const restoreReused = fs.existsSync(path.join(operation.directory, "restore.receipt.json"));
    const verify = () => guarded(() => pg.verifyRestore(lab, operation, checkpoint, decrypted, verifiers, verifyExternalFence));
    const restored = await stage(operation, "restore", copy.receiptDigest,
      () => guarded(() => pg.restore(lab, operation, checkpoint, decrypted, verifiers, verifyExternalFence)), verify, verify);
    completed(restored, restoreReused);

    const facts = { checkpointDigest: captured.proof.manifestDigest, archiveSha256: sealed.proof.sha256,
      consistency: checkpoint.consistency, independentCopy: copy.proof,
      ...(integration ? { configurationHash: operation.configurationHash, writerFenceId: preflight.guard?.revision } : {}),
      restore: integration ? { ...restored.proof, driveIndependentDownload: copy.proof.driveDownload } : restored.proof,
      footprint: { payloadBytes: captured.proof.payloadBytes, databaseDumpBytes: checkpoint.files["database.dump"].bytes,
        databaseDataSqlBytes: checkpoint.databaseSqlBytes, storageObjectBytes: restored.proof.storageBytes,
        checkpointJsonBytes: captured.proof.members["checkpoint.json"].bytes, hostPeakRssKiB: process.resourceUsage().maxRSS } };
    if (evidenceManifest && !devtestSource) {
      const evidence = buildEvidence(operation, evidenceManifest, checkpoint, sealed, copy, restored);
      facts.evidenceImport = savePhase1Input(operation, evidenceManifest, evidence);
      if (facts.evidenceImport.status === "READY") facts.evidence = evidence;
    }
    return report("PASS", checks, operation, facts);
  } catch (error) {
    const status = error instanceof Uncertain ? "UNKNOWN" : "BLOCKED";
    const code = errorCode(error);
    const details = code === "LAB_WRITER_GUARD_INVALIDATED" ?
      { protectedCheckpoint: { eligibility: "INVALIDATED", retention: "HISTORICAL_ARTIFACTS_RETAINED" } } : {};
    return report(status, [...checks, { id: activeStage, status, code }], operation, details);
  } finally {
    password?.fill(0);
    if (release) { try { release(); } catch { /* Leave an unverifiable lock for manual reconciliation. */ } }
  }
}

function validateEvidenceBinding(operation, manifest) {
  const { isReleaseManifest, releaseDigest } = releaseModule("release-manifest");
  check(isReleaseManifest(manifest) && manifest.targetId === operation.profile.id &&
    manifest.baseline.schema.origin === "LEGACY" && manifest.baseline.schema.version === operation.version &&
    (manifest.recoveryProfile === operation.profile.protectedPolicy ||
      operation.configurationHash && manifest.recoveryProfile === "CODE_ROLLBACK_V1" && manifest.migration === null &&
      ["API_ONLY", "API_AND_WEB"].includes(manifest.updateClass)) && !!manifest.evidenceRefs.recovery &&
    operation.purpose === "protected" && operation.releaseDigest === releaseDigest(manifest), "LAB_RELEASE_EVIDENCE_BINDING");
}

function buildEvidence(operation, manifest, checkpoint, sealed, copy, restored) {
  const { releaseDigest } = releaseModule("release-manifest");
  const { isRecovery, recoveryConsistency, approvedReleaseTarget } = releaseModule("release-operational-evidence");
  const { repository, ref, sourceSha, targetId, baseline, candidate } = manifest;
  const binding = { manifestDigest: operation.releaseDigest, repository, ref, sourceSha, targetId, baseline, candidate };
  const archiveSha256 = sealed.proof.sha256;
  const normalInventory = {
    datasets: checkpoint.before.datasets.map(row => ({ id: row.dataset, sha256: row.sha256 })),
    objects: checkpoint.objects.map(row => ({ id: row.key, sha256: row.sha256, bytes: row.bytes })),
  };
  const { datasets, objects } = normalInventory;
  const { checkpointId, copyId } = copy.proof;
  const data = { environment: "LABORATORY", durationMs: restored.durationMs, archiveSha256,
    databaseDatasets: datasets.length, privateObjects: objects.length,
    inventory: {
      checkpoint: { id: checkpointId, archiveSha256, targetProfileId: targetId,
        scope: "POSTGRES_AND_PRIVATE_STORAGE", ...normalInventory },
      independentCopy: { id: copyId, checkpointId, archiveSha256 },
      restore: { checkpointId, copyId, archiveSha256, isolated: true, outcome: "PASS", ...normalInventory },
    } };
  check(isRecovery(data) && recoveryConsistency(data, approvedReleaseTarget(targetId)) === "UNKNOWN", "LAB_PHASE1_EVIDENCE_FORMAT");
  const payload = { id: manifest.evidenceRefs.recovery, kind: "recovery", manifestDigest: binding.manifestDigest, sourceSha, targetId,
    outcome: "PASS", data, observedAt: restored.completedAt, expiresAt: null,
    provenance: { kind: "LOCAL_ARTIFACT", commitSha: schemaSource,
      path: "operations/" + operation.id + "/restore.receipt.json", sha256: fileProof(
        regular(path.join(operation.directory, "restore.receipt.json"), 2 * 1024 * 1024)).sha256 } };
  return { version: 1, binding, receipts: [{ ...payload, digest: releaseDigest(payload) }] };
}


function phase1Input(manifest, evidence) {
  const approved = releaseModule("release-operational-evidence").approvedReleaseTarget(manifest.targetId);
  const classification = { "development-test": "DEVTEST", commercial: "COMMERCIAL", "client-production": "CLIENT_PRODUCTION" };
  check(approved && manifest.ref.startsWith("refs/heads/"), "LAB_PHASE1_REGISTRY");
  const registry = { version: 1, instances: [{
    id: manifest.targetId, classification: classification[manifest.targetId],
    railwayProjectId: approved.projectId, railwayEnvironmentId: approved.environmentId,
    apiServiceId: approved.apiServiceId, webServiceId: approved.webServiceId, supabaseProjectId: approved.supabaseProjectId,
    critical: manifest.targetId === "client-production", branch: manifest.ref.slice("refs/heads/".length),
  }] };
  check(releaseModule("validator").validateRegistry(registry).length === 0, "LAB_PHASE1_REGISTRY");
  const encoded = Buffer.from(JSON.stringify({ registry, manifest, evidence }) + "\n", "utf8");
  const limitBytes = releaseModule("cli").MAX_BYTES;
  check(Number.isSafeInteger(limitBytes) && limitBytes > 0, "LAB_PHASE1_IMPORT_LIMIT_UNAVAILABLE");
  const disposition = encoded.length > limitBytes ?
    { status: "BLOCKED", code: "LAB_PHASE1_IMPORT_TOO_LARGE" } : { status: "READY" };
  return { encoded, ...disposition, bytes: encoded.length, limitBytes };
}

function savePhase1Input(operation, manifest, evidence) {
  const { encoded, ...result } = phase1Input(manifest, evidence);
  const filename = "phase1-import.json";
  const file = path.join(operation.directory, filename);
  if (!fs.existsSync(file)) {
    operation.verifyDirectory();
    publish(file, encoded);
  }
  operation.verifyDirectory([file]);
  check(regular(file, archive.maxPayload).equals(encoded), "LAB_PHASE1_EXPORT_ARTIFACT_DRIFT");
  return { ...result, artifact: filename };
}

module.exports = { devtestConfiguration, devtestCustody, run, report, errorCode, phase1Input, savePhase1Input, verifyCatalogCheckpoint };
