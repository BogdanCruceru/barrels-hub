import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseService } from "../database/database.service";
import {
  MAX_NORMALIZED_BYTES,
  MAX_PROCESSING_ATTEMPTS,
  MAX_RAW_BYTES,
} from "./attachment-processing.policy";
import { AttachmentProcessingService, normalizedObjectKey } from "./attachment-processing.service";
import {
  AttachmentsRepository,
  type CreateInitiatedAttachmentInput,
} from "./attachments.repository";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";
import {
  ImageProcessingError,
  ImageProcessorPort,
  type ProcessedImage,
  type ProcessImageInput,
} from "./image-processor.port";
import type { ObjectReadOptions } from "./object-storage.port";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const now = "2026-08-20T10:00:00.000Z";

class StubImageProcessor extends ImageProcessorPort {
  constructor(private readonly handler: (input: ProcessImageInput) => Promise<ProcessedImage>) {
    super();
  }

  process(input: ProcessImageInput): Promise<ProcessedImage> {
    return this.handler(input);
  }
}

class ReadFailureStorage extends FakeObjectStorageAdapter {
  override async read(_objectKey: string, _options: ObjectReadOptions): Promise<Uint8Array> {
    throw new Error("sanitized read failure");
  }
}

class WriteFailureStorage extends FakeObjectStorageAdapter {
  override async writeNormalized(): Promise<void> {
    throw new Error("sanitized write failure");
  }
}

class DelayedAttemptOneStorage extends FakeObjectStorageAdapter {
  private releaseAttemptOne: (() => void) | undefined;
  private signalAttemptOneWrite: (() => void) | undefined;
  readonly attemptOneWriteStarted = new Promise<void>((resolve) => {
    this.signalAttemptOneWrite = resolve;
  });

  continueAttemptOneWrite(): void {
    this.releaseAttemptOne?.();
  }

