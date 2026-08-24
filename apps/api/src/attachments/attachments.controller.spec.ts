import { GUARDS_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AttachmentsController, TaskBlockageHistoryController } from "./attachments.controller";
import type { AttachmentsService } from "./attachments.service";

describe("AttachmentsController", () => {
  it("protects every attachment route with JwtAuthGuard at controller level", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AttachmentsController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, TaskBlockageHistoryController)).toContain(
      JwtAuthGuard,
    );
  });

  it("delegates only route params, validated input candidates, and the current principal", async () => {
    const attachments = {
      cancel: vi.fn(),
      createDownload: vi.fn(),
      createSourceReportDownload: vi.fn(),
      finalize: vi.fn(),
      initiateForRequest: vi.fn(),
      initiateForTask: vi.fn(),
      listForRequest: vi.fn(),
      listSourceReportForTask: vi.fn(),
      listForTask: vi.fn(),
    };
    const controller = new AttachmentsController(attachments as unknown as AttachmentsService);
    const principal = {
      displayName: "Test",
      locationIds: [],
      roles: ["STAFF" as const],
      userId: crypto.randomUUID(),
    };
    const input = { declaredSizeBytes: 1, idempotencyKey: "mobile-1" };

    await controller.initiateForRequest("request-id", input, principal);
    await controller.initiateForTask("task-id", { ...input, role: "PROGRESS" }, principal);
    await controller.finalize("attachment-id", principal);
    await controller.cancel("attachment-id", principal);
    await controller.listForRequest("request-id", principal);
    await controller.listForTask("task-id", principal);
    await controller.listSourceReportForTask("task-id", principal);
    await controller.downloadSourceReportForTask("task-id", "attachment-id", principal);
    await controller.download("attachment-id", principal);

    expect(attachments.initiateForRequest).toHaveBeenCalledWith("request-id", input, principal);
    expect(attachments.initiateForTask).toHaveBeenCalledWith(
      "task-id",
      { ...input, role: "PROGRESS" },
      principal,
    );
    expect(attachments.createDownload).toHaveBeenCalledWith("attachment-id", principal);
    expect(attachments.listSourceReportForTask).toHaveBeenCalledWith("task-id", principal);
    expect(attachments.createSourceReportDownload).toHaveBeenCalledWith(
      "task-id",
      "attachment-id",
      principal,
    );
  });

  it("delegates blockage history with only the task ID and current principal", async () => {
    const attachments = { listTaskBlockageHistory: vi.fn() };
    const controller = new TaskBlockageHistoryController(
      attachments as unknown as AttachmentsService,
    );
    const principal = {
      displayName: "Test",
      locationIds: [],
      roles: ["STAFF" as const],
      userId: crypto.randomUUID(),
    };

    await controller.list("task-id", principal);

    expect(attachments.listTaskBlockageHistory).toHaveBeenCalledWith("task-id", principal);
  });
});
