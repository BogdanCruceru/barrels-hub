"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createRequire } = require("node:module");
const { check, canonical, sha256, digest, fileProof } = require("./local-files.cjs");
const { checkGuard, assertCapture } = require("./trust.cjs");
const C = require("./helpers/catalog.cjs");
const { snapshot, compare } = require("./helpers/checkpoint.cjs");
const { planStorage, verifyArchivedPlan, verifyBytes } = require("./helpers/photo-storage.cjs");
const { parseDump, tableSignature } = require("./helpers/archive-tables.cjs");
const { archiveRows } = require("./helpers/verify-rows.cjs");
const { restoreDatabaseAccess } = require("./helpers/database-access.cjs");
const { maxPayload } = require("./archive.cjs");
const { devtestCheckpointObjects } = require("./helpers/s3.cjs");
const { releaseModule } = require("./profiles.cjs");
const app = createRequire(path.resolve(__dirname, "../../apps/api/package.json"));
const run = promisify(execFile);
const devtestManagedRelations = new Set([
  "auth.schema_migrations", "realtime.schema_migrations", "storage.buckets_vectors",
  "storage.migrations", "storage.vector_indexes",
]);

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

function validLockedRelations(relations) {
  check(relations.length && relations.every(row => /^[a-z_][a-z0-9_]*$/.test(row.schema) &&
    /^[a-z_][a-z0-9_]*$/.test(row.name) && /^[1-9][0-9]{0,9}$/.test(row.oid)),
  "LAB_LOCK_RELATION_BOUNDARY");
  return relations.map(row => 'ONLY "' + row.schema + '"."' + row.name + '"');
}

