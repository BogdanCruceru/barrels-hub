import {
  type AdminDivisionDto,
  type AdminLocationDto,
  type AuthPrincipal,
  type LocationDivisionDto,
  pilotLocations,
} from "@barrels/contracts";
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
import { OrganizationController } from "../organization/organization.controller";
import { OrganizationService } from "../organization/organization.service";
import {
  type AdminOrganizationRepository,
  CatalogCodeConflictError,
  LocationDivisionPairConflictError,
} from "./admin-organization.repository";
import { AdminOrganizationService } from "./admin-organization.service";

const now = "2026-09-03T10:00:00.000Z";
const later = "2026-09-03T10:01:00.000Z";

const executive: AuthPrincipal = {
  displayName: "Executive",
  locationIds: pilotLocations.map((location) => location.id),
  roles: ["EXECUTIVE_MANAGER"],
  userId: "10000000-0000-4000-8000-000000000001",
};

const staff: AuthPrincipal = {
  ...executive,
  roles: ["STAFF"],
  userId: "10000000-0000-4000-8000-000000000002",
};

function location(
  overrides: Partial<AdminLocationDto> & Pick<AdminLocationDto, "code" | "id" | "name">,
): AdminLocationDto {
  return { active: true, createdAt: now, updatedAt: now, ...overrides };
}

function division(
  overrides: Partial<AdminDivisionDto> & Pick<AdminDivisionDto, "code" | "id" | "name">,
): AdminDivisionDto {
  return { active: true, createdAt: now, updatedAt: now, ...overrides };
}

function locationDivision(
  overrides: Partial<LocationDivisionDto> &
    Pick<LocationDivisionDto, "divisionId" | "id" | "locationId">,
): LocationDivisionDto {
  return { active: true, createdAt: now, updatedAt: now, ...overrides };
}

function requiredFixture<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("Required test fixture is missing.");
  return value;
}

class FakeRepository {
  async lockActiveUserRoles(userId: string) {
    return userId === executive.userId ? executive.roles : [];
  }

  locations: AdminLocationDto[] = [
    location({ code: "ACTIVE", id: "20000000-0000-4000-8000-000000000001", name: "Active" }),
    location({
      active: false,
      code: "INACTIVE",
      id: "20000000-0000-4000-8000-000000000002",
      name: "Inactive",
    }),
  ];

  divisions: AdminDivisionDto[] = [
    division({ code: "OPS", id: "30000000-0000-4000-8000-000000000001", name: "Operations" }),
    division({
      active: false,
      code: "OLD",
      id: "30000000-0000-4000-8000-000000000002",
      name: "Old Division",
    }),
  ];

  locationDivisions: LocationDivisionDto[] = [
    locationDivision({
      divisionId: "30000000-0000-4000-8000-000000000001",
      id: "40000000-0000-4000-8000-000000000001",
      locationId: "20000000-0000-4000-8000-000000000001",
    }),
    locationDivision({
      active: false,
      divisionId: "30000000-0000-4000-8000-000000000002",
      id: "40000000-0000-4000-8000-000000000002",
      locationId: "20000000-0000-4000-8000-000000000002",
    }),
  ];

  failNextLocationUnique = false;
  failNextDivisionUnique = false;
  failNextLocationDivisionUnique = false;
  concurrentLocationDivision: LocationDivisionDto | undefined;
  readonly transactionExecutor = {
    query: async () => ({ rows: [] }),
  } as unknown as DatabaseTransaction;

