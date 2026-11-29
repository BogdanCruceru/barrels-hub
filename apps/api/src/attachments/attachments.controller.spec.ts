import { type INestApplication, Module } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { AttachmentsController, TaskBlockageHistoryController } from "./attachments.controller";
import { AttachmentsService } from "./attachments.service";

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

describe("signed photo URL responses over HTTP", () => {
  const download = { url: "https://storage.invalid/read", expiresInSeconds: 60 };
  const upload = {
    attachment: { id: "photo" },
    upload: { url: "https://storage.invalid/write", method: "PUT", expiresInSeconds: 600 },
  };
  const routes = [
    { method: "POST", path: "requests/request/initiate", status: 201, body: upload },
    { method: "POST", path: "tasks/task/initiate", status: 201, body: upload },
    { method: "GET", path: "tasks/task/source-report/photo/download", status: 200, body: download },
    { method: "GET", path: "photo/download", status: 200, body: download },
    { method: "GET", path: "photo/thumbnail", status: 200, body: download },
  ];

  @Module({
    controllers: [AttachmentsController],
    providers: [
      {
        provide: AuthService,
        useValue: { verify: (token: string) => token === "test-session" ? { userId: "test-user" } : null },
      },
      {
        provide: AttachmentsService,
        useValue: {
          initiateForRequest: () => upload,
          initiateForTask: () => upload,
          createSourceReportDownload: () => download,
          createDownload: () => download,
        },
      },
    ],
  })
  class PhotoRoutesFixture {}

  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(PhotoRoutesFixture, { logger: false, abortOnError: false });
    await app.listen(0, "127.0.0.1");
    baseUrl = `${await app.getUrl()}/attachments`;
  });
  afterAll(async () => {
    await app?.close();
  });

  it.each(routes)("$method $path forbids caching the URL returned to the caller", async (route) => {
    const response = await fetch(`${baseUrl}/${route.path}`, {
      method: route.method,
      headers: { Authorization: "Bearer test-session" },
    });
    expect(response.status).toBe(route.status);
    expect(await response.json()).toEqual(route.body);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rejects an unauthenticated download", async () => {
    const response = await fetch(`${baseUrl}/photo/download`);
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(download.url);
  });
});
