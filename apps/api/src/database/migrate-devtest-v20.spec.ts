import { prepareCommercialV22Predeploy } from "./migrate-devtest-v20";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Client } from "pg";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "./database.service";
import { preflightV22 } from "./preflight-v22";
import { inspectV21AttachmentAccess } from "./v22-permissions";
import { migrateLegacyV19ToV20, validateDevTestV20Migration } from "./migrate-devtest-v20";
import type { SchemaExecutor } from "./schema-contract";
import { SCHEMA_MIGRATION_V20_SQL } from "./schema-v20";
import { prepareDevTestPredeploy, prepareClientV21Predeploy, prepareCommercialV21Predeploy, prepareDevTestV20Predeploy } from "./migrate-devtest-v20";
import { migrateLegacyDevTestSchema, validateDevTestMigration } from "./migrate-devtest-v19";
import { runInNewContext } from "node:vm";
import * as crypto from "node:crypto";
import type { AuthPrincipal, TaskDto } from "@barrels/contracts";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { TaskJustificationRequestsRepository } from "../work-requests/task-justification-requests.repository";
import { TaskJustificationsService } from "../work-requests/task-justifications.service";
import { AuditService } from "../audit/audit.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { AuthorizationService } from "../authorization/authorization.service";

const args = ["--execute-devtest-v20", "--writers-excluded", "--ca-file", "/public-ca.crt"];
// Synthetic VM execution exercises the exact generated Node expression without hosted access.
function wrapperProbe(options:{scope?:"client"|"commercial";status?:number;stderr?:string;stdout?:string;signal?:string;badCa?:boolean;existing?:boolean;extraArgs?:boolean}={}, target: 20 | 22 = 20) {
  const prepare = { devtest: prepareDevTestV20Predeploy, client: prepareClientV21Predeploy, commercial: prepareCommercialV21Predeploy };
  const prepared = options.scope === "commercial" && target === 22 ? prepareCommercialV22Predeploy(approvedCa, "postgres")
    : options.scope ? prepare[options.scope](approvedCa) : prepareDevTestPredeploy(approvedCa, target);
  const code=prepared.preDeployCommand[0]!.slice("node -e '".length,-1);
  const calls:unknown[][]=[],output:string[]=[],errors:string[]=[];
  const processStub={argv:options.extraArgs?['node','&&']:['node'],execPath:'/node',env:{DATA_STORE:'postgres'},exitCode:0};
  let bytes:Buffer|undefined;
  runInNewContext(code,{Buffer,process:processStub,Date,console:{log:(v:string)=>output.push(v),error:(v:string)=>errors.push(v)},require:(name:string)=>{
    if(name==='node:crypto')return options.badCa?{...crypto,createHash:()=>({update:()=>({digest:()=> 'bad'})})}:crypto;
    if(name==='node:fs')return {writeFileSync:(_p:string,b:Buffer,config:unknown)=>{
      expect(config).toEqual({flag:'wx',mode:384});if(options.existing)throw Error('EEXIST');bytes=b;
    },readFileSync:()=>bytes};
    if(name==='node:child_process')return {spawnSync:(...call:unknown[])=>{calls.push(call);return {
      status:options.status??0,signal:options.signal,stderr:options.stderr??'',
      stdout:options.stdout??JSON.stringify({result:'PASS',schema:options.scope?21:20,http:false,workers:false}),
    };}};
    throw Error('Unexpected module');
  }});
  return {calls,output,errors,status:processStub.exitCode};
}

