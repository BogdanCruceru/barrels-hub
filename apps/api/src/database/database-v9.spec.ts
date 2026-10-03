import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Pool, type QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { AttachmentsRepository } from "../attachments/attachments.repository";
import {
  POSTGRES_SCHEMA_V9_LOCK_SQL,
  SCHEMA_MIGRATION_V9_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV9Internals {
  applySchemaMigrationV9(executor: MigrationExecutorForTest): Promise<void>;
  runSchemaMigrationV9(): Promise<void>;
  runSchemaMigrationV10(): Promise<void>;
  runSchemaMigrationV11(): Promise<void>;
  runSchemaMigrationV12(): Promise<void>;
  runSchemaMigrationV13(): Promise<void>;
  runSchemaMigrationV14(): Promise<void>;
  runSchemaMigrationV15(): Promise<void>;
  runSchemaMigrationV16(): Promise<void>;
}

interface TestEntities {
  requestId: string;
  taskId: string;
  userId: string;
}

interface AttachmentInput {
  blockageStartedAt?: string | null;
  id?: string;
  purpose?: string | null;
  role: "PROGRESS" | "REPORT" | "RESOLUTION";
  taskId?: string | null;
  target: "request" | "task";
  workRequestId?: string | null;
}

interface AttachmentSemanticRow extends QueryResultRow {
  attachment_purpose: string | null;
  attachment_role: string;
  blockage_started_at: Date | string | null;
  caption: string | null;
  id: string;
  status: string;
  task_id: string | null;
  work_request_id: string | null;
}

interface MigrationRow extends QueryResultRow {
  applied_at: Date | string;
  version: number;
}

interface LegacyAttachmentSnapshotRow extends QueryResultRow {
  attachment_role: "PROGRESS" | "REPORT" | "RESOLUTION";
  id: string;
}

const postgresTestUrl = process.env.BH103_V9_POSTGRES_URL;
const remotePostgresTestOptIn =
  process.env.BH103_V11_ALLOW_REMOTE_POSTGRES_TEST?.toLowerCase() === "true";

type PostgresTestTargetReason =
  | "allowed_local"
  | "allowed_remote_test"
  | "invalid_url"
  | "missing_url"
  | "remote_opt_in_required"
  | "source_not_test_only";

interface PostgresTestTarget {
  allowed: boolean;
  reason: PostgresTestTargetReason;
}

interface CreatedPostgresTestDatabase {
  connectionString: string;
  databaseName: string;
}

function classifyPostgresTestTarget(
  rawConnectionString: string | undefined,
  allowRemote: boolean,
): PostgresTestTarget {
  if (!rawConnectionString) return { allowed: false, reason: "missing_url" };

  let url: URL;
  try {
    url = new URL(rawConnectionString);
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return { allowed: false, reason: "invalid_url" };
  }

  const hostname = url.hostname.toLowerCase();
  if (!hostname) return { allowed: false, reason: "invalid_url" };

  let sourceDatabase: string;
  try {
    sourceDatabase = decodeURIComponent(url.pathname.replace(/^\//u, ""));
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
  const hasTestMarker = /(?:^|[-_])(test|testing|ci)(?:[-_]|$)/iu.test(sourceDatabase);
  const hasProductionMarker = /(?:^|[-_])(prod|production|live)(?:[-_]|$)/iu.test(sourceDatabase);
  if (!hasTestMarker || hasProductionMarker) {
    return { allowed: false, reason: "source_not_test_only" };
  }

  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]";
  if (isLoopback) return { allowed: true, reason: "allowed_local" };
  if (!allowRemote) return { allowed: false, reason: "remote_opt_in_required" };
  return { allowed: true, reason: "allowed_remote_test" };
}

const postgresTestTarget = classifyPostgresTestTarget(postgresTestUrl, remotePostgresTestOptIn);

function pgliteDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function internals(database: DatabaseService): DatabaseV9Internals {
  return database as unknown as DatabaseV9Internals;
}

function suppressV9(database: DatabaseService): () => void {
  const service = internals(database);
  const original = service.runSchemaMigrationV9.bind(database);
  const originalV10 = service.runSchemaMigrationV10.bind(database);
  const originalV11 = service.runSchemaMigrationV11.bind(database);
  const originalV12 = service.runSchemaMigrationV12.bind(database);
  const originalV13 = service.runSchemaMigrationV13.bind(database);
  const originalV14 = service.runSchemaMigrationV14.bind(database);
  const originalV15 = service.runSchemaMigrationV15.bind(database);
  const originalV16 = service.runSchemaMigrationV16.bind(database);
  service.runSchemaMigrationV9 = async () => undefined;
  service.runSchemaMigrationV10 = async () => undefined;
  service.runSchemaMigrationV11 = async () => undefined;
  service.runSchemaMigrationV12 = async () => undefined;
  service.runSchemaMigrationV13 = async () => undefined;
  service.runSchemaMigrationV14 = async () => undefined;
  service.runSchemaMigrationV15 = async () => undefined;
  service.runSchemaMigrationV16 = async () => undefined;
  return () => {
    service.runSchemaMigrationV9 = original;
    service.runSchemaMigrationV10 = originalV10;
    service.runSchemaMigrationV11 = originalV11;
    service.runSchemaMigrationV12 = originalV12;
    service.runSchemaMigrationV13 = originalV13;
    service.runSchemaMigrationV14 = originalV14;
    service.runSchemaMigrationV15 = originalV15;
    service.runSchemaMigrationV16 = originalV16;
  };
}

async function initializeAtV8(database: DatabaseService): Promise<void> {
  const restore = suppressV9(database);
  try {
    await database.onModuleInit();
  } finally {
    restore();
  }
}

async function insertEntities(database: DatabaseService): Promise<TestEntities> {
  const userId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const locationId = randomUUID();
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'V9 Test User', $2, 'test-only-hash', '["STAFF"]'::jsonb,
             $3::jsonb, $4, $4)`,
    [userId, `v9.${userId}`, JSON.stringify([locationId]), now],
  );
  await database.query(
    `INSERT INTO work_requests
       (id, reporter_id, idempotency_key, payload, created_at, updated_at)
     VALUES ($1, $2, $3, '{}'::jsonb, $4, $4)`,
    [requestId, userId, randomUUID(), now],
  );
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4, '{}'::jsonb, $5, $5)`,
    [taskId, requestId, userId, locationId, now],
  );
  return { requestId, taskId, userId };
}

async function insertAttachment(
  database: DatabaseService,
  entities: TestEntities,
  input: AttachmentInput,
): Promise<string> {
  const id = input.id ?? randomUUID();
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO attachments
       (id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
        staging_object_key, declared_mime_type, declared_size_bytes, attachment_role,
        attachment_purpose, blockage_started_at, caption, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'image/jpeg', 512, $7, $8, $9,
             'v9 synthetic', 'INITIATED', $10, $10)`,
    [
      id,
      input.workRequestId === undefined
        ? input.target === "request"
          ? entities.requestId
          : null
        : input.workRequestId,
      input.taskId === undefined
        ? input.target === "task"
          ? entities.taskId
          : null
        : input.taskId,
      entities.userId,
      randomUUID(),
      `quarantine/${id}/raw`,
      input.role,
      input.purpose ?? null,
      input.blockageStartedAt ?? null,
      now,
    ],
  );
  return id;
}

async function insertLegacyAttachment(
  database: DatabaseService,
  entities: TestEntities,
  role: "PROGRESS" | "REPORT" | "RESOLUTION",
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const requestTarget = role === "REPORT";
  await database.query(
    `INSERT INTO attachments
       (id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
        staging_object_key, declared_mime_type, declared_size_bytes, attachment_role,
        caption, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'image/jpeg', 512, $7,
             'legacy synthetic', 'INITIATED', $8, $8)`,
    [
      id,
      requestTarget ? entities.requestId : null,
      requestTarget ? null : entities.taskId,
      entities.userId,
      randomUUID(),
      `quarantine/${id}/raw`,
      role,
      now,
    ],
  );
  return id;
}

async function legacyAttachmentSnapshots(
  database: DatabaseService,
  ids: readonly string[],
): Promise<LegacyAttachmentSnapshotRow[]> {
  const result = await database.query<LegacyAttachmentSnapshotRow>(
    `SELECT id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
            staging_object_key, object_key, declared_mime_type, declared_size_bytes,
            detected_mime_type, normalized_mime_type, size_bytes, normalized_size_bytes,
            width, height, sha256, attachment_role, caption, status, failure_code,
            processing_attempt_count, created_at, updated_at, uploaded_at,
            processing_started_at, available_at, rejected_at, cancelled_at
     FROM attachments
     WHERE id = ANY($1::uuid[])
     ORDER BY id`,
    [ids],
  );
  return result.rows;
}

async function ledger(database: DatabaseService): Promise<number[]> {
  const result = await database.query<MigrationRow>(
    "SELECT version, applied_at FROM schema_migrations ORDER BY version",
  );
  return result.rows.map((row) => row.version);
}

async function columnCount(database: DatabaseService): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'attachments'
       AND column_name IN ('attachment_purpose', 'blockage_started_at')`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

describe("DatabaseService schema v9 blockage evidence", () => {
  it("keeps the two nullable v9 columns exact in the current 1..15 ledger", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await columnCount(database)).toBe(2);
      const columns = await database.query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(
        `SELECT column_name, data_type, is_nullable
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'attachments'
           AND column_name IN ('attachment_purpose', 'blockage_started_at')
         ORDER BY column_name`,
      );
      expect(columns.rows).toEqual([
        { column_name: "attachment_purpose", data_type: "text", is_nullable: "YES" },
        {
          column_name: "blockage_started_at",
          data_type: "timestamp with time zone",
          is_nullable: "YES",
        },
      ]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades 1..8 without changing legacy REPORT, PROGRESS, or RESOLUTION rows", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-upgrade-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV8(database);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      const entities = await insertEntities(database);
      const ids = await Promise.all(
        (["REPORT", "PROGRESS", "RESOLUTION"] as const).map((role) =>
          insertLegacyAttachment(database as DatabaseService, entities, role),
        ),
      );
      await database.onApplicationShutdown();

      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const rows = await database.query<AttachmentSemanticRow>(
        `SELECT id, work_request_id, task_id, attachment_role, attachment_purpose,
                blockage_started_at, caption, status
         FROM attachments
         WHERE id = ANY($1::uuid[])
         ORDER BY attachment_role`,
        [ids],
      );
      expect(rows.rows).toHaveLength(3);
      for (const row of rows.rows) {
        expect(row.attachment_purpose).toBeNull();
        expect(row.blockage_started_at).toBeNull();
        expect(row.caption).toBe("legacy synthetic");
        expect(row.status).toBe("INITIATED");
      }
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("enforces the complete purpose and blockage CHECK matrix", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-check-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const entities = await insertEntities(database);
      const blockedAt = new Date().toISOString();

      await expect(
        insertAttachment(database, entities, { role: "REPORT", target: "request" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, { role: "PROGRESS", target: "task" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, { role: "RESOLUTION", target: "task" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
        }),
      ).resolves.toBeTypeOf("string");

      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "REPORT",
          target: "request",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "RESOLUTION",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "UNKNOWN_PURPOSE",
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("is exactly once and preserves the v9 applied_at timestamp on restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-rerun-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const before = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations WHERE version = 9",
      );
      await database.onApplicationShutdown();
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const after = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations WHERE version = 9",
      );
      expect(after.rows).toHaveLength(1);
      expect(new Date(after.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(before.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back both columns and the marker after a controlled pre-marker failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV8(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV9.bind(database);
      service.applySchemaMigrationV9 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V9_SQL);
        throw new Error("controlled-v9-failure");
      };
      await expect(service.runSchemaMigrationV9()).rejects.toThrow("controlled-v9-failure");
      expect(await columnCount(database)).toBe(0);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

      service.applySchemaMigrationV9 = original;
      await service.runSchemaMigrationV9();
      expect(await columnCount(database)).toBe(2);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("keeps old v8 startup, inserts, and SELECT parsing compatible with a v9 database", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-old-code-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      await database.onApplicationShutdown();

      database = pgliteDatabase(dataDir);
      const restore = suppressV9(database);
      await database.onModuleInit();
      const entities = await insertEntities(database);
      const repository = new AttachmentsRepository(database);
      for (const role of ["REPORT", "PROGRESS", "RESOLUTION"] as const) {
        const id = randomUUID();
        const requestTarget = role === "REPORT";
        const saved = await repository.createInitiated({
          createdAt: new Date().toISOString(),
          declaredMimeType: "image/jpeg",
          declaredSizeBytes: 512,
          id,
          idempotencyKey: randomUUID(),
          role,
          stagingObjectKey: `quarantine/${id}/raw`,
          taskId: requestTarget ? undefined : entities.taskId,
          uploadedByUserId: entities.userId,
          workRequestId: requestTarget ? entities.requestId : undefined,
        });
        expect(saved.role).toBe(role);
      }
      expect(await repository.countForRequest(entities.requestId)).toBe(1);
      expect(await repository.countForTask(entities.taskId)).toBe(2);
      restore();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("keeps the ledger marker last and introduces no security or destructive SQL", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-order-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      const calls: string[] = [];
      const executor: MigrationExecutorForTest = {
        exec: async (sql) => {
          calls.push(sql);
        },
        query: async <Row extends QueryResultRow = QueryResultRow>() => ({
          rows: [{ exists: false }] as unknown as Row[],
        }),
      };
      await internals(database).applySchemaMigrationV9(executor);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toBe(SCHEMA_MIGRATION_V9_SQL);
      expect(calls[1]).toContain("INSERT INTO schema_migrations (version) VALUES (9)");
      expect(SCHEMA_MIGRATION_V9_SQL).not.toMatch(
        /\b(DELETE|DROP|GRANT|REVOKE|TRUNCATE|UPDATE)\b/iu,
      );
      expect(SCHEMA_MIGRATION_V9_SQL).not.toMatch(/ROW LEVEL SECURITY|DEFAULT PRIVILEGES/iu);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  });

  it("uses a dedicated PostgreSQL advisory transaction lock", () => {
    expect(POSTGRES_SCHEMA_V9_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V9_LOCK_SQL).toContain("barrels-hub-schema-v9");
  });

  it("fails closed when classifying optional real PostgreSQL v9 test targets", () => {
    expect(classifyPostgresTestTarget(undefined, false)).toEqual({
      allowed: false,
      reason: "missing_url",
    });
    expect(classifyPostgresTestTarget("not-a-url", true)).toEqual({
      allowed: false,
      reason: "invalid_url",
    });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@127.0.0.1/barrels_test", false),
    ).toEqual({ allowed: true, reason: "allowed_local" });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@localhost/production", false),
    ).toEqual({ allowed: false, reason: "source_not_test_only" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://private-user:private-password@db.example.test/barrels_test",
        false,
      ),
    ).toEqual({ allowed: false, reason: "remote_opt_in_required" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/production_test",
        true,
      ),
    ).toEqual({ allowed: false, reason: "source_not_test_only" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/barrels_test",
        true,
      ),
    ).toEqual({ allowed: true, reason: "allowed_remote_test" });
  });

  it("generates a fresh unmistakably test-only v9 database name instead of the source name", () => {
    const sourceDatabaseName = "barrels_test";
    const databaseName = createPostgresTestDatabaseName("bh103_v9_safety", sourceDatabaseName);
    expect(databaseName).not.toBe(sourceDatabaseName);
    expect(databaseName).toMatch(/^bh103_v9_safety_test_[a-f0-9]{32}$/u);
  });
});

function requirePostgresTestConnectionString(): string {
  if (!postgresTestTarget.allowed || !postgresTestUrl) {
    throw new Error("A safe PostgreSQL v9 test target is required.");
  }
  return postgresTestUrl;
}

function postgresSourceDatabaseName(connectionString: string): string {
  try {
    return decodeURIComponent(new URL(connectionString).pathname.replace(/^\//u, ""));
  } catch {
    throw new Error("A valid PostgreSQL v9 test target is required.");
  }
}

function createPostgresTestDatabaseName(prefix: string, sourceDatabaseName: string): string {
  if (!/^bh103_v9_[a-z0-9_]+$/u.test(prefix)) {
    throw new Error("PostgreSQL v9 test database prefix is unsafe.");
  }
  const databaseName = `${prefix}_test_${randomUUID().replaceAll("-", "")}`;
  if (
    databaseName === sourceDatabaseName ||
    !/^bh103_v9_[a-z0-9_]+_test_[a-f0-9]{32}$/u.test(databaseName)
  ) {
    throw new Error("PostgreSQL v9 generated test database name is unsafe.");
  }
  return databaseName;
}

function assertGeneratedPostgresTestDatabaseName(databaseName: string): void {
  if (!/^bh103_v9_[a-z0-9_]+_test_[a-f0-9]{32}$/u.test(databaseName)) {
    throw new Error("PostgreSQL v9 cleanup target is not a generated test database.");
  }
}

function postgresDatabaseUrl(adminConnectionString: string, databaseName: string): string {
  const url = new URL(adminConnectionString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function createPostgresTestDatabase(prefix: string): Promise<CreatedPostgresTestDatabase> {
  const adminConnectionString = requirePostgresTestConnectionString();
  const databaseName = createPostgresTestDatabaseName(
    prefix,
    postgresSourceDatabaseName(adminConnectionString),
  );
  const admin = new Pool({ connectionString: adminConnectionString });
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }
  return {
    connectionString: postgresDatabaseUrl(adminConnectionString, databaseName),
    databaseName,
  };
}

async function dropPostgresTestDatabase(databaseName: string): Promise<void> {
  assertGeneratedPostgresTestDatabaseName(databaseName);
  const admin = new Pool({ connectionString: requirePostgresTestConnectionString() });
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [databaseName],
    );
    await admin.query(`DROP DATABASE "${databaseName}"`);
  } catch {
    throw new Error("PostgreSQL v9 test database cleanup failed.");
  } finally {
    await admin.end();
  }
}

async function closeAndDropPostgresTestDatabase(
  created: CreatedPostgresTestDatabase,
  databases: (DatabaseService | undefined)[],
): Promise<void> {
  const shutdowns = await Promise.allSettled(databases.map((database) => close(database)));
  await dropPostgresTestDatabase(created.databaseName);
  if (shutdowns.some((shutdown) => shutdown.status === "rejected")) {
    throw new Error("PostgreSQL v9 test database shutdown failed before cleanup.");
  }
}

describe.skipIf(!postgresTestTarget.allowed)("PostgreSQL v9 migration proof", () => {
  it("keeps v9 exact in a fresh 1..14 database and preserves the v7/v8 security posture", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_fresh");
    const database = postgresDatabase(created.connectionString);
    try {
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const rls = await database.query<{ relforcerowsecurity: boolean; relrowsecurity: boolean }>(
        `SELECT relrowsecurity, relforcerowsecurity
         FROM pg_class
         WHERE oid = 'public.attachments'::regclass`,
      );
      expect(rls.rows[0]).toEqual({ relforcerowsecurity: false, relrowsecurity: true });
      const hardenedTables = await database.query<{
        relforcerowsecurity: boolean;
        relname: string;
        relrowsecurity: boolean;
      }>(
        `SELECT relname, relrowsecurity, relforcerowsecurity
         FROM pg_class
         WHERE relname IN (
           'attachments', 'audit_events', 'manager_notifications', 'outbox_events',
           'schema_migrations', 'tasks', 'users', 'work_requests'
         )
         ORDER BY relname`,
      );
      expect(hardenedTables.rows).toHaveLength(8);
      for (const table of hardenedTables.rows) {
        expect(table.relrowsecurity, table.relname).toBe(true);
        expect(table.relforcerowsecurity, table.relname).toBe(false);
      }
      const directGrants = await database.query<{ count: string | number }>(
        `SELECT count(*) AS count
         FROM information_schema.role_table_grants
         WHERE table_schema = 'public'
           AND table_name = 'attachments'
           AND grantee IN ('anon', 'authenticated')`,
      );
      expect(Number(directGrants.rows[0]?.count ?? 0)).toBe(0);
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 60_000);

  it("enforces the complete constraint matrix in real PostgreSQL", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_check");
    const database = postgresDatabase(created.connectionString);
    try {
      await database.onModuleInit();
      const entities = await insertEntities(database);
      const blockedAt = new Date().toISOString();
      await expect(
        insertAttachment(database, entities, { role: "REPORT", target: "request" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, { role: "PROGRESS", target: "task" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, { role: "RESOLUTION", target: "task" }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
        }),
      ).resolves.toBeTypeOf("string");
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "request",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
          taskId: null,
          workRequestId: null,
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
          workRequestId: entities.requestId,
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "REPORT",
          target: "request",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "BLOCKAGE_EVIDENCE",
          role: "RESOLUTION",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          purpose: "BLOCKAGE_EVIDENCE",
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
      await expect(
        insertAttachment(database, entities, {
          blockageStartedAt: blockedAt,
          purpose: "UNKNOWN_PURPOSE",
          role: "PROGRESS",
          target: "task",
        }),
      ).rejects.toThrow();
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 60_000);

  it("upgrades real PostgreSQL 1..8 without data or privilege drift", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_upgrade");
    let database = postgresDatabase(created.connectionString);
    try {
      await initializeAtV8(database);
      const entities = await insertEntities(database);
      const ids = await Promise.all(
        (["REPORT", "PROGRESS", "RESOLUTION"] as const).map((role) =>
          insertLegacyAttachment(database, entities, role),
        ),
      );
      const legacyBefore = await legacyAttachmentSnapshots(database, ids);
      expect(legacyBefore).toHaveLength(3);
      const defaultsBefore = await database.query<{ definition: string }>(
        `SELECT pg_get_userbyid(defaclrole) || ':' || defaclobjtype::text || ':' || coalesce(defaclacl::text, '')
           AS definition
         FROM pg_default_acl
         ORDER BY 1`,
      );
      await database.onApplicationShutdown();

      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const legacyAfter = await legacyAttachmentSnapshots(database, ids);
      expect(legacyAfter).toHaveLength(3);
      for (const role of ["REPORT", "PROGRESS", "RESOLUTION"] as const) {
        expect(legacyAfter.find((row) => row.attachment_role === role)).toEqual(
          legacyBefore.find((row) => row.attachment_role === role),
        );
      }
      const v9Columns = await database.query<AttachmentSemanticRow>(
        `SELECT id, work_request_id, task_id, attachment_role, attachment_purpose,
                blockage_started_at, caption, status
         FROM attachments
         WHERE id = ANY($1::uuid[])
         ORDER BY id`,
        [ids],
      );
      expect(v9Columns.rows).toHaveLength(3);
      for (const row of v9Columns.rows) {
        expect(row.attachment_purpose).toBeNull();
        expect(row.blockage_started_at).toBeNull();
      }
      const defaultsAfter = await database.query<{ definition: string }>(
        `SELECT pg_get_userbyid(defaclrole) || ':' || defaclobjtype::text || ':' || coalesce(defaclacl::text, '')
           AS definition
         FROM pg_default_acl
         ORDER BY 1`,
      );
      expect(defaultsAfter.rows).toEqual(defaultsBefore.rows);
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 60_000);

  it("serializes concurrent 1..8 starters and applies v9 exactly once", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_concurrent");
    let preparation: DatabaseService | undefined;
    let first: DatabaseService | undefined;
    let second: DatabaseService | undefined;
    try {
      preparation = postgresDatabase(created.connectionString);
      await initializeAtV8(preparation);
      await preparation.onApplicationShutdown();
      preparation = undefined;

      first = postgresDatabase(created.connectionString);
      second = postgresDatabase(created.connectionString);
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      const marker = await first.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 9",
      );
      expect(Number(marker.rows[0]?.count ?? 0)).toBe(1);
      expect(await ledger(first)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await columnCount(first)).toBe(2);
    } finally {
      await closeAndDropPostgresTestDatabase(created, [preparation, first, second]);
    }
  }, 60_000);

  it("rolls back real PostgreSQL DDL and marker on controlled failure", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_rollback");
    const database = postgresDatabase(created.connectionString);
    try {
      await initializeAtV8(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV9.bind(database);
      service.applySchemaMigrationV9 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V9_SQL);
        throw new Error("controlled-postgres-v9-failure");
      };
      await expect(service.runSchemaMigrationV9()).rejects.toThrow(
        "controlled-postgres-v9-failure",
      );
      expect(await columnCount(database)).toBe(0);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

      service.applySchemaMigrationV9 = original;
      await service.runSchemaMigrationV9();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 60_000);

  it("keeps the v8 application data path compatible with a real v9 database", async () => {
    const created = await createPostgresTestDatabase("bh103_v9_old_code");
    let database = postgresDatabase(created.connectionString);
    try {
      await database.onModuleInit();
      await database.onApplicationShutdown();

      database = postgresDatabase(created.connectionString);
      suppressV9(database);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const entities = await insertEntities(database);
      const repository = new AttachmentsRepository(database);
      for (const role of ["REPORT", "PROGRESS", "RESOLUTION"] as const) {
        const id = randomUUID();
        const requestTarget = role === "REPORT";
        const saved = await repository.createInitiated({
          createdAt: new Date().toISOString(),
          declaredMimeType: "image/jpeg",
          declaredSizeBytes: 512,
          id,
          idempotencyKey: randomUUID(),
          role,
          stagingObjectKey: `quarantine/${id}/raw`,
          taskId: requestTarget ? undefined : entities.taskId,
          uploadedByUserId: entities.userId,
          workRequestId: requestTarget ? entities.requestId : undefined,
        });
        expect(saved.role).toBe(role);
      }
      expect(await repository.countForRequest(entities.requestId)).toBe(1);
      expect(await repository.countForTask(entities.taskId)).toBe(2);
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 60_000);
});
