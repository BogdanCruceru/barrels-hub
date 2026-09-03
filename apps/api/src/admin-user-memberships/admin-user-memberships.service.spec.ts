import type { AdminUserMembershipDto, AuthPrincipal } from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseTransaction } from "../database/database.service";
import {
  type AdminUserMembershipsRepository,
  UserMembershipTripleConflictError,
} from "./admin-user-memberships.repository";
import { AdminUserMembershipsService } from "./admin-user-memberships.service";

const now = "2026-09-03T10:00:00.000Z";
const later = "2026-09-03T10:01:00.000Z";
const executiveId = "10000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const inactiveUserId = "10000000-0000-4000-8000-000000000003";
const otherUserId = "10000000-0000-4000-8000-000000000004";
const locationId = "20000000-0000-4000-8000-000000000001";
const inactiveLocationId = "20000000-0000-4000-8000-000000000002";
const divisionId = "30000000-0000-4000-8000-000000000001";
const inactiveDivisionId = "30000000-0000-4000-8000-000000000002";
const mappingId = "40000000-0000-4000-8000-000000000001";
const membershipId = "50000000-0000-4000-8000-000000000001";
const inactiveMembershipId = "50000000-0000-4000-8000-000000000002";
const otherMembershipId = "50000000-0000-4000-8000-000000000003";

const executive: AuthPrincipal = {
  displayName: "Executive",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId: executiveId,
};

const staff: AuthPrincipal = {
  ...executive,
  roles: ["STAFF"],
  userId: otherUserId,
};

function membership(
  overrides: Partial<AdminUserMembershipDto> & Pick<AdminUserMembershipDto, "id">,
): AdminUserMembershipDto {
  return {
    active: true,
    createdAt: now,
    divisionId,
    locationId,
    updatedAt: now,
    userId,
    ...overrides,
  };
}

function required<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("Required test fixture is missing.");
  return value;
}

class FakeRepository {
  users = [
    { active: true, id: userId, locationIds: [locationId] },
    { active: false, id: inactiveUserId, locationIds: [inactiveLocationId] },
    { active: true, id: otherUserId, locationIds: [locationId] },
  ];
  locations = [
    { active: true, id: locationId },
    { active: false, id: inactiveLocationId },
  ];
  divisions = [
    { active: true, id: divisionId },
    { active: false, id: inactiveDivisionId },
  ];
  mappings = [
    { active: true, divisionId, id: mappingId, locationId },
    {
      active: false,
      divisionId,
      id: "40000000-0000-4000-8000-000000000002",
      locationId: inactiveLocationId,
    },
  ];
  memberships = [
    membership({ id: membershipId }),
    membership({ active: false, id: inactiveMembershipId, locationId: inactiveLocationId }),
    membership({ id: otherMembershipId, userId: otherUserId }),
  ];
  concurrentMembership: AdminUserMembershipDto | undefined;
  failNextUnique = false;
  accessCount = 0;
  lastCreateInput:
    | { divisionId: string; id: string; locationId: string; userId: string }
    | undefined;
  readonly transactionExecutor = {
    query: async () => ({ rows: [] }),
  } as unknown as DatabaseTransaction;

