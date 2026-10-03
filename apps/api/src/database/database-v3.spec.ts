import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import {
  INCONSISTENT_SCHEMA_MIGRATION_LEDGER,
  InconsistentSchemaMigrationLedgerError,
  POSTGRES_SCHEMA_V3_LOCK_SQL,
  SCHEMA_MIGRATION_V3_DDL_SQL,
} from "./database.service";

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface MigrationRow extends QueryResultRow {
  applied_at: Date | string;
  version: number;
}

interface SubscriptionRow extends QueryResultRow {
  created_at: Date | string;
  endpoint: string;
  payload: Record<string, unknown>;
  updated_at: Date | string;
  user_id: string;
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

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

describe("DatabaseService schema v3 canonical bootstrap", () => {
  it("keeps the historical v3 DDL exact and the PostgreSQL lock dedicated", () => {
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("CREATE TABLE IF NOT EXISTS push_subscriptions");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("endpoint text PRIMARY KEY");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("user_id uuid NOT NULL");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("payload jsonb NOT NULL");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("created_at timestamptz NOT NULL");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain("updated_at timestamptz NOT NULL");
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).toContain(
      "CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx",
    );
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).not.toMatch(/FOREIGN KEY|ROW LEVEL SECURITY|\bUPDATE\b/);
    expect(SCHEMA_MIGRATION_V3_DDL_SQL).not.toContain("failure_count");
    expect(POSTGRES_SCHEMA_V3_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V3_LOCK_SQL).toContain("barrels-hub-schema-v3");
  });

