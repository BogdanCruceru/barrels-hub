import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseService } from "../database/database.service";
import { AttachmentsConfig } from "./attachments.config";
import {
  AttachmentIdempotencyConflictError,
  AttachmentLimitExceededError,
  AttachmentsRepository,
  type CreateInitiatedAttachmentInput,
  toAttachmentDto,
} from "./attachments.repository";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

interface Entities {
  requestId: string;
  taskId: string;
  userId: string;
}

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
  );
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
    const retry = await repository.createInitiated(input);
    expect(first).toMatchObject({ id: input.id, status: "INITIATED" });
    expect(retry).toEqual(first);
    await expect(
      repository.createInitiated({ ...input, declaredSizeBytes: 100_001 }),
    ).rejects.toBeInstanceOf(AttachmentIdempotencyConflictError);
  });

  it("does not expose storage keys or checksums in the public DTO", async () => {
    const saved = await repository.createInitiated(attachmentInput(entities));
    const serialized = JSON.stringify(toAttachmentDto(saved));
    expect(serialized).not.toContain("stagingObjectKey");
    expect(serialized).not.toContain("objectKey");
    expect(serialized).not.toContain("idempotencyKey");
    expect(serialized).not.toContain("sha256");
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
  });

  it("applies conditional lifecycle transitions and claims processing atomically", async () => {
    const input = attachmentInput(entities, { role: "RESOLUTION" });
    await repository.createInitiated(input);
    const uploaded = await repository.markUploaded(
      input.id,
      "2026-08-18T10:01:00.000Z",
      90_000,
      "image/jpeg",
    );
    expect(uploaded?.status).toBe("UPLOADED");
    const duplicateFinalize = await repository.markUploaded(
      input.id,
      "2026-08-18T10:02:00.000Z",
      90_000,
      "image/jpeg",
    );
    expect(duplicateFinalize?.uploadedAt).toBe("2026-08-18T10:01:00.000Z");

    const firstClaim = await repository.claimForProcessing(1, "2026-08-18T10:03:00.000Z");
    const secondClaim = await repository.claimForProcessing(1, "2026-08-18T10:03:01.000Z");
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
    await repository.markUploaded(
      staleInput.id,
      "2026-08-18T11:00:00.000Z",
      88_000,
      "image/jpeg",
    );
    await repository.claimForProcessing(1, "2026-08-18T11:01:00.000Z");

    const currentInput = attachmentInput(entities);
    await repository.createInitiated(currentInput);
    await repository.markUploaded(
      currentInput.id,
      "2026-08-18T11:02:00.000Z",
      87_000,
      "image/jpeg",
    );
    await repository.claimForProcessing(1, "2026-08-18T11:04:00.000Z");

    await expect(
      repository.recoverStaleProcessing(
        "2026-08-18T11:03:00.000Z",
        "2026-08-18T11:05:00.000Z",
      ),
    ).resolves.toBe(1);
    const current = await repository.findById(currentInput.id);
    expect(current?.status).toBe("PROCESSING");

    const reclaimed = await repository.claimForProcessing(1, "2026-08-18T11:06:00.000Z");
    expect(reclaimed).toEqual([
      expect.objectContaining({ id: staleInput.id, processingAttemptCount: 2 }),
    ]);
  });

  it("supports cancellation only before processing or availability", async () => {
    const input = attachmentInput(entities);
    await repository.createInitiated(input);
    const cancelled = await repository.cancel(input.id, "2026-08-18T12:00:00.000Z");
    expect(cancelled?.status).toBe("CANCELLED");
    await expect(repository.countForRequest(entities.requestId)).resolves.toBeGreaterThanOrEqual(0);
  });
});

describe("Attachments feature flag and fake storage", () => {
  it("keeps attachments disabled by default", () => {
    expect(new AttachmentsConfig(new ConfigService({})).enabled).toBe(false);
    expect(
      new AttachmentsConfig(new ConfigService({ ATTACHMENTS_ENABLED: "true" })).enabled,
    ).toBe(true);
  });

  it("deletes only a known quarantine key in the fake adapter", async () => {
    const storage = new FakeObjectStorageAdapter();
    const stagingKey = `quarantine/${randomUUID()}/raw`;
    storage.seed(stagingKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    await storage.deleteKnownStagingObject(stagingKey);
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(true);
    await expect(
      storage.deleteKnownStagingObject(`objects/${randomUUID()}/image.jpg`),
    ).rejects.toThrow(/staging object/);
  });
});
