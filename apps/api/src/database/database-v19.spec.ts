import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "./database.service";
import { applySchemaMigrationV19, verifySchemaMigrationV19 } from "./schema-v19";
import { CLEAN_BASELINE_CHECKSUM } from "./database-initialization";
import { randomUUID } from "node:crypto";
import { TaskAssignmentCyclesRepository } from "../work-requests/task-assignment-cycles.repository";

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:"bh103_v19",sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
// Historical migration contracts remain v19 fixtures, not current v20 startup claims.
async function initializeThrough(db:DatabaseService,version:18|19=19) {
  const target=db as unknown as {connect():Promise<void>;runLegacyMigrations():Promise<void>;runSchemaMigrationV17():Promise<void>;runSchemaMigrationV18():Promise<void>;runSchemaMigrationV19():Promise<void>};
  await target.connect();await target.runLegacyMigrations();await target.runSchemaMigrationV17();await target.runSchemaMigrationV18();
  if(version===19)await target.runSchemaMigrationV19();
}
describe.skipIf(!harness.target.allowed)("v19 on disposable PostgreSQL",()=>{
  let created:CreatedPostgresTestDatabase,db:DatabaseService;
  beforeAll(async()=>{
    await harness.ensureDisposableClusterRoles();
    created=await harness.createDatabase("bh103_v19_schema");
    db=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:created.connectionString}));
    await initializeThrough(db);
  },60000);
  afterAll(async()=>{if(created)await harness.closeAndDrop(created,[db]);});
  it("initializes LEGACY v19 without historical workflow effects",async()=>{
    expect((await db.schemaState()).version).toBe(19);
    await verifySchemaMigrationV19({query:db.query.bind(db),exec:async sql=>{await db.query(sql);}},true);
    for(const table of ["task_assignment_cycles","task_justification_requests","task_reassignment_operations","manager_notifications","outbox_events","push_deliveries"])
      expect((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
    expect(CLEAN_BASELINE_CHECKSUM).toBe("60650e7aa4a8ed09711bdf16cad960cd6b622f2b15a783f3d7235fcdf7ba522c");
  });
  it("replays the historical v19 fixture without changing provenance",async()=>{
    const receipt=(await db.query("SELECT * FROM schema_initialization")).rows;
    const restarted=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:created.connectionString}));
    try {await initializeThrough(restarted);expect((await restarted.schemaState()).version).toBe(19);}
    finally{await restarted.onApplicationShutdown();}
    expect((await db.query("SELECT * FROM schema_initialization")).rows).toEqual(receipt);
  });
  it("refuses an earlier v19 variant missing the durable reconciliation column",async()=>{
    await db.query('ALTER TABLE task_reassignment_operations RENAME COLUMN state TO missing_state');
    try {
      await expect(db.schemaState()).rejects.toThrow('Schema migration v19 invariant verification failed');
    } finally {await db.query('ALTER TABLE task_reassignment_operations RENAME COLUMN missing_state TO state');}
    expect((await db.schemaState()).version).toBe(19);
  });
  it("upgrades populated v18 without bulk observation, then bounded backfill resumes without side effects",async()=>{
    const child=await harness.createDatabase('bh103_v19_legacy');
    const old=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:child.connectionString}));
    const internals=old as unknown as {runSchemaMigrationV19():Promise<void>};
    const migrate=internals.runSchemaMigrationV19.bind(old);internals.runSchemaMigrationV19=async()=>undefined;
    try{
      await initializeThrough(old,18);expect((await old.schemaState()).version).toBe(18);
      const receipt=(await old.query('SELECT * FROM schema_initialization')).rows;
      const ledger=(await old.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
      const ids=[randomUUID(),randomUUID()].sort();
      for(const id of ids){
        const request=randomUUID();await old.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
          VALUES($1,$2,$3,'{"kind":"PROBLEM_REPORT","status":"ASSIGNED"}',now(),now())`,[request,randomUUID(),request]);
        await old.query(`INSERT INTO tasks(id,source_request_id,assignee_id,location_id,payload,created_at,updated_at)
          VALUES($1,$2,$3,'80d56d4a-2165-4c0e-a0e9-d0bf50d69a01','{"status":"ASSIGNED"}',now(),now())`,[id,request,randomUUID()]);
      }
      const taskTimes=(await old.query('SELECT id,created_at,updated_at FROM tasks ORDER BY id')).rows;
      await expect(old.transaction(tx=>applySchemaMigrationV19({query:tx.query.bind(tx),exec:async sql=>{
        await tx.query(sql);
        if(sql.includes('CREATE TRIGGER tasks_assignment_context_v19'))throw new Error('synthetic migration failure');
      }},true))).rejects.toThrow('synthetic migration failure');
      expect((await old.query("SELECT to_regclass('public.task_assignment_cycles') AS object")).rows[0]!.object).toBeNull();
      expect((await old.query("SELECT 1 FROM information_schema.columns WHERE table_name='tasks' AND column_name='current_assignment_cycle_id'")).rows).toEqual([]);
      expect((await old.query('SELECT * FROM schema_migrations ORDER BY version')).rows).toEqual(ledger);
      internals.runSchemaMigrationV19=migrate;await internals.runSchemaMigrationV19();
      expect((await old.query('SELECT * FROM schema_initialization')).rows).toEqual(receipt);
      expect((await old.query('SELECT * FROM schema_migrations WHERE version<=18 ORDER BY version')).rows).toEqual(ledger);
      expect((await old.query('SELECT * FROM task_assignment_cycles')).rows).toHaveLength(0);
      const observer=new TaskAssignmentCyclesRepository();
      const first=await old.transaction(tx=>observer.observeLegacyBatch(tx,null,1));expect(first.ids).toEqual([ids[0]]);
      const second=await old.transaction(tx=>observer.observeLegacyBatch(tx,first.lastId,1));expect(second.ids).toEqual([ids[1]]);
      expect((await old.transaction(tx=>observer.observeLegacyBatch(tx,null,100))).ids).toEqual([]);
      const cycles=(await old.query('SELECT * FROM task_assignment_cycles')).rows;expect(cycles).toHaveLength(2);
      expect(cycles.every(c=>c.provenance==='OBSERVED_LEGACY'&&c.assigning_actor_id===null&&c.assigned_at===null)).toBe(true);
      expect((await old.query('SELECT id,created_at,updated_at FROM tasks ORDER BY id')).rows).toEqual(taskTimes);
      for(const table of ['task_justification_requests','task_reassignment_operations','manager_notifications','outbox_events','push_deliveries'])expect((await old.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
    }finally{await harness.closeAndDrop(child,[old]);}
  });
});
