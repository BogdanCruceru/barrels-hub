import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import type { AttachmentRuntime } from "./attachment-runtime.provider";
import type {
  AttachmentRecord,
  AttachmentsRepository,
  CreateInitiatedAttachmentInput,
} from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";
import type { ObjectStoragePort } from "./object-storage.port";

const userId = "10000000-0000-4000-8000-000000000001";
const otherUserId = "10000000-0000-4000-8000-000000000002";
const requestId = "20000000-0000-4000-8000-000000000001";
const taskId = "30000000-0000-4000-8000-000000000001";
const attachmentId = "40000000-0000-4000-8000-000000000001";
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const now = "2026-08-22T10:00:00.000Z";

const principal: AuthPrincipal = {
  displayName: "Staff",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId,
};

function request(overrides: Partial<WorkRequestDto> = {}): WorkRequestDto {
  return {
    code: "REQ-1",
    createdAt: now,
    description: "Request",
    id: requestId,
    kind: "PROBLEM_REPORT",
    locationId,
    reporterId: userId,
    status: "IN_PROGRESS",
    title: "Request",
    updatedAt: now,
    ...overrides,
  };
}

function task(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    assigneeId: userId,
    assigneeName: "Staff",
    code: "TASK-1",
    createdAt: now,
    description: "Task",
    id: taskId,
    locationId,
    sourceRequestCode: "REQ-1",
    sourceRequestId: requestId,
    status: "IN_PROGRESS",
    title: "Task",
    updatedAt: now,
    ...overrides,
  };
}

function attachment(overrides: Partial<AttachmentRecord> = {}): AttachmentRecord {
  return {
    createdAt: now,
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 123,
    id: attachmentId,
    idempotencyKey: "mobile-1",
    processingAttemptCount: 0,
    role: "REPORT",
    stagingObjectKey: `quarantine/${attachmentId}/raw`,
    status: "INITIATED",
    updatedAt: now,
    uploadedByUserId: userId,
    workRequestId: requestId,
    ...overrides,
  };
}

function httpCode(error: unknown): number | undefined {
  return error instanceof HttpException ? error.getStatus() : undefined;
}

