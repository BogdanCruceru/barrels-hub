import {
  type AdminDivisionDto,
  type AdminLocationDto,
  type AuthPrincipal,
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

class FakeRepository {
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

  failNextLocationUnique = false;
  failNextDivisionUnique = false;
  readonly transactionExecutor = {
    query: async () => ({ rows: [] }),
  } as unknown as DatabaseTransaction;

  async transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    const locationsBefore = structuredClone(this.locations);
    const divisionsBefore = structuredClone(this.divisions);
    try {
      return await work(this.transactionExecutor);
    } catch (error) {
      this.locations = locationsBefore;
      this.divisions = divisionsBefore;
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

describe("Operational organization regression", () => {
  it("keeps OrganizationService backed by pilotLocations", () => {
    const organization = new OrganizationService();
    expect(organization.listLocations()).toEqual(pilotLocations);
    expect(organization.locationExists(pilotLocations[0].id)).toBe(true);
    expect(organization.locationExists("40000000-0000-4000-8000-000000000001")).toBe(false);
  });

  it("keeps GET /locations filtered by principal.locationIds", () => {
    const controller = new OrganizationController(new OrganizationService());
    expect(controller.list({ ...executive, locationIds: [pilotLocations[1].id] })).toEqual([
      pilotLocations[1],
    ]);
  });
});
