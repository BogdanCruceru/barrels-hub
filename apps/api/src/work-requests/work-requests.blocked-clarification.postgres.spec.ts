import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { TaskOperationalEventsRepository } from "./task-operational-events.repository";
import {
  TaskClarificationIdempotencyConflictError,
  WorkRequestsRepository,
} from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const dataDir = mkdtempSync(join(tmpdir(), "barrels-blocked-clarification-"));
const database = new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
const repository = new WorkRequestsRepository(database);
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const managerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
const divisionId = "91000000-0000-4000-8000-000000000012";

function failingRepository(): WorkRequestsRepository {
  const failing = {
    enabled: true,
    query: database.query.bind(database),
    transaction: <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) =>
      database.transaction((transaction) => work({
        query: async <Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<QueryResult<Row>> => {
          const result = await transaction.query<Row>(text, values);
          if (text.includes("INSERT INTO outbox_events")) throw new Error("synthetic_outbox_failure");
          return result;
        },
      })),
  } as unknown as DatabaseService;
  return new WorkRequestsRepository(failing);
}

function entities(key: string): { request: WorkRequestDto; task: TaskDto } {
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  const taskId = randomUUID();
  const request: WorkRequestDto = { id: randomUUID(), assignedTaskId: taskId, code: `BH-${key}`, title: "Cerere sintetică",
    description: "Date strict sintetice", kind: "PROBLEM_REPORT", locationId, reporterId: randomUUID(), status: "WAITING",
    createdAt, updatedAt: createdAt };
  const task: TaskDto = { id: taskId, code: `BT-${key}`, title: "Task sintetic", description: "Date strict sintetice",
    assigneeId, assigneeName: "Executant sintetic", locationId, responsibleDivisionId: divisionId, sourceRequestId: request.id, sourceRequestCode: request.code,
    status: "BLOCKED", blockReason: "Aștept piesa.", blockedAt: createdAt,
    blockedReviewAt: new Date(Date.now() + 3_600_000).toISOString(), dueAt: new Date(Date.now() - 1_000).toISOString(),
    createdAt, updatedAt: createdAt };
  return { request, task };
}

async function seed(key: string) {
  const value = entities(key);
  await repository.save(value.request, `clarification-${randomUUID()}`);
  const task = await repository.saveTask(value.task);
  return { ...value, task };
}

function input(task: TaskDto, key: string = randomUUID()) {
  return {
    action: "CONTINUE" as const,
    actorId: managerId,
    authorizeTaskWrite: () => undefined,
    eventId: randomUUID(),
    expectedTaskUpdatedAt: task.updatedAt,
    idempotencyKey: key,
    instructionText: "Continuă după confirmarea piesei.",
    payloadFingerprint: "sha256-synthetic-continue",
    taskId: task.id,
  };
}

async function count(table: string, predicate: string, value: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(`SELECT count(*) AS count FROM ${table} WHERE ${predicate}=$1`, [value]);
  return Number(result.rows[0]?.count ?? 0);
}

