import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import {
  TaskBlockageReviewConflictError,
  TaskBlockageReviewDeadlineError,
  WorkRequestsRepository,
} from "./work-requests.repository";

const dataDir = mkdtempSync(join(tmpdir(), "barrels-blockage-review-atomic-"));
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const managerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
const database = new DatabaseService(
  new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
);
const repository = new WorkRequestsRepository(database);
const pushRepository = new PushDeliveryRepository(database);

function repositoryFailingAfter(marker: string): WorkRequestsRepository {
  const failingDatabase = {
    enabled: true,
    query: database.query.bind(database),
    transaction: <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) =>
      database.transaction((transaction) =>
        work({
          query: async <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            values?: readonly unknown[],
          ): Promise<QueryResult<Row>> => {
            const result = await transaction.query<Row>(text, values);
            if (text.includes(marker)) throw new Error(`injected_after_${marker}`);
            return result;
          },
        }),
      ),
  } as unknown as DatabaseService;
  return new WorkRequestsRepository(failingDatabase);
}

function activeEntities(key: string): { request: WorkRequestDto; task: TaskDto } {
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  const requestId = randomUUID();
  const taskId = randomUUID();
  return {
    request: {
      assignedTaskId: taskId,
      code: `BH-${key}`,
      createdAt,
      description: "Problemă sintetică pentru urmărirea blocajului.",
      id: requestId,
      kind: "PROBLEM_REPORT",
      locationId,
      reporterId: randomUUID(),
      status: "IN_PROGRESS",
      title: `Problemă ${key}`,
      updatedAt: createdAt,
    },
    task: {
      assigneeId,
      assigneeName: "Operator test",
      blockedReviewAt: null,
      code: `BT-${key}`,
      createdAt,
      description: "Task sintetic pentru urmărirea blocajului.",
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      id: taskId,
      locationId,
      sourceRequestCode: `BH-${key}`,
      sourceRequestId: requestId,
      status: "IN_PROGRESS",
      title: `Task ${key}`,
      updatedAt: createdAt,
    },
  };
}

async function prepareBlocked(key: string): Promise<{ request: WorkRequestDto; task: TaskDto }> {
  const { request, task } = activeEntities(key);
  await repository.save(request, `${key}-${randomUUID()}`);
  await repository.saveTask(task);
  const result = await repository.blockTask({
    actorId: assigneeId,
    expectedTaskUpdatedAt: task.updatedAt,
    initialReviewHours: 2,
    note: "Aștept o piesă critică.",
    taskId: task.id,
  });
  const savedRequest = await repository.findById(request.id);
  if (!savedRequest) throw new Error("Blocked source request is missing.");
  return { request: savedRequest, task: result.task };
}

