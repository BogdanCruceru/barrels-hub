import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import {
  POSTGRES_SCHEMA_V14_LOCK_SQL,
  SCHEMA_MIGRATION_V14_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV14Internals {
  applySchemaMigrationV14(
    executor: MigrationExecutorForTest,
    includePostgresSecurity: boolean,
  ): Promise<void>;
  runSchemaMigrationV14(): Promise<void>;
  runSchemaMigrationV15(): Promise<void>;
  runSchemaMigrationV16(): Promise<void>;
}

interface TaskSentinel {
  requestId: string;
  taskId: string;
  userId: string;
}

interface TaskSnapshotRow extends QueryResultRow {
  assignee_id: string;
  blocked_review_at: Date | string | null;
  created_at: Date | string;
  due_at: Date | string | null;
  location_id: string;
  payload: Record<string, unknown>;
  source_request_id: string;
  updated_at: Date | string;
}

const barrelsPubId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const restaurantNavaId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";

const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_v14",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function pgliteDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function internals(database: DatabaseService): DatabaseV14Internals {
  return database as unknown as DatabaseV14Internals;
}

async function initializeAtV13(database: DatabaseService): Promise<void> {
  const service = internals(database);
  const original = service.runSchemaMigrationV14.bind(database);
  const originalV15 = service.runSchemaMigrationV15.bind(database);
  const originalV16 = service.runSchemaMigrationV16.bind(database);
  service.runSchemaMigrationV14 = async () => undefined;
  service.runSchemaMigrationV15 = async () => undefined;
  service.runSchemaMigrationV16 = async () => undefined;
  try {
    await database.onModuleInit();
  } finally {
    service.runSchemaMigrationV14 = original;
    service.runSchemaMigrationV15 = originalV15;
    service.runSchemaMigrationV16 = originalV16;
  }
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

async function ledger(database: DatabaseService): Promise<number[]> {
  const result = await database.query<{ version: number }>(
    "SELECT version FROM schema_migrations ORDER BY version",
  );
  return result.rows.map((row) => row.version);
}

async function taskCount(database: DatabaseService): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    "SELECT count(*) AS count FROM tasks",
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function insertTaskSentinel(database: DatabaseService): Promise<TaskSentinel> {
  const requestId = randomUUID();
  const taskId = randomUUID();
  const userId = randomUUID();
  const createdAt = "2034-01-02T03:04:05.000Z";
  const dueAt = "2034-01-03T03:04:05.000Z";
  const blockedReviewAt = "2034-01-02T07:04:05.000Z";
  await database.query(
    `INSERT INTO work_requests
       (id, reporter_id, idempotency_key, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
    [
      requestId,
      userId,
      `v14-${requestId}`,
      JSON.stringify({ locationId: barrelsPubId, sentinel: "v14-request" }),
      createdAt,
    ],
  );
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, due_at, blocked_review_at,
        payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8)`,
    [
      taskId,
      requestId,
      userId,
      barrelsPubId,
      dueAt,
      blockedReviewAt,
      JSON.stringify({
        assigneeId: userId,
        assigneeName: "V14 operator",
        blockedReviewAt,
        code: "BT-V14-SENTINEL",
        createdAt,
        description: "Task preserved exactly while v14 adds its nullable relationship.",
        dueAt,
        id: taskId,
        locationId: barrelsPubId,
        sourceRequestCode: "BH-V14-SENTINEL",
        sourceRequestId: requestId,
        status: "BLOCKED",
        title: "V14 sentinel",
        updatedAt: createdAt,
      }),
      createdAt,
    ],
  );
  return { requestId, taskId, userId };
}

async function taskSnapshot(database: DatabaseService, taskId: string): Promise<TaskSnapshotRow> {
  const result = await database.query<TaskSnapshotRow>(
    `SELECT source_request_id, assignee_id, location_id, due_at, blocked_review_at,
            payload, created_at, updated_at
     FROM tasks
     WHERE id = $1`,
    [taskId],
  );
  const row = result.rows[0];
  if (!row) throw new Error("V14 task sentinel is missing.");
  return {
    ...row,
    blocked_review_at: row.blocked_review_at ? new Date(row.blocked_review_at).toISOString() : null,
    created_at: new Date(row.created_at).toISOString(),
    due_at: row.due_at ? new Date(row.due_at).toISOString() : null,
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

async function insertDivisionMapping(
  database: DatabaseService,
  locationId = barrelsPubId,
): Promise<{ divisionId: string; mappingId: string }> {
  const divisionId = randomUUID();
  const mappingId = randomUUID();
  await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, 'V14 Division')", [
    divisionId,
    `V14_${divisionId.replaceAll("-", "").toUpperCase()}`,
  ]);
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [mappingId, locationId, divisionId],
  );
  return { divisionId, mappingId };
}

