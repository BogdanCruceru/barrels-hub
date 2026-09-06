import {
  type AuthPrincipal,
  assignmentDecisionSchema,
  createWorkRequestSchema,
  directAssignmentSchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  RequestMethod,
} from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import {
  AdminTaskResponsibleDivisionRepository,
  type ResponsibleDivisionMemoryCatalog,
} from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const technicalUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const alphaDivisionId = "90000000-0000-4000-8000-000000000011";
const betaDivisionId = "90000000-0000-4000-8000-000000000012";
const inactiveDivisionId = "90000000-0000-4000-8000-000000000013";
const inactiveMappingDivisionId = "90000000-0000-4000-8000-000000000014";
const crossLocationDivisionId = "90000000-0000-4000-8000-000000000015";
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
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
};

const staff: AuthPrincipal = {
  displayName: "Staff",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

function catalog(locationActive = true): ResponsibleDivisionMemoryCatalog {
  return {
    divisions: [
      { active: true, code: "ALPHA", id: alphaDivisionId, name: "Zonă Alpha" },
      { active: true, code: "BETA", id: betaDivisionId, name: "Atelier Beta" },
      { active: false, code: "INACTIVE", id: inactiveDivisionId, name: "Inactivă" },
      {
        active: true,
        code: "MAP_INACTIVE",
        id: inactiveMappingDivisionId,
        name: "Mapping inactiv",
      },
      {
        active: true,
        code: "CROSS",
        id: crossLocationDivisionId,
        name: "Altă locație",
      },
    ],
    locations: [
      { active: locationActive, id: locationId },
      { active: true, id: otherLocationId },
    ],
    mappings: [
      { active: true, divisionId: alphaDivisionId, locationId },
      { active: true, divisionId: betaDivisionId, locationId },
      { active: true, divisionId: inactiveDivisionId, locationId },
      { active: false, divisionId: inactiveMappingDivisionId, locationId },
      { active: true, divisionId: crossLocationDivisionId, locationId: otherLocationId },
    ],
  };
}

interface Fixture {
  audit: AuditService;
  outbox: OutboxService;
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
  const repository = new WorkRequestsRepository(database);
  const responsibleDivisions = new AdminTaskResponsibleDivisionRepository(database, repository);
  responsibleDivisions.seedMemoryCatalog(catalog(locationActive));
  const assignmentEligibility = new AssignmentEligibilityRepository(database);
  assignmentEligibility.seedMemoryMemberships(
    [technicalUserId, executive.userId].flatMap((userId) =>
      [alphaDivisionId, betaDivisionId].map((divisionId) => ({
        active: true,
        divisionId,
        locationId,
        userId,
      })),
    ),
  );
  return {
    audit,
    outbox,
    repository,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      repository,
      new IdentityService(config),
      undefined,
      responsibleDivisions,
      assignmentEligibility,
    ),
  };
}

function directProblemInput(title: string) {
  return {
    assigneeId: technicalUserId,
    description: "Problemă atribuită direct.",
    dueAt,
    kind: "PROBLEM_REPORT" as const,
    locationId,
    title,
  };
}

function reportedProblemInput(title: string, recommended = false) {
  return {
    description: "Problemă raportată pentru atribuire.",
    kind: "PROBLEM_REPORT" as const,
    locationId,
    recommendedAssigneeId: recommended ? technicalUserId : undefined,
    title,
  };
}

type AssignmentPath = "direct-create" | "assign" | "approve" | "change";

const assignmentPaths: AssignmentPath[] = ["direct-create", "assign", "approve", "change"];
const unavailableSelections = [
  [inactiveDivisionId, "responsible_division_inactive", true],
  [inactiveMappingDivisionId, "responsible_division_mapping_inactive", true],
  [crossLocationDivisionId, "responsible_division_not_mapped_to_location", true],
  [alphaDivisionId, "responsible_division_location_inactive", false],
] as const;
const invalidPathCases = assignmentPaths.flatMap((path) =>
  unavailableSelections.map(
    ([divisionId, code, locationActive]) => [path, divisionId, code, locationActive] as const,
  ),
);

