"use strict";

const fs = require("node:fs");
const path = require("node:path");
const R = require("./lab.cjs");
const pg = require("./pg-storage.cjs");
const archive = require("./archive.cjs");
const { schemaVerifiers, schemaSource } = require("./schema-verifiers.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { canonical, check, digest, fileProof, publish, readyId, readJson, regular, safeDirectory, writeJson } = require("./local-files.cjs");

const stages = ["capture", "seal", "copy", "restore"];
const interruptions = ["after-capture", "after-seal", "before-seal-receipt", "before-restore"];
const allowedInputs = ["id", "profile", "version", "purpose", "releaseDigest"];
const memberName = /^(?:database\.dump|object-[0-9]{6}\.bin)$/;
const hex = /^[a-f0-9]{64}$/;
class Uncertain extends Error {}

function prepareOperation(input, lab) {
  check(input && Object.keys(input).every(key => allowedInputs.includes(key)), "LAB_OPERATION_FIELDS");
  const id = readyId(input.id);
  const profile = profileFor(input.profile);
  check([22, 23].includes(input.version), "LAB_SCHEMA_PROFILE");
  check(["protected", "periodic"].includes(input.purpose), "LAB_BACKUP_PURPOSE");
  const releaseDigest = input.releaseDigest ?? null;
  check(releaseDigest === null || input.purpose === "protected" && typeof releaseDigest === "string" && hex.test(releaseDigest),
    "LAB_RELEASE_BINDING");
  const operations = safeDirectory(path.join(R.root, "operations"), true);
  const directory = safeDirectory(path.join(operations, id), true);
  const descriptor = { format: 1, id, profile, origin: "LEGACY", version: input.version, purpose: input.purpose,
    releaseDigest, laboratory: { networkId: lab.networkId, containers: lab.ids } };
  return { ...descriptor, directory, operationDigest: digest(descriptor), descriptor };
}

function acquire(operation) {
  const lock = path.join(operation.directory, "running.lock");
  try { publish(lock, operation.operationDigest + "\n"); }
  catch (error) {
    if (error.code === "EEXIST") throw new Uncertain("LAB_OPERATION_LOCKED_OR_INTERRUPTED");
    throw error;
  }
  return () => fs.unlinkSync(lock);
}
function writtenOperation(operation) {
  const file = path.join(operation.directory, "operation.json");
  if (!fs.existsSync(file)) writeJson(file, operation.descriptor);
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
    throw new Uncertain(errorCode(error));
  }
  beforeReceipt();
  const body = { ...expected, completedAt: new Date().toISOString(), durationMs: Date.now() - start, reconciled: attempt, proof };
  const receipt = { ...body, receiptDigest: digest(body) };
  writeJson(receiptFile, receipt);
  return receipt;
}

function verifyPayload(operation, proof) {
  const directory = safeDirectory(path.join(operation.directory, "payload"));
  archive.safeNames(Object.keys(proof.members));
  check(canonical(fs.readdirSync(directory).sort()) === canonical(Object.keys(proof.members).sort()),
    "LAB_CHECKPOINT_MEMBER_SET");
  let size = 0;
  for (const [member, expected] of Object.entries(proof.members)) {
    const bytes = regular(path.join(directory, member), archive.maxPayload);
    size += bytes.length;
    check(size <= archive.maxPayload && canonical(fileProof(bytes)) === canonical(expected), "LAB_CHECKPOINT_MEMBER_HASH");
  }
  validateCheckpoint(operation, proof, readJson(path.join(directory, "checkpoint.json"), archive.maxPayload));
  return proof;
}

