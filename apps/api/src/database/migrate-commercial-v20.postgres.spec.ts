import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "./database.service";
import type { SchemaExecutor } from "./schema-contract";
import { migrateCommercialSchema, validateCommercialTarget } from "./migrate-commercial-v20";

const syntheticTarget = new URL(["postgresql:", "", "example.invalid", "postgres"].join("/"));
syntheticTarget.hostname = "aws-0-eu-central-1.pooler.supabase.com";
syntheticTarget.port = "5432";
syntheticTarget.username = "postgres.iejwixsxkesqyfrwscdr";
syntheticTarget.password = randomUUID();
const env = {
  RAILWAY_PROJECT_ID: "e46cb947-e96d-4fbe-8812-cefb98b64425",
  RAILWAY_ENVIRONMENT_ID: "05f0f479-ad4a-4594-a747-465f008784bb",
  RAILWAY_SERVICE_ID: "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d",
  API_RELEASE_MODE: "maintenance", DATA_STORE: "postgres", COMMERCIAL_MIGRATION_APPROVED: "v18-to-v20",
  COMMERCIAL_CA_SHA256: "a".repeat(64),
  DATABASE_URL: syntheticTarget.toString(),
};
const args = ["--execute-commercial-v20", "--writers-excluded", "--ca-file", "synthetic-ca"];

describe("Commercial target and approval gates", () => {
  it("requires explicit approval and rejects Dev/Test, Client, unexpected URLs and SSL overrides before connection", () => {
    expect(() => validateCommercialTarget(args, env)).not.toThrow();
    expect(() => validateCommercialTarget([], env)).toThrow("EXPLICIT_APPROVAL_REQUIRED");
    expect(() => validateCommercialTarget(args, { ...env, COMMERCIAL_MIGRATION_APPROVED: "" })).toThrow("EXPLICIT_APPROVAL_REQUIRED");
    for (const key of ["NODE_TLS_REJECT_UNAUTHORIZED", "PGSSLMODE", "PGSSLROOTCERT", "PGOPTIONS"])
      expect(() => validateCommercialTarget(args, { ...env, [key]: "synthetic" })).toThrow("UNEXPECTED_CONNECTION_OVERRIDE");
    for (const project of ["a7e9f609-19e0-43c6-bb00-0f2b0f3e6941", "a8c01a79-56d9-4e44-a50b-b9f5d406b381"])
      expect(() => validateCommercialTarget(args, { ...env, RAILWAY_PROJECT_ID: project })).toThrow("COMMERCIAL_TARGET_REQUIRED");
    const localTarget = new URL(env.DATABASE_URL); localTarget.hostname = "localhost";
    for (const url of [localTarget.toString(), env.DATABASE_URL + "?sslmode=disable",
      env.DATABASE_URL.replace("iejwixsxkesqyfrwscdr", "ogjorcenpvkrknjvarve")])
      expect(() => validateCommercialTarget(args, { ...env, DATABASE_URL: url })).toThrow("DATABASE_BINDING_REJECTED");
  });
});

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_comm", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("Commercial migration on isolated PostgreSQL", () => {
  const resources: Array<{ created: CreatedPostgresTestDatabase; db: DatabaseService; client: Client }> = [];
  beforeAll(() => harness.ensureDisposableClusterRoles(), 60_000);
  afterAll(async () => { for (const r of resources) { await r.client.end(); await harness.closeAndDrop(r.created, [r.db]); } });
  async function fixture(version: 18 | 19 = 18) {
    const created = await harness.createDatabase("bh103_comm_upgrade");
    const db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    const client = new Client({ connectionString: created.connectionString });
    await client.connect();
    resources.push({ created, db, client });
    const internal = db as unknown as { connect(): Promise<void>; runLegacyMigrations(): Promise<void>; runSchemaMigrationV17(): Promise<void>; runSchemaMigrationV18(): Promise<void>; runSchemaMigrationV19(): Promise<void> };
    await internal.connect(); await internal.runLegacyMigrations(); await internal.runSchemaMigrationV17(); await internal.runSchemaMigrationV18();
    if (version === 19) await internal.runSchemaMigrationV19();
    return { db, created, client };
  }
  const executor = (client: Client, interruptV20 = false): SchemaExecutor => ({
    query: (sql, values) => client.query(sql, values ? [...values] : undefined), exec: async sql => {
      await client.query(sql);
      if (interruptV20 && sql.includes("CREATE TABLE public.task_justification_review_events")) throw new Error("synthetic interruption");
    },
  });
  it("migrates v18 to v20 once, preserving administrator, data and historical ledger", async () => {
    const { db, created, client } = await fixture();
    const id = randomUUID(), audit = randomUUID();
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES($1::uuid,'Synthetic admin',$1::uuid::text,'synthetic-hash',true,'["EXECUTIVE_MANAGER"]'::jsonb,'[]'::jsonb,now(),now())`, [id]);
    await db.query("INSERT INTO audit_events(id,actor_id,action,resource_id,resource_type,occurred_at,metadata) VALUES($1,$2,'synthetic',$3,'synthetic',now(),'{}')", [audit,id,id]);
    const users = (await db.query("SELECT * FROM users ORDER BY id")).rows;
    const ledger = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    await migrateCommercialSchema(executor(client), created.databaseName);
    expect((await db.schemaState()).version).toBe(20);
    expect((await db.query("SELECT * FROM users ORDER BY id")).rows).toEqual(users);
    expect((await db.query("SELECT * FROM schema_migrations WHERE version<=18 ORDER BY version")).rows).toEqual(ledger);
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE id=$1", [audit])).rows[0]!.n).toBe(1);
    await expect(migrateCommercialSchema(executor(client), created.databaseName)).rejects.toThrow("LEGACY_V18_REQUIRED");
    expect((await db.schemaState()).version).toBe(20);
  }, 60_000);
  it("refuses a wrong database and incompatible v19 without changing them", async () => {
    const a = await fixture(), b = await fixture(19);
    await expect(migrateCommercialSchema(executor(a.client), "wrong_database")).rejects.toThrow("RUNTIME_DATABASE_REJECTED");
    await expect(migrateCommercialSchema(executor(b.client), b.created.databaseName)).rejects.toThrow("LEGACY_V18_REQUIRED");
    expect((await a.db.schemaState()).version).toBe(18);
    expect((await b.db.schemaState()).version).toBe(19);
  }, 60_000);
  it("rolls back both migrations when v20 fails after v19", async () => {
    const { db, created, client } = await fixture();
    const ledger = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    await expect(migrateCommercialSchema(executor(client, true), created.databaseName)).rejects.toThrow("MIGRATION_FAILED_ROLLED_BACK");
    expect((await db.schemaState()).version).toBe(18);
    expect((await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger);
    expect((await db.query("SELECT to_regclass('public.task_assignment_cycles') AS relation")).rows[0]!.relation).toBeNull();
  }, 60_000);
});
