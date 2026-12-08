import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DatabaseService } from "../database/database.service";
import { MAX_PROCESSING_ATTEMPTS } from "./attachment-processing.policy";
import { AttachmentStagingCleanupService } from "./attachment-staging-cleanup.service";
import {
  ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE,
  AttachmentsRepository,
} from "./attachments.repository";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

class DeleteFailureStorage extends FakeObjectStorageAdapter {
  override async deleteKnownStagingObject(): Promise<void> {
    throw new Error("sanitized delete failure");
  }
}

describe("AttachmentStagingCleanupService", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-attachment-cleanup-"));
  const database = new DatabaseService(
    new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir, API_SCHEMA_POLICY: "apply" }),
  );
  const repository = new AttachmentsRepository(database);
  let userId: string;

  beforeAll(async () => {
    await database.onModuleInit();
  }, 60_000);

  beforeEach(async () => {
    await database.query("DELETE FROM outbox_events");
    await database.query("DELETE FROM attachments");
    await database.query("DELETE FROM tasks");
    await database.query("DELETE FROM work_requests");
    await database.query("DELETE FROM users");
    userId = randomUUID();
    await database.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Cleanup User', $2, 'test-hash', '["STAFF"]'::jsonb, $3::jsonb, now(), now())`,
      [userId, `cleanup.${userId}`, JSON.stringify([locationId])],
    );
  });

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  async function createAvailableAttachment(storage: FakeObjectStorageAdapter): Promise<{
    attachmentId: string;
    stagingKey: string;
  }> {
    const requestId = randomUUID();
    const attachmentId = randomUUID();
    const stagingKey = `quarantine/${attachmentId}/raw`;
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, now(), now())`,
      [requestId, userId, randomUUID(), JSON.stringify({ locationId })],
    );
    await repository.createInitiated({
      createdAt: new Date().toISOString(),
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      id: attachmentId,
      idempotencyKey: randomUUID(),
      role: "REPORT",
      stagingObjectKey: stagingKey,
      uploadedByUserId: userId,
      workRequestId: requestId,
    });
    await repository.markUploaded(attachmentId, new Date().toISOString(), 3);
    const [claim] = await repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(claim?.id).toBe(attachmentId);
    await repository.markAvailable(attachmentId, 1, {
      availableAt: new Date().toISOString(),
      detectedMimeType: "image/jpeg",
      height: 1,
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 3,
      objectKey: `objects/${attachmentId}/attempt-1/image.jpg`,
      sha256: "a".repeat(64),
      width: 1,
    });
    storage.seed(stagingKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    return { attachmentId, stagingKey };
  }

  async function publishedAt(attachmentId: string): Promise<string | null | undefined> {
    const result = await database.query<{ published_at: string | null }>(
      `SELECT published_at FROM outbox_events
       WHERE aggregate_id = $1 AND event_type = $2`,
      [attachmentId, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
    );
    return result.rows[0]?.published_at;
  }

  it("publishes after deleting the exact server-derived staging key", async () => {
    const storage = new FakeObjectStorageAdapter();
    const { attachmentId, stagingKey } = await createAvailableAttachment(storage);
    await database.query(
      `UPDATE outbox_events SET payload = '{"stagingObjectKey":"quarantine/evil/raw"}'::jsonb
       WHERE aggregate_id = $1 AND event_type = $2`,
      [attachmentId, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
    );
    const service = new AttachmentStagingCleanupService(repository, storage);

    await expect(service.processNext()).resolves.toBe("COMPLETED");
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(true);
    expect(await publishedAt(attachmentId)).not.toBeNull();
    await expect(service.processNext()).resolves.toBe("IDLE");
  });

  it("treats an already absent staging object as successful cleanup", async () => {
    const storage = new FakeObjectStorageAdapter();
    const { attachmentId, stagingKey } = await createAvailableAttachment(storage);
    await storage.deleteKnownStagingObject(stagingKey);
    const service = new AttachmentStagingCleanupService(repository, storage);

    await expect(service.processNext()).resolves.toBe("COMPLETED");
    expect(await publishedAt(attachmentId)).not.toBeNull();
  });

  it("rolls back publication when Storage delete fails", async () => {
    const storage = new DeleteFailureStorage();
    const { attachmentId } = await createAvailableAttachment(storage);
    const service = new AttachmentStagingCleanupService(repository, storage);

    await expect(service.processNext()).rejects.toThrow("sanitized delete failure");
    expect(await publishedAt(attachmentId)).toBeNull();
  });

  it("retries idempotently when delete happened before the transaction rolled back", async () => {
    const storage = new FakeObjectStorageAdapter();
    const { attachmentId, stagingKey } = await createAvailableAttachment(storage);

    await expect(
      repository.processNextStagingCleanup(async (objectKey) => {
        await storage.deleteKnownStagingObject(objectKey);
        throw new Error("simulated crash before publish");
      }),
    ).rejects.toThrow("simulated crash before publish");
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(true);
    expect(await publishedAt(attachmentId)).toBeNull();

    const service = new AttachmentStagingCleanupService(repository, storage);
    await expect(service.processNext()).resolves.toBe("COMPLETED");
    expect(await publishedAt(attachmentId)).not.toBeNull();
  });

  it("persists cancelled cleanup delay across service restart and deletes idempotently after expiry", async () => {
    const storage = new FakeObjectStorageAdapter();
    const requestId = randomUUID();
    const attachmentId = randomUUID();
    const stagingKey = `quarantine/${attachmentId}/raw`;
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, now(), now())`,
      [requestId, userId, randomUUID(), JSON.stringify({ locationId })],
    );
    await repository.createInitiated({
      createdAt: new Date().toISOString(),
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      id: attachmentId,
      idempotencyKey: randomUUID(),
      role: "REPORT",
      stagingObjectKey: stagingKey,
      uploadedByUserId: userId,
      workRequestId: requestId,
    });
    storage.seed(stagingKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    await repository.cancel(attachmentId, new Date().toISOString(), userId);

    await expect(
      new AttachmentStagingCleanupService(repository, storage).processNext(),
    ).resolves.toBe("IDLE");
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(false);

    await database.query(
      `UPDATE outbox_events SET occurred_at = now() - interval '1 second'
       WHERE aggregate_id = $1 AND event_type = $2`,
      [attachmentId, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
    );
    const restartedRepository = new AttachmentsRepository(database);
    const restartedService = new AttachmentStagingCleanupService(restartedRepository, storage);
    await expect(restartedService.processNext()).resolves.toBe("COMPLETED");
    expect(storage.wasStagingObjectDeleted(stagingKey)).toBe(true);
    await expect(restartedService.processNext()).resolves.toBe("IDLE");
    expect(await publishedAt(attachmentId)).not.toBeNull();
  });
});