  async transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    this.accessCount += 1;
    const before = structuredClone(this.memberships);
    try {
      return await work(this.transactionExecutor);
    } catch (error) {
      this.memberships = before;
      throw error;
    }
  }

  async listByUserId(requestedUserId: string): Promise<AdminUserMembershipDto[]> {
    this.accessCount += 1;
    return structuredClone(
      this.memberships
        .filter((item) => item.userId === requestedUserId)
        .sort(
          (left, right) =>
            left.locationId.localeCompare(right.locationId) ||
            left.divisionId.localeCompare(right.divisionId) ||
            left.id.localeCompare(right.id),
        ),
    );
  }

  async findByIdForUpdate(id: string): Promise<AdminUserMembershipDto | undefined> {
    this.accessCount += 1;
    const item = this.memberships.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findByTriple(
    requestedUserId: string,
    requestedLocationId: string,
    requestedDivisionId: string,
  ): Promise<AdminUserMembershipDto | undefined> {
    this.accessCount += 1;
    const item =
      this.memberships.find(
        (candidate) =>
          candidate.userId === requestedUserId &&
          candidate.locationId === requestedLocationId &&
          candidate.divisionId === requestedDivisionId,
      ) ??
      (this.concurrentMembership?.userId === requestedUserId &&
      this.concurrentMembership.locationId === requestedLocationId &&
      this.concurrentMembership.divisionId === requestedDivisionId
        ? this.concurrentMembership
        : undefined);
    return item ? structuredClone(item) : undefined;
  }

  async create(input: {
    divisionId: string;
    id: string;
    locationId: string;
    userId: string;
  }): Promise<AdminUserMembershipDto> {
    this.accessCount += 1;
    this.lastCreateInput = structuredClone(input);
    if (this.failNextUnique) {
      this.failNextUnique = false;
      throw new UserMembershipTripleConflictError();
    }
    const saved = membership(input);
    this.memberships.push(saved);
    return structuredClone(saved);
  }

  async setActive(id: string, active: boolean): Promise<AdminUserMembershipDto | undefined> {
    this.accessCount += 1;
    const item = this.memberships.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.active = active;
    item.updatedAt = later;
    return structuredClone(item);
  }

  async findUserById(id: string): Promise<(typeof this.users)[number] | undefined> {
    this.accessCount += 1;
    const item = this.users.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findLocationById(id: string): Promise<(typeof this.locations)[number] | undefined> {
    this.accessCount += 1;
    const item = this.locations.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findDivisionById(id: string): Promise<(typeof this.divisions)[number] | undefined> {
    this.accessCount += 1;
    const item = this.divisions.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findLocationDivisionByPair(
    requestedLocationId: string,
    requestedDivisionId: string,
  ): Promise<{ active: boolean; id: string } | undefined> {
    this.accessCount += 1;
    const item = this.mappings.find(
      (candidate) =>
        candidate.locationId === requestedLocationId &&
        candidate.divisionId === requestedDivisionId,
    );
    return item ? { active: item.active, id: item.id } : undefined;
  }
}

interface RecordedAudit {
  event: Omit<AuditEvent, "id" | "occurredAt">;
  transaction?: DatabaseTransaction;
}

class FakeAudit {
  readonly events: RecordedAudit[] = [];
  fail = false;

  async record(
    event: Omit<AuditEvent, "id" | "occurredAt">,
    transaction?: DatabaseTransaction,
  ): Promise<AuditEvent> {
    if (this.fail) throw new Error("audit unavailable");
    this.events.push({ event, transaction });
    return { ...event, id: crypto.randomUUID(), occurredAt: now };
  }
}

function createService(): {
  audit: FakeAudit;
  repository: FakeRepository;
  service: AdminUserMembershipsService;
} {
  const audit = new FakeAudit();
  const repository = new FakeRepository();
  return {
    audit,
    repository,
    service: new AdminUserMembershipsService(
      audit as unknown as AuditService,
      new AuthorizationService(),
      repository as unknown as AdminUserMembershipsRepository,
    ),
  };
}

async function expectDomainError(
  work: Promise<unknown>,
  type: typeof BadRequestException | typeof ConflictException | typeof NotFoundException,
  errorCode: string,
): Promise<Record<string, unknown>> {
  const caught = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(type);
  if (!(caught instanceof type)) return {};
  const response = caught.getResponse();
  expect(response).toMatchObject({ error: errorCode });
  return response as Record<string, unknown>;
}

describe("AdminUserMembershipsService authorization and list", () => {
  it("allows an Executive and lists active and inactive rows only for the requested user", async () => {
    const { service } = createService();
    const result = await service.list(userId, executive);

    expect(result.map((item) => item.id)).toEqual([membershipId, inactiveMembershipId]);
    expect(result.map((item) => item.active)).toEqual([true, false]);
    expect(result.every((item) => item.userId === userId)).toBe(true);
  });

  it("rejects a non-Executive before validation or repository access", async () => {
    const { repository, service } = createService();
    await expect(service.create("invalid", {}, staff)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.accessCount).toBe(0);
  });

  it("returns the user-not-found contract and permits listing an inactive user", async () => {
    const { service } = createService();
    await expectDomainError(
      service.list("10000000-0000-4000-8000-000000000099", executive),
      NotFoundException,
      "user_not_found",
    );
    await expect(service.list(inactiveUserId, executive)).resolves.toEqual([]);
  });

  it("validates route IDs after authorization", async () => {
    const { service } = createService();
    await expectDomainError(
      service.list("invalid", executive),
      BadRequestException,
      "validation_failed",
    );
    await expectDomainError(
      service.activate(userId, "invalid", executive),
      BadRequestException,
      "validation_failed",
    );
  });
});

describe("AdminUserMembershipsService create", () => {
  it("creates an active row with a server UUID, atomic audit, and no legacy auth mutation", async () => {
    const { audit, repository, service } = createService();
    repository.memberships = [];
    const usersBefore = structuredClone(repository.users);
    const principalBefore = structuredClone(executive);

    const saved = await service.create(userId, { divisionId, locationId }, executive);

    expect(saved).toMatchObject({ active: true, divisionId, locationId, userId });
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(repository.lastCreateInput?.id).toBe(saved.id);
    expect(repository.users).toEqual(usersBefore);
    expect(executive).toEqual(principalBefore);
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toEqual({
      event: {
        action: "user_membership.created",
        actorId: executive.userId,
        metadata: { active: true, divisionId, locationId, userId },
        resourceId: saved.id,
        resourceType: "user_membership",
      },
      transaction: repository.transactionExecutor,
    });
  });

  it.each([
    { active: true, divisionId, id: "50000000-0000-4000-8000-000000000099", locationId },
    { active: true, divisionId, locationId, userId },
    { active: false, divisionId, locationId },
    { divisionId, locationId, unknown: true },
  ])("rejects forbidden create fields %#", async (input) => {
    const { service } = createService();
    await expectDomainError(
      service.create(userId, input, executive),
      BadRequestException,
      "validation_failed",
    );
  });

  it("requires an active user", async () => {
    const { service } = createService();
    await expectDomainError(
      service.create(inactiveUserId, { divisionId, locationId }, executive),
      ConflictException,
      "membership_user_inactive",
    );
  });

  it.each([
    ["location", { divisionId, locationId: "20000000-0000-4000-8000-000000000099" }],
    ["division", { divisionId: "30000000-0000-4000-8000-000000000099", locationId }],
  ])("returns the %s-not-found contract", async (kind, input) => {
    const { service } = createService();
    await expectDomainError(
      service.create(userId, input, executive),
      NotFoundException,
      `${kind}_not_found`,
    );
  });

  it.each([
    [{ divisionId, locationId: inactiveLocationId }],
    [{ divisionId: inactiveDivisionId, locationId }],
  ])("rejects an inactive location or division", async (input) => {
    const { service } = createService();
    await expectDomainError(
      service.create(userId, input, executive),
      ConflictException,
      "membership_parent_inactive",
    );
  });

  it.each(["missing", "inactive"])("rejects an %s mapping", async (state) => {
    const { repository, service } = createService();
    if (state === "missing") repository.mappings = [];
    else required(repository.mappings[0]).active = false;
    repository.memberships = [];

    await expectDomainError(
      service.create(userId, { divisionId, locationId }, executive),
      ConflictException,
      "membership_mapping_unavailable",
    );
  });

  it("rejects an existing active triple", async () => {
    const { repository, service } = createService();
    const before = structuredClone(repository.memberships);
    await expectDomainError(
      service.create(userId, { divisionId, locationId }, executive),
      ConflictException,
      "membership_already_active",
    );
    expect(repository.memberships).toEqual(before);
  });

  it("reports the existing inactive UUID without reactivating or inserting", async () => {
    const { repository, service } = createService();
    repository.memberships = [membership({ active: false, id: inactiveMembershipId })];
    const before = structuredClone(repository.memberships);
    const response = await expectDomainError(
      service.create(userId, { divisionId, locationId }, executive),
      ConflictException,
      "membership_inactive_exists",
    );

    expect(response.existingMembershipId).toBe(inactiveMembershipId);
    expect(repository.memberships).toEqual(before);
    expect(repository.lastCreateInput).toBeUndefined();
  });

  it.each([true, false])(
    "maps a concurrent unique violation after rereading the winning row (active=%s)",
    async (active) => {
      const { repository, service } = createService();
      repository.memberships = [];
      repository.failNextUnique = true;
      repository.concurrentMembership = membership({
        active,
        id: "50000000-0000-4000-8000-000000000099",
      });

      await expectDomainError(
        service.create(userId, { divisionId, locationId }, executive),
        ConflictException,
        active ? "membership_already_active" : "membership_inactive_exists",
      );
    },
  );
});

describe("AdminUserMembershipsService lifecycle", () => {
  it("deactivates the same UUID and records the transition audit", async () => {
    const { audit, repository, service } = createService();
    const saved = await service.deactivate(userId, membershipId, executive);

    expect(saved).toMatchObject({ active: false, id: membershipId });
    expect(repository.memberships).toHaveLength(3);
    expect(audit.events[0]).toMatchObject({
      event: {
        action: "user_membership.deactivated",
        metadata: { active: false, divisionId, locationId, previousActive: true, userId },
        resourceId: membershipId,
        resourceType: "user_membership",
      },
      transaction: repository.transactionExecutor,
    });
  });

  it("rejects an already inactive membership", async () => {
    const { service } = createService();
    await expectDomainError(
      service.deactivate(userId, inactiveMembershipId, executive),
      ConflictException,
      "membership_already_inactive",
    );
  });

  it("deactivates even when the user, parents, and mapping are inactive", async () => {
    const { repository, service } = createService();
    required(repository.users.find((user) => user.id === userId)).active = false;
    required(repository.locations.find((location) => location.id === locationId)).active = false;
    required(repository.divisions.find((division) => division.id === divisionId)).active = false;
    required(repository.mappings[0]).active = false;

    await expect(service.deactivate(userId, membershipId, executive)).resolves.toMatchObject({
      active: false,
      id: membershipId,
    });
  });

  it.each([otherMembershipId, "50000000-0000-4000-8000-000000000099"])(
    "returns the same not-found contract for mismatched and absent membership IDs",
    async (requestedMembershipId) => {
      const { service } = createService();
      await expectDomainError(
        service.deactivate(userId, requestedMembershipId, executive),
        NotFoundException,
        "user_membership_not_found",
      );
    },
  );

  it("reactivates the same UUID after current-state validation and audits it", async () => {
    const { audit, repository, service } = createService();
    required(repository.memberships[0]).active = false;

    const saved = await service.activate(userId, membershipId, executive);

    expect(saved).toMatchObject({ active: true, id: membershipId });
    expect(repository.memberships).toHaveLength(3);
    expect(audit.events[0]).toMatchObject({
      event: {
        action: "user_membership.activated",
        metadata: { active: true, divisionId, locationId, previousActive: false, userId },
        resourceId: membershipId,
        resourceType: "user_membership",
      },
      transaction: repository.transactionExecutor,
    });
  });

  it("rejects an already active membership", async () => {
    const { service } = createService();
    await expectDomainError(
      service.activate(userId, membershipId, executive),
      ConflictException,
      "membership_already_active",
    );
  });

  it("revalidates that the user is active", async () => {
    const { repository, service } = createService();
    required(repository.memberships[0]).active = false;
    required(repository.users.find((user) => user.id === userId)).active = false;
    await expectDomainError(
      service.activate(userId, membershipId, executive),
      ConflictException,
      "membership_user_inactive",
    );
  });

  it.each(["location", "division"])("revalidates the active %s", async (kind) => {
    const { repository, service } = createService();
    required(repository.memberships[0]).active = false;
    if (kind === "location") required(repository.locations[0]).active = false;
    else required(repository.divisions[0]).active = false;

    await expectDomainError(
      service.activate(userId, membershipId, executive),
      ConflictException,
      "membership_parent_inactive",
    );
  });

  it.each(["missing", "inactive"])("revalidates an %s mapping", async (state) => {
    const { repository, service } = createService();
    required(repository.memberships[0]).active = false;
    if (state === "missing") repository.mappings = [];
    else required(repository.mappings[0]).active = false;

    await expectDomainError(
      service.activate(userId, membershipId, executive),
      ConflictException,
      "membership_mapping_unavailable",
    );
  });

  it("rolls back create and lifecycle mutations when audit persistence fails", async () => {
    const create = createService();
    create.repository.memberships = [];
    create.audit.fail = true;
    await expect(
      create.service.create(userId, { divisionId, locationId }, executive),
    ).rejects.toThrow("audit unavailable");
    expect(create.repository.memberships).toEqual([]);

    const lifecycle = createService();
    lifecycle.audit.fail = true;
    const before = structuredClone(lifecycle.repository.memberships);
    await expect(lifecycle.service.deactivate(userId, membershipId, executive)).rejects.toThrow(
      "audit unavailable",
    );
    expect(lifecycle.repository.memberships).toEqual(before);
  });
});