async function expectForeignKeyError(action: Promise<unknown>): Promise<void> {
  await expect(action).rejects.toMatchObject({ code: "23503" });
}

async function expectRestrictError(action: Promise<unknown>): Promise<void> {
  try {
    await action;
    throw new Error("Expected a RESTRICT violation.");
  } catch (error) {
    expect(["23001", "23503"]).toContain((error as { code?: string }).code);
  }
}

async function expectMarkerPresentDriftRejected(mutationSql: string | string[]): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-drift-"));
  let database: DatabaseService | undefined;
  try {
    database = pgliteDatabase(dataDir);
    await database.onModuleInit();
    for (const statement of Array.isArray(mutationSql) ? mutationSql : [mutationSql]) {
      await database.query(statement);
    }
    await database.onApplicationShutdown();
    database = pgliteDatabase(dataDir);
    await expect(database.onModuleInit()).rejects.toThrow(
      "Schema migration v14 invariant verification failed",
    );
    expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  } finally {
    await close(database);
    rmSync(dataDir, { force: true, recursive: true });
  }
}

describe("DatabaseService schema v14 responsible division foundation", () => {
  it("creates the exact nullable task relationship on clean start with ledger 1..14", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-clean-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const column = await database.query<{
        column_default: string | null;
        data_type: string;
        is_nullable: string;
      }>(`
        SELECT data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'tasks'
          AND column_name = 'responsible_division_id'
      `);
      expect(column.rows).toEqual([
        { column_default: null, data_type: "uuid", is_nullable: "YES" },
      ]);
      const constraints = await database.query<{ conname: string; confdeltype: string }>(`
        SELECT conname, confdeltype::text
        FROM pg_constraint
        WHERE conrelid = 'public.tasks'::regclass
          AND conname LIKE 'tasks_%responsible_division%_fkey'
        ORDER BY conname
      `);
      expect(constraints.rows).toEqual([
        { confdeltype: "r", conname: "tasks_location_responsible_division_fkey" },
        { confdeltype: "r", conname: "tasks_responsible_division_id_fkey" },
      ]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades v13 without backfill or changing any existing task field", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-upgrade-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV13(database);
      const sentinel = await insertTaskSentinel(database);
      const before = await taskSnapshot(database, sentinel.taskId);
      const countBefore = await taskCount(database);
      await internals(database).runSchemaMigrationV14();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
      expect(await taskCount(database)).toBe(countBefore);
      expect(await taskSnapshot(database, sentinel.taskId)).toEqual(before);
      const relation = await database.query<{
        payload_contains_relation: boolean;
        responsible_division_id: string | null;
      }>(
        `SELECT responsible_division_id, payload ? 'responsibleDivisionId' AS payload_contains_relation
         FROM tasks WHERE id = $1`,
        [sentinel.taskId],
      );
      expect(relation.rows).toEqual([
        { payload_contains_relation: false, responsible_division_id: null },
      ]);
      // The migration assertions above exercise v14 alone. The current repository
      // additionally projects v16/v18 relations, so finish real startup before its read.
      await internals(database).runSchemaMigrationV15();
      await internals(database).runSchemaMigrationV16();
      await database.upgradeToCurrentSchema();
      expect(await database.schemaState()).toMatchObject({ origin: "LEGACY", version: 20 });
      expect(await taskSnapshot(database, sentinel.taskId)).toEqual(before);
      await expect(
        new WorkRequestsRepository(database).findTaskById(sentinel.taskId),
      ).resolves.toMatchObject({
        id: sentinel.taskId,
        responsibleDivisionId: null,
      });
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("accepts null and same-location mappings while rejecting invalid relationships", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-integrity-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const first = await insertTaskSentinel(database);
      const second = await insertTaskSentinel(database);
      const local = await insertDivisionMapping(database);
      const remote = await insertDivisionMapping(database, restaurantNavaId);

      await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
        first.taskId,
        local.divisionId,
      ]);
      await database.query("UPDATE tasks SET responsible_division_id = NULL WHERE id = $1", [
        second.taskId,
      ]);
      await expectForeignKeyError(
        database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
          second.taskId,
          remote.divisionId,
        ]),
      );
      await expectForeignKeyError(
        database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
          second.taskId,
          randomUUID(),
        ]),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("preserves references after deactivation and restricts mapping and division deletion", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-lifecycle-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const sentinel = await insertTaskSentinel(database);
      const { divisionId, mappingId } = await insertDivisionMapping(database);
      await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
        sentinel.taskId,
        divisionId,
      ]);
      await database.query("UPDATE location_divisions SET active = false WHERE id = $1", [
        mappingId,
      ]);
      await database.query("UPDATE divisions SET active = false WHERE id = $1", [divisionId]);
      const relation = await database.query<{ responsible_division_id: string }>(
        "SELECT responsible_division_id FROM tasks WHERE id = $1",
        [sentinel.taskId],
      );
      expect(relation.rows).toEqual([{ responsible_division_id: divisionId }]);
      await expectRestrictError(
        database.query("DELETE FROM location_divisions WHERE id = $1", [mappingId]),
      );
      await expectRestrictError(
        database.query("DELETE FROM divisions WHERE id = $1", [divisionId]),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("restarts without reapplying v14 and preserves the relationship", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-restart-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const sentinel = await insertTaskSentinel(database);
      const { divisionId } = await insertDivisionMapping(database);
      await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
        sentinel.taskId,
        divisionId,
      ]);
      const repository = new WorkRequestsRepository(database);
      await database.upgradeToCurrentSchema();
      expect(await database.schemaState()).toMatchObject({ origin: "LEGACY", version: 20 });
      const current = await repository.findTaskById(sentinel.taskId);
      if (!current) throw new Error("V14 task sentinel is missing from the repository.");
      await expect(
        repository.updateTask({
          ...current,
          title: "V14 sentinel updated without changing its division",
          updatedAt: "2034-01-02T04:04:05.000Z",
        }),
      ).resolves.toMatchObject({ responsibleDivisionId: divisionId });
      const payload = await database.query<{ contains_relation: boolean }>(
        "SELECT payload ? 'responsibleDivisionId' AS contains_relation FROM tasks WHERE id = $1",
        [sentinel.taskId],
      );
      expect(payload.rows).toEqual([{ contains_relation: false }]);
      const markerBefore = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 14",
      );
      await database.onApplicationShutdown();
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const markerAfter = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 14",
      );
      expect(new Date(markerAfter.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(markerBefore.rows[0]?.applied_at ?? 0).toISOString(),
      );
      await expect(
        new WorkRequestsRepository(database).findTaskById(sentinel.taskId),
      ).resolves.toMatchObject({ responsibleDivisionId: divisionId });
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back both DDL and marker after a controlled pre-marker failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV13(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV14.bind(database);
      service.applySchemaMigrationV14 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V14_SQL);
        throw new Error("controlled-v14-failure");
      };
      await expect(service.runSchemaMigrationV14()).rejects.toThrow("controlled-v14-failure");
      const state = await database.query<{
        column_count: string | number;
        marker_count: string | number;
      }>(`
        SELECT (
                 SELECT count(*) FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'tasks'
                   AND column_name = 'responsible_division_id'
               ) AS column_count,
               (SELECT count(*) FROM schema_migrations WHERE version = 14) AS marker_count
      `);
      expect(state.rows[0]).toEqual({ column_count: 0, marker_count: 0 });
      service.applySchemaMigrationV14 = original;
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails closed for column-only and constraint-only partial states", async () => {
    for (const partialStatements of [
      ["ALTER TABLE tasks ADD COLUMN responsible_division_id uuid NULL"],
      [
        "ALTER TABLE tasks ADD COLUMN responsible_division_id uuid NULL",
        `ALTER TABLE tasks
           ADD CONSTRAINT tasks_responsible_division_id_fkey
           FOREIGN KEY (responsible_division_id)
           REFERENCES divisions(id) ON DELETE RESTRICT`,
      ],
    ]) {
      const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-partial-"));
      let database: DatabaseService | undefined;
      try {
        database = pgliteDatabase(dataDir);
        await initializeAtV13(database);
        for (const statement of partialStatements) await database.query(statement);
        await expect(internals(database).runSchemaMigrationV14()).rejects.toThrow(
          "Schema migration v14 partial state detected",
        );
        expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      } finally {
        await close(database);
        rmSync(dataDir, { force: true, recursive: true });
      }
    }
  }, 60_000);

  it("fails closed when a later marker exists while v14 is missing", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v14-ledger-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV13(database);
      await database.query("INSERT INTO schema_migrations (version) VALUES (15)");
      await expect(internals(database).runSchemaMigrationV14()).rejects.toThrow(
        "Schema migration v14 ledger invariant verification failed",
      );
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rejects marker-present column drift", async () => {
    await expectMarkerPresentDriftRejected(
      "ALTER TABLE tasks ALTER COLUMN responsible_division_id SET NOT NULL",
    );
  }, 60_000);

  it("rejects marker-present constraint drift", async () => {
    await expectMarkerPresentDriftRejected([
      "ALTER TABLE tasks DROP CONSTRAINT tasks_location_responsible_division_fkey",
      `ALTER TABLE tasks
         ADD CONSTRAINT tasks_location_responsible_division_fkey
         FOREIGN KEY (location_id, responsible_division_id)
         REFERENCES location_divisions(location_id, division_id) ON DELETE CASCADE`,
    ]);
  }, 60_000);

  it("declares only additive DDL, a dedicated lock, no backfill, and no index", () => {
    expect(POSTGRES_SCHEMA_V14_LOCK_SQL).toContain(
      "pg_advisory_xact_lock(hashtext('barrels-hub-schema-v14'))",
    );
    expect(SCHEMA_MIGRATION_V14_SQL).toContain("ADD COLUMN responsible_division_id uuid NULL");
    expect(SCHEMA_MIGRATION_V14_SQL).toContain("FOREIGN KEY (responsible_division_id)");
    expect(SCHEMA_MIGRATION_V14_SQL).toContain(
      "FOREIGN KEY (location_id, responsible_division_id)",
    );
    expect(SCHEMA_MIGRATION_V14_SQL.match(/ON DELETE RESTRICT/gu)).toHaveLength(2);
    expect(SCHEMA_MIGRATION_V14_SQL).not.toMatch(
      /\bUPDATE\b|\bINSERT\b|CREATE\s+(?:UNIQUE\s+)?INDEX|SET\s+NOT\s+NULL|\bactive\b/iu,
    );
  });
});