describe("AttachmentsService", () => {
  type MockFunction = ReturnType<typeof vi.fn>;
  interface RepositoryMocks {
    cancel: MockFunction;
    createInitiated: MockFunction;
    findById: MockFunction;
    listForRequest: MockFunction;
    listForTask: MockFunction;
    markUploaded: MockFunction;
  }
  interface StorageMocks {
    createSignedDownload: MockFunction;
    createSignedUpload: MockFunction;
    deleteKnownStagingObject: MockFunction;
    head: MockFunction;
    read: MockFunction;
    writeNormalized: MockFunction;
  }
  interface WorkRequestMocks {
    findById: MockFunction;
    findTaskById: MockFunction;
  }

  let audit: { record: ReturnType<typeof vi.fn> };
  let repository: RepositoryMocks;
  let storage: StorageMocks;
  let workRequests: WorkRequestMocks;

  beforeEach(() => {
    audit = { record: vi.fn().mockResolvedValue(undefined) };
    repository = {
      cancel: vi.fn(),
      createInitiated: vi.fn(),
      findById: vi.fn(),
      listForRequest: vi.fn(),
      listForTask: vi.fn(),
      markUploaded: vi.fn(),
    };
    storage = {
      createSignedDownload: vi.fn(),
      createSignedUpload: vi.fn(),
      deleteKnownStagingObject: vi.fn(),
      head: vi.fn(),
      read: vi.fn(),
      writeNormalized: vi.fn(),
    };
    workRequests = {
      findById: vi.fn(),
      findTaskById: vi.fn(),
    };
  });

  function service(runtime: AttachmentRuntime): AttachmentsService {
    return new AttachmentsService(
      audit as unknown as AuditService,
      new AuthorizationService(),
      runtime,
      repository as unknown as AttachmentsRepository,
      workRequests as unknown as WorkRequestsRepository,
    );
  }

  function enabledRuntime(): AttachmentRuntime {
    return {
      cleanupService: {} as never,
      enabled: true,
      processingService: {} as never,
      storage: storage as unknown as ObjectStoragePort,
    };
  }

  it("returns 503 before repository, Storage, audit, or worker interaction when disabled", async () => {
    const attachments = service({ enabled: false });
    await expect(attachments.initiateForRequest(requestId, {}, principal)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 503,
    );
    expect(repository.createInitiated).not.toHaveBeenCalled();
    expect(storage.createSignedUpload).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("initiates under locked target authorization and renews a signed PUT for the same row", async () => {
    const persisted = attachment();
    repository.createInitiated.mockImplementation(async (input: CreateInitiatedAttachmentInput) => {
      input.authorizeTarget?.({ request: request(), type: "request" });
      return persisted;
    });
    storage.createSignedUpload
      .mockResolvedValueOnce({ url: "https://storage.invalid/first" })
      .mockResolvedValueOnce({ url: "https://storage.invalid/renewed" });
    const attachments = service(enabledRuntime());
    const input = {
      caption: " proof ",
      declaredMimeType: "IMAGE/JPEG",
      declaredSizeBytes: 123,
      idempotencyKey: "mobile-1",
    };

    const first = await attachments.initiateForRequest(requestId, input, principal);
    const renewed = await attachments.initiateForRequest(requestId, input, principal);

    expect(first.attachment.id).toBe(attachmentId);
    expect(renewed.attachment.id).toBe(attachmentId);
    expect(renewed.upload).toEqual({
      expiresInSeconds: 600,
      method: "PUT",
      url: "https://storage.invalid/renewed",
    });
    expect(storage.createSignedUpload).toHaveBeenNthCalledWith(1, `quarantine/${attachmentId}/raw`);
    const savedInput = repository.createInitiated.mock.calls[0]?.[0];
    expect(savedInput).toMatchObject({ caption: "proof", declaredMimeType: "image/jpeg" });
    expect(JSON.stringify(first)).not.toContain("stagingObjectKey");
  });

  it("rejects client-controlled object keys and omits upload after INITIATED", async () => {
    const attachments = service(enabledRuntime());
    await expect(
      attachments.initiateForRequest(
        requestId,
        {
          declaredSizeBytes: 123,
          idempotencyKey: "mobile-1",
          objectKey: `objects/${attachmentId}/attempt-1/image.jpg`,
        },
        principal,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 400);
    expect(repository.createInitiated).not.toHaveBeenCalled();

    repository.createInitiated.mockResolvedValue(
      attachment({ sizeBytes: 123, status: "UPLOADED", uploadedAt: now }),
    );
    await expect(
      attachments.initiateForRequest(
        requestId,
        { declaredSizeBytes: 123, idempotencyKey: "mobile-1" },
        principal,
      ),
    ).resolves.toEqual({
      attachment: expect.objectContaining({ status: "UPLOADED" }),
    });
    expect(storage.createSignedUpload).not.toHaveBeenCalled();
  });

  it("denies managers who are not the current task assignee without signing a URL", async () => {
    repository.createInitiated.mockImplementation(async (input: CreateInitiatedAttachmentInput) => {
      input.authorizeTarget?.({ task: task(), type: "task" });
      return attachment({ role: "PROGRESS", taskId, workRequestId: undefined });
    });
    const manager: AuthPrincipal = {
      ...principal,
      roles: ["LOCATION_MANAGER"],
      userId: otherUserId,
    };
    await expect(
      service(enabledRuntime()).initiateForTask(
        taskId,
        {
          declaredSizeBytes: 123,
          idempotencyKey: "manager-attempt",
          role: "PROGRESS",
        },
        manager,
      ),
    ).rejects.toSatisfy((error: unknown) => httpCode(error) === 404);
    expect(storage.createSignedUpload).not.toHaveBeenCalled();
  });

  it("finalizes from actual HEAD size while keeping detected MIME unset", async () => {
    const initiated = attachment();
    repository.findById.mockResolvedValue(initiated);
    workRequests.findById.mockResolvedValue(request());
    storage.head.mockResolvedValue({ contentType: "application/octet-stream", sizeBytes: 321 });
    repository.markUploaded.mockImplementation(
      async (
        _id: string,
        uploadedAt: string,
        sizeBytes: number,
        options: {
          authorizeTarget: CreateInitiatedAttachmentInput["authorizeTarget"];
          expectedUploaderId: string;
        },
      ) => {
        options.authorizeTarget?.({ request: request(), type: "request" });
        return attachment({
          detectedMimeType: undefined,
          sizeBytes,
          status: "UPLOADED",
          uploadedAt,
        });
      },
    );

    const result = await service(enabledRuntime()).finalize(attachmentId, principal);

    expect(result).toMatchObject({ sizeBytes: 321, status: "UPLOADED" });
    expect(result.detectedMimeType).toBeUndefined();
    expect(repository.markUploaded).toHaveBeenCalledWith(attachmentId, expect.any(String), 321, {
      authorizeTarget: expect.any(Function),
      expectedUploaderId: userId,
    });
  });

  it("reauthorizes task assignment before HEAD and hides a foreign finalize", async () => {
    repository.findById.mockResolvedValue(
      attachment({ role: "PROGRESS", taskId, workRequestId: undefined }),
    );
    workRequests.findTaskById.mockResolvedValue(task({ assigneeId: otherUserId }));

    await expect(service(enabledRuntime()).finalize(attachmentId, principal)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 404,
    );
    expect(storage.head).not.toHaveBeenCalled();
    expect(repository.markUploaded).not.toHaveBeenCalled();
  });

  it.each([
    [null, 409],
    [{ contentType: "image/jpeg", sizeBytes: 0 }, 400],
    [{ contentType: "image/jpeg", sizeBytes: 10_485_761 }, 413],
  ])("rejects invalid staging HEAD %# without a DB transition", async (head, status) => {
    repository.findById.mockResolvedValue(attachment());
    workRequests.findById.mockResolvedValue(request());
    storage.head.mockResolvedValue(head);
    await expect(service(enabledRuntime()).finalize(attachmentId, principal)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === status,
    );
    expect(repository.markUploaded).not.toHaveBeenCalled();
  });

  it("hides an attachment owned by another uploader before any Storage call", async () => {
    repository.findById.mockResolvedValue(attachment({ uploadedByUserId: otherUserId }));
    await expect(service(enabledRuntime()).finalize(attachmentId, principal)).rejects.toSatisfy(
      (error: unknown) => httpCode(error) === 404,
    );
    expect(storage.head).not.toHaveBeenCalled();
  });

  it("cancels through the atomic repository primitive and keeps retries idempotent", async () => {
    repository.cancel.mockResolvedValue(attachment({ status: "CANCELLED", cancelledAt: now }));
    const attachments = service(enabledRuntime());
    await expect(attachments.cancel(attachmentId, principal)).resolves.toMatchObject({
      status: "CANCELLED",
    });
    await expect(attachments.cancel(attachmentId, principal)).resolves.toMatchObject({
      status: "CANCELLED",
    });
    expect(repository.cancel).toHaveBeenCalledWith(attachmentId, expect.any(String), userId);
    expect(storage.deleteKnownStagingObject).not.toHaveBeenCalled();
  });

  it("hides cancelled rows and authorizes task reads through the source request", async () => {
    workRequests.findTaskById.mockResolvedValue(task({ assigneeId: otherUserId }));
    workRequests.findById.mockResolvedValue(request());
    repository.listForTask.mockResolvedValue([
      attachment({ role: "PROGRESS", taskId, workRequestId: undefined }),
      attachment({
        id: crypto.randomUUID(),
        status: "CANCELLED",
        taskId,
        workRequestId: undefined,
      }),
    ]);

    const rows = await service(enabledRuntime()).listForTask(taskId, principal);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/objectKey|stagingObjectKey|sha256/u);
  });

  it("derives the attempt-specific download key from DB fields and audits no URL or key", async () => {
    const available = attachment({
      availableAt: now,
      detectedMimeType: "image/jpeg",
      normalizedMimeType: "image/jpeg",
      normalizedSizeBytes: 100,
      objectKey: `objects/${attachmentId}/attempt-2/image.jpg`,
      processingAttemptCount: 2,
      sizeBytes: 123,
      status: "AVAILABLE",
    });
    repository.findById.mockResolvedValue(available);
    workRequests.findById.mockResolvedValue(request());
    storage.createSignedDownload.mockResolvedValue({ url: "https://storage.invalid/signed" });

    await expect(
      service(enabledRuntime()).createDownload(attachmentId, principal),
    ).resolves.toEqual({ expiresInSeconds: 60, url: "https://storage.invalid/signed" });
    expect(storage.createSignedDownload).toHaveBeenCalledWith(
      `objects/${attachmentId}/attempt-2/image.jpg`,
      60,
    );
    const auditPayload = JSON.stringify(audit.record.mock.calls[0]?.[0]);
    expect(auditPayload).not.toContain("storage.invalid");
    expect(auditPayload).not.toContain("objects/");
  });

  it("sanitizes Storage failures and never exposes provider detail", async () => {
    repository.createInitiated.mockResolvedValue(attachment());
    storage.createSignedUpload.mockRejectedValue(new Error("provider secret response"));
    const promise = service(enabledRuntime()).initiateForRequest(
      requestId,
      { declaredSizeBytes: 123, idempotencyKey: "mobile-1" },
      principal,
    );
    await expect(promise).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(promise).rejects.not.toThrow("provider secret response");
  });
});
