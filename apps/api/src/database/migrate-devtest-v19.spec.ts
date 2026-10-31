import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Client } from "pg";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "./database.service";
import { migrateLegacyV18ToV19, validateDevTestMigration } from "./migrate-devtest-v19";
import type { SchemaExecutor } from "./schema-contract";
import { SCHEMA_MIGRATION_V19_SQL } from "./schema-v19";

const args = ["--execute-devtest-v19", "--writers-excluded", "--ca-file", "/public-ca.crt"];
function environment(): NodeJS.ProcessEnv { return {
  RAILWAY_PROJECT_ID: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941",
  RAILWAY_ENVIRONMENT_ID: "d1e67287-4880-47c7-aae5-f98f48141298",
  RAILWAY_SERVICE_ID: "c1bb2912-88df-49d1-9d47-d8de2338050c",
  API_RELEASE_MODE: "maintenance", API_SCHEMA_POLICY: "apply", DATA_STORE: "postgres",
  DATABASE_URL: "postgresql://postgres.ogjorcenpvkrknjvarve:synthetic-only@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require",
}; }
describe("Development/Test one-shot target and process boundary", () => {
  it("pins session target and removes SSL URL overrides before explicit verified TLS", () => {
    const b = validateDevTestMigration(args, environment());
    expect(new URL(b.connectionString).search).toBe("");
    expect(b.caFile).toBe("/public-ca.crt");
  });
  it("accepts only the approved direct alternative", () => {
    expect(validateDevTestMigration(args, { ...environment(), DATABASE_URL:
      "postgres://postgres:synthetic-only@db.ogjorcenpvkrknjvarve.supabase.co/postgres" })).toBeDefined();
  });
  for (const key of ["RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_SERVICE_ID", "API_RELEASE_MODE", "DATA_STORE"]) {
    it(`rejects incorrect ${key} before connection`, () => {
      expect(() => validateDevTestMigration(args, { ...environment(), [key]: "wrong" })).toThrow("DEVELOPMENT_TEST_TARGET_REQUIRED");
    });
  }
  for (const url of [
    "postgres://postgres:synthetic-only@db.hvpvodjhmmqklrgshwsw.supabase.co/postgres",
    "postgres://postgres.otherproject:synthetic-only@aws-1-eu-west-1.pooler.supabase.com/postgres",
    "postgres://postgres.ogjorcenpvkrknjvarve:synthetic-only@aws-1-eu-west-1.pooler.supabase.com:6543/postgres",
    "postgres://postgres:synthetic-only@127.0.0.1/postgres",
    "postgres://postgres:synthetic-only@db.ogjorcenpvkrknjvarve.supabase.co/other",
    "not-a-url",
  ]) it("rejects an unapproved connection without exposing its value", () => {
    expect(() => validateDevTestMigration(args, { ...environment(), DATABASE_URL: url })).toThrow("DATABASE_BINDING_REJECTED");
  });
  for (const suffix of ["?host=other", "?sslmode=disable", "?sslmode=no-verify", "?sslkey=/private/key"]) {
    it("rejects connection/TLS parameter overrides", () => {
      const env = environment(); env.DATABASE_URL = env.DATABASE_URL!.split("?")[0] + suffix;
      expect(() => validateDevTestMigration(args, env)).toThrow("DATABASE_PARAMETERS_REJECTED");
    });
  }
  it("requires the two explicit operator acknowledgements and rejects extra arguments", () => {
    for (const a of [[], args.slice(1), [...args, "--force"], ["--verify", ...args.slice(1)]])
      expect(() => validateDevTestMigration(a, environment())).toThrow("EXPLICIT_AUTHORIZATION_REQUIRED");
  });
  it("verify-only or absent policy never authorizes a migration", () => {
    for (const policy of ["verify", undefined, "invalid"])
      expect(() => validateDevTestMigration(args, { ...environment(), API_SCHEMA_POLICY: policy })).toThrow("EXPLICIT_MIGRATION_POLICY_REQUIRED");
  });
  it("built help and denied CLI cannot load HTTP, AppModule or workers", () => {
    const entry = resolve("dist/database/migrate-devtest-v19.js");
    const guard = `const M=require('module'),load=M._load;M._load=function(id,...rest){if(['http','node:http','https','node:https','@nestjs/core'].includes(id)||['app.module','processing.worker','cleanup.worker','push-delivery.service'].some(p=>id.includes(p)))throw Error('FORBIDDEN_IMPORT');return load.call(this,id,...rest)};process.argv=['node',${JSON.stringify(entry)},...JSON.parse(process.env.SYNTHETIC_ARGS)];require(${JSON.stringify(entry)});`;
    // require.main is the eval module, so explicitly exercise exported CLI for denial; help uses actual executable.
    const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
    expect(help.status).toBe(0); expect(help.stdout).toContain("--execute-devtest-v19");
    const child = spawnSync(process.execPath, ["-e", guard + `require(${JSON.stringify(entry)}).runDevTestMigration([],{}).catch(e=>{console.log(e.code);process.exitCode=1})`],
      { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, SYNTHETIC_ARGS: "[]" }, timeout: 5000 });
    expect(child.stderr).toBe(""); expect(child.status).toBe(1); expect(child.stdout.trim()).toBe("EXPLICIT_AUTHORIZATION_REQUIRED");
    const denied = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, timeout: 5000 });
    expect(denied.status).toBe(1); expect(JSON.parse(denied.stderr)).toEqual({result:"BLOCKED",code:"DEVELOPMENT_TEST_TARGET_REQUIRED"});
  });
});

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_one", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("one-shot migration on disposable PostgreSQL", () => {
  const resources: Array<{ created: CreatedPostgresTestDatabase; db: DatabaseService[]; clients: Client[] }> = [];
  beforeAll(() => harness.ensureDisposableClusterRoles());
  afterEach(async () => { for (const r of resources.splice(0).reverse()) {
    await Promise.all(r.clients.map(c => c.end().catch(() => {}))); await harness.closeAndDrop(r.created, r.db);
  } });
  async function fixture(version: 18 | 19 = 18) {
    const created = await harness.createDatabase("bh103_one_migration");
    const db = new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:"apply"}));
    resources.push({created,db:[db],clients:[]});
    // Build the exact historical source fixture, independently of current v20 startup.
    const historical=db as unknown as {connect():Promise<void>;runLegacyMigrations():Promise<void>;runSchemaMigrationV17():Promise<void>;runSchemaMigrationV18():Promise<void>;runSchemaMigrationV19():Promise<void>};
    await historical.connect();await historical.runLegacyMigrations();await historical.runSchemaMigrationV17();await historical.runSchemaMigrationV18();
    if(version===19)await historical.runSchemaMigrationV19();
    const client = new Client({connectionString:created.connectionString}); client.on("error",()=>{}); await client.connect();
    resources[resources.length-1]!.clients.push(client);
    const executor: SchemaExecutor = {query:(sql,values)=>client.query(sql,values ? [...values] : undefined),exec:async sql=>{await client.query(sql);}};
    return {created,db,client,executor};
  }
  it("migrates LEGACY v18 to v19 without effects; current v20 verify-only startup refuses further migration", async () => {
    const f=await fixture(); const ledger=(await f.db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    const receipt=(await f.db.query("SELECT * FROM schema_initialization")).rows;
    await migrateLegacyV18ToV19(f.executor,f.created.databaseName);
    expect((await f.db.query("SELECT * FROM schema_migrations WHERE version<=18 ORDER BY version")).rows).toEqual(ledger);
    expect((await f.db.query("SELECT * FROM schema_initialization")).rows).toEqual(receipt);
    const restart=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:f.created.connectionString,API_SCHEMA_POLICY:"verify"}));
    resources[0]!.db.push(restart); await expect(restart.onModuleInit()).rejects.toThrow('migration is not authorized');
    expect((await f.db.schemaState()).version).toBe(19);
    for(const table of ["task_assignment_cycles","task_justification_requests","task_reassignment_operations","manager_notifications","outbox_events","push_deliveries"])
      expect((await restart.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
  });
  it("rejects pristine schema, existing v19, and wrong runtime database", async () => {
    const fresh=await harness.createDatabase("bh103_one_empty");
    resources.push({created:fresh,db:[],clients:[]}); const c=new Client({connectionString:fresh.connectionString});await c.connect();resources[0]!.clients.push(c);
    await expect(migrateLegacyV18ToV19({query:(sql,v)=>c.query(sql,v?[...v]:undefined),exec:async sql=>{await c.query(sql);}},fresh.databaseName)).rejects.toThrow("LEGACY_V18_REQUIRED");
    expect((await c.query("SELECT to_regclass('public.schema_migrations') AS t")).rows[0].t).toBeNull();
    const f=await fixture(19);await expect(migrateLegacyV18ToV19(f.executor,f.created.databaseName)).rejects.toThrow("LEGACY_V18_REQUIRED");
    const v18=await fixture();await expect(migrateLegacyV18ToV19(v18.executor,"wrong_database")).rejects.toThrow("RUNTIME_DATABASE_REJECTED");
    expect((await v18.db.schemaState()).version).toBe(18);
  });
  it("rolls back partial DDL on a deliberately interrupted migration", async () => {
    const f=await fixture(), controller=new AbortController();
    const interrupted:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql===SCHEMA_MIGRATION_V19_SQL)controller.abort();}};
    await expect(migrateLegacyV18ToV19(interrupted,f.created.databaseName,controller.signal)).rejects.toThrow("INTERRUPTED_ROLLED_BACK");
    expect((await f.db.schemaState()).version).toBe(18);
    expect((await f.db.query("SELECT to_regclass('public.task_assignment_cycles') AS t")).rows[0]!.t).toBeNull();
  });
  it("connection termination during DDL work cannot commit a partial migration", async () => {
    const f=await fixture(); const lost:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql===SCHEMA_MIGRATION_V19_SQL)await f.client.end();}};
    await expect(migrateLegacyV18ToV19(lost,f.created.databaseName)).rejects.toThrow("CONNECTION_LOST_STATE_CHECK_REQUIRED");
    expect((await f.db.schemaState()).version).toBe(18);
    expect((await f.db.query("SELECT to_regclass('public.task_assignment_cycles') AS t")).rows[0]!.t).toBeNull();
  });
  it("lost COMMIT response is UNKNOWN, not falsely rolled back or automatically replayed", async () => {
    const f=await fixture();const lost:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql==="COMMIT")throw Error("synthetic-lost-response");}};
    await expect(migrateLegacyV18ToV19(lost,f.created.databaseName)).rejects.toThrow("COMMIT_OUTCOME_UNKNOWN");
    expect((await f.db.schemaState()).version).toBe(19);
    await expect(migrateLegacyV18ToV19(f.executor,f.created.databaseName)).rejects.toThrow("LEGACY_V18_REQUIRED");
  });
});
