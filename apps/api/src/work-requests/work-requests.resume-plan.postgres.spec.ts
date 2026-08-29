import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuditEvent, OutboxEvent } from "../audit/audit.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import {
  type ManagerNotificationRecord,
  type ResumeTaskPersistenceInput,
  TaskResumePlanConflictError,
  WorkRequestsRepository,
} from "./work-requests.repository";

const dataDir = mkdtempSync(join(tmpdir(), "barrels-resume-plan-atomic-"));
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const managerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
const database = new DatabaseService(
  new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
);
const repository = new WorkRequestsRepository(database);

function blockedEntities(key: string): { request: WorkRequestDto; task: TaskDto } {
  const createdAt = new Date().toISOString();
  const requestId = randomUUID();
  const taskId = randomUUID();
  return {
    request: {
      assignedTaskId: taskId,
      code: `BH-${key}`,
      createdAt,
      description: "Problemă sintetică pentru decizia planului.",
      id: requestId,
      kind: "PROBLEM_REPORT",
      locationId,
      reporterId: randomUUID(),
      status: "WAITING",
      title: `Problemă ${key}`,
      updatedAt: createdAt,
    },
    task: {
      assigneeId,
      assigneeName: "Operator test",
      blockReason: "Aștept o piesă.",
      blockedAt: createdAt,
      code: `BT-${key}`,
      createdAt,
      description: "Task sintetic pentru decizia planului.",
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      id: taskId,
      locationId,
      sourceRequestCode: `BH-${key}`,
      sourceRequestId: requestId,
      status: "BLOCKED",
      title: `Task ${key}`,
      updatedAt: createdAt,
    },
  };
}

