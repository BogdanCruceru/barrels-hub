import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskVerificationSchema, type AuthPrincipal, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
    new OutboxService(database), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), database));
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
  for (const [table, column] of [["task_operational_events", "task_id"], ["audit_events", "resource_id"], ["outbox_events", "aggregate_id"], ["manager_notifications", "task_id"]]) {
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
});
