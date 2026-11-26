import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskFollowUpSchema, requestReportExportQuerySchema, type AuthPrincipal, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { ReportingRepository } from "../reporting/reporting.repository";
import { RequestReportingRepository } from "../reporting/request-reporting.repository";
import { normalizeRequestFilters } from "../reporting/request-reporting.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";
import { TaskTimelineService } from "./task-timeline.service";

const postgresUrl = process.env.BH103_V14_POSTGRES_URL;
const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_c2a", sourceConnectionString: postgresUrl });
const dataDir = postgresUrl ? undefined : mkdtempSync(join(tmpdir(), "barrels-follow-up-"));
let created: CreatedPostgresTestDatabase | undefined;
let database: DatabaseService;
let repository: WorkRequestsRepository;
function service(repo = repository) {
  return new WorkRequestsService(new AuditService(database), new AuthorizationService(), new OrganizationService(),
    new OutboxService(database), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), database), undefined,
    new AdminTaskResponsibleDivisionRepository(database, repo), new AssignmentEligibilityRepository(database));
}
async function seed() {
  const locationId = randomUUID(), divisionId = randomUUID(), managerId = randomUUID(), assigneeId = randomUUID(), otherId = randomUUID();
  const now = new Date(Date.now() - 1000).toISOString(), taskId = randomUUID(), requestId = randomUUID();
  await database.query("INSERT INTO locations (id,code,name) VALUES ($1,$2,'Locație sintetică')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
  await database.query("INSERT INTO divisions (id,code,name) VALUES ($1,$2,'Divizie sintetică')", [divisionId, `D_${divisionId.replaceAll("-", "").toUpperCase()}`]);
  await database.query("INSERT INTO location_divisions (id,location_id,division_id,active) VALUES ($1,$2,$3,true)", [randomUUID(), locationId, divisionId]);
  for (const id of [managerId, assigneeId, otherId]) {
    await database.query(`INSERT INTO users (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES ($1::uuid,'Utilizator sintetic',$1::text,'test:test',true,$2::jsonb,$3::jsonb,now(),now())`,
      [id, JSON.stringify(id === managerId ? ["EXECUTIVE_MANAGER"] : ["STAFF"]), JSON.stringify([locationId])]);
    await database.query("INSERT INTO user_location_divisions (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,true)", [randomUUID(), id, locationId, divisionId]);
  }
  const request: WorkRequestDto = { id: requestId, code: `BR-${requestId}`, kind: "PROBLEM_REPORT", title: "Problemă sintetică",
    description: "Descriere originală", reporterId: assigneeId, locationId, assignedTaskId: taskId, status: "RESOLVED", createdAt: now, updatedAt: now };
  const task: TaskDto = { id: taskId, code: `BT-${taskId}`, title: request.title, description: request.description,
    sourceRequestId: requestId, sourceRequestCode: request.code, locationId, responsibleDivisionId: divisionId,
    assigneeId, assigneeName: "Utilizator sintetic", status: "RESOLVED", resolutionNotes: "Dovadă originală", resolvedAt: now,
    acknowledgedAt: now, startedAt: now, seenAt: now, blockedAt: now, blockReason: "Blocaj anterior",
    blockedReviewAt: null, createdAt: now, updatedAt: now };
  await repository.save(request, randomUUID());
  await repository.saveTask(task);
  await repository.saveManagerNotification({ id: randomUUID(), taskId, locationId, assigneeName: task.assigneeName,
    requestCode: request.code, requestId, taskCode: task.code, title: task.title, message: "Rezolvare", type: "TASK_RESOLVED",
    readAtByUserId: {}, createdAt: now });
  const actor: AuthPrincipal = { userId: managerId, displayName: "Manager sintetic", roles: ["EXECUTIVE_MANAGER"], locationIds: [locationId] };
  const input = { instruction: "Intervenție ulterioară neutră", assigneeId, responsibleDivisionId: divisionId,
    dueAt: new Date(Date.now() + 3600_000).toISOString(), expectedTaskUpdatedAt: now, idempotencyKey: randomUUID() };
  return { task, request, actor, input, otherId };
}
type Fixture = Awaited<ReturnType<typeof seed>>;
async function actorRole(f: Fixture, role: AuthPrincipal["roles"][number], scope = false) {
  f.actor.roles = [role];
  await database.query("UPDATE users SET roles=$2::jsonb WHERE id=$1", [f.actor.userId, JSON.stringify([role])]);
  if (scope) await database.query("INSERT INTO user_management_scopes (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,true)",
    [randomUUID(), f.actor.userId, f.task.locationId, f.input.responsibleDivisionId]);
}
async function snapshot(f: Fixture) {
  const result: Record<string, unknown> = { request: await repository.findById(f.request.id) };
  result.tasks = (await database.query("SELECT * FROM tasks WHERE source_request_id=$1 ORDER BY id", [f.request.id])).rows;
  for (const [table, column] of [["task_operational_events", "task_id"], ["audit_events", "resource_id"], ["outbox_events", "aggregate_id"], ["manager_notifications", "task_id"]]) {
    result[table!] = (await database.query(`SELECT * FROM ${table} WHERE ${column} IN (SELECT id FROM tasks WHERE source_request_id=$1) ORDER BY id`, [f.request.id])).rows;
  }
  return result;
}
function failingRepository(statement: string, occurrence = 1) {
  let matches = 0;
  return new WorkRequestsRepository({ enabled: true, query: database.query.bind(database),
    transaction: <T>(work: (tx: DatabaseTransaction) => Promise<T>) => database.transaction(tx => work({
      query: async <Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]): Promise<QueryResult<Row>> => {
        const result = await tx.query<Row>(sql, values);
        if (sql.includes(statement) && ++matches === occurrence) throw new Error("synthetic_follow_up_write_failure");
        return result;
      },
    })),
  } as unknown as DatabaseService);
}

