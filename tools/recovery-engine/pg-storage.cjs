"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { check, sha256, digest } = require("./local-files.cjs");
const C = require("./helpers/catalog.cjs");
const { snapshot, compare } = require("./helpers/checkpoint.cjs");
const { verifyArchivedPlan, verifyBytes } = require("./helpers/photo-storage.cjs");
const { parseDump, tableSignature } = require("./helpers/archive-tables.cjs");
const { archiveRows } = require("./helpers/verify-rows.cjs");
const { restoreDatabaseAccess } = require("./helpers/database-access.cjs");
const { maxPayload } = require("./archive.cjs");

function selectSchema(origins, ledger, expected, verifiers) {
  const version = ledger.length;
  check(origins.length === 1 && origins[0] === "LEGACY" && [22, 23].includes(version) &&
    ledger.every((item, index) => item === index + 1), "LAB_SCHEMA_UNSUPPORTED");
  check(version === expected && typeof verifiers[version] === "function", "LAB_HELPER_MISMATCH");
  return version;
}
async function detectSchema(client, expected, verifiers) {
  const origin = (await client.query("SELECT origin FROM public.schema_initialization ORDER BY origin LIMIT 2")).rows;
  const ledger = (await client.query("SELECT version FROM public.schema_migrations ORDER BY version LIMIT 24")).rows;
  return selectSchema(origin.map(row => row.origin), ledger.map(row => row.version), expected, verifiers);
}

async function checkGuard(lab, operation, prior = null) {
  if (operation.purpose === "periodic") return null;
  const control = await lab.connect("source", "postgres");
  try {
    const { rows: [proof] } = await control.query("SELECT epoch::text, active, last_possible_put, last_possible_put + interval '610 seconds' <= clock_timestamp() AS elapsed FROM public.recovery_lab_guard WHERE version=$1", [operation.version]);
    check(proof?.active && proof.elapsed && (!prior || proof.epoch === prior.epoch &&
      proof.last_possible_put.toISOString() === prior.lastPossiblePut), "LAB_WRITER_GUARD_OR_PUT_WINDOW_LOST");
    return { epoch: proof.epoch, lastPossiblePut: proof.last_possible_put.toISOString(), simulation: true };
  } finally { await control.end(); }
}

function validLockedRelations(relations) {
  check(relations.length && relations.every(row => /^[a-z_][a-z0-9_]*$/.test(row.schema) &&
    /^[a-z_][a-z0-9_]*$/.test(row.name)), "LAB_LOCK_RELATION_BOUNDARY");
  return relations.map(row => '"' + row.schema + '"."' + row.name + '"');
}
async function observe(lab, side, database, version, verifiers) {
  const session = await lab.connect(side, database);
  try {
    await session.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await detectSchema(session, version, verifiers);
    return await snapshot(session, version, verifiers[version]);
  } finally {
    await session.query("ROLLBACK").catch(() => {});
    await session.end();
  }
}
function parsedArchive(lab, databaseDump) {
  const data = lab.pgArchive(databaseDump, "data");
  const toc = lab.pgArchive(databaseDump, "list");
  return parseDump(data, toc).t;
}
async function sourceCapacity(lab, operation, verifiers) {
  const database = lab.sourceDatabase(operation.version);
  const before = await observe(lab, "source", database, operation.version, verifiers);
  await lab.storage("source", "lab-source-v" + operation.version).verifyPrivateBucket();
  const source = await lab.connect("source", database);
  try {
    const databaseBytes = Number((await source.query("SELECT pg_database_size(current_database())::text AS size")).rows[0].size);
    return databaseBytes + before.objects.reduce((sum, item) => sum + item.bytes, 0);
  } finally { await source.end(); }
}
async function preflight(lab, operation, verifiers, priorGuard, restoreFromCopy = false) {
  check(lab.guardNetwork() === lab.networkId, "LAB_NETWORK_REPLACED");
  const guard = await checkGuard(lab, operation, priorGuard);
  // A verified lab copy is bounded. Restoring it uses its checkpoint for source evidence.
  const bytes = restoreFromCopy ? maxPayload : await sourceCapacity(lab, operation, verifiers);
  const admin = await lab.connect("restore", "postgres");
  try { check((await admin.query("SELECT NOT pg_is_in_recovery() AS can_restore")).rows[0].can_restore, "LAB_RESTORE_NOT_WRITABLE"); }
  finally { await admin.end(); }
  // An absent destination is expected. The response still proves the isolated MinIO service answered.
  const destination = lab.storage("restore", "lab-restore-" + operation.id);
  try { await destination.verifyPrivateBucket(); }
  catch (error) { check(error.message === "LAB_BUCKET_OR_OBJECT_MISSING", "LAB_RESTORE_STORAGE_UNAVAILABLE"); }
  const needed = bytes * 4 + 16 * 1024 * 1024;
  const disk = fs.statfsSync(path.dirname(operation.directory), { bigint: true });
  check(Number.isSafeInteger(needed) && disk.bavail * disk.bsize > BigInt(needed) &&
    lab.restoreCapacity().every(available => available > BigInt(needed)), "LAB_LOCAL_CAPACITY");
  return { guard, pg: "17.6", schema: "LEGACY", schemaVersion: operation.version, estimatedWorkspaceBytes: needed,
    schemaEvidence: restoreFromCopy ? "CHECKPOINT_READBACK_REQUIRED" : "SOURCE_OBSERVED",
    sourceBucket: restoreFromCopy ? "NOT_READ_DURING_RESTORE" : "PRIVATE", restore: "ISOLATED_POSTGRES_AND_MINIO", network: "DOCKER_INTERNAL", hosted: "NOT_EXECUTED" };
}

