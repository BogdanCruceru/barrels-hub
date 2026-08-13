import type { AuthPrincipal } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseService } from "../database/database.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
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

const divisionManager: AuthPrincipal = {
  displayName: "Division Manager",
  locationIds: [barrelsPub],
  roles: ["DIVISION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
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

const dueAt = new Date(Date.now() + 86_400_000).toISOString();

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
      service.decideAssignment(request.id, { action: "APPROVE", dueAt }, locationManager),
    ).rejects.toThrow();

    const approved = await service.decideAssignment(request.id, { action: "APPROVE", dueAt }, executive);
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

  it("requires a valid future dueAt for approval", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Termen obligatoriu"), "deadline", staff);

    await expect(service.decideAssignment(request.id, { action: "APPROVE" }, executive)).rejects.toThrow();
    await expect(
      service.decideAssignment(request.id, { action: "APPROVE", dueAt: "not-a-date" }, executive),
    ).rejects.toThrow();
    await expect(
      service.decideAssignment(request.id, {
        action: "APPROVE",
        dueAt: new Date(Date.now() - 1_000).toISOString(),
      }, executive),
    ).rejects.toThrow();
  });

  it("lets an Executive Manager recommend but not assign automatically", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Problemă tehnică"), "direct", executive);

    expect(request.status).toBe("AWAITING_ASSIGNMENT_APPROVAL");
    expect(request.assignedTaskId).toBeUndefined();
    expect(request.assignmentProposal?.status).toBe("PENDING");
    expect(await service.listTasks(executive)).toHaveLength(0);
  });

  it("lets a Division Manager approve with a future dueAt", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Aprobare divizie"), "division", staff);

    const approved = await service.decideAssignment(request.id, { action: "APPROVE", dueAt }, divisionManager);
    const task = (await service.listTasks(divisionManager))[0];

    expect(approved.status).toBe("ASSIGNED");
    expect(task?.dueAt).toBe(dueAt);
  });

  it("reads a historical task with a null due_at without inventing a dueAt", async () => {
    const taskPayload = {
      assigneeId: technicalUserId,
      assigneeName: "Tehnic Barrels Pub",
      code: "BT-2026-0001",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: "Task istoric",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4201",
      locationId: barrelsPub,
      sourceRequestCode: "BH-2026-0001",
      sourceRequestId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4202",
      status: "ASSIGNED" as const,
      title: "Task istoric",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const query = vi.fn().mockResolvedValue({ rows: [{ payload: taskPayload, due_at: null }] });
    const repository = new WorkRequestsRepository({ enabled: true, query } as unknown as DatabaseService);

    const task = await repository.findTaskById(taskPayload.id);

    expect(task).toEqual(taskPayload);
    expect(task).not.toHaveProperty("dueAt");
  });

  it("stores dueAt in due_at and omits it from the persistent payload", async () => {
    const task = {
      assigneeId: technicalUserId,
      assigneeName: "Tehnic Barrels Pub",
      code: "BT-2026-0002",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: "Task cu termen",
      dueAt,
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4203",
      locationId: barrelsPub,
      sourceRequestCode: "BH-2026-0002",
      sourceRequestId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4204",
      status: "ASSIGNED" as const,
      title: "Task cu termen",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const query = vi.fn().mockResolvedValue({ rows: [{ payload: { ...task, dueAt: undefined }, due_at: dueAt }] });
    const repository = new WorkRequestsRepository({ enabled: true, query } as unknown as DatabaseService);

    const saved = await repository.saveTask(task);
    const insertParams = query.mock.calls[0]?.[1] as unknown[];
    const persistedPayload = JSON.parse(String(insertParams[5])) as Record<string, unknown>;

    expect(insertParams[4]).toBe(dueAt);
    expect(persistedPayload).not.toHaveProperty("dueAt");
    expect(saved.dueAt).toBe(dueAt);
  });

  it("executes and closes a task after manager verification", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Mecanism defect"), "execution", staff);
    await service.decideAssignment(request.id, { action: "APPROVE", dueAt }, executive);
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
      staff,
    );
    await service.decideAssignment(request.id, { action: "APPROVE", dueAt }, executive);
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
