import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import {
  POSTGRES_SCHEMA_V12_LOCK_SQL,
  POSTGRES_SCHEMA_V12_SECURITY_SQL,
  SCHEMA_MIGRATION_V12_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV12Internals {
  applySchemaMigrationV12(
    executor: MigrationExecutorForTest,
    includePostgresSecurity: boolean,
  ): Promise<void>;
  runSchemaMigrationV12(): Promise<void>;
  runSchemaMigrationV13(): Promise<void>;
  runSchemaMigrationV14(): Promise<void>;
  runSchemaMigrationV15(): Promise<void>;
  runSchemaMigrationV16(): Promise<void>;
}

interface BusinessSentinelRow extends QueryResultRow {
  audit_action: string;
  notification_type: string;
  outbox_type: string;
  request_sentinel: string;
  task_sentinel: string;
  user_name: string;
}

const canonicalLocations = [
  {
    active: true,
    code: "BP",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
    name: "Barrels Pub",
  },
  {
    active: true,
    code: "RN",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
    name: "Restaurant Nava",
  },
  {
    active: true,
    code: "CP",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
    name: "Corner Pub",
  },
] as const;

const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_v12",
  sourceConnectionString: process.env.BH103_V12_POSTGRES_URL,
});

function pgliteDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function internals(database: DatabaseService): DatabaseV12Internals {
  return database as unknown as DatabaseV12Internals;
}

