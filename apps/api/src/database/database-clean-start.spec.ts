import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
import {
  type CreatedPostgresTestDatabase,
  PostgresTestHarness,
} from "../../test/postgres-test-harness";
import { IdentityService } from "../auth/identity.service";
import { DatabaseService } from "./database.service";

const cleanStartSourceUrl = process.env.BH103_CLEAN_START_POSTGRES_URL;
const cleanStartHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_clean_start",
  sourceConnectionString: cleanStartSourceUrl,
});

const operationalTables = [
  "users",
  "work_requests",
  "tasks",
  "manager_notifications",
  "audit_events",
  "outbox_events",
  "push_subscriptions",
  "push_deliveries",
  "attachments",
  "auth_session_families",
  "auth_refresh_tokens",
  "divisions",
  "location_divisions",
  "user_location_divisions",
  "user_management_scopes",
] as const;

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

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString, API_SCHEMA_POLICY: "apply" }),
  );
}

async function assertDisposableChildBeforeMigrations(
  created: CreatedPostgresTestDatabase,
): Promise<void> {
  const parsed = new URL(created.connectionString);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//u, ""));
  if (databaseName !== created.databaseName)
    throw new Error("clean_start_database_identity_invalid");

  const pool = new Pool({ connectionString: created.connectionString });
  try {
    const current = await pool.query<{ database_name: string }>(
      "SELECT current_database() AS database_name",
    );
    if (current.rows[0]?.database_name !== created.databaseName) {
      throw new Error("clean_start_database_identity_invalid");
    }
  } finally {
    await pool.end();
  }
}

async function assertCleanBaseline(database: DatabaseService): Promise<void> {
  const versions = await database.query<{ version: number }>(
    "SELECT version FROM schema_migrations ORDER BY version",
  );
  expect(versions.rows.map((row) => row.version)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  ]);

  expect(await database.schemaState()).toMatchObject({ origin: "LEGACY", version: 18 });

  const locations = await database.query<{
    active: boolean;
    code: string;
    id: string;
    name: string;
  }>("SELECT id, code, name, active FROM locations ORDER BY id");
  expect(locations.rows).toEqual(canonicalLocations);

  for (const table of operationalTables) {
    const count = await database.query<{ count: string | number }>(
      `SELECT count(*) AS count FROM ${table}`,
    );
    expect(Number(count.rows[0]?.count), table).toBe(0);
  }

  for (const sequence of ["work_request_code_seq", "task_code_seq"] as const) {
    const state = await database.query<{ is_called: boolean }>(`SELECT is_called FROM ${sequence}`);
    expect(state.rows[0]?.is_called, sequence).toBe(false);
  }
}

describe("clean-start PostgreSQL target safety", () => {
  it("accepts a configured target only when it is a local test database", () => {
    if (cleanStartSourceUrl === undefined) return;
    expect(cleanStartHarness.target).toEqual({ allowed: true, reason: "allowed_local" });
  });
});

describe.skipIf(!cleanStartHarness.target.allowed)("clean-start PostgreSQL contract", () => {
  it("initializes and restarts with canonical v12 catalog data and no v13 memberships", async () => {
    const created = await cleanStartHarness.createDatabase("bh103_clean_start_base");
    let database: DatabaseService | undefined;
    try {
      await assertDisposableChildBeforeMigrations(created);
      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      const identity = new IdentityService(
        new ConfigService({ DEMO_USERS_ENABLED: "false", NODE_ENV: "production" }),
        database,
      );
      await identity.onModuleInit();
      await assertCleanBaseline(database);

      await database.onApplicationShutdown();
      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      const restartedIdentity = new IdentityService(
        new ConfigService({ DEMO_USERS_ENABLED: "false", NODE_ENV: "production" }),
        database,
      );
      await restartedIdentity.onModuleInit();
      await assertCleanBaseline(database);
    } finally {
      await cleanStartHarness.closeAndDrop(created, [database]);
    }
  }, 60_000);
});