// Release B's fail-fast PostgreSQL fence. It owns relation locks, not API, cron or Storage admission.
async function openCheckpointFence(holder, observer, { allowDevtestManagedRelations = false } = {}) {
  const identity = "SELECT pid, backend_start::text AS boot, xact_start::text AS xact " +
    "FROM pg_stat_activity WHERE pid=$1 AND datname=current_database() AND xact_start IS NOT NULL";
  const inventory = async client => {
    const sql = allowDevtestManagedRelations
      ? "SELECT relations.*, has_table_privilege(oid::oid,'MAINTAIN,UPDATE,DELETE,TRUNCATE') AS can_share FROM (" +
        C.tablelist + ") relations ORDER BY schema COLLATE \"C\", name COLLATE \"C\""
      : C.tablelist;
    return (await client.query(sql)).rows.map(({ schema, name, oid, can_share }) => ({
      schema, name, oid, ...(allowDevtestManagedRelations ? { can_share } : {}),
    }));
  };
  await holder.query("BEGIN");
  try {
    const expected = await inventory(holder);
    validLockedRelations(expected);
    const managed = allowDevtestManagedRelations ? expected.filter(row => row.can_share !== true) : [];
    check(managed.every(row => row.can_share === false && devtestManagedRelations.has(row.schema + "." + row.name)),
      "LAB_CHECKPOINT_LOCK_PERMISSION");
    const lockable = expected.filter(row => !managed.includes(row));
    // Release B checks provider-owned relations separately under the external
    // writer exclusion. All other relations still require a held SHARE lock.
    const readManaged = async () => managed.length ? (await observer.query(C.rowSQL(managed))).rows : [];
    const originalManaged = await readManaged();
    const statement = "LOCK TABLE " + validLockedRelations(lockable).join(",") + " IN SHARE MODE NOWAIT";
    try { await holder.query(statement); }
    catch (error) {
      if (error?.code === "55P03") throw Error("LAB_CHECKPOINT_RELATION_BUSY");
      if (error?.code === "42501") throw Error("LAB_CHECKPOINT_LOCK_PERMISSION");
      throw error;
    }
    const pids = (await holder.query("SELECT pg_backend_pid() AS pid")).rows;
    const pid = pids[0]?.pid;
    check(Number.isSafeInteger(pid) && pid > 0, "LAB_CHECKPOINT_FENCE_LOST");
    const { rows: [original] } = await observer.query(identity, [pid]);
    check(original?.boot && original.xact, "LAB_CHECKPOINT_FENCE_LOST");
    const oids = lockable.map(row => row.oid).sort();
    const allOids = expected.map(row => row.oid);
    const verify = async () => {
      const current = (await observer.query(identity, [pid])).rows;
      check(current.length === 1 && canonical(original) === canonical(current[0]), "LAB_CHECKPOINT_FENCE_LOST");
      check(canonical(await inventory(observer)) === canonical(expected), "LAB_CHECKPOINT_SURFACE_CHANGED");
      const { rows: locks } = await observer.query(
        "SELECT relation::text AS oid,virtualtransaction AS transaction FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) " +
        "AND pid=$1 AND mode='ShareLock' AND granted AND relation=ANY($2::oid[])", [pid, oids]);
      check(canonical(locks.map(row => row.oid).sort()) === canonical(oids) &&
        locks.every(row => row.transaction === locks[0]?.transaction && row.transaction),
        "LAB_CHECKPOINT_FENCE_LOST");
      const queued = (await observer.query("SELECT EXISTS (SELECT FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) " +
        "AND relation=ANY($1::oid[]) AND (NOT granted OR (relation=ANY($2::oid[]) " +
        "AND mode NOT IN ('AccessShareLock','RowShareLock','ShareLock')))) AS waiting",
        [allOids, managed.map(row => row.oid)])).rows[0];
      check(queued?.waiting === false, "LAB_CHECKPOINT_WRITER_WAITING");
      check(canonical(await readManaged()) === canonical(originalManaged), "LAB_CHECKPOINT_MANAGED_RELATION_CHANGED");
    };
    await verify();
    return { verify, close: () => holder.query("ROLLBACK") };
  } catch (error) {
    await holder.query("ROLLBACK").catch(() => {});
    throw error;
  }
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
  return { tables: parseDump(data, toc).t, sqlBytes: Buffer.byteLength(data) };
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
async function preflight(lab, operation, verifiers, priorGuard, restoreFromCopy = false, inspectWriters) {
  check(lab.guardNetwork() === lab.networkId, "LAB_NETWORK_REPLACED");
  const guard = await (inspectWriters ? inspectWriters() : checkGuard(lab, operation, priorGuard));
  // Existing copies and the hosted checkout use the conservative payload reservation.
  const bytes = restoreFromCopy || inspectWriters ? maxPayload : await sourceCapacity(lab, operation, verifiers);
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
    schemaEvidence: restoreFromCopy ? "CHECKPOINT_READBACK_REQUIRED" : inspectWriters ? "CAPTURE_REQUIRED" : "SOURCE_OBSERVED",
    sourceBucket: restoreFromCopy ? "NOT_READ_DURING_RESTORE" : inspectWriters ? "CAPTURE_REQUIRED" : "PRIVATE",
    restore: "ISOLATED_POSTGRES_AND_MINIO", network: "DOCKER_INTERNAL",
    hosted: inspectWriters ? "CAPTURE_REQUIRED" : "NOT_EXECUTED" };
}

async function capture(lab, operation, verifiers, guard, save) {
  const source = lab.sourceDatabase(operation.version);
  const store = lab.storage("source", "lab-source-v" + operation.version);
  const session = await lab.connect("source", source);
  let holder, observer, fence;
  try {
    if (guard) {
      await checkGuard(lab, operation, guard);
      holder = await lab.connect("source", source);
      observer = await lab.connect("source", source);
      fence = await openCheckpointFence(holder, observer);
    }
    return await captureSnapshot({ session, store, version: operation.version, verifiers, save,
      exportDump: ticket => lab.pgExport(source, ticket), inspectArchive: (dump, output) => lab.pgArchive(dump, output),
      async verifyWriters() {
        if (fence) {
          await fence.verify();
          await checkGuard(lab, operation, guard);
        }
      },
    });
  } finally {
    if (fence) await fence.close().catch(() => {});
    await Promise.allSettled([session, observer, holder].filter(Boolean).map(client => client.end()));
  }
}

