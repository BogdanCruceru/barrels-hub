"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { test } = require("node:test");
const labAdapter = require("./lab.cjs");
const pg = require("./pg-storage.cjs");
const archive = require("./archive.cjs");
const { schemaVerifiers } = require("./schema-verifiers.cjs");
const { compare } = require("./helpers/checkpoint.cjs");
const { verifyBytes, verifyInventory } = require("./helpers/photo-storage.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { readJson, writeJson, publish, fileProof, regular, safeDirectory } = require("./local-files.cjs");
const { run } = require("./engine.cjs");

const verifiers = { 22() {}, 23() {} };
const ledger = n => Array.from({ length: n }, (_, index) => index + 1);
const confirmation = () => {
  const fictitious = randomBytes(18).toString("hex");
  return { state: "CONFIRMED", password: fictitious, confirmation: fictitious };
};

test("requires LEGACY origin, a consecutive ledger and the exact helper", () => {
  assert.equal(pg.selectSchema(["LEGACY"], ledger(22), 22, verifiers), 22);
  assert.equal(pg.selectSchema(["LEGACY"], ledger(23), 23, verifiers), 23);
  assert.throws(() => pg.selectSchema(["CLEAN_BASELINE"], ledger(23), 23, verifiers), /LAB_SCHEMA_UNSUPPORTED/);
  assert.throws(() => pg.selectSchema(["LEGACY"], ledger(24), 23, verifiers), /LAB_SCHEMA_UNSUPPORTED/);
  assert.throws(() => pg.selectSchema(["LEGACY"], ledger(23).filter(entry => entry !== 9), 23, verifiers), /LAB_SCHEMA_UNSUPPORTED/);
  assert.throws(() => pg.selectSchema(["LEGACY", "LEGACY"], ledger(23), 23, verifiers), /LAB_SCHEMA_UNSUPPORTED/);
  assert.throws(() => pg.selectSchema(["LEGACY"], ledger(22), 23, verifiers), /LAB_HELPER_MISMATCH/);
  assert.throws(() => pg.selectSchema(["LEGACY"], ledger(23), 23, { 22() {} }), /LAB_HELPER_MISMATCH/);
});

test("resolves exactly the three approved profiles and their distinct folder names", () => {
  for (const [id, name] of [
    ["development-test", "Development Test"], ["commercial", "Commercial"], ["client-production", "Client Production"],
  ]) {
    const profile = profileFor(id);
    assert.equal(profile.folder, "Report & Track " + name + " Backups");
    assert.equal(profile.destination, "RESOLUTION_ONLY");
    assert.equal(profile.protectedPolicy, "PROTECTED_CHECKPOINT_V1");
  }
  for (const bad of ["production", "https://drive.example", "__proto__"])
    assert.throws(() => profileFor(bad), /LAB_INSTANCE_NOT_APPROVED/);
});

test("closed, missing or different confirmation halts before lab access", async () => {
  const confirmed = confirmation();
  const options = { id: "custody_example", profile: "development-test", version: 22, purpose: "periodic" };
  for (const [state, expected] of [
    [{ state: "CLOSED" }, "LAB_CUSTODY_CLOSED"],
    [{ ...confirmed, confirmation: undefined }, "LAB_CUSTODY_UNCONFIRMED"],
    [{ ...confirmed, confirmation: confirmation().confirmation }, "LAB_CUSTODY_UNCONFIRMED"],
  ]) {
    const report = await run(options, state);
    assert.equal(report.status, "BLOCKED");
    assert.equal(report.checks[0].code, expected);
    assert.equal(report.operation, undefined);
  }
  const bytes = archive.custody(confirmed);
  assert.equal(bytes.length, 36);
  bytes.fill(0);
});

function listingEntry(name, overrides = {}) {
  const values = { Path: name, Size: 1, Attributes: "A", Encrypted: "+", Method: "LZMA2 7zAES", ...overrides };
  return Object.entries(values).map(([field, value]) => field + " = " + value).join("\n");
}
test("checks archive layout and rejects traversal, unsafe members and ambiguous headers before extraction", () => {
  const listing = (...rest) => "Type = 7z\n----------\n" + [listingEntry("checkpoint.json"), listingEntry("database.dump"), ...rest].join("\n\n");
  assert.equal(archive.parseArchiveListing(listing(listingEntry("object-000001.bin", { Size: 0, Encrypted: "-" }))).size, 3);
  for (const bad of [
    listingEntry("../database.dump"),
    listingEntry("/database.dump"),
    listingEntry("object-000002.bin", { Folder: "+" }),
    listingEntry("object-000002.bin", { "Symbolic Link": "target" }),
    listingEntry("object-000002.bin", { Attributes: "lrwxrwxrwx" }),
    listingEntry("object-000002.bin", { Attributes: "prw-r-----" }),
    listingEntry("object-000002.bin", { Size: "999999999999999" }),
    listingEntry("object-000002.bin", { Encrypted: "-" }),
    listingEntry("checkpoint.json"),
  ]) assert.throws(() => archive.parseArchiveListing(listing(bad)), /LAB_ARCHIVE_(MEMBER_BOUNDARY|PAYLOAD_BOUND)/);
});

test("requires exact object identity, bytes, permissions, sequences and relation evidence", () => {
  const empty = { key: "marker", bytes: 0, sha256: fileProof(Buffer.alloc(0)).sha256 };
  assert.equal(verifyBytes(empty, Buffer.alloc(0)), empty.sha256);
  assert.throws(() => verifyBytes({ ...empty, sha256: "0".repeat(64) }, Buffer.alloc(0)), /OBJECT_HASH/);
  assert.throws(() => verifyInventory([empty], []), /S3_INVENTORY_COUNT/);
  assert.throws(() => verifyInventory([empty], [{ key: "wrong", bytes: 0, etag: "probe" }]), /S3_INVENTORY_MISMATCH/);
  assert.throws(() => compare({ databaseAccess: ["reader"] }, { databaseAccess: [] }), /PARITY_databaseAccess/);
  assert.throws(() => compare({ fkCount: 59 }, { fkCount: 58 }), /PARITY_fkCount/);
  assert.throws(() => compare({ sequences: [3] }, { sequences: [2] }), /PARITY_sequences/);
});

function expectStatus(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.checks));
  assert.equal(result.authorizedToDeploy, false);
  assert.equal(result.execution, "NOT_EXECUTED");
  assert.equal(result.liveEligibility, "NOT_EVALUATED");
  if (code) assert.equal(result.checks.at(-1).code, code, JSON.stringify(result.checks));
  return result;
}
const step = (result, stage) => result.checks.find(item => item.id === stage && item.status === "PASS");
const opDir = id => path.join(labAdapter.root, "operations", id);
const checkPath = id => path.join(opDir(id), "payload", "checkpoint.json");