describe('v20 Pre-Deploy wrapper preserves reviewed single-child semantics',()=>{
  it('validates approved public CA then invokes the absolute v20 CLI exactly once',()=>{
    const result=wrapperProbe();expect(result.status).toBe(0);expect(result.calls).toHaveLength(1);
    expect(result.calls[0]![1]).toEqual(['/app/apps/api/dist/database/migrate-devtest-v20.js','--execute-devtest-v20','--writers-excluded','--ca-file','/tmp/barrels-devtest-ca.crt']);
    expect(result.output.at(-1)).toBe(JSON.stringify({result:'PASS',schema:20,http:false,workers:false}));
  });
  it.each([7,1])('propagates child exit %i and never retries or prints raw child output',status=>{
    const result=wrapperProbe({status,stderr:'synthetic private child details'});
    expect(result.status).toBe(status);expect(result.calls).toHaveLength(1);
    expect(result.errors).toEqual([JSON.stringify({result:'BLOCKED',code:'MIGRATION_CHILD_FAILED'})]);
  });
  it('preserves COMMIT UNKNOWN without replay',()=>{
    const result=wrapperProbe({status:1,stderr:JSON.stringify({result:'BLOCKED',code:'COMMIT_OUTCOME_UNKNOWN'})});
    expect(result.status).toBe(1);expect(result.calls).toHaveLength(1);expect(result.errors.join()).toContain('COMMIT_OUTCOME_UNKNOWN');
  });
  it.each(['','{}',JSON.stringify({result:'PASS',schema:19,http:false,workers:false})])('rejects false-success receipt %j',stdout=>{
    const result=wrapperProbe({stdout});expect(result.status).toBe(1);expect(result.errors.join()).toContain('MIGRATION_SUCCESS_RECEIPT_MISSING');
  });
  it.each([{badCa:true},{existing:true},{extraArgs:true}])('rejects unsafe preparation before any child %j',options=>{
    const result=wrapperProbe(options);expect(result.status).toBe(1);expect(result.calls).toHaveLength(0);
  });
  it('rejects interrupted child without a second invocation',()=>{
    const result=wrapperProbe({signal:'SIGTERM'});expect(result.status).toBe(1);expect(result.calls).toHaveLength(1);
  });
  it('rejects an unapproved certificate during generation',()=>{
    expect(()=>prepareDevTestV20Predeploy(Buffer.from('synthetic-invalid-ca'))).toThrow();
  });
});
describe('Client Production v21 Pre-Deploy uses only the fixed, single-child migration',()=>{
  it('pins the Client CLI, scopes apply to its child, and requires the v21 receipt',()=>{
    const result=wrapperProbe({scope:"client"});
    expect(prepareClientV21Predeploy(approvedCa).preDeployTimeoutSeconds).toBe(300);
    expect(result.status).toBe(0);expect(result.calls).toHaveLength(1);
    expect(result.calls[0]![1]).toEqual(['/app/apps/api/dist/database/migrate-client-v21.js','--execute-client-v21','--writers-excluded','--ca-file','/tmp/barrels-client-ca.crt']);
    expect(result.calls[0]![2]).toMatchObject({env:{DATA_STORE:'postgres',API_RELEASE_MODE:'maintenance',API_SCHEMA_POLICY:'apply'}});
    expect(result.output.at(-1)).toBe(JSON.stringify({result:'PASS',schema:21,http:false,workers:false}));
  });
  it('waits for reconciliation, never replays an uncertain commit',()=>{
    const result=wrapperProbe({scope:"client",status:1,stderr:JSON.stringify({result:'BLOCKED',code:'COMMIT_OUTCOME_UNKNOWN'})});
    expect(result.status).toBe(1);expect(result.calls).toHaveLength(1);
    expect(result.errors.join()).toContain('COMMIT_OUTCOME_UNKNOWN');
  });
  it('refuses the old schema receipt',()=>{
    const result=wrapperProbe({scope:"client",stdout:JSON.stringify({result:'PASS',schema:20,http:false,workers:false})});
    expect(result.status).toBe(1);expect(result.calls).toHaveLength(1);
    expect(result.errors.join()).toContain('MIGRATION_SUCCESS_RECEIPT_MISSING');
  });
});