async function captureSnapshot({ session, store, version, verifiers, exportDump, inspectArchive, verifyWriters, save }) {
  await verifyWriters();
  await store.verifyPrivateBucket();
  await session.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await detectSchema(session, version, verifiers);
    const before = await snapshot(session, version, verifiers[version]);
    const ticket = (await session.query("SELECT pg_export_snapshot() AS ticket")).rows[0]?.ticket;
    check(/^[0-9a-f]{8}-[0-9a-f]{8}-[0-9]+$/i.test(ticket ?? ""), "LAB_SNAPSHOT_TICKET");
    await verifyWriters();
    const dump = await exportDump(ticket);
    ensurePayloadBound(dump.length);
    const { tables, sqlBytes } = parsedArchive({ pgArchive: inspectArchive }, dump);
    const plan = planStorage(before.storage);
    check(canonical(plan) === canonical(before.objects), "LAB_POSTGRES_STORAGE_PLAN_MISMATCH");
    ensurePayloadBound(dump.length + plan.reduce((sum, item) => sum + item.bytes, 0));
    check(tables.size === before.datasets.length &&
      before.datasets.every(row => tables.has(row.dataset) && tables.get(row.dataset).rows.length === row.rows),
    "LAB_ARCHIVE_DATASET_COVERAGE");
    const archivedTables = Object.fromEntries([...tables].map(([name, row]) => [name, tableSignature(row)]));
    await save("database.dump", dump);
    const objects = await store.capture(plan, async (item, bytes) => {
      check(verifyBytes(item, bytes) === sha256(bytes), "LAB_CAPTURE_HASH");
      await save(item.file, bytes);
    });
    verifyArchivedPlan(plan, objects);
    const sequenceList = (await session.query(C.seqList)).rows;
    const sequences = sequenceList.length ? (await session.query(C.seqSQL(sequenceList))).rows : [];
    check(canonical(sequences) === canonical(before.sequences), "LAB_CHECKPOINT_SEQUENCES_CHANGED");
    await store.verifyPrivateBucket();
    await verifyWriters();
    return { before, objects, archivedTables, databaseSqlBytes: sqlBytes };
  } finally {
    await session.query("ROLLBACK").catch(() => {});
  }
}

function devtestDatabaseSettings(databaseUrl) {
  const { supabaseProjectId } = releaseModule("release-operational-evidence").approvedReleaseTarget("development-test");
  let source, user, password;
  try {
    source = new URL(databaseUrl);
    user = decodeURIComponent(source.username);
    password = decodeURIComponent(source.password);
  } catch { throw Error("LAB_DEVTEST_DATABASE_BINDING"); }
  const exactPooler = source.hostname === "aws-1-eu-west-1.pooler.supabase.com" && user === "postgres." + supabaseProjectId;
  const exactDirect = source.hostname === "db." + supabaseProjectId + ".supabase.co" && user === "postgres";
  check(["postgres:", "postgresql:"].includes(source.protocol) && (exactPooler || exactDirect) &&
    (!source.port || source.port === "5432") && source.pathname === "/postgres" &&
    password && !/[\u0000\r\n]/.test(password) && !source.hash &&
    [...source.searchParams.keys()].every(key => key === "sslmode") &&
    source.searchParams.getAll("sslmode").length <= 1, "LAB_DEVTEST_DATABASE_BINDING");
  return { host: source.hostname, user, password, port: 5432, database: "postgres" };
}

async function inspectDevtestWriterSurface(observer, owned) {
  const { rows: [surface] } = await observer.query(
    "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' " +
    "AND backend_xid IS NOT NULL AND NOT(pid=ANY($1::int[]))) AS other_writers, " +
    "EXISTS (SELECT FROM pg_prepared_xacts WHERE database=current_database()) AS prepared, " +
    "EXISTS (SELECT FROM pg_subscription WHERE subenabled) AS subscriptions, " +
    "EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron') AS cron, " +
    "EXISTS (SELECT FROM storage.s3_multipart_uploads) AS multipart, " +
    "EXISTS (SELECT FROM storage.s3_multipart_uploads_parts) AS multipart_parts, " +
    "EXISTS (SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime') AS published, " +
    "EXISTS (SELECT FROM realtime.subscription) AS realtime_subscriptions, " +
    "EXISTS (SELECT FROM auth.sessions) AS provider_auth_sessions, " +
    "EXISTS (SELECT FROM storage.buckets_vectors) AS vector_buckets, " +
    "EXISTS (SELECT FROM storage.vector_indexes) AS vector_indexes, " +
    "EXISTS (SELECT FROM storage.buckets_analytics) AS analytics_buckets, " +
    "EXISTS (SELECT FROM storage.bucket_lifecycle_states) AS lifecycle_states, " +
    "EXISTS (SELECT FROM storage.lifecycle_abandoned_artifacts) AS lifecycle_artifacts, " +
    "EXISTS (SELECT FROM storage.buckets WHERE lifecycle_configuration IS NOT NULL " +
    "AND lifecycle_configuration::jsonb NOT IN ('null'::jsonb,'{}'::jsonb,'[]'::jsonb)) AS lifecycle_rules, " +
    "EXISTS (SELECT FROM public.attachments WHERE status NOT IN ('AVAILABLE','REJECTED','CANCELLED','FAILED','DELETED')) AS uploads_open, " +
    "EXISTS (SELECT FROM public.push_deliveries WHERE status IN ('PENDING','PROCESSING')) AS push_pending", [owned]);
  check(surface && Object.values(surface).every(value => value === false), "LAB_DEVTEST_DATABASE_WRITERS_PRESENT");
}