async function createThroughPath(
  current: Fixture,
  path: AssignmentPath,
  responsibleDivisionId?: string,
) {
  const key = `${path}-${responsibleDivisionId ?? "omitted"}`;
  if (path === "direct-create") {
    const request = await current.service.create(
      { ...directProblemInput(key), responsibleDivisionId },
      key,
      executive,
    );
    return taskForRequest(current.repository, request.id);
  }

  const request = await current.service.create(
    reportedProblemInput(key, path === "approve" || path === "change"),
    key,
    staff,
  );
  if (path === "assign") {
    await current.service.assignDirectly(
      request.id,
      { assigneeId: technicalUserId, dueAt, responsibleDivisionId },
      executive,
    );
  } else if (path === "approve") {
    await current.service.decideAssignment(
      request.id,
      { action: "APPROVE", dueAt, responsibleDivisionId },
      executive,
    );
  } else {
    await current.service.decideAssignment(
      request.id,
      {
        action: "CHANGE",
        assigneeId: executive.userId,
        dueAt,
        responsibleDivisionId,
      },
      executive,
    );
  }
  return taskForRequest(current.repository, request.id);
}

async function taskForRequest(repository: WorkRequestsRepository, requestId: string) {
  const task = (await repository.listTasks()).find(
    (candidate) => candidate.sourceRequestId === requestId,
  );
  if (!task) throw new Error("Taskul de test lipsește.");
  return task;
}

async function expectDomainError(
  operation: Promise<unknown>,
  type: typeof BadRequestException | typeof ConflictException | typeof ForbiddenException,
  code: string,
): Promise<void> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(type);
  expect((error as BadRequestException).getResponse()).toMatchObject({ error: code });
}

describe("new Task responsible Division contracts", () => {
  it("keeps the field optional, validates UUIDs, and excludes it from REJECT", () => {
    const createInput = directProblemInput("Contract create");
    expect(createWorkRequestSchema.safeParse(createInput).success).toBe(true);
    expect(
      createWorkRequestSchema.safeParse({ ...createInput, responsibleDivisionId: alphaDivisionId })
        .success,
    ).toBe(true);
    expect(
      createWorkRequestSchema.safeParse({ ...createInput, responsibleDivisionId: "invalid" })
        .success,
    ).toBe(false);

    expect(directAssignmentSchema.safeParse({ assigneeId: technicalUserId, dueAt }).success).toBe(
      true,
    );
    expect(
      directAssignmentSchema.safeParse({
        assigneeId: technicalUserId,
        dueAt,
        responsibleDivisionId: alphaDivisionId,
      }).success,
    ).toBe(true);
    expect(assignmentDecisionSchema.safeParse({ action: "APPROVE", dueAt }).success).toBe(true);
    expect(
      assignmentDecisionSchema.safeParse({
        action: "CHANGE",
        assigneeId: technicalUserId,
        dueAt,
        responsibleDivisionId: alphaDivisionId,
      }).success,
    ).toBe(true);
    expect(
      assignmentDecisionSchema.safeParse({
        action: "REJECT",
        reason: "Respins",
        responsibleDivisionId: alphaDivisionId,
      }).success,
    ).toBe(false);
  });
});

describe("WorkRequestsController assignment Division route", () => {
  it("uses the dedicated read route before the dynamic request route", () => {
    const handler = WorkRequestsController.prototype.assignmentDivisionOptions;
    expect(Reflect.getMetadata(PATH_METADATA, WorkRequestsController)).toBe("requests");
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe("assignment-options/divisions");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
  });
});

