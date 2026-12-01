import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { HttpException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { CURRENT_SCHEMA_VERSION } from "../database/database-initialization";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { normalizedObjectKey } from "./attachment-object-keys";
import type { AttachmentRuntime } from "./attachment-runtime.provider";
import { AttachmentsRepository, type AttachmentTarget } from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_attachv9",
  sourceConnectionString: process.env.BH103_V9_POSTGRES_URL });
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const firstBlockedAt = "2026-08-23T10:00:00.000Z";
const secondBlockedAt = "2026-08-23T11:00:00.000Z";

function httpCode(error: unknown): number | undefined {
  return error instanceof HttpException ? error.getStatus() : undefined;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function expectPending(promise: Promise<unknown>): Promise<void> {
  const state = await Promise.race([
    promise.then(
      () => "settled",
      () => "settled",
    ),
    new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), 100)),
  ]);
  expect(state).toBe("pending");
}

describe.skipIf(!harness.target.allowed)("Attachments v9 PostgreSQL backend", () => {
  let created: CreatedPostgresTestDatabase;
  let assignee: AuthPrincipal;
  let assigneeId: string;
  let database: DatabaseService;
  let otherUserId: string;
  let reporter: AuthPrincipal;
  let reporterId: string;
  let repository: AttachmentsRepository;
  let request: WorkRequestDto;
  let service: AttachmentsService;
  let storage: FakeObjectStorageAdapter;
  let task: TaskDto;

  const insertBlockedTask = async (suffix: string): Promise<TaskDto> => {
    const createdAt = "2026-08-23T13:00:00.000Z";
    const blockedTask: TaskDto = {
      assigneeId,
      assigneeName: "Assignee",
      blockedAt: firstBlockedAt,
      blockedReviewAt: null,
      blockReason: "Synthetic test blockage",
      code: `TASK-V9-RACE-${suffix}`,
      createdAt,
      description: "Synthetic",
      id: randomUUID(),
      locationId,
      sourceRequestCode: request.code,
      sourceRequestId: request.id,
      status: "BLOCKED",
      title: "Synthetic",
      updatedAt: createdAt,
    };
    await database.query(
      `INSERT INTO tasks
         (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
      [
        blockedTask.id,
        blockedTask.sourceRequestId,
        blockedTask.assigneeId,
        blockedTask.locationId,
        JSON.stringify(blockedTask),
        createdAt,
      ],
    );
    return blockedTask;
  };

  const holdRepositoryTaskLock = (taskId: string) => {
    type LockTarget = (
      transaction: DatabaseTransaction,
      type: "request" | "task",
      id: string,
    ) => Promise<AttachmentTarget>;
    const internals = repository as unknown as { lockTarget: LockTarget };
    const original = internals.lockTarget;
    const acquired = deferred();
    const release = deferred();
    internals.lockTarget = async (transaction, type, id) => {
      const target = await original.call(repository, transaction, type, id);
      if (type === "task" && id === taskId) {
        acquired.resolve();
        await release.promise;
      }
      return target;
    };
    return {
      acquired: acquired.promise,
      release: release.resolve,
      restore: () => {
        internals.lockTarget = original;
      },
    };
  };

  const saveTask = async (updated: TaskDto) => {
    task = updated;
    await database.query(
      `UPDATE tasks
       SET assignee_id = $2, location_id = $3, payload = $4::jsonb, updated_at = $5
       WHERE id = $1`,
      [task.id, task.assigneeId, task.locationId, JSON.stringify(task), task.updatedAt],
    );
  };

  beforeAll(async () => {
    created = await harness.createDatabase("bh103_attachv9_backend");
    database = new DatabaseService(
      new ConfigService({ DATABASE_URL: created.connectionString, DATA_STORE: "postgres", API_SCHEMA_POLICY: "apply" }),
    );
    await database.onModuleInit();
    const ledger = await database.query<{ version: number }>(
      "SELECT version FROM schema_migrations ORDER BY version",
    );
    expect(ledger.rows.map((row) => row.version)).toEqual(Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, index) => index + 1));

    reporterId = randomUUID();
    assigneeId = randomUUID();
    otherUserId = randomUUID();
    const now = "2026-08-23T09:00:00.000Z";
    for (const [id, name] of [
      [reporterId, "Reporter"],
      [assigneeId, "Assignee"],
      [otherUserId, "Other"],
    ] as const) {
      await database.query(
        `INSERT INTO users
           (id, display_name, employee_code, secret_hash, roles, location_ids,
            created_at, updated_at)
         VALUES ($1, $2, $3, 'test-only-hash', '["STAFF"]'::jsonb, $4::jsonb, $5, $5)`,
        [id, name, `v9.backend.${id}`, JSON.stringify([locationId]), now],
      );
    }

    request = {
      code: "REQ-V9-B",
      createdAt: now,
      description: "Synthetic",
      id: randomUUID(),
      kind: "PROBLEM_REPORT",
      locationId,
      reporterId,
      status: "IN_PROGRESS",
      title: "Synthetic",
      updatedAt: now,
    };
    task = {
      assigneeId,
      assigneeName: "Assignee",
      blockedAt: firstBlockedAt,
      blockedReviewAt: null,
      code: "TASK-V9-B",
      createdAt: now,
      description: "Synthetic",
      id: randomUUID(),
      locationId,
      sourceRequestCode: request.code,
      sourceRequestId: request.id,
      status: "BLOCKED",
      title: "Synthetic",
      updatedAt: now,
    };
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
      [request.id, reporterId, randomUUID(), JSON.stringify(request), now],
    );
    await database.query(
      `INSERT INTO tasks
         (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
      [task.id, request.id, assigneeId, locationId, JSON.stringify(task), now],
    );

    reporter = {
      displayName: "Reporter",
      locationIds: [locationId],
      roles: ["STAFF"],
      userId: reporterId,
    };
    assignee = {
      displayName: "Assignee",
      locationIds: [locationId],
      roles: ["STAFF"],
      userId: assigneeId,
    };
    repository = new AttachmentsRepository(database);
    storage = new FakeObjectStorageAdapter();
    const runtime: AttachmentRuntime = {
      cleanupService: {} as never,
      enabled: true,
      processingService: {} as never,
      storage,
    };
    service = new AttachmentsService(
      new AuditService(database),
      new AuthorizationService(),
      runtime,
      repository,
      new WorkRequestsRepository(database),
    );
  }, 60_000);

  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [database]);
  }, 60_000);

  it("fences blockage evidence idempotency to the authoritative task episode", async () => {
    const input = {
      declaredSizeBytes: 3,
      idempotencyKey: "blockage-episode-1",
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
    } as const;
    const first = await service.initiateForTask(task.id, input, assignee);
    expect(first.attachment).toMatchObject({ purpose: "BLOCKAGE_EVIDENCE" });
    expect(JSON.stringify(first.attachment)).not.toContain("blockageStartedAt");
    await expect(service.initiateForTask(task.id, input, assignee)).resolves.toMatchObject({
      attachment: { id: first.attachment.id },
    });
    const firstRows = await database.query<{
      attachment_purpose: string | null;
      blockage_started_at: Date | string | null;
    }>(
      `SELECT attachment_purpose, blockage_started_at
       FROM attachments WHERE id = $1`,
      [first.attachment.id],
    );
    expect(firstRows.rows[0]?.attachment_purpose).toBe("BLOCKAGE_EVIDENCE");
    expect(new Date(firstRows.rows[0]?.blockage_started_at ?? 0).toISOString()).toBe(
      firstBlockedAt,
    );

    await saveTask({
      ...task,
      status: "IN_PROGRESS",
      updatedAt: "2026-08-23T10:30:00.000Z",
    });
    await expect(service.initiateForTask(task.id, input, assignee)).resolves.toMatchObject({
      attachment: { id: first.attachment.id },
    });

    await saveTask({
      ...task,
      blockedAt: secondBlockedAt,
      status: "BLOCKED",
      updatedAt: secondBlockedAt,
    });
    await expect(service.initiateForTask(task.id, input, assignee)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 409,
    );
    const second = await service.initiateForTask(
      task.id,
      { ...input, idempotencyKey: "blockage-episode-2" },
      assignee,
    );
    const secondRow = await repository.findById(second.attachment.id);
    expect(secondRow?.blockageStartedAt).toBe(secondBlockedAt);
    const count = await database.query<{ count: string }>(
      "SELECT count(*) AS count FROM attachments WHERE task_id = $1",
      [task.id],
    );
    expect(Number(count.rows[0]?.count)).toBe(2);
  });

  it("conflicts ordinary and blockage purpose semantics in both idempotency directions", async () => {
    await saveTask({
      ...task,
      assigneeId,
      assigneeName: "Assignee",
      blockedAt: secondBlockedAt,
      status: "BLOCKED",
      updatedAt: "2026-08-23T11:30:00.000Z",
    });
    const signedUpload = vi.spyOn(storage, "createSignedUpload");
    const ordinaryFirstKey = `ordinary-first-${randomUUID()}`;
    const blockageFirstKey = `blockage-first-${randomUUID()}`;
    const semanticFields = {
      caption: "Same semantic fields",
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      role: "PROGRESS",
    } as const;

    const ordinary = await service.initiateForTask(
      task.id,
      { ...semanticFields, idempotencyKey: ordinaryFirstKey },
      assignee,
    );
    const callsAfterOrdinary = signedUpload.mock.calls.length;
    await expect(
      service.initiateForTask(
        task.id,
        {
          ...semanticFields,
          idempotencyKey: ordinaryFirstKey,
          purpose: "BLOCKAGE_EVIDENCE",
        },
        assignee,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 409);
    expect(signedUpload).toHaveBeenCalledTimes(callsAfterOrdinary);

    const blockage = await service.initiateForTask(
      task.id,
      {
        ...semanticFields,
        idempotencyKey: blockageFirstKey,
        purpose: "BLOCKAGE_EVIDENCE",
      },
      assignee,
    );
    await expect(
      service.initiateForTask(
        task.id,
        {
          ...semanticFields,
          idempotencyKey: blockageFirstKey,
          purpose: "BLOCKAGE_EVIDENCE",
        },
        assignee,
      ),
    ).resolves.toMatchObject({ attachment: { id: blockage.attachment.id } });
    const callsAfterBlockageRetry = signedUpload.mock.calls.length;
    await expect(
      service.initiateForTask(
        task.id,
        { ...semanticFields, idempotencyKey: blockageFirstKey },
        assignee,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 409);
    expect(signedUpload).toHaveBeenCalledTimes(callsAfterBlockageRetry);

    const rows = await database.query<{
      attachment_purpose: string | null;
      id: string;
      idempotency_key: string;
    }>(
      `SELECT id, idempotency_key, attachment_purpose
       FROM attachments
       WHERE uploaded_by_user_id = $1 AND idempotency_key = ANY($2::text[])
       ORDER BY idempotency_key`,
      [assigneeId, [ordinaryFirstKey, blockageFirstKey]],
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.filter((row) => row.idempotency_key === ordinaryFirstKey)).toEqual([
      expect.objectContaining({
        attachment_purpose: null,
        id: ordinary.attachment.id,
      }),
    ]);
    expect(rows.rows.filter((row) => row.idempotency_key === blockageFirstKey)).toEqual([
      expect.objectContaining({
        attachment_purpose: "BLOCKAGE_EVIDENCE",
        id: blockage.attachment.id,
      }),
    ]);
    signedUpload.mockRestore();
  });

  it("keeps source REPORT read narrow and REPORT upload reporter-only", async () => {
    const secondRequest: WorkRequestDto = {
      ...request,
      code: "REQ-V9-B-OTHER",
      id: randomUUID(),
      title: "Other synthetic request",
    };
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
      [
        secondRequest.id,
        reporterId,
        randomUUID(),
        JSON.stringify(secondRequest),
        secondRequest.createdAt,
      ],
    );
    const report = await service.initiateForRequest(
      request.id,
      { declaredSizeBytes: 3, idempotencyKey: "source-report" },
      reporter,
    );
    const wrongSourceReport = await service.initiateForRequest(
      secondRequest.id,
      { declaredSizeBytes: 3, idempotencyKey: "wrong-source-report" },
      reporter,
    );
    for (const attachment of [report.attachment, wrongSourceReport.attachment]) {
      await repository.markUploaded(attachment.id, firstBlockedAt, 3);
    }
    const claims = await repository.claimForProcessing(2, 3);
    expect(claims.map((claim) => claim.id).sort()).toEqual(
      [report.attachment.id, wrongSourceReport.attachment.id].sort(),
    );
    for (const claim of claims) {
      const objectKey = normalizedObjectKey(claim.id, claim.processingAttemptCount, "image/jpeg");
      await storage.writeNormalized(objectKey, new Uint8Array([1, 2, 3]), "image/jpeg");
      await repository.markAvailable(claim.id, claim.processingAttemptCount, {
        availableAt: firstBlockedAt,
        detectedMimeType: "image/jpeg",
        height: 1,
        normalizedMimeType: "image/jpeg",
        normalizedSizeBytes: 3,
        objectKey,
        sha256: "a".repeat(64),
        width: 1,
      });
    }

    await expect(service.listSourceReportForTask(task.id, assignee)).resolves.toEqual([
      expect.objectContaining({ id: report.attachment.id, role: "REPORT", status: "AVAILABLE" }),
    ]);
    await expect(
      service.initiateForRequest(
        request.id,
        { declaredSizeBytes: 3, idempotencyKey: "assignee-report-upload" },
        assignee,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);

    const signedDownload = vi.spyOn(storage, "createSignedDownload");
    const manager: AuthPrincipal = {
      ...assignee,
      roles: ["LOCATION_MANAGER"],
      userId: otherUserId,
    };
    await expect(service.listSourceReportForTask(task.id, manager)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 404,
    );
    await expect(
      service.createSourceReportDownload(task.id, report.attachment.id, manager),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    await expect(
      service.listSourceReportForTask(task.id, { ...assignee, locationIds: [otherLocationId] }),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    expect(signedDownload).not.toHaveBeenCalled();

    await expect(
      service.createSourceReportDownload(task.id, wrongSourceReport.attachment.id, assignee),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    await expect(
      service.createSourceReportDownload(task.id, randomUUID(), assignee),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    expect(signedDownload).not.toHaveBeenCalled();

    await expect(
      service.createSourceReportDownload(task.id, report.attachment.id, assignee),
    ).resolves.toMatchObject({ expiresInSeconds: 60 });
    expect(signedDownload).toHaveBeenCalledTimes(1);

    const taskCountBeforeReassignment = await repository.countForTask(task.id);
    await saveTask({
      ...task,
      assigneeId: otherUserId,
      assigneeName: "Other",
      status: "ASSIGNED",
      updatedAt: "2026-08-23T12:00:00.000Z",
    });
    await expect(service.listSourceReportForTask(task.id, assignee)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 404,
    );
    signedDownload.mockClear();
    await expect(
      service.createSourceReportDownload(task.id, report.attachment.id, assignee),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    expect(signedDownload).not.toHaveBeenCalled();

    const currentAssignee: AuthPrincipal = {
      ...assignee,
      displayName: "Other",
      userId: otherUserId,
    };
    await expect(
      service.createSourceReportDownload(task.id, report.attachment.id, currentAssignee),
    ).resolves.toMatchObject({ expiresInSeconds: 60 });
    expect(signedDownload).toHaveBeenCalledTimes(1);
    expect(await repository.countForTask(task.id)).toBe(taskCountBeforeReassignment);
    expect(await repository.countForRequest(request.id)).toBe(1);
    expect(await repository.countForRequest(secondRequest.id)).toBe(1);
    signedDownload.mockRestore();
  });

  it("serializes blockage initiation before a concurrent RESUME update", async () => {
    const blockedTask = await insertBlockedTask("RESUME");
    const idempotencyKey = `race-resume-${randomUUID()}`;
    const held = holdRepositoryTaskLock(blockedTask.id);
    const initiation = service.initiateForTask(
      blockedTask.id,
      {
        declaredSizeBytes: 3,
        idempotencyKey,
        purpose: "BLOCKAGE_EVIDENCE",
        role: "PROGRESS",
      },
      assignee,
    );
    await held.acquired;
    const tasks = new WorkRequestsRepository(database);
    const resumed = tasks.updateTask({
      ...blockedTask,
      status: "IN_PROGRESS",
      updatedAt: "2026-08-23T13:01:00.000Z",
    });

    try {
      await expectPending(resumed);
      held.release();
      const [created, savedTask] = await Promise.all([initiation, resumed]);
      expect(savedTask.status).toBe("IN_PROGRESS");
      const persisted = await repository.findById(created.attachment.id);
      expect(persisted?.blockageStartedAt).toBe(firstBlockedAt);
      await expect(
        service.initiateForTask(
          blockedTask.id,
          {
            declaredSizeBytes: 3,
            idempotencyKey: `after-resume-${randomUUID()}`,
            purpose: "BLOCKAGE_EVIDENCE",
            role: "PROGRESS",
          },
          assignee,
        ),
      ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
      const count = await database.query<{ count: string }>(
        `SELECT count(*) AS count FROM attachments
         WHERE uploaded_by_user_id = $1 AND idempotency_key = $2`,
        [assigneeId, idempotencyKey],
      );
      expect(Number(count.rows[0]?.count)).toBe(1);
    } finally {
      held.release();
      held.restore();
      await Promise.allSettled([initiation, resumed]);
    }
  }, 60_000);

  it("serializes blockage initiation before a concurrent reassignment", async () => {
    const managerId=randomUUID();
    await database.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,created_at,updated_at)
      VALUES($1,'Synthetic manager',$2,'test-only-hash','["EXECUTIVE_MANAGER"]'::jsonb,$3::jsonb,now(),now())`,
    [managerId,`v9.manager.${managerId}`,JSON.stringify([locationId])]);
    const blockedTask = await insertBlockedTask("REASSIGN");
    const idempotencyKey = `race-reassign-${randomUUID()}`;
    const held = holdRepositoryTaskLock(blockedTask.id);
    const initiation = service.initiateForTask(
      blockedTask.id,
      {
        declaredSizeBytes: 3,
        idempotencyKey,
        purpose: "BLOCKAGE_EVIDENCE",
        role: "PROGRESS",
      },
      assignee,
    );
    await held.acquired;
    const tasks = new WorkRequestsRepository(database);
    const reassigned = tasks.reassignTask({ operationId: randomUUID(),
      // Persistence fixture: authorization is exercised by the service integration suites.
      authorizeTaskWrite: () => undefined,
      // This storage-lock regression isolates eligibility from attachment ordering.
      validateEligibility: async () => undefined,
      actorId: managerId,
      assigneeId: otherUserId,
      assigneeName: "Other",
      dueAt: blockedTask.dueAt ?? "2026-08-24T13:00:00.000Z",
      expectedTaskUpdatedAt: blockedTask.updatedAt,
      taskId: blockedTask.id,
      updatedAt: "2026-08-23T13:02:00.000Z",
    });

    try {
      await expectPending(reassigned);
      held.release();
      const [created, savedTask] = await Promise.all([initiation, reassigned]);
      expect(savedTask).toMatchObject({ assigneeId: otherUserId, status: "ASSIGNED" });
      const persisted = await repository.findById(created.attachment.id);
      expect(persisted?.blockageStartedAt).toBe(firstBlockedAt);
      await expect(
        service.initiateForTask(
          blockedTask.id,
          {
            declaredSizeBytes: 3,
            idempotencyKey: `after-reassign-${randomUUID()}`,
            purpose: "BLOCKAGE_EVIDENCE",
            role: "PROGRESS",
          },
          assignee,
        ),
      ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
      const count = await database.query<{ count: string }>(
        `SELECT count(*) AS count FROM attachments
         WHERE uploaded_by_user_id = $1 AND idempotency_key = $2`,
        [assigneeId, idempotencyKey],
      );
      expect(Number(count.rows[0]?.count)).toBe(1);
    } finally {
      held.release();
      held.restore();
      await Promise.allSettled([initiation, reassigned]);
    }
  }, 60_000);
});
