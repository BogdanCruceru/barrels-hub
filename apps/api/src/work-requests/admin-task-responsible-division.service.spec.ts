import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, TaskStatus, WorkRequestDto } from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it } from "vitest";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import {
  AdminTaskResponsibleDivisionRepository,
  type ResponsibleDivisionMemoryCatalog,
} from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { WorkRequestsRepository } from "./work-requests.repository";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const alphaDivisionId = "90000000-0000-4000-8000-000000000001";
const betaDivisionId = "90000000-0000-4000-8000-000000000002";
const inactiveDivisionId = "90000000-0000-4000-8000-000000000003";
const inactiveMappingDivisionId = "90000000-0000-4000-8000-000000000004";
const crossLocationDivisionId = "90000000-0000-4000-8000-000000000005";

const executive: AuthPrincipal = {
  displayName: "Executive",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "10000000-0000-4000-8000-000000000001",
};

function catalog(
  overrides: Partial<ResponsibleDivisionMemoryCatalog> = {},
): ResponsibleDivisionMemoryCatalog {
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
      { active: true, id: locationId },
      { active: true, id: otherLocationId },
    ],
    mappings: [
      { active: true, divisionId: alphaDivisionId, locationId },
      { active: true, divisionId: betaDivisionId, locationId },
      { active: true, divisionId: inactiveDivisionId, locationId },
      { active: false, divisionId: inactiveMappingDivisionId, locationId },
      { active: true, divisionId: crossLocationDivisionId, locationId: otherLocationId },
    ],
    ...overrides,
  };
}

function task(status: TaskStatus = "ASSIGNED", overrides: Partial<TaskDto> = {}): TaskDto {
  const createdAt = "2026-09-03T08:00:00.000Z";
  return {
    assigneeId: "20000000-0000-4000-8000-000000000001",
    assigneeName: "Operator",
    blockedReviewAt: null,
    code: `TASK-${status}`,
    createdAt,
    description: "Descriere operațională care trebuie păstrată.",
    dueAt: "2026-09-10T08:00:00.000Z",
    id: randomUUID(),
    locationId,
    sourceRequestCode: `REQ-${status}`,
    sourceRequestId: randomUUID(),
    status,
    title: "Task de clasificare",
    updatedAt: "2026-09-03T09:00:00.000Z",
    ...(status === "RESOLVED"
      ? {
          resolutionNotes: "Rezolvat fără schimbări de clasificare.",
          resolvedAt: "2026-09-03T08:45:00.000Z",
        }
      : {}),
    ...(status === "ADMIN_CLOSED"
      ? {
          closedAt: "2026-09-03T08:50:00.000Z",
          closedById: executive.userId,
          closureReason: "Închidere administrativă existentă.",
        }
      : {}),
    ...overrides,
  };
}

function requestFor(taskDto: TaskDto): WorkRequestDto {
  return {
    assignedTaskId: taskDto.id,
    code: taskDto.sourceRequestCode,
    createdAt: taskDto.createdAt,
    description: "Cerere sursă care trebuie păstrată.",
    id: taskDto.sourceRequestId,
    kind: "PROBLEM_REPORT",
    locationId: taskDto.locationId,
    reporterId: randomUUID(),
    status: taskDto.status === "ADMIN_CLOSED" ? "CLOSED" : "ASSIGNED",
    title: "Cerere sursă",
    updatedAt: taskDto.updatedAt,
  };
}

interface Fixture {
  audit: AuditService;
  repository: AdminTaskResponsibleDivisionRepository;
  service: AdminTaskResponsibleDivisionService;
  workRequests: WorkRequestsRepository;
}

function fixture(audit: AuditService = new AuditService()): Fixture {
  const database = new DatabaseService(new ConfigService({ DATA_STORE: "memory" }));
  const workRequests = new WorkRequestsRepository(database);
  const repository = new AdminTaskResponsibleDivisionRepository(database, workRequests);
  repository.seedMemoryCatalog(catalog());
  const service = new AdminTaskResponsibleDivisionService(
    audit,
    new AuthorizationService(),
    repository,
  );
  return { audit, repository, service, workRequests };
}

async function expectDomainError(
  operation: Promise<unknown>,
  type:
    | typeof BadRequestException
    | typeof ConflictException
    | typeof ForbiddenException
    | typeof NotFoundException,
  code: string,
): Promise<void> {
  try {
    await operation;
    throw new Error("Expected operation to fail.");
  } catch (error) {
    expect(error).toBeInstanceOf(type);
    expect((error as BadRequestException).getResponse()).toMatchObject({ error: code });
  }
}

