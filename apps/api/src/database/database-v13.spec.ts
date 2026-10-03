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
  POSTGRES_SCHEMA_V13_LOCK_SQL,
  POSTGRES_SCHEMA_V13_SECURITY_SQL,
  SCHEMA_MIGRATION_V13_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV13Internals {
  applySchemaMigrationV13(
    executor: MigrationExecutorForTest,
    includePostgresSecurity: boolean,
  ): Promise<void>;
  runSchemaMigrationV13(): Promise<void>;
  runSchemaMigrationV14(): Promise<void>;
  runSchemaMigrationV15(): Promise<void>;
  runSchemaMigrationV16(): Promise<void>;
}

interface SentinelIds {
  divisionId: string;
  locationDivisionId: string;
  requestId: string;
  taskId: string;
  userId: string;
}

interface SentinelSnapshot {
  division: { active: boolean; code: string; name: string }[];
  location: { active: boolean; code: string; name: string }[];
  mapping: { active: boolean; division_id: string; location_id: string }[];
  request: { reporter_id: string; sentinel: string }[];
  task: { assignee_id: string; sentinel: string }[];
  user: { active: boolean; location_ids: string[]; roles: string[] }[];
}

const barrelsPubId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_v13",
  sourceConnectionString: process.env.BH103_V13_POSTGRES_URL,
});

function pgliteDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function internals(database: DatabaseService): DatabaseV13Internals {
  return database as unknown as DatabaseV13Internals;
}

async function initializeAtV12(database: DatabaseService): Promise<void> {
  const service = internals(database);
  const original = service.runSchemaMigrationV13.bind(database);
  const originalV14 = service.runSchemaMigrationV14.bind(database);
  const originalV15 = service.runSchemaMigrationV15.bind(database);
  const originalV16 = service.runSchemaMigrationV16.bind(database);
  service.runSchemaMigrationV13 = async () => undefined;
  service.runSchemaMigrationV14 = async () => undefined;
  service.runSchemaMigrationV15 = async () => undefined;
  service.runSchemaMigrationV16 = async () => undefined;
  try {
    await database.onModuleInit();
  } finally {
    service.runSchemaMigrationV13 = original;
    service.runSchemaMigrationV14 = originalV14;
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

async function count(database: DatabaseService, table: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count FROM ${table}`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function expectDatabaseError(action: Promise<unknown>, code: string): Promise<void> {
  await expect(action).rejects.toMatchObject({ code });
}

async function expectRestrictError(action: Promise<unknown>): Promise<void> {
  try {
    await action;
    throw new Error("Expected a RESTRICT violation.");
  } catch (error) {
    expect(["23001", "23503"]).toContain((error as { code?: string }).code);
  }
}

async function insertUser(database: DatabaseService): Promise<string> {
  const userId = randomUUID();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'V13 Membership User', $2, 'test-only-hash', '["STAFF"]'::jsonb,
             $3::jsonb, now(), now())`,
    [userId, `v13.${userId}`, JSON.stringify([barrelsPubId])],
  );
  return userId;
}

async function insertDivisionAndMapping(database: DatabaseService): Promise<{
  divisionId: string;
  mappingId: string;
}> {
  const divisionId = randomUUID();
  const mappingId = randomUUID();
  await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, 'V13 Division')", [
    divisionId,
    `V13_${divisionId.replaceAll("-", "").toUpperCase()}`,
  ]);
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [mappingId, barrelsPubId, divisionId],
  );
  return { divisionId, mappingId };
}

async function insertMembership(
  database: DatabaseService,
  input: { divisionId: string; locationId?: string; userId: string },
): Promise<string> {
  const membershipId = randomUUID();
  await database.query(
    `INSERT INTO user_location_divisions (id, user_id, location_id, division_id)
     VALUES ($1, $2, $3, $4)`,
    [membershipId, input.userId, input.locationId ?? barrelsPubId, input.divisionId],
  );
  return membershipId;
}