  async transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    const locationsBefore = structuredClone(this.locations);
    const divisionsBefore = structuredClone(this.divisions);
    const locationDivisionsBefore = structuredClone(this.locationDivisions);
    try {
      return await work(this.transactionExecutor);
    } catch (error) {
      this.locations = locationsBefore;
      this.divisions = divisionsBefore;
      this.locationDivisions = locationDivisionsBefore;
      throw error;
    }
  }

  async listLocations(): Promise<AdminLocationDto[]> {
    return structuredClone(this.locations);
  }

  async findLocationById(id: string): Promise<AdminLocationDto | undefined> {
    const item = this.locations.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findLocationByCode(code: string): Promise<AdminLocationDto | undefined> {
    const item = this.locations.find((candidate) => candidate.code === code);
    return item ? structuredClone(item) : undefined;
  }

  async createLocation(input: {
    code: string;
    id: string;
    name: string;
  }): Promise<AdminLocationDto> {
    if (this.failNextLocationUnique) {
      this.failNextLocationUnique = false;
      throw new CatalogCodeConflictError("location");
    }
    const saved = location(input);
    this.locations.push(saved);
    return saved;
  }

  async updateLocationName(id: string, name: string): Promise<AdminLocationDto | undefined> {
    const item = this.locations.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.name = name;
    item.updatedAt = later;
    return structuredClone(item);
  }

  async setLocationActive(id: string, active: boolean): Promise<AdminLocationDto | undefined> {
    const item = this.locations.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.active = active;
    item.updatedAt = later;
    return structuredClone(item);
  }

  async listDivisions(): Promise<AdminDivisionDto[]> {
    return structuredClone(this.divisions);
  }

  async findDivisionById(id: string): Promise<AdminDivisionDto | undefined> {
    const item = this.divisions.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findDivisionByCode(code: string): Promise<AdminDivisionDto | undefined> {
    const item = this.divisions.find((candidate) => candidate.code === code);
    return item ? structuredClone(item) : undefined;
  }

  async createDivision(input: {
    code: string;
    id: string;
    name: string;
  }): Promise<AdminDivisionDto> {
    if (this.failNextDivisionUnique) {
      this.failNextDivisionUnique = false;
      throw new CatalogCodeConflictError("division");
    }
    const saved = division(input);
    this.divisions.push(saved);
    return saved;
  }

  async updateDivisionName(id: string, name: string): Promise<AdminDivisionDto | undefined> {
    const item = this.divisions.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.name = name;
    item.updatedAt = later;
    return structuredClone(item);
  }

  async setDivisionActive(id: string, active: boolean): Promise<AdminDivisionDto | undefined> {
    const item = this.divisions.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.active = active;
    item.updatedAt = later;
    return structuredClone(item);
  }

  async listLocationDivisions(): Promise<LocationDivisionDto[]> {
    return structuredClone(this.locationDivisions);
  }

  async findLocationDivisionById(id: string): Promise<LocationDivisionDto | undefined> {
    const item = this.locationDivisions.find((candidate) => candidate.id === id);
    return item ? structuredClone(item) : undefined;
  }

  async findLocationDivisionByPair(
    locationId: string,
    divisionId: string,
  ): Promise<LocationDivisionDto | undefined> {
    const item =
      this.locationDivisions.find(
        (candidate) => candidate.locationId === locationId && candidate.divisionId === divisionId,
      ) ??
      (this.concurrentLocationDivision?.locationId === locationId &&
      this.concurrentLocationDivision.divisionId === divisionId
        ? this.concurrentLocationDivision
        : undefined);
    return item ? structuredClone(item) : undefined;
  }

  async createLocationDivision(input: {
    divisionId: string;
    id: string;
    locationId: string;
  }): Promise<LocationDivisionDto> {
    if (this.failNextLocationDivisionUnique) {
      this.failNextLocationDivisionUnique = false;
      this.concurrentLocationDivision = locationDivision(input);
      throw new LocationDivisionPairConflictError();
    }
    const saved = locationDivision(input);
    this.locationDivisions.push(saved);
    return structuredClone(saved);
  }

  async setLocationDivisionActive(
    id: string,
    active: boolean,
  ): Promise<LocationDivisionDto | undefined> {
    const item = this.locationDivisions.find((candidate) => candidate.id === id);
    if (!item) return undefined;
    item.active = active;
    item.updatedAt = later;
    return structuredClone(item);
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
  service: AdminOrganizationService;
} {
  const audit = new FakeAudit();
  const repository = new FakeRepository();
  return {
    audit,
    repository,
    service: new AdminOrganizationService(
      audit as unknown as AuditService,
      new AuthorizationService(),
      repository as unknown as AdminOrganizationRepository,
    ),
  };
}

async function expectError(
  work: Promise<unknown>,
  type:
    | typeof BadRequestException
    | typeof ConflictException
    | typeof ForbiddenException
    | typeof NotFoundException,
  errorCode: string,
): Promise<void> {
  const caught = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(type);
  if (!(caught instanceof type)) return;
  expect(caught.getResponse()).toMatchObject({ error: errorCode });
}

describe("AdminOrganizationService authorization", () => {
  it("checks authorization before validating input", async () => {
    const { service } = createService();
    await expectError(
      service.createLocation({ code: "bad code" }, staff),
      ForbiddenException,
      "admin_organization_forbidden",
    );
  });
});

describe("AdminOrganizationService locations", () => {
  it("lists active and inactive locations", async () => {
    const { service } = createService();
    await expect(service.listLocations(executive)).resolves.toMatchObject([
      { active: true, code: "ACTIVE" },
      { active: false, code: "INACTIVE" },
    ]);
  });

  it("creates a location with normalized input, a server UUID, and atomic audit", async () => {
    const { audit, repository, service } = createService();
    const saved = await service.createLocation(
      { code: "  hq_1 ", name: "  Headquarters  " },
      executive,
    );

    expect(saved).toMatchObject({ active: true, code: "HQ_1", name: "Headquarters" });
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(repository.locations).toContainEqual(saved);
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toMatchObject({
      event: {
        action: "location.created",
        metadata: { active: true, code: "HQ_1", name: "Headquarters" },
        resourceId: saved.id,
        resourceType: "location",
      },
      transaction: repository.transactionExecutor,
    });
  });

  it.each([
    { code: "bad-code", name: "Valid" },
    { code: "VALID", name: "   " },
    { code: "VALID", name: ` ${"x".repeat(161)} ` },
  ])("rejects invalid create input %#", async (input) => {
    const { service } = createService();
    await expectError(
      service.createLocation(input, executive),
      BadRequestException,
      "validation_failed",
    );
  });

  it("maps both pre-existing and concurrent unique code conflicts", async () => {
    const first = createService();
    await expectError(
      first.service.createLocation({ code: "active", name: "Duplicate" }, executive),
      ConflictException,
      "location_code_conflict",
    );

    const second = createService();
    second.repository.failNextLocationUnique = true;
    await expectError(
      second.service.createLocation({ code: "RACE", name: "Race" }, executive),
      ConflictException,
      "location_code_conflict",
    );
  });

  it("renames only the name and records previous and new values", async () => {
    const { audit, service } = createService();
    const id = "20000000-0000-4000-8000-000000000001";
    const saved = await service.updateLocation(id, { name: "  Renamed  " }, executive);

    expect(saved).toMatchObject({ code: "ACTIVE", id, name: "Renamed" });
    expect(audit.events[0]?.event).toMatchObject({
      action: "location.updated",
      metadata: { code: "ACTIVE", newName: "Renamed", previousName: "Active" },
    });
  });

  it("rejects immutable or unknown PATCH fields", async () => {
    const { service } = createService();
    await expectError(
      service.updateLocation(
        "20000000-0000-4000-8000-000000000001",
        { code: "CHANGED", name: "Name" },
        executive,
      ),
      BadRequestException,
      "validation_failed",
    );
  });

  it("validates route UUIDs and returns the location not-found contract", async () => {
    const { service } = createService();
    await expectError(
      service.activateLocation("not-a-uuid", executive),
      BadRequestException,
      "validation_failed",
    );
    await expectError(
      service.activateLocation("20000000-0000-4000-8000-000000000099", executive),
      NotFoundException,
      "location_not_found",
    );
  });

  it("deactivates and reactivates the same row and rejects repeated transitions", async () => {
    const { audit, repository, service } = createService();
    const id = "20000000-0000-4000-8000-000000000001";
    const beforeCount = repository.locations.length;

    const inactive = await service.deactivateLocation(id, executive);
    expect(inactive).toMatchObject({ active: false, id });
    expect(repository.locations).toHaveLength(beforeCount);
    await expectError(
      service.deactivateLocation(id, executive),
      ConflictException,
      "catalog_state_conflict",
    );

    const active = await service.activateLocation(id, executive);
    expect(active).toMatchObject({ active: true, id });
    await expectError(
      service.activateLocation(id, executive),
      ConflictException,
      "catalog_state_conflict",
    );
    expect(audit.events.map(({ event }) => event.action)).toEqual([
      "location.deactivated",
      "location.activated",
    ]);
  });

  it("rolls back the mutation when audit persistence fails", async () => {
    const { audit, repository, service } = createService();
    const before = structuredClone(repository.locations);
    audit.fail = true;

    await expect(
      service.createLocation({ code: "ROLLBACK", name: "Rollback" }, executive),
    ).rejects.toThrow("audit unavailable");
    expect(repository.locations).toEqual(before);
  });
});

describe("AdminOrganizationService divisions", () => {
  it("lists active and inactive divisions", async () => {
    const { service } = createService();
    await expect(service.listDivisions(executive)).resolves.toMatchObject([
      { active: true, code: "OPS" },
      { active: false, code: "OLD" },
    ]);
  });

  it("creates and renames a normalized division with the expected audit events", async () => {
    const { audit, service } = createService();
    const created = await service.createDivision(
      { code: "  fin_1 ", name: "  Finance  " },
      executive,
    );
    expect(created).toMatchObject({ active: true, code: "FIN_1", name: "Finance" });

    const renamed = await service.updateDivision(
      created.id,
      { name: "  Finance Team  " },
      executive,
    );
    expect(renamed).toMatchObject({ code: "FIN_1", id: created.id, name: "Finance Team" });
    expect(audit.events.map(({ event }) => event.action)).toEqual([
      "division.created",
      "division.updated",
    ]);
  });

  it("rejects invalid and non-name PATCH fields", async () => {
    const { service } = createService();
    await expectError(
      service.createDivision({ code: "bad-code", name: "Division" }, executive),
      BadRequestException,
      "validation_failed",
    );
    await expectError(
      service.updateDivision(
        "30000000-0000-4000-8000-000000000001",
        { active: false, name: "Division" },
        executive,
      ),
      BadRequestException,
      "validation_failed",
    );
  });

  it("maps the database unique constraint to a division conflict", async () => {
    const { repository, service } = createService();
    repository.failNextDivisionUnique = true;
    await expectError(
      service.createDivision({ code: "RACE", name: "Race" }, executive),
      ConflictException,
      "division_code_conflict",
    );
  });

  it("returns the division not-found contract", async () => {
    const { service } = createService();
    await expectError(
      service.deactivateDivision("30000000-0000-4000-8000-000000000099", executive),
      NotFoundException,
      "division_not_found",
    );
  });

  it("preserves the division row and UUID across lifecycle transitions", async () => {
    const { audit, repository, service } = createService();
    const id = "30000000-0000-4000-8000-000000000001";
    const beforeCount = repository.divisions.length;

    await service.deactivateDivision(id, executive);
    await expectError(
      service.deactivateDivision(id, executive),
      ConflictException,
      "catalog_state_conflict",
    );
    const active = await service.activateDivision(id, executive);
    await expectError(
      service.activateDivision(id, executive),
      ConflictException,
      "catalog_state_conflict",
    );

    expect(active).toMatchObject({ active: true, id });
    expect(repository.divisions).toHaveLength(beforeCount);
    expect(audit.events.map(({ event }) => event.action)).toEqual([
      "division.deactivated",
      "division.activated",
    ]);
  });
});

describe("AdminOrganizationService location-division mappings", () => {
  it.each([
    ["list", (service: AdminOrganizationService) => service.listLocationDivisions(staff)],
    ["create", (service: AdminOrganizationService) => service.createLocationDivision({}, staff)],
    [
      "activate",
      (service: AdminOrganizationService) => service.activateLocationDivision("invalid", staff),
    ],
    [
      "deactivate",
      (service: AdminOrganizationService) => service.deactivateLocationDivision("invalid", staff),
    ],
  ])("authorizes before mapping %s processing", async (_name, operation) => {
    const { service } = createService();
    await expectError(operation(service), ForbiddenException, "admin_organization_forbidden");
  });

  it("lists active and inactive mappings", async () => {
    const { service } = createService();
    await expect(service.listLocationDivisions(executive)).resolves.toMatchObject([
      { active: true, id: "40000000-0000-4000-8000-000000000001" },
      { active: false, id: "40000000-0000-4000-8000-000000000002" },
    ]);
  });

  it("creates an active mapping with a server UUID and atomic audit", async () => {
    const { audit, repository, service } = createService();
    repository.locationDivisions = [];
    const input = {
      divisionId: "30000000-0000-4000-8000-000000000001",
      locationId: "20000000-0000-4000-8000-000000000001",
    };

    const saved = await service.createLocationDivision(input, executive);

    expect(saved).toMatchObject({ active: true, ...input });
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(repository.locationDivisions).toContainEqual(saved);
    expect(audit.events[0]).toMatchObject({
      event: {
        action: "location_division.created",
        metadata: {
          active: true,
          divisionCode: "OPS",
          divisionId: input.divisionId,
          locationCode: "ACTIVE",
          locationId: input.locationId,
        },
        resourceId: saved.id,
        resourceType: "location_division",
      },
      transaction: repository.transactionExecutor,
    });
  });

  it.each([
    {
      active: true,
      divisionId: "30000000-0000-4000-8000-000000000001",
      locationId: "20000000-0000-4000-8000-000000000001",
    },
    {
      divisionId: "not-a-uuid",
      locationId: "20000000-0000-4000-8000-000000000001",
    },
    {
      divisionId: "30000000-0000-4000-8000-000000000001",
      locationId: "not-a-uuid",
    },
  ])("rejects invalid or non-strict mapping input %#", async (input) => {
    const { service } = createService();
    await expectError(
      service.createLocationDivision(input, executive),
      BadRequestException,
      "validation_failed",
    );
  });

  it("returns the location and division not-found contracts", async () => {
    const { service } = createService();
    await expectError(
      service.createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000099",
        },
        executive,
      ),
      NotFoundException,
      "location_not_found",
    );
    await expectError(
      service.createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000099",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      ),
      NotFoundException,
      "division_not_found",
    );
  });

  it("rejects inactive location and division parents with only the relevant ID", async () => {
    const first = createService();
    const locationError = await first.service
      .createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000002",
        },
        executive,
      )
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(locationError).toBeInstanceOf(ConflictException);
    expect((locationError as ConflictException).getResponse()).toMatchObject({
      error: "mapping_parent_inactive",
      locationId: "20000000-0000-4000-8000-000000000002",
    });

    const second = createService();
    const divisionError = await second.service
      .createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000002",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      )
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(divisionError).toBeInstanceOf(ConflictException);
    expect((divisionError as ConflictException).getResponse()).toMatchObject({
      divisionId: "30000000-0000-4000-8000-000000000002",
      error: "mapping_parent_inactive",
    });
  });

  it("distinguishes active and inactive existing pairs without creating a row", async () => {
    const active = createService();
    const activeCount = active.repository.locationDivisions.length;
    await expectError(
      active.service.createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      ),
      ConflictException,
      "mapping_already_active",
    );
    expect(active.repository.locationDivisions).toHaveLength(activeCount);

    const inactive = createService();
    const existing = requiredFixture(inactive.repository.locationDivisions[0]);
    existing.active = false;
    const existingId = existing.id;
    const inactiveCount = inactive.repository.locationDivisions.length;
    const caught = await inactive.service
      .createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      )
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toMatchObject({
      error: "mapping_inactive_exists",
      existingMappingId: existingId,
    });
    expect(inactive.repository.locationDivisions).toHaveLength(inactiveCount);
  });

  it("maps a concurrent pair unique conflict after rereading the winning row", async () => {
    const { repository, service } = createService();
    repository.locationDivisions = [];
    repository.failNextLocationDivisionUnique = true;

    await expectError(
      service.createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      ),
      ConflictException,
      "mapping_already_active",
    );
  });

  it("deactivates the same mapping row and records parent codes atomically", async () => {
    const { audit, repository, service } = createService();
    const before = structuredClone(requiredFixture(repository.locationDivisions[0]));
    const beforeCount = repository.locationDivisions.length;

    const saved = await service.deactivateLocationDivision(before.id, executive);

    expect(saved).toMatchObject({
      active: false,
      divisionId: before.divisionId,
      id: before.id,
      locationId: before.locationId,
    });
    expect(repository.locationDivisions).toHaveLength(beforeCount);
    expect(audit.events[0]).toMatchObject({
      event: {
        action: "location_division.deactivated",
        metadata: {
          active: false,
          divisionCode: "OPS",
          divisionId: before.divisionId,
          locationCode: "ACTIVE",
          locationId: before.locationId,
          previousActive: true,
        },
        resourceId: before.id,
        resourceType: "location_division",
      },
      transaction: repository.transactionExecutor,
    });
    await expectError(
      service.deactivateLocationDivision(before.id, executive),
      ConflictException,
      "mapping_already_inactive",
    );
  });

  it("reactivates the same mapping row and rejects an already-active mapping", async () => {
    const { audit, repository, service } = createService();
    const mapping = requiredFixture(repository.locationDivisions[0]);
    mapping.active = false;
    const beforeCount = repository.locationDivisions.length;

    const saved = await service.activateLocationDivision(mapping.id, executive);

    expect(saved).toMatchObject({
      active: true,
      divisionId: mapping.divisionId,
      id: mapping.id,
      locationId: mapping.locationId,
    });
    expect(repository.locationDivisions).toHaveLength(beforeCount);
    expect(audit.events[0]?.event).toMatchObject({
      action: "location_division.activated",
      metadata: {
        active: true,
        divisionCode: "OPS",
        locationCode: "ACTIVE",
        previousActive: false,
      },
      resourceId: mapping.id,
    });
    await expectError(
      service.activateLocationDivision(mapping.id, executive),
      ConflictException,
      "mapping_already_active",
    );
  });

  it("blocks activation when either parent is inactive", async () => {
    const locationParent = createService();
    await expectError(
      locationParent.service.activateLocationDivision(
        "40000000-0000-4000-8000-000000000002",
        executive,
      ),
      ConflictException,
      "mapping_parent_inactive",
    );

    const divisionParent = createService();
    requiredFixture(divisionParent.repository.locationDivisions[0]).active = false;
    requiredFixture(divisionParent.repository.divisions[0]).active = false;
    const caught = await divisionParent.service
      .activateLocationDivision("40000000-0000-4000-8000-000000000001", executive)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toMatchObject({
      divisionId: "30000000-0000-4000-8000-000000000001",
      error: "mapping_parent_inactive",
    });
  });

  it("validates lifecycle UUIDs and returns the mapping not-found contract", async () => {
    const { service } = createService();
    await expectError(
      service.activateLocationDivision("not-a-uuid", executive),
      BadRequestException,
      "validation_failed",
    );
    await expectError(
      service.deactivateLocationDivision("40000000-0000-4000-8000-000000000099", executive),
      NotFoundException,
      "location_division_not_found",
    );
  });

  it("rolls back mapping creation and lifecycle updates when audit fails", async () => {
    const create = createService();
    create.repository.locationDivisions = [];
    create.audit.fail = true;
    const beforeCreate = structuredClone(create.repository.locationDivisions);
    await expect(
      create.service.createLocationDivision(
        {
          divisionId: "30000000-0000-4000-8000-000000000001",
          locationId: "20000000-0000-4000-8000-000000000001",
        },
        executive,
      ),
    ).rejects.toThrow("audit unavailable");
    expect(create.repository.locationDivisions).toEqual(beforeCreate);

    const lifecycle = createService();
    lifecycle.audit.fail = true;
    const beforeLifecycle = structuredClone(lifecycle.repository.locationDivisions);
    await expect(
      lifecycle.service.deactivateLocationDivision(
        "40000000-0000-4000-8000-000000000001",
        executive,
      ),
    ).rejects.toThrow("audit unavailable");
    expect(lifecycle.repository.locationDivisions).toEqual(beforeLifecycle);
  });
});

describe("Operational organization regression", () => {
  it("keeps the legacy pilot catalog in memory mode", async () => {
    const organization = new OrganizationService();
    expect(await organization.listLocations()).toEqual(pilotLocations);
    expect(await organization.locationExists(pilotLocations[0].id)).toBe(true);
    expect(await organization.locationExists("40000000-0000-4000-8000-000000000001")).toBe(false);
  });

  it("keeps GET /locations filtered by principal.locationIds", async () => {
    const controller = new OrganizationController(new OrganizationService());
    expect(await controller.list({ ...executive, locationIds: [pilotLocations[1].id] })).toEqual([
      pilotLocations[1],
    ]);
  });
});