it("binds Commercial's public CA, approval and migration to a single maintenance child", () => {
  const result = wrapperProbe({ scope: "commercial" });
  expect(result.status).toBe(0);
  expect(result.calls).toHaveLength(1);
  expect(result.calls[0]![1]).toEqual(["/app/apps/api/dist/database/migrate-commercial-v21.js", "--execute-commercial-v21", "--writers-excluded", "--ca-file", "/tmp/barrels-commercial-ca.crt"]);
  expect(result.calls[0]![2]).toMatchObject({ env: { API_RELEASE_MODE: "maintenance", API_SCHEMA_POLICY: "apply", COMMERCIAL_MIGRATION_APPROVED: "v20-to-v21" } });
  expect(result.output).toContain("MIGRATION_CLI_START");
  expect(result.output.at(-1)).toBe(JSON.stringify({ result: "PASS", schema: 21, http: false, workers: false }));
  expect(wrapperProbe({ scope: "commercial", badCa: true }).calls).toHaveLength(0);
  const uncertain = wrapperProbe({ scope: "commercial", signal: "SIGTERM" });
  expect(uncertain.status).toBe(1);
  expect(uncertain.calls).toHaveLength(1);
});
function environment(): NodeJS.ProcessEnv { return {
  RAILWAY_PROJECT_ID: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941",
  RAILWAY_ENVIRONMENT_ID: "d1e67287-4880-47c7-aae5-f98f48141298",
  RAILWAY_SERVICE_ID: "c1bb2912-88df-49d1-9d47-d8de2338050c",
  API_RELEASE_MODE: "maintenance", API_SCHEMA_POLICY: "apply", DATA_STORE: "postgres",
  DATABASE_URL: "postgresql://postgres.ogjorcenpvkrknjvarve:synthetic-only@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require",
}; }
describe("Development/Test v22 migration entrypoint", () => {
  const v22Args = ["--execute-devtest-v22", "--writers-excluded", "--ca-file", "/public-ca.crt"];
  it("binds the command to the exact target and maintenance policy before opening a connection", () => {
    expect(validateDevTestMigration(v22Args, environment(), 22).caFile).toBe("/public-ca.crt");
    expect(() => validateDevTestMigration(args, environment(), 22)).toThrow("EXPLICIT_AUTHORIZATION_REQUIRED");
    expect(() => validateDevTestMigration(v22Args, { ...environment(), RAILWAY_SERVICE_ID: "other" }, 22)).toThrow("DEVELOPMENT_TEST_TARGET_REQUIRED");
    expect(() => validateDevTestMigration(v22Args, { ...environment(), API_RELEASE_MODE: "normal" }, 22)).toThrow("DEVELOPMENT_TEST_TARGET_REQUIRED");
  });
  it("accepts only a v22 receipt from one migration process without HTTP or workers", () => {
    const receipt = JSON.stringify({result:"PASS",schema:22,http:false,workers:false});
    const accepted = wrapperProbe({stdout:receipt}, 22);
    expect(accepted.status).toBe(0);
    expect(accepted.calls).toHaveLength(1);
    expect(accepted.calls[0]![1]).toEqual(["/app/apps/api/dist/database/migrate-devtest-v22.js", ...v22Args.slice(0, 3), "/tmp/barrels-devtest-ca.crt"]);
    expect(accepted.output.at(-1)).toBe(receipt);
    const wrongVersion = wrapperProbe({}, 22);
    expect(wrongVersion.status).toBe(1);
    expect(wrongVersion.calls).toHaveLength(1);
    expect(wrongVersion.errors.join()).toContain("MIGRATION_SUCCESS_RECEIPT_MISSING");
  });
});
describe("Development/Test one-shot target and process boundary", () => {
  it("pins session target and removes SSL URL overrides before explicit verified TLS", () => {
    const b = validateDevTestV20Migration(args, environment());
    expect(new URL(b.connectionString).search).toBe("");
    expect(b.caFile).toBe("/public-ca.crt");
  });
  it("accepts only the approved direct alternative", () => {
    expect(validateDevTestV20Migration(args, { ...environment(), DATABASE_URL:
      "postgres://postgres:synthetic-only@db.ogjorcenpvkrknjvarve.supabase.co/postgres" })).toBeDefined();
  });
  for (const key of ["RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_SERVICE_ID", "API_RELEASE_MODE", "DATA_STORE"]) {
    it(`rejects incorrect ${key} before connection`, () => {
      expect(() => validateDevTestV20Migration(args, { ...environment(), [key]: "wrong" })).toThrow("DEVELOPMENT_TEST_TARGET_REQUIRED");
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
    expect(() => validateDevTestV20Migration(args, { ...environment(), DATABASE_URL: url })).toThrow("DATABASE_BINDING_REJECTED");
  });
  for (const suffix of ["?host=other", "?sslmode=disable", "?sslmode=no-verify", "?sslkey=/private/key"]) {
    it("rejects connection/TLS parameter overrides", () => {
      const env = environment(); env.DATABASE_URL = env.DATABASE_URL!.split("?")[0] + suffix;
      expect(() => validateDevTestV20Migration(args, env)).toThrow("DATABASE_PARAMETERS_REJECTED");
    });
  }
  it("requires the two explicit operator acknowledgements and rejects extra arguments", () => {
    for (const a of [[], args.slice(1), [...args, "--force"], ["--verify", ...args.slice(1)]])
      expect(() => validateDevTestV20Migration(a, environment())).toThrow("EXPLICIT_AUTHORIZATION_REQUIRED");
  });
  it("verify-only or absent policy never authorizes a migration", () => {
    for (const policy of ["verify", undefined, "invalid"])
      expect(() => validateDevTestV20Migration(args, { ...environment(), API_SCHEMA_POLICY: policy })).toThrow("EXPLICIT_MIGRATION_POLICY_REQUIRED");
  });
  it("built help and denied CLI cannot load HTTP, AppModule or workers", () => {
    const entry = resolve("dist/database/migrate-devtest-v20.js");
    const guard = `const M=require('module'),load=M._load;M._load=function(id,...rest){if(['http','node:http','https','node:https','@nestjs/core'].includes(id)||['app.module','processing.worker','cleanup.worker','push-delivery.service'].some(p=>id.includes(p)))throw Error('FORBIDDEN_IMPORT');return load.call(this,id,...rest)};process.argv=['node',${JSON.stringify(entry)},...JSON.parse(process.env.SYNTHETIC_ARGS)];require(${JSON.stringify(entry)});`;
    // require.main is the eval module, so explicitly exercise exported CLI for denial; help uses actual executable.
    const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
    expect(help.status).toBe(0); expect(help.stdout).toContain("--execute-devtest-v20");
    const child = spawnSync(process.execPath, ["-e", guard + `require(${JSON.stringify(entry)}).runDevTestV20Migration([],{}).catch(e=>{console.log(e.code);process.exitCode=1})`],
      { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, SYNTHETIC_ARGS: "[]" }, timeout: 5000 });
    expect(child.stderr).toBe(""); expect(child.status).toBe(1); expect(child.stdout.trim()).toBe("EXPLICIT_AUTHORIZATION_REQUIRED");
    const denied = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, timeout: 5000 });
    expect(denied.status).toBe(1); expect(JSON.parse(denied.stderr)).toEqual({result:"BLOCKED",code:"DEVELOPMENT_TEST_TARGET_REQUIRED"});
  });
});

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_v20cli", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("one-shot migration on disposable PostgreSQL", () => {
  const resources: Array<{ created: CreatedPostgresTestDatabase; db: DatabaseService[]; clients: Client[] }> = [];
  beforeAll(() => harness.ensureDisposableClusterRoles());
  afterEach(async () => { for (const r of resources.splice(0).reverse()) {
    await Promise.all(r.clients.map(c => c.end().catch(() => {}))); await harness.closeAndDrop(r.created, r.db);
  } });
  async function fixture(version: 18 | 19 | 20 | 21 = 19) {
    const created = await harness.createDatabase("bh103_v20cli_migration");
    const db = new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:"apply"}));
    resources.push({created,db:[db],clients:[]});
    // Build the exact historical source fixture, independently of current v20 startup.
    const historical=db as unknown as {connect():Promise<void>;runLegacyMigrations():Promise<void>;runSchemaMigrationV17():Promise<void>;runSchemaMigrationV18():Promise<void>;runSchemaMigrationV19():Promise<void>};
    await historical.connect();await historical.runLegacyMigrations();await historical.runSchemaMigrationV17();await historical.runSchemaMigrationV18();
    if(version>=19)await historical.runSchemaMigrationV19();
    if(version>=20)await (db as unknown as {runSchemaMigrationV20():Promise<void>}).runSchemaMigrationV20();
    if(version===21)await (db as unknown as {runSchemaMigrationV21():Promise<void>}).runSchemaMigrationV21();
    const client = new Client({connectionString:created.connectionString}); client.on("error",()=>{}); await client.connect();
    resources[resources.length-1]!.clients.push(client);
    const executor: SchemaExecutor = {query:(sql,values)=>client.query(sql,values ? [...values] : undefined),exec:async sql=>{await client.query(sql);}};
    return {created,db,client,executor};
  }
  it("requires the reviewed database owner for the commercial v22 transaction", async () => {
    const f = await fixture(21);
    const owner = (await f.client.query<{ owner: string }>(
      "SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()",
    )).rows[0]!.owner;
    for (const differentOwner of [undefined, "wrong_synthetic_owner"]) {
      await expect(migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName, undefined, "commercial", differentOwner))
        .rejects.toThrow("MIGRATION_FAILED_ROLLED_BACK");
      expect(await f.db.schemaState()).toMatchObject({ origin: "LEGACY", version: 21 });
    }
    await migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName, undefined, "commercial", owner);
    expect(await f.db.schemaState()).toMatchObject({ origin: "LEGACY", version: 22 });
  });
  it("migrates exactly LEGACY v21 to verified v22 and refuses a replay", async () => {
    const f = await fixture(21);
    const ledger = "SELECT * FROM public.schema_migrations WHERE version <= 21 ORDER BY version";
    const before = (await f.client.query(ledger)).rows;
    await expect(migrateLegacyDevTestSchema(f.executor, 22, "wrong_database")).rejects.toThrow("RUNTIME_DATABASE_REJECTED");
    await migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName);
    expect(await f.db.schemaState()).toMatchObject({origin:"LEGACY", version:22});
    await expect(migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName)).rejects.toThrow("LEGACY_V21_REQUIRED");
    expect((await f.client.query(ledger)).rows).toEqual(before);
    expect((await f.client.query("SELECT version FROM public.schema_migrations WHERE version >= 22")).rows).toEqual([{version:22}]);
  });
  it("recognizes the eight restored PG17 grants and removes only the attachment ACL", async () => {
    const f = await fixture(21);
    await f.client.query("GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.attachments TO service_role");
    await f.client.query("BEGIN READ ONLY");
    try {
      expect(await preflightV22(f.executor)).toMatchObject({serviceRoleAttachmentGrant:"revoke_known_eight"});
      await expect(inspectV21AttachmentAccess(f.executor, false)).rejects.toThrow("V22_UNRECOGNIZED_ATTACHMENT_ACL");
    } finally { await f.client.query("ROLLBACK"); }
    await migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName);
    expect((await f.client.query("SELECT has_table_privilege('service_role','public.attachments','SELECT,INSERT,UPDATE,DELETE,MAINTAIN') AS allowed")).rows).toEqual([{allowed:false}]);
    expect(await f.db.schemaState()).toMatchObject({origin:"LEGACY",version:22});
  });
  it.each([
    "GRANT SELECT ON public.attachments TO service_role",
    "GRANT ALL ON public.attachments TO service_role WITH GRANT OPTION",
    "GRANT SELECT ON public.attachments TO PUBLIC",
    "GRANT SELECT(id) ON public.attachments TO authenticated",
  ])("rejects unrecognized v21 permissions and preserves the ledger: %s", async grant => {
    const f = await fixture(21);
    await f.client.query(grant);
    await expect(preflightV22(f.executor)).rejects.toThrow(/V22_/);
    await expect(migrateLegacyDevTestSchema(f.executor, 22, f.created.databaseName)).rejects.toThrow("MIGRATION_FAILED_ROLLED_BACK");
    expect(await f.db.schemaState()).toMatchObject({origin:"LEGACY",version:21});
  });
  it("detects an inherited database-wide privilege even with no table grant", async () => {
    const f = await fixture(21);
    await f.client.query("BEGIN");
    try {
      await f.client.query("GRANT pg_read_all_data TO authenticated WITH INHERIT FALSE, SET TRUE");
      await expect(preflightV22(f.executor)).rejects.toThrow("V22_UNSAFE_API_ROLE_MEMBERSHIP");
    } finally { await f.client.query("ROLLBACK"); }
  });
  it("migrates LEGACY v19 to v20 without side effects and requires the next migration for current startup", async () => {
    const f=await fixture(); const ledger=(await f.db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    const receipt=(await f.db.query("SELECT * FROM schema_initialization")).rows;
    await migrateLegacyV19ToV20(f.executor,f.created.databaseName);
    expect((await f.db.query("SELECT * FROM schema_migrations WHERE version<=19 ORDER BY version")).rows).toEqual(ledger);
    expect((await f.db.query("SELECT * FROM schema_initialization")).rows).toEqual(receipt);
    const restart=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:f.created.connectionString,API_SCHEMA_POLICY:"verify"}));
    resources[0]!.db.push(restart); await expect(restart.onModuleInit()).rejects.toThrow("migration is not authorized");
    expect((await f.db.schemaState()).version).toBe(20);
    for(const table of ["task_justification_review_events","task_assignment_cycles","task_justification_requests","task_reassignment_operations","manager_notifications","outbox_events","push_deliveries"])
      expect((await restart.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
  });
  it("rejects pristine schema, existing v20, and wrong runtime database", async () => {
    const fresh=await harness.createDatabase("bh103_v20cli_empty");
    resources.push({created:fresh,db:[],clients:[]}); const c=new Client({connectionString:fresh.connectionString});await c.connect();resources[0]!.clients.push(c);
    await expect(migrateLegacyV19ToV20({query:(sql,v)=>c.query(sql,v?[...v]:undefined),exec:async sql=>{await c.query(sql);}},fresh.databaseName)).rejects.toThrow("LEGACY_V19_REQUIRED");
    expect((await c.query("SELECT to_regclass('public.schema_migrations') AS t")).rows[0].t).toBeNull();
    const f=await fixture(20);await expect(migrateLegacyV19ToV20(f.executor,f.created.databaseName)).rejects.toThrow("LEGACY_V19_REQUIRED");
    const wrong=await fixture();await expect(migrateLegacyV19ToV20(wrong.executor,"wrong_database")).rejects.toThrow("RUNTIME_DATABASE_REJECTED");
    expect((await wrong.db.schemaState()).version).toBe(19);
    const v18=await fixture(18);await expect(migrateLegacyV19ToV20(v18.executor,v18.created.databaseName)).rejects.toThrow("LEGACY_V19_REQUIRED");
    expect((await v18.db.schemaState()).version).toBe(18);
  });
  it("rolls back partial DDL on a deliberately interrupted migration", async () => {
    const f=await fixture(), controller=new AbortController();
    const interrupted:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql===SCHEMA_MIGRATION_V20_SQL)controller.abort();}};
    await expect(migrateLegacyV19ToV20(interrupted,f.created.databaseName,controller.signal)).rejects.toThrow("INTERRUPTED_ROLLED_BACK");
    expect((await f.db.schemaState()).version).toBe(19);
    expect((await f.db.query("SELECT to_regclass('public.task_justification_review_events') AS t")).rows[0]!.t).toBeNull();
  });
  it("connection termination during DDL work cannot commit a partial migration", async () => {
    const f=await fixture(); const lost:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql===SCHEMA_MIGRATION_V20_SQL)await f.client.end();}};
    await expect(migrateLegacyV19ToV20(lost,f.created.databaseName)).rejects.toThrow("CONNECTION_LOST_STATE_CHECK_REQUIRED");
    expect((await f.db.schemaState()).version).toBe(19);
    expect((await f.db.query("SELECT to_regclass('public.task_justification_review_events') AS t")).rows[0]!.t).toBeNull();
  });
  it("lost COMMIT response is UNKNOWN, not falsely rolled back or automatically replayed", async () => {
    const f=await fixture();const lost:SchemaExecutor={...f.executor,exec:async sql=>{await f.executor.exec(sql);if(sql==="COMMIT")throw Error("synthetic-lost-response");}};
    await expect(migrateLegacyV19ToV20(lost,f.created.databaseName)).rejects.toThrow("COMMIT_OUTCOME_UNKNOWN");
    expect((await f.db.schemaState()).version).toBe(20);
    await expect(migrateLegacyV19ToV20(f.executor,f.created.databaseName)).rejects.toThrow("LEGACY_V19_REQUIRED");
  });
  it("serializes racing invocations and applies exactly one migration",async()=>{
    const f=await fixture(),other=new Client({connectionString:f.created.connectionString});await other.connect();resources[0]!.clients.push(other);
    const executor:SchemaExecutor={query:(sql,v)=>other.query(sql,v?[...v]:undefined),exec:async sql=>{await other.query(sql);}};
    const outcomes=await Promise.allSettled([migrateLegacyV19ToV20(f.executor,f.created.databaseName),migrateLegacyV19ToV20(executor,f.created.databaseName)]);
    expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(1);
    expect(outcomes.filter(o=>o.status==='rejected')).toHaveLength(1);
    expect((await f.db.query('SELECT count(*)::int n FROM schema_migrations WHERE version=20')).rows[0]!.n).toBe(1);
  });
  it('preserves populated v19 justification history, then supports authorized review/Inbox/retry without external effects',async()=>{
    const f=await fixture(),locationId=crypto.randomUUID(),now=new Date().toISOString();
    await f.db.query("INSERT INTO locations(id,code,name) VALUES($1,'SYNTHETIC','Synthetic')",[locationId]);
    async function actor(role:AuthPrincipal['roles'][number]):Promise<AuthPrincipal>{
      const userId=crypto.randomUUID();
      await f.db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1::uuid,'Synthetic',$1::text,'not-a-login',true,$2::jsonb,$3::jsonb,now(),now())`,[userId,JSON.stringify([role]),JSON.stringify([locationId])]);
      return {userId,displayName:'Synthetic',roles:[role],locationIds:[locationId]};
    }
    const manager=await actor('EXECUTIVE_MANAGER'),executor=await actor('TECHNICAL');
    const repo=new WorkRequestsRepository(f.db),audit=new AuditService(f.db);
    const sourceId=crypto.randomUUID();
    await repo.save({id:sourceId,code:'SYNTHETIC',title:'Synthetic',description:'Synthetic',reporterId:manager.userId,
      locationId,kind:'PROBLEM_REPORT',status:'ASSIGNED',createdAt:now,updatedAt:now},crypto.randomUUID());
    const task:TaskDto={id:crypto.randomUUID(),code:'SYNTHETIC',title:'Synthetic',description:'Synthetic',assigneeId:executor.userId,
      assigneeName:executor.displayName,locationId,sourceRequestId:sourceId,sourceRequestCode:'SYNTHETIC',status:'ASSIGNED',blockedReviewAt:null,createdAt:now,updatedAt:now};
    await repo.saveTask(task);
    const request=await f.db.transaction(tx=>new TaskJustificationRequestsRepository().ensurePending(tx,{taskId:task.id,recipientId:executor.userId,kind:'UNACKNOWLEDGED_ASSIGNMENT'}));
    const initial=await audit.record({actorId:executor.userId,action:'TASK_UNACKNOWLEDGED_JUSTIFICATION_SUBMITTED',resourceId:request!.id,
      resourceType:'TASK_JUSTIFICATION',metadata:{taskId:task.id,assignmentCycleId:request!.assignment_cycle_id,reason:'Preserved original'}});
    await f.db.query("UPDATE task_justification_requests SET state='COMPLETED',completed_at=now(),terminal_reason='JUSTIFICATION_SUBMITTED',response_reference=$2 WHERE id=$1",[request!.id,initial.id]);
    const tables=['work_requests','tasks','task_assignment_cycles','task_justification_requests','audit_events','manager_notifications','outbox_events','push_deliveries'];
    const before=await Promise.all(tables.map(async table=>(await f.db.query(`SELECT row_to_json(t) row FROM ${table} t ORDER BY id`)).rows));
    await migrateLegacyV19ToV20(f.executor,f.created.databaseName);
    expect(await Promise.all(tables.map(async table=>(await f.db.query(`SELECT row_to_json(t) row FROM ${table} t ORDER BY id`)).rows))).toEqual(before);
    const service=new TaskJustificationsService(f.db,repo,new TaskManagementScopeAuthorization(new AuthorizationService()),audit);
    const question={operationId:crypto.randomUUID(),predecessorId:null,kind:'CLARIFICATION_REQUESTED',message:'Explain further'};
    await service.review(task.id,request!.id,question,manager);
    expect((await service.inbox(executor))[0]!.type).toBe('JUSTIFICATION_CLARIFICATION_REQUESTED');
    const response={operationId:crypto.randomUUID(),predecessorId:question.operationId,kind:'CLARIFICATION_RESPONDED',message:'Additional explanation'};
    await service.review(task.id,request!.id,response,executor);
    await service.review(task.id,request!.id,response,executor);
    expect((await service.list(task.id,manager)).requests[0]).toMatchObject({reason:'Preserved original',reviewEvents:expect.any(Array)});
    expect((await service.list(task.id,manager)).requests[0]!.reviewEvents).toHaveLength(2);
    expect((await service.inbox(manager))[0]!.type).toBe('JUSTIFICATION_CLARIFICATION_RESPONDED');
    await f.db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[executor.userId]);
    await expect(service.review(task.id,request!.id,response,executor)).rejects.toThrow();
    expect(await service.inbox(executor)).toEqual([]);
    for(const table of ['outbox_events','push_deliveries']) expect((await f.db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0]!.n).toBe(0);
  });
});

// Public provider CA fixture; no private key or credentials.
const approvedCa = Buffer.from("-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n");

it("executes only the fixed Commercial v22 child and requires the exact success receipt", () => {
  const target = {scope:"commercial" as const};
  const receipt = JSON.stringify({result:"PASS",schema:22,http:false,workers:false});
  const accepted = wrapperProbe({...target,stdout:receipt}, 22);
  expect(accepted.status).toBe(0);
  expect(accepted.calls).toHaveLength(1);
  expect(accepted.calls[0]![1]).toEqual(["/app/apps/api/dist/database/migrate-commercial-v22.js","--execute-commercial-v22","--writers-excluded","--ca-file","/tmp/barrels-commercial-ca.crt"]);
  expect(accepted.calls[0]![2]).toMatchObject({env:{V22_EXPECTED_DATABASE_OWNER:"postgres",API_RELEASE_MODE:"maintenance",API_SCHEMA_POLICY:"apply",COMMERCIAL_MIGRATION_APPROVED:"v21-to-v22"}});
  expect(accepted.output.at(-1)).toBe(receipt);
  expect(wrapperProbe(target,22).status).toBe(1);
  const unknown=wrapperProbe({...target,status:1,stderr:JSON.stringify({result:"BLOCKED",code:"COMMIT_OUTCOME_UNKNOWN"})},22);
  expect(unknown.calls).toHaveLength(1);
  expect(unknown.errors.join()).toContain("COMMIT_OUTCOME_UNKNOWN");
});
