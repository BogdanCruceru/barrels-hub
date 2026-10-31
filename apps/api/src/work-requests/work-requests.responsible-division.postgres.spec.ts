import { randomUUID } from "node:crypto";
import type { TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import type { AuditEvent, OutboxEvent } from "../audit/audit.service";
import { DatabaseService } from "../database/database.service";
import {
  type ManagerNotificationRecord,
  type ResumeTaskPersistenceInput,
  WorkRequestsRepository,
} from "./work-requests.repository";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const managerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_v14_rd",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function entities(key: string, blocked: boolean): { request: WorkRequestDto; task: TaskDto } {
  const createdAt = new Date().toISOString();
  const requestId = randomUUID();
  const taskId = randomUUID();
  return {
    request: {
      assignedTaskId: taskId,
      code: `BH-${key}`,
      createdAt,
      description: "Problemă sintetică pentru păstrarea diviziei responsabile.",
      id: requestId,
      kind: "PROBLEM_REPORT",
      locationId,
      reporterId: randomUUID(),
      status: blocked ? "WAITING" : "ASSIGNED",
      title: `Problemă ${key}`,
      updatedAt: createdAt,
    },
    task: {
      assigneeId,
      assigneeName: "Operator inițial",
      blockedAt: blocked ? createdAt : undefined,
      blockedReviewAt: null,
      blockReason: blocked ? "Aștept o piesă." : undefined,
      code: `BT-${key}`,
      createdAt,
      description: "Task sintetic pentru păstrarea diviziei responsabile.",
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      id: taskId,
      locationId,
      sourceRequestCode: `BH-${key}`,
      sourceRequestId: requestId,
      status: blocked ? "BLOCKED" : "ASSIGNED",
      title: `Task ${key}`,
      updatedAt: createdAt,
    },
  };
}

