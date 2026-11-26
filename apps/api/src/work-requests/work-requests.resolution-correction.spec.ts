import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskVerificationSchema, type AuthPrincipal, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TaskConversationService } from "./task-conversation.service";
import { TaskTimelineService } from "./task-timeline.service";
import { PushDeliveryConfig } from "../push/push-delivery.config";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushDeliveryService } from "../push/push-delivery.service";
import type { PushSender } from "../push/push-delivery.types";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { ReleaseState } from "../release/release-state";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const postgresUrl = process.env.BH103_V14_POSTGRES_URL;
const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_c1", sourceConnectionString: postgresUrl });
const dataDir = postgresUrl ? undefined : mkdtempSync(join(tmpdir(), "barrels-correction-"));
const locationId = randomUUID(), managerId = randomUUID(), assigneeId = randomUUID();
let database: DatabaseService;
let created: CreatedPostgresTestDatabase | undefined;
let repository: WorkRequestsRepository;
const manager: AuthPrincipal = { userId: managerId, displayName: "Manager sintetic", roles: ["EXECUTIVE_MANAGER"], locationIds: [locationId] };

function service(repo = repository) {
  return new WorkRequestsService(new AuditService(database), new AuthorizationService(), new OrganizationService(),
    new OutboxService(database), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
    undefined,undefined,undefined,undefined,undefined,new TaskConversationService(database,repo,new ConfigService({TASK_CONVERSATION_ENABLED:"true"})));
}
async function seed() {
  const now = new Date(Date.now() - 1000).toISOString(), taskId = randomUUID(), requestId = randomUUID();
  const request: WorkRequestDto = { id: requestId, code: `BR-${requestId}`, kind: "PROBLEM_REPORT", title: "Problemă sintetică",
    description: "Descriere originală", reporterId: assigneeId, locationId, assignedTaskId: taskId, status: "RESOLVED", createdAt: now, updatedAt: now };
  const task: TaskDto = { id: taskId, code: `BT-${taskId}`, title: request.title, description: request.description,
    sourceRequestId: requestId, sourceRequestCode: request.code, locationId, assigneeId, assigneeName: "Executant sintetic",
    status: "RESOLVED", resolutionNotes: "Dovadă originală", resolvedAt: now, blockedReviewAt: null, createdAt: now, updatedAt: now };
  await repository.save(request, randomUUID());
  await repository.saveTask(task);
  await repository.saveManagerNotification({ id: randomUUID(), taskId, locationId, assigneeName: task.assigneeName,
    requestCode: request.code, requestId, taskCode: task.code, title: task.title, message: "Rezolvare", type: "TASK_RESOLVED",
    readAtByUserId: {}, createdAt: now });
  return { task, request, input: { action: "REOPEN" as const, reason: "Verifică etanșarea.", expectedTaskUpdatedAt: now, idempotencyKey: randomUUID() } };
}
async function snapshot(task: TaskDto) {
  const result: Record<string, unknown> = { task: await repository.findTaskById(task.id), request: await repository.findById(task.sourceRequestId) };
  for (const [table, column] of [["task_conversation_messages","task_id"], ["task_operational_events", "task_id"], ["audit_events", "resource_id"], ["outbox_events", "aggregate_id"], ["manager_notifications", "task_id"]]) {
    result[table!] = (await database.query(`SELECT * FROM ${table} WHERE ${column}=$1 ORDER BY id`, [task.id])).rows;
  }
  return result;
}

