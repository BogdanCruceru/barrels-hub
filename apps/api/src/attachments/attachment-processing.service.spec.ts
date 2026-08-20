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

class DeleteFailureStorage extends FakeObjectStorageAdapter {
  failDelete = true;

  override async deleteKnownStagingObject(objectKey: string): Promise<void> {
    if (this.failDelete) throw new Error("sanitized delete failure");
    await super.deleteKnownStagingObject(objectKey);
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
    new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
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
    await database.query("DELETE FROM tasks");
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
    await repository.markUploaded(
      id,
      now,
      Math.min(raw.byteLength || 1, MAX_RAW_BYTES),
      "image/jpeg",
    );
    storage.seed(input.stagingObjectKey, raw, "image/jpeg");
    return input;
  }

  it("normalizes, hashes, finalizes, and cleans up the happy path with deterministic keys", async () => {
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
      cleanupPending: false,
      outcome: "AVAILABLE",
    });
    const key = `objects/${input.id}/image.jpg`;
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
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(true);
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toBeUndefined();
    expect(normalizedObjectKey(input.id, "image/png")).toBe(`objects/${input.id}/image.png`);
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
    expect(storage.normalizedWriteCount(`objects/${input.id}/image.jpg`)).toBe(0);
    expect(storage.wasStagingObjectDeleted(input.stagingObjectKey)).toBe(true);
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
    expect(storage.normalizedWriteCount(`objects/${input.id}/image.jpg`)).toBe(0);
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
    await expect(service.processNext()).resolves.toMatchObject({ outcome: "RETRY_SCHEDULED" });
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
        objectKey: `objects/${id}/image.png`,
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
      objectKey: `objects/${input.id}/image.png`,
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

  it("keeps terminal state and a durable cleanup request when delete fails, then retries safely", async () => {
    const storage = new DeleteFailureStorage();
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
    storage.failDelete = false;
    await expect(service.cleanupNextPending()).resolves.toBe(true);
    await expect(service.cleanupNextPending()).resolves.toBe(false);
    await expect(repository.findPendingStagingCleanup(input.id)).resolves.toBeUndefined();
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
      async (id, attempt, code, transitionAt, maxAttempts) => {
        await originalRetry(id, attempt, code, transitionAt, maxAttempts);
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
    vi.spyOn(repository, "markFailed").mockImplementationOnce(
      async (id, attempt, code, transitionAt) => {
        await originalFailed(id, attempt, code, transitionAt);
        throw new Error("failed response lost after commit");
      },
    );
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

  it("uses one claim across two orchestrators and overwrites the same key on retry", async () => {
    const storage = new FakeObjectStorageAdapter();
    const input = await prepare(storage);
    vi.spyOn(repository, "markAvailable").mockRejectedValueOnce(new Error("before commit"));
    const processor = new StubImageProcessor(async () => jpegResult());
    const firstService = new AttachmentProcessingService(repository, storage, processor, () => now);
    const secondService = new AttachmentProcessingService(
      repository,
      storage,
      processor,
      () => now,
    );

    await expect(firstService.processNext()).resolves.toMatchObject({
      outcome: "RETRY_SCHEDULED",
    });
    await expect(secondService.processNext()).resolves.toMatchObject({ outcome: "AVAILABLE" });
    const key = `objects/${input.id}/image.jpg`;
    expect(storage.normalizedWriteCount(key)).toBe(2);
    await expect(repository.findById(input.id)).resolves.toMatchObject({
      processingAttemptCount: 2,
      status: "AVAILABLE",
    });
  });
});