async function createAssignableUser(
  database: DatabaseService,
  key: string,
): Promise<{ displayName: string; id: string }> {
  const id = randomUUID();
  const displayName = `Operator ${key}`;
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, active, roles, location_ids,
        created_at, updated_at)
     VALUES ($1, $2, $3, $4, true, $5::jsonb, $6::jsonb, now(), now())`,
    [
      id,
      displayName,
      `${key}.${id}`,
      "test:test",
      JSON.stringify(["TECHNICAL"]),
      JSON.stringify([locationId]),
    ],
  );
  return { displayName, id };
}

async function createDivisionMapping(database: DatabaseService): Promise<string> {
  const divisionId = randomUUID();
  await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [
    divisionId,
    `RD_${divisionId.replaceAll("-", "").toUpperCase()}`,
    "Responsible Division test",
  ]);
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [randomUUID(), locationId, divisionId],
  );
  return divisionId;
}

async function saveClassifiedTask(
  database: DatabaseService,
  repository: WorkRequestsRepository,
  key: string,
  blocked: boolean,
  divisionId: string,
): Promise<{ request: WorkRequestDto; task: TaskDto }> {
  const { request, task } = entities(key, blocked);
  await repository.save(request, `${key}-${randomUUID()}`);
  await repository.saveTask(task);
  await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [
    task.id,
    divisionId,
  ]);
  const stored = await repository.findTaskById(task.id);
  if (!stored) throw new Error("Taskul PostgreSQL de test lipsește.");
  return { request, task: stored };
}

function resumeInput(request: WorkRequestDto, task: TaskDto): ResumeTaskPersistenceInput {
  const resumedAt = new Date(
    Math.max(Date.now(), Date.parse(task.updatedAt) + 1_000),
  ).toISOString();
  const dueAt = new Date(Date.now() + 172_800_000).toISOString();
  const auditEvent: AuditEvent = {
    action: "task.resume",
    actorId: assigneeId,
    id: randomUUID(),
    metadata: { dueAt, resumedAt },
    occurredAt: resumedAt,
    resourceId: task.id,
    resourceType: "task",
  };
  const notification: ManagerNotificationRecord = {
    assigneeName: task.assigneeName,
    createdAt: resumedAt,
    dueAt,
    id: randomUUID(),
    locationId,
    message: "Operatorul a reluat lucrul.",
    readAtByUserId: {},
    requestCode: request.code,
    requestId: request.id,
    resumePlanSnapshot: { assigneeId, taskUpdatedAt: resumedAt },
    taskCode: task.code,
    taskId: task.id,
    title: task.title,
    type: "TASK_RESUMED",
  };
  const outboxEvent: OutboxEvent = {
    aggregateId: task.id,
    id: randomUUID(),
    occurredAt: resumedAt,
    payload: { assigneeId, dueAt, taskUpdatedAt: resumedAt },
    type: "task.resume",
  };
  return {
    auditEvent,
    expectedRequestUpdatedAt: request.updatedAt,
    expectedTaskUpdatedAt: task.updatedAt,
    notification,
    outboxEvent,
    request: { ...request, status: "IN_PROGRESS", updatedAt: resumedAt },
    task: { ...task, dueAt, status: "IN_PROGRESS", updatedAt: resumedAt },
  };
}

describe.skipIf(!postgresTestHarness.target.allowed)(
  "WorkRequestsRepository responsible division PostgreSQL preservation",
  () => {
    it("preserves the persisted and returned division through reassignment and Resume Plan", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_v14_rd_ops");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        await database.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at) VALUES($1,'Synthetic manager','v19-manager','test:test',true,'["EXECUTIVE_MANAGER"]',$2::jsonb,now(),now()) ON CONFLICT(id) DO NOTHING`,[managerId,JSON.stringify([locationId])]);
        const repository = new WorkRequestsRepository(database);
        const divisionId = await createDivisionMapping(database);

        const ordinary = await saveClassifiedTask(
          database,
          repository,
          `ordinary-${randomUUID()}`,
          false,
          divisionId,
        );
        const ordinaryReplacement = await createAssignableUser(database, "ordinary");
        const reassigned = await repository.reassignTask({ operationId: randomUUID(),
          // Persistence fixture: authorization is exercised by the service integration suites.
          authorizeTaskWrite: () => undefined,
          // Isolates persistence from the separately tested assignment policy.
          validateEligibility: async () => undefined,
          actorId: managerId,
          assigneeId: ordinaryReplacement.id,
          assigneeName: "Ignored service snapshot",
          dueAt: new Date(Date.now() + 259_200_000).toISOString(),
          expectedTaskUpdatedAt: ordinary.task.updatedAt,
          taskId: ordinary.task.id,
          updatedAt: new Date(
            Math.max(Date.now(), Date.parse(ordinary.task.updatedAt) + 1_000),
          ).toISOString(),
        });
        expect(reassigned.responsibleDivisionId).toBe(divisionId);
        expect((await repository.findTaskById(ordinary.task.id))?.responsibleDivisionId).toBe(
          divisionId,
        );

        const resumable = await saveClassifiedTask(
          database,
          repository,
          `resume-${randomUUID()}`,
          true,
          divisionId,
        );
        const resume = resumeInput(resumable.request, resumable.task);
        const resumed = await repository.resumeTask(resume);
        const resumeReplacement = await createAssignableUser(database, "resume-plan");
        const decision = await repository.decideResumePlan({
          // Persistence fixture: authorization is exercised by the service integration suites.
          authorizeTaskWrite: () => undefined,
          actorId: managerId,
          actorName: "Manager test",
          assigneeId: resumeReplacement.id,
          assigneeName: "Ignored service snapshot",
          dueAt: resumed.dueAt ?? "",
          expectedTaskUpdatedAt: resumed.updatedAt,
          resumeNotificationId: resume.notification.id,
          taskId: resumed.id,
        });
        expect(decision.task.responsibleDivisionId).toBe(divisionId);
        expect((await repository.findTaskById(resumed.id))?.responsibleDivisionId).toBe(divisionId);
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);
  },
);
