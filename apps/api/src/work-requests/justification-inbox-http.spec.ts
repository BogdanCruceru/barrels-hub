import type { AuthPrincipal, TaskJustificationNotificationDto } from "@barrels/contracts";
import { ForbiddenException, Module, NotFoundException, ServiceUnavailableException, type Type } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { TaskJustificationNotificationsController } from "./task-justifications.controller";
import { TaskJustificationsService } from "./task-justifications.service";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsModule } from "./work-requests.module";
import { WorkRequestsService } from "./work-requests.service";

const actor: AuthPrincipal = {
  userId: "10000000-0000-4000-8000-000000000001", displayName: "Synthetic manager",
  roles: ["LOCATION_MANAGER"], locationIds: ["10000000-0000-4000-8000-000000000002"],
};
const requestId = "10000000-0000-4000-8000-000000000003";
const notice: TaskJustificationNotificationDto = {
  id: "10000000-0000-4000-8000-000000000004", taskId: "10000000-0000-4000-8000-000000000005",
  taskCode: "BT-SYNTHETIC", title: "Synthetic justification", justificationRequestId: requestId,
  assignmentCycleId: "10000000-0000-4000-8000-000000000006", type: "JUSTIFICATION_RESPONDED",
  currentAssignment: true, state: "COMPLETED", createdAt: "2026-10-20T12:00:00.000Z", read: false,
  reason: "Synthetic response",
};
const justifications = {
  inbox: vi.fn<(principal: AuthPrincipal) => Promise<TaskJustificationNotificationDto[]>>(),
  markNotificationRead: vi.fn<(id: string, principal: AuthPrincipal) => Promise<TaskJustificationNotificationDto>>(),
};
const requests = { get: vi.fn<(id: string, principal: AuthPrincipal) => Promise<unknown>>() };
const verify = vi.fn(async (token: string) => token === "synthetic-valid" ? actor : null);

// Use the production module's relative controller order. A handcrafted static-first
// test module would conceal the exact cross-controller collision seen in Railway.
const controllers = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, WorkRequestsModule) as Type<unknown>[])
  .filter(controller => controller === WorkRequestsController || controller === TaskJustificationNotificationsController);
@Module({
  controllers,
  providers: [
    JwtAuthGuard,
    { provide: AuthService, useValue: { verify } },
    { provide: WorkRequestsService, useValue: requests },
    { provide: TaskJustificationsService, useValue: justifications },
  ],
})
class RoutingTestModule {}

describe("Justification Inbox production-order Nest/Express HTTP routing", () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  beforeAll(async () => {
    expect(controllers).toHaveLength(2);
    app = await NestFactory.create(RoutingTestModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => {
    vi.clearAllMocks();
    justifications.inbox.mockReset().mockResolvedValue([notice]);
    justifications.markNotificationRead.mockReset().mockResolvedValue({ ...notice, read: true });
    requests.get.mockReset().mockImplementation(async id => {
      if (id !== requestId) throw new Error("Synthetic invalid UUID request lookup");
      return { id, title: "Synthetic request" };
    });
  });
  async function get(path: string, token: string | null = "synthetic-valid") {
    return fetch(`${await app.getUrl()}/api/v1/requests/${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  it("routes the literal Inbox to its handler, preserving actor, body and no-store", async () => {
    const response = await get("justification-notifications");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([notice]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(justifications.inbox).toHaveBeenCalledExactlyOnceWith(actor);
    expect(requests.get).not.toHaveBeenCalled();
  });
  it("preserves an authorization-filtered empty Inbox without falling through to request lookup", async () => {
    justifications.inbox.mockResolvedValue([]);
    const response = await get("justification-notifications");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(requests.get).not.toHaveBeenCalled();
  });
  it("keeps requests/:id routed to the existing detail handler with the current principal", async () => {
    const response = await get(requestId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: requestId, title: "Synthetic request" });
    expect(requests.get).toHaveBeenCalledExactlyOnceWith(requestId, actor);
    expect(justifications.inbox).not.toHaveBeenCalled();
  });
  it.each(["justification-notifications", requestId])("rejects missing and invalid authentication on %s before service access", async path => {
    for (const token of [null, "synthetic-invalid"]) {
      const response = await get(path, token);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: "auth_invalid" });
    }
    expect(requests.get).not.toHaveBeenCalled();
    expect(justifications.inbox).not.toHaveBeenCalled();
  });
  it.each([
    [new ForbiddenException(), 403],
    [new ServiceUnavailableException(), 503],
    [new Error("synthetic-private-dependency-detail"), 500],
  ] as const)("preserves Inbox service failure status %s / %s without fallback or private diagnostics", async (error, status) => {
    justifications.inbox.mockRejectedValue(error);
    const response = await get("justification-notifications");
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain("synthetic-private-dependency-detail");
    expect(requests.get).not.toHaveBeenCalled();
  });
  it.each([new ForbiddenException(), new NotFoundException()])("preserves existing detail authorization/not-found errors", async error => {
    requests.get.mockRejectedValue(error);
    expect((await get(requestId)).status).toBe(error.getStatus());
    expect(justifications.inbox).not.toHaveBeenCalled();
  });
  it("preserves the notification read route and its service-level authorization", async () => {
    const url = `${await app.getUrl()}/api/v1/requests/justification-notifications/${notice.id}/read`;
    expect((await fetch(url, { method: "POST" })).status).toBe(401);
    expect(justifications.markNotificationRead).not.toHaveBeenCalled();
    const headers = { Authorization: "Bearer synthetic-valid" };
    const response = await fetch(url, { method: "POST", headers });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ...notice, read: true });
    expect(justifications.markNotificationRead).toHaveBeenCalledExactlyOnceWith(notice.id, actor);
    justifications.markNotificationRead.mockRejectedValue(new NotFoundException());
    expect((await fetch(url, { method: "POST", headers })).status).toBe(404);
    expect(requests.get).not.toHaveBeenCalled();
  });
});