function resumeInput(request: WorkRequestDto, task: TaskDto): ResumeTaskPersistenceInput {
  const resumedAt = new Date(Date.now() + 1_000).toISOString();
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
    message: "Operator test a reluat lucrul.",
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

async function prepare(key: string) {
  const { request, task } = blockedEntities(key);
  await repository.save(request, `${key}-${randomUUID()}`);
  await repository.saveTask(task);
  const resume = resumeInput(request, task);
  const resumed = await repository.resumeTask(resume);
  return { notification: resume.notification, request: resume.request, task: resumed };
}

async function count(table: string, predicate: string, value: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count FROM ${table} WHERE ${predicate} = $1`,
    [value],
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe("WorkRequestsRepository atomic resume-plan decision", () => {
  beforeAll(async () => {
    await database.onModuleInit();
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("commits a deadline-only decision and rejects a duplicate without extra rows", async () => {
    const { notification, task } = await prepare("deadline-single-winner");
    const dueAt = new Date(Date.now() + 259_200_000).toISOString();
    const input = {
      actorId: managerId,
      actorName: "Manager test",
      assigneeId,
      assigneeName: task.assigneeName,
      dueAt,
      expectedTaskUpdatedAt: task.updatedAt,
      resumeNotificationId: notification.id,
      taskId: task.id,
    };

    await expect(repository.decideResumePlan(input)).resolves.toMatchObject({
      task: { dueAt, status: "IN_PROGRESS" },
    });
    await expect(repository.decideResumePlan(input)).rejects.toBeInstanceOf(
      TaskResumePlanConflictError,
    );

    expect(await count("audit_events", "resource_id", task.id)).toBe(2);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(2);
    const notificationRow = await repository.findManagerNotification(notification.id);
    expect(notificationRow?.resumePlanDecision).toMatchObject({ status: "MODIFIED" });
  });

  it("rolls back task, audit and notification projection when outbox insertion fails", async () => {
    const { notification, task } = await prepare("deadline-rollback");
    const failingDatabase = {
      enabled: true,
      query: database.query.bind(database),
      transaction: <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) =>
        database.transaction((transaction) =>
          work({
            query: async (text, values) => {
              if (text.includes("INSERT INTO outbox_events")) {
                throw new Error("injected_outbox_failure");
              }
              return transaction.query(text, values);
            },
          }),
        ),
    } as unknown as DatabaseService;
    const failingRepository = new WorkRequestsRepository(failingDatabase);

    await expect(
      failingRepository.decideResumePlan({
        actorId: managerId,
        actorName: "Manager test",
        assigneeId,
        assigneeName: task.assigneeName,
        dueAt: new Date(Date.now() + 345_600_000).toISOString(),
        expectedTaskUpdatedAt: task.updatedAt,
        resumeNotificationId: notification.id,
        taskId: task.id,
      }),
    ).rejects.toThrow("injected_outbox_failure");

    expect(await repository.findTaskById(task.id)).toMatchObject({
      dueAt: task.dueAt,
      updatedAt: task.updatedAt,
    });
    expect(
      (await repository.findManagerNotification(notification.id))?.resumePlanDecision,
    ).toBeUndefined();
    expect(await count("audit_events", "resource_id", task.id)).toBe(1);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
  });

  it("rejects a stale version and an older resume notification without decision writes", async () => {
    const { notification, request, task } = await prepare("stale-cas");
    const newerNotification: ManagerNotificationRecord = {
      ...notification,
      createdAt: new Date(Date.parse(notification.createdAt) + 1_000).toISOString(),
      id: randomUUID(),
      resumePlanSnapshot: {
        assigneeId,
        taskUpdatedAt: task.updatedAt,
      },
    };
    await repository.saveManagerNotification(newerNotification);
    const base = {
      actorId: managerId,
      actorName: "Manager test",
      assigneeId,
      assigneeName: task.assigneeName,
      dueAt: task.dueAt ?? "",
      taskId: task.id,
    };

    await expect(
      repository.decideResumePlan({
        ...base,
        expectedTaskUpdatedAt: new Date(Date.parse(task.updatedAt) - 1_000).toISOString(),
        resumeNotificationId: newerNotification.id,
      }),
    ).rejects.toBeInstanceOf(TaskResumePlanConflictError);
    await expect(
      repository.decideResumePlan({
        ...base,
        expectedTaskUpdatedAt: task.updatedAt,
        resumeNotificationId: notification.id,
      }),
    ).rejects.toBeInstanceOf(TaskResumePlanConflictError);

    expect(await repository.findById(request.id)).toMatchObject({ status: "IN_PROGRESS" });
    expect(await count("audit_events", "resource_id", task.id)).toBe(1);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
  });

  it("atomically reassigns the task and source request without a duplicate reassignment audit", async () => {
    const { notification, request, task } = await prepare("assignee-change");
    const replacementId = randomUUID();
    await database.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, active, roles, location_ids,
          created_at, updated_at)
       VALUES ($1, $2, $3, $4, true, $5::jsonb, $6::jsonb, now(), now())`,
      [
        replacementId,
        "Operator nou",
        `replacement.${replacementId}`,
        "test:test",
        JSON.stringify(["TECHNICAL"]),
        JSON.stringify([locationId]),
      ],
    );

    const result = await repository.decideResumePlan({
      actorId: managerId,
      actorName: "Manager test",
      assigneeId: replacementId,
      assigneeName: "Ignored service snapshot",
      dueAt: task.dueAt ?? "",
      expectedTaskUpdatedAt: task.updatedAt,
      resumeNotificationId: notification.id,
      taskId: task.id,
    });

    expect(result.task).toMatchObject({
      assigneeId: replacementId,
      assigneeName: "Operator nou",
      status: "ASSIGNED",
    });
    expect(result.task).not.toHaveProperty("blockedAt");
    expect(await repository.findById(request.id)).toMatchObject({ status: "ASSIGNED" });
    const audit = await database.query<{ action: string }>(
      "SELECT action FROM audit_events WHERE resource_id = $1 ORDER BY occurred_at",
      [task.id],
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      "task.resume",
      "task.resume_plan_decided",
    ]);
    const outbox = await database.query<{ event_type: string }>(
      "SELECT event_type FROM outbox_events WHERE aggregate_id = $1 ORDER BY occurred_at",
      [task.id],
    );
    expect(outbox.rows.map((row) => row.event_type)).toEqual(["task.resume", "task.reassigned"]);
  });
});