async function insertBusinessSentinels(database: DatabaseService): Promise<SentinelIds> {
  const userId = await insertUser(database);
  const { divisionId, mappingId: locationDivisionId } = await insertDivisionAndMapping(database);
  const requestId = randomUUID();
  const taskId = randomUUID();
  const occurredAt = "2030-01-01T00:00:00.000Z";
  await database.query(
    `INSERT INTO work_requests
       (id, reporter_id, idempotency_key, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
    [
      requestId,
      userId,
      `v13-${requestId}`,
      JSON.stringify({ locationId: barrelsPubId, sentinel: "request" }),
      occurredAt,
    ],
  );
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
    [taskId, requestId, userId, barrelsPubId, JSON.stringify({ sentinel: "task" }), occurredAt],
  );
  return { divisionId, locationDivisionId, requestId, taskId, userId };
}

async function readBusinessSentinels(
  database: DatabaseService,
  ids: SentinelIds,
): Promise<SentinelSnapshot> {
  const [user, location, division, mapping, request, task] = await Promise.all([
    database.query<SentinelSnapshot["user"][number]>(
      "SELECT active, roles, location_ids FROM users WHERE id = $1",
      [ids.userId],
    ),
    database.query<SentinelSnapshot["location"][number]>(
      "SELECT code, name, active FROM locations WHERE id = $1",
      [barrelsPubId],
    ),
    database.query<SentinelSnapshot["division"][number]>(
      "SELECT code, name, active FROM divisions WHERE id = $1",
      [ids.divisionId],
    ),
    database.query<SentinelSnapshot["mapping"][number]>(
      `SELECT location_id, division_id, active
       FROM location_divisions WHERE id = $1`,
      [ids.locationDivisionId],
    ),
    database.query<SentinelSnapshot["request"][number]>(
      `SELECT reporter_id, payload->>'sentinel' AS sentinel
       FROM work_requests WHERE id = $1`,
      [ids.requestId],
    ),
    database.query<SentinelSnapshot["task"][number]>(
      `SELECT assignee_id, payload->>'sentinel' AS sentinel
       FROM tasks WHERE id = $1`,
      [ids.taskId],
    ),
  ]);
  return {
    division: division.rows,
    location: location.rows,
    mapping: mapping.rows,
    request: request.rows,
    task: task.rows,
    user: user.rows,
  };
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
      "Schema migration v13 invariant verification failed",
    );
    const marker = await database.query<{ count: string | number }>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 13",
    );
    expect(Number(marker.rows[0]?.count)).toBe(1);
  } finally {
    await close(database);
    rmSync(dataDir, { force: true, recursive: true });
  }
}

describe("DatabaseService schema v13 user memberships foundation", () => {
  it("creates an empty membership table on clean start with ledger 1..14", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-clean-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await count(database, "user_location_divisions")).toBe(0);
      expect(await count(database, "users")).toBe(0);
      expect(await count(database, "locations")).toBe(3);
      expect(await count(database, "divisions")).toBe(0);
      expect(await count(database, "location_divisions")).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades v12 without backfill or changing business sentinels", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-upgrade-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV12(database);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      const ids = await insertBusinessSentinels(database);
      const before = await readBusinessSentinels(database, ids);
      await internals(database).runSchemaMigrationV13();
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect(await count(database, "user_location_divisions")).toBe(0);
      expect(await readBusinessSentinels(database, ids)).toEqual(before);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("restarts without reapplying v13 and preserves membership rows", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-restart-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const userId = await insertUser(database);
      const { divisionId } = await insertDivisionAndMapping(database);
      const membershipId = await insertMembership(database, { divisionId, userId });
      const markerBefore = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 13",
      );
      await database.onApplicationShutdown();

      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const markerAfter = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 13",
      );
      expect(new Date(markerAfter.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(markerBefore.rows[0]?.applied_at ?? 0).toISOString(),
      );
      const membership = await database.query<{ active: boolean; id: string }>(
        "SELECT id, active FROM user_location_divisions WHERE id = $1",
        [membershipId],
      );
      expect(membership.rows).toEqual([{ active: true, id: membershipId }]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("enforces membership uniqueness, foreign keys, RESTRICT, and timestamps", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-constraints-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const userId = await insertUser(database);
      const { divisionId, mappingId } = await insertDivisionAndMapping(database);
      await insertMembership(database, { divisionId, userId });

      await expectDatabaseError(insertMembership(database, { divisionId, userId }), "23505");
      await expectDatabaseError(
        insertMembership(database, { divisionId, userId: randomUUID() }),
        "23503",
      );
      await expectDatabaseError(
        insertMembership(database, {
          divisionId,
          locationId: randomUUID(),
          userId,
        }),
        "23503",
      );
      await expectDatabaseError(
        insertMembership(database, { divisionId: randomUUID(), userId }),
        "23503",
      );

      const unmappedDivisionId = randomUUID();
      await database.query(
        "INSERT INTO divisions (id, code, name) VALUES ($1, $2, 'Unmapped Division')",
        [unmappedDivisionId, `UNMAPPED_${unmappedDivisionId.replaceAll("-", "").toUpperCase()}`],
      );
      await expectDatabaseError(
        insertMembership(database, { divisionId: unmappedDivisionId, userId }),
        "23503",
      );

      await expectRestrictError(database.query("DELETE FROM users WHERE id = $1", [userId]));
      await expectRestrictError(
        database.query("DELETE FROM locations WHERE id = $1", [barrelsPubId]),
      );
      await expectRestrictError(
        database.query("DELETE FROM divisions WHERE id = $1", [divisionId]),
      );
      await expectRestrictError(
        database.query("DELETE FROM location_divisions WHERE id = $1", [mappingId]),
      );
      const timestampUserId = await insertUser(database);
      await expectDatabaseError(
        database.query(
          `INSERT INTO user_location_divisions
             (id, user_id, location_id, division_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            randomUUID(),
            timestampUserId,
            barrelsPubId,
            divisionId,
            "2030-01-02T00:00:00.000Z",
            "2030-01-01T00:00:00.000Z",
          ],
        ),
        "23514",
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("keeps membership history when runtime parents become inactive", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-active-boundary-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const userId = await insertUser(database);
      const { divisionId, mappingId } = await insertDivisionAndMapping(database);
      const membershipId = await insertMembership(database, { divisionId, userId });
      await database.query("UPDATE users SET active = false WHERE id = $1", [userId]);
      await database.query("UPDATE locations SET active = false WHERE id = $1", [barrelsPubId]);
      await database.query("UPDATE divisions SET active = false WHERE id = $1", [divisionId]);
      await database.query("UPDATE location_divisions SET active = false WHERE id = $1", [
        mappingId,
      ]);
      const membership = await database.query<{ active: boolean; id: string }>(
        "SELECT id, active FROM user_location_divisions WHERE id = $1",
        [membershipId],
      );
      expect(membership.rows).toEqual([{ active: true, id: membershipId }]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back the table and marker after a controlled pre-marker failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV12(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV13.bind(database);
      service.applySchemaMigrationV13 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V13_SQL);
        throw new Error("controlled-v13-failure");
      };
      await expect(service.runSchemaMigrationV13()).rejects.toThrow("controlled-v13-failure");
      const state = await database.query<{
        marker_count: string | number;
        membership_table: string | null;
      }>(`
        SELECT to_regclass('public.user_location_divisions')::text AS membership_table,
               (SELECT count(*) FROM schema_migrations WHERE version = 13) AS marker_count
      `);
      expect(state.rows[0]).toEqual({ marker_count: 0, membership_table: null });
      service.applySchemaMigrationV13 = original;
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails closed when a v13 object exists without marker 13", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-partial-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV12(database);
      await database.query("CREATE TABLE public.user_location_divisions (id uuid PRIMARY KEY)");
      await expect(internals(database).runSchemaMigrationV13()).rejects.toThrow(
        "Schema migration v13 partial state detected",
      );
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails closed when a later marker exists while v13 is missing", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v13-ledger-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV12(database);
      await database.query("INSERT INTO schema_migrations (version) VALUES (14)");
      await expect(internals(database).runSchemaMigrationV13()).rejects.toThrow(
        "Schema migration v13 ledger invariant verification failed",
      );
      const table = await database.query<{ name: string | null }>(
        "SELECT to_regclass('public.user_location_divisions')::text AS name",
      );
      expect(table.rows).toEqual([{ name: null }]);
      expect(await ledger(database)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rejects marker-present table drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v13-table-drift-",
      "DROP TABLE user_location_divisions",
    );
  }, 60_000);

  it("rejects marker-present constraint drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v13-constraint-drift-",
      `ALTER TABLE user_location_divisions
       DROP CONSTRAINT user_location_divisions_updated_at_check`,
    );
  }, 60_000);

  it("rejects marker-present index drift", async () => {
    await expectMarkerPresentDriftRejected(
      "barrels-schema-v13-index-drift-",
      "DROP INDEX user_location_divisions_active_location_division_user_idx",
    );
  }, 60_000);

  it("declares additive schema, dedicated lock, and owner-compatible PostgreSQL security", () => {
    expect(POSTGRES_SCHEMA_V13_LOCK_SQL).toContain(
      "pg_advisory_xact_lock(hashtext('barrels-hub-schema-v13'))",
    );
    expect(SCHEMA_MIGRATION_V13_SQL).toContain("CREATE TABLE public.user_location_divisions");
    expect(SCHEMA_MIGRATION_V13_SQL).toContain("UNIQUE (user_id, location_id, division_id)");
    expect(SCHEMA_MIGRATION_V13_SQL).toContain(
      "ON public.user_location_divisions (location_id, division_id, user_id)",
    );
    expect(SCHEMA_MIGRATION_V13_SQL).toContain("WHERE active");
    expect(SCHEMA_MIGRATION_V13_SQL).not.toMatch(
      /ON\s+CONFLICT|\bUPDATE\b|\bINSERT\b|CREATE\s+TRIGGER|ALTER\s+TABLE\s+(users|locations|divisions|location_divisions)/iu,
    );
    expect(POSTGRES_SCHEMA_V13_SECURITY_SQL).toContain(
      "ALTER TABLE public.user_location_divisions ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V13_SECURITY_SQL).toContain(
      "REVOKE ALL PRIVILEGES ON TABLE public.user_location_divisions FROM PUBLIC",
    );
    expect(POSTGRES_SCHEMA_V13_SECURITY_SQL).toContain("rolname IN ('anon', 'authenticated')");
    expect(POSTGRES_SCHEMA_V13_SECURITY_SQL).not.toMatch(
      /CREATE\s+POLICY|FORCE\s+ROW\s+LEVEL\s+SECURITY|service_role/iu,
    );
  });
});

