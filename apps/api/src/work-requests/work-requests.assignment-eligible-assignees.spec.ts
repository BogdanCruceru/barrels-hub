import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode } from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  RequestMethod,
} from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import {
  AdminTaskResponsibleDivisionRepository,
  type ResponsibleDivisionMemoryCatalog,
} from "./admin-task-responsible-division.repository";
import {
  type AssignmentEligibilityMemoryMembership,
  AssignmentEligibilityRepository,
} from "./assignment-eligibility.repository";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const diningDivisionId = "91000000-0000-4000-8000-000000000011";
const technicalDivisionId = "91000000-0000-4000-8000-000000000012";
const inactiveDivisionId = "91000000-0000-4000-8000-000000000013";
const inactiveMappingDivisionId = "91000000-0000-4000-8000-000000000014";
const technicalUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const staffUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const restaurantManagerUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104";
const dueAt = new Date(Date.now() + 86_400_000).toISOString();

const executive: AuthPrincipal = {
  displayName: "Executive",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};

const divisionManager: AuthPrincipal = {
  displayName: "Division Manager",
  locationIds: [locationId],
  roles: ["DIVISION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4105",
};

const staff: AuthPrincipal = {
  displayName: "Staff",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: staffUserId,
};

function catalog(locationActive = true): ResponsibleDivisionMemoryCatalog {
  return {
    divisions: [
      { active: true, code: "DINING", id: diningDivisionId, name: "Sala de mese" },
      {
        active: true,
        code: "TECHNICAL",
        id: technicalDivisionId,
        name: "Întreținere / Tehnic",
      },
      { active: false, code: "INACTIVE", id: inactiveDivisionId, name: "Inactivă" },
      {
        active: true,
        code: "MAP_INACTIVE",
        id: inactiveMappingDivisionId,
        name: "Mapping inactiv",
      },
    ],
    locations: [
      { active: locationActive, id: locationId },
      { active: true, id: otherLocationId },
    ],
    mappings: [
      { active: true, divisionId: diningDivisionId, locationId },
      { active: true, divisionId: technicalDivisionId, locationId },
      { active: true, divisionId: inactiveDivisionId, locationId },
      { active: false, divisionId: inactiveMappingDivisionId, locationId },
      { active: true, divisionId: diningDivisionId, locationId: otherLocationId },
    ],
  };
}

interface Fixture {
  audit: AuditService;
  outbox: OutboxService;
  eligibility: AssignmentEligibilityRepository;
  identity: IdentityService;
  repository: WorkRequestsRepository;
  service: WorkRequestsService;
}

function fixture(locationActive = true): Fixture {
  const config = new ConfigService({
    DATA_STORE: "memory",
    DEMO_USERS_ENABLED: "true",
    NODE_ENV: "test",
  });
  const database = new DatabaseService(config);
  const audit = new AuditService();
  const outbox = new OutboxService();
  const identity = new IdentityService(config);
  const repository = new WorkRequestsRepository(database);
  const responsibleDivisions = new AdminTaskResponsibleDivisionRepository(database, repository);
  responsibleDivisions.seedMemoryCatalog(catalog(locationActive));
  const eligibility = new AssignmentEligibilityRepository(database);
  return {
    audit,
    outbox,
    eligibility,
    identity,
    repository,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      repository,
      identity,
      undefined,
      responsibleDivisions,
      eligibility,
    ),
  };
}

function membership(
  userId: string,
  location = locationId,
  divisionId = diningDivisionId,
  active = true,
): AssignmentEligibilityMemoryMembership {
  return { active, divisionId, locationId: location, userId };
}

async function addUser(
  current: Fixture,
  displayName: string,
  roles: RoleCode[],
  active = true,
): Promise<string> {
  const user = await current.identity.createUser({
    active,
    displayName,
    employeeCode: `eligibility.${randomUUID()}`,
    locationIds: [locationId],
    roles,
    secret: "1234",
  });
  return user.id;
}

type AssignmentPath = "direct-create" | "assign" | "approve" | "change";
const assignmentPaths: AssignmentPath[] = ["direct-create", "assign", "approve", "change"];

function directInput(assigneeId: string, responsibleDivisionId?: string) {
  return {
    assigneeId,
    description: "Problemă pentru validarea eligibilității.",
    dueAt,
    kind: "PROBLEM_REPORT" as const,
    locationId,
    responsibleDivisionId,
    title: `Eligibilitate ${randomUUID()}`,
  };
}

