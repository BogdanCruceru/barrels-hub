import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { HttpException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { normalizedObjectKey } from "./attachment-object-keys";
import type { AttachmentRuntime } from "./attachment-runtime.provider";
import { AttachmentsRepository } from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";

const postgresAdminUrl = process.env.BH103_V9_POSTGRES_URL;
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const firstBlockedAt = "2026-08-23T10:00:00.000Z";
const secondBlockedAt = "2026-08-23T11:00:00.000Z";

function databaseUrl(databaseName: string): string {
  if (!postgresAdminUrl) throw new Error("BH103_V9_POSTGRES_URL is required.");
  const url = new URL(postgresAdminUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function createDatabaseUrl(): Promise<string> {
  if (!postgresAdminUrl) throw new Error("BH103_V9_POSTGRES_URL is required.");
  const databaseName = `bh103_v9_backend_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: postgresAdminUrl });
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }
  return databaseUrl(databaseName);
}

function httpCode(error: unknown): number | undefined {
  return error instanceof HttpException ? error.getStatus() : undefined;
}

describe.skipIf(!postgresAdminUrl)("Attachments v9 PostgreSQL backend", () => {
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
    database = new DatabaseService(
      new ConfigService({ DATABASE_URL: await createDatabaseUrl(), DATA_STORE: "postgres" }),
    );
    await database.onModuleInit();
    const ledger = await database.query<{ version: number }>(
      "SELECT version FROM schema_migrations ORDER BY version",
    );
    expect(ledger.rows.map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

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
    await database?.onApplicationShutdown();
  });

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

  it("keeps source REPORT read narrow and REPORT upload reporter-only", async () => {
    const report = await service.initiateForRequest(
      request.id,
      { declaredSizeBytes: 3, idempotencyKey: "source-report" },
      reporter,
    );
    await expect(service.listSourceReportForTask(task.id, assignee)).resolves.toEqual([
      expect.objectContaining({ id: report.attachment.id, role: "REPORT" }),
    ]);
    await expect(
      service.initiateForRequest(
        request.id,
        { declaredSizeBytes: 3, idempotencyKey: "assignee-report-upload" },
        assignee,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);

    const manager: AuthPrincipal = {
      ...assignee,
      roles: ["LOCATION_MANAGER"],
      userId: otherUserId,
    };
    await expect(service.listSourceReportForTask(task.id, manager)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 404,
    );
    await expect(
      service.listSourceReportForTask(task.id, { ...assignee, locationIds: [otherLocationId] }),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);

    await repository.markUploaded(report.attachment.id, firstBlockedAt, 3);
    const [claim] = await repository.claimForProcessing(1, 3);
    expect(claim?.id).toBe(report.attachment.id);
    if (!claim) return;
    const objectKey = normalizedObjectKey(
      report.attachment.id,
      claim.processingAttemptCount,
      "image/jpeg",
    );
    await storage.writeNormalized(objectKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    await repository.markAvailable(report.attachment.id, claim.processingAttemptCount, {
      availableAt: firstBlockedAt,
      detectedMimeType: "image/jpeg",
      height: 1,
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 3,
      objectKey,
      sha256: "a".repeat(64),
      width: 1,
    });
    await expect(
      service.createSourceReportDownload(task.id, report.attachment.id, assignee),
    ).resolves.toMatchObject({ expiresInSeconds: 60 });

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
    expect(await repository.countForTask(task.id)).toBe(2);
    expect(await repository.countForRequest(request.id)).toBe(1);
  });
});
