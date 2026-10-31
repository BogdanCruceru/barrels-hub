import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import {
  POSTGRES_SCHEMA_V10_LOCK_SQL,
  SCHEMA_MIGRATION_V10_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV10Internals {
  applySchemaMigrationV10(executor: MigrationExecutorForTest): Promise<void>;
  runSchemaMigrationV10(): Promise<void>;
}

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function internals(database: DatabaseService): DatabaseV10Internals {
  return database as unknown as DatabaseV10Internals;
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

async function expectMalformedV10StartupFailure(
  database: DatabaseService,
  dataDir: string,
): Promise<DatabaseService> {
  await database.onApplicationShutdown();
  const restarted = createDatabase(dataDir);
  await expect(restarted.onModuleInit()).rejects.toThrow(
    "Schema migration v10 invariant verification failed",
  );
  const marker = await restarted.query<{ count: string | number }>(
    "SELECT count(*) AS count FROM schema_migrations WHERE version = 10",
  );
  expect(Number(marker.rows[0]?.count ?? 0)).toBe(1);
  return restarted;
}

describe("DatabaseService schema v10 blocked follow-up", () => {
  it("declares the additive nullable column, partial due index, and PostgreSQL advisory lock", () => {
    expect(SCHEMA_MIGRATION_V10_SQL).toContain(
      "ADD COLUMN IF NOT EXISTS blocked_review_at timestamptz NULL",
    );
    expect(SCHEMA_MIGRATION_V10_SQL).toContain("ON public.tasks (blocked_review_at, id)");
    expect(SCHEMA_MIGRATION_V10_SQL).toContain("blocked_review_at IS NOT NULL");
    expect(SCHEMA_MIGRATION_V10_SQL).toContain("payload->>'status' = 'BLOCKED'");
    expect(SCHEMA_MIGRATION_V10_SQL).not.toMatch(/\bUPDATE\b|\bCHECK\b/);
    expect(POSTGRES_SCHEMA_V10_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V10_LOCK_SQL).toContain("barrels-hub-schema-v10");
  });

  it("keeps v10 exact in the current 1..15 ledger and verifies its canonical column and index", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const ledger = await database.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(ledger.rows.map((row) => row.version)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
      ]);
      const column = await database.query<{
        column_default: string | null;
        data_type: string;
        is_nullable: string;
      }>(
        `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tasks'
           AND column_name = 'blocked_review_at'`,
      );
      expect(column.rows).toEqual([
        { column_default: null, data_type: "timestamp with time zone", is_nullable: "YES" },
      ]);
      const index = await database.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = 'tasks'
           AND indexname = 'tasks_blocked_review_due_idx'`,
      );
      expect(index.rows[0]?.indexdef).toContain("(blocked_review_at, id)");
      expect(index.rows[0]?.indexdef).toContain("blocked_review_at IS NOT NULL");
      expect(index.rows[0]?.indexdef).toContain("status");
      expect(index.rows[0]?.indexdef).toContain("BLOCKED");
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("does not backfill an existing task and preserves the v10 marker exactly once", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-rerun-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DELETE FROM schema_migrations WHERE version = 10");
      await database.query("DROP INDEX tasks_blocked_review_due_idx");
      await database.query("ALTER TABLE tasks DROP COLUMN blocked_review_at");
      const requestId = randomUUID();
      const taskId = randomUUID();
      const userId = randomUUID();
      const locationId = randomUUID();
      const createdAt = new Date().toISOString();
      await database.query(
        `INSERT INTO work_requests
           (id, reporter_id, idempotency_key, payload, created_at, updated_at)
         VALUES ($1, $2, $3, '{}'::jsonb, now(), now())`,
        [requestId, userId, randomUUID()],
      );
      await database.query(
        `INSERT INTO tasks
           (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [
          taskId,
          requestId,
          userId,
          locationId,
          JSON.stringify({
            assigneeId: userId,
            assigneeName: "Legacy operator",
            blockReason: "Legacy blockage",
            blockedAt: createdAt,
            code: "BT-LEGACY-V10",
            createdAt,
            description: "Legacy blocked task preserved through v10.",
            id: taskId,
            locationId,
            sourceRequestCode: "BH-LEGACY-V10",
            sourceRequestId: requestId,
            status: "BLOCKED",
            title: "Legacy task",
            updatedAt: createdAt,
          }),
          createdAt,
        ],
      );
      await internals(database).runSchemaMigrationV10();
      const before = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 10",
      );
      await database.onApplicationShutdown();
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const after = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 10",
      );
      const task = await database.query<{ blocked_review_at: Date | string | null }>(
        "SELECT blocked_review_at FROM tasks WHERE id = $1",
        [taskId],
      );
      expect(task.rows[0]?.blocked_review_at).toBeNull();
      // Preserve the historical v10 assertions, then execute real v17/v18 startup
      // before asking the current repository to project its new Task columns.
      await database.upgradeToCurrentSchema();
      expect(await database.schemaState()).toMatchObject({ origin: "LEGACY", version: 20 });
      expect((await database.query("SELECT applied_at FROM schema_migrations WHERE version = 10")).rows)
        .toEqual(after.rows);
      await expect(
        new WorkRequestsRepository(database).findTaskById(taskId),
      ).resolves.toMatchObject({
        blockedReviewAt: null,
        id: taskId,
        status: "BLOCKED",
      });
      expect(after.rows).toHaveLength(1);
      expect(new Date(after.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(before.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it.each([
    [
      "missing column",
      [
        "DROP INDEX tasks_blocked_review_due_idx",
        "ALTER TABLE tasks DROP COLUMN blocked_review_at",
      ],
    ],
    [
      "wrong column type",
      [
        "DROP INDEX tasks_blocked_review_due_idx",
        "ALTER TABLE tasks ALTER COLUMN blocked_review_at TYPE text",
      ],
    ],
    ["non-nullable column", ["ALTER TABLE tasks ALTER COLUMN blocked_review_at SET NOT NULL"]],
    ["column default", ["ALTER TABLE tasks ALTER COLUMN blocked_review_at SET DEFAULT now()"]],
    ["missing index", ["DROP INDEX tasks_blocked_review_due_idx"]],
  ] as const)(
    "rejects marker-present v10 with a %s during real startup",
    async (_case, sql) => {
      const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-marker-invalid-"));
      let database: DatabaseService | undefined;
      try {
        database = createDatabase(dataDir);
        await database.onModuleInit();
        for (const statement of sql) await database.query(statement);
        database = await expectMalformedV10StartupFailure(database, dataDir);
      } finally {
        await close(database);
        rmSync(dataDir, { force: true, recursive: true });
      }
    },
    60_000,
  );

  it.each([
    [
      "wrong key order",
      `CREATE INDEX tasks_blocked_review_due_idx
         ON public.tasks (id, blocked_review_at)
         WHERE blocked_review_at IS NOT NULL AND payload->>'status' = 'BLOCKED'`,
    ],
    [
      "missing second key",
      `CREATE INDEX tasks_blocked_review_due_idx
         ON public.tasks (blocked_review_at)
         WHERE blocked_review_at IS NOT NULL AND payload->>'status' = 'BLOCKED'`,
    ],
    [
      "missing status predicate",
      `CREATE INDEX tasks_blocked_review_due_idx
         ON public.tasks (blocked_review_at, id)
         WHERE blocked_review_at IS NOT NULL`,
    ],
    [
      "wrong status predicate",
      `CREATE INDEX tasks_blocked_review_due_idx
         ON public.tasks (blocked_review_at, id)
         WHERE blocked_review_at IS NOT NULL AND payload->>'status' = 'IN_PROGRESS'`,
    ],
    [
      "extra restrictive predicate",
      `CREATE INDEX tasks_blocked_review_due_idx
         ON public.tasks (blocked_review_at, id)
         WHERE blocked_review_at IS NOT NULL
           AND payload->>'status' = 'BLOCKED'
           AND location_id IS NOT NULL`,
    ],
  ] as const)(
    "rejects a marker-present same-name index with %s",
    async (_case, indexSql) => {
      const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-index-invalid-"));
      let database: DatabaseService | undefined;
      try {
        database = createDatabase(dataDir);
        await database.onModuleInit();
        await database.query("DROP INDEX tasks_blocked_review_due_idx");
        await database.query(indexSql);
        database = await expectMalformedV10StartupFailure(database, dataDir);
      } finally {
        await close(database);
        rmSync(dataDir, { force: true, recursive: true });
      }
    },
    60_000,
  );

  it("rejects an incompatible pre-existing blocked_review_at column without recording v10", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-incompatible-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DELETE FROM schema_migrations WHERE version = 10");
      await database.query("DROP INDEX tasks_blocked_review_due_idx");
      await database.query("ALTER TABLE tasks DROP COLUMN blocked_review_at");
      await database.query("ALTER TABLE tasks ADD COLUMN blocked_review_at text NULL");

      await expect(internals(database).runSchemaMigrationV10()).rejects.toThrow(
        "Schema migration v10 invariant verification failed",
      );
      const column = await database.query<{ data_type: string }>(
        `SELECT data_type FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tasks'
           AND column_name = 'blocked_review_at'`,
      );
      const marker = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 10",
      );
      expect(column.rows).toEqual([{ data_type: "text" }]);
      expect(Number(marker.rows[0]?.count ?? 0)).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rejects a marker-absent incompatible same-name index without recording v10", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-index-before-marker-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DELETE FROM schema_migrations WHERE version = 10");
      await database.query("DROP INDEX tasks_blocked_review_due_idx");
      await database.query(
        `CREATE INDEX tasks_blocked_review_due_idx
           ON public.tasks (blocked_review_at, id)
           WHERE blocked_review_at IS NOT NULL`,
      );

      await expect(internals(database).runSchemaMigrationV10()).rejects.toThrow(
        "Schema migration v10 invariant verification failed",
      );
      const marker = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 10",
      );
      expect(Number(marker.rows[0]?.count ?? 0)).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back the v10 column, index, and marker after a controlled failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v10-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DELETE FROM schema_migrations WHERE version = 10");
      await database.query("DROP INDEX tasks_blocked_review_due_idx");
      await database.query("ALTER TABLE tasks DROP COLUMN blocked_review_at");
      const service = internals(database);
      const original = service.applySchemaMigrationV10.bind(database);
      service.applySchemaMigrationV10 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V10_SQL);
        throw new Error("controlled-v10-failure");
      };
      await expect(service.runSchemaMigrationV10()).rejects.toThrow("controlled-v10-failure");
      const column = await database.query<{ count: string | number }>(
        `SELECT count(*) AS count FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tasks'
           AND column_name = 'blocked_review_at'`,
      );
      const marker = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 10",
      );
      expect(Number(column.rows[0]?.count ?? 0)).toBe(0);
      expect(Number(marker.rows[0]?.count ?? 0)).toBe(0);
      service.applySchemaMigrationV10 = original;
      await service.runSchemaMigrationV10();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);
});