async function count(table: string, predicate: string, value: string, extra = ""): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    `SELECT count(*) AS count FROM ${table} WHERE ${predicate} = $1 ${extra}`,
    [value],
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe("WorkRequestsRepository atomic BLOCKED follow-up", () => {
  beforeAll(async () => {
    await database.onModuleInit();
    await database.query(`INSERT INTO users
      (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES ($1,'Synthetic executor','blockage.executor','test:test',true,'["TECHNICAL"]'::jsonb,$2::jsonb,now(),now())`,
    [assigneeId, JSON.stringify([locationId])]);
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("blocks atomically with an elapsed two-hour review and complete persistent chain", async () => {
    const { request, task } = activeEntities("initial");
    await repository.save(request, `initial-${randomUUID()}`);
    await repository.saveTask(task);

    const result = await repository.blockTask({
      actorId: assigneeId,
      expectedTaskUpdatedAt: task.updatedAt,
      initialReviewHours: 2,
      note: "Aștept o piesă critică.",
      taskId: task.id,
    });

    expect(result.task).toMatchObject({
      blockedReviewAt: expect.any(String),
      status: "BLOCKED",
    });
    expect(
      Date.parse(result.task.blockedReviewAt ?? "") - Date.parse(result.task.blockedAt ?? ""),
    ).toBe(2 * 60 * 60 * 1_000);
    expect(await repository.findById(request.id)).toMatchObject({ status: "WAITING" });
    expect(await count("audit_events", "resource_id", task.id)).toBe(1);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(1);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
    expect(result.auditEvent.metadata).toMatchObject({
      blockedReviewAt: result.task.blockedReviewAt,
    });
    expect(result.notification).toMatchObject({
      blockedReviewAt: result.task.blockedReviewAt,
      type: "TASK_BLOCKED",
    });
  });

  it.each([
    ["task write", "UPDATE tasks"],
    ["request write", "UPDATE work_requests"],
    ["audit write", "INSERT INTO audit_events"],
    ["notification write", "INSERT INTO manager_notifications"],
    ["outbox write", "INSERT INTO outbox_events"],
  ])("rolls back initial blocking after the %s", async (stage, marker) => {
    const key = `initial-rollback-${stage.replaceAll(" ", "-")}`;
    const { request, task } = activeEntities(key);
    await repository.save(request, `${key}-${randomUUID()}`);
    const beforeTask = await repository.saveTask(task);
    await expect(
      repositoryFailingAfter(marker).blockTask({
        actorId: assigneeId,
        expectedTaskUpdatedAt: task.updatedAt,
        initialReviewHours: 2,
        note: "Aștept o piesă critică.",
        taskId: task.id,
      }),
    ).rejects.toThrow(`injected_after_${marker}`);
    expect(await repository.findTaskById(task.id)).toEqual(beforeTask);
    expect(await repository.findById(request.id)).toEqual(request);
    expect(await count("audit_events", "resource_id", task.id)).toBe(0);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(0);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(0);
  });

  it("schedules one future review atomically and rejects a stale duplicate without extra rows", async () => {
    const { task } = await prepareBlocked("schedule-single-winner");
    const reviewAt = new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString();
    const input = {
      // Persistence fixture: authorization is exercised by the service integration suites.
      authorizeTaskWrite: () => undefined,
      actorId: managerId,
      actorName: "Manager test",
      expectedBlockedAt: task.blockedAt ?? "",
      expectedBlockedReviewAt: task.blockedReviewAt,
      expectedTaskUpdatedAt: task.updatedAt,
      note: "Reverificăm după livrare.",
      reviewAt,
      taskId: task.id,
    };

    const result = await repository.scheduleBlockageReview(input);
    expect(result.task).toMatchObject({
      blockReason: task.blockReason,
      blockedAt: task.blockedAt,
      blockedReviewAt: reviewAt,
      dueAt: task.dueAt,
      status: "BLOCKED",
    });
    expect(result.notification).toMatchObject({
      blockedReviewAt: reviewAt,
      type: "TASK_BLOCKAGE_REVIEW_SCHEDULED",
    });
    expect(result.outboxEvent.type).toBe("task.blockage_review_scheduled");
    await expect(repository.scheduleBlockageReview(input)).rejects.toBeInstanceOf(
      TaskBlockageReviewConflictError,
    );
    expect(await count("audit_events", "resource_id", task.id)).toBe(2);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(2);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(2);
  });

  it.each(["updatedAt", "blockedAt", "blockedReviewAt"] as const)(
    "rejects a stale expected %s without writes",
    async (field) => {
      const { task } = await prepareBlocked(`stale-${field}`);
      const input = {
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        actorId: managerId,
        actorName: "Manager test",
        expectedBlockedAt: task.blockedAt ?? "",
        expectedBlockedReviewAt: task.blockedReviewAt,
        expectedTaskUpdatedAt: task.updatedAt,
        reviewAt: new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString(),
        taskId: task.id,
      };
      const stale = new Date(
        Date.parse(
          field === "updatedAt"
            ? input.expectedTaskUpdatedAt
            : field === "blockedAt"
              ? input.expectedBlockedAt
              : (input.expectedBlockedReviewAt ?? task.updatedAt),
        ) + 1_000,
      ).toISOString();
      if (field === "updatedAt") input.expectedTaskUpdatedAt = stale;
      if (field === "blockedAt") input.expectedBlockedAt = stale;
      if (field === "blockedReviewAt") input.expectedBlockedReviewAt = stale;
      await expect(repository.scheduleBlockageReview(input)).rejects.toBeInstanceOf(
        TaskBlockageReviewConflictError,
      );
      expect(await count("audit_events", "resource_id", task.id)).toBe(1);
      expect(await count("manager_notifications", "task_id", task.id)).toBe(1);
      expect(await count("outbox_events", "aggregate_id", task.id)).toBe(1);
    },
  );

  it("supports the required null-safe CAS for a legacy blocked task", async () => {
    const { task } = await prepareBlocked("legacy-null-cas");
    await database.query("UPDATE tasks SET blocked_review_at = NULL WHERE id = $1", [task.id]);
    const legacy = await repository.findTaskById(task.id);
    if (!legacy) throw new Error("Legacy blocked task is missing.");
    const reviewAt = new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString();
    await expect(
      repository.scheduleBlockageReview({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        actorId: managerId,
        actorName: "Manager test",
        expectedBlockedAt: legacy.blockedAt ?? "",
        expectedBlockedReviewAt: null,
        expectedTaskUpdatedAt: legacy.updatedAt,
        reviewAt,
        taskId: legacy.id,
      }),
    ).resolves.toMatchObject({ task: { blockedReviewAt: reviewAt, status: "BLOCKED" } });
  });

  it("rejects a non-future review against the database clock and rolls back all writes", async () => {
    const { task } = await prepareBlocked("past-review");
    const before = {
      audit: await count("audit_events", "resource_id", task.id),
      notification: await count("manager_notifications", "task_id", task.id),
      outbox: await count("outbox_events", "aggregate_id", task.id),
    };
    await expect(
      repository.scheduleBlockageReview({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        actorId: managerId,
        actorName: "Manager test",
        expectedBlockedAt: task.blockedAt ?? "",
        expectedBlockedReviewAt: task.blockedReviewAt,
        expectedTaskUpdatedAt: task.updatedAt,
        reviewAt: new Date(Date.now() - 1_000).toISOString(),
        taskId: task.id,
      }),
    ).rejects.toBeInstanceOf(TaskBlockageReviewDeadlineError);
    expect(await repository.findTaskById(task.id)).toMatchObject({
      blockedReviewAt: task.blockedReviewAt,
      updatedAt: task.updatedAt,
    });
    expect(await count("audit_events", "resource_id", task.id)).toBe(before.audit);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(before.notification);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(before.outbox);
  });

  it("rolls back a scheduled review when the final outbox write fails", async () => {
    const { task } = await prepareBlocked("schedule-rollback");
    const beforeTask = await repository.findTaskById(task.id);
    const before = {
      audit: await count("audit_events", "resource_id", task.id),
      notification: await count("manager_notifications", "task_id", task.id),
      outbox: await count("outbox_events", "aggregate_id", task.id),
    };
    await expect(
      repositoryFailingAfter("INSERT INTO outbox_events").scheduleBlockageReview({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        actorId: managerId,
        actorName: "Manager test",
        expectedBlockedAt: task.blockedAt ?? "",
        expectedBlockedReviewAt: task.blockedReviewAt,
        expectedTaskUpdatedAt: task.updatedAt,
        reviewAt: new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString(),
        taskId: task.id,
      }),
    ).rejects.toThrow("injected_after_INSERT INTO outbox_events");
    expect(await repository.findTaskById(task.id)).toEqual(beforeTask);
    expect(await count("audit_events", "resource_id", task.id)).toBe(before.audit);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(before.notification);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(before.outbox);
  });

  it("creates one deduplicated due source and Inbox notification for the exact blocked interval", async () => {
    const { task } = await prepareBlocked("due-scan");
    const dueReviewAt = new Date(Date.now() - 1_000).toISOString();
    await database.query("UPDATE tasks SET blocked_review_at = $2 WHERE id = $1", [
      task.id,
      dueReviewAt,
    ]);

    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(1);
    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(0);
    expect(
      await count(
        "outbox_events",
        "aggregate_id",
        task.id,
        "AND event_type = 'task.blockage_review_due'",
      ),
    ).toBe(1);
    expect(
      await count(
        "manager_notifications",
        "task_id",
        task.id,
        "AND notification_type = 'TASK_BLOCKAGE_REVIEW_DUE'",
      ),
    ).toBe(1);
  });

  it("ignores future and NULL review rows", async () => {
    const future = await prepareBlocked("future-scan");
    const legacy = await prepareBlocked("null-scan");
    await database.query("UPDATE tasks SET blocked_review_at = NULL WHERE id = $1", [
      legacy.task.id,
    ]);
    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(0);
    expect(
      await count(
        "outbox_events",
        "aggregate_id",
        future.task.id,
        "AND event_type = 'task.blockage_review_due'",
      ),
    ).toBe(0);
    expect(
      await count(
        "outbox_events",
        "aggregate_id",
        legacy.task.id,
        "AND event_type = 'task.blockage_review_due'",
      ),
    ).toBe(0);
  });

  it("uses a changed review timestamp as a new deduplication namespace only when due", async () => {
    const { task } = await prepareBlocked("due-rescheduled");
    const firstReviewAt = new Date(Date.now() - 2_000).toISOString();
    await database.query("UPDATE tasks SET blocked_review_at = $2 WHERE id = $1", [
      task.id,
      firstReviewAt,
    ]);
    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(1);
    const futureReviewAt = new Date(Date.now() + 60_000).toISOString();
    await database.query("UPDATE tasks SET blocked_review_at = $2 WHERE id = $1", [
      task.id,
      futureReviewAt,
    ]);
    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(0);
    const secondReviewAt = new Date(Date.now() - 1_000).toISOString();
    await database.query("UPDATE tasks SET blocked_review_at = $2 WHERE id = $1", [
      task.id,
      secondReviewAt,
    ]);
    await expect(pushRepository.scanBlockageReviewSources()).resolves.toBe(1);
    expect(
      await count(
        "outbox_events",
        "aggregate_id",
        task.id,
        "AND event_type = 'task.blockage_review_due'",
      ),
    ).toBe(2);
  });

  it("clears the canonical schedule as part of atomic administrative closure", async () => {
    const { request, task } = await prepareBlocked("admin-close");
    const closed = await repository.adminCloseTask({
      // Persistence fixture: authorization is exercised by the service integration suites.
      authorizeTaskWrite: () => undefined,
      actorId: managerId,
      closureReason: "Închidere justificată pentru test.",
      expectedTaskUpdatedAt: task.updatedAt,
      taskId: task.id,
    });
    expect(closed).toMatchObject({ blockedReviewAt: null, status: "ADMIN_CLOSED" });
    expect(await repository.findById(request.id)).toMatchObject({ status: "CLOSED" });
    expect(
      await count("outbox_events", "aggregate_id", task.id, "AND event_type = 'task.admin_closed'"),
    ).toBe(1);
  });

  it("rolls back the complete administrative close chain when the outbox write fails", async () => {
    const { request, task } = await prepareBlocked("admin-close-rollback");
    const taskBefore = await repository.findTaskById(task.id);
    const requestBefore = await repository.findById(request.id);
    const before = {
      audit: await count("audit_events", "resource_id", task.id),
      notification: await count("manager_notifications", "task_id", task.id),
      outbox: await count("outbox_events", "aggregate_id", task.id),
    };
    await expect(
      repositoryFailingAfter("INSERT INTO outbox_events").adminCloseTask({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        actorId: managerId,
        closureReason: "Închidere injectată pentru test.",
        expectedTaskUpdatedAt: task.updatedAt,
        taskId: task.id,
      }),
    ).rejects.toThrow("injected_after_INSERT INTO outbox_events");
    expect(await repository.findTaskById(task.id)).toEqual(taskBefore);
    expect(await repository.findById(request.id)).toEqual(requestBefore);
    expect(await count("audit_events", "resource_id", task.id)).toBe(before.audit);
    expect(await count("manager_notifications", "task_id", task.id)).toBe(before.notification);
    expect(await count("outbox_events", "aggregate_id", task.id)).toBe(before.outbox);
  });
});
