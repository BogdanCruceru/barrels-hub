import { createHash } from "node:crypto";
import { classifySchema } from "./database-initialization";
import { DevTestMigrationError } from "./migrate-devtest-v19";
import { applySchemaMigrationV24 } from "./schema-v24";
import type { SchemaExecutor } from "./schema-contract";

const fail = (code: string): never => { throw new DevTestMigrationError(code); };
const expectedV23Availability = "3a9544d5449afebf2a5495727b83a384cd4c24725811a1e949e3f8cab0bdf7c8";
const required = [
  '"public"."attachments"', '"public"."schema_migrations"', '"auth"."users"',
  '"storage"."objects"', '"storage"."buckets"',
  '"storage"."s3_multipart_uploads"', '"storage"."s3_multipart_uploads_parts"',
];

interface Relation { name: string; oid: string; canLock: boolean }

async function verifyV23Shape(db: SchemaExecutor) {
  const shape = (await db.query<{ definition: string; pdf: boolean }>(`
    SELECT pg_get_constraintdef(oid) AS definition,
      EXISTS (SELECT FROM pg_attribute WHERE attrelid=conrelid AND attname='pdf_filename' AND NOT attisdropped) AS pdf
    FROM pg_constraint WHERE conrelid='public.attachments'::regclass
      AND conname='attachments_available_check' AND convalidated
  `)).rows[0];
  if (!shape?.definition || shape.pdf ||
    createHash("sha256").update(shape.definition).digest("hex") !== expectedV23Availability) fail("V23_ATTACHMENT_SHAPE_MISMATCH");
}

async function verifyIdentity(db: SchemaExecutor, expectedDatabase: string) {
  const identity = (await db.query<{ name: string; version: number }>(
    "SELECT current_database() AS name, current_setting('server_version_num')::int AS version",
  )).rows[0];
  if (identity?.name !== expectedDatabase || identity.version < 170000 || identity.version >= 180000) {
    fail("RUNTIME_DATABASE_REJECTED");
  }
}

async function verifyFence(db: SchemaExecutor, relations: Relation[]) {
  const current = await inventory(db);
  if (JSON.stringify(current) !== JSON.stringify(relations)) fail("WRITER_FENCE_INVENTORY_CHANGED");
  const result = await db.query<{ owned: number; waiting: number }>(`
    SELECT count(DISTINCT relation) FILTER(WHERE pid=pg_backend_pid() AND granted
      AND mode IN ('ShareRowExclusiveLock','AccessExclusiveLock'))::int AS owned,
      count(*) FILTER(WHERE pid<>pg_backend_pid() AND NOT granted
        AND mode IN ('RowExclusiveLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock'))::int AS waiting
    FROM pg_locks WHERE locktype='relation' AND relation=ANY($1::oid[])
  `, [relations.map(relation => relation.oid)]);
  const locks = result.rows[0];
  if (!locks || locks.owned !== relations.length) throw new DevTestMigrationError("WRITER_FENCE_LOST");
  if (locks.waiting > 0) fail("CONCURRENT_WRITER_WAITING");
}

// The checkpoint includes the managed ledgers and unused vector relations as read-only data.
async function inventory(db: SchemaExecutor): Promise<Relation[]> {
  const relations = (await db.query<Relation>(`
    SELECT '"'||n.nspname||'"."'||c.relname||'"' AS name,c.oid::text AS oid,
      has_schema_privilege(n.oid,'USAGE') AND
      has_table_privilege(c.oid,'MAINTAIN,UPDATE,DELETE,TRUNCATE') AS "canLock"
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','auth','storage') AND c.relkind IN ('r','p')
      AND c.relpersistence<>'t'
      AND NOT (
        (n.nspname='auth' AND c.relname='schema_migrations')
        OR (n.nspname='storage' AND c.relname IN ('migrations','buckets_vectors','vector_indexes'))
      )
    ORDER BY n.nspname COLLATE "C",c.relname COLLATE "C"
  `)).rows;
  return relations;
}

export interface LegacyV24Fence {
  readonly snapshotId: string;
  readonly lockedRelations: number;
  abort(): Promise<void>;
  migrateAfterVerifiedCheckpoint(): Promise<void>;
}

