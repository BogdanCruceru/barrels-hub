import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DatabaseService } from "../database/database.service";
import { MAX_PROCESSING_ATTEMPTS } from "./attachment-processing.policy";
import { AttachmentsRepository } from "./attachments.repository";

const databaseUrl = process.env.BH103_POSTGRES_URL;
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

describe.skipIf(!databaseUrl)("Attachment processing PostgreSQL concurrency", () => {
  const firstDatabase = new DatabaseService(
    new ConfigService({ DATABASE_URL: databaseUrl, DATA_STORE: "postgres" }),
  );
  const secondDatabase = new DatabaseService(
    new ConfigService({ DATABASE_URL: databaseUrl, DATA_STORE: "postgres" }),
  );
  const firstRepository = new AttachmentsRepository(firstDatabase);
  const secondRepository = new AttachmentsRepository(secondDatabase);
  let attachmentId: string;

  beforeAll(async () => {
    const bootstrapPool = new Pool({ connectionString: databaseUrl });
    try {
      await bootstrapPool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            CREATE ROLE anon NOLOGIN;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            CREATE ROLE authenticated NOLOGIN;
          END IF;
        END
        $$;
      `);
    } finally {
      await bootstrapPool.end();
    }
    await firstDatabase.onModuleInit();
    await secondDatabase.onModuleInit();
    const userId = randomUUID();
    const requestId = randomUUID();
    attachmentId = randomUUID();
    const now = "2026-08-20T12:00:00.000Z";
    await firstDatabase.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Postgres Claim User', $2, 'test-hash', '["STAFF"]'::jsonb,
               $3::jsonb, $4, $4)`,
      [userId, `postgres.claim.${userId}`, JSON.stringify([locationId]), now],
    );
    await firstDatabase.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
      [requestId, userId, randomUUID(), JSON.stringify({ locationId }), now],
    );
    await firstRepository.createInitiated({
      createdAt: now,
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      id: attachmentId,
      idempotencyKey: randomUUID(),
      role: "REPORT",
      stagingObjectKey: `quarantine/${attachmentId}/raw`,
      uploadedByUserId: userId,
      workRequestId: requestId,
    });
    await firstRepository.markUploaded(attachmentId, now, 3, "image/jpeg");
  }, 60_000);

  afterAll(async () => {
    await Promise.all([
      firstDatabase.onApplicationShutdown(),
      secondDatabase.onApplicationShutdown(),
    ]);
  });

  it("claims one attachment exactly once across two database connections", async () => {
    const claims = await Promise.all([
      firstRepository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS),
      secondRepository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS),
    ]);

    expect(claims.flat()).toEqual([
      expect.objectContaining({
        id: attachmentId,
        processingAttemptCount: 1,
        status: "PROCESSING",
      }),
    ]);
  });

  it("locks one cleanup event across two instances and publishes it exactly once", async () => {
    const userId = randomUUID();
    const requestId = randomUUID();
    const cleanupAttachmentId = randomUUID();
    const now = "2026-08-20T12:10:00.000Z";
    await firstDatabase.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Postgres Cleanup User', $2, 'test-hash', '["STAFF"]'::jsonb,
               $3::jsonb, $4, $4)`,
      [userId, `postgres.cleanup.${userId}`, JSON.stringify([locationId]), now],
    );
    await firstDatabase.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
      [requestId, userId, randomUUID(), JSON.stringify({ locationId }), now],
    );
    await firstRepository.createInitiated({
      createdAt: now,
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      id: cleanupAttachmentId,
      idempotencyKey: randomUUID(),
      role: "REPORT",
      stagingObjectKey: `quarantine/${cleanupAttachmentId}/raw`,
      uploadedByUserId: userId,
      workRequestId: requestId,
    });
    await firstRepository.markUploaded(cleanupAttachmentId, now, 3, "image/jpeg");
    const [claim] = await firstRepository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS);
    expect(claim?.id).toBe(cleanupAttachmentId);
    await firstRepository.markAvailable(cleanupAttachmentId, 1, {
      availableAt: now,
      detectedMimeType: "image/jpeg",
      height: 1,
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 3,
      objectKey: `objects/${cleanupAttachmentId}/attempt-1/image.jpg`,
      sha256: "a".repeat(64),
      width: 1,
    });

    let releaseDelete: (() => void) | undefined;
    let signalDelete: (() => void) | undefined;
    const deleteEntered = new Promise<void>((resolve) => {
      signalDelete = resolve;
    });
    const deleteGate = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const firstDelete = vi.fn(async () => {
      signalDelete?.();
      await deleteGate;
    });
    const secondDelete = vi.fn(async () => undefined);

    const firstCleanup = firstRepository.processNextStagingCleanup(firstDelete);
    await deleteEntered;
    await expect(secondRepository.processNextStagingCleanup(secondDelete)).resolves.toBe(false);
    expect(secondDelete).not.toHaveBeenCalled();
    releaseDelete?.();
    await expect(firstCleanup).resolves.toBe(true);
    expect(firstDelete).toHaveBeenCalledTimes(1);

    const events = await firstDatabase.query<{ count: string; published: string }>(
      `SELECT count(*) AS count, count(published_at) AS published
       FROM outbox_events
       WHERE aggregate_id = $1 AND event_type = 'attachment.staging_cleanup_requested'`,
      [cleanupAttachmentId],
    );
    expect(events.rows[0]).toMatchObject({ count: "1", published: "1" });
  });
});
