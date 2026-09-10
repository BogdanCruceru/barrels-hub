import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  POSTGRES_SCHEMA_V8_LOCK_SQL,
  POSTGRES_SCHEMA_V8_SECURITY_SQL,
  SCHEMA_MIGRATION_V8_SQL,
} from "./database.service";

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface IndexRow extends QueryResultRow {
  indexname: string;
}

interface MigrationRow extends QueryResultRow {
  applied_at: Date | string;
  version: number;
}

interface TestEntities {
  requestId: string;
  taskId: string;
  userId: string;
}

interface TestAttachment {
  availableAt?: string | null;
  declaredSizeBytes?: number;
  detectedMimeType?: string | null;
  height?: number | null;
  id?: string;
  idempotencyKey?: string;
  normalizedMimeType?: string | null;
  normalizedSizeBytes?: number | null;
  objectKey?: string | null;
  role?: string;
  sha256?: string | null;
  sizeBytes?: number | null;
  stagingObjectKey?: string;
  status?: string;
  taskId?: string | null;
  uploadedByUserId?: string;
  width?: number | null;
  workRequestId?: string | null;
}

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function suppressV9(database: DatabaseService): void {
  (
    database as unknown as {
      runSchemaMigrationV9(): Promise<void>;
      runSchemaMigrationV10(): Promise<void>;
      runSchemaMigrationV11(): Promise<void>;
      runSchemaMigrationV12(): Promise<void>;
      runSchemaMigrationV13(): Promise<void>;
      runSchemaMigrationV14(): Promise<void>;
    }
  ).runSchemaMigrationV9 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV10(): Promise<void>;
    }
  ).runSchemaMigrationV10 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV11(): Promise<void>;
    }
  ).runSchemaMigrationV11 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV12(): Promise<void>;
    }
  ).runSchemaMigrationV12 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV13(): Promise<void>;
    }
  ).runSchemaMigrationV13 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV14(): Promise<void>;
    }
  ).runSchemaMigrationV14 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV15(): Promise<void>;
    }
  ).runSchemaMigrationV15 = async () => undefined;
  (
    database as unknown as {
      runSchemaMigrationV16(): Promise<void>;
    }
  ).runSchemaMigrationV16 = async () => undefined;
}

async function insertEntities(database: DatabaseService): Promise<TestEntities> {
  const userId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'Attachment Test', $2, 'test-hash', '["STAFF"]'::jsonb, '[]'::jsonb, $3, $3)`,
    [userId, `attachment.${userId}`, now],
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
    [taskId, requestId, userId, randomUUID(), now],
  );
  return { requestId, taskId, userId };
}

async function insertAttachment(
  database: DatabaseService,
  entities: TestEntities,
  input: TestAttachment = {},
): Promise<void> {
  const id = input.id ?? randomUUID();
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO attachments
       (id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
        staging_object_key, object_key, declared_mime_type, declared_size_bytes,
        detected_mime_type, normalized_mime_type, size_bytes, normalized_size_bytes,
        width, height, sha256, attachment_role, status, available_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'image/jpeg', $8, $9, $10, $11, $12,
             $13, $14, $15, $16, $17, $18, $19, $19)`,
    [
      id,
      input.workRequestId === undefined ? entities.requestId : input.workRequestId,
      input.taskId ?? null,
      input.uploadedByUserId ?? entities.userId,
      input.idempotencyKey ?? randomUUID(),
      input.stagingObjectKey ?? `quarantine/${id}/raw`,
      input.objectKey ?? null,
      input.declaredSizeBytes ?? 1024,
      input.detectedMimeType ?? null,
      input.normalizedMimeType ?? null,
      input.sizeBytes ?? null,
      input.normalizedSizeBytes ?? null,
      input.width ?? null,
      input.height ?? null,
      input.sha256 ?? null,
      input.role ?? "REPORT",
      input.status ?? "INITIATED",
      input.availableAt ?? null,
      now,
    ],
  );
}