function validateCheckpoint(operation, proof, manifest) {
  check(manifest.format === 1 && manifest.environment === "LABORATORY" && manifest.id === operation.id &&
    manifest.profile === operation.profile.id && manifest.purpose === operation.purpose &&
    manifest.releaseDigest === operation.releaseDigest &&
    manifest.consistency === (proof.guard ? "LAB_SIMULATED_PROTECTED" : "OBSERVED_WINDOW") &&
    manifest.operationDigest === operation.operationDigest && digest(manifest) === proof.manifestDigest &&
    canonical(manifest.guard) === canonical(proof.guard) && canonical(manifest.source) === canonical({ origin: "LEGACY", version: operation.version }),
    "LAB_CHECKPOINT_IDENTITY");
  const { ["checkpoint.json"]: checkpoint, ...files } = proof.members;
  check(checkpoint && canonical(files) === canonical(manifest.files) &&
    canonical(Object.keys(files).sort()) === canonical(["database.dump", ...manifest.objects.map(item => item.file)].sort()),
    "LAB_CHECKPOINT_INVENTORY");
  return manifest;
}

async function createPayload(lab, operation, verifiers, preflight) {
  const directory = safeDirectory(path.join(operation.directory, "payload"), true);
  check(fs.readdirSync(directory).length === 0, "LAB_CHECKPOINT_PAYLOAD_ALREADY_EXISTS");
  const members = Object.create(null);
  let length = 0;
  const save = (member, bytes) => {
    check(memberName.test(member) && !Object.hasOwn(members, member), "LAB_CHECKPOINT_MEMBER_NAME");
    length += bytes.length;
    check(length <= archive.maxPayload, "LAB_CHECKPOINT_PAYLOAD_BOUND");
    publish(path.join(directory, member), bytes);
    members[member] = fileProof(bytes);
  };
  const capture = await pg.capture(lab, operation, verifiers, preflight.guard, save);
  const manifest = { format: 1, operationDigest: operation.operationDigest, id: operation.id,
    profile: operation.profile.id, purpose: operation.purpose, source: { origin: "LEGACY", version: operation.version },
    releaseDigest: operation.releaseDigest, environment: "LABORATORY", guard: preflight.guard,
    consistency: preflight.guard ? "LAB_SIMULATED_PROTECTED" : "OBSERVED_WINDOW",
    ...capture, files: members };
  const bytes = Buffer.from(canonical(manifest) + "\n");
  check(length + bytes.length <= archive.maxPayload, "LAB_CHECKPOINT_PAYLOAD_BOUND");
  publish(path.join(directory, "checkpoint.json"), bytes);
  return { guard: preflight.guard, manifestDigest: digest(manifest), members: { ...members, "checkpoint.json": fileProof(bytes) } };
}

function errorCode(error) {
  if (error?.code === "ENOENT") return "LAB_ARTIFACT_MISSING";
  if (error?.code === "EEXIST") return "LAB_ARTIFACT_ALREADY_EXISTS";
  if (error?.code === "ENOSPC") return "LAB_LOCAL_CAPACITY";
  const code = error?.message;
  return typeof code === "string" && /^(?:LAB_[A-Z0-9_]+|PARITY_[a-zA-Z0-9_]+|PUSH_CUTOVER_MARKER|S3_[A-Z_]+|OBJECT_(?:HASH|LENGTH)|RESTORED_OBJECT_[A-Z_]+|APPLICATION_SCHEMA_OR_RLS|FOREIGN_KEY_ORPHANS)$/.test(code)
    ? code : "LAB_INTERNAL_ERROR";
}

function report(status, checks, operation = null, details = {}) {
  return { mode: "SYNTHETIC_RECOVERY_LAB", result: status === "PASS" ? "CHECKS_PASSED" : "CHECKS_UNMET",
    status, authorizedToDeploy: false, execution: "NOT_EXECUTED", liveEligibility: "NOT_EVALUATED",
    ...(operation ? { operation: { id: operation.id, profile: operation.profile.id,
      schema: "LEGACY", version: operation.version, purpose: operation.purpose, digest: operation.operationDigest } } : {}),
    checks, ...details };
}