test("isolated PostgreSQL + Storage lab", {
  skip: process.env.RECOVERY_ENGINE_LAB_TESTS !== "1" && "set RECOVERY_ENGINE_LAB_TESTS=1 after prepare and seed",
  timeout: 360_000,
}, async t => {
  const salt = randomBytes(4).toString("hex");
  const laboratory = labAdapter.open();
  const activeVerifiers = schemaVerifiers(labAdapter.root);
  const credentials = confirmation();
  const old = { id: "p2_v22_" + salt, profile: "development-test", version: 22, purpose: "periodic" };
  const history = require("../../apps/api/src/update-manager/fixtures/release-phase1/release-b-commercial.json");
  const manifest = structuredClone(history.manifest);
  manifest.releaseId = "synthetic-commercial-v23";
  manifest.baseline.schema.version = 23;
  manifest.migration = null;
  manifest.evidenceRefs = { recovery: "lab-v23-restore" };
  const manifestDigest = releaseModule("release-manifest").releaseDigest(manifest);
  const current = { id: "p2_v23_" + salt, profile: "commercial", version: 23, purpose: "protected", releaseDigest: manifestDigest };
  let v22, v23, checkpoint;

  await t.test("blocks hosted endpoints, invalid targets, missing buckets and an actual incomplete ledger", async () => {
    await assert.rejects(laboratory.connect("https://db.example", "postgres"), /LAB_DATABASE_BOUNDARY/);
    await assert.rejects(laboratory.connect("restore", "production"), /LAB_DATABASE_BOUNDARY/);
    assert.throws(() => laboratory.storage("restore", "https://storage.example/bucket"), /LAB_STORAGE_TARGET/);
    assert.throws(() => laboratory.pgRestore("postgres", Buffer.alloc(0)), /LAB_RESTORE_ADMIN_DESTINATION/);
    await assert.rejects(laboratory.storage("restore", "lab-restore-a" + salt).verifyPrivateBucket(), /LAB_BUCKET_OR_OBJECT_MISSING/);
    expectStatus(await run({ ...old, profile: "invalid-profile" }, credentials), "BLOCKED", "LAB_INSTANCE_NOT_APPROVED");
    expectStatus(await run({ ...old, destination: "hosted" }, credentials), "BLOCKED", "LAB_OPERATION_FIELDS");
    const client = await laboratory.connect("source", laboratory.sourceDatabase(22));
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM public.schema_migrations WHERE version=9");
      await assert.rejects(pg.detectSchema(client, 22, activeVerifiers), /LAB_SCHEMA_UNSUPPORTED/);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  });

  await t.test("LEGACY v22 resumes after capture and restores an empty private bucket", async () => {
    const interrupted = expectStatus(await run(old, credentials, "after-capture"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_AFTER_CAPTURE");
    assert.equal(fs.existsSync(path.join(opDir(old.id), "sealed.7z")), false);
    const copied = expectStatus(await run(old, credentials, "before-restore"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_BEFORE_RESTORE");
    assert.equal(step(copied, "capture").receiptDigest, step(interrupted, "capture").receiptDigest);
    // Hide the original plaintext and sealed file. The durable copy and binding must be sufficient.
    const originals = ["sealed.7z", "payload/database.dump", "payload/checkpoint.json"].map(file => path.join(opDir(old.id), file));
    for (const file of originals) fs.renameSync(file, file + ".fixture-held");
    try { v22 = expectStatus(await run(old, credentials), "PASS"); }
    finally { for (const file of originals) fs.renameSync(file + ".fixture-held", file); }
    assert.equal(step(v22, "preflight").proof.sourceBucket, "NOT_READ_DURING_RESTORE");
    assert.equal(step(v22, "capture").receiptDigest, step(interrupted, "capture").receiptDigest);
    assert.equal(step(v22, "capture").reused, true);
    assert.equal(v22.consistency, "OBSERVED_WINDOW");
    assert.equal(v22.restore.datasets, 33);
    assert.equal(v22.restore.applicationTables, 24);
    assert.equal(v22.restore.objects, 0);
    assert.equal(v22.restore.privateStorage, true);
  });

  await t.test("LEGACY v23 reconciles missing seal receipt, then resumes after seal and before restore", async () => {
    const missing = expectStatus(await run(current, credentials, "before-seal-receipt"), "UNKNOWN",
      "LAB_SIMULATED_INTERRUPTION_BEFORE_SEAL_RECEIPT");
    assert.ok(step(missing, "capture"));
    const seal = path.join(opDir(current.id), "sealed.7z");
    const cipher = fileProof(regular(seal, 64 * 1024 * 1024));
    assert.equal(fs.existsSync(path.join(opDir(current.id), "seal.receipt.json")), false);
    expectStatus(await run(current, confirmation()), "UNKNOWN", "LAB_ARCHIVE_AUTH_OR_FORMAT");
    const sealed = expectStatus(await run(current, credentials, "after-seal"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_AFTER_SEAL");
    assert.equal(step(sealed, "seal").reconciled, true);
    assert.deepEqual(fileProof(regular(seal, 64 * 1024 * 1024)), cipher);
    const copied = expectStatus(await run(current, credentials, "before-restore"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_BEFORE_RESTORE");
    assert.equal(step(copied, "seal").receiptDigest, step(sealed, "seal").receiptDigest);
    assert.equal(step(copied, "seal").reused, true);
    assert.equal(fs.existsSync(path.join(opDir(current.id), "restore.intent.json")), false);
    v23 = expectStatus(await run(current, credentials), "PASS");
    assert.equal(step(v23, "copy").receiptDigest, step(copied, "copy").receiptDigest);
    assert.equal(step(v23, "copy").reused, true);
    assert.equal(v23.consistency, "LAB_SIMULATED_PROTECTED");
    assert.equal(v23.restore.datasets, 37);
    assert.equal(v23.restore.applicationTables, 28);
    assert.equal(v23.restore.objects, 5);
    assert.equal(v23.restore.storageHashMatches, 5);
    assert.equal(v23.restore.privateStorage, true);
    assert.equal(v23.independentCopy.driveDownload, "NOT_EXECUTED");
    checkpoint = readJson(checkPath(current.id));
    assert.deepEqual(checkpoint.objects.map(object => object.kind).sort(),
      ["document", "original", "placeholder", "staging", "thumbnail"]);
    const marker = checkpoint.objects.find(object => object.kind === "placeholder");
    assert.equal(marker.bytes, 0);
    const pdf = checkpoint.objects.find(object => object.kind === "document");
    assert.equal(pdf.headers.ContentDisposition, "attachment");
    assert.equal(pdf.headers.CacheControl, "private, no-store");
    assert.equal(regular(path.join(path.dirname(checkPath(current.id)), pdf.file), 1024 * 1024).subarray(0, 5).toString(), "%PDF-");
    const destination = laboratory.restoreDatabase(current.id);
    const joined = await laboratory.connect("restore", destination);
    try {
      const { rows } = await joined.query(
        "SELECT m.body, array_agg(a.kind::text ORDER BY a.kind::text) AS kinds FROM public.communication_messages m JOIN public.communication_media a ON a.message_id=m.id AND a.conversation_id=m.conversation_id GROUP BY m.id",
      );
      assert.deepEqual(rows, [{ body: "Synthetic message with photo and PDF", kinds: ["PDF", "PHOTO"] }]);
    } finally { await joined.end(); }
  });

  await t.test("Phase 1.1 uses the exact lab binding and refuses real recovery eligibility", async () => {
    assert.ok(v23);
    const result = expectStatus(await run(current, credentials, null, manifest), "PASS");
    assert.equal(step(result, "restore").receiptDigest, step(v23, "restore").receiptDigest);
    assert.equal(step(result, "restore").reused, true);
    const [receipt] = result.evidence.receipts;
    assert.equal(receipt.data.environment, "LABORATORY");
    assert.equal(receipt.data.inventory.checkpoint.targetProfileId, "commercial");
    assert.equal(receipt.data.inventory.checkpoint.objects.length, 5);
    const { evaluateRelease } = releaseModule("release-evidence");
    const checked = evaluateRelease(history.registry, manifest, result.evidence);
    assert.equal(checked.evidence.find(entry => entry.stage === "recovery").status, "UNKNOWN");
    assert.equal(checked.evidence.find(entry => entry.stage === "recovery").authenticity, "DECLARED");
    assert.equal(checked.authorizedToDeploy, false);
    assert.equal(checked.execution, "NOT_EXECUTED");
    assert.equal(checked.liveEligibility, "NOT_EVALUATED");
    const bad = { ...manifest, targetId: "client-production" };
    expectStatus(await run(current, credentials, null, bad), "BLOCKED", "LAB_RELEASE_EVIDENCE_BINDING");
    const { approvedReleaseTarget, isRecovery, recoveryConsistency } = releaseModule("release-operational-evidence");
    assert.equal(recoveryConsistency(receipt.data, approvedReleaseTarget("development-test")), "BLOCKED");
    const { environment, ...unmarked } = receipt.data;
    assert.equal(isRecovery(unmarked), false);
    writeJson(path.join(opDir(current.id), "phase1-lab-evidence.json"), result.evidence);
    writeJson(path.join(opDir(current.id), "release-manifest-v2.json"), manifest);
  });

  await t.test("refuses corrupt archive, wrong independent copy, partial restore and missing objects", async () => {
    assert.ok(checkpoint);
    const id = "p2_fault_" + salt;
    const directory = safeDirectory(opDir(id), true);
    const operation = { id, version: 23, directory };
    const sealed = regular(path.join(opDir(current.id), "sealed.7z"), 64 * 1024 * 1024);
    const expected = readJson(path.join(opDir(current.id), "capture.receipt.json")).proof.members;
    publish(path.join(directory, "sealed.7z"), sealed.subarray(0, 20));
    const password = archive.custody(credentials);
    try {
      assert.throws(() => archive.inspectSealed(laboratory, operation, expected, password),
        /LAB_ARCHIVE_(AUTH_OR_FORMAT|HEADERS_NOT_ENCRYPTED)/);
      safeDirectory(path.join(directory, "independent"), true);
      publish(path.join(directory, "independent", "restore.7z"), sealed);
      assert.throws(() => archive.verifyCopy(operation, fileProof(sealed.subarray(0, 20))), /LAB_INDEPENDENT_CIPHER_MISMATCH/);
    } finally { password.fill(0); }
    const partial = laboratory.storage("restore", "lab-restore-" + id);
    await partial.createPrivate();
    await assert.rejects(partial.readback(checkpoint.objects), /S3_INVENTORY_COUNT/);
    await assert.rejects(pg.verifyRestore(laboratory, operation, checkpoint, {}, activeVerifiers), /LAB_RESTORED_DATABASE_MISSING/);
    const tampered = checkpoint.objects.map(item => ({ ...item }));
    tampered[0].sha256 = "0".repeat(64);
    await assert.rejects(laboratory.storage("restore", "lab-restore-" + current.id).readback(tampered), /OBJECT_HASH/);
    // Compare the actual restored database after changing only laboratory-specific metadata.
    const dest = laboratory.restoreDatabase(old.id);
    const original = readJson(checkPath(old.id)).before;
    laboratory.localSql(dest, "REVOKE SELECT ON lab_inventory.events FROM recovery_lab_reader;");
    try {
      assert.throws(() => compare(original, structuredClone({ ...original, fkCount: original.fkCount - 1 })), /PARITY_fkCount/);
      const drift = await pg.observe(laboratory, "restore", dest, 22, activeVerifiers);
      assert.throws(() => compare(original, drift), /PARITY_relations/);
    } finally {
      laboratory.localSql(dest, "GRANT SELECT ON lab_inventory.events TO recovery_lab_reader;");
    }
    assert.equal(compare(original, await pg.observe(laboratory, "restore", dest, 22, activeVerifiers)).datasets, 33);
  });

  await t.test("expired upload window, writer-guard loss and unreconciled stages fail closed", async () => {
    const guarded = { ...old, id: "p2_guard_" + salt, purpose: "protected" };
    const client = await laboratory.connect("source", "postgres");
    const query = "SELECT epoch::text, active, last_possible_put FROM public.recovery_lab_guard WHERE version=22";
    const saved = (await client.query(query)).rows[0];
    try {
      await client.query("UPDATE public.recovery_lab_guard SET last_possible_put=clock_timestamp() WHERE version=22");
      expectStatus(await run(guarded, credentials), "BLOCKED", "LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
      assert.equal(fs.existsSync(path.join(opDir(guarded.id), "capture.intent.json")), false);
      await client.query("UPDATE public.recovery_lab_guard SET last_possible_put=$1 WHERE version=22", [saved.last_possible_put]);
      expectStatus(await run(guarded, credentials, "after-capture"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_AFTER_CAPTURE");
      await client.query("UPDATE public.recovery_lab_guard SET active=false WHERE version=22");
      expectStatus(await run(guarded, credentials), "BLOCKED", "LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
      assert.equal(fs.existsSync(path.join(opDir(guarded.id), "seal.intent.json")), false);
    } finally {
      await client.query("UPDATE public.recovery_lab_guard SET active=$1,last_possible_put=$2 WHERE version=22",
        [saved.active, saved.last_possible_put]);
      await client.end();
    }
    const locked = { ...old, id: "p2_locked_" + salt };
    safeDirectory(opDir(locked.id), true);
    publish(path.join(opDir(locked.id), "running.lock"), "synthetic interrupted process");
    expectStatus(await run(locked, credentials), "UNKNOWN", "LAB_OPERATION_LOCKED_OR_INTERRUPTED");
    assert.equal(fs.existsSync(path.join(opDir(locked.id), "capture.intent.json")), false);
  });

  if (v22 && v23) t.diagnostic(JSON.stringify({
    v22: { id: v22.operation.id, checkpoint: v22.checkpointDigest, restore: v22.restore },
    v23: { id: v23.operation.id, checkpoint: v23.checkpointDigest, restore: v23.restore },
  }));
});