describe("DatabaseService schema v8 attachments", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v8-"));
  let database = createDatabase(dataDir);
  let entities: TestEntities;

  beforeAll(async () => {
    await database.onModuleInit();
    entities = await insertEntities(database);
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("creates v8 once with the required indexes", async () => {
    const versions = await database.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 8",
    );
    const indexes = await database.query<IndexRow>(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'attachments'`,
    );
    expect(Number(versions.rows[0]?.count)).toBe(1);
    expect(indexes.rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "attachments_work_request_created_idx",
        "attachments_task_created_idx",
        "attachments_status_updated_idx",
        "attachments_uploader_idempotency_unique",
      ]),
    );
  });

  it("can restart without rerunning v8", async () => {
    await database.onApplicationShutdown();
    database = createDatabase(dataDir);
    await database.onModuleInit();
    const versions = await database.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 8",
    );
    expect(Number(versions.rows[0]?.count)).toBe(1);
  }, 60_000);

  it("enforces exactly one target and all foreign keys", async () => {
    await expect(
      insertAttachment(database, entities, { taskId: entities.taskId }),
    ).rejects.toThrow();
    await expect(insertAttachment(database, entities, { workRequestId: null })).rejects.toThrow();
    await expect(
      insertAttachment(database, entities, { workRequestId: randomUUID() }),
    ).rejects.toThrow();
    await expect(
      insertAttachment(database, entities, { uploadedByUserId: randomUUID() }),
    ).rejects.toThrow();
  });

  it("enforces role, status, size, dimensions and pixel constraints", async () => {
    await expect(insertAttachment(database, entities, { role: "DOCUMENT" })).rejects.toThrow();
    await expect(insertAttachment(database, entities, { status: "UPLOADING" })).rejects.toThrow();
    await expect(insertAttachment(database, entities, { declaredSizeBytes: 0 })).rejects.toThrow();
    await expect(
      insertAttachment(database, entities, { declaredSizeBytes: 10_485_761 }),
    ).rejects.toThrow();
    await expect(insertAttachment(database, entities, { sizeBytes: 0 })).rejects.toThrow();
    await expect(insertAttachment(database, entities, { width: -1 })).rejects.toThrow();
    await expect(
      insertAttachment(database, entities, { height: 5_000, width: 5_000 }),
    ).rejects.toThrow();
  });

  it("enforces the AVAILABLE invariant", async () => {
    await expect(insertAttachment(database, entities, { status: "AVAILABLE" })).rejects.toThrow();
    await expect(
      insertAttachment(database, entities, {
        availableAt: new Date().toISOString(),
        detectedMimeType: "image/jpeg",
        height: 800,
        normalizedMimeType: "image/jpeg",
        normalizedSizeBytes: 80_000,
        objectKey: `objects/${randomUUID()}/image.jpg`,
        sha256: "a".repeat(64),
        status: "AVAILABLE",
        width: 1200,
      }),
    ).resolves.toBeUndefined();
  });

  it("enforces persistent uploader idempotency", async () => {
    const idempotencyKey = randomUUID();
    await insertAttachment(database, entities, { idempotencyKey });
    await expect(insertAttachment(database, entities, { idempotencyKey })).rejects.toThrow();
  });
});

describe("DatabaseService v7 to v8 upgrade and rollback", () => {
  it("upgrades a production-like database marked through security v7", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v8-upgrade-"));
    const initialDatabase = createDatabase(dataDir);
    suppressV9(initialDatabase);
    await initialDatabase.onModuleInit();
    const v3Before = await initialDatabase.query<MigrationRow>(
      "SELECT version, applied_at FROM schema_migrations WHERE version = 3",
    );
    const v7Before = await initialDatabase.query<MigrationRow>(
      "SELECT version, applied_at FROM schema_migrations WHERE version = 7",
    );
    await initialDatabase.query("DROP TABLE attachments");
    await initialDatabase.query("DELETE FROM schema_migrations WHERE version = 8");
    const before = await initialDatabase.query<MigrationRow>(
      "SELECT version, applied_at FROM schema_migrations ORDER BY version",
    );
    expect(before.rows.map((migration) => migration.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    await initialDatabase.onApplicationShutdown();

    const database = createDatabase(dataDir);
    await database.onModuleInit();
    const after = await database.query<MigrationRow>(
      "SELECT version, applied_at FROM schema_migrations ORDER BY version",
    );
    expect(after.rows.map((migration) => migration.version)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
    ]);
    expect(new Date(after.rows[2]?.applied_at ?? "").toISOString()).toBe(
      new Date(v3Before.rows[0]?.applied_at ?? "").toISOString(),
    );
    expect(new Date(after.rows[6]?.applied_at ?? "").toISOString()).toBe(
      new Date(v7Before.rows[0]?.applied_at ?? "").toISOString(),
    );
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  }, 60_000);

  it("rolls back v8 DDL when its transaction fails", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v8-rollback-"));
    const pglite = new PGlite(dataDir);
    await pglite.waitReady;
    await pglite.exec(`
      CREATE TABLE schema_migrations (version integer PRIMARY KEY);
      CREATE TABLE work_requests (id uuid PRIMARY KEY);
      CREATE TABLE tasks (id uuid PRIMARY KEY);
      CREATE TABLE users (id uuid PRIMARY KEY);
      BEGIN;
    `);
    await pglite.exec(SCHEMA_MIGRATION_V8_SQL);
    await expect(pglite.exec("SELECT * FROM table_that_does_not_exist")).rejects.toThrow();
    await pglite.exec("ROLLBACK");
    const tables = await pglite.query<CountRow>(
      `SELECT count(*) AS count FROM information_schema.tables
       WHERE table_name = 'attachments'`,
    );
    expect(Number(tables.rows[0]?.count)).toBe(0);
    await pglite.close();
    rmSync(dataDir, { force: true, recursive: true });
  }, 30_000);
});

describe("PostgreSQL-only v8 protections", () => {
  it("uses a distinct advisory transaction lock", () => {
    expect(POSTGRES_SCHEMA_V8_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V8_LOCK_SQL).toContain("barrels-hub-schema-v8");
  });

  it("enables RLS, revokes direct roles and does not force RLS", () => {
    expect(POSTGRES_SCHEMA_V8_SECURITY_SQL).toContain(
      "ALTER TABLE attachments ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V8_SECURITY_SQL).toContain(
      "REVOKE ALL PRIVILEGES ON TABLE attachments FROM anon",
    );
    expect(POSTGRES_SCHEMA_V8_SECURITY_SQL).toContain(
      "REVOKE ALL PRIVILEGES ON TABLE attachments FROM authenticated",
    );
    expect(POSTGRES_SCHEMA_V8_SECURITY_SQL).not.toContain("FORCE ROW LEVEL SECURITY");
  });
});