async function capture(lab, operation, verifiers, guard, save) {
  const source = lab.sourceDatabase(operation.version);
  const store = lab.storage("source", "lab-source-v" + operation.version);
  await store.verifyPrivateBucket();
  const session = await lab.connect("source", source);
  let fence;
  try {
    if (guard) {
      await checkGuard(lab, operation, guard);
      fence = await lab.connect("source", source);
      await fence.query("BEGIN; SET LOCAL lock_timeout='3s'");
      const locks = validLockedRelations((await fence.query(C.tablelist)).rows);
      await fence.query("LOCK TABLE " + locks.join(",") + " IN SHARE MODE");
    }
    await session.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await detectSchema(session, operation.version, verifiers);
    const before = await snapshot(session, operation.version, verifiers[operation.version]);
    const ticket = (await session.query("SELECT pg_export_snapshot() AS ticket")).rows[0].ticket;
    const dump = lab.pgExport(source, ticket);
    const tables = parsedArchive(lab, dump);
    check(tables.size === before.datasets.length &&
      before.datasets.every(row => tables.has(row.dataset) && tables.get(row.dataset).rows.length === row.rows),
    "LAB_ARCHIVE_DATASET_COVERAGE");
    const archivedTables = Object.fromEntries([...tables].map(([name, row]) => [name, tableSignature(row)]));
    await save("database.dump", dump);
    const objects = await store.capture(before.objects, async (item, bytes) => {
      check(verifyBytes(item, bytes) === sha256(bytes), "LAB_CAPTURE_HASH");
      await save(item.file, bytes);
    });
    verifyArchivedPlan(before.objects, objects);
    await store.verifyPrivateBucket();
    if (guard) await checkGuard(lab, operation, guard);
    return { before, objects, archivedTables };
  } finally {
    await session.query("ROLLBACK").catch(() => {});
    await session.end();
    if (fence) {
      await fence.query("ROLLBACK").catch(() => {});
      await fence.end();
    }
  }
}

async function restoreIdentity(lab, database) {
  const admin = await lab.connect("restore", "postgres");
  try { return (await admin.query("SELECT datname FROM pg_database WHERE datname=$1", [database])).rows.length === 1; }
  finally { await admin.end(); }
}

async function restore(lab, operation, manifest, extracted, verifiers) {
  const database = lab.restoreDatabase(operation.id);
  const store = lab.storage("restore", "lab-restore-" + operation.id);
  const admin = await lab.connect("restore", "postgres");
  try {
    check(!(await admin.query("SELECT datname FROM pg_database WHERE datname=$1", [database])).rows.length, "LAB_RESTORE_DESTINATION_EXISTS");
    // Reserve the bucket before starting the database write. No automatic retry follows an uncertain result.
    await store.createPrivate();
    await store.verifyPrivateBucket();
    await admin.query('CREATE DATABASE "' + database + '" TEMPLATE template0');
  } finally { await admin.end(); }
  lab.pgRestore(database, extracted["database.dump"]);
  restoreDatabaseAccess(sql => lab.localSql(database, sql), database, manifest.before.databaseAccess);
  for (const item of manifest.objects) await store.put(item, extracted[item.file]);
  return verifyRestore(lab, operation, manifest, extracted, verifiers);
}

async function verifyRestore(lab, operation, manifest, extracted, verifiers) {
  const database = lab.restoreDatabase(operation.id);
  check(await restoreIdentity(lab, database), "LAB_RESTORED_DATABASE_MISSING");
  const parity = compare(manifest.before, await observe(lab, "restore", database, operation.version, verifiers));
  const tableCount = archiveRows(parsedArchive(lab, extracted["database.dump"]), sql => lab.localSql(database, sql), manifest);
  check(tableCount === parity.datasets, "LAB_RESTORED_ARCHIVE_COUNT");
  const restored = await lab.storage("restore", "lab-restore-" + operation.id).readback(manifest.objects);
  return { ...parity, storageBytes: restored.bytes, storageHashMatches: restored.sha256Verified, privateStorage: restored.private,
    inventorySha256: digest({ database: manifest.before.datasets, storage: manifest.objects }),
    driveIndependentDownload: "NOT_EXECUTED", isolation: "DOCKER_INTERNAL", synthetic: true };
}

module.exports = { selectSchema, detectSchema, checkGuard, observe, preflight, capture, restore, verifyRestore };
