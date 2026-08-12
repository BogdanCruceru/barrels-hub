import type { AdminUpdateUserInput, AuthPrincipal } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminUsersService } from "./admin-users.service";

const barrelsPub = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const executiveId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";

const executive: AuthPrincipal = {
  displayName: "Bogdan Cruceru",
  locationIds: [barrelsPub],
  roles: ["EXECUTIVE_MANAGER"],
  userId: executiveId,
};

const locationManager: AuthPrincipal = {
  displayName: "Manager Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["LOCATION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
};

function createService(): {
  audit: AuditService;
  identity: IdentityService;
  service: AdminUsersService;
} {
  const audit = new AuditService();
  const identity = new IdentityService();
  return {
    audit,
    identity,
    service: new AdminUsersService(
      audit,
      new AuthorizationService(),
      identity,
      new OrganizationService(),
    ),
  };
}

describe("AdminUsersService", () => {
  it("lets an Executive Manager create and list an account", async () => {
    const { audit, service } = createService();
    const created = await service.create(
      {
        active: true,
        displayName: "Casier Test",
        employeeCode: "casier.test",
        locationIds: [barrelsPub],
        roles: ["CASHIER"],
        secret: "4826",
      },
      executive,
    );

    expect(created).toMatchObject({ active: true, employeeCode: "casier.test" });
    expect(await service.list(executive)).toContainEqual(created);
    expect(await audit.list()).toHaveLength(1);
  });

  it("rejects administration by a non-Executive role", async () => {
    const { service } = createService();

    await expect(service.list(locationManager)).rejects.toThrow(
      "Doar Executive Manager poate administra utilizatorii.",
    );
  });

  it("does not allow the Executive Manager to deactivate their own account", async () => {
    const { service } = createService();
    const current = (await service.list(executive)).find((user) => user.id === executiveId);
    if (!current) throw new Error("Contul Executive Manager lipsește din datele de test.");

    const input: AdminUpdateUserInput = {
      active: false,
      displayName: current.displayName,
      email: current.email,
      employeeCode: current.employeeCode,
      locationIds: current.locationIds,
      roles: current.roles,
    };

    await expect(service.update(current.id, input, executive)).rejects.toThrow(
      "Nu îți poți dezactiva propriul cont",
    );
  });

  it("blocks login immediately after an account is deactivated", async () => {
    const { identity, service } = createService();
    const created = await service.create(
      {
        active: true,
        displayName: "Tehnic Temporar",
        employeeCode: "tehnic.temporar",
        locationIds: [barrelsPub],
        roles: ["TECHNICAL"],
        secret: "9517",
      },
      executive,
    );

    expect(await identity.authenticate("tehnic.temporar", "PIN", "9517")).not.toBeNull();
    await service.update(
      created.id,
      {
        active: false,
        displayName: created.displayName,
        email: created.email,
        employeeCode: created.employeeCode,
        locationIds: created.locationIds,
        roles: created.roles,
      },
      executive,
    );

    expect(await identity.authenticate("tehnic.temporar", "PIN", "9517")).toBeNull();
  });
});