/**
 * Capture the fixed Development/Test source under the same exported snapshot used by pg_dump.
 * The caller must independently verify that API traffic, provider work and signed uploads
 * remain closed. The PostgreSQL relation locks cover only the capture transaction.
 */
async function captureDevtestCheckpoint({ databaseUrl, s3, caFile, lab, verifiers, verifyWriters, save }) {
  const settings = devtestDatabaseSettings(databaseUrl);
  const pgDump = path.join(process.env.ProgramFiles || "C:\\Program Files", "PostgreSQL/17/bin/pg_dump.exe");
  const ca = regular(caFile, 16 * 1024);
  check(sha256(ca) === "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7",
    "LAB_DEVTEST_CA_UNVERIFIED");
  check(process.platform === "win32" && path.isAbsolute(caFile) && fs.existsSync(pgDump), "LAB_DEVTEST_PG_TOOL");
  const Client = app("pg").Client;
  const clients = [];
  let store, fence, observer;
  const ensureWriters = async () => {
    check(await verifyWriters() === true, "LAB_DEVTEST_EXTERNAL_WRITER_FENCE");
    if (observer) await inspectDevtestWriterSurface(observer, clients.map(client => client.processID));
    if (fence) await fence.verify();
  };
  const connect = async name => {
    const client = new Client({ ...settings, application_name: name, ssl: { ca, rejectUnauthorized: true, servername: settings.host },
      connectionTimeoutMillis: 8_000, statement_timeout: 90_000, keepAlive: true });
    clients.push(client);
    client.on("error", () => {});
    await client.connect();
    check(client.connection.stream.authorized === true && client.connection.stream.servername === settings.host,
      "LAB_DEVTEST_TLS_UNVERIFIED");
    const { rows: [identity] } = await client.query("SELECT current_user='postgres' AND session_user='postgres' " +
      "AND current_database()='postgres' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AS expected");
    check(identity?.expected === true, "LAB_DEVTEST_DATABASE_BINDING");
    return client;
  };
  try {
    await ensureWriters();
    const holder = await connect("barrelhub_checkpoint_guard");
    observer = await connect("barrelhub_checkpoint_observer");
    fence = await openCheckpointFence(holder, observer, { allowDevtestManagedRelations: true });
    const session = await connect("barrelhub_checkpoint_reader");
    store = devtestCheckpointObjects(app("@aws-sdk/client-s3"), s3);
    return await captureSnapshot({ session, store, version: 23, verifiers, verifyWriters: ensureWriters, save,
      inspectArchive: (dump, output) => lab.pgArchive(dump, output),
      async exportDump(ticket) {
        try {
          const result = await run(pgDump, ["--format=custom", "--no-password", "--snapshot=" + ticket, "--lock-wait-timeout=3s"], {
            encoding: "buffer", windowsHide: true, timeout: 100_000, maxBuffer: maxPayload,
            env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
              PGHOST: settings.host, PGPORT: String(settings.port), PGUSER: settings.user, PGPASSWORD: settings.password,
              PGDATABASE: settings.database, PGSSLMODE: "verify-full", PGSSLROOTCERT: caFile, PGCONNECT_TIMEOUT: "8",
              PGAPPNAME: "barrelhub_checkpoint_dump", PGOPTIONS: "-c default_transaction_read_only=on -c statement_timeout=90000" },
          });
          check(result.stdout?.length > 100 && sha256(regular(caFile, 16 * 1024)) === sha256(ca), "LAB_DEVTEST_DUMP_FAILED");
          return result.stdout;
        } catch { throw Error("LAB_DEVTEST_DUMP_FAILED"); }
      },
    });
  } catch (error) {
    if (/^(?:LAB_|PARITY_|VAULT_|S3_|APPLICATION_|FOREIGN_KEY_|PUSH_)[A-Z0-9_]+$/.test(error?.message ?? "")) throw error;
    throw Error("LAB_DEVTEST_SOURCE_UNVERIFIED");
  } finally {
    store?.destroy();
    if (fence) await fence.close().catch(() => {});
    await Promise.allSettled(clients.map(client => client.end()));
  }
}