describe("C2A atomic independent follow-up command", () => {
  beforeAll(async () => {
    if (postgresUrl) {
      if (!harness.target.allowed) throw new Error("Local disposable PostgreSQL target required");
      created = await harness.createDatabase("bh103_c2a_followup");
    }
    database = new DatabaseService(new ConfigService(created ? { DATA_STORE: "postgres", DATABASE_URL: created.connectionString }
      : { DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
    await database.onModuleInit();
    repository = new WorkRequestsRepository(database);
  }, 60_000);
  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [database]);
    else { await database?.onApplicationShutdown(); if (dataDir) rmSync(dataDir, { recursive: true, force: true }); }
  });

  it.each([false, true])("creates a fresh child for same/different eligible assignee (%s) through the dedicated endpoint", async different => {
    const f = await seed();
    const result = await new WorkRequestsController(service()).createTaskFollowUp(f.task.id, { ...f.input, assigneeId: different ? f.otherId : f.task.assigneeId }, f.actor);
    expect(result.predecessor).toMatchObject({ id: f.task.id, status: "RESOLVED", managerDecision: "CLOSED", description: f.task.description, resolutionNotes: f.task.resolutionNotes, verifiedById: f.actor.userId });
    expect(result.task).toMatchObject({ predecessorTaskId: f.task.id, sourceRequestId: f.request.id, locationId: f.task.locationId,
      responsibleDivisionId: f.input.responsibleDivisionId, assigneeId: different ? f.otherId : f.task.assigneeId, description: f.input.instruction, dueAt: f.input.dueAt, status: "ASSIGNED" });
    expect(result.task.id).not.toBe(f.task.id);
    for (const field of ["managerDecision", "resolutionNotes", "resolvedAt", "acknowledgedAt", "seenAt", "startedAt", "blockReason", "blockedAt", "verifiedAt", "reopenReason", "fulfillmentApprovalId"] as const) expect(result.task[field]).toBeUndefined();
    expect(await repository.findById(f.request.id)).toMatchObject({ status: "ASSIGNED", assignedTaskId: result.task.id });
    expect(await repository.getOperationalEventsRepository().listForTask(f.task.id)).toMatchObject([{ eventType: "FOLLOW_UP_CREATED", actorId: f.actor.userId, instructionText: f.input.instruction, followUpTaskId: result.task.id }]);
    const state = await snapshot(f);
    expect(state.tasks).toHaveLength(2); expect(state.audit_events).toHaveLength(2); expect(state.outbox_events).toHaveLength(2);
    const notification = (state.manager_notifications as { payload: { readAtByUserId: Record<string, string> } }[])[0]!;
    expect(notification.payload.readAtByUserId[f.actor.userId]).toBe(result.predecessor.updatedAt);
  });
  it("displays a follow-up link only to readers of that child, with no identifying hint in other projections", async () => {
    const f=await seed();
    await database.query("UPDATE work_requests SET reporter_id=$2,payload=jsonb_set(payload,'{reporterId}',to_jsonb($2::uuid)) WHERE id=$1",[f.request.id,f.actor.userId]);
    const result=await service().createTaskFollowUp(f.task.id,{...f.input,assigneeId:f.otherId},f.actor);
    const api=new TaskTimelineService(database,new ConfigService({TASK_CONVERSATION_ENABLED:"true"}));
    const managerPage=await api.read(f.task.id,f.actor,true);
    expect(managerPage.entries).toMatchObject([{kind:"FOLLOW_UP_CREATED",followUpTaskId:result.task.id}]);
    const parentAssignee:AuthPrincipal={...f.actor,userId:f.task.assigneeId,roles:["STAFF"]};
    await expect(api.read(result.task.id,parentAssignee,true)).rejects.toMatchObject({status:404});
    for(const full of [false,true])expect((await api.read(f.task.id,parentAssignee,full)).entries).toEqual([]);
  });
  it("replays matching requests once, including concurrent retries, and conflicts on changed payload", async () => {
    const f = await seed();
    const [first, second] = await Promise.all([service().createTaskFollowUp(f.task.id, f.input, f.actor), service().createTaskFollowUp(f.task.id, f.input, f.actor)]);
    expect(first.task.id).toBe(second.task.id);
    const before = await snapshot(f);
    expect((await service(new WorkRequestsRepository(database)).createTaskFollowUp(f.task.id, f.input, f.actor)).task.id).toBe(first.task.id);
    expect(await snapshot(f)).toEqual(before);
    for (const changed of [{ instruction: "Altă intervenție" }, { assigneeId: f.otherId }, { dueAt: new Date(Date.now() + 7200_000).toISOString() }, { expectedTaskUpdatedAt: new Date(0).toISOString() }]) {
      await expect(service().createTaskFollowUp(f.task.id, { ...f.input, ...changed }, f.actor)).rejects.toMatchObject({ status: 409, response: { error: "idempotency_conflict" } });
    }
  });
  it("allows only one winner for concurrent distinct commands", async () => {
    const f = await seed();
    const results = await Promise.allSettled([service().createTaskFollowUp(f.task.id, f.input, f.actor), service().createTaskFollowUp(f.task.id, { ...f.input, idempotencyKey: randomUUID() }, f.actor)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    const children = await repository.listTaskFollowUps(f.task.id);
    expect(children).toHaveLength(1);
    expect((await repository.findById(f.request.id))?.assignedTaskId).toBe(children[0]!.id);
    expect((await snapshot(f)).task_operational_events).toHaveLength(1);
  });
  it("supports a linear 101 → 102 → 103 chain without moving the pointer on old replay", async () => {
    const f = await seed();
    const first = await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    const now = new Date(Date.now() + 10).toISOString();
    await repository.updateTask({ ...first.task, status: "RESOLVED", resolutionNotes: "Lucrare ulterioară rezolvată", resolvedAt: now, updatedAt: now });
    await repository.update({ ...(await repository.findById(f.request.id))!, status: "RESOLVED", updatedAt: now });
    const next = await service().createTaskFollowUp(first.task.id, { ...f.input, expectedTaskUpdatedAt: now, idempotencyKey: randomUUID() }, f.actor);
    expect(next.task.predecessorTaskId).toBe(first.task.id);
    expect((await repository.findById(f.request.id))?.assignedTaskId).toBe(next.task.id);
    await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    expect((await repository.findById(f.request.id))?.assignedTaskId).toBe(next.task.id);
    expect((await snapshot(f)).tasks).toHaveLength(3);
  });
  it.each(["LOCATION_MANAGER", "DEPARTMENT_MANAGER", "STAFF", "ACCOUNTING"] as const)("denies %s without broadening review authority", async role => {
    const f = await seed(); await actorRole(f, role); const before = await snapshot(f);
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toMatchObject({ status: 403 });
    expect(await snapshot(f)).toEqual(before);
  });
  it("allows exact active Division Manager scope and rejects wrong/inactive scope", async () => {
    const f = await seed(); await actorRole(f, "DIVISION_MANAGER", true);
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).resolves.toBeDefined();
    for (const mutation of ["division_id=NULL", "active=false"]) {
      const rejected = await seed(); await actorRole(rejected, "DIVISION_MANAGER", true);
      await database.query(`UPDATE user_management_scopes SET ${mutation} WHERE user_id=$1`, [rejected.actor.userId]);
      await expect(service().createTaskFollowUp(rejected.task.id, rejected.input, rejected.actor)).rejects.toMatchObject({ status: 403 });
    }
    const rejected = await seed(), other = await seed();
    await actorRole(rejected, "DIVISION_MANAGER", true);
    await database.query("UPDATE user_management_scopes SET location_id=$2,division_id=$3 WHERE user_id=$1",
      [rejected.actor.userId, other.task.locationId, other.input.responsibleDivisionId]);
    await expect(service().createTaskFollowUp(rejected.task.id, rejected.input, rejected.actor)).rejects.toMatchObject({ status: 403 });
  });
  it.each(["actor-inactive", "canonical-location-revoked", "canonical-role-revoked", "session-location-empty", "foreign-location"])("fails closed for %s", async scenario => {
    const f = await seed();
    if (scenario === "actor-inactive") await database.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    if (scenario === "canonical-location-revoked") await database.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.actor.userId]);
    if (scenario === "canonical-role-revoked") await database.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.actor.userId]);
    if (scenario === "session-location-empty") f.actor.locationIds = [];
    if (scenario === "foreign-location") f.actor.locationIds = [randomUUID()];
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toMatchObject({ status: 403 });
  });
  it.each(["inactive-assignee", "missing-assignee", "wrong-assignee-location", "inactive-membership", "external-assignee", "missing-division", "inactive-division", "unmapped-division", "inactive-mapping", "inactive-location", "past-deadline", "stale-version", "stale-pointer", "wrong-kind", "approval-kind", "not-resolved", "fulfillment", "linked-approval"])("rejects %s without any partial acceptance", async scenario => {
    const f = await seed();
    if (scenario === "inactive-assignee") await database.query("UPDATE users SET active=false WHERE id=$1", [f.task.assigneeId]);
    if (scenario === "missing-assignee") f.input.assigneeId = randomUUID();
    if (scenario === "wrong-assignee-location") await database.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.task.assigneeId]);
    if (scenario === "inactive-membership") await database.query("UPDATE user_location_divisions SET active=false WHERE user_id=$1", [f.task.assigneeId]);
    if (scenario === "external-assignee") await database.query("UPDATE users SET roles='[\"EXTERNAL_PARTNER\"]'::jsonb WHERE id=$1", [f.task.assigneeId]);
    if (scenario === "missing-division") f.input.responsibleDivisionId = randomUUID();
    if (scenario === "inactive-division") await database.query("UPDATE divisions SET active=false WHERE id=$1", [f.input.responsibleDivisionId]);
    if (scenario === "unmapped-division") {
      f.input.responsibleDivisionId = randomUUID();
      await database.query("INSERT INTO divisions (id,code,name) VALUES ($1,$2,'Divizie fără mapping')", [f.input.responsibleDivisionId, `D_${f.input.responsibleDivisionId.replaceAll("-", "").toUpperCase()}`]);
    }
    if (scenario === "inactive-mapping") await database.query("UPDATE location_divisions SET active=false WHERE division_id=$1", [f.input.responsibleDivisionId]);
    if (scenario === "inactive-location") await database.query("UPDATE locations SET active=false WHERE id=$1", [f.task.locationId]);
    if (scenario === "past-deadline") f.input.dueAt = new Date(0).toISOString();
    if (scenario === "stale-version") f.input.expectedTaskUpdatedAt = new Date(0).toISOString();
    if (scenario === "stale-pointer") await repository.update({ ...f.request, assignedTaskId: randomUUID() });
    if (scenario === "wrong-kind") await repository.update({ ...f.request, kind: "SUGGESTION" });
    if (scenario === "approval-kind") await repository.update({ ...f.request, kind: "APPROVAL_REQUEST" });
    if (scenario === "not-resolved") await database.query("UPDATE tasks SET payload=jsonb_set(payload,'{status}','\"IN_PROGRESS\"'::jsonb) WHERE id=$1", [f.task.id]);
    if (scenario === "fulfillment") {
      await database.query("UPDATE work_requests SET approval_location_id=$2 WHERE id=$1", [f.request.id, f.task.locationId]);
      await database.query("UPDATE tasks SET fulfillment_approval_id=$2 WHERE id=$1", [f.task.id, f.request.id]);
    }
    if (scenario === "linked-approval") await database.query(`INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,source_task_id,approval_location_id,approval_authority_type,blocks_completion,created_at,updated_at)
      VALUES ($1::uuid,$2,$1::text,$3::jsonb,$4,$5,'EXECUTIVE',false,now(),now())`, [randomUUID(), f.task.assigneeId, JSON.stringify({ kind: "APPROVAL_REQUEST", status: "PENDING" }), f.task.id, f.task.locationId]);
    const before = await snapshot(f);
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toBeDefined();
    expect(await snapshot(f)).toEqual(before);
  });
  it.each([["UPDATE tasks", 1], ["INSERT INTO tasks", 1], ["INSERT INTO task_operational_events", 1], ["UPDATE work_requests", 1],
    ["UPDATE manager_notifications", 1], ["INSERT INTO audit_events", 1], ["INSERT INTO audit_events", 2], ["INSERT INTO outbox_events", 1], ["INSERT INTO outbox_events", 2]] as const)("rolls back all effects after %s write %s", async (statement, occurrence) => {
    const f = await seed(), before = await snapshot(f);
    await expect(service(failingRepository(statement, occurrence)).createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toThrow("synthetic_follow_up_write_failure");
    expect(await snapshot(f)).toEqual(before);
  });
  it("preserves v18 self-link/cross-Request/one-child constraints", async () => {
    const f = await seed(), other = await seed();
    await expect(repository.saveTask({ ...f.task, id: randomUUID(), predecessorTaskId: other.task.id })).rejects.toBeDefined();
    const selfId = randomUUID();
    await expect(repository.saveTask({ ...f.task, id: selfId, predecessorTaskId: selfId })).rejects.toBeDefined();
    const created = await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    await expect(repository.saveTask({ ...created.task, id: randomUUID() })).rejects.toBeDefined();
  });
  it("requires exact authority on a changed child Division; Executive may use a different eligible Division", async () => {
    for (const executive of [true, false]) {
      const f = await seed(), childDivision = randomUUID();
      await database.query("INSERT INTO divisions (id,code,name) VALUES ($1,$2,'Altă divizie')", [childDivision, `D_${childDivision.replaceAll("-", "").toUpperCase()}`]);
      await database.query("INSERT INTO location_divisions (id,location_id,division_id,active) VALUES ($1,$2,$3,true)", [randomUUID(), f.task.locationId, childDivision]);
      await database.query("INSERT INTO user_location_divisions (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,true)", [randomUUID(), f.task.assigneeId, f.task.locationId, childDivision]);
      if (!executive) await actorRole(f, "DIVISION_MANAGER", true);
      const input = { ...f.input, responsibleDivisionId: childDivision };
      if (!executive) {
        await expect(service().createTaskFollowUp(f.task.id, input, f.actor)).rejects.toMatchObject({ status: 403 });
        await database.query("INSERT INTO user_management_scopes (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,true)", [randomUUID(), f.actor.userId, f.task.locationId, childDivision]);
      }
      await expect(service().createTaskFollowUp(f.task.id, input, f.actor)).resolves.toMatchObject({ task: { responsibleDivisionId: childDivision } });
    }
  });
  it("preserves existing self-close exception only for Executive", async () => {
    for (const executive of [true, false]) {
      const f = await seed();
      f.actor.userId = f.task.assigneeId;
      await actorRole(f, executive ? "EXECUTIVE_MANAGER" : "DIVISION_MANAGER", !executive);
      if (executive) await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).resolves.toBeDefined();
      else await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toMatchObject({ status: 403 });
    }
  });
  it("replays without reevaluating an elapsed deadline and refuses a second new command", async () => {
    const f = await seed(); f.input.dueAt = new Date(Date.now() + 2500).toISOString();
    const result = await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    await new Promise(resolve => setTimeout(resolve, 2600));
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).resolves.toMatchObject({ task: { id: result.task.id } });
    await expect(service().createTaskFollowUp(f.task.id, { ...f.input, idempotencyKey: randomUUID() }, f.actor)).rejects.toMatchObject({ status: 409 });
    expect(await repository.listTaskFollowUps(f.task.id)).toHaveLength(1);
  });
  it("keeps one Request report row and separate predecessor/child Task rows without column changes", async () => {
    const f = await seed();
    const reportQuery = { effectiveLocationIds: [f.task.locationId], filters: { assigneeId: null, blocked: "ALL" as const, codePrefix: null, dateField: "createdAt" as const,
      from: null, locationIds: [], overdue: "ALL" as const, responsibleDivisionId: null, statuses: [], to: null }, generatedAt: new Date().toISOString() };
    const before = await new ReportingRepository(database).findTasks(reportQuery);
    const corrected = await service().verifyTaskResolution(f.task.id, { action: "REOPEN", reason: "Corectare pe același task" }, f.actor);
    expect((await new ReportingRepository(database).findTasks(reportQuery)).total).toBe(1);
    const resolved = await service().transitionTask(corrected.id, { action: "RESOLVE", note: "Corectare finalizată" },
      { ...f.actor, userId: f.task.assigneeId, roles: ["STAFF"] });
    const child = (await service().createTaskFollowUp(f.task.id, { ...f.input, expectedTaskUpdatedAt: resolved.updatedAt }, f.actor)).task;
    const tasks = await new ReportingRepository(database).findTasks(reportQuery);
    expect(tasks.total).toBe(2);
    expect(tasks.items.map(row => row.taskId).sort()).toEqual([f.task.id, child.id].sort());
    expect(Object.keys(tasks.items[0]!)).toEqual(Object.keys(before.items[0]!));
    const requests = await new RequestReportingRepository(database).findRequests({ effectiveLocationIds: [f.task.locationId],
      filters: normalizeRequestFilters(requestReportExportQuerySchema.parse({})) });
    expect(requests.total).toBe(1);
    expect(requests.items[0]).toMatchObject({ id: f.request.id, assignedTaskId: child.id });
  });
  it("rejects incomplete/blank contracts and refuses non-transactional memory writes", async () => {
    const f = await seed();
    for (const key of ["instruction", "assigneeId", "responsibleDivisionId", "dueAt", "expectedTaskUpdatedAt", "idempotencyKey"] as const) {
      const invalid = { ...f.input, [key]: "" }; expect(taskFollowUpSchema.safeParse(invalid).success).toBe(false);
      const missing: Record<string, unknown> = { ...f.input }; delete missing[key];
      expect(taskFollowUpSchema.safeParse(missing).success).toBe(false);
    }
    expect(taskFollowUpSchema.safeParse({ ...f.input, instruction: "   " }).success).toBe(false);
    expect(taskFollowUpSchema.safeParse({ ...f.input, activeTaskId: randomUUID() }).success).toBe(false);
    const memory = new WorkRequestsRepository();
    await expect(service(memory).createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toMatchObject({ status: 503 });
  });
  it("rechecks canonical authority on an otherwise matching retry", async () => {
    const f = await seed();
    await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    await database.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.actor.userId]);
    const before = await snapshot(f);
    await expect(service().createTaskFollowUp(f.task.id, f.input, f.actor)).rejects.toMatchObject({ status: 403 });
    expect(await snapshot(f)).toEqual(before);
  });

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"] as const)("returns minimal read-only capability for eligible %s", async role => {
    const f = await seed(); await actorRole(f, role, role === "DIVISION_MANAGER");
    const before = await snapshot(f), statements: string[] = [];
    const tracked = new WorkRequestsRepository({ enabled: true, query: database.query.bind(database),
      transaction: <T>(work: (tx: DatabaseTransaction) => Promise<T>) => database.transaction(tx => work({
        query: async <Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]) => {
          statements.push(sql); return tx.query<Row>(sql, values);
        },
      })),
    } as unknown as DatabaseService);
    const result = await new WorkRequestsController(service(tracked)).taskFollowUpOptions(f.task.id, f.actor);
    expect(result).toEqual({ canCreateFollowUp: true, responsibleDivisions: [{ divisionId: f.input.responsibleDivisionId,
      code: `D_${f.input.responsibleDivisionId.replaceAll("-", "").toUpperCase()}`, name: "Divizie sintetică" }] });
    expect(statements[0]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    expect(statements.filter(sql => /\b(INSERT|UPDATE|DELETE|FOR UPDATE|FOR SHARE)\b/i.test(sql))).toEqual([]);
    expect(await snapshot(f)).toEqual(before);
  });
  it.each(["LOCATION_MANAGER", "DEPARTMENT_MANAGER", "STAFF", "wrong-scope", "inactive-scope", "location-wide-scope", "wrong-kind", "fulfillment", "linked-approval", "stale-pointer", "accepted", "inactive-location"])("returns false without Request leakage for readable %s", async scenario => {
    const f = await seed();
    // Reporter access proves that Task READ does not imply follow-up authority.
    await database.query("UPDATE work_requests SET reporter_id=$2 WHERE id=$1", [f.request.id, f.actor.userId]);
    if (["LOCATION_MANAGER", "DEPARTMENT_MANAGER", "STAFF"].includes(scenario)) await actorRole(f, scenario as AuthPrincipal["roles"][number]);
    if (scenario.includes("scope")) {
      await actorRole(f, "DIVISION_MANAGER", scenario !== "wrong-scope");
      if (scenario === "inactive-scope") await database.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.actor.userId]);
      if (scenario === "location-wide-scope") await database.query("UPDATE user_management_scopes SET division_id=NULL WHERE user_id=$1", [f.actor.userId]);
    }
    if (scenario === "wrong-kind") await repository.update({ ...f.request, kind: "APPROVAL_REQUEST", reporterId: f.actor.userId });
    if (scenario === "fulfillment") {
      await database.query("UPDATE work_requests SET approval_location_id=$2 WHERE id=$1", [f.request.id, f.task.locationId]);
      await database.query("UPDATE tasks SET fulfillment_approval_id=$2 WHERE id=$1", [f.task.id, f.request.id]);
    }
    if (scenario === "linked-approval") await database.query(`INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,source_task_id,approval_location_id,approval_authority_type,blocks_completion,created_at,updated_at)
      VALUES ($1::uuid,$2,$1::text,$3::jsonb,$4,$5,'EXECUTIVE',false,now(),now())`, [randomUUID(), f.task.assigneeId, JSON.stringify({ kind: "APPROVAL_REQUEST", status: "PENDING" }), f.task.id, f.task.locationId]);
    if (scenario === "stale-pointer") await repository.update({ ...f.request, assignedTaskId: randomUUID(), reporterId: f.actor.userId });
    if (scenario === "accepted") await service().createTaskFollowUp(f.task.id, f.input, f.actor);
    if (scenario === "inactive-location") await database.query("UPDATE locations SET active=false WHERE id=$1", [f.task.locationId]);
    const before = await snapshot(f);
    expect(await service().taskFollowUpOptions(f.task.id, f.actor)).toEqual({ canCreateFollowUp: false, responsibleDivisions: [] });
    expect(await snapshot(f)).toEqual(before);
  });
  it("keeps inaccessible Task reads hidden and does not broaden Request read access", async () => {
    const f = await seed(); await actorRole(f, "DIVISION_MANAGER");
    await expect(service().taskFollowUpOptions(f.task.id, f.actor)).rejects.toMatchObject({ status: 404 });
    await actorRole(f, "DIVISION_MANAGER", true);
    expect((await service().taskFollowUpOptions(f.task.id, f.actor)).canCreateFollowUp).toBe(true);
    await expect(service().get(f.request.id, f.actor)).rejects.toMatchObject({ status: 404 });
  });
  it("returns only active mapped divisions within canonical follow-up scope", async () => {
    const f = await seed(); await actorRole(f, "DIVISION_MANAGER", true);
    const extra = randomUUID(), inactive = randomUUID(), unmapped = randomUUID();
    for (const id of [extra, inactive, unmapped]) {
      await database.query("INSERT INTO divisions (id,code,name) VALUES ($1,$2,'Altă divizie')", [id, `D_${id.replaceAll("-", "").toUpperCase()}`]);
    }
    for (const id of [extra, inactive]) await database.query("INSERT INTO location_divisions (id,location_id,division_id,active) VALUES ($1,$2,$3,$4)",
      [randomUUID(), f.task.locationId, id, id !== inactive]);
    expect((await service().taskFollowUpOptions(f.task.id, f.actor)).responsibleDivisions.map(d => d.divisionId)).toEqual([f.input.responsibleDivisionId]);
    await actorRole(f, "EXECUTIVE_MANAGER");
    expect((await service().taskFollowUpOptions(f.task.id, f.actor)).responsibleDivisions.map(d => d.divisionId).sort()).toEqual([extra, f.input.responsibleDivisionId].sort());
    await database.query("UPDATE users SET roles='[\"DIVISION_MANAGER\"]'::jsonb WHERE id=$1", [f.actor.userId]);
    expect((await service().taskFollowUpOptions(f.task.id, f.actor)).responsibleDivisions.map(d => d.divisionId)).toEqual([f.input.responsibleDivisionId]);
  });
  it("preserves canonical self-review restrictions in capability", async () => {
    const f = await seed(); f.actor.userId = f.task.assigneeId;
    await actorRole(f, "DIVISION_MANAGER", true);
    expect(await service().taskFollowUpOptions(f.task.id, f.actor)).toEqual({ canCreateFollowUp: false, responsibleDivisions: [] });
    await actorRole(f, "EXECUTIVE_MANAGER");
    expect((await service().taskFollowUpOptions(f.task.id, f.actor)).canCreateFollowUp).toBe(true);
  });
  it("does not offer the persistent command in memory mode", async () => {
    const f = await seed(), memory = new WorkRequestsRepository();
    await memory.save(f.request, randomUUID()); await memory.saveTask(f.task);
    expect(await service(memory).taskFollowUpOptions(f.task.id, f.actor)).toEqual({ canCreateFollowUp: false, responsibleDivisions: [] });
    expect(await memory.findTaskById(f.task.id)).toEqual(f.task);
  });
});
