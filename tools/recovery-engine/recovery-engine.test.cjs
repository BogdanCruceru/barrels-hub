"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const labAdapter = require("./lab.cjs");
const pg = require("./pg-storage.cjs");
const archive = require("./archive.cjs");
const { schemaVerifiers } = require("./schema-verifiers.cjs");
const { compare } = require("./helpers/checkpoint.cjs");
const { planStorage, verifyBytes, verifyInventory } = require("./helpers/photo-storage.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { readJson, writeJson, publish, fileProof, regular, safeDirectory, privatePaths, pinDirectory, digest, canonical } = require("./local-files.cjs");
const { run, phase1Input, savePhase1Input } = require("./engine.cjs");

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


test("volume witness rejects alternate sources, drivers, shared mounts and identities", () => {
  const role = "restore-db";
  const name = "barrelhub-recovery-phase2-lab_restore-db";
  const source = "/var/lib/docker/volumes/" + name + "/_data";
  const users = ["bh-recovery-p2-restore-db"];
  const mount = { Type: "volume", Name: name, Driver: "local", Source: source, Mode: "rw",
    RW: true, Destination: labAdapter.roles[role].mount, Propagation: "" };
  const labels = { "com.docker.compose.project": "barrelhub-recovery-phase2-lab", "com.docker.compose.volume": role };
  const volume = { Name: name, Driver: "local", Scope: "local", Options: null, Mountpoint: source,
    Labels: labels, CreatedAt: "2026-12-02T13:15:43Z" };
  const inspect = (actualMount, actualVolume, actualUsers = users) =>
    labAdapter.volumeIdentity(role, actualMount, actualVolume, actualUsers, "/var/lib/docker");
  const witness = inspect(mount, volume);
  assert.notDeepEqual(inspect(mount, { ...volume, CreatedAt: "2026-12-02T13:16:43Z" }), witness);
  for (const drift of [
    { ...volume, Options: { type: "none", o: "bind", device: "/synthetic/wrong" } },
    { ...volume, Options: { type: "nfs" } },
    { ...volume, Mountpoint: "/synthetic/wrong" },
    { ...volume, Driver: "external" },
    { ...volume, Labels: { ...labels, "com.docker.compose.volume": "source-db" } },
  ]) assert.throws(() => inspect(mount, drift), /LAB_VOLUME_BOUNDARY/);
  assert.throws(() => inspect({ ...mount, Source: "/synthetic/wrong" }, volume), /LAB_VOLUME_BOUNDARY/);

  assert.throws(() => inspect(mount, volume, [...users, "second-synthetic-container"]), /LAB_VOLUME_BOUNDARY/);
  const namespace = "1748 1736 8:80 " + source.replace("/var/lib/", "/data/") + " " + mount.Destination +
    " rw,relatime master:29 - ext4 /dev/sdf rw";
  const actual = labAdapter.kernelVolumeIdentity(namespace, mount.Destination, source, true);
  assert.notDeepEqual(labAdapter.kernelVolumeIdentity(namespace.replace("1748", "1750"), mount.Destination, source, true), actual);
  assert.throws(() => labAdapter.kernelVolumeIdentity(namespace.replace(actual.root, "/data/synthetic-wrong"), mount.Destination, source, true),
    /LAB_KERNEL_VOLUME_BOUNDARY/);
});

test("PostgreSQL commands use a cleared environment, the checked container and explicit local socket", () => {
  const id = "a".repeat(64), database = "recovery_r_local";
  const args = labAdapter.pgInvocation(id, "pg_restore", database, ["--single-transaction"]);
  assert.deepEqual(args.slice(0, 7), ["exec", "-i", "--user", "postgres", id, "/usr/bin/env", "-i"]);
  assert.ok(args.includes("--host=/var/run/postgresql"));
  assert.ok(args.includes("--port=5432"));
  assert.ok(args.includes("--dbname=" + database));
  assert.ok(args.includes("--no-password"));
  assert.throws(() => labAdapter.pgInvocation("remote", "pg_restore", database), /LAB_PG_COMMAND/);
});

test("a local checkpoint without the separate PostgreSQL authority is rejected", async () => {
  const { assertCapture } = require("./trust.cjs");
  let closed = false;
  const lab = { async connect() { return { async query() { return { rows: [] }; }, async end() { closed = true; } }; } };
  const op = { id: "p21_missing_proof", operationDigest: "a".repeat(64), version: 23, purpose: "protected" };
  await assert.rejects(assertCapture(lab, op, "b".repeat(64)), /LAB_CAPTURE_AUTHORITY_MISSING/);
  assert.equal(closed, true);
});

test("synthetic capture limit counts actual bytes at 48 MiB", () => {
  assert.doesNotThrow(() => pg.ensurePayloadBound(48 * 1024 * 1024));
  assert.throws(() => pg.ensurePayloadBound(48 * 1024 * 1024 + 1), /LAB_CHECKPOINT_PAYLOAD_BOUND/);
});

const fixture = require("../../apps/api/src/update-manager/fixtures/release-phase1/release-b-commercial.json");
function syntheticManifest() {
  const manifest = structuredClone(fixture.manifest);
  manifest.releaseId = "synthetic-commercial-v23";
  manifest.baseline.schema.version = 23;
  manifest.migration = null;
  manifest.evidenceRefs = { recovery: "lab-v23-restore" };
  return manifest;
}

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
  timeout: 900_000,
}, async t => {
  const salt = randomBytes(4).toString("hex");
  const laboratory = labAdapter.open();
  const activeVerifiers = schemaVerifiers(labAdapter.root);
  const credentials = confirmation();
  const old = { id: "p2_v22_" + salt, profile: "development-test", version: 22, purpose: "periodic" };
  const manifest = syntheticManifest();
  const manifestDigest = releaseModule("release-manifest").releaseDigest(manifest);
  const current = { id: "p2_v23_" + salt, profile: "commercial", version: 23, purpose: "protected", releaseDigest: manifestDigest };
  let v22, v23, checkpoint;


  await t.test("repels Windows junction ancestors, directory replacement and broad plaintext ACLs", () => {
    const scratch = fs.mkdtempSync(path.join(labAdapter.root, "path-fault-"));
    const target = safeDirectory(path.join(scratch, "real"), true);
    safeDirectory(path.join(target, "inside"), true);
    const redirect = path.join(scratch, "redirect");
    fs.symlinkSync(target, redirect, process.platform === "win32" ? "junction" : "dir");
    assert.throws(() => safeDirectory(path.join(redirect, "inside")), /LAB_DIRECTORY_BOUNDARY/);
    if (process.platform === "win32")
      assert.throws(() => privatePaths(labAdapter.root, [path.join(redirect, "inside")]), /LAB_WINDOWS_REPARSE_POINT/);
    const pin = pinDirectory(target);
    fs.renameSync(target, path.join(scratch, "relocated"));
    safeDirectory(target, true);
    assert.throws(pin, /LAB_DIRECTORY_IDENTITY_CHANGED/);
    const excessive = privatePaths(path.join(scratch, "excessive"), [], true);
    if (process.platform === "win32") {
      const icacls = path.join(process.env.SystemRoot, "System32/icacls.exe");
      const result = spawnSync(icacls, [excessive, "/grant", "*S-1-1-0:(OI)(CI)(RX)"], { windowsHide: true });
      assert.equal(result.status, 0);
      assert.throws(() => privatePaths(excessive), /LAB_WINDOWS_DACL/);
    } else {
      fs.chmodSync(excessive, 0o755);
      assert.throws(() => privatePaths(excessive), /LAB_PRIVATE_PERMISSIONS/);
    }
  });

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
    assert.ok(v22.footprint.payloadBytes > v22.footprint.databaseDumpBytes);
    const database = laboratory.restoreDatabase(old.id);
    const args = labAdapter.pgInvocation(laboratory.ids["restore-db"], "psql", database,
      ["-XqAt", "-c", "SELECT current_database(), current_setting('bh_recovery.isolated')"]);
    args.splice(2, 0, "--env", "PGHOST=/invalid-synthetic-socket", "--env", "PGPORT=1",
      "--env", "PGDATABASE=wrong_synthetic_db", "--env", "PGSERVICE=absent", "--env", "PGOPTIONS=-c invalid_option=1");

    assert.equal(labAdapter.docker(args).toString().trim(), database + "|on");
    const poison = { PGOPTIONS: "-c invalid_option=1", PGHOST: "/wrong_local_socket", PGSSLNEGOTIATION: "direct",
      PGREPLICATION: "true", PGCLIENT_ENCODING: "invalid" };
    const previous = Object.fromEntries(Object.keys(poison).map(key => [key, process.env[key]]));
    Object.assign(process.env, poison);
    try {
      const connected = await laboratory.connect("restore", database);
      await connected.end();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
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


  await t.test("empty or rewritten inventories fail against the PostgreSQL plan and separate capture authority", async () => {
    assert.ok(v23 && checkpoint);
    const forged = structuredClone(checkpoint);
    forged.objects = [];
    forged.files = { "database.dump": forged.files["database.dump"] };
    assert.throws(() => pg.verifyStoragePlan(forged), /ARCHIVED_OBJECT_COUNT/);

    const marker = checkpoint.objects.find(item => item.kind === "placeholder");
    const reduced = structuredClone(checkpoint);
    reduced.before.storage.objects = reduced.before.storage.objects.filter(item => item.key !== marker.key);
    // Rebuild internally consistent local declarations, retaining the original PostgreSQL authority.
    reduced.before.objects = planStorage(reduced.before.storage);
    const prior = new Map(checkpoint.objects.map(item => [item.key, item]));
    reduced.objects = reduced.before.objects.map(item => ({ ...prior.get(item.key), ...item }));
    reduced.files = { "database.dump": reduced.files["database.dump"], ...Object.fromEntries(
      reduced.objects.map(item => [item.file, checkpoint.files[prior.get(item.key).file]])) };
    pg.verifyStoragePlan(reduced);
    const file = path.join(opDir(current.id), "capture.receipt.json");
    const saved = file + ".fixture-held";
    const receipt = readJson(file);
    const checkpointBytes = Buffer.from(canonical(reduced) + "\n");
    const { receiptDigest: _original, ...body } = receipt;
    body.proof.manifestDigest = digest(reduced);
    body.proof.members = { ...reduced.files, "checkpoint.json": fileProof(checkpointBytes) };
    body.proof.payloadBytes = Object.values(body.proof.members).reduce((sum, item) => sum + item.bytes, 0);
    fs.renameSync(file, saved);
    try {
      writeJson(file, { ...body, receiptDigest: digest(body) });
      expectStatus(await run(current, credentials), "BLOCKED", "LAB_CAPTURE_AUTHORITY_MISMATCH");
    } finally { fs.renameSync(saved, file); }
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
    const checked = evaluateRelease(fixture.registry, manifest, result.evidence);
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
    const transport = regular(path.join(opDir(current.id), result.evidenceImport.artifact), 2 * 1024 * 1024);
    assert.equal(result.evidenceImport.status, "READY");
    assert.equal(result.evidenceImport.bytes, transport.length);
    const { runCli } = releaseModule("cli");
    const accepted = await runCli(["--v2"], Readable.from([transport], { objectMode: false }), () => undefined);
    assert.equal(JSON.parse(accepted.output).evidence.find(item => item.stage === "recovery").status, "UNKNOWN");

    const large = structuredClone(result.evidence);
    const recovery = large.receipts[0];
    const datasets = Array.from({ length: 4500 }, (_, index) =>
      ({ id: "pg.synthetic_dataset_" + "x".repeat(70) + index, sha256: "f".repeat(64) }));
    recovery.data.inventory.checkpoint.datasets = datasets;
    recovery.data.inventory.restore.datasets = datasets;
    recovery.data.databaseDatasets = datasets.length;
    const { digest: ignored, ...unsigned } = recovery;
    recovery.digest = releaseModule("release-manifest").releaseDigest(unsigned);
    assert.equal(isRecovery(recovery.data), true);
    assert.equal(evaluateRelease(fixture.registry, manifest, large).evidence.find(item => item.stage === "recovery").status, "UNKNOWN");
    const measured = phase1Input(manifest, large);
    assert.equal(measured.status, "BLOCKED");
    assert.equal(measured.code, "LAB_PHASE1_IMPORT_TOO_LARGE");
    assert.equal(measured.limitBytes, 1024 * 1024);
    assert.ok(measured.bytes > measured.limitBytes);
    const overflowFolder = safeDirectory(path.join(opDir(current.id), "oversize-fixture"), true);
    const saved = savePhase1Input({ directory: overflowFolder, verifyDirectory: targets => laboratory.privateFiles(targets ?? [overflowFolder]) }, manifest, large);
    assert.equal(saved.status, "BLOCKED");
    const oversized = regular(path.join(overflowFolder, saved.artifact), 3 * 1024 * 1024);
    assert.equal(oversized.length, measured.bytes);
    assert.equal(JSON.parse(oversized).evidence.receipts[0].data.inventory.restore.datasets.length, datasets.length);
    const rejected = await runCli(["--v2"], Readable.from([oversized], { objectMode: false }), () => assert.fail("import parser called above byte cap"));
    assert.deepEqual(JSON.parse(rejected.output).errors, ["input_too_large"]);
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

  await t.test("expired uploads and durable guard invalidation reject stale epochs across process restart", async () => {
    const guarded = { ...old, id: "p2_guard_" + salt, purpose: "protected" };
    const client = await laboratory.connect("source", "postgres");
    const query = "SELECT epoch::text, active, last_possible_put FROM public.recovery_lab_guard WHERE version=22";
    const saved = (await client.query(query)).rows[0];
    const epoch = randomUUID();
    try {
      await client.query("UPDATE public.recovery_lab_guard SET epoch=$1,last_possible_put=clock_timestamp() WHERE version=22", [epoch]);
      expectStatus(await run(guarded, credentials), "BLOCKED", "LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
      assert.equal(fs.existsSync(path.join(opDir(guarded.id), "capture.intent.json")), false);
      await client.query("UPDATE public.recovery_lab_guard SET last_possible_put=$1 WHERE version=22", [saved.last_possible_put]);
      expectStatus(await run(guarded, credentials, "after-capture"), "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_AFTER_CAPTURE");
      await client.query("UPDATE public.recovery_lab_guard SET active=false WHERE version=22");

      expectStatus(await run(guarded, credentials), "BLOCKED", "LAB_WRITER_GUARD_INVALIDATED");
      await client.query("UPDATE public.recovery_lab_guard SET active=true WHERE version=22");
      const resumed = spawnSync(process.execPath, [path.join(__dirname, "cli.cjs"), "run", guarded.id, guarded.profile, "22", "protected"], {
        input: JSON.stringify(credentials), encoding: "utf8", windowsHide: true, timeout: 65_000,
      });
      assert.equal(resumed.status, 1, resumed.stderr);
      const invalid = expectStatus(JSON.parse(resumed.stdout), "BLOCKED", "LAB_WRITER_GUARD_INVALIDATED");
      assert.equal(invalid.protectedCheckpoint.eligibility, "INVALIDATED");
      assert.equal(fs.existsSync(path.join(opDir(guarded.id), "seal.intent.json")), false);
      assert.equal(fs.existsSync(checkPath(guarded.id)), true);
      expectStatus(await run({ ...guarded, id: "p21_old_" + salt }, credentials), "BLOCKED", "LAB_NEW_GUARD_EPOCH_REQUIRED");
      await client.query("UPDATE public.recovery_lab_guard SET epoch=$1 WHERE version=22", [randomUUID()]);
      const fresh = expectStatus(await run({ ...guarded, id: "p21_new_" + salt }, credentials, "after-capture"),
        "UNKNOWN", "LAB_SIMULATED_INTERRUPTION_AFTER_CAPTURE");

      assert.ok(step(fresh, "capture"));
      // Neither update is observed by the runner. PostgreSQL invalidates the capture transactionally.
      await client.query("UPDATE public.recovery_lab_guard SET active=false WHERE version=22");
      await client.query("UPDATE public.recovery_lab_guard SET active=true WHERE version=22");
      expectStatus(await run({ ...guarded, id: "p21_new_" + salt }, credentials), "BLOCKED", "LAB_WRITER_GUARD_INVALIDATED");
    } finally {
      await client.query("UPDATE public.recovery_lab_guard SET active=$1,last_possible_put=$2,epoch=$3 WHERE version=22",
        [saved.active, saved.last_possible_put, randomUUID()]);
      await client.end();
    }
    const locked = { ...old, id: "p2_locked_" + salt };
    safeDirectory(opDir(locked.id), true);
    publish(path.join(opDir(locked.id), "running.lock"), "synthetic interrupted process");
    expectStatus(await run(locked, credentials), "UNKNOWN", "LAB_OPERATION_LOCKED_OR_INTERRUPTED");
    assert.equal(fs.existsSync(path.join(opDir(locked.id), "capture.intent.json")), false);
  });


  await t.test("oversized payload cannot issue a capture receipt or reuse partial files", async t => {
    const input = { ...old, id: "p21_bound_" + salt };
    const injected = t.mock.method(pg, "capture", async (_lab, _input, _verifiers, _guard, save) => {
      await save("database.dump", Buffer.from("bounded synthetic test"));
      await save("object-000001.bin", Buffer.alloc(archive.maxPayload));
    });
    try {
      expectStatus(await run(input, credentials), "BLOCKED", "LAB_CHECKPOINT_PAYLOAD_BOUND");
    } finally { injected.mock.restore(); }
    const root = opDir(input.id);
    assert.equal(fs.existsSync(path.join(root, "capture.intent.json")), true);
    assert.equal(fs.existsSync(path.join(root, "capture.receipt.json")), false);
    assert.equal(fs.existsSync(path.join(root, "payload", "object-000001.bin")), false);
    assert.equal(fs.existsSync(checkPath(input.id)), false);
    expectStatus(await run(input, credentials), "UNKNOWN", "LAB_STAGE_UNRECONCILED_CAPTURE");
  });

  if (v22 && v23) t.diagnostic(JSON.stringify({
    v22: { id: v22.operation.id, checkpoint: v22.checkpointDigest, footprint: v22.footprint, restore: v22.restore },
    v23: { id: v23.operation.id, checkpoint: v23.checkpointDigest, footprint: v23.footprint, restore: v23.restore },
  }));
});

test("the SQL checkpoint fence checks live holder identity and rolls back on lock contention", async () => {
  const { openCheckpointFence } = require("./pg-storage.cjs");
  const table = { schema: "public", name: "checkpoint_fixture", oid: "81234" };
  const original = { pid: 1234, boot: "original backend start", xact: "original transaction start" };
  const calls = [];
  let busy = false, holderChanged = false, waiting = false;
  const holder = { query: async sql => {
    calls.push(sql);
    if (busy && sql.startsWith("LOCK")) throw Object.assign(Error("busy"), { code: "55P03" });
    return { rows: [sql.includes("pg_backend_pid") ? { pid: original.pid } : table] };
  }};
  const observer = { query: async sql => {
    if (sql.includes("FROM pg_stat_activity")) return { rows: [holderChanged ? { ...original, xact: "changed" } : original] };
    if (sql.includes("FROM pg_class")) return { rows: [table] };
    if (sql.includes("AS waiting")) return { rows: [{ waiting }] };
    return { rows: [{ oid: table.oid, transaction: "444/99" }] };
  }};
  const fence = await openCheckpointFence(holder, observer);
  assert.equal(calls.find(sql => sql.startsWith("LOCK")), 'LOCK TABLE ONLY "public"."checkpoint_fixture" IN SHARE MODE NOWAIT');
  waiting = true;
  await assert.rejects(fence.verify, /LAB_CHECKPOINT_WRITER_WAITING/);
  waiting = false;
  holderChanged = true;
  await assert.rejects(fence.verify, /LAB_CHECKPOINT_FENCE_LOST/);
  await fence.close();
  assert.equal(calls.at(-1), "ROLLBACK");
  busy = true;
  await assert.rejects(() => openCheckpointFence(holder, observer), /LAB_CHECKPOINT_RELATION_BUSY/);
  assert.equal(calls.at(-1), "ROLLBACK");
});

test("binds the Session Pooler to the exact DevTest role and rejects other hosts, refs and ports", () => {
  const credential = randomBytes(12).toString("hex");
  const user = "postgres.ogjorcenpvkrknjvarve", host = "aws-1-eu-west-1.pooler.supabase.com";
  const uri = "postgresql://" + user + ":" + credential + "@" + host + ":5432/postgres";
  const settings = pg.devtestDatabaseSettings(uri);
  assert.equal(settings.host, host);
  assert.equal(settings.user, user);
  assert.equal(settings.port, 5432);
  assert.equal(settings.password === credential, true);
  for (const foreign of [uri.replace(":5432", ":6543"), uri.replace(host, "foreign.invalid"),
    uri.replace(user, "postgres.other-instance"), uri + "?options=unsafe", uri.replace("/postgres", "/other")]) {
    assert.throws(() => pg.devtestDatabaseSettings(foreign), /LAB_DEVTEST_DATABASE_BINDING/);
  }
});

test("DevTest locks application relations and rejects drift or an unknown un-lockable relation", async () => {
  const app = { schema: "public", name: "checkpoint_fixture", oid: "81234", can_share: true };
  const managed = { schema: "auth", name: "schema_migrations", oid: "90001", can_share: false };
  let owned = managed, changed = false;
  const calls = [];
  const holder = { query: async sql => {
    calls.push(sql);
    return { rows: sql.includes("pg_backend_pid") ? [{ pid: 1234 }] : [app, owned] };
  }};
  const observer = { query: async sql => {
    if (sql.includes("FROM pg_stat_activity")) return { rows: [{ pid: 1234, boot: "same", xact: "same" }] };
    if (sql.includes("FROM pg_class")) return { rows: [app, owned] };
    if (sql.includes("AS waiting")) return { rows: [{ waiting: false }] };
    if (sql.includes('FROM ONLY "auth"."schema_migrations"')) return { rows: [{ rows: 1, sha256: (changed ? "c" : "b").repeat(64) }] };
    return { rows: [{ oid: app.oid, transaction: "444/99" }] };
  }};
  const fence = await pg.openCheckpointFence(holder, observer, { allowDevtestManagedRelations: true });
  assert.equal(calls.find(sql => sql.startsWith("LOCK")), 'LOCK TABLE ONLY "public"."checkpoint_fixture" IN SHARE MODE NOWAIT');
  changed = true;
  await assert.rejects(() => fence.verify(), /LAB_CHECKPOINT_MANAGED_RELATION_CHANGED/);
  await fence.close();
  assert.equal(calls.at(-1), "ROLLBACK");
  owned = { ...managed, schema: "public", name: "unrelated" };
  await assert.rejects(() => pg.openCheckpointFence(holder, observer, { allowDevtestManagedRelations: true }), /LAB_CHECKPOINT_LOCK_PERMISSION/);
  assert.equal(calls.at(-1), "ROLLBACK");
});

test("archive custody reuses the saved DPAPI entry and refuses malformed entries", async () => {
  let saved = null, prompts = 0;
  const password = randomBytes(18).toString("base64url");
  const vault = { load: async () => saved, save: async value => { saved = value; }, withLock: async action => action() };
  await assert.rejects(() => archive.devtestArchiveCustody(vault), /LAB_CUSTODY_UNCONFIRMED/);
  const credentials = await archive.devtestArchiveCustody(vault, async () => { prompts++; return password; });
  assert.equal(credentials.password === password, true);
  assert.equal(saved.startsWith("archive-v1:"), true);
  assert.equal(saved.includes(password), false);
  assert.equal((await archive.devtestArchiveCustody(vault)).confirmation === password, true);
  assert.equal(prompts, 1);
  saved = "archive-v1:not.canonical";
  await assert.rejects(() => archive.devtestArchiveCustody(vault), /LAB_CUSTODY_UNCONFIRMED/);
});

test("the DevTest configuration projection rejects a foreign target or embedded credentials", () => {
  const { devtestConfiguration, devtestCustody } = require("./engine.cjs");
  const approved = { projectId: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941", environmentId: "d1e67287-4880-47c7-aae5-f98f48141298",
    supabaseProjectId: "ogjorcenpvkrknjvarve", storageBucket: "barrels-hub-attachments", custody: devtestCustody,
    api: { deploymentId: randomUUID(), sha: "a".repeat(40), dockerfile: "Dockerfile.api", health: "LIVENESS" },
    web: { deploymentId: randomUUID(), sha: "b".repeat(40), dockerfile: "Dockerfile.web", health: "WEB" } };
  assert.deepEqual(devtestConfiguration(approved), approved);
  for (const supplied of [{ ...approved, supabaseProjectId: "other-project" },
    { ...approved, custody: { ...devtestCustody, postgres: "postgresql://unexpected.invalid" } },
    { ...approved, api: { ...approved.api, credential: "synthetic" } }]) {
    assert.throws(() => devtestConfiguration(supplied), /LAB_RECOVERY_CONFIGURATION_UNVERIFIED/);
  }
});