async function createThroughPath(
  current: Fixture,
  path: AssignmentPath,
  assigneeId: string,
  responsibleDivisionId?: string,
) {
  if (path === "direct-create") {
    const request = await current.service.create(
      directInput(assigneeId, responsibleDivisionId),
      randomUUID(),
      executive,
    );
    return current.repository.findTaskById(request.assignedTaskId ?? "");
  }

  const request = await current.service.create(
    {
      description: "Problemă în așteptarea atribuirii.",
      kind: "PROBLEM_REPORT",
      locationId,
      recommendedAssigneeId: path === "assign" ? undefined : assigneeId,
      title: `Flux ${path} ${randomUUID()}`,
    },
    randomUUID(),
    staff,
  );
  if (path === "assign") {
    await current.service.assignDirectly(
      request.id,
      { assigneeId, dueAt, responsibleDivisionId },
      executive,
    );
  } else {
    await current.service.decideAssignment(
      request.id,
      path === "approve"
        ? { action: "APPROVE", dueAt, responsibleDivisionId }
        : { action: "CHANGE", assigneeId, dueAt, responsibleDivisionId },
      executive,
    );
  }
  return (await current.repository.listTasks()).find((task) => task.sourceRequestId === request.id);
}

async function expectDomainConflict(operation: Promise<unknown>, code: string): Promise<void> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConflictException);
  expect((error as ConflictException).getResponse()).toMatchObject({ error: code });
}

describe("reassignment exact eligibility in memory", () => {
  async function taskFor(current: Fixture, divisionId: string | null = diningDivisionId) {
    // Historical Task fixture: do not use new Request assignment to manufacture NULL/inactive history.
    const time = new Date().toISOString();
    const request = await current.repository.save({ id: randomUUID(), code: `BR-${randomUUID()}`,
      title: "Synthetic historical source", description: "Local fixture", kind: "PROBLEM_REPORT", status: "ASSIGNED",
      locationId, reporterId: executive.userId, createdAt: time, updatedAt: time }, randomUUID());
    return current.repository.saveTask({ id: randomUUID(), code: `BT-${randomUUID()}`, title: request.title,
      description: request.description, locationId, responsibleDivisionId: divisionId, assigneeId: technicalUserId,
      assigneeName: "Synthetic", sourceRequestId: request.id, sourceRequestCode: request.code, status: "ASSIGNED",
      dueAt, blockedReviewAt: null, createdAt: time, updatedAt: time });
  }

  async function snapshot(current: Fixture, taskId: string) {
    const task = await current.repository.findTaskById(taskId);
    return {
      task,
      request: task && await current.repository.findById(task.sourceRequestId),
      audit: await current.audit.list(),
      outbox: await current.outbox.list(),
    };
  }

  it.each([
    ["wrong Division", membership(technicalUserId, locationId, technicalDivisionId)],
    ["wrong Location", membership(technicalUserId, otherLocationId)],
    ["inactive membership", membership(technicalUserId, locationId, diningDivisionId, false)],
  ])("rejects %s atomically", async (_label, seededMembership) => {
    const current = fixture();
    const task = await taskFor(current);
    current.eligibility.seedMemoryMemberships([seededMembership]);
    expect(await current.identity.isAssignableToLocation(technicalUserId, locationId)).toBe(true);
    const before = await snapshot(current, task.id);
    await expectDomainConflict(current.service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, executive), "assignee_not_eligible_for_division");
    expect(await snapshot(current, task.id)).toEqual(before);
  });

  it.each([
    ["inactive Division", inactiveDivisionId, true, "responsible_division_inactive"],
    ["inactive mapping", inactiveMappingDivisionId, true, "responsible_division_mapping_inactive"],
    ["inactive Location", diningDivisionId, false, "responsible_division_location_inactive"],
  ] as const)("rejects %s", async (_label, divisionId, locationActive, code) => {
    const current = fixture(locationActive);
    const task = await taskFor(current, divisionId);
    current.eligibility.seedMemoryMemberships([membership(technicalUserId, locationId, divisionId)]);
    const before = await snapshot(current, task.id);
    await expectDomainConflict(current.service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, executive), code);
    expect(await snapshot(current, task.id)).toEqual(before);
  });

  it("rejects NULL Division with 409 and no Task/request/audit/outbox changes", async () => {
    const current = fixture();
    const task = await taskFor(current, null);
    current.eligibility.seedMemoryMemberships([membership(technicalUserId)]);
    const before = await snapshot(current, task.id);
    await expectDomainConflict(current.service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, executive), "task_responsible_division_required");
    expect(await snapshot(current, task.id)).toEqual(before);
    expect((await current.audit.list()).filter((event) => event.action === "task.reassigned")).toEqual([]);
    expect((await current.outbox.list()).filter((event) => event.type === "task.reassigned")).toEqual([]);
  });

  it.each([technicalUserId, executive.userId, divisionManager.userId])("allows exact eligible same/self assignment to %s", async (target) => {
    const current = fixture();
    const task = await taskFor(current);
    current.eligibility.seedMemoryMemberships([membership(target)]);
    // This fixture proves assignee eligibility, not DM authority (canonical scopes require DB).
    const manager = executive;
    const saved = await current.service.reassignTask(task.id, { assigneeId: target, dueAt }, manager);
    expect(saved).toMatchObject({ assigneeId: target, responsibleDivisionId: diningDivisionId, dueAt, status: "ASSIGNED" });
    expect((await current.audit.list()).filter((event) => event.action === "task.reassigned")).toHaveLength(1);
    expect((await current.outbox.list()).filter((event) => event.type === "task.reassigned")).toMatchObject([{ payload: { newAssigneeId: target } }]);
  });

  it("uses current Division inside the serialized memory operation, not the earlier service read", async () => {
    const current = fixture();
    const task = await taskFor(current);
    current.eligibility.seedMemoryMemberships([membership(technicalUserId)]);
    const reassign = current.repository.reassignTask.bind(current.repository);
    vi.spyOn(current.repository, "reassignTask").mockImplementationOnce(async (input) => {
      await current.repository.withTaskForUpdate(task.id, (_task, transaction) =>
        current.repository.setTaskResponsibleDivision(task.id, technicalDivisionId, transaction));
      return reassign(input);
    });
    await expectDomainConflict(current.service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, executive), "assignee_not_eligible_for_division");
    expect(await current.repository.findTaskById(task.id)).toEqual({ ...task, responsibleDivisionId: technicalDivisionId });
    expect((await current.audit.list()).some((event) => event.action === "task.reassigned")).toBe(false);
  });

  it.each([true, false])("does not overwrite a lifecycle mutation during async eligibility (eligible: %s)", async (eligible) => {
    const current = fixture();
    const task = await taskFor(current);
    let transitioned = task;
    vi.spyOn(current.eligibility, "hasActiveMembership").mockImplementationOnce(async () => {
      transitioned = await current.service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, {
        userId: technicalUserId, displayName: "Executant", roles: ["TECHNICAL"], locationIds: [locationId],
      });
      return eligible;
    });
    await expect(current.service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, executive)).rejects.toBeInstanceOf(ConflictException);
    expect(await current.repository.findTaskById(task.id)).toEqual(transitioned);
    expect(transitioned.status).toBe("ACKNOWLEDGED");
    expect((await current.audit.list()).some((event) => event.action === "task.reassigned")).toBe(false);
    expect((await current.outbox.list()).some((event) => event.type === "task.reassigned")).toBe(false);
  });
});