async function initializeAtV11(database: DatabaseService): Promise<void> {
  const service = internals(database);
  const original = service.runSchemaMigrationV12.bind(database);
  const originalV13 = service.runSchemaMigrationV13.bind(database);
  const originalV14 = service.runSchemaMigrationV14.bind(database);
  const originalV15 = service.runSchemaMigrationV15.bind(database);
  const originalV16 = service.runSchemaMigrationV16.bind(database);
  service.runSchemaMigrationV12 = async () => undefined;
  service.runSchemaMigrationV13 = async () => undefined;
  service.runSchemaMigrationV14 = async () => undefined;
  service.runSchemaMigrationV15 = async () => undefined;
  service.runSchemaMigrationV16 = async () => undefined;
  try {
    await database.onModuleInit();
  } finally {
    service.runSchemaMigrationV12 = original;
    service.runSchemaMigrationV13 = originalV13;
    service.runSchemaMigrationV14 = originalV14;
    service.runSchemaMigrationV15 = originalV15;
    service.runSchemaMigrationV16 = originalV16;
  }
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

async function expectDatabaseError(action: Promise<unknown>, code: string): Promise<void> {
  await expect(action).rejects.toMatchObject({ code });
}

async function ledger(database: DatabaseService): Promise<number[]> {
  const result = await database.query<{ version: number }>(
    "SELECT version FROM schema_migrations ORDER BY version",
  );
  return result.rows.map((row) => row.version);
}

async function catalogLocations(
  database: DatabaseService,
): Promise<{ active: boolean; code: string; id: string; name: string }[]> {
  const result = await database.query<{
    active: boolean;
    code: string;
    id: string;
    name: string;
  }>("SELECT id, code, name, active FROM locations ORDER BY id");
  return result.rows;
}

async function count(database: DatabaseService, table: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count FROM ${table}`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function insertBusinessSentinels(database: DatabaseService): Promise<BusinessSentinelRow> {
  const userId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const occurredAt = "2030-01-01T00:00:00.000Z";
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'V12 Sentinel User', $2, 'test-only-hash', '["STAFF"]'::jsonb,
             '["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"]'::jsonb, $3, $3)`,
    [userId, `v12.${userId}`, occurredAt],
  );
  await database.query(
    `INSERT INTO work_requests
       (id, reporter_id, idempotency_key, payload, created_at, updated_at)
     VALUES ($1, $2, 'v12-sentinel',
             '{"locationId":"80d56d4a-2165-4c0e-a0e9-d0bf50d69a01","sentinel":"request"}'::jsonb,
             $3, $3)`,
    [requestId, userId, occurredAt],
  );
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
     VALUES ($1, $2, $3, '80d56d4a-2165-4c0e-a0e9-d0bf50d69a01',
             '{"sentinel":"task"}'::jsonb, $4, $4)`,
    [taskId, requestId, userId, occurredAt],
  );
  await database.query(
    `INSERT INTO manager_notifications
       (id, task_id, location_id, notification_type, payload, created_at)
     VALUES ($1, $2, '80d56d4a-2165-4c0e-a0e9-d0bf50d69a01',
             'V12_SENTINEL', '{}'::jsonb, $3)`,
    [randomUUID(), taskId, occurredAt],
  );
  await database.query(
    `INSERT INTO audit_events
       (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
     VALUES ($1, $2, 'v12.sentinel', $3, 'test', $4, '{}'::jsonb)`,
    [randomUUID(), userId, requestId, occurredAt],
  );
  await database.query(
    `INSERT INTO outbox_events
       (id, aggregate_id, event_type, occurred_at, payload)
     VALUES ($1, $2, 'v12.sentinel', $3, '{}'::jsonb)`,
    [randomUUID(), requestId, occurredAt],
  );
  return readBusinessSentinels(database);
}

async function readBusinessSentinels(database: DatabaseService): Promise<BusinessSentinelRow> {
  const result = await database.query<BusinessSentinelRow>(`
    SELECT
      (SELECT display_name FROM users WHERE display_name = 'V12 Sentinel User') AS user_name,
      (SELECT payload->>'sentinel' FROM work_requests
       WHERE idempotency_key = 'v12-sentinel') AS request_sentinel,
      (SELECT payload->>'sentinel' FROM tasks
       WHERE payload->>'sentinel' = 'task') AS task_sentinel,
      (SELECT notification_type FROM manager_notifications
       WHERE notification_type = 'V12_SENTINEL') AS notification_type,
      (SELECT action FROM audit_events WHERE action = 'v12.sentinel') AS audit_action,
      (SELECT event_type FROM outbox_events WHERE event_type = 'v12.sentinel') AS outbox_type
  `);
  const row = result.rows[0];
  if (!row) throw new Error("V12 business sentinel read failed.");
  return row;
}

async function expectMarkerPresentDriftRejected(
  prefix: string,
  mutationSql: string,
): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), prefix));
  let database: DatabaseService | undefined;
  try {
    database = pgliteDatabase(dataDir);
    await database.onModuleInit();
    await database.query(mutationSql);
    await database.onApplicationShutdown();
    database = pgliteDatabase(dataDir);
    await expect(database.onModuleInit()).rejects.toThrow(
      "Schema migration v12 invariant verification failed",
    );
    const marker = await database.query<{ count: string | number }>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 12",
    );
    expect(Number(marker.rows[0]?.count)).toBe(1);
  } finally {
    await close(database);
    rmSync(dataDir, { force: true, recursive: true });
  }
}

describe("DatabaseService schema v12 locations and divisions foundation", () => {
  it("keeps exact v12 catalogs in the current ledger 1..14", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-clean-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await catalogLocations(database)).toEqual(canonicalLocations);
      expect(await count(database, "divisions")).toBe(0);
      expect(await count(database, "location_divisions")).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades v11 without changing existing business rows", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-upgrade-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV11(database);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      const before = await insertBusinessSentinels(database);
      await internals(database).runSchemaMigrationV12();
      expect(await readBusinessSentinels(database)).toEqual(before);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(await catalogLocations(database)).toEqual(canonicalLocations);
      expect(await count(database, "divisions")).toBe(0);
      expect(await count(database, "location_divisions")).toBe(0);
      expect(await count(database, "schema_migrations")).toBe(12);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("restarts without reapplying v12 or overwriting editable location state", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-restart-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const markerBefore = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 12",
      );
      await database.query(
        `UPDATE locations
         SET name = 'Barrels Pub Renamed', active = false, updated_at = now()
         WHERE code = 'BP'`,
      );
      await database.onApplicationShutdown();

      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const renamed = await database.query<{ active: boolean; code: string; name: string }>(
        "SELECT code, name, active FROM locations WHERE id = $1",
        [canonicalLocations[0].id],
      );
      expect(renamed.rows).toEqual([{ active: false, code: "BP", name: "Barrels Pub Renamed" }]);
      const markerAfter = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 12",
      );
      expect(new Date(markerAfter.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(markerBefore.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it.each(["locations", "divisions"] as const)(
    "enforces canonical code, name, uniqueness, and timestamp constraints on %s",
    async (table) => {
      const dataDir = mkdtempSync(join(tmpdir(), `barrels-schema-v12-${table}-checks-`));
      let database: DatabaseService | undefined;
      try {
        database = pgliteDatabase(dataDir);
        await database.onModuleInit();
        const uniqueCode = table === "locations" ? "V12_LOCATION" : "V12_DIVISION";
        await database.query(
          `INSERT INTO ${table} (id, code, name) VALUES ($1, $2, 'Valid Name')`,
          [randomUUID(), uniqueCode],
        );
        await expectDatabaseError(
          database.query(`INSERT INTO ${table} (id, code, name) VALUES ($1, $2, 'Duplicate')`, [
            randomUUID(),
            uniqueCode,
          ]),
          "23505",
        );
        for (const invalidCode of ["lowercase", "1INVALID", `A${"B".repeat(64)}`]) {
          await expectDatabaseError(
            database.query(`INSERT INTO ${table} (id, code, name) VALUES ($1, $2, 'Valid')`, [
              randomUUID(),
              invalidCode,
            ]),
            "23514",
          );
        }
        for (const invalidName of ["", " Untrimmed", "A".repeat(161)]) {
          await expectDatabaseError(
            database.query(`INSERT INTO ${table} (id, code, name) VALUES ($1, $2, $3)`, [
              randomUUID(),
              `VALID_${randomUUID().replaceAll("-", "").toUpperCase()}`,
              invalidName,
            ]),
            "23514",
          );
        }
        await expectDatabaseError(
          database.query(
            `INSERT INTO ${table} (id, code, name, created_at, updated_at)
             VALUES ($1, 'INVALID_TIME', 'Invalid Time', $2, $3)`,
            [randomUUID(), "2030-01-02T00:00:00.000Z", "2030-01-01T00:00:00.000Z"],
          ),
          "23514",
        );
      } finally {
        await close(database);
        rmSync(dataDir, { force: true, recursive: true });
      }
    },
    60_000,
  );

  it("enforces mapping uniqueness, parent foreign keys, and RESTRICT deletes", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-mapping-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const divisionId = randomUUID();
      await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, 'FOOD', 'Food')", [
        divisionId,
      ]);
      await database.query(
        `INSERT INTO location_divisions (id, location_id, division_id)
         VALUES ($1, $2, $3)`,
        [randomUUID(), canonicalLocations[0].id, divisionId],
      );
      await expectDatabaseError(
        database.query(
          `INSERT INTO location_divisions (id, location_id, division_id)
           VALUES ($1, $2, $3)`,
          [randomUUID(), canonicalLocations[0].id, divisionId],
        ),
        "23505",
      );
      await expectDatabaseError(
        database.query(
          `INSERT INTO location_divisions (id, location_id, division_id)
           VALUES ($1, $2, $3)`,
          [randomUUID(), randomUUID(), divisionId],
        ),
        "23503",
      );
      await expectDatabaseError(
        database.query(
          `INSERT INTO location_divisions (id, location_id, division_id)
           VALUES ($1, $2, $3)`,
          [randomUUID(), canonicalLocations[1].id, randomUUID()],
        ),
        "23503",
      );
      await expect(
        database.query("DELETE FROM locations WHERE id = $1", [canonicalLocations[0].id]),
      ).rejects.toBeDefined();
      await expect(
        database.query("DELETE FROM divisions WHERE id = $1", [divisionId]),
      ).rejects.toBeDefined();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back tables, backfill, and marker after a controlled pre-marker failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV11(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV12.bind(database);
      service.applySchemaMigrationV12 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V12_SQL);
        throw new Error("controlled-v12-failure");
      };
      await expect(service.runSchemaMigrationV12()).rejects.toThrow("controlled-v12-failure");
      const state = await database.query<{
        divisions: string | null;
        location_divisions: string | null;
        locations: string | null;
        marker_count: string | number;
      }>(`
        SELECT to_regclass('public.locations')::text AS locations,
               to_regclass('public.divisions')::text AS divisions,
               to_regclass('public.location_divisions')::text AS location_divisions,
               (SELECT count(*) FROM schema_migrations WHERE version = 12) AS marker_count
      `);
      expect(state.rows[0]).toEqual({
        divisions: null,
        location_divisions: null,
        locations: null,
        marker_count: 0,
      });
      service.applySchemaMigrationV12 = original;
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails closed when a v12 object exists without marker 12", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-partial-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV11(database);
      await database.query("CREATE TABLE public.locations (id uuid PRIMARY KEY)");
      await expect(internals(database).runSchemaMigrationV12()).rejects.toThrow(
        "Schema migration v12 partial state detected",
      );
      expect(await count(database, "schema_migrations")).toBe(11);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails closed when a later marker exists while v12 is missing", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v12-ledger-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV11(database);
      await database.query("INSERT INTO schema_migrations (version) VALUES (13)");
      await expect(internals(database).runSchemaMigrationV12()).rejects.toThrow(
        "Schema migration v12 ledger invariant verification failed",
      );
      const marker = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 12",
      );
      expect(Number(marker.rows[0]?.count)).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rejects marker-present table drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v12-table-drift-",
      "DROP TABLE location_divisions CASCADE",
    );
  }, 60_000);

  it("rejects marker-present constraint drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v12-constraint-drift-",
      "ALTER TABLE divisions DROP CONSTRAINT divisions_name_check",
    );
  }, 60_000);

  it("rejects marker-present canonical location identity drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v12-catalog-drift-",
      "UPDATE locations SET code = 'BP_CHANGED' WHERE code = 'BP'",
    );
  }, 60_000);

  it("declares only additive v12 schema, lock, and PostgreSQL security", () => {
    expect(POSTGRES_SCHEMA_V12_LOCK_SQL).toContain(
      "pg_advisory_xact_lock(hashtext('barrels-hub-schema-v12'))",
    );
    expect(SCHEMA_MIGRATION_V12_SQL).not.toMatch(/ON\s+CONFLICT/i);
    expect(SCHEMA_MIGRATION_V12_SQL).not.toMatch(/ALTER\s+TABLE\s+(users|tasks|work_requests)/i);
    for (const table of ["locations", "divisions", "location_divisions"] as const) {
      expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`,
      );
      expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).toContain(`public.${table}`);
    }
    expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).toContain("FROM PUBLIC");
    expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).toContain("rolname IN ('anon', 'authenticated')");
    expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).not.toMatch(/CREATE\s+POLICY/i);
    expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).not.toMatch(/FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
    expect(POSTGRES_SCHEMA_V12_SECURITY_SQL).not.toMatch(/FROM\s+service_role/i);
  });
});

