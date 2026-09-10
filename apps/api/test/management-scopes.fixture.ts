import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AuthPrincipal } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { PostgresTestHarness } from "./postgres-test-harness";
import { HistoricalV16DatabaseService as DatabaseService } from "./historical-v16-database";

export const scopeIds = {
  executive: "10000000-0000-4000-8000-000000000001",
  dm: "10000000-0000-4000-8000-000000000002",
  lm: "10000000-0000-4000-8000-000000000003",
  location: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
  otherLocation: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
  division: "30000000-0000-4000-8000-000000000001",
  otherDivision: "30000000-0000-4000-8000-000000000002",
  mapping: "40000000-0000-4000-8000-000000000001",
};
export const scopeExecutive: AuthPrincipal = {
  displayName: "Test Executive",
  userId: scopeIds.executive,
  locationIds: [scopeIds.location],
  roles: ["EXECUTIVE_MANAGER"],
};
export const scopePostgresHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_v15",
  sourceConnectionString: process.env.BH103_V15_POSTGRES_URL,
});

export type ScopeTestEngine = "pglite" | "postgres";
export interface V15Internals {
  runSchemaMigrationV15(): Promise<void>;
  applySchemaMigrationV15(executor: unknown, includePostgresSecurity: boolean): Promise<void>;
}
export const v15Internals = (database: DatabaseService): V15Internals =>
  database as unknown as V15Internals;

export async function scopeTestDatabase(engine: ScopeTestEngine, version: 14 | 15 = 15) {
  const directory =
    engine === "pglite" ? mkdtempSync(join(tmpdir(), "barrels-v15-test-")) : undefined;
  const created =
    engine === "postgres"
      ? await scopePostgresHarness.createDatabase("bh103_v15_scope")
      : undefined;
  const config = created
    ? { DATA_STORE: "postgres", DATABASE_URL: created.connectionString }
    : { DATA_STORE: "pglite", PGLITE_DATA_DIR: directory };
  const handles: DatabaseService[] = [];
  const make = () => {
    const database = new DatabaseService(new ConfigService(config));
    // This fixture deliberately exercises the historical v14/v15 boundary.
    (database as unknown as { runSchemaMigrationV16(): Promise<void> }).runSchemaMigrationV16 =
      async () => undefined;
    // DatabaseService shutdown is not idempotent; the harness owns each handle once.
    const shutdown = database.onApplicationShutdown.bind(database);
    let closed = false;
    database.onApplicationShutdown = async () => {
      if (closed) return;
      await shutdown();
      closed = true;
    };
    handles.push(database);
    return database;
  };
  const cleanup = async () => {
    if (created) await scopePostgresHarness.closeAndDrop(created, handles);
    else {
      await Promise.all(handles.map((database) => database.onApplicationShutdown()));
      if (directory) {
        const exact = resolve(directory);
        if (
          !exact.startsWith(resolve(tmpdir()) + "\\barrels-v15-test-") &&
          !exact.startsWith(resolve(tmpdir()) + "/barrels-v15-test-")
        )
          throw new Error("unsafe test cleanup target");
        rmSync(exact, { recursive: true, force: true });
      }
    }
  };
  const database = make();
  const original = v15Internals(database).runSchemaMigrationV15.bind(database);
  if (version === 14) v15Internals(database).runSchemaMigrationV15 = async () => undefined;
  try {
    await database.onModuleInit();
  } catch (error) {
    await cleanup();
    throw error;
  } finally {
    v15Internals(database).runSchemaMigrationV15 = original;
  }
  return { database, make, cleanup };
}

export async function seedScopeFixture(database: DatabaseService): Promise<void> {
  for (const [id, role] of [
    [scopeIds.executive, "EXECUTIVE_MANAGER"],
    [scopeIds.dm, "DIVISION_MANAGER"],
    [scopeIds.lm, "LOCATION_MANAGER"],
  ]) {
    await database.query(
      `INSERT INTO users (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
      VALUES ($1, 'Scope test user', $2, 'test-only-hash', $3::jsonb, $4::jsonb, now(), now())`,
      [id, `scope.${id}`, JSON.stringify([role]), JSON.stringify([scopeIds.location])],
    );
  }
  await database.query(
    "INSERT INTO divisions (id, code, name) VALUES ($1, 'FOOD', 'Food'), ($2, 'TECHNICAL', 'Technical')",
    [scopeIds.division, scopeIds.otherDivision],
  );
  await database.query(
    "INSERT INTO location_divisions (id, location_id, division_id) VALUES ($1, $2, $3)",
    [scopeIds.mapping, scopeIds.location, scopeIds.division],
  );
  // An unrelated membership proves that foundation/configuration never consumes or mutates it.
  await database.query(
    "INSERT INTO user_location_divisions (id, user_id, location_id, division_id) VALUES ($1, $2, $3, $4)",
    [randomUUID(), scopeIds.executive, scopeIds.location, scopeIds.division],
  );
  const requestId = randomUUID();
  const taskId = randomUUID();
  await database.query(
    `INSERT INTO work_requests (id, reporter_id, idempotency_key, payload, created_at, updated_at)
    VALUES ($1, $2, $3, $4::jsonb, now(), now())`,
    [
      requestId,
      scopeIds.dm,
      `v15-${requestId}`,
      JSON.stringify({ locationId: scopeIds.location, sentinel: "request" }),
    ],
  );
  await database.query(
    `INSERT INTO tasks (id, source_request_id, assignee_id, location_id, responsible_division_id, payload, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, '{"sentinel":"task"}'::jsonb, now(), now())`,
    [taskId, requestId, scopeIds.dm, scopeIds.location, scopeIds.division],
  );
}

export async function scopeBusinessSnapshot(database: DatabaseService) {
  const snapshot: Record<string, unknown> = {};
  for (const table of [
    "users",
    "locations",
    "divisions",
    "location_divisions",
    "user_location_divisions",
    "tasks",
    "work_requests",
    "manager_notifications",
    "outbox_events",
  ]) {
    snapshot[table] = (await database.query(`SELECT * FROM ${table} ORDER BY id`)).rows;
  }
  return snapshot;
}
