import type { AuthPrincipal } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { PushNotificationsService } from "../push-notifications/push-notifications.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const barrelsPub = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const restaurantNava = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const technicalUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";

function createService(): {
  audit: AuditService;
  outbox: OutboxService;
  service: WorkRequestsService;
} {
  const audit = new AuditService();
  const outbox = new OutboxService();
  const pushNotifications = {
    notifyLocationManagers: async (): Promise<void> => undefined,
    notifyUser: async (): Promise<void> => undefined,
  } as unknown as PushNotificationsService;
  return {
    audit,
    outbox,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      new WorkRequestsRepository(),
      new IdentityService(),
      pushNotifications,
    ),
  };
}

const staff: AuthPrincipal = {
  displayName: "Staff Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

const executive: AuthPrincipal = {
  displayName: "Bogdan Cruceru",
  locationIds: [barrelsPub, restaurantNava],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};

const locationManager: AuthPrincipal = {
  displayName: "Manager Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["LOCATION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
};

const technical: AuthPrincipal = {
  displayName: "Tehnic Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["TECHNICAL"],
  userId: technicalUserId,
};

function problemInput(title: string) {
  return {
    description: "Este necesară o intervenție tehnică.",
    kind: "PROBLEM_REPORT" as const,
    locationId: barrelsPub,
    recommendedAssigneeId: technicalUserId,
    title,
  };
}

describe("WorkRequestsService", () => {
  it("deduplicates repeated submissions", async () => {
    const { audit, outbox, service } = createService();
    const input = problemInput("Frigider defect");

    const first = await service.create(input, "same-key", staff);
    const second = await service.create(input, "same-key", staff);

    expect(second.id).toBe(first.id);
    expect(await service.list(staff)).toHaveLength(1);
    expect(await audit.list()).toHaveLength(2);
    expect(await outbox.list()).toHaveLength(2);
  });

  it("rejects creation outside the user's location scope", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          description: "Test acces locație.",
          kind: "PROBLEM_REPORT",
          locationId: restaurantNava,
          title: "Locație interzisă",
        },
        "location-key",
        staff,
      ),
    ).rejects.toThrow();
  });

  it("requires approval-specific information", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          description: "Avem nevoie de o achiziție.",
          kind: "APPROVAL_REQUEST",
          locationId: barrelsPub,
          title: "Aprobare achiziție",
        },
        "approval-key",
        staff,
      ),
    ).rejects.toThrow("Bad Request");
  });

  it("requires Executive or Division Manager for a staff recommendation", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Ușă defectă"), "proposal", staff);

    expect(request.status).toBe("AWAITING_ASSIGNMENT_APPROVAL");
    expect(await service.listTasks(staff)).toHaveLength(0);
    await expect(
      service.decideAssignment(request.id, { action: "APPROVE" }, locationManager),
    ).rejects.toThrow();

    const approved = await service.decideAssignment(request.id, { action: "APPROVE" }, executive);
    expect(approved.status).toBe("ASSIGNED");
    expect(approved.assignmentProposal?.status).toBe("APPROVED");
    expect(await service.listTasks(executive)).toHaveLength(1);
  });

  it("returns a rejected recommendation to triage", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Echipament de verificat"), "reject", staff);

    const rejected = await service.decideAssignment(
      request.id,
      { action: "REJECT", reason: "Va fi ales un alt responsabil." },
      executive,
    );

    expect(rejected.status).toBe("AWAITING_TRIAGE");
    expect(rejected.assignmentProposal?.status).toBe("REJECTED");
    expect(await service.listTasks(executive)).toHaveLength(0);
  });

  it("lets an Executive Manager assign directly", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Problemă tehnică"), "direct", executive);

    expect(request.status).toBe("ASSIGNED");
    expect(request.assignedTaskId).toBeTruthy();
    expect(request.assignmentProposal).toBeUndefined();
    expect((await service.listTasks(executive))[0]?.assigneeId).toBe(technicalUserId);
  });

  it("executes and closes a task after manager verification", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Mecanism defect"), "execution", executive);
    const task = (await service.listTasks(technical))[0];
    if (!task) throw new Error("Taskul de test lipsește.");

    expect(await service.getTaskSummary(technical)).toMatchObject({
      active: 1,
      assigned: 1,
      unread: 1,
    });
    await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Aștept o piesă de schimb." },
      technical,
    );
    expect((await service.getManagerNotificationSummary(executive)).blocked).toBe(1);
    expect(await service.getManagerNotificationSummary(locationManager)).toEqual({
      blocked: 0,
      resolved: 0,
      unread: 0,
    });
    await service.transitionTask(task.id, { action: "RESUME" }, technical);
    await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Piesa a fost montată și testată." },
      technical,
    );

    const closed = await service.verifyTaskResolution(
      task.id,
      { action: "CONFIRM_CLOSE", reason: "Rezolvarea a fost verificată." },
      executive,
    );
    expect(closed.managerDecision).toBe("CLOSED");
    expect((await service.get(request.id, executive)).status).toBe("CLOSED");
    expect((await service.getManagerNotificationSummary(executive)).resolved).toBe(0);
  });

  it("reopens a rejected resolution for the assignee", async () => {
    const { service } = createService();
    const request = await service.create(
      problemInput("Verificare intervenție"),
      "reopen",
      executive,
    );
    const task = (await service.listTasks(technical))[0];
    if (!task) throw new Error("Taskul de test lipsește.");

    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Am efectuat intervenția." },
      technical,
    );
    await expect(
      service.verifyTaskResolution(task.id, { action: "REOPEN" }, locationManager),
    ).rejects.toThrow("Bad Request");

    const reopened = await service.verifyTaskResolution(
      task.id,
      { action: "REOPEN", reason: "Problema este încă vizibilă la testare." },
      locationManager,
    );
    expect(reopened).toMatchObject({ managerDecision: "REOPENED", status: "IN_PROGRESS" });
    expect(reopened.seenAt).toBeUndefined();
    expect((await service.get(request.id, executive)).status).toBe("REOPENED");
    expect(await service.getTaskSummary(technical)).toMatchObject({ active: 1, unread: 1 });
  });
});
