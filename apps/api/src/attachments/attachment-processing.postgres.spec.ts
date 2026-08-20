import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
      firstRepository.claimForProcessing(1, "2026-08-20T12:01:00.000Z", MAX_PROCESSING_ATTEMPTS),
      secondRepository.claimForProcessing(1, "2026-08-20T12:01:00.000Z", MAX_PROCESSING_ATTEMPTS),
    ]);

    expect(claims.flat()).toEqual([
      expect.objectContaining({
        id: attachmentId,
        processingAttemptCount: 1,
        status: "PROCESSING",
      }),
    ]);
  });
});
