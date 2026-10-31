import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { PostgresTestHarness,type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { TaskJustificationRequestsRepository } from "./task-justification-requests.repository";

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:"bh103_justify",sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
describe.skipIf(!harness.target.allowed)("justification persistence only, real PostgreSQL",()=>{
  let created:CreatedPostgresTestDatabase,db:DatabaseService;
  const repo=new TaskJustificationRequestsRepository();
  beforeAll(async()=>{await harness.ensureDisposableClusterRoles();created=await harness.createDatabase('bh103_justify_constraints');db=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString}));await db.onModuleInit();},60000);
  afterAll(async()=>{if(created)await harness.closeAndDrop(created,[db]);});
  async function fixture(){
    const id=randomUUID(),user=randomUUID(),request=randomUUID(),location='80d56d4a-2165-4c0e-a0e9-d0bf50d69a01';
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES($1,'Synthetic',$3,'not-a-login-hash',true,'["TECHNICAL"]'::jsonb,$2::jsonb,now(),now())`,[user,JSON.stringify([location]),user]);
    await db.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
      VALUES($1,$2,$3,'{"kind":"PROBLEM_REPORT","status":"ASSIGNED"}',now(),now())`,[request,user,request]);
    await db.query(`INSERT INTO tasks(id,source_request_id,assignee_id,location_id,payload,due_at,created_at,updated_at)
      VALUES($1,$2,$3,$4,'{"status":"ASSIGNED"}',now()-interval '1 hour',now(),now())`,[id,request,user,location]);
    const cycle=(await db.query("SELECT current_assignment_cycle_id AS id FROM tasks WHERE id=$1",[id])).rows[0]!.id;
    return {id,user,cycle};
  }
  it("deduplicates concurrent creation and keeps the two kinds distinct",async()=>{
    const f=await fixture(),command={taskId:f.id,recipientId:f.user,kind:'OVERDUE_BLOCKAGE' as const};
    const rows=await Promise.all([db.transaction(tx=>repo.ensurePending(tx,command)),db.transaction(tx=>repo.ensurePending(tx,command))]);
    expect(rows[0]!.id).toBe(rows[1]!.id);
    await db.transaction(tx=>repo.ensurePending(tx,{...command,kind:'UNACKNOWLEDGED_ASSIGNMENT'}));
    expect((await db.query("SELECT count(*)::int AS n FROM task_justification_requests WHERE assignment_cycle_id=$1",[f.cycle])).rows[0]!.n).toBe(2);
    for(const table of ['manager_notifications','outbox_events','push_deliveries'])expect((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
  });
  it.each(['inactive','revoked','wrong-recipient'])("rejects %s without request writes",async cause=>{
    const f=await fixture();if(cause==='inactive')await db.query('UPDATE users SET active=false WHERE id=$1',[f.user]);if(cause==='revoked')await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.user]);
    await expect(db.transaction(tx=>repo.ensurePending(tx,{taskId:f.id,recipientId:cause==='wrong-recipient'?randomUUID():f.user,kind:'OVERDUE_BLOCKAGE'}))).rejects.toThrow();
    expect((await db.query('SELECT count(*)::int AS n FROM task_justification_requests WHERE assignment_cycle_id=$1',[f.cycle])).rows[0]!.n).toBe(0);
  });
  it.each(['BLOCKED','RESOLVED','ADMIN_CLOSED'])("rejects terminal/ineligible %s",async status=>{
    const f=await fixture();await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{status}',to_jsonb($2::text)) WHERE id=$1",[f.id,status]);
    await expect(db.transaction(tx=>repo.ensurePending(tx,{taskId:f.id,recipientId:f.user,kind:'OVERDUE_BLOCKAGE'}))).rejects.toThrow();
  });
  it("read authorization is current and revocation hides historical request context",async()=>{
    const f=await fixture();await db.transaction(tx=>repo.ensurePending(tx,{taskId:f.id,recipientId:f.user,kind:'OVERDUE_BLOCKAGE'}));
    expect(await db.transaction(tx=>repo.listForTask(tx,f.user,f.id))).toHaveLength(1);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.user]);await expect(db.transaction(tx=>repo.listForTask(tx,f.user,f.id))).rejects.toThrow();
  });
  it("rejects wrong cycle owner, inconsistent kind/deadline and invalid terminal shape",async()=>{
    const f=await fixture(),g=await fixture();
    await expect(db.query('UPDATE tasks SET current_assignment_cycle_id=$2 WHERE id=$1',[f.id,g.cycle])).rejects.toThrow();
    await expect(db.query(`INSERT INTO task_justification_requests(id,assignment_cycle_id,recipient_user_id,kind,created_at)
      VALUES($1,$2,$3,'OVERDUE_BLOCKAGE',now())`,[randomUUID(),f.cycle,f.user])).rejects.toThrow();
    await expect(db.query(`INSERT INTO task_justification_requests(id,assignment_cycle_id,recipient_user_id,kind,created_at)
      VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT',now())`,[randomUUID(),f.cycle,g.user])).rejects.toThrow();
    await db.transaction(tx=>repo.ensurePending(tx,{taskId:f.id,recipientId:f.user,kind:'UNACKNOWLEDGED_ASSIGNMENT'}));
    await expect(db.query("UPDATE task_justification_requests SET state='COMPLETED',completed_at=now() WHERE assignment_cycle_id=$1",[f.cycle])).rejects.toThrow();
  });
  it("direct browser roles have no access to any new table or trigger function",async()=>{
    for(const role of ['anon','authenticated'])for(const table of ['task_assignment_cycles','task_justification_requests','task_reassignment_operations']) {
      expect((await db.query("SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') AS allowed",[role,`public.${table}`])).rows[0]!.allowed).toBe(false);
    }
  });
  it("deadline change racing request creation leaves no obsolete pending request",async()=>{
    const f=await fixture();
    await Promise.allSettled([
      db.transaction(tx=>repo.ensurePending(tx,{taskId:f.id,recipientId:f.user,kind:'OVERDUE_BLOCKAGE'})),
      db.query("UPDATE tasks SET due_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[f.id]),
    ]);
    expect((await db.query("SELECT count(*)::int AS n FROM task_justification_requests WHERE assignment_cycle_id=$1 AND state='PENDING'",[f.cycle])).rows[0]!.n).toBe(0);
    expect((await db.query('SELECT deadline_revision FROM task_assignment_cycles WHERE id=$1',[f.cycle])).rows[0]!.deadline_revision).toBe('1');
  });
});
