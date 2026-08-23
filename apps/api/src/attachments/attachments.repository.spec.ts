import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseService } from "../database/database.service";
import { MAX_PROCESSING_ATTEMPTS, MAX_RAW_BYTES } from "./attachment-processing.policy";
import { AttachmentsConfig } from "./attachments.config";
import {
  AttachmentIdempotencyConflictError,
  AttachmentLimitExceededError,
  AttachmentsRepository,
  type CreateInitiatedAttachmentInput,
  toAttachmentDto,
} from "./attachments.repository";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";
import { InvalidObjectKeyError, ObjectReadLimitExceededError } from "./object-storage.port";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

interface Entities {
  requestId: string;
  taskId: string;
  userId: string;
}

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

async function seed(database: DatabaseService): Promise<Entities> {
  const userId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'Attachment User', $2, 'test-hash', '["STAFF"]'::jsonb, $3::jsonb, $4, $4)`,
    [userId, `attachment.${userId}`, JSON.stringify([locationId]), now],
  );
  await database.query(
    `INSERT INTO work_requests
       (id, reporter_id, idempotency_key, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
    [requestId, userId, randomUUID(), JSON.stringify({ locationId }), now],
  );
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
    [taskId, requestId, userId, locationId, JSON.stringify({ status: "IN_PROGRESS" }), now],
  );
  return { requestId, taskId, userId };
}

function attachmentInput(
  entities: Entities,
  overrides: Partial<CreateInitiatedAttachmentInput> = {},
): CreateInitiatedAttachmentInput {
  const id = overrides.id ?? randomUUID();
  return {
    createdAt: "2026-08-18T10:00:00.000Z",
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 100_000,
    id,
    idempotencyKey: randomUUID(),
    role: "REPORT",
    stagingObjectKey: `quarantine/${id}/raw`,
    uploadedByUserId: entities.userId,
    workRequestId: entities.requestId,
    ...overrides,
  };
}