/**
 * The caller owns a dedicated, target-bound connection and the external writer
 * exclusion. Keep this transaction open while pg_dump imports the snapshot,
 * Storage is captured, and the checkpoint is independently restored.
 */
export async function holdLegacyV24Fence(
  db: SchemaExecutor,
  expectedDatabase: string,
): Promise<LegacyV24Fence> {
  const relations = await inventory(db);
  if (required.some(name => !relations.some(relation => relation.name === name)) ||
    relations.some(relation => !/^"[a-zA-Z0-9_]+"\."[a-zA-Z0-9_]+"$/.test(relation.name))) {
    fail("WRITER_FENCE_INVENTORY_REJECTED");
  }
  if (relations.some(relation => !relation.canLock)) fail("WRITER_FENCE_PERMISSION_REQUIRED");
  await db.exec("BEGIN ISOLATION LEVEL READ COMMITTED");
  let snapshotId: string;
  try {
    await db.exec("SET LOCAL search_path=public,extensions; SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='10s'");
    await verifyIdentity(db, expectedDatabase);
    const lock = await db.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext('barrels-hub-schema-v24')) AS locked",
    );
    if (!lock.rows[0]?.locked) fail("SCHEMA_MIGRATION_IN_PROGRESS");
    await db.exec("LOCK TABLE " + relations.map(relation => relation.name).join(",") + " IN SHARE ROW EXCLUSIVE MODE");
    await verifyFence(db, relations);
    const state = await classifySchema(db, "postgres");
    if (state.origin !== "LEGACY" || state.version !== 23) fail("LEGACY_V23_REQUIRED");
    await verifyV23Shape(db);
    const result = await db.query<{ snapshot_id: string }>("SELECT pg_export_snapshot() AS snapshot_id");
    snapshotId = result.rows[0]?.snapshot_id ?? "";
    if (!/^[0-9A-F]+-[0-9A-F]+-[0-9]+$/i.test(snapshotId)) fail("CHECKPOINT_SNAPSHOT_REJECTED");
  } catch (failure) {
    try { await db.exec("ROLLBACK"); } catch { fail("CONNECTION_LOST_STATE_CHECK_REQUIRED"); }
    if (failure instanceof DevTestMigrationError) throw failure;
    fail("WRITER_FENCE_NOT_ACQUIRED");
  }

  let phase: "open" | "checking" | "closed" = "open";
  return {
    snapshotId: snapshotId!,
    lockedRelations: relations.length,
    async abort() {
      if (phase !== "open") fail("WRITER_FENCE_NOT_OPEN");
      phase = "closed";
      try { await db.exec("ROLLBACK"); } catch { fail("CONNECTION_LOST_STATE_CHECK_REQUIRED"); }
    },
    async migrateAfterVerifiedCheckpoint() {
      if (phase !== "open") fail("WRITER_FENCE_NOT_OPEN");
      phase = "checking";
      // A waiting writer leaves the fence in the caller's custody for reassessment.
      try { await verifyFence(db, relations); } catch (failure) { phase = "open"; throw failure; }
      phase = "closed";
      try {
        await applySchemaMigrationV24(db, true);
        const state = await classifySchema(db, "postgres");
        if (state.origin !== "LEGACY" || state.version !== 24) fail("V24_VERIFICATION_FAILED");
      } catch (failure) {
        try { await db.exec("ROLLBACK"); } catch { fail("CONNECTION_LOST_STATE_CHECK_REQUIRED"); }
        if (failure instanceof DevTestMigrationError) throw failure;
        fail("MIGRATION_FAILED_ROLLED_BACK");
      }
      try { await db.exec("COMMIT"); } catch { fail("COMMIT_OUTCOME_UNKNOWN"); }
    },
  };
}

/** A read-only probe on a fresh connection. This function never calls the migrator. */
export async function reconcileLegacyV24(db: SchemaExecutor, expectedDatabase: string): Promise<23 | 24> {
  await db.exec("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await db.exec("SET LOCAL search_path=public,extensions; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'");
    await verifyIdentity(db, expectedDatabase);
    const state = await classifySchema(db, "postgres");
    if (state.origin !== "LEGACY" || (state.version !== 23 && state.version !== 24)) return fail("MIGRATION_STATE_UNVERIFIED");
    if (state.version === 23) await verifyV23Shape(db);
    return state.version;
  } finally { await db.exec("ROLLBACK"); }
}