describe("assignment eligible assignee route", () => {
  it("exposes the dedicated GET route", () => {
    const handler = WorkRequestsController.prototype.assignmentAssigneeOptions;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe("assignment-options/assignees");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
  });
});

describe("assignment eligible assignee options in memory", () => {
  it("intersects exact active memberships with current assignable-user rules", async () => {
    const current = fixture();
    const externalId = await addUser(current, "Partener extern", ["EXTERNAL_PARTNER"]);
    const inactiveUserId = await addUser(current, "Utilizator inactiv", ["TECHNICAL"], false);
    const sameNameFirstId = await addUser(current, "Aceeași persoană", ["STAFF"]);
    const sameNameSecondId = await addUser(current, "Aceeași persoană", ["STAFF"]);
    current.eligibility.seedMemoryMemberships([
      membership(technicalUserId),
      membership(staffUserId),
      membership(restaurantManagerUserId),
      membership(executive.userId, locationId, diningDivisionId, false),
      membership(externalId),
      membership(inactiveUserId),
      membership(sameNameFirstId),
      membership(sameNameSecondId),
      membership(technicalUserId, locationId, technicalDivisionId),
      membership(staffUserId, locationId, technicalDivisionId, false),
      membership(staffUserId, otherLocationId, diningDivisionId),
    ]);

    const dining = await current.service.listAssignmentAssigneeOptions(
      locationId,
      diningDivisionId,
      executive,
    );
    const sameNameIds = [sameNameFirstId, sameNameSecondId].sort((left, right) =>
      left.localeCompare(right),
    );
    expect(dining).toEqual([
      { displayName: "Aceeași persoană", userId: sameNameIds[0] },
      { displayName: "Aceeași persoană", userId: sameNameIds[1] },
      { displayName: "Staff Barrels Pub", userId: staffUserId },
      { displayName: "Tehnic Barrels Pub", userId: technicalUserId },
    ]);
    expect(
      dining.every((option) => Object.keys(option).sort().join(",") === "displayName,userId"),
    ).toBe(true);

    await expect(
      current.service.listAssignmentAssigneeOptions(
        locationId,
        technicalDivisionId,
        divisionManager,
      ),
    ).resolves.toEqual([{ displayName: "Tehnic Barrels Pub", userId: technicalUserId }]);
  });

  it("returns an empty list without broad fallback", async () => {
    const current = fixture();
    current.eligibility.seedMemoryMemberships([]);
    await expect(
      current.service.listAssignmentAssigneeOptions(locationId, diningDivisionId, executive),
    ).resolves.toEqual([]);
  });

  it("validates organization active state and denies unauthorized locations", async () => {
    await expect(
      fixture().service.listAssignmentAssigneeOptions(otherLocationId, diningDivisionId, executive),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      fixture().service.listAssignmentAssigneeOptions(locationId, diningDivisionId, staff),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expectDomainConflict(
      fixture().service.listAssignmentAssigneeOptions(locationId, inactiveDivisionId, executive),
      "responsible_division_inactive",
    );
    await expectDomainConflict(
      fixture().service.listAssignmentAssigneeOptions(
        locationId,
        inactiveMappingDivisionId,
        executive,
      ),
      "responsible_division_mapping_inactive",
    );
    await expectDomainConflict(
      fixture(false).service.listAssignmentAssigneeOptions(locationId, diningDivisionId, executive),
      "responsible_division_location_inactive",
    );
  });

  it("rejects malformed query IDs with a safe validation response", async () => {
    await expect(
      fixture().service.listAssignmentAssigneeOptions("invalid", "invalid", executive),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("does not turn assignee membership into manager authority", async () => {
    const current = fixture();
    current.eligibility.seedMemoryMemberships([membership(staff.userId)]);
    await expect(
      current.service.listAssignmentAssigneeOptions(locationId, diningDivisionId, staff),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("new Task division eligibility validation in memory", () => {
  it.each(assignmentPaths)("accepts exact active membership through %s", async (path) => {
    const current = fixture();
    current.eligibility.seedMemoryMemberships([membership(technicalUserId)]);
    await expect(
      createThroughPath(current, path, technicalUserId, diningDivisionId),
    ).resolves.toMatchObject({
      assigneeId: technicalUserId,
      responsibleDivisionId: diningDivisionId,
    });
  });

  it.each(assignmentPaths)("rejects missing exact membership through %s", async (path) => {
    const current = fixture();
    current.eligibility.seedMemoryMemberships([]);
    await expectDomainConflict(
      createThroughPath(current, path, technicalUserId, diningDivisionId),
      "assignee_not_eligible_for_division",
    );
    expect(await current.repository.listTasks()).toHaveLength(0);
    expect((await current.audit.list()).some((event) => event.action === "task.assigned")).toBe(
      false,
    );
  });

  it.each([
    ["other Location", membership(technicalUserId, otherLocationId, diningDivisionId)],
    ["other Division", membership(technicalUserId, locationId, technicalDivisionId)],
    ["inactive", membership(technicalUserId, locationId, diningDivisionId, false)],
  ])("rejects an %s membership", async (_label, seededMembership) => {
    const current = fixture();
    current.eligibility.seedMemoryMemberships([seededMembership]);
    await expectDomainConflict(
      createThroughPath(current, "direct-create", technicalUserId, diningDivisionId),
      "assignee_not_eligible_for_division",
    );
  });

  it.each([
    ["inactive user", ["TECHNICAL"] as RoleCode[], false],
    ["old excluded role", ["EXTERNAL_PARTNER"] as RoleCode[], true],
  ])("preserves the existing assignable-user rejection for %s", async (_label, roles, active) => {
    const current = fixture();
    const userId = await addUser(current, `Neeligibil ${_label}`, roles, active);
    current.eligibility.seedMemoryMemberships([membership(userId)]);
    await expect(
      createThroughPath(current, "direct-create", userId, diningDivisionId),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await current.repository.listTasks()).toHaveLength(0);
  });

  it.each(assignmentPaths)(
    "rejects new assignment through %s when Division is omitted",
    async (path) => {
      const current = fixture();
      current.eligibility.seedMemoryMemberships([]);
      await expect(createThroughPath(current, path, technicalUserId)).rejects.toBeInstanceOf(BadRequestException);
      expect(await current.repository.listTasks()).toEqual([]);
    },
  );
});