describe("AttachmentsRepository", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-attachments-repository-"));
  const database = createDatabase(dataDir);
  const repository = new AttachmentsRepository(database);
  let entities: Entities;

  beforeAll(async () => {
    await database.onModuleInit();
    entities = await seed(database);
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("creates INITIATED and returns the same row for an identical idempotent retry", async () => {
    const input = attachmentInput(entities);
    const first = await repository.createInitiated(input);
    const retryId = randomUUID();
    const retry = await repository.createInitiated({
      ...input,
      id: retryId,
      stagingObjectKey: `quarantine/${retryId}/raw`,
    });
    expect(first).toMatchObject({ id: input.id, status: "INITIATED" });
    expect(retry).toEqual(first);
    await expect(
      repository.createInitiated({ ...input, declaredSizeBytes: 100_001 }),
    ).rejects.toBeInstanceOf(AttachmentIdempotencyConflictError);
    const audits = await database.query<{ count: string }>(
      "SELECT count(*) AS count FROM audit_events WHERE resource_id = $1 AND action = 'attachment.initiated'",
      [input.id],
    );
    expect(Number(audits.rows[0]?.count)).toBe(1);
  });

  it("does not expose storage keys or checksums in the public DTO", async () => {
    const saved = await repository.createInitiated(attachmentInput(entities));
    const serialized = JSON.stringify(toAttachmentDto(saved));
    expect(serialized).not.toContain("stagingObjectKey");
    expect(serialized).not.toContain("objectKey");
    expect(serialized).not.toContain("idempotencyKey");
    expect(serialized).not.toContain("sha256");
  });

  it("persists blockage evidence from the locked task and distinguishes blockage episodes", async () => {
    const blockageTaskId = randomUUID();
    const firstBlockedAt = "2026-08-18T13:00:00.000Z";
    const secondBlockedAt = "2026-08-18T14:00:00.000Z";
    await database.query(
      `INSERT INTO tasks
         (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4, '{}'::jsonb, now(), now())`,
      [blockageTaskId, entities.requestId, entities.userId, locationId],
    );
    const setTaskState = async (status: "BLOCKED" | "IN_PROGRESS", blockedAt: string) => {
      await database.query(
        `UPDATE tasks
         SET payload = jsonb_build_object(
           'id', id,
           'assigneeId', assignee_id,
           'locationId', location_id,
           'sourceRequestId', source_request_id,
           'status', $2::text,
           'blockedAt', $3::text
         ), updated_at = now()
         WHERE id = $1`,
        [blockageTaskId, status, blockedAt],
      );
    };

    await setTaskState("BLOCKED", firstBlockedAt);
    const firstInput = attachmentInput(entities, {
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
      taskId: blockageTaskId,
      workRequestId: undefined,
    });
    const first = await repository.createInitiated(firstInput);
    expect(first).toMatchObject({
      blockageStartedAt: firstBlockedAt,
      purpose: "BLOCKAGE_EVIDENCE",
    });
    expect(toAttachmentDto(first)).toMatchObject({ purpose: "BLOCKAGE_EVIDENCE" });
    expect(JSON.stringify(toAttachmentDto(first))).not.toContain("blockageStartedAt");

    const retryId = randomUUID();
    await expect(
      repository.createInitiated({
        ...firstInput,
        id: retryId,
        stagingObjectKey: `quarantine/${retryId}/raw`,
      }),
    ).resolves.toEqual(first);

    await setTaskState("IN_PROGRESS", firstBlockedAt);
    await expect(repository.createInitiated(firstInput)).resolves.toEqual(first);

    await setTaskState("BLOCKED", secondBlockedAt);
    await expect(repository.createInitiated(firstInput)).rejects.toBeInstanceOf(
      AttachmentIdempotencyConflictError,
    );

    const second = await repository.createInitiated(
      attachmentInput(entities, {
        purpose: "BLOCKAGE_EVIDENCE",
        role: "PROGRESS",
        taskId: blockageTaskId,
        workRequestId: undefined,
      }),
    );
    expect(second.blockageStartedAt).toBe(secondBlockedAt);
    expect(second.id).not.toBe(first.id);
    const audit = await database.query<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM audit_events
       WHERE resource_id = $1 AND action = 'attachment.initiated'`,
      [first.id],
    );
    expect(audit.rows[0]?.metadata).toMatchObject({
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
    });
    expect(JSON.stringify(audit.rows[0]?.metadata)).not.toMatch(
      /blockageStartedAt|blockage_started_at|quarantine\/|objects\//u,
    );
  });

  it("enforces the maximum of 10 active attachments while holding the target lock", async () => {
    const isolatedRequestId = randomUUID();
    const now = new Date().toISOString();
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, '{}'::jsonb, $4, $4)`,
      [isolatedRequestId, entities.userId, randomUUID(), now],
    );
    for (let index = 0; index < 10; index += 1) {
      await repository.createInitiated(
        attachmentInput(entities, { workRequestId: isolatedRequestId }),
      );
    }
    await expect(
      repository.createInitiated(attachmentInput(entities, { workRequestId: isolatedRequestId })),
    ).rejects.toBeInstanceOf(AttachmentLimitExceededError);
    await expect(repository.countForRequest(isolatedRequestId)).resolves.toBe(10);
  });

  it("supports request and task lists", async () => {
    const taskInput = attachmentInput(entities, {
      role: "PROGRESS",
      taskId: entities.taskId,
      workRequestId: undefined,
    });
    await repository.createInitiated(taskInput);
    expect((await repository.listForRequest(entities.requestId)).length).toBeGreaterThan(0);
    expect(await repository.listForTask(entities.taskId)).toEqual([
      expect.objectContaining({ id: taskInput.id, role: "PROGRESS" }),
    ]);
    expect(await repository.listReportForRequest(entities.requestId)).toEqual(
      expect.arrayContaining([expect.objectContaining({ role: "REPORT" })]),
    );
    expect((await repository.listReportForRequest(entities.requestId)).every(
      (attachment) => attachment.role === "REPORT",
    )).toBe(true);
    expect(await repository.countForTask(entities.taskId)).toBe(1);
  });

  it("applies conditional lifecycle transitions and claims processing atomically", async () => {
    const input = attachmentInput(entities, { role: "RESOLUTION" });
    await repository.createInitiated(input);
    const uploaded = await repository.markUploaded(input.id, "2026-08-18T10:01:00.000Z", 90_000);
    expect(uploaded).toMatchObject({ detectedMimeType: undefined, status: "UPLOADED" });
    const duplicateFinalize = await repository.markUploaded(
      input.id,
      "2026-08-18T10:02:00.000Z",
      90_000,
    );
    expect(duplicateFinalize?.uploadedAt).toBe("2026-08-18T10:01:00.000Z");
    const finalizeAudits = await database.query<{ count: string }>(
      "SELECT count(*) AS count FROM audit_events WHERE resource_id = $1 AND action = 'attachment.upload_finalized'",
      [input.id],
    );
    expect(Number(finalizeAudits.rows[0]?.count)).toBe(1);

    const firstClaim = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    const secondClaim = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(firstClaim).toEqual([
      expect.objectContaining({
        id: input.id,
        processingAttemptCount: 1,
        status: "PROCESSING",
      }),
    ]);
    expect(secondClaim).toEqual([]);
  });

  it("recovers stale PROCESSING rows for a later atomic claim", async () => {
    await database.query(
      `UPDATE attachments
       SET status = 'CANCELLED', cancelled_at = now(), updated_at = now()
       WHERE status = 'PROCESSING'`,
    );

    const staleInput = attachmentInput(entities);
    await repository.createInitiated(staleInput);
    await repository.markUploaded(staleInput.id, "2026-08-18T11:00:00.000Z", 88_000);
    await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    await database.query(
      `UPDATE attachments
       SET processing_started_at = now() - interval '16 minutes'
       WHERE id = $1`,
      [staleInput.id],
    );

    const currentInput = attachmentInput(entities);
    await repository.createInitiated(currentInput);
    await repository.markUploaded(currentInput.id, "2026-08-18T11:02:00.000Z", 87_000);
    await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);

    await expect(
      repository.recoverStaleProcessing(15 * 60, MAX_PROCESSING_ATTEMPTS),
    ).resolves.toEqual({ failed: 0, released: 1 });
    const current = await repository.findById(currentInput.id);
    expect(current?.status).toBe("PROCESSING");

    await database.query(
      `UPDATE attachments SET updated_at = now() - interval '31 seconds' WHERE id = $1`,
      [staleInput.id],
    );
    const reclaimed = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(reclaimed).toEqual([
      expect.objectContaining({ id: staleInput.id, processingAttemptCount: 2 }),
    ]);
    await expect(
      repository.markRejected(staleInput.id, 1, "INVALID_IMAGE", "2026-08-18T11:07:00.000Z"),
    ).resolves.toBeUndefined();
    await expect(repository.findById(staleInput.id)).resolves.toMatchObject({
      processingAttemptCount: 2,
      status: "PROCESSING",
    });
    await database.query(
      `UPDATE attachments
       SET status = 'CANCELLED', cancelled_at = now(), updated_at = now()
       WHERE id = $1`,
      [currentInput.id],
    );
    await database.query(
      `UPDATE attachments
       SET processing_started_at = now() - interval '16 minutes'
       WHERE id = $1`,
      [staleInput.id],
    );

    await expect(
      repository.recoverStaleProcessing(15 * 60, MAX_PROCESSING_ATTEMPTS),
    ).resolves.toEqual({ failed: 0, released: 1 });
  });

  it("enforces retry eligibility after 30 and 120 seconds using database time", async () => {
    await database.query(
      "UPDATE attachments SET status = 'CANCELLED', cancelled_at = now() WHERE status IN ('UPLOADED', 'PROCESSING')",
    );
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    await repository.markUploaded(input.id, "2026-08-18T11:08:00.000Z", 80_000);

    const [first] = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(first?.processingAttemptCount).toBe(1);
    await repository.releaseForRetry(input.id, 1, "TRANSIENT", MAX_PROCESSING_ATTEMPTS);
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '29 seconds' WHERE id = $1",
      [input.id],
    );
    await expect(repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS)).resolves.toEqual([]);
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '31 seconds' WHERE id = $1",
      [input.id],
    );

    const [second] = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(second?.processingAttemptCount).toBe(2);
    await repository.releaseForRetry(input.id, 2, "TRANSIENT", MAX_PROCESSING_ATTEMPTS);
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '119 seconds' WHERE id = $1",
      [input.id],
    );
    await expect(repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS)).resolves.toEqual([]);
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '121 seconds' WHERE id = $1",
      [input.id],
    );

    const [third] = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(third?.processingAttemptCount).toBe(3);
    await repository.markFailed(input.id, 3, "TRANSIENT");
    await expect(repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS)).resolves.toEqual([]);
  });

  it("fails stale attempt three and prevents attempt four", async () => {
    await database.query(
      "UPDATE attachments SET status = 'CANCELLED', cancelled_at = now() WHERE status = 'PROCESSING'",
    );
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    await repository.markUploaded(input.id, "2026-08-18T11:10:00.000Z", 80_000);
    await database.query(
      `UPDATE attachments
       SET status = 'PROCESSING', processing_attempt_count = 3,
           processing_started_at = '2026-08-18T11:11:00.000Z'
       WHERE id = $1`,
      [input.id],
    );

    await expect(repository.recoverStaleProcessing(60, MAX_PROCESSING_ATTEMPTS)).resolves.toEqual({
      failed: 1,
      released: 0,
    });
    await database.query(
      "UPDATE attachments SET status = 'CANCELLED', cancelled_at = now() WHERE status = 'UPLOADED'",
    );
    await expect(repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS)).resolves.toEqual([]);
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: "MAX_PROCESSING_ATTEMPTS",
      processingAttemptCount: 3,
      status: "FAILED",
    });
  });

  it("fails safe when the migration v9 marker is absent", async () => {
    await expect(repository.assertSchemaVersion9()).resolves.toBeUndefined();
    await database.query("DELETE FROM schema_migrations WHERE version = 9");
    try {
      await expect(repository.assertSchemaVersion9()).rejects.toThrow(
        "Attachment schema v9 is not ready.",
      );
    } finally {
      await database.query(
        "INSERT INTO schema_migrations (version) VALUES (9) ON CONFLICT (version) DO NOTHING",
      );
    }
  });

  it("fences finalization by expected attempt and persists cleanup atomically", async () => {
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    await repository.markUploaded(input.id, "2026-08-18T11:20:00.000Z", 70_000);
    const [claim] = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(claim).toBeDefined();
    if (!claim) return;
    const result = {
      availableAt: "2026-08-18T11:22:00.000Z",
      detectedMimeType: "image/jpeg",
      height: 20,
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 3,
      objectKey: `objects/${input.id}/attempt-1/image.jpg`,
      sha256: "a".repeat(64),
      width: 30,
    };

    await expect(repository.markAvailable(input.id, 0, result)).resolves.toBeUndefined();
    await expect(repository.markAvailable(input.id, 1, result)).resolves.toMatchObject({
      status: "AVAILABLE",
    });
    await expect(repository.markAvailable(input.id, 1, result)).resolves.toMatchObject({
      status: "AVAILABLE",
    });
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toMatchObject({
      attachmentId: input.id,
      stagingObjectKey: input.stagingObjectKey,
    });
    const cleanupCount = await database.query<{ count: string }>(
      "SELECT count(*) AS count FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'attachment.staging_cleanup_requested'",
      [input.id],
    );
    expect(Number(cleanupCount.rows[0]?.count)).toBe(1);
  });

  it("allows only one claim across two repository instances", async () => {
    await database.query(
      "UPDATE attachments SET status = 'CANCELLED', cancelled_at = now() WHERE status IN ('UPLOADED', 'PROCESSING')",
    );
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    await repository.markUploaded(input.id, "2026-08-18T11:30:00.000Z", 60_000);
    const secondRepository = new AttachmentsRepository(database);

    const claims = await Promise.all([
      repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS),
      secondRepository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS),
    ]);
    expect(claims.flat()).toEqual([
      expect.objectContaining({ id: input.id, processingAttemptCount: 1 }),
    ]);
  });

  it("supports cancellation only before processing or availability", async () => {
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    const cancelled = await repository.cancel(input.id, "2026-08-18T12:00:00.000Z");
    expect(cancelled?.status).toBe("CANCELLED");
    await expect(repository.cancel(input.id, "2026-08-18T12:01:00.000Z")).resolves.toEqual(
      cancelled,
    );
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toBeUndefined();
    const delayed = await database.query<{
      future: boolean;
      occurred_at: Date | string;
    }>(
      `SELECT occurred_at, occurred_at > now() AS future
       FROM outbox_events
       WHERE aggregate_id = $1 AND event_type = 'attachment.staging_cleanup_requested'`,
      [input.id],
    );
    expect(delayed.rows).toHaveLength(1);
    expect(delayed.rows[0]?.future).toBe(true);
    await database.query(
      "UPDATE outbox_events SET occurred_at = now() - interval '1 second' WHERE aggregate_id = $1",
      [input.id],
    );
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toMatchObject({
      attachmentId: input.id,
    });
    const cancelledAudits = await database.query<{ count: string }>(
      "SELECT count(*) AS count FROM audit_events WHERE resource_id = $1 AND action = 'attachment.cancelled'",
      [input.id],
    );
    expect(Number(cancelledAudits.rows[0]?.count)).toBe(1);
    await expect(repository.countForRequest(entities.requestId)).resolves.toBeGreaterThanOrEqual(0);
  });
});