describe("WorkRequestsRepository atomic BLOCKED clarification", () => {
  beforeAll(async () => {
    await database.onModuleInit();
    await database.query("INSERT INTO locations (id,code,name) VALUES ($1,'CLARIFY','Locație clarificare') ON CONFLICT (id) DO NOTHING", [locationId]);
    await database.query("INSERT INTO divisions (id,code,name) VALUES ($1,'CLARIFY_DIV','Divizie clarificare') ON CONFLICT (id) DO NOTHING", [divisionId]);
    await database.query("INSERT INTO location_divisions (id,location_id,division_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [randomUUID(), locationId, divisionId]);
    await database.query(`INSERT INTO users
      (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES ($1,'Manager sintetic','clarification-manager','test:test',true,'["EXECUTIVE_MANAGER"]'::jsonb,$2::jsonb,now(),now())`,
    [managerId, JSON.stringify([locationId])]);
  }, 60_000);
  afterAll(async () => { await database.onApplicationShutdown(); rmSync(dataDir, { force: true, recursive: true }); });

  it("continues an overdue BLOCKED task without changing its due date and commits one complete chain", async () => {
    const { request, task } = await seed("continue");
    const result = await repository.clarifyBlockedTask(input(task));
    expect(result).toMatchObject({ replayed: false, task: { status: "IN_PROGRESS", assigneeId, dueAt: task.dueAt, blockedReviewAt: null } });
    expect(await repository.findById(request.id)).toMatchObject({ status: "IN_PROGRESS" });
    expect(await count("task_operational_events", "task_id", task.id)).toBe(1);
    expect(await count("audit_events", "resource_id", task.id)).toBe(1);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
    expect((await database.query("SELECT event_type FROM outbox_events WHERE aggregate_id=$1", [task.id])).rows)
      .toEqual([{ event_type: "task.blocked_clarification" }]);
  });

  it("replays an identical idempotency key without duplicate persistence and rejects a different fingerprint", async () => {
    const { task } = await seed("idempotency");
    const first = input(task, "same-key");
    await expect(repository.clarifyBlockedTask(first)).resolves.toMatchObject({ replayed: false });
    await expect(repository.clarifyBlockedTask(first)).resolves.toMatchObject({ replayed: true });
    expect(await count("task_operational_events", "task_id", task.id)).toBe(1);
    await expect(repository.clarifyBlockedTask({ ...first, eventId: randomUUID(), payloadFingerprint: "different" }))
      .rejects.toBeInstanceOf(TaskClarificationIdempotencyConflictError);
  });

  it("rolls back the task, request, event and audit when the final outbox write fails", async () => {
    const { request, task } = await seed("rollback");
    await expect(failingRepository().clarifyBlockedTask(input(task))).rejects.toThrow("synthetic_outbox_failure");
    expect(await repository.findTaskById(task.id)).toMatchObject({ status: "BLOCKED", dueAt: task.dueAt, updatedAt: task.updatedAt });
    expect(await repository.findById(request.id)).toMatchObject({ status: "WAITING", updatedAt: request.updatedAt });
    expect(await count("task_operational_events", "task_id", task.id)).toBe(0);
    expect(await count("audit_events", "resource_id", task.id)).toBe(0);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(0);
  });

  it("permits the exact scoped Division Manager, exposes durable history, and denies a Location Manager", async () => {
    const divisionManagerId = randomUUID();
    const locationManagerId = randomUUID();
    for (const [id, role, name] of [[divisionManagerId, "DIVISION_MANAGER", "Manager divizie"], [locationManagerId, "LOCATION_MANAGER", "Manager locație"]] as const) {
      await database.query(`INSERT INTO users
        (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES ($1,$2,$3,'test:test',true,$4::jsonb,$5::jsonb,now(),now())`,
      [id, name, `clarification-${id}`, JSON.stringify([role]), JSON.stringify([locationId])]);
    }
    await database.query("INSERT INTO user_management_scopes (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,true)",
      [randomUUID(), divisionManagerId, locationId, divisionId]);
    const events = new TaskOperationalEventsRepository(database);
    const authorization = new AuthorizationService();
    const service = new WorkRequestsService(
      new AuditService(database), authorization, new OrganizationService(), new OutboxService(database), repository,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), database), undefined,
      new AdminTaskResponsibleDivisionRepository(database, repository), new AssignmentEligibilityRepository(database),
      new TaskManagementScopeAuthorization(authorization), events,
    );
    const scoped: import("@barrels/contracts").AuthPrincipal = { userId: divisionManagerId, displayName: "Manager divizie", locationIds: [locationId], roles: ["DIVISION_MANAGER"] };
    const localOnly: import("@barrels/contracts").AuthPrincipal = { userId: locationManagerId, displayName: "Manager locație", locationIds: [locationId], roles: ["LOCATION_MANAGER"] };
    const allowed = await seed("scope-allowed");
    await expect(service.clarifyBlockedTask(allowed.task.id, {
      action: "CONTINUE", clarification: "Confirmă montajul și continuă.", expectedTaskUpdatedAt: allowed.task.updatedAt, idempotencyKey: "scope-allowed",
    }, scoped)).resolves.toMatchObject({ status: "IN_PROGRESS", dueAt: allowed.task.dueAt });
    await expect(service.listTaskOperationalHistory(allowed.task.id, scoped)).resolves.toEqual([
      expect.objectContaining({ action: "CONTINUE", actorName: "Manager divizie", instructionText: "Confirmă montajul și continuă." }),
    ]);
    const denied = await seed("scope-denied");
    await expect(service.clarifyBlockedTask(denied.task.id, {
      action: "CONTINUE", clarification: "Încercare neautorizată.", expectedTaskUpdatedAt: denied.task.updatedAt, idempotencyKey: "scope-denied",
    }, localOnly)).rejects.toMatchObject({ status: 403 });
    expect(await repository.findTaskById(denied.task.id)).toMatchObject({ status: "BLOCKED" });
  });
});