describe.skipIf(!postgresTestHarness.target.allowed)("PostgreSQL v14 migration proof", () => {
  it("runs clean start with exact constraints, security, and no extra task index", async () => {
    const created = await postgresTestHarness.createDatabase("bh103_v14_clean");
    let database: DatabaseService | undefined;
    try {
      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const invariants = await database.query<{
        policy_count: string | number;
        relation_index_count: string | number;
        relforcerowsecurity: boolean;
        relrowsecurity: boolean;
        unsafe_acl_count: string | number;
      }>(`
        SELECT table_record.relrowsecurity,
               table_record.relforcerowsecurity,
               (SELECT count(*) FROM pg_policy WHERE polrelid = table_record.oid) AS policy_count,
               (
                 SELECT count(*) FROM pg_indexes
                 WHERE schemaname = 'public' AND tablename = 'tasks'
                   AND indexdef ILIKE '%responsible_division_id%'
               ) AS relation_index_count,
               (
                 SELECT count(*)
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) acl
                 LEFT JOIN pg_roles role_record ON role_record.oid = acl.grantee
                 WHERE acl.grantee = 0::oid
                    OR role_record.rolname IN ('anon', 'authenticated')
               ) AS unsafe_acl_count
        FROM pg_class table_record
        JOIN pg_namespace namespace_record ON namespace_record.oid = table_record.relnamespace
        WHERE namespace_record.nspname = 'public' AND table_record.relname = 'tasks'
      `);
      expect(invariants.rows).toEqual([
        {
          policy_count: "0",
          relation_index_count: "0",
          relforcerowsecurity: false,
          relrowsecurity: true,
          unsafe_acl_count: "0",
        },
      ]);
    } finally {
      await postgresTestHarness.closeAndDrop(created, [database]);
    }
  }, 120_000);

  it("upgrades v13 concurrently, preserves data, enforces integrity, and restarts", async () => {
    const created = await postgresTestHarness.createDatabase("bh103_v14_upgrade");
    let setup: DatabaseService | undefined;
    let first: DatabaseService | undefined;
    let second: DatabaseService | undefined;
    let restarted: DatabaseService | undefined;
    try {
      setup = postgresDatabase(created.connectionString);
      await initializeAtV13(setup);
      const sentinel = await insertTaskSentinel(setup);
      const before = await taskSnapshot(setup, sentinel.taskId);
      const { divisionId, mappingId } = await insertDivisionMapping(setup);
      const remote = await insertDivisionMapping(setup, restaurantNavaId);
      await setup.onApplicationShutdown();
      setup = undefined;

      first = postgresDatabase(created.connectionString);
      second = postgresDatabase(created.connectionString);
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      expect(await ledger(first)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await taskSnapshot(first, sentinel.taskId)).toEqual(before);
      const marker = await first.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 14",
      );
      expect(marker.rows).toHaveLength(1);
      await expectForeignKeyError(
        first.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
          sentinel.taskId,
          remote.divisionId,
        ]),
      );
      await expectForeignKeyError(
        first.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
          sentinel.taskId,
          randomUUID(),
        ]),
      );
      await first.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
        sentinel.taskId,
        divisionId,
      ]);
      await first.query("UPDATE location_divisions SET active = false WHERE id = $1", [mappingId]);
      await expectRestrictError(
        first.query("DELETE FROM location_divisions WHERE id = $1", [mappingId]),
      );
      await expectRestrictError(first.query("DELETE FROM divisions WHERE id = $1", [divisionId]));

      await Promise.all([first.onApplicationShutdown(), second.onApplicationShutdown()]);
      first = undefined;
      second = undefined;
      restarted = postgresDatabase(created.connectionString);
      await restarted.onModuleInit();
      const markerAfter = await restarted.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 14",
      );
      expect(new Date(markerAfter.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(marker.rows[0]?.applied_at ?? 0).toISOString(),
      );
      await restarted.upgradeToCurrentSchema();
      expect(await restarted.schemaState()).toMatchObject({ origin: "LEGACY", version: 20 });
      expect((await restarted.query("SELECT applied_at FROM schema_migrations WHERE version = 14")).rows)
        .toEqual(markerAfter.rows);
      await expect(
        new WorkRequestsRepository(restarted).findTaskById(sentinel.taskId),
      ).resolves.toMatchObject({ responsibleDivisionId: divisionId });
    } finally {
      await postgresTestHarness.closeAndDrop(created, [setup, first, second, restarted]);
    }
  }, 120_000);
});