describe("Attachments feature flag and fake storage", () => {
  it("keeps attachments disabled by default", () => {
    expect(new AttachmentsConfig(new ConfigService({})).enabled).toBe(false);
    expect(new AttachmentsConfig(new ConfigService({ ATTACHMENTS_ENABLED: "true" })).enabled).toBe(
      true,
    );
    for (const value of ["1", "yes", "TRUE", "TRUE-ish", " true "]) {
      expect(new AttachmentsConfig(new ConfigService({ ATTACHMENTS_ENABLED: value })).enabled).toBe(
        false,
      );
    }
  });

  it("deletes only a known quarantine key in the fake adapter", async () => {
    const storage = new FakeObjectStorageAdapter();
    const stagingKey = `quarantine/${randomUUID()}/raw`;
    storage.seed(stagingKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    await storage.deleteKnownStagingObject(stagingKey);
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(true);
    await expect(
      storage.deleteKnownStagingObject(`objects/${randomUUID()}/attempt-1/image.jpg`),
    ).rejects.toBeInstanceOf(InvalidObjectKeyError);
  });

  it("bounds reads before cloning and overwrites deterministic normalized keys", async () => {
    const storage = new FakeObjectStorageAdapter();
    const stagingKey = `quarantine/${randomUUID()}/raw`;
    storage.seed(stagingKey, new Uint8Array(MAX_RAW_BYTES + 1), "image/jpeg");
    await expect(storage.read(stagingKey, { maxBytes: MAX_RAW_BYTES })).rejects.toBeInstanceOf(
      ObjectReadLimitExceededError,
    );

    const objectKey = `objects/${randomUUID()}/attempt-1/image.jpg`;
    await storage.writeNormalized(objectKey, new Uint8Array([1]), "image/jpeg");
    await storage.writeNormalized(objectKey, new Uint8Array([2]), "image/jpeg");
    expect(storage.normalizedWriteCount(objectKey)).toBe(2);
    expect(storage.objectBytes(objectKey)).toEqual(new Uint8Array([2]));
  });
});
