import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Pool, type QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { AttachmentsRepository } from "../attachments/attachments.repository";
import {
  DatabaseService,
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
  service.runSchemaMigrationV9 = async () => undefined;
  service.runSchemaMigrationV10 = async () => undefined;
  return () => {
    service.runSchemaMigrationV9 = original;
    service.runSchemaMigrationV10 = originalV10;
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
  it("creates a fresh exact 1..9 ledger with only the two nullable v9 columns", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v9-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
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
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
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
});

function postgresDatabaseUrl(databaseName: string): string {
  if (!postgresTestUrl) throw new Error("BH103_V9_POSTGRES_URL is required.");
  const url = new URL(postgresTestUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function createPostgresTestDatabase(prefix: string): Promise<string> {
  if (!postgresTestUrl) throw new Error("BH103_V9_POSTGRES_URL is required.");
  const databaseName = `${prefix}_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: postgresTestUrl });
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }
  return postgresDatabaseUrl(databaseName);
}

describe.skipIf(!postgresTestUrl)("PostgreSQL v9 migration proof", () => {
  it("applies fresh 1..9 and preserves the v7/v8 RLS and revoke posture", async () => {
    const database = postgresDatabase(await createPostgresTestDatabase("bh103_v9_fresh"));
    try {
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
      await database.onApplicationShutdown();
    }
  }, 60_000);

  it("enforces the complete constraint matrix in real PostgreSQL", async () => {
    const database = postgresDatabase(await createPostgresTestDatabase("bh103_v9_check"));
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
      await database.onApplicationShutdown();
    }
  }, 60_000);

  it("upgrades real PostgreSQL 1..8 without data or privilege drift", async () => {
    const databaseUrl = await createPostgresTestDatabase("bh103_v9_upgrade");
    let database = postgresDatabase(databaseUrl);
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

      database = postgresDatabase(databaseUrl);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
      await database.onApplicationShutdown();
    }
  }, 60_000);

  it("serializes concurrent 1..8 starters and applies v9 exactly once", async () => {
    const databaseUrl = await createPostgresTestDatabase("bh103_v9_concurrent");
    const preparation = postgresDatabase(databaseUrl);
    await initializeAtV8(preparation);
    await preparation.onApplicationShutdown();

    const first = postgresDatabase(databaseUrl);
    const second = postgresDatabase(databaseUrl);
    try {
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      const marker = await first.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 9",
      );
      expect(Number(marker.rows[0]?.count ?? 0)).toBe(1);
      expect(await ledger(first)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(await columnCount(first)).toBe(2);
    } finally {
      await Promise.all([first.onApplicationShutdown(), second.onApplicationShutdown()]);
    }
  }, 60_000);

  it("rolls back real PostgreSQL DDL and marker on controlled failure", async () => {
    const database = postgresDatabase(await createPostgresTestDatabase("bh103_v9_rollback"));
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
      await database.onApplicationShutdown();
    }
  }, 60_000);

  it("keeps the v8 application data path compatible with a real v9 database", async () => {
    const databaseUrl = await createPostgresTestDatabase("bh103_v9_old_code");
    let database = postgresDatabase(databaseUrl);
    try {
      await database.onModuleInit();
      await database.onApplicationShutdown();

      database = postgresDatabase(databaseUrl);
      suppressV9(database);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
      await database.onApplicationShutdown();
    }
  }, 60_000);
});
