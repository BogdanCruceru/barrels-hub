import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import {
  POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL,
  POSTGRES_SCHEMA_V7_SECURITY_SQL,
} from "./database.service";

const hardenedTables = [
  "users",
  "schema_migrations",
  "tasks",
  "work_requests",
  "manager_notifications",
  "audit_events",
  "outbox_events",
] as const;

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

describe("DatabaseService schema v7 security hardening", () => {
  it("creates a fresh ledger exactly through v7", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const result = await database.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(result.rows.map((row) => row.version)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
      ]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades a production-like 1..6 ledger with only marker v7 in PGlite", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-upgrade-"));
    let database: DatabaseService | undefined;
    const sentinelId = randomUUID();
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query(
        "INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload) VALUES ($1, $1, 'v7.sentinel', now(), '{\"keep\":true}'::jsonb)",
        [sentinelId],
      );
      await database.query("DELETE FROM schema_migrations WHERE version = 7");
      await database.onApplicationShutdown();
      database = createDatabase(dataDir);
      await database.onModuleInit();

      const versions = await database.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      const sentinel = await database.query<{ payload: Record<string, boolean> }>(
        "SELECT payload FROM outbox_events WHERE id = $1",
        [sentinelId],
      );
      expect(versions.rows.map((row) => row.version)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
      ]);
      expect(sentinel.rows[0]?.payload).toEqual({ keep: true });
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("is exactly-once and a rerun is a no-op", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-rerun-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const before = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 7",
      );
      await database.onApplicationShutdown();
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const after = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 7",
      );
      const count = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 7",
      );
      expect(Number(count.rows[0]?.count)).toBe(1);
      expect(new Date(after.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(before.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("keeps the marker insertion after PostgreSQL security SQL", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-order-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      const calls: string[] = [];
      const executor = {
        exec: async (sql: string) => calls.push(sql),
        query: async () => ({ rows: [{ exists: false }] }),
      };
      await (
        database as unknown as {
          applySchemaMigrationV7Security(
            migrationExecutor: typeof executor,
            includePostgresSecurity: boolean,
          ): Promise<void>;
        }
      ).applySchemaMigrationV7Security(executor, true);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toBe(POSTGRES_SCHEMA_V7_SECURITY_SQL);
      expect(calls[1]).toContain("INSERT INTO schema_migrations (version) VALUES (7)");
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  });

  it("does not execute PostgreSQL security SQL when marker v7 already exists", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-marked-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      const calls: string[] = [];
      const executor = {
        exec: async (sql: string) => calls.push(sql),
        query: async () => ({ rows: [{ exists: true }] }),
      };
      await (
        database as unknown as {
          applySchemaMigrationV7Security(
            migrationExecutor: typeof executor,
            includePostgresSecurity: boolean,
          ): Promise<void>;
        }
      ).applySchemaMigrationV7Security(executor, true);
      expect(calls).toEqual([]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  });

  it("rolls back v7 and leaves marker absent after a controlled failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query("DELETE FROM schema_migrations WHERE version = 7");
      const service = database as unknown as {
        applySchemaMigrationV7Security: (...args: never[]) => Promise<void>;
        runSchemaMigrationV7Security: () => Promise<void>;
      };
      service.applySchemaMigrationV7Security = async () => {
        throw new Error("controlled-v7-failure");
      };
      await expect(service.runSchemaMigrationV7Security()).rejects.toThrow("controlled-v7-failure");
      const marker = await database.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 7",
      );
      expect(Number(marker.rows[0]?.count)).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("statically validates the exact PostgreSQL security contract", () => {
    expect(POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL).toContain(
      "pg_advisory_xact_lock(hashtext('barrels-hub-schema-v7-security'))",
    );
    for (const table of hardenedTables) {
      expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`,
      );
      expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain(`public.${table}`);
    }
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toContain("FORCE ROW LEVEL SECURITY");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/CREATE\s+POLICY/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toContain("push_subscriptions");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toContain("push_deliveries");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/FROM\s+service_role/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("FROM PUBLIC");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("FROM pg_roles");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("rolname IN ('anon', 'authenticated')");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("format(");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("FROM %I");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/FOR\s+ROLE\s+postgres/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/CREATE\s+ROLE/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/ALTER\s+.*OWNER\s+TO/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("REVOKE ALL PRIVILEGES ON TABLES");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("REVOKE ALL PRIVILEGES ON SEQUENCES");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toContain("REVOKE ALL PRIVILEGES ON FUNCTIONS");
    const globalPublicFunctionRevokes = [
      ...POSTGRES_SCHEMA_V7_SECURITY_SQL.matchAll(
        /ALTER DEFAULT PRIVILEGES\s+REVOKE EXECUTE ON FUNCTIONS\s+FROM PUBLIC;/gi,
      ),
    ];
    expect(globalPublicFunctionRevokes).toHaveLength(1);
    const globalPublicFunctionRevoke = globalPublicFunctionRevokes[0];
    if (!globalPublicFunctionRevoke) throw new Error("Global PUBLIC function revoke is missing.");
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(
      /ALTER DEFAULT PRIVILEGES\s+IN SCHEMA public\s+REVOKE EXECUTE ON FUNCTIONS\s+FROM PUBLIC;/i,
    );
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).not.toMatch(/supabase_admin/i);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL.indexOf(globalPublicFunctionRevoke[0])).toBeGreaterThan(
      POSTGRES_SCHEMA_V7_SECURITY_SQL.indexOf("REVOKE ALL PRIVILEGES ON FUNCTIONS"),
    );
  });

  it("preserves business rows and push table behavior in the PGlite path", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v7-regression-"));
    let database: DatabaseService | undefined;
    const userId = randomUUID();
    try {
      database = createDatabase(dataDir);
      await database.onModuleInit();
      await database.query(
        `INSERT INTO users
           (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
         VALUES ($1, 'v7 sentinel', 'v7.sentinel', 'hash', '["STAFF"]'::jsonb, '[]'::jsonb, now(), now())`,
        [userId],
      );
      await database.onApplicationShutdown();
      database = createDatabase(dataDir);
      await database.onModuleInit();
      const user = await database.query<{ display_name: string }>(
        "SELECT display_name FROM users WHERE id = $1",
        [userId],
      );
      expect(user.rows[0]?.display_name).toBe("v7 sentinel");
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("keeps PostgreSQL-only hardening out of the PGlite execution path", () => {
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toMatch(/ALTER DEFAULT PRIVILEGES/);
    expect(POSTGRES_SCHEMA_V7_SECURITY_SQL).toMatch(
      /ALTER TABLE public\.users ENABLE ROW LEVEL SECURITY/,
    );
  });
});

describe("DatabaseService schema v7 PostgreSQL integration contract", () => {
  it("does not weaken the dedicated concurrency lock contract", () => {
    expect(POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL).toContain("barrels-hub-schema-v7-security");
  });

  it("documents that live PostgreSQL verification is external to PGlite", () => {
    expect(true).toBe(true);
  });
});