function ensurePayloadBound(bytes) {
  check(Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= maxPayload, "LAB_CHECKPOINT_PAYLOAD_BOUND");
}

function verifyStoragePlan(manifest, postgres = manifest.before, extracted = null) {
  const plan = planStorage(postgres.storage);
  check(canonical(plan) === canonical(postgres.objects), "LAB_POSTGRES_STORAGE_PLAN_MISMATCH");
  verifyArchivedPlan(plan, manifest.objects);
  const files = Object.keys(manifest.files).sort();
  check(canonical(files) === canonical(["database.dump", ...manifest.objects.map(item => item.file)].sort()),
    "LAB_CHECKPOINT_INVENTORY");
  for (const object of manifest.objects) {
    check(canonical(manifest.files[object.file]) === canonical({ bytes: object.bytes, sha256: object.sha256 }),
      "LAB_STORAGE_FILE_PROOF");
    if (extracted) verifyBytes(object, extracted[object.file]);
  }
  if (extracted) {
    check(Buffer.isBuffer(extracted["database.dump"]) &&
      canonical(fileProof(extracted["database.dump"])) === canonical(manifest.files["database.dump"]), "LAB_DATABASE_FILE_PROOF");
  }
}

async function restoreIdentity(lab, database) {
  const admin = await lab.connect("restore", "postgres");
  try { return (await admin.query("SELECT datname FROM pg_database WHERE datname=$1", [database])).rows.length === 1; }
  finally { await admin.end(); }
}

async function restore(lab, operation, manifest, extracted, verifiers, revalidateCheckpoint) {
  verifyStoragePlan(manifest, manifest.before, extracted);
  await (revalidateCheckpoint ? revalidateCheckpoint() : assertCapture(lab, operation, digest(manifest)));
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
  return verifyRestore(lab, operation, manifest, extracted, verifiers, revalidateCheckpoint);
}

async function verifyRestore(lab, operation, manifest, extracted, verifiers, revalidateCheckpoint) {
  const database = lab.restoreDatabase(operation.id);
  check(await restoreIdentity(lab, database), "LAB_RESTORED_DATABASE_MISSING");
  const revalidate = revalidateCheckpoint ?? (() => assertCapture(lab, operation, digest(manifest)));
  await revalidate();
  verifyStoragePlan(manifest, manifest.before, extracted);
  const observed = await observe(lab, "restore", database, operation.version, verifiers);
  verifyStoragePlan(manifest, observed);
  const parity = compare(manifest.before, observed);
  const { tables } = parsedArchive(lab, extracted["database.dump"]);
  const tableCount = archiveRows(tables, sql => lab.localSql(database, sql), manifest);
  check(tableCount === parity.datasets, "LAB_RESTORED_ARCHIVE_COUNT");
  const restored = await lab.storage("restore", "lab-restore-" + operation.id).readback(manifest.objects);
  await revalidate();
  return { ...parity, storageBytes: restored.bytes, storageHashMatches: restored.sha256Verified, privateStorage: restored.private,
    inventorySha256: digest({ database: manifest.before.datasets, storage: manifest.objects }),
    driveIndependentDownload: "NOT_EXECUTED", isolation: "DOCKER_INTERNAL", synthetic: !revalidateCheckpoint };
}

module.exports = { selectSchema, detectSchema, checkGuard, observe, preflight, capture, captureDevtestCheckpoint, devtestDatabaseSettings,
  openCheckpointFence, restore, verifyRestore, verifyStoragePlan, ensurePayloadBound };