describe.skipIf(!postgresTestHarness.target.allowed)("PostgreSQL v13 migration proof", () => {
  it("upgrades v12 concurrently, preserves sentinels, restarts, and enforces security", async () => {
    const created = await postgresTestHarness.createDatabase("bh103_v13_upgrade");
    let setup: DatabaseService | undefined;
    let first: DatabaseService | undefined;
    let second: DatabaseService | undefined;
    let restarted: DatabaseService | undefined;
    try {
      setup = postgresDatabase(created.connectionString);
      await initializeAtV12(setup);
      const ids = await insertBusinessSentinels(setup);
      const before = await readBusinessSentinels(setup, ids);
      await setup.onApplicationShutdown();
      setup = undefined;

      first = postgresDatabase(created.connectionString);
      second = postgresDatabase(created.connectionString);
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      expect(await ledger(first)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      expect(await count(first, "user_location_divisions")).toBe(0);
      expect(await readBusinessSentinels(first, ids)).toEqual(before);
      const marker = await first.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 13",
      );
      expect(marker.rows).toHaveLength(1);

      const security = await first.query<{
        policy_count: string | number;
        relforcerowsecurity: boolean;
        relrowsecurity: boolean;
        unsafe_acl_count: string | number;
      }>(`
        SELECT table_record.relrowsecurity,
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
          AND table_record.relname = 'user_location_divisions'
      `);
      expect(security.rows).toEqual([
        {
          policy_count: "0",
          relforcerowsecurity: false,
          relrowsecurity: true,
          unsafe_acl_count: "0",
        },
      ]);

      await Promise.all([first.onApplicationShutdown(), second.onApplicationShutdown()]);
      first = undefined;
      second = undefined;
      restarted = postgresDatabase(created.connectionString);
      await restarted.onModuleInit();
      const markerAfter = await restarted.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 13",
      );
      expect(new Date(markerAfter.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(marker.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await postgresTestHarness.closeAndDrop(created, [setup, first, second, restarted]);
    }
  }, 120_000);

  it("fails closed on PostgreSQL security drift", async () => {
    const created = await postgresTestHarness.createDatabase("bh103_v13_security_drift");
    let database: DatabaseService | undefined;
    let restarted: DatabaseService | undefined;
    try {
      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      await database.query("ALTER TABLE user_location_divisions DISABLE ROW LEVEL SECURITY");
      await database.onApplicationShutdown();
      database = undefined;
      restarted = postgresDatabase(created.connectionString);
      await expect(restarted.onModuleInit()).rejects.toThrow(
        "Schema migration v13 invariant verification failed",
      );
    } finally {
      await postgresTestHarness.closeAndDrop(created, [database, restarted]);
    }
  }, 120_000);
});