describe("Resolution correction existing review transaction", () => {
  beforeAll(async () => {
    if (postgresUrl) {
      if (!harness.target.allowed) throw new Error("Local disposable PostgreSQL target required");
      created = await harness.createDatabase("bh103_c1_review");
    }
    database = new DatabaseService(new ConfigService(created
      ? { DATA_STORE: "postgres", DATABASE_URL: created.connectionString }
      : { DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
    await database.onModuleInit();
    repository = new WorkRequestsRepository(database);
    await database.query("INSERT INTO locations (id,code,name) VALUES ($1,'C1_TEST','Locație sintetică')", [locationId]);
    for (const id of [managerId, assigneeId]) await database.query(`INSERT INTO users
      (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES ($1,'Utilizator sintetic',$2,'test:test',true,$3::jsonb,$4::jsonb,now(),now())`,
      [id, `C1_${id}`, JSON.stringify(id === managerId ? ["EXECUTIVE_MANAGER"] : ["STAFF"]), JSON.stringify([locationId])]);
  }, 60_000);
  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [database]);
    else { await database?.onApplicationShutdown(); if (dataDir) rmSync(dataDir, { recursive: true, force: true }); }
  });

  it("keeps the same Task, description and evidence; history survives fresh service reads", async () => {
    const f = await seed();
    const corrected = await service().verifyTaskResolution(f.task.id, f.input, manager);
    expect(corrected).toMatchObject({ id: f.task.id, description: f.task.description, resolutionNotes: f.task.resolutionNotes,
      resolvedAt: f.task.resolvedAt, status: "IN_PROGRESS", managerDecision: "REOPENED" });
    expect(await repository.findById(f.request.id)).toMatchObject({ assignedTaskId: f.task.id, status: "REOPENED" });
    const events = await repository.getOperationalEventsRepository().listForTask(f.task.id);
    expect(events).toMatchObject([{ actorId: managerId, taskId: f.task.id, instructionText: f.input.reason,
      eventType: "RESOLUTION_CORRECTION", createdAt: corrected.updatedAt, followUpTaskId: null }]);
    expect(await service(new WorkRequestsRepository(database)).listTaskOperationalHistory(f.task.id, manager))
      .toMatchObject([{ action: "RESOLUTION_CORRECTION", instructionText: f.input.reason }]);
    const executor = { ...manager, userId: assigneeId, roles: ["STAFF"] as AuthPrincipal["roles"] };
    expect(await service().listTaskOperationalHistory(f.task.id, executor)).toHaveLength(1);
  });
  it("replays concurrent/matching retries once and rejects changed payloads", async () => {
    const f = await seed();
    await Promise.all([service().verifyTaskResolution(f.task.id, f.input, manager), service().verifyTaskResolution(f.task.id, f.input, manager)]);
    const before = await snapshot(f.task);
    await service().verifyTaskResolution(f.task.id, f.input, manager);
    expect(await snapshot(f.task)).toEqual(before);
    for (const table of ["task_operational_events", "audit_events", "outbox_events"]) expect(before[table]).toHaveLength(1);
    await expect(service().verifyTaskResolution(f.task.id, { ...f.input, reason: "Altă instrucțiune" }, manager)).rejects.toMatchObject({ response: { error: "idempotency_conflict" } });
  });
  it("preserves independent correction cycles and does not reopen a later cycle on old replay", async () => {
    const f = await seed();
    await service().verifyTaskResolution(f.task.id, f.input, manager);
    const next = await service().transitionTask(f.task.id, { action: "RESOLVE", note: "Noua dovadă de rezolvare" },
      { ...manager, userId: assigneeId, roles: ["STAFF"] });
    await service().verifyTaskResolution(f.task.id, f.input, manager);
    expect((await repository.findTaskById(f.task.id))?.status).toBe("RESOLVED");
    await service().verifyTaskResolution(f.task.id, { ...f.input, expectedTaskUpdatedAt: next.updatedAt, idempotencyKey: randomUUID(), reason: "A doua corectare" }, manager);
    expect(await repository.getOperationalEventsRepository().listForTask(f.task.id)).toHaveLength(2);
  });
  it("keeps legacy close/reopen inputs compatible and rejects malformed retry pairs", () => {
    expect(taskVerificationSchema.safeParse({ action: "CONFIRM_CLOSE" }).success).toBe(true);
    expect(taskVerificationSchema.safeParse({ action: "REOPEN", reason: "Corectează" }).success).toBe(true);
    for (const value of [
      { action: "REOPEN", reason: " " },
      { action: "REOPEN", reason: "Corectează", idempotencyKey: "key" },
      { action: "REOPEN", reason: "Corectează", expectedTaskUpdatedAt: new Date().toISOString() },
      { action: "CONFIRM_CLOSE", idempotencyKey: "key", expectedTaskUpdatedAt: new Date().toISOString() },
    ]) expect(taskVerificationSchema.safeParse(value).success).toBe(false);
  });
  it("rejects stale new corrections and leaves confirm-close free of correction events", async () => {
    const f = await seed(), before = await snapshot(f.task);
    await expect(service().verifyTaskResolution(f.task.id, { ...f.input, expectedTaskUpdatedAt: new Date(0).toISOString() }, manager)).rejects.toBeDefined();
    expect(await snapshot(f.task)).toEqual(before);
    await service().verifyTaskResolution(f.task.id, { action: "CONFIRM_CLOSE" }, manager);
    expect(await repository.getOperationalEventsRepository().listForTask(f.task.id)).toHaveLength(0);
    expect((await repository.findById(f.request.id))?.status).toBe("CLOSED");
  });
  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER"] as const)("retains %s existing review permission without Slice B scope", async role => {
    const f = await seed();
    await expect(service().verifyTaskResolution(f.task.id, f.input, { ...manager, roles: [role] })).resolves.toMatchObject({ id: f.task.id, status: "IN_PROGRESS" });
  });
  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER"] as const)("denies %s self-REOPEN", async role => {
    const f = await seed(), before = await snapshot(f.task);
    await expect(service().verifyTaskResolution(f.task.id, f.input, { ...manager, userId: assigneeId, roles: [role] })).rejects.toBeDefined();
    expect(await snapshot(f.task)).toEqual(before);
  });
  it("denies missing Location access and non-manager roles", async () => {
    const f = await seed();
    for (const actor of [{ ...manager, locationIds: [] }, { ...manager, roles: ["STAFF"] as AuthPrincipal["roles"] }]) {
      await expect(service().verifyTaskResolution(f.task.id, f.input, actor)).rejects.toBeDefined();
    }
  });
  it.each(["INSERT INTO task_operational_events", "INSERT INTO audit_events", "INSERT INTO outbox_events"])("rolls back the entire chain after %s failure", async statement => {
    const f = await seed(), before = await snapshot(f.task);
    const failing = new WorkRequestsRepository({ enabled: true, query: database.query.bind(database),
      transaction: <T>(work: (tx: DatabaseTransaction) => Promise<T>) => database.transaction(tx => work({ query: async <Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]): Promise<QueryResult<Row>> => {
        const result = await tx.query<Row>(sql, values);
        if (sql.includes(statement)) throw new Error("synthetic_correction_failure");
        return result;
      } })),
    } as DatabaseService);
    await expect(service(failing).verifyTaskResolution(f.task.id, f.input, manager)).rejects.toThrow("synthetic_correction_failure");
    expect(await snapshot(f.task)).toEqual(before);
    await service().verifyTaskResolution(f.task.id, f.input, manager);
    expect(await repository.getOperationalEventsRepository().listForTask(f.task.id)).toHaveLength(1);
  });
  describe.skipIf(!harness.target.allowed)("Unified conversation on LEGACY v21", () => {
    const peer: AuthPrincipal = {...manager,userId:randomUUID(),roles:["LOCATION_MANAGER","DIVISION_MANAGER"]};
    const reporter: AuthPrincipal = {...manager,userId:randomUUID(),roles:["STAFF"]};
    const executor: AuthPrincipal = {...manager,userId:assigneeId,roles:["STAFF"]};
    const chat = () => new TaskConversationService(database,repository,new ConfigService({TASK_CONVERSATION_ENABLED:"true"}));
    const timeline = (enabled = true) => new TaskTimelineService(database,new ConfigService({TASK_CONVERSATION_ENABLED:String(enabled)}));
    const body = (task: TaskDto) => ({idempotencyKey:randomUUID(),expectedTaskUpdatedAt:task.updatedAt,resolvedAt:task.resolvedAt!,
      assigneeId:task.assigneeId,instruction:{mode:"new" as const,text:"Verifică etanșarea garniturii."}});
    beforeAll(async () => {
      for (const u of [peer,reporter]) await database.query(`INSERT INTO users
        (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES ($1,'Test',$2,'fixture',true,$3::jsonb,$4::jsonb,now(),now())`,
        [u.userId,u.userId,JSON.stringify(u.roles),JSON.stringify(u.locationIds)]);
      await database.query("INSERT INTO user_management_scopes(id,user_id,location_id) VALUES($1,$2,$3)",[randomUUID(),peer.userId,locationId]);
    });
    afterEach(() => vi.unstubAllEnvs());

    it("commits one linked correction, personal Inbox and the correct Push intents across simultaneous retries and fresh readers", async () => {
      vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED","true");
      const {task,request} = await seed(), input = body(task);
      const [a,b] = await Promise.all([service().correctInConversation(task.id,input,manager),service().correctInConversation(task.id,input,manager)]);
      expect(a).toEqual(b);
      expect(a).toMatchObject({status:"IN_PROGRESS",reopenReason:input.instruction.text,assigneeId,resolutionNotes:task.resolutionNotes});
      expect(await repository.findById(request.id)).toMatchObject({status:"REOPENED",reopenReason:input.instruction.text});
      const saved = await snapshot(task);
      for (const table of ["task_conversation_messages","task_operational_events","audit_events"]) expect(saved[table]).toHaveLength(1);
      const messageId = (saved.task_conversation_messages as {id:string}[])[0]!.id;
      const eventId = (saved.task_operational_events as {id:string}[])[0]!.id;
      expect(saved.audit_events).toMatchObject([{action:"task.reopened",metadata:{reason:input.instruction.text,
        operationalEventId:eventId,conversationMessageId:messageId,conversationMode:"new"}}]);
      const inbox = await database.query("SELECT payload->>'recipientUserId' AS recipient FROM manager_notifications WHERE task_id=$1 AND notification_type='TASK_CONVERSATION_MESSAGE'",[task.id]);
      expect(inbox.rows.map(n=>n.recipient).sort()).toEqual([assigneeId,peer.userId].sort());
      const pushes = saved.outbox_events as {event_type:string;payload:Record<string,string>}[];
      expect(pushes).toHaveLength(2);
      expect(pushes).toEqual(expect.arrayContaining([expect.objectContaining({event_type:"task.reopened",payload:expect.objectContaining({assigneeId})}),
        expect.objectContaining({payload:expect.objectContaining({type:"TASK_CONVERSATION_MESSAGE",recipientUserId:peer.userId})})]));
      const read = await timeline().read(task.id,executor,true);
      expect(read.entries).toMatchObject([{kind:"RESOLUTION_CORRECTION",text:input.instruction.text,unreadNoticeId:expect.any(String)}]);
      expect((await chat().read(task.id,executor,true)).messages).toMatchObject([{id:messageId,text:input.instruction.text}]);
      expect(await service().listTaskOperationalHistory(task.id,executor)).toMatchObject([{instructionText:input.instruction.text}]);
      await service(new WorkRequestsRepository(database)).correctInConversation(task.id,input,manager);
      expect(await snapshot(task)).toEqual(saved);
      await expect(service().correctInConversation(task.id,{...input,instruction:{mode:"reuse",messageId}},manager)).rejects.toMatchObject({status:409});
      await expect(service().correctInConversation(task.id,{...input,instruction:{...input.instruction,text:"Alt motiv"}},manager)).rejects.toMatchObject({status:409});
    });

    it("dispatches exactly one official Push to the assignee and one chat Push to the other manager via a synthetic sender", async () => {
      vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED","true");
      const {task}=await seed(), input=body(task);
      for (const user of [manager,peer,executor,reporter]) {
        const id=randomUUID();
        await database.query(`INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
          VALUES($1,$2,$3,$4::jsonb,now(),now())`,[id,"https://synthetic.invalid/"+id,user.userId,JSON.stringify({keys:{auth:"synthetic",p256dh:"synthetic"}})]);
      }
      const send=vi.fn<PushSender["send"]>(async()=>({statusCode:201}));
      function worker() {
        const pushRepo=new PushDeliveryRepository(database), auth=new AuthorizationService();
        const instance=new PushDeliveryService(auth,new PushDeliveryConfig(new ConfigService({WEB_PUSH_DELIVERY_ENABLED:"true",
          PUSH_DELIVERY_BATCH_SIZE:"500",TASK_CONVERSATION_ENABLED:"true"})),new PushRecipientResolver(auth,pushRepo),pushRepo,
          {assertConfigured(){},send},()=>0.5);
        instance.attachRelease(new ReleaseState());
        return instance;
      }
      const a=worker(), b=worker();
      await a.runOnce(); // Establish the normal activation cutoff before the fresh command.
      await service().correctInConversation(task.id,input,manager);
      await service().correctInConversation(task.id,input,manager);
      await Promise.all([a.runOnce(),b.runOnce()]);
      await a.runOnce();await b.runOnce();
      const calls=send.mock.calls.filter(([,payload])=>"taskId" in payload && payload.taskId===task.id);
      expect(calls.map(([sub,payload])=>[sub.userId,payload.type,payload.url])).toEqual(expect.arrayContaining([
        [assigneeId,"TASK_REOPENED","/tasks?taskId="+task.id],
        [peer.userId,"TASK_CONVERSATION_MESSAGE","/tasks?taskId="+task.id+"&conversation=1"],
      ]));
      expect(calls).toHaveLength(2);
      expect(JSON.stringify(calls.map(([,payload])=>payload))).not.toContain(input.instruction.text);
      const delivered=await timeline().read(task.id,executor,true);
      const notice=delivered.entries[0]!.unreadNoticeId!;
      expect((await chat().markRead([notice],executor)).has(notice)).toBe(true);
      expect((await timeline().read(task.id,executor,false)).unreadCount).toBe(0);
      expect((await timeline().read(task.id,peer,false)).unreadCount).toBe(1);
    });

    it("reuses only an explicitly identified own current-cycle message and keeps its original date", async () => {
      const {task} = await seed(), input = body(task), other = await seed();
      const sent = async (id:string, author:AuthPrincipal) => chat().send(id,author,{text:input.instruction.text,clientMessageId:randomUUID()});
      const old = await sent(task.id,manager), wrong = await sent(task.id,executor), outside = await sent(other.task.id,manager);
      await database.query("UPDATE task_conversation_messages SET created_at=$2 WHERE id=$1",[old.id,task.resolvedAt]);
      const ok = await sent(task.id,manager), before = await snapshot(task);
      for (const id of [old.id,wrong.id,outside.id,randomUUID()]) {
        await expect(service().correctInConversation(task.id,{...input,instruction:{mode:"reuse",messageId:id}},manager)).rejects.toMatchObject({status:409});
      }
      expect(await snapshot(task)).toEqual(before);
      await service().correctInConversation(task.id,{...input,instruction:{mode:"reuse",messageId:ok.id}},manager);
      const read = await timeline().read(task.id,manager,true);
      expect(read.entries.filter(e=>e.kind==="MESSAGE")).toHaveLength(3);
      expect(read.entries.find(e=>e.id===ok.id)).toMatchObject({text:ok.text});
      expect(Date.parse(read.entries.find(e=>e.id===ok.id)!.at)).toBe(Date.parse(ok.sentAt));
      expect(read.entries.find(e=>e.kind==="RESOLUTION_CORRECTION")).toMatchObject({relatedMessageId:ok.id,text:""});
      const historyOnly = await timeline(false).read(task.id,manager,true);
      expect(historyOnly.entries).toMatchObject([{kind:"RESOLUTION_CORRECTION",text:ok.text}]);
      expect(historyOnly.entries[0]).not.toHaveProperty("relatedMessageId");
      expect((await snapshot(task)).task_conversation_messages).toEqual(before.task_conversation_messages);
      expect((await database.query("SELECT id FROM manager_notifications WHERE task_id=$1 AND notification_type='TASK_CONVERSATION_MESSAGE'",[task.id])).rows).toHaveLength(6);
    });

    it.each(["INSERT INTO public.task_conversation_messages","INSERT INTO public.manager_notifications",
      "SELECT gen_random_uuid(),n.task_id","UPDATE tasks","UPDATE work_requests","UPDATE manager_notifications",
      "INSERT INTO task_operational_events","INSERT INTO audit_events","(id, aggregate_id, event_type, occurred_at, payload)"])("reverts every stored effect after %s", async statement => {
      vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED","true");
      const {task} = await seed(), input = body(task), before = await snapshot(task);
      const faulty = new WorkRequestsRepository({enabled:true,query:database.query.bind(database),
        transaction:<T>(fn:(tx:DatabaseTransaction)=>Promise<T>)=>database.transaction(tx=>fn({
          async query<Row extends QueryResultRow>(sql:string,values?:readonly unknown[]) {
            const result=await tx.query<Row>(sql,values);
            if (sql.includes(statement)) throw new Error("synthetic write interruption");
            return result;
          },
        })),
      } as DatabaseService);
      await expect(service(faulty).correctInConversation(task.id,input,manager)).rejects.toThrow("synthetic write interruption");
      expect(await snapshot(task)).toEqual(before);
    });

    it("allows only one decision versus another manager or the existing close action", async () => {
      for (const close of [false,true]) {
        const {task} = await seed();
        const outcomes=await Promise.allSettled([service().correctInConversation(task.id,body(task),manager), close
          ? service().verifyTaskResolution(task.id,{action:"CONFIRM_CLOSE"},peer) : service().correctInConversation(task.id,body(task),peer)]);
        expect(outcomes.filter(r=>r.status==="fulfilled")).toHaveLength(1);
        const saved=await snapshot(task);
        expect(saved.audit_events).toHaveLength(1);
        expect(saved.task_conversation_messages).toHaveLength((saved.task as TaskDto).managerDecision==="CLOSED" ? 0 : 1);
      }
    });

    it("rechecks current grants, actor, assignment and resolution before writing or replaying", async () => {
      const {task} = await seed(), input=body(task);
      for (const actor of [executor,reporter,{...manager,locationIds:[]}]) {
        await expect(service().correctInConversation(task.id,input,actor)).rejects.toBeDefined();
      }
      for (const patch of [{resolvedAt:new Date(0).toISOString()},{assigneeId:randomUUID()},{expectedTaskUpdatedAt:new Date(0).toISOString()}]) {
        await expect(service().correctInConversation(task.id,{...input,...patch},manager)).rejects.toMatchObject({status:409});
      }
      await service().correctInConversation(task.id,input,peer);
      await database.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1",[peer.userId]);
      try {
        await expect(service().correctInConversation(task.id,input,peer)).rejects.toMatchObject({status:404});
        await expect(timeline().read(task.id,peer,true)).rejects.toMatchObject({status:404});
      } finally {await database.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1",[peer.userId]);}
      await service().transitionTask(task.id,{action:"RESOLVE",note:"Rezolvare nouă"},executor);
      await expect(service().correctInConversation(task.id,input,peer)).rejects.toMatchObject({status:409});
      expect((await repository.findTaskById(task.id))?.status).toBe("RESOLVED");
    });

    it("matches historical actors, dates, instructions and reassignment for a reporter without revealing private chat", async () => {
      const {task,request}=await seed();
      await database.query("UPDATE work_requests SET reporter_id=$2,payload=jsonb_set(payload,'{reporterId}',to_jsonb($2::uuid)) WHERE id=$1",[request.id,reporter.userId]);
      for (const kind of ["CONTINUE","REASSIGN","RESOLUTION_CORRECTION"] as const) {
        const id=randomUUID();
        await database.query(`INSERT INTO task_operational_events(id,task_id,event_type,actor_id,instruction_text,created_at)
          VALUES($1,$2,$3,$4,'Același text istoric',$5)`,[id,task.id,kind==="RESOLUTION_CORRECTION"?kind:"BLOCKED_CLARIFICATION",managerId,task.resolvedAt]);
        if(kind==="REASSIGN") await new AuditService(database).record({action:"task.blocked_clarification_reassigned",actorId:managerId,
          resourceType:"task",resourceId:task.id,metadata:{operationalEventId:id,newAssigneeName:"Executant inițial"}});
      }
      const historicChat=await chat().send(task.id,manager,{clientMessageId:randomUUID(),text:"Același text istoric"});
      await database.query("UPDATE task_conversation_messages SET created_at=$1 WHERE id=$2",[task.resolvedAt,historicChat.id]);
      const previous=await service().listTaskOperationalHistory(task.id,reporter);
      const restricted=await timeline().read(task.id,reporter,true);
      expect(restricted).toMatchObject({access:"history",canRequestCorrection:false});
      expect(restricted).not.toHaveProperty("unreadCount");
      expect(restricted.entries.map(e=>({action:e.kind,actorName:e.authorName,createdAt:new Date(e.at).toISOString(),
        instructionText:e.text,...(e.reassignedToName?{reassignedToName:e.reassignedToName}:{})}))).toEqual(previous);
      expect(restricted.entries.every(e=>!e.ownMessage&&!e.relatedMessageId&&!e.unreadNoticeId)).toBe(true);
      expect((await timeline().read(task.id,reporter,false)).entries).toHaveLength(1);
      expect((await timeline().read(task.id,executor,true)).entries).toHaveLength(4);
      await expect(chat().read(task.id,reporter,true)).rejects.toMatchObject({status:404});
    });

    it("uses the stored division, scope, active status and location for every projection, including after reassignment and closure", async () => {
      const {task,request}=await seed(), division=randomUUID(), managerDivision=randomUUID(), member=randomUUID(), outsider=randomUUID();
      await database.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Atelier')",[division,"D_"+division.replaceAll("-","").toUpperCase()]);
      await database.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)",[randomUUID(),locationId,division]);
      await database.transaction(tx=>repository.setTaskResponsibleDivision(task.id,division,tx));
      for(const id of [managerDivision,member,outsider]) {
        await database.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
          VALUES($1,'Test',$2,'fixture',true,$3::jsonb,$4::jsonb,now(),now())`,
          [id,id,JSON.stringify(id===outsider?["EXECUTIVE_MANAGER"]:["DIVISION_MANAGER"]),JSON.stringify(id===outsider?[]:[locationId])]);
      }
      await database.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",[randomUUID(),managerDivision,locationId,division]);
      await database.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",[randomUUID(),member,locationId,division]);
      await database.query("UPDATE work_requests SET reporter_id=$2,payload=jsonb_set(payload,'{reporterId}',to_jsonb($2::uuid)) WHERE id=$1",[request.id,reporter.userId]);
      for (const userId of [managerId,peer.userId,managerDivision,assigneeId]) {
        const projection=await timeline().read(task.id,{...manager,userId},false);
        expect(projection.access).toBe("conversation");
        expect(projection.canRequestCorrection).toBe(userId!==assigneeId);
      }
      for (const userId of [member,outsider]) await expect(timeline().read(task.id,{...manager,userId},true)).rejects.toMatchObject({status:404});
      await database.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1",[managerDivision]);
      await expect(timeline().read(task.id,{...manager,userId:managerDivision},true)).rejects.toMatchObject({status:404});
      const first=await chat().send(task.id,manager,{clientMessageId:randomUUID(),text:"Înainte de reatribuire"});
      await database.query("UPDATE tasks SET assignee_id=$2,payload=jsonb_set(payload,'{assigneeId}',to_jsonb($2::uuid)) WHERE id=$1",[task.id,reporter.userId]);
      await expect(timeline().read(task.id,executor,true)).rejects.toMatchObject({status:404});
      expect((await timeline().read(task.id,reporter,true)).entries).toMatchObject([{id:first.id}]);
      expect((await timeline().read(task.id,reporter,false)).unreadCount).toBe(0);
      await database.query("UPDATE tasks SET payload=jsonb_set(payload,'{managerDecision}','\"CLOSED\"'::jsonb) WHERE id=$1",[task.id]);
      expect((await timeline().read(task.id,manager,true)).canRequestCorrection).toBe(false);
      await chat().send(task.id,reporter,{clientMessageId:randomUUID(),text:"Mesaj după închidere."});
      await database.query("UPDATE users SET active=false WHERE id=$1",[reporter.userId]);
      try {
        await expect(timeline().read(task.id,reporter,true)).rejects.toMatchObject({status:404});
      } finally {
        await database.query("UPDATE users SET active=true WHERE id=$1",[reporter.userId]);
      }
    });
    it("counts bounded reads for a summary and a page and never queries global audit or individual authors", async () => {
      const {task}=await seed();
      const statements:string[]=[];
      const tracked={enabled:true,transaction:<T>(fn:(tx:DatabaseTransaction)=>Promise<T>)=>database.transaction(tx=>fn({
        query<Row extends QueryResultRow>(sql:string,values?:readonly unknown[]){
          statements.push(sql);
          return tx.query<Row>(sql,values);
        },
      }))} as DatabaseService;
      const api=new TaskTimelineService(tracked,new ConfigService({TASK_CONVERSATION_ENABLED:"true"}));
      for(const full of [false,true]){
        statements.length=0;
        await api.read(task.id,manager,full);
        const reads=statements.filter(s=>!s.startsWith("SET TRANSACTION"));
        expect(reads).toHaveLength(full?2:3);
        expect(reads.filter(s=>s.includes("audit_events"))).toHaveLength(1);
        expect(reads.find(s=>s.includes("audit_events"))).toContain("resource_type='task' AND resource_id=$1");
        expect(reads.find(s=>s.includes("audit_events"))).toContain("LEFT JOIN public.users a ON a.id=p.author_id");
      }
    });

    it("serializes an in-flight correction with losing management scope", async () => {
      const {task}=await seed(), before=await snapshot(task);
      let locked!:()=>void, release!:()=>void, reached!:()=>void;
      const acquired=new Promise<void>(ok=>locked=ok), unlock=new Promise<void>(ok=>release=ok), writerAtUser=new Promise<void>(ok=>reached=ok);
      const revoke=database.transaction(async tx=>{
        await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[peer.userId]);
        await tx.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1",[peer.userId]);
        locked();await unlock;
      });
      await acquired;
      const observed=new WorkRequestsRepository({enabled:true,query:database.query.bind(database),
        transaction:<T>(fn:(tx:DatabaseTransaction)=>Promise<T>)=>database.transaction(tx=>fn({
          query<Row extends QueryResultRow>(sql:string,values?:readonly unknown[]){
            if(sql.includes("public.users WHERE id=$1 FOR SHARE"))reached();
            return tx.query<Row>(sql,values);
          },
        })),
      } as DatabaseService);
      try{
        const write=service(observed).correctInConversation(task.id,body(task),peer);
        const refused=expect(write).rejects.toMatchObject({status:404});
        await writerAtUser;release();await revoke;await refused;
        expect(await snapshot(task)).toEqual(before);
      } finally {
        release();await revoke;
        await database.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1",[peer.userId]);
      }
    });

    it("paginates both ways at equal microsecond timestamps across event sources without duplicates", async () => {
      const {task}=await seed(), instant="2026-05-01T12:30:45.001234Z";
      await database.query(`INSERT INTO task_conversation_messages(id,task_id,author_id,client_message_id,body,created_at)
        SELECT gen_random_uuid(),$1,$2,gen_random_uuid(),'Mesaj', $3::timestamptz FROM generate_series(1,35)`,[task.id,managerId,instant]);
      await database.query(`INSERT INTO task_operational_events(id,task_id,event_type,actor_id,instruction_text,created_at)
        SELECT gen_random_uuid(),$1,'RESOLUTION_CORRECTION',$2,'Motiv',$3::timestamptz FROM generate_series(1,30)`,[task.id,managerId,instant]);
      const latest=await timeline().read(task.id,manager,true);
      const middle=await timeline().read(task.id,manager,true,latest.oldest!);
      const first=await timeline().read(task.id,manager,true,middle.oldest!);
      expect([first.entries.length,middle.entries.length,latest.entries.length]).toEqual([5,30,30]);
      expect(first.hasMore).toBe(false);
      expect(new Set([...first.entries,...middle.entries,...latest.entries].map(e=>e.id)).size).toBe(65);
      const forward=await timeline().read(task.id,manager,true,undefined,first.newest!);
      expect(forward.entries).toEqual(middle.entries);
      expect((await timeline().read(task.id,manager,true,undefined,forward.newest!)).entries).toEqual(latest.entries);
      expect((await timeline().read(task.id,manager,false)).entries[0]?.id).toBe(latest.entries.at(-1)?.id);
      const fresh=await chat().send(task.id,manager,{clientMessageId:randomUUID(),text:"Mesaj sosit între pagini."});
      expect((await timeline().read(task.id,manager,true,undefined,latest.newest!)).entries.map(e=>e.id)).toEqual([fresh.id]);
      expect((await timeline().read(task.id,manager,true,middle.oldest!)).entries).toEqual(first.entries);
      await expect(timeline().read(task.id,manager,true,"bad")).rejects.toMatchObject({status:400});
      await expect(timeline().read(task.id,manager,true,first.oldest!,first.newest!)).rejects.toMatchObject({status:400});
    });
  });
});