describe("new Task responsible Division assignment", () => {
  it("returns only active mapped options in deterministic order to current assignment managers", async () => {
    const current = fixture();
    const expected = [
      { code: "BETA", divisionId: betaDivisionId, name: "Atelier Beta" },
      { code: "ALPHA", divisionId: alphaDivisionId, name: "Zonă Alpha" },
    ];

    await expect(
      current.service.listAssignmentDivisionOptions(locationId, executive),
    ).resolves.toEqual(expected);
    await expect(
      current.service.listAssignmentDivisionOptions(locationId, divisionManager),
    ).resolves.toEqual(expected);
    await expect(
      current.service.listAssignmentDivisionOptions(locationId, staff),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      current.service.listAssignmentDivisionOptions(otherLocationId, executive),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects malformed and inactive option locations without exposing catalog data", async () => {
    await expectDomainError(
      fixture().service.listAssignmentDivisionOptions("invalid", executive),
      BadRequestException,
      "responsible_division_invalid",
    );
    await expectDomainError(
      fixture(false).service.listAssignmentDivisionOptions(locationId, executive),
      ConflictException,
      "responsible_division_location_inactive",
    );
  });

  it.each(assignmentPaths)(
    "persists the explicit Division through %s without inference",
    async (path) => {
      const current = fixture();
      const task = await createThroughPath(current, path, betaDivisionId);

      expect(task.responsibleDivisionId).toBe(betaDivisionId);
      expect(task).toMatchObject({ locationId, status: "ASSIGNED" });
    },
  );

  it.each(assignmentPaths)(
    "rejects %s without an explicit Division and creates no Task",
    async (path) => {
      const current = fixture();
      await expect(createThroughPath(current, path)).rejects.toMatchObject({
        response: { error: "responsible_division_required" },
      });
      expect(await current.repository.listTasks()).toHaveLength(0);
      for (const request of await current.repository.list()) {
        expect(request.assignedTaskId).toBeUndefined();
      }
      expect((await current.audit.list()).filter(event => event.action === "task.assigned")).toHaveLength(0);
      expect((await current.outbox.list()).filter(event => event.type === "task.assigned")).toHaveLength(0);
    },
  );

  it("enriches only task.assigned audit metadata and leaves outbox semantics unchanged", async () => {
    const current = fixture();
    const request = await current.service.create(
      { ...directProblemInput("Audit Division"), responsibleDivisionId: alphaDivisionId },
      "audit-division",
      executive,
    );
    const task = await taskForRequest(current.repository, request.id);
    const taskAudit = (await current.audit.list()).filter((event) => event.resourceId === task.id);
    const taskOutbox = (await current.outbox.list()).filter(
      (event) => event.aggregateId === task.id,
    );

    expect(taskAudit).toHaveLength(1);
    expect(taskAudit[0]).toMatchObject({
      action: "task.assigned",
      metadata: {
        responsibleDivisionCode: "ALPHA",
        responsibleDivisionId: alphaDivisionId,
      },
    });
    expect(taskAudit.some((event) => event.action.startsWith("task.responsible_division_"))).toBe(
      false,
    );
    expect(taskOutbox).toHaveLength(1);
    expect(taskOutbox[0]?.payload).not.toHaveProperty("responsibleDivisionId");
    expect(request).not.toHaveProperty("responsibleDivisionId");
  });

  it.each(invalidPathCases)(
    "rejects %s with unavailable selection %s without partial workflow mutation",
    async (path, divisionId, code, locationActive) => {
      const current = fixture(locationActive);
      await expectDomainError(
        createThroughPath(current, path, divisionId),
        ConflictException,
        code,
      );

      const requests = await current.repository.list();
      expect(requests).toHaveLength(path === "direct-create" ? 0 : 1);
      expect(await current.repository.listTasks()).toHaveLength(0);
      if (requests[0]) {
        expect(requests[0].assignedTaskId).toBeUndefined();
        if (path === "approve" || path === "change") {
          expect(requests[0]).toMatchObject({
            assignmentProposal: { status: "PENDING" },
            status: "AWAITING_ASSIGNMENT_APPROVAL",
          });
        } else {
          expect(requests[0].status).toBe("AWAITING_TRIAGE");
        }
      }
      expect((await current.audit.list()).some((event) => event.action === "task.assigned")).toBe(
        false,
      );
    },
  );

  it("does not let a reporter use a Division selection as assignment authority", async () => {
    const current = fixture();
    await expect(
      current.service.create(
        {
          ...reportedProblemInput("Unauthorized selection", true),
          responsibleDivisionId: alphaDivisionId,
        },
        "unauthorized-selection",
        staff,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(await current.repository.list()).toHaveLength(0);
    expect(await current.repository.listTasks()).toHaveLength(0);
  });
});