async function run(input, confirmation, interrupt = null, evidenceManifest = null) {
  const checks = [];
  let password, operation, release;
  let activeStage = "preflight";
  try {
    check(interrupt === null || interruptions.includes(interrupt), "LAB_INTERRUPTION_POINT");
    // Confirm before opening the lab or writing even an operation descriptor.
    password = archive.custody(confirmation);
    const lab = R.open();
    operation = prepareOperation(input, lab);
    if (evidenceManifest) validateEvidenceBinding(operation, evidenceManifest);
    release = acquire(operation);
    // Evidence mode reads only effects from an existing operation.
    if (evidenceManifest) check(stages.every(name => fs.existsSync(path.join(operation.directory, name + ".receipt.json"))),
      "LAB_EVIDENCE_REQUIRES_VERIFIED_RESTORE");
    writtenOperation(operation);
    archive.preflightCodec(lab);
    const verifiers = schemaVerifiers(R.root);
    const captureFile = path.join(operation.directory, "capture.receipt.json");
    const sealFile = path.join(operation.directory, "seal.receipt.json");
    const copyReady = fs.existsSync(path.join(operation.directory, "copy.receipt.json"));
    const previousCapture = fs.existsSync(captureFile) ? readReceipt(captureFile, {
      stage: "capture", operationDigest: operation.operationDigest, previous: operation.operationDigest,
    }) : null;
    check(!copyReady || previousCapture && fs.existsSync(sealFile), "LAB_CHECKPOINT_RECEIPT_CHAIN_MISSING");
    const preflight = await pg.preflight(lab, operation, verifiers, previousCapture?.proof.guard ?? null, copyReady);
    checks.push({ id: "preflight", status: "PASS", proof: preflight });
    const guarded = async work => {
      check(lab.guardNetwork() === lab.networkId, "LAB_NETWORK_REPLACED");
      await pg.checkGuard(lab, operation, preflight.guard);
      const result = await work();
      await pg.checkGuard(lab, operation, preflight.guard);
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
      () => guarded(async () => verifyPayload(operation, await createPayload(lab, operation, verifiers, preflight))),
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
      decrypted = archive.openCopy(lab, operation, copy, captured.proof.members, password);
      checkpoint = validateCheckpoint(operation, captured.proof, JSON.parse(decrypted["checkpoint.json"].toString("utf8")));
      return copy;
    };
    const inspectCopy = () => guarded(() => open(archive.verifyCopy(operation, sealed.proof)));
    const copy = await stage(operation, "copy", sealed.receiptDigest,
      () => guarded(() => open(archive.copyIndependently(operation, sealed.proof))),
      () => guarded(() => open(archive.readIndependent(operation, sealed.proof))), inspectCopy);
    if (copyReady) {
      // Earlier artifacts are re-proven by the independent ciphertext and its embedded checkpoint.
      completed(captured, true);
      completed(sealed, true);
    }
    completed(copy, copyReady);

    activeStage = "restore";
    stop("before-restore");
    const restoreReused = fs.existsSync(path.join(operation.directory, "restore.receipt.json"));
    const verify = () => guarded(() => pg.verifyRestore(lab, operation, checkpoint, decrypted, verifiers));
    const restored = await stage(operation, "restore", copy.receiptDigest,
      () => guarded(() => pg.restore(lab, operation, checkpoint, decrypted, verifiers)), verify, verify);
    completed(restored, restoreReused);

    const facts = { checkpointDigest: captured.proof.manifestDigest, archiveSha256: sealed.proof.sha256,
      consistency: checkpoint.consistency, independentCopy: copy.proof, restore: restored.proof };
    if (evidenceManifest) facts.evidence = buildEvidence(operation, evidenceManifest, checkpoint, sealed, copy, restored);
    return report("PASS", checks, operation, facts);
  } catch (error) {
    const status = error instanceof Uncertain ? "UNKNOWN" : "BLOCKED";
    return report(status, [...checks, { id: activeStage, status, code: errorCode(error) }], operation);
  } finally {
    password?.fill(0);
    if (release) release();
  }
}

function validateEvidenceBinding(operation, manifest) {
  const { isReleaseManifest, releaseDigest } = releaseModule("release-manifest");
  check(isReleaseManifest(manifest) && manifest.targetId === operation.profile.id &&
    manifest.baseline.schema.origin === "LEGACY" && manifest.baseline.schema.version === operation.version &&
    manifest.recoveryProfile === operation.profile.protectedPolicy && !!manifest.evidenceRefs.recovery &&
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

module.exports = { run, report, errorCode };
