import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "./database.service";
import { applySchemaMigrationV20,verifySchemaMigrationV20 } from "./schema-v20";
import type { SchemaExecutor } from "./schema-contract";

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:'bh103_v20',sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
describe.skipIf(!harness.target.allowed)('additive v20 migration on real disposable PostgreSQL',()=>{
  const resources:Array<{created:CreatedPostgresTestDatabase;db:DatabaseService}>=[];
  beforeAll(()=>harness.ensureDisposableClusterRoles(),60000);
  afterAll(async()=>{ for(const resource of resources)await harness.closeAndDrop(resource.created,[resource.db]); });
  async function fixture(version=19) {
    const created=await harness.createDatabase('bh103_v20_upgrade');
    const db=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:'apply'}));
    resources.push({created,db});
    const bootstrap=db as unknown as {connect():Promise<void>;runLegacyMigrations():Promise<void>;runSchemaMigrationV17():Promise<void>;runSchemaMigrationV18():Promise<void>;runSchemaMigrationV19():Promise<void>};
    await bootstrap.connect(); await bootstrap.runLegacyMigrations(); await bootstrap.runSchemaMigrationV17(); await bootstrap.runSchemaMigrationV18();
    if(version===19)await bootstrap.runSchemaMigrationV19();
    expect((await db.schemaState()).version).toBe(version);
    const marker=(await db.query("SELECT current_setting('bh103.disposable_cluster') marker")).rows[0]!.marker;
    expect(marker).toBe('on');
    return {db,created};
  }
  const migrate=(db:DatabaseService,fail=false)=>db.transaction(async tx=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v20'))");
    const executor:SchemaExecutor={query:tx.query.bind(tx),exec:async sql=>{
      await tx.query(sql);
      if(fail && sql.includes('ENABLE ROW LEVEL SECURITY'))throw new Error('Synthetic migration interruption');
    }};
    await applySchemaMigrationV20(executor,true);
  });
  it('preserves v19 data/provenance/ledger and leaves current-schema startup to the separately authorized migration',async()=>{
    const {db,created}=await fixture();
    const id=randomUUID();
    await db.query("INSERT INTO audit_events(id,actor_id,action,resource_id,resource_type,occurred_at,metadata) VALUES($1,$2,'synthetic.original',$3,'synthetic',now(),'{\"preserved\":true}')",[id,randomUUID(),randomUUID()]);
    const ledger=(await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
    const audit=(await db.query('SELECT * FROM audit_events WHERE id=$1',[id])).rows;
    const provenance=(await db.query('SELECT * FROM schema_initialization')).rows;
    await migrate(db);
    expect((await db.schemaState()).version).toBe(20);
    expect((await db.query('SELECT * FROM schema_migrations WHERE version<=19 ORDER BY version')).rows).toEqual(ledger);
    expect((await db.query('SELECT * FROM audit_events WHERE id=$1',[id])).rows).toEqual(audit);
    expect((await db.query('SELECT * FROM schema_initialization')).rows).toEqual(provenance);
    expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events')).rows[0]!.n).toBe(0);
    expect((await db.query('SELECT count(*)::int n FROM manager_notifications')).rows[0]!.n).toBe(0);
    await migrate(db);
    expect((await db.query('SELECT count(*)::int n FROM schema_migrations WHERE version=20')).rows[0]!.n).toBe(1);
    const restarted=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:'verify'}));
    try { await expect(restarted.onModuleInit()).rejects.toThrow("migration is not authorized"); }
    finally { await restarted.onApplicationShutdown(); }
  },60000);
  it('verify-only startup refuses v19 without applying v20',async()=>{
    const {db,created}=await fixture();
    const verifier=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:'verify'}));
    try { await expect(verifier.onModuleInit()).rejects.toThrow('migration is not authorized'); }
    finally { await verifier.onApplicationShutdown(); }
    expect((await db.schemaState()).version).toBe(19);
    expect((await db.query("SELECT to_regclass('public.task_justification_review_events') relation")).rows[0]!.relation).toBeNull();
  },60000);
  it('rolls back interrupted DDL, ACL, trigger and ledger as one unit',async()=>{
    const {db}=await fixture();
    const ledger=(await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
    await expect(migrate(db,true)).rejects.toThrow('Synthetic migration interruption');
    expect((await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows).toEqual(ledger);
    expect((await db.query("SELECT to_regclass('public.task_justification_review_events') relation")).rows[0]!.relation).toBeNull();
    expect((await db.query("SELECT 1 FROM pg_proc WHERE proname='task_justification_review_guard_v20'")).rows).toHaveLength(0);
    expect((await db.schemaState()).version).toBe(19);
  },60000);
  it('rejects a wrong source version and detects trigger/security drift',async()=>{
    const {db}=await fixture(18);
    await expect(migrate(db)).rejects.toThrow('ledger invariant');
    expect((await db.query("SELECT to_regclass('public.task_justification_review_events') relation")).rows[0]!.relation).toBeNull();
    const current=await fixture(); await migrate(current.db);
    await current.db.query('ALTER TABLE task_justification_review_events DISABLE ROW LEVEL SECURITY');
    const executor:SchemaExecutor={query:current.db.query.bind(current.db),exec:async sql=>{await current.db.query(sql);}};
    await expect(verifySchemaMigrationV20(executor,true)).rejects.toThrow('invariant');
  },60000);
});