  override async writeNormalized(
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void> {
    if (objectKey.includes("/attempt-1/")) {
      const gate = new Promise<void>((resolve) => {
        this.releaseAttemptOne = resolve;
      });
      this.signalAttemptOneWrite?.();
      await gate;
    }
    await super.writeNormalized(objectKey, content, contentType);
  }
}

function jpegResult(bytes = new Uint8Array([4, 5, 6])): ProcessedImage {
  return {
    canonicalMediaType: "image/jpeg",
    detectedMediaType: "image/jpeg",
    height: 20,
    normalizedBytes: bytes,
    sizeBytes: bytes.byteLength,
    width: 30,
  };
}

function pngResult(bytes = new Uint8Array([7, 8, 9])): ProcessedImage {
  return {
    canonicalMediaType: "image/png",
    detectedMediaType: "image/png",
    height: 40,
    normalizedBytes: bytes,
    sizeBytes: bytes.byteLength,
    width: 50,
  };
}

describe("AttachmentProcessingService", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-attachment-processing-"));
  const database = new DatabaseService(
    new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir, API_SCHEMA_POLICY: "apply" }),
  );
  const repository = new AttachmentsRepository(database);
  let userId: string;

  beforeAll(async () => {
    await database.onModuleInit();
  }, 60_000);

  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.query("DELETE FROM outbox_events");
    await database.query("DELETE FROM attachments");
    // The v19 Task/cycle references are deferred and must be removed atomically.
    await database.transaction(async transaction => {
      await transaction.query("DELETE FROM tasks");
      await transaction.query("DELETE FROM task_assignment_cycles");
    });
    await database.query("DELETE FROM work_requests");
    await database.query("DELETE FROM users");
    userId = randomUUID();
    await database.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Processor User', $2, 'test-hash', '["STAFF"]'::jsonb, $3::jsonb, $4, $4)`,
      [userId, `processor.${userId}`, JSON.stringify([locationId]), now],
    );
  });

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  async function prepare(storage: FakeObjectStorageAdapter, raw = new Uint8Array([1, 2, 3])) {
    const requestId = randomUUID();
    const id = randomUUID();
    await database.query(
      `INSERT INTO work_requests
         (id, reporter_id, idempotency_key, payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $5)`,
      [requestId, userId, randomUUID(), JSON.stringify({ locationId }), now],
    );
    const input: CreateInitiatedAttachmentInput = {
      createdAt: now,
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: Math.min(raw.byteLength || 1, MAX_RAW_BYTES),
      id,
      idempotencyKey: randomUUID(),
      role: "REPORT",
      stagingObjectKey: `quarantine/${id}/raw`,
      uploadedByUserId: userId,
      workRequestId: requestId,
    };
    await repository.createInitiated(input);
    await repository.markUploaded(id, now, Math.min(raw.byteLength || 1, MAX_RAW_BYTES));
    storage.seed(input.stagingObjectKey, raw, "image/jpeg");
    return input;
  }

  async function prepareBlockageEvidence(storage: FakeObjectStorageAdapter) {
    const requestId = randomUUID();
    const taskId = randomUUID();
    const id = randomUUID();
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
      [
        taskId,
        requestId,
        userId,
        locationId,
        JSON.stringify({ blockedAt: now, status: "BLOCKED" }),
        now,
      ],
    );
    const input: CreateInitiatedAttachmentInput = {
      createdAt: now,
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 3,
      id,
      idempotencyKey: randomUUID(),
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
      stagingObjectKey: `quarantine/${id}/raw`,
      taskId,
      uploadedByUserId: userId,
    };
    await repository.createInitiated(input);
    await repository.markUploaded(id, now, 3);
    storage.seed(input.stagingObjectKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    return input;
  }

  it("normalizes, hashes, finalizes, and cleans up the happy path with attempt keys", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    const output = jpegResult();
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => output),
      () => now,
    );

    await expect(service.processNext()).resolves.toEqual({
      attachmentId: input.id,
      cleanupPending: true,
      outcome: "AVAILABLE",
    });
    const key = `objects/${input.id}/attempt-1/image.jpg`;
    const saved = await repository.findById(input.id);
    expect(saved).toMatchObject({
      detectedMimeType: "image/jpeg",
      height: 20,
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 3,
      objectKey: key,
      sha256: createHash("sha256").update(output.normalizedBytes).digest("hex"),
      status: "AVAILABLE",
      width: 30,
    });
    expect(saved?.sha256).toMatch(/^[a-f0-9]{64}$/);
    await expect(storage.head(key)).resolves.toEqual({ contentType: "image/jpeg", sizeBytes: 3 });
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(false);
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toBeDefined();
    expect(normalizedObjectKey(input.id, 3, "image/png")).toBe(
      `objects/${input.id}/attempt-3/image.png`,
    );
  });

  it("processes BLOCKAGE_EVIDENCE as an ordinary image without purpose branching", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepareBlockageEvidence(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({
      attachmentId: input.id,
      outcome: "AVAILABLE",
    });
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
      status: "AVAILABLE",
    });
  });

  it.each([
    ["INVALID_IMAGE", "invalid image"],
    ["IMAGE_TOO_MANY_PIXELS", "over 20 MP"],
  ] as const)("maps %s to REJECTED with no normalized write (%s)", async (code, _description) => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => {
        throw new ImageProcessingError(code);
      }),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "REJECTED" });
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: code,
      status: "REJECTED",
    });
    expect(storage.normalizedWriteCount(`objects/${input.id}/attempt-1/image.jpg`)).toBe(0);
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(false);
  });

  it("rejects a bounded staging read over 10 MB before invoking the processor", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage, new Uint8Array(MAX_RAW_BYTES + 1));
    const process = vi.fn(async () => jpegResult());
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(process),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "REJECTED" });
    expect(process).not.toHaveBeenCalled();
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: "FILE_TOO_LARGE",
      status: "REJECTED",
    });
  });

  it("rejects a post-finalize staging overwrite when its byte count changed", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage, new Uint8Array([1, 2, 3]));
    storage.seed(input.stagingObjectKey, new Uint8Array([1, 2, 3, 4]), "image/jpeg");
    const process = vi.fn(async () => jpegResult());
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(process),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "REJECTED" });
    expect(process).not.toHaveBeenCalled();
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: "INVALID_IMAGE",
      status: "REJECTED",
    });
  });

  it("rejects normalized output over 10 MB before SHA and Storage write", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult(new Uint8Array(MAX_NORMALIZED_BYTES + 1))),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "REJECTED" });
    expect(storage.normalizedWriteCount(`objects/${input.id}/attempt-1/image.jpg`)).toBe(0);
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: "FILE_TOO_LARGE",
      status: "REJECTED",
    });
  });

  it("retries read infrastructure failures twice and fails the third attempt", async () => {
    const storage = new ReadFailureStorage();
    const input = await prepare(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "RETRY_SCHEDULED" });
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '31 seconds' WHERE id = $1",
      [input.id],
    );
    await expect(service.processNext()).resolves.toMatchObject({ outcome: "RETRY_SCHEDULED" });
    await database.query(
      "UPDATE attachments SET updated_at = now() - interval '121 seconds' WHERE id = $1",
      [input.id],
    );
    await expect(service.processNext()).resolves.toMatchObject({ outcome: "FAILED" });
    await expect(service.processNext()).resolves.toEqual({ outcome: "IDLE" });
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      processingAttemptCount: MAX_PROCESSING_ATTEMPTS,
      status: "FAILED",
    });
    await expect(storage.head(input.stagingObjectKey)).resolves.not.toBeNull();
  });

  it("keeps staging and limits retries when normalized Storage write fails", async () => {
    const storage = new WriteFailureStorage();
    const input = await prepare(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => pngResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "RETRY_SCHEDULED" });
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      failureCode: "NORMALIZED_WRITE_FAILED",
      status: "UPLOADED",
    });
    await expect(storage.head(input.stagingObjectKey)).resolves.not.toBeNull();
  });

  it("recovers markAvailable errors before and after commit without corrupting retry state", async () => {
    const beforeStorage = new FakeObjectStorageAdapter();
    const beforeInput = await prepare(beforeStorage);
    vi.spyOn(repository, "markAvailable").mockRejectedValueOnce(new Error("before commit"));
    const beforeService = new AttachmentProcessingService(
      repository,
      beforeStorage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );
    await expect(beforeService.processNext()).resolves.toMatchObject({
      outcome: "RETRY_SCHEDULED",
    });
    await expect(repository.findById(beforeInput.id)).resolves.toMatchObject({
      failureCode: "AVAILABLE_TRANSITION_FAILED",
      status: "UPLOADED",
    });
    await expect(beforeStorage.head(beforeInput.stagingObjectKey)).resolves.not.toBeNull();

    await database.query("UPDATE attachments SET status = 'CANCELLED' WHERE id = $1", [
      beforeInput.id,
    ]);
    const afterStorage = new FakeObjectStorageAdapter();
    const afterInput = await prepare(afterStorage);
    const original = repository.markAvailable.bind(repository);
    vi.spyOn(repository, "markAvailable").mockImplementationOnce(async (id, attempt, result) => {
      await original(id, attempt, result);
      throw new Error("response lost after commit");
    });
    const afterService = new AttachmentProcessingService(
      repository,
      afterStorage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );
    await expect(afterService.processNext()).resolves.toMatchObject({ outcome: "AVAILABLE" });
    await expect(repository.findById(afterInput.id)).resolves.toMatchObject({
      failureCode: undefined,
      status: "AVAILABLE",
    });
  });

  it("detects an incompatible existing AVAILABLE row and never overwrites it", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    const original = repository.markAvailable.bind(repository);
    vi.spyOn(repository, "markAvailable").mockImplementationOnce(async (id, attempt, result) => {
      await original(id, attempt, {
        ...result,
        normalizedMimeType: "image/png",
        objectKey: `objects/${id}/attempt-${attempt}/image.png`,
      });
      throw new Error("ambiguous incompatible commit");
    });
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toEqual({
      attachmentId: input.id,
      outcome: "INVARIANT_CONFLICT",
    });
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      normalizedMimeType: "image/png",
      objectKey: `objects/${input.id}/attempt-1/image.png`,
      status: "AVAILABLE",
    });
  });

  it("leaves an ambiguous transition unresolved when the DB reread also fails", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    vi.spyOn(repository, "markAvailable").mockRejectedValueOnce(new Error("ambiguous commit"));
    vi.spyOn(repository, "findById").mockRejectedValueOnce(new Error("reread unavailable"));
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toEqual({
      attachmentId: input.id,
      outcome: "TRANSITION_UNRESOLVED",
    });
    await expect(storage.head(input.stagingObjectKey)).resolves.not.toBeNull();
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(false);
  });

  it("leaves cleanup publication exclusively to the cleanup worker", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );

    await expect(service.processNext()).resolves.toEqual({
      attachmentId: input.id,
      cleanupPending: true,
      outcome: "AVAILABLE",
    });
    await expect(repository.findById(input.id)).resolves.toMatchObject({ status: "AVAILABLE" });
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toBeDefined();
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(false);
  });

  it("preserves staging when the REJECTED transition fails before commit", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    vi.spyOn(repository, "markRejected").mockRejectedValueOnce(new Error("before commit"));
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => {
        throw new ImageProcessingError("INVALID_IMAGE");
      }),
      () => now,
    );

    await expect(service.processNext()).resolves.toMatchObject({ outcome: "RETRY_SCHEDULED" });
    await expect(repository.findById(input.id)).resolves.toMatchObject({ status: "UPLOADED" });
    await expect(storage.head(input.stagingObjectKey)).resolves.not.toBeNull();
  });

  it("recognizes REJECTED, retry, and FAILED transitions reported as errors after commit", async () => {
    const rejectedStorage = new FakeObjectStorageAdapter();
    const rejectedInput = await prepare(rejectedStorage);
    const originalRejected = repository.markRejected.bind(repository);
    vi.spyOn(repository, "markRejected").mockImplementationOnce(
      async (id, attempt, code, rejectedAt) => {
        await originalRejected(id, attempt, code, rejectedAt);
        throw new Error("rejected response lost after commit");
      },
    );
    const rejectedService = new AttachmentProcessingService(
      repository,
      rejectedStorage,
      new StubImageProcessor(async () => {
        throw new ImageProcessingError("INVALID_IMAGE");
      }),
      () => now,
    );
    await expect(rejectedService.processNext()).resolves.toMatchObject({ outcome: "REJECTED" });
    await expect(repository.findById(rejectedInput.id)).resolves.toMatchObject({
      failureCode: "INVALID_IMAGE",
      status: "REJECTED",
    });

    const retryStorage = new ReadFailureStorage();
    const retryInput = await prepare(retryStorage);
    const originalRetry = repository.releaseForRetry.bind(repository);
    vi.spyOn(repository, "releaseForRetry").mockImplementationOnce(
      async (id, attempt, code, maxAttempts) => {
        await originalRetry(id, attempt, code, maxAttempts);
        throw new Error("retry response lost after commit");
      },
    );
    const retryService = new AttachmentProcessingService(
      repository,
      retryStorage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );
    await expect(retryService.processNext()).resolves.toMatchObject({
      outcome: "RETRY_SCHEDULED",
    });
    await expect(repository.findById(retryInput.id)).resolves.toMatchObject({
      failureCode: "STAGING_READ_FAILED",
      status: "UPLOADED",
    });

    await database.query("UPDATE attachments SET status = 'CANCELLED' WHERE id = $1", [
      retryInput.id,
    ]);
    const failedStorage = new ReadFailureStorage();
    const failedInput = await prepare(failedStorage);
    await database.query("UPDATE attachments SET processing_attempt_count = $2 WHERE id = $1", [
      failedInput.id,
      MAX_PROCESSING_ATTEMPTS - 1,
    ]);
    const originalFailed = repository.markFailed.bind(repository);
    vi.spyOn(repository, "markFailed").mockImplementationOnce(async (id, attempt, code) => {
      await originalFailed(id, attempt, code);
      throw new Error("failed response lost after commit");
    });
    const failedService = new AttachmentProcessingService(
      repository,
      failedStorage,
      new StubImageProcessor(async () => jpegResult()),
      () => now,
    );
    await expect(failedService.processNext()).resolves.toMatchObject({ outcome: "FAILED" });
    await expect(repository.findById(failedInput.id)).resolves.toMatchObject({
      failureCode: "STAGING_READ_FAILED",
      processingAttemptCount: MAX_PROCESSING_ATTEMPTS,
      status: "FAILED",
    });
  });

  it("allows only one concurrent processNext call per service instance", async () => {
    const storage = new FakeObjectStorageAdapter();
    await prepare(storage);
    let release: (() => void) | undefined;
    let entered: (() => void) | undefined;
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => {
        entered?.();
        await gate;
        return jpegResult();
      }),
      () => now,
    );

    const first = service.processNext();
    await enteredPromise;
    await expect(service.processNext()).resolves.toEqual({ outcome: "ALREADY_RUNNING" });
    release?.();
    await expect(first).resolves.toMatchObject({ outcome: "AVAILABLE" });
  });

  it("prevents a delayed stale writer from changing the winning attempt bytes", async () => {
    const storage = new DelayedAttemptOneStorage();
    const input = await prepare(storage);
    const attemptOneBytes = new Uint8Array([1, 1, 1]);
    const attemptTwoBytes = new Uint8Array([2, 2, 2]);
    const firstService = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult(attemptOneBytes)),
      () => now,
    );
    const secondService = new AttachmentProcessingService(
      repository,
      storage,
      new StubImageProcessor(async () => jpegResult(attemptTwoBytes)),
      () => now,
    );

    const delayedAttemptOne = firstService.processNext();
    await storage.attemptOneWriteStarted;
    await database.query(
      `UPDATE attachments
       SET processing_started_at = now() - interval '16 minutes'
       WHERE id = $1`,
      [input.id],
    );
    await expect(
      repository.recoverStaleProcessing(15 * 60, MAX_PROCESSING_ATTEMPTS),
    ).resolves.toEqual({ failed: 0, released: 1 });
    await database.query(
      `UPDATE attachments SET updated_at = now() - interval '31 seconds' WHERE id = $1`,
      [input.id],
    );
    await expect(secondService.processNext()).resolves.toMatchObject({ outcome: "AVAILABLE" });
    const attemptTwoKey = `objects/${input.id}/attempt-2/image.jpg`;
    expect(storage.objectBytes(attemptTwoKey)).toEqual(attemptTwoBytes);

    storage.continueAttemptOneWrite();
    await expect(delayedAttemptOne).resolves.toMatchObject({ outcome: "INVARIANT_CONFLICT" });

    const attemptOneKey = `objects/${input.id}/attempt-1/image.jpg`;
    expect(storage.objectBytes(attemptOneKey)).toEqual(attemptOneBytes);
    expect(storage.objectBytes(attemptTwoKey)).toEqual(attemptTwoBytes);
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      objectKey: attemptTwoKey,
      processingAttemptCount: 2,
      status: "AVAILABLE",
    });
  });
});