describe.skipIf(!postgresTestHarness.target.allowed)("PostgreSQL v12 migration proof", () => {
  it("upgrades v11 concurrently and applies exact security without changing sentinels", async () => {
    const created = await postgresTestHarness.createDatabase("bh103_v12_upgrade");
    let setup: DatabaseService | undefined;
    let first: DatabaseService | undefined;
    let second: DatabaseService | undefined;
    try {
      setup = postgresDatabase(created.connectionString);
      await initializeAtV11(setup);
      const before = await insertBusinessSentinels(setup);
      await setup.onApplicationShutdown();
      setup = undefined;

      first = postgresDatabase(created.connectionString);
      second = postgresDatabase(created.connectionString);
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      expect(await ledger(first)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await readBusinessSentinels(first)).toEqual(before);
      expect(await catalogLocations(first)).toEqual(canonicalLocations);
      expect(await count(first, "divisions")).toBe(0);
      expect(await count(first, "location_divisions")).toBe(0);

      const security = await first.query<{
        policy_count: string | number;
        relforcerowsecurity: boolean;
        relname: string;
        relrowsecurity: boolean;
        unsafe_acl_count: string | number;
      }>(`
        SELECT table_record.relname,
               table_record.relrowsecurity,
               table_record.relforcerowsecurity,
               (SELECT count(*) FROM pg_policy WHERE polrelid = table_record.oid) AS policy_count,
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
        WHERE namespace_record.nspname = 'public'
          AND table_record.relname IN ('locations', 'divisions', 'location_divisions')
        ORDER BY table_record.relname
      `);
      expect(security.rows).toHaveLength(3);
      for (const table of security.rows) {
        expect(table.relrowsecurity, table.relname).toBe(true);
        expect(table.relforcerowsecurity, table.relname).toBe(false);
        expect(Number(table.policy_count), table.relname).toBe(0);
        expect(Number(table.unsafe_acl_count), table.relname).toBe(0);
      }
    } finally {
      await postgresTestHarness.closeAndDrop(created, [setup, first, second]);
    }
  }, 120_000);
});
