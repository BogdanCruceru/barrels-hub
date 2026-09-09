import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type AdminLocationDto, type AuthPrincipal, pilotLocations } from "@barrels/contracts";
import { ServiceUnavailableException } from "@nestjs/common";
import { GUARDS_METADATA, MODULE_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";
import { AdminOrganizationModule } from "../admin-organization/admin-organization.module";
import type { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { JwtAuthGuard } from "../auth/auth.guard";
import type { DatabaseService } from "../database/database.service";
import { OrganizationController } from "./organization.controller";
import { OrganizationModule } from "./organization.module";
import { OrganizationService } from "./organization.service";

function fixture() {
  const location: AdminLocationDto = {
    id: randomUUID(), code: "NEW", name: "New persisted location", active: true,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  const catalog = {
    listLocations: vi.fn(async () => [location]),
    findLocationById: vi.fn(async (id: string) => id === location.id ? location : undefined),
  };
  const service = new OrganizationService(
    { enabled: true } as DatabaseService, catalog as unknown as AdminOrganizationRepository,
  );
  const principal: AuthPrincipal = {
    userId: randomUUID(), displayName: "Synthetic", roles: ["STAFF"], locationIds: [location.id],
  };
  return { catalog, location, service, principal, controller: new OrganizationController(service) };
}

describe("Operational persisted location catalog", () => {
  it("uses persisted rows and preserves the three-field operational DTO", async () => {
    const f = fixture();
    expect(await f.controller.list(f.principal)).toEqual([
      { id: f.location.id, code: "NEW", name: "New persisted location" },
    ]);
    expect(await f.service.locationExists(f.location.id)).toBe(true);
    expect(await f.service.locationExists(pilotLocations[0].id)).toBe(false);
    f.location.name = "Renamed";
    expect((await f.controller.list(f.principal))[0]?.name).toBe("Renamed");
  });

  it("excludes inactive and unauthorized rows; empty access is zero for every role", async () => {
    const f = fixture();
    expect(await f.controller.list({ ...f.principal, locationIds: [randomUUID()] })).toEqual([]);
    for (const roles of [["STAFF"], ["EXECUTIVE_MANAGER"], ["LOCATION_MANAGER"], ["DIVISION_MANAGER"]] as const) {
      expect(await f.controller.list({ ...f.principal, roles: [...roles], locationIds: [] })).toEqual([]);
    }
    f.location.active = false;
    expect(await f.controller.list(f.principal)).toEqual([]);
    expect(await f.service.locationExists(f.location.id)).toBe(false);
  });

  it("rejects missing/malformed IDs and never replaces an empty persisted catalog with pilot data", async () => {
    const f = fixture();
    expect(await f.service.locationExists("not-a-uuid")).toBe(false);
    expect(f.catalog.findLocationById).not.toHaveBeenCalled();
    expect(await f.service.locationExists(randomUUID())).toBe(false);
    f.catalog.listLocations.mockResolvedValue([]);
    expect(await f.service.listLocations()).toEqual([]);
  });

  it("fails closed when the persisted catalog is missing or unavailable", async () => {
    const missing = new OrganizationService({ enabled: true } as DatabaseService);
    await expect(missing.listLocations()).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(missing.locationExists(pilotLocations[0].id)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const f = fixture();
    f.catalog.listLocations.mockRejectedValue(new Error("catalog unavailable"));
    await expect(f.service.listLocations()).rejects.toThrow("catalog unavailable");
  });

  it("wires the existing repository module and retains backend authentication", () => {
    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, OrganizationModule)).toContain(AdminOrganizationModule);
    expect(Reflect.getMetadata(GUARDS_METADATA, OrganizationController)).toContain(JwtAuthGuard);
  });
});