  it("creates exact ledger 1 through 13 and continues from legacy v3 through v13", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v3-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();

      const migrations = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version",
      );
      expect(migrations.rows.map((migration) => migration.version)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
      ]);

      const columns = await database.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'push_subscriptions'`,
      );
      expect(columns.rows.map((column) => column.column_name)).toEqual(
        expect.arrayContaining([
          "endpoint",
          "user_id",
          "payload",
          "created_at",
          "updated_at",
          "id",
          "active",
          "failure_count",
        ]),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("is a no-op for an applied production-like ledger and preserves data and timestamps", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v3-noop-"));
    const userId = randomUUID();
    const endpoint = "https://push.example.test/v3-noop";
    const payload = { endpoint, keys: { auth: "auth", p256dh: "key" } };
    const createdAt = "2026-08-10T08:00:00.000Z";
    const updatedAt = "2026-08-11T09:30:00.000Z";
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      suppressV9(database);
      await database.onModuleInit();
      const now = new Date().toISOString();
      await database.query(
        `INSERT INTO users
           (id, display_name, employee_code, secret_hash, roles, location_ids,
            created_at, updated_at)
         VALUES ($1, 'V3 No-op User', $2, 'test-only-hash', '["STAFF"]'::jsonb,
                 '[]'::jsonb, $3, $3)`,
        [userId, `v3.noop.${userId}`, now],
      );
      await database.query(
        `INSERT INTO push_subscriptions
           (endpoint, user_id, payload, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, $5)`,
        [endpoint, userId, JSON.stringify(payload), createdAt, updatedAt],
      );
      await database.query("DROP TABLE attachments");
      await database.query("DELETE FROM schema_migrations WHERE version = 8");
      const before = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version",
      );
      await close(database);

      database = createDatabase(dataDir);
      await database.onModuleInit();
      const after = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version",
      );
      expect(before.rows.map((migration) => migration.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(after.rows.map((migration) => migration.version)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
      ]);
      expect(after.rows.slice(0, 7).map((migration) => iso(migration.applied_at))).toEqual(
        before.rows.map((migration) => iso(migration.applied_at)),
      );

      const subscription = await database.query<SubscriptionRow>(
        `SELECT endpoint, user_id, payload, created_at, updated_at
         FROM push_subscriptions WHERE endpoint = $1`,
        [endpoint],
      );
      expect(subscription.rows[0]).toMatchObject({ endpoint, payload, user_id: userId });
      expect(iso(subscription.rows[0]?.created_at ?? "")).toBe(createdAt);
      expect(iso(subscription.rows[0]?.updated_at ?? "")).toBe(updatedAt);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("fails before v3 DDL and does not repair a ledger missing v3 with later versions", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v3-inconsistent-"));
    const sentinelId = randomUUID();
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      suppressV9(database);
      await database.onModuleInit();
      await database.query(
        `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
         VALUES ($1, $1, 'v3.ledger.sentinel', now(), '{"preserve":true}'::jsonb)`,
        [sentinelId],
      );
      await database.query("DROP TABLE attachments");
      await database.query("DELETE FROM schema_migrations WHERE version IN (3, 8)");
      const before = await database.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version",
      );
      expect(before.rows.map((migration) => migration.version)).toEqual([1, 2, 4, 5, 6, 7]);
      const beforeColumns = await database.query<CountRow>(
        `SELECT count(*) AS count FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'push_subscriptions'`,
      );
      await close(database);

      database = createDatabase(dataDir);
      let startupError: unknown;
      try {
        await database.onModuleInit();
      } catch (error) {
        startupError = error;
      }
      expect(startupError).toBeInstanceOf(InconsistentSchemaMigrationLedgerError);
      expect((startupError as InconsistentSchemaMigrationLedgerError).code).toBe(
        INCONSISTENT_SCHEMA_MIGRATION_LEDGER,
      );
      expect((startupError as Error).message).toBe(
        "Schema migration v3 is missing while later migrations are present.",
      );
      await close(database);
      database = undefined;

      const inspection = new PGlite(dataDir);
      await inspection.waitReady;
      const after = await inspection.query<MigrationRow>(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version",
      );
      expect(after.rows.map((migration) => migration.version)).toEqual([1, 2, 4, 5, 6, 7]);
      expect(after.rows.map((migration) => iso(migration.applied_at))).toEqual(
        before.rows.map((migration) => iso(migration.applied_at)),
      );
      const marker = await inspection.query<CountRow>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 3",
      );
      expect(Number(marker.rows[0]?.count)).toBe(0);
      const securityMarker = await inspection.query<CountRow>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 7",
      );
      expect(Number(securityMarker.rows[0]?.count)).toBe(1);
      const attachmentMarker = await inspection.query<CountRow>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 8",
      );
      expect(Number(attachmentMarker.rows[0]?.count)).toBe(0);
      const afterColumns = await inspection.query<CountRow>(
        `SELECT count(*) AS count FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'push_subscriptions'`,
      );
      expect(Number(afterColumns.rows[0]?.count)).toBe(Number(beforeColumns.rows[0]?.count));
      const sentinel = await inspection.query<CountRow>(
        "SELECT count(*) AS count FROM outbox_events WHERE id = $1",
        [sentinelId],
      );
      expect(Number(sentinel.rows[0]?.count)).toBe(1);
      await inspection.close();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rolls back v3 DDL and does not continue with v4-v6 when v3 fails", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v3-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DROP TABLE push_deliveries");
      await database.query("DROP TABLE push_subscriptions");
      await database.query("DELETE FROM schema_migrations WHERE version >= 3");
      await database.query("CREATE TABLE v3_index_conflict (id integer)");
      await database.query("CREATE INDEX push_subscriptions_user_idx ON v3_index_conflict (id)");
      await close(database);

      database = createDatabase(dataDir);
      await expect(database.onModuleInit()).rejects.toThrow();
      await close(database);
      database = undefined;

      const inspection = new PGlite(dataDir);
      await inspection.waitReady;
      const versions = await inspection.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(versions.rows.map((migration) => migration.version)).toEqual([1, 2]);
      const table = await inspection.query<{ exists: boolean }>(
        "SELECT to_regclass('public.push_subscriptions') IS NOT NULL AS exists",
      );
      expect(table.rows[0]?.exists).toBe(false);
      await inspection.close();
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);
});
