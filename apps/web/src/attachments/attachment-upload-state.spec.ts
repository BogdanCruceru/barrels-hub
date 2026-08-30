// @vitest-environment jsdom

import type { AttachmentDto, AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import {
  canUploadBlockageEvidenceForTask,
  canUploadProgressForTask,
  canUploadReportForRequest,
  canUploadResolutionForTask,
  canViewSourceReportForTask,
  declaredMimeTypeForFile,
  requestAttachmentCapacity,
  safeAttachmentError,
  validateSelectedFile,
} from "./attachment-upload-state";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const reporterId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const principal: AuthPrincipal = {
  displayName: "Synthetic Reporter",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: reporterId,
};
const request: WorkRequestDto = {
  code: "BR-TEST-001",
  createdAt: "2026-08-23T00:00:00.000Z",
  description: "Synthetic request",
  expectedBenefit: "Synthetic benefit",
  id: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  kind: "SUGGESTION",
  locationId,
  reporterId,
  status: "SUBMITTED",
  title: "Synthetic",
  updatedAt: "2026-08-23T00:00:00.000Z",
};

describe("request REPORT upload policy", () => {
  it("requires reporter identity, location scope, writable status, and non-Inbox view", () => {
    expect(canUploadReportForRequest(principal, request, false)).toBe(true);
    expect(
      canUploadReportForRequest({ ...principal, userId: crypto.randomUUID() }, request, false),
    ).toBe(false);
    expect(canUploadReportForRequest({ ...principal, locationIds: [] }, request, false)).toBe(
      false,
    );
    expect(canUploadReportForRequest(principal, { ...request, status: "CLOSED" }, false)).toBe(
      false,
    );
    expect(canUploadReportForRequest(principal, { ...request, status: "CANCELLED" }, false)).toBe(
      false,
    );
    expect(canUploadReportForRequest(principal, request, true)).toBe(false);
  });

  it("accepts HEIC with empty or octet-stream MIME by extension", () => {
    const emptyMime = new File(["heic"], "photo.HEIC");
    const octetMime = new File(["heif"], "photo.heif", { type: "application/octet-stream" });
    expect(validateSelectedFile(emptyMime)).toBeUndefined();
    expect(validateSelectedFile(octetMime)).toBeUndefined();
    expect(declaredMimeTypeForFile(emptyMime)).toBe("image/heic");
    expect(declaredMimeTypeForFile(octetMime)).toBe("image/heif");
  });

  it("rejects empty, oversized, and unsupported apparent files locally", () => {
    expect(validateSelectedFile(new File([], "empty.jpg", { type: "image/jpeg" }))?.code).toBe(
      "EMPTY_FILE",
    );
    expect(
      validateSelectedFile(
        new File([new Uint8Array(10_485_761)], "large.jpg", { type: "image/jpeg" }),
      )?.code,
    ).toBe("FILE_TOO_LARGE");
    expect(validateSelectedFile(new File(["x"], "note.txt", { type: "text/plain" }))?.code).toBe(
      "UNSUPPORTED_FILE",
    );
  });

  it("deduplicates active server rows from local items while preserving stale-list safety", () => {
    const server = {
      createdAt: request.createdAt,
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 1,
      id: crypto.randomUUID(),
      role: "REPORT",
      status: "INITIATED",
      updatedAt: request.updatedAt,
      uploadedByUserId: reporterId,
      workRequestId: request.id,
    } satisfies AttachmentDto;
    const file = new File(["x"], "one.jpg", { type: "image/jpeg" });
    const local = {
      attachmentId: server.id,
      clientItemId: crypto.randomUUID(),
      declaredMimeType: "image/jpeg",
      file,
      idempotencyKey: crypto.randomUUID(),
      lifecycleGeneration: 0,
      role: "REPORT",
      resumeMode: "FINALIZE_FIRST",
      state: "INITIATED",
      targetId: request.id,
      targetType: "request",
    } as const;
    expect(requestAttachmentCapacity([server], [local])).toBe(9);
    expect(requestAttachmentCapacity([], [local])).toBe(9);
  });
});

describe("task PROGRESS upload policy", () => {
  const task = {
    assigneeId: principal.userId,
    assigneeName: principal.displayName,
    blockedReviewAt: null,
    code: "BT-TEST-001",
    createdAt: request.createdAt,
    description: "Synthetic task",
    id: crypto.randomUUID(),
    locationId,
    sourceRequestCode: request.code,
    sourceRequestId: request.id,
    status: "IN_PROGRESS",
    title: request.title,
    updatedAt: request.updatedAt,
  } satisfies TaskDto;

  it.each(["IN_PROGRESS", "BLOCKED"] as const)(
    "allows the current in-scope assignee for %s",
    (status) => expect(canUploadProgressForTask(principal, { ...task, status })).toBe(true),
  );

  it("rejects pre-work, unauthorized, and terminal states", () => {
    expect(canUploadProgressForTask(principal, { ...task, status: "ASSIGNED" })).toBe(false);
    expect(canUploadProgressForTask(principal, { ...task, status: "ACKNOWLEDGED" })).toBe(false);
    expect(
      canUploadProgressForTask(
        { ...principal, roles: ["EXECUTIVE_MANAGER"], userId: crypto.randomUUID() },
        task,
      ),
    ).toBe(false);
    expect(canUploadProgressForTask({ ...principal, userId: crypto.randomUUID() }, task)).toBe(
      false,
    );
    expect(canUploadProgressForTask({ ...principal, locationIds: [] }, task)).toBe(false);
    expect(canUploadProgressForTask(principal, { ...task, status: "RESOLVED" })).toBe(false);
    expect(canUploadProgressForTask(principal, { ...task, status: "ADMIN_CLOSED" })).toBe(false);
  });
});

describe("task RESOLUTION upload policy", () => {
  const task: TaskDto = {
    assigneeId: reporterId,
    assigneeName: principal.displayName,
    blockedReviewAt: null,
    code: "BT-TEST-001",
    createdAt: request.createdAt,
    description: "Synthetic task",
    id: crypto.randomUUID(),
    locationId,
    sourceRequestCode: "BR-TEST-001",
    sourceRequestId: request.id,
    status: "IN_PROGRESS",
    title: "Synthetic task",
    updatedAt: request.updatedAt,
  };

  it.each([
    ["IN_PROGRESS", undefined, true],
    ["RESOLVED", undefined, true],
    ["RESOLVED", "REOPENED", true],
    ["RESOLVED", "CLOSED", false],
    ["ASSIGNED", undefined, false],
    ["ACKNOWLEDGED", undefined, false],
    ["BLOCKED", undefined, false],
    ["ADMIN_CLOSED", undefined, false],
  ] as const)("applies %s / %s policy", (status, managerDecision, expected) => {
    expect(canUploadResolutionForTask(principal, { ...task, managerDecision, status })).toBe(
      expected,
    );
  });

  it("requires the current assignee and location scope without manager widening", () => {
    expect(canUploadResolutionForTask(principal, task)).toBe(true);
    expect(
      canUploadResolutionForTask(
        { ...principal, roles: ["EXECUTIVE_MANAGER"], userId: crypto.randomUUID() },
        task,
      ),
    ).toBe(false);
    expect(canUploadResolutionForTask({ ...principal, userId: crypto.randomUUID() }, task)).toBe(
      false,
    );
    expect(canUploadResolutionForTask({ ...principal, locationIds: [] }, task)).toBe(false);
  });
});

describe("task blockage evidence and source-report visibility policy", () => {
  const task: TaskDto = {
    assigneeId: reporterId,
    assigneeName: principal.displayName,
    blockedReviewAt: null,
    code: "BT-TEST-001",
    createdAt: request.createdAt,
    description: "Synthetic task",
    id: crypto.randomUUID(),
    locationId,
    sourceRequestCode: request.code,
    sourceRequestId: request.id,
    status: "BLOCKED",
    title: request.title,
    updatedAt: request.updatedAt,
  };

  it("shows new blockage evidence only to the current in-scope assignee while BLOCKED", () => {
    expect(canUploadBlockageEvidenceForTask(principal, task)).toBe(true);
    for (const status of ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "ADMIN_CLOSED"] as const) {
      expect(canUploadBlockageEvidenceForTask(principal, { ...task, status })).toBe(false);
    }
    expect(
      canUploadBlockageEvidenceForTask({ ...principal, userId: crypto.randomUUID() }, task),
    ).toBe(false);
    expect(canUploadBlockageEvidenceForTask({ ...principal, locationIds: [] }, task)).toBe(false);
  });

  it("invokes source-report UX only for the current in-scope assignee", () => {
    expect(canViewSourceReportForTask(principal, task)).toBe(true);
    expect(
      canViewSourceReportForTask(
        { ...principal, roles: ["EXECUTIVE_MANAGER"], userId: crypto.randomUUID() },
        task,
      ),
    ).toBe(false);
    expect(canViewSourceReportForTask({ ...principal, userId: crypto.randomUUID() }, task)).toBe(
      false,
    );
    expect(canViewSourceReportForTask({ ...principal, locationIds: [] }, task)).toBe(false);
  });
});

describe("safe attachment error UX", () => {
  it.each([
    "attachments_unavailable",
    "attachment_limit_reached",
    "attachment_idempotency_conflict",
    "attachment_transition_conflict",
    "staging_object_missing",
    "invalid_staging_object",
    "attachment_too_large",
    "attachment_storage_unavailable",
    "target_not_found",
    "attachment_not_found",
  ])("maps %s without raw provider details", (stableCode) => {
    const message = safeAttachmentError(
      new ApiError("provider-sensitive-message", 409, stableCode),
    );
    expect(message).not.toContain("provider-sensitive-message");
    expect(message.length).toBeGreaterThan(0);
  });
});
