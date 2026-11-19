import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { TaskJustificationsService } from "../work-requests/task-justifications.service";
import { PushDeliveryRepository } from "./push-delivery.repository";
import type { ClaimedPushDelivery, DerivedTaskPushEventPayload } from "./push-delivery.types";

describe("justification Push on disposable local PostgreSQL engine", () => {
  const pg = new PGlite();
  const database = {
    enabled: true,
    query: async (sql: string, values?: readonly unknown[]) => {
      const result = await pg.query(sql, values ? [...values] : undefined);
      return { ...result, rowCount: result.affectedRows ?? result.rows.length };
    },
    transaction: async <T>(work: (tx: DatabaseTransaction) => Promise<T>) => pg.transaction(async tx => work({
      query: async (sql: string, values?: readonly unknown[]) => {
        const result = await tx.query(sql, values ? [...values] : undefined);
        return { ...result, rowCount: result.affectedRows ?? result.rows.length } as never;
      },
    })),
  } as unknown as DatabaseService;
  const repo = new PushDeliveryRepository(database);
  const taskId = randomUUID(), userId = randomUUID(), cycleId = randomUUID(), locationId = randomUUID(), subscriptionId = randomUUID();
  beforeAll(async () => {
    await pg.exec(`CREATE TABLE tasks(id uuid PRIMARY KEY, current_assignment_cycle_id uuid, assignee_id uuid, location_id uuid, payload jsonb);
      CREATE TABLE users(id uuid PRIMARY KEY, active boolean, location_ids jsonb);
      CREATE TABLE task_assignment_cycles(id uuid PRIMARY KEY, task_id uuid, assignee_id uuid, ended_at timestamptz, assigned_at timestamptz);
      CREATE TABLE task_justification_requests(id uuid PRIMARY KEY, assignment_cycle_id uuid, recipient_user_id uuid, kind text, state text);
      CREATE TABLE manager_notifications(id uuid PRIMARY KEY,task_id uuid,location_id uuid,notification_type text,payload jsonb,created_at timestamptz);
      CREATE TABLE outbox_events(id uuid PRIMARY KEY,aggregate_id uuid,event_type text,occurred_at timestamptz,payload jsonb,deduplication_key text,published_at timestamptz);
      CREATE UNIQUE INDEX dedup ON outbox_events(deduplication_key) WHERE deduplication_key IS NOT NULL;
      CREATE TABLE push_subscriptions(id uuid PRIMARY KEY,user_id uuid,active boolean,expiration_time timestamptz);
      CREATE TABLE push_deliveries(id uuid DEFAULT gen_random_uuid(),outbox_event_id uuid,subscription_id uuid,status text DEFAULT 'PENDING',UNIQUE(outbox_event_id,subscription_id));`);
    await pg.query("INSERT INTO tasks VALUES($1,$2,$3,$4,'{\"status\":\"ASSIGNED\"}')",[taskId,cycleId,userId,locationId]);
    await pg.query("INSERT INTO users VALUES($1,true,$2)",[userId,JSON.stringify([locationId])]);
    await pg.query("INSERT INTO task_assignment_cycles VALUES($1,$2,$3,NULL,now())",[cycleId,taskId,userId]);
    await pg.query("INSERT INTO push_subscriptions VALUES($1,$2,true,NULL)",[subscriptionId,userId]);
  }, 30000);
  afterAll(async () => { await pg.close(); });
  async function enqueue(id = randomUUID(), type = "JUSTIFICATION_REQUESTED") {
    const service = new TaskJustificationsService(database, {} as never, {} as never, {} as never);
    const context = { task: { id: taskId, locationId }, cycleId };
    // Exercise the real transactional writer without any live identity/data.
    const writer = service as unknown as { notification(tx: DatabaseTransaction, c: unknown, id: string, requestId: string, type: string, user: string, manager: string): Promise<void> };
    await database.transaction(tx => writer.notification(tx,context,id,id,type,userId,randomUUID()));
    return id;
  }
  it("atomically preserves Inbox and queues only new requested notifications", async () => {
    const id = await enqueue();
    const events = await pg.query<{payload: DerivedTaskPushEventPayload}>("SELECT payload FROM outbox_events WHERE id=$1",[id]);
    expect(events.rows[0]!.payload).toMatchObject({ type: "TASK_JUSTIFICATION_REQUESTED",recipientUserId:userId,taskId,
      expected:{kind:"JUSTIFICATION_PENDING",assignmentCycleId:cycleId,justificationRequestId:id} });
    expect((await pg.query("SELECT 1 FROM manager_notifications WHERE id=$1",[id])).rows).toHaveLength(1);
    const info = await enqueue(randomUUID(),"JUSTIFICATION_ANALYZED");
    expect((await pg.query("SELECT 1 FROM outbox_events WHERE id=$1",[info])).rows).toHaveLength(0);
  });
  it("public create retries reuse the request without re-enqueue; write denial creates nothing", async () => {
    const cycle = randomUUID(), requestId = randomUUID();
    const service = new TaskJustificationsService(database, {} as never, {} as never, {} as never);
    const internals = service as unknown as {
      context: (...args: unknown[]) => Promise<unknown>;
      view: (...args: unknown[]) => Promise<unknown>;
      requests: { ensurePending: (tx: DatabaseTransaction) => Promise<{id:string}> };
    };
    let canWrite = true;
    internals.context = async () => ({ task: {id:taskId,locationId,assigneeId:userId,status:"ASSIGNED"},
      cycleId:cycle,canWrite });
    internals.view = async () => ({assignmentCycleId:cycle,requests:[]});
    internals.requests.ensurePending = async tx => {
      await tx.query(`INSERT INTO task_justification_requests VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT','PENDING')
        ON CONFLICT(id) DO NOTHING`,[requestId,cycle,userId]);
      return {id:requestId};
    };
    const principal = {userId,displayName:"Synthetic",roles:[],locationIds:[locationId]};
    await service.create(taskId,{assignmentCycleId:cycle},principal);
    await service.create(taskId,{assignmentCycleId:cycle},principal);
    expect((await pg.query("SELECT 1 FROM outbox_events WHERE id=$1",[requestId])).rows).toHaveLength(1);
    expect((await pg.query("SELECT 1 FROM manager_notifications WHERE id=$1",[requestId])).rows).toHaveLength(1);
    canWrite=false;
    await expect(service.create(taskId,{assignmentCycleId:cycle},principal)).rejects.toThrow();
    expect((await pg.query("SELECT 1 FROM outbox_events WHERE id=$1",[requestId])).rows).toHaveLength(1);
  });
  it("rolls back the Inbox write when Push enqueue fails", async () => {
    const id=randomUUID();
    await pg.query("INSERT INTO outbox_events(id) VALUES($1)",[id]);
    await expect(enqueue(id)).rejects.toThrow();
    expect((await pg.query("SELECT 1 FROM manager_notifications WHERE id=$1",[id])).rows).toHaveLength(0);
  });
  it("deduplicates materialization and safely finishes without subscriptions", async () => {
    const id=await enqueue();
    expect(await repo.materializeDeliveries(id,userId)).toBe(1);
    expect(await repo.materializeDeliveries(id,userId)).toBe(0);
    const none=await enqueue();
    expect(await repo.materializeDeliveries(none,randomUUID())).toBe(0);
    expect(await repo.markPushEventPublishedIfTerminal(none)).toBe(true);
    expect((await pg.query("SELECT 1 FROM push_deliveries WHERE outbox_event_id=$1",[id])).rows).toHaveLength(1);
  });
  it("locks and checks pending request, cycle, owner and active access before dispatch", async () => {
    const id=await enqueue();
    await pg.query("INSERT INTO task_justification_requests VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT','PENDING')",[id,cycleId,userId]);
    const event=(await pg.query<{payload:DerivedTaskPushEventPayload}>("SELECT payload FROM outbox_events WHERE id=$1",[id])).rows[0]!.payload;
    const claim:ClaimedPushDelivery={deliveryId:randomUUID(),subscriptionId,outboxEventId:id,event,attemptCount:1};
    let sends=0; const send=async()=>{sends++;};
    expect(await repo.withGuardedTaskDelivery(claim,send)).toBe(true);
    const mutations=[
      ["UPDATE task_justification_requests SET state='COMPLETED' WHERE id=$1",[id],"UPDATE task_justification_requests SET state='PENDING' WHERE id=$1",[id]],
      ["UPDATE task_justification_requests SET state='INVALIDATED' WHERE id=$1",[id],"UPDATE task_justification_requests SET state='PENDING' WHERE id=$1",[id]],
      ["UPDATE tasks SET current_assignment_cycle_id=$1",[randomUUID()],"UPDATE tasks SET current_assignment_cycle_id=$1",[cycleId]],
      ["UPDATE tasks SET assignee_id=$1",[randomUUID()],"UPDATE tasks SET assignee_id=$1",[userId]],
      ["UPDATE users SET active=false",[],"UPDATE users SET active=true",[]],
      ["UPDATE users SET location_ids='[]'",[],"UPDATE users SET location_ids=$1",[JSON.stringify([locationId])]],
      ["UPDATE push_subscriptions SET active=false",[],"UPDATE push_subscriptions SET active=true",[]],
    ] as const;
    for(const [sql,values,restore,restoreValues] of mutations){
      await pg.query(sql,[...values]);
      expect(await repo.withGuardedTaskDelivery(claim,send)).toBe(false);
      await pg.query(restore,[...restoreValues]);
    }
    expect(sends).toBe(1);
    // Manual requests can exist on observed legacy cycles with no assignment clock.
    await pg.exec("UPDATE task_assignment_cycles SET assigned_at=NULL");
    expect(await repo.withGuardedTaskDelivery(claim,send)).toBe(true);
    await pg.exec("UPDATE task_assignment_cycles SET assigned_at=now()");
  });
});
