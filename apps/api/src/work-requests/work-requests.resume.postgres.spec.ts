import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuditEvent, OutboxEvent } from "../audit/audit.service";
import { DatabaseService } from "../database/database.service";
import {
  type ManagerNotificationRecord,
  type ResumeTaskPersistenceInput,
  TaskResumeConflictError,
  WorkRequestsRepository,
} from "./work-requests.repository";

const dataDir = mkdtempSync(join(tmpdir(), "barrels-resume-atomic-"));
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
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
      description: "Problemă sintetică pentru reluare atomică.",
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
      blockedReviewAt: new Date(Date.now() + 7_200_000).toISOString(),
      code: `BT-${key}`,
      createdAt,
      description: "Task sintetic pentru reluare atomică.",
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

function resumeInput(
  request: WorkRequestDto,
  task: TaskDto,
  notificationTaskId = task.id,
): ResumeTaskPersistenceInput {
  const resumedAt = new Date(Date.now() + 1_000).toISOString();
  const newDueAt = new Date(Date.now() + 172_800_000).toISOString();
  const auditEvent: AuditEvent = {
    action: "task.resume",
    actorId: assigneeId,
    id: randomUUID(),
    metadata: {
      blockageStartedAt: task.blockedAt,
      newDueAt,
      newStatus: "IN_PROGRESS",
      previousDueAt: task.dueAt,
      previousStatus: "BLOCKED",
      resumedAt,
      sourceRequestId: request.id,
    },
    occurredAt: resumedAt,
    resourceId: task.id,
    resourceType: "task",
  };
  const notification: ManagerNotificationRecord = {
    assigneeName: task.assigneeName,
    createdAt: resumedAt,
    dueAt: newDueAt,
    id: randomUUID(),
    locationId,
    message: "Operator test a reluat lucrul.",
    readAtByUserId: {},
    requestCode: request.code,
    requestId: request.id,
    resumePlanSnapshot: {
      assigneeId: task.assigneeId,
      taskUpdatedAt: resumedAt,
    },
    resumedById: assigneeId,
    resumedByName: task.assigneeName,
    taskCode: task.code,
    taskId: notificationTaskId,
    title: task.title,
    type: "TASK_RESUMED",
  };
  const outboxEvent: OutboxEvent = {
    aggregateId: task.id,
    id: randomUUID(),
    occurredAt: resumedAt,
    payload: { dueAt: newDueAt, taskUpdatedAt: resumedAt },
    type: "task.resume",
  };
  return {
    auditEvent,
    expectedRequestUpdatedAt: request.updatedAt,
    expectedTaskUpdatedAt: task.updatedAt,
    notification,
    outboxEvent,
    request: { ...request, status: "IN_PROGRESS", updatedAt: resumedAt },
    task: { ...task, dueAt: newDueAt, status: "IN_PROGRESS", updatedAt: resumedAt },
  };
}

async function count(table: string, predicate: string, value: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count FROM ${table} WHERE ${predicate} = $1`,
    [value],
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe("WorkRequestsRepository atomic RESUME", () => {
  beforeAll(async () => {
    await database.onModuleInit();
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("rolls back every write when a later notification insert fails", async () => {
    const { request, task } = blockedEntities("rollback");
    await repository.save(request, `rollback-${randomUUID()}`);
    await repository.saveTask(task);
    const input = resumeInput(request, task, randomUUID());

    await expect(repository.resumeTask(input)).rejects.toThrow();

    expect(await repository.findTaskById(task.id)).toMatchObject({
      blockedReviewAt: task.blockedReviewAt,
      dueAt: task.dueAt,
      status: "BLOCKED",
      updatedAt: task.updatedAt,
    });
    expect(await repository.findById(request.id)).toMatchObject({
      status: "WAITING",
      updatedAt: request.updatedAt,
    });
    expect(await count("audit_events", "resource_id", task.id)).toBe(0);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(0);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(0);
  });

  it("commits one complete chain and rejects a retry without duplicates", async () => {
    const { request, task } = blockedEntities("single-winner");
    await repository.save(request, `single-winner-${randomUUID()}`);
    await repository.saveTask(task);
    const first = resumeInput(request, task);
    const retry = resumeInput(request, task);

    await expect(repository.resumeTask(first)).resolves.toMatchObject({
      dueAt: first.task.dueAt,
      status: "IN_PROGRESS",
    });
    await expect(repository.resumeTask(retry)).rejects.toBeInstanceOf(TaskResumeConflictError);

    expect(await repository.findTaskById(task.id)).toMatchObject({
      blockedReviewAt: null,
      dueAt: first.task.dueAt,
      status: "IN_PROGRESS",
      updatedAt: first.task.updatedAt,
    });
    expect(await repository.findById(request.id)).toMatchObject({ status: "IN_PROGRESS" });
    expect(await count("audit_events", "resource_id", task.id)).toBe(1);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(1);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
    const audit = await database.query<{
      action: string;
      actor_id: string;
      metadata: Record<string, unknown>;
    }>("SELECT action, actor_id, metadata FROM audit_events WHERE resource_id = $1", [task.id]);
    expect(audit.rows[0]).toMatchObject({
      action: "task.resume",
      actor_id: assigneeId,
      metadata: {
        blockageStartedAt: task.blockedAt,
        newDueAt: first.task.dueAt,
        previousDueAt: task.dueAt,
        resumedAt: first.task.updatedAt,
      },
    });
    const notification = await database.query<{ notification_type: string }>(
      "SELECT notification_type FROM manager_notifications WHERE task_id = $1",
      [task.id],
    );
    expect(notification.rows).toEqual([{ notification_type: "TASK_RESUMED" }]);
    const outbox = await database.query<{ event_type: string }>(
      "SELECT event_type FROM outbox_events WHERE aggregate_id = $1",
      [task.id],
    );
    expect(outbox.rows).toEqual([{ event_type: "task.resume" }]);
  });
});