describe("AdminTaskResponsibleDivisionService in-memory", () => {
  let current: Fixture;

  beforeEach(() => {
    current = fixture();
  });

  it("allows only Executive Manager and never derives authority from Division Manager status", async () => {
    const saved = task();
    await current.workRequests.saveTask(saved);
    await expect(current.service.options(saved.id, executive)).resolves.toMatchObject({
      taskId: saved.id,
    });

    for (const roles of [["STAFF"], ["DIVISION_MANAGER"]] as AuthPrincipal["roles"][]) {
      await expectDomainError(
        current.service.classify(
          saved.id,
          { responsibleDivisionId: alphaDivisionId },
          { ...executive, roles },
        ),
        ForbiddenException,
        "responsible_division_forbidden",
      );
    }
  });

  it("uses safe not-found behavior for out-of-scope Task options and classification", async () => {
    const saved = task("ASSIGNED", { locationId: otherLocationId });
    await current.workRequests.saveTask(saved);
    await expectDomainError(
      current.service.options(saved.id, executive),
      NotFoundException,
      "task_not_found",
    );
    await expectDomainError(
      current.service.classify(
        saved.id,
        { responsibleDivisionId: crossLocationDivisionId },
        executive,
      ),
      NotFoundException,
      "task_not_found",
    );
  });

  it("uses the domain validation and safe not-found contracts for invalid or absent Tasks", async () => {
    await expectDomainError(
      current.service.options("not-a-uuid", executive),
      BadRequestException,
      "responsible_division_invalid",
    );
    await expectDomainError(
      current.service.classify(
        randomUUID(),
        { responsibleDivisionId: alphaDivisionId },
        executive,
      ),
      NotFoundException,
      "task_not_found",
    );
  });

  it("returns only active mapped options in deterministic order and no user data", async () => {
    const saved = task("RESOLVED", { responsibleDivisionId: inactiveDivisionId });
    await current.workRequests.saveTask(saved);
    const result = await current.service.options(saved.id, executive);

    expect(result).toEqual({
      currentResponsibleDivision: {
        active: false,
        code: "INACTIVE",
        id: inactiveDivisionId,
        name: "Inactivă",
      },
      locationId,
      options: [
        { code: "BETA", divisionId: betaDivisionId, name: "Atelier Beta" },
        { code: "ALPHA", divisionId: alphaDivisionId, name: "Zonă Alpha" },
      ],
      taskId: saved.id,
    });
    expect(JSON.stringify(result)).not.toContain("displayName");
    expect(JSON.stringify(result)).not.toContain("userId");
  });

  it("sets and changes the division with the minimal audit contract", async () => {
    const saved = task();
    await current.workRequests.saveTask(saved);

    await expect(
      current.service.classify(saved.id, { responsibleDivisionId: alphaDivisionId }, executive),
    ).resolves.toEqual({
      responsibleDivisionCode: "ALPHA",
      responsibleDivisionId: alphaDivisionId,
      responsibleDivisionName: "Zonă Alpha",
      taskId: saved.id,
    });
    await current.service.classify(saved.id, { responsibleDivisionId: betaDivisionId }, executive);

    const events = await current.audit.list();
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.action)).toEqual([
      "task.responsible_division_set",
      "task.responsible_division_changed",
    ]);
    expect(events[0]?.metadata).toEqual({
      locationId,
      newDivisionCode: "ALPHA",
      newDivisionId: alphaDivisionId,
      oldDivisionCode: null,
      oldDivisionId: null,
      taskStatus: "ASSIGNED",
    });
    expect(events[1]?.metadata).toEqual({
      locationId,
      newDivisionCode: "BETA",
      newDivisionId: betaDivisionId,
      oldDivisionCode: "ALPHA",
      oldDivisionId: alphaDivisionId,
      taskStatus: "ASSIGNED",
    });
  });

  it("treats selecting the same current division as a successful no-op even when inactive", async () => {
    const saved = task("RESOLVED", { responsibleDivisionId: inactiveDivisionId });
    await current.workRequests.saveTask(saved);
    const before = await current.workRequests.findTaskById(saved.id);

    await expect(
      current.service.classify(saved.id, { responsibleDivisionId: inactiveDivisionId }, executive),
    ).resolves.toMatchObject({ responsibleDivisionId: inactiveDivisionId });

    expect(await current.workRequests.findTaskById(saved.id)).toEqual(before);
    expect(await current.audit.list()).toHaveLength(0);
  });

  it("rejects null, unknown keys, unknown divisions and unavailable selections without audit", async () => {
    const saved = task();
    await current.workRequests.saveTask(saved);

    await expectDomainError(
      current.service.classify(saved.id, { responsibleDivisionId: null }, executive),
      BadRequestException,
      "responsible_division_invalid",
    );
    await expectDomainError(
      current.service.classify(
        saved.id,
        { responsibleDivisionId: alphaDivisionId, role: "EXECUTIVE_MANAGER" },
        executive,
      ),
      BadRequestException,
      "responsible_division_invalid",
    );
    await expectDomainError(
      current.service.classify(saved.id, { responsibleDivisionId: randomUUID() }, executive),
      BadRequestException,
      "responsible_division_invalid",
    );
    await expectDomainError(
      current.service.classify(
        saved.id,
        { responsibleDivisionId: crossLocationDivisionId },
        executive,
      ),
      ConflictException,
      "responsible_division_not_mapped_to_location",
    );
    await expectDomainError(
      current.service.classify(saved.id, { responsibleDivisionId: inactiveDivisionId }, executive),
      ConflictException,
      "responsible_division_inactive",
    );
    await expectDomainError(
      current.service.classify(
        saved.id,
        { responsibleDivisionId: inactiveMappingDivisionId },
        executive,
      ),
      ConflictException,
      "responsible_division_mapping_inactive",
    );
    expect(await current.audit.list()).toHaveLength(0);
  });

  it.each([
    "ASSIGNED",
    "ACKNOWLEDGED",
    "IN_PROGRESS",
    "BLOCKED",
    "RESOLVED",
    "ADMIN_CLOSED",
  ] as const)("preserves every lifecycle field and the source request for %s", async (status) => {
    const saved = task(status);
    const source = requestFor(saved);
    await current.workRequests.save(source, randomUUID());
    await current.workRequests.saveTask(saved);
    const beforeTask = await current.workRequests.findTaskById(saved.id);
    const beforeRequest = await current.workRequests.findById(source.id);

    await current.service.classify(saved.id, { responsibleDivisionId: alphaDivisionId }, executive);

    const after = await current.workRequests.findTaskById(saved.id);
    expect(after).toEqual({ ...beforeTask, responsibleDivisionId: alphaDivisionId });
    expect(after?.updatedAt).toBe(beforeTask?.updatedAt);
    expect(after?.status).toBe(status);
    expect(await current.workRequests.findById(source.id)).toEqual(beforeRequest);
  });

  it("requires an active location only for an operational Task, not finalized history", async () => {
    current.repository.seedMemoryCatalog(
      catalog({
        locations: [
          { active: false, id: locationId },
          { active: true, id: otherLocationId },
        ],
      }),
    );
    const active = task("IN_PROGRESS");
    const historical = task("ADMIN_CLOSED");
    await current.workRequests.saveTask(active);
    await current.workRequests.saveTask(historical);

    await expectDomainError(
      current.service.classify(active.id, { responsibleDivisionId: alphaDivisionId }, executive),
      ConflictException,
      "responsible_division_location_inactive",
    );
    await expect(
      current.service.classify(
        historical.id,
        { responsibleDivisionId: alphaDivisionId },
        executive,
      ),
    ).resolves.toMatchObject({ responsibleDivisionId: alphaDivisionId });
  });

  it("rolls back the in-memory classification when audit recording fails", async () => {
    const failingAudit = {
      record: async () => {
        throw new Error("audit_failed");
      },
    } as unknown as AuditService;
    current = fixture(failingAudit);
    const saved = task();
    await current.workRequests.saveTask(saved);

    await expect(
      current.service.classify(saved.id, { responsibleDivisionId: alphaDivisionId }, executive),
    ).rejects.toThrow("audit_failed");
    expect(
      (await current.workRequests.findTaskById(saved.id))?.responsibleDivisionId,
    ).toBeUndefined();
  });

  it("serializes concurrent in-memory writes so the last real writer wins with complete audit", async () => {
    const saved = task();
    await current.workRequests.saveTask(saved);
    await Promise.all([
      current.service.classify(saved.id, { responsibleDivisionId: alphaDivisionId }, executive),
      current.service.classify(saved.id, { responsibleDivisionId: betaDivisionId }, executive),
    ]);

    expect((await current.workRequests.findTaskById(saved.id))?.responsibleDivisionId).toBe(
      betaDivisionId,
    );
    expect((await current.audit.list()).map((event) => event.action)).toEqual([
      "task.responsible_division_set",
      "task.responsible_division_changed",
    ]);
  });
});
