import type { AdminUpdateUserInput, AuthPrincipal } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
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
  const identity = new IdentityService(
    new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }),
  );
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
  it("preserves concurrent memory login lock counters and queues other user mutations", async () => {
    const { audit, identity, service } = createService();
    const original = await identity.createUser({
      active: true,
      displayName: "Synthetic",
      employeeCode: "atomic.memory",
      roles: ["STAFF"],
      locationIds: [barrelsPub],
      secret: "4826",
    });
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const record = audit.record.bind(audit);
    vi.spyOn(audit, "record").mockImplementation(async (event, transaction) => {
      entered();
      await gate;
      return record(event, transaction);
    });
    const update = service.update(
      original.id,
      { ...original, displayName: "Updated synthetic" },
      executive,
    );
    await waiting;
    try {
      for (let attempt = 0; attempt < 4; attempt++)
        await identity.authenticate("atomic.memory", "9999");
      expect(await identity.findAdminUser(original.id)).toEqual(original);
    } finally {
      release();
    }
    const other = identity.createUser({
      active: true,
      displayName: "Other",
      employeeCode: "atomic.other",
      roles: ["STAFF"],
      locationIds: [barrelsPub],
      secret: "4826",
    });
    await update;
    expect(await identity.findAdminUser((await other).id)).toBeDefined();
    await identity.authenticate("atomic.memory", "9999");
    expect(await identity.authenticate("atomic.memory", "4826")).toBeNull();
    expect(await audit.list()).toHaveLength(1);
  });

  it("does not publish a memory create while audit is pending or after its failure", async () => {
    const { audit, identity, service } = createService();
    const before = await identity.listAdminUsers();
    vi.spyOn(audit, "record").mockImplementation(async () => {
      expect(await identity.listAdminUsers()).toEqual(before);
      throw new Error("test_only_audit_failure");
    });
    await expect(
      service.create(
        {
          active: true,
          displayName: "Synthetic",
          employeeCode: "atomic.memory",
          roles: ["STAFF"],
          locationIds: [barrelsPub],
          secret: "4826",
        },
        executive,
      ),
    ).rejects.toThrow("test_only_audit_failure");
    expect(await identity.listAdminUsers()).toEqual(before);
    expect(await audit.list()).toHaveLength(0);
  });

  it("keeps the original memory user on late audit failure, including authorization and secret", async () => {
    const { audit, identity, service } = createService();
    const original = await identity.createUser({
      active: true,
      displayName: "Synthetic",
      employeeCode: "atomic.memory",
      roles: ["STAFF"],
      locationIds: [barrelsPub],
      secret: "4826",
    });
    vi.spyOn(audit, "record").mockImplementation(async () => {
      expect(await identity.findAdminUser(original.id)).toEqual(original);
      throw new Error("test_only_audit_failure");
    });
    await expect(
      service.update(
        original.id,
        {
          ...original,
          active: false,
          roles: ["LOCATION_MANAGER"],
          locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a02"],
          secret: "9517",
        },
        executive,
      ),
    ).rejects.toThrow("test_only_audit_failure");
    expect(await identity.findAdminUser(original.id)).toEqual(original);
    expect(await identity.authenticate("atomic.memory", "4826")).not.toBeNull();
    expect(await audit.list()).toHaveLength(0);
  });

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

    expect(await identity.authenticate("tehnic.temporar", "9517")).not.toBeNull();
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

    expect(await identity.authenticate("tehnic.temporar", "9517")).toBeNull();
  });

  it("normalizes a valid username with trim and lowercase", async () => {
    const { service } = createService();

    const created = await service.create(
      {
        active: true,
        displayName: "Staff Username",
        employeeCode: "  Staff.Valid-1  ",
        locationIds: [barrelsPub],
        roles: ["STAFF"],
        secret: "4826",
      },
      executive,
    );

    expect(created.employeeCode).toBe("staff.valid-1");
  });

  it("rejects a duplicate username with different capitalization", async () => {
    const { service } = createService();
    const input = {
      active: true,
      displayName: "Primul utilizator",
      employeeCode: "unique.user",
      locationIds: [barrelsPub],
      roles: ["STAFF"],
      secret: "4826",
    };
    await service.create(input, executive);

    await expect(
      service.create(
        { ...input, displayName: "Al doilea utilizator", employeeCode: "UNIQUE.USER" },
        executive,
      ),
    ).rejects.toThrow("numele de utilizator este deja folosit");
  });

  it("rejects a username containing spaces", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          active: true,
          displayName: "Username invalid",
          employeeCode: "staff invalid",
          locationIds: [barrelsPub],
          roles: ["STAFF"],
          secret: "4826",
        },
        executive,
      ),
    ).rejects.toThrow();
  });

  it.each(["123", "12345", "12a4"])("rejects invalid new-account PIN %s", async (secret) => {
    const { service } = createService();

    await expect(
      service.create(
        {
          active: true,
          displayName: "PIN invalid",
          employeeCode: `pin.invalid.${secret}`,
          locationIds: [barrelsPub],
          roles: ["STAFF"],
          secret,
        },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("requires a four-digit PIN when creating a user", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          active: true,
          displayName: "Fără PIN",
          employeeCode: "fara.pin",
          locationIds: [barrelsPub],
          roles: ["STAFF"],
        },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("requires a username when an existing account remains active", async () => {
    const { service } = createService();
    const created = await service.create(
      {
        active: true,
        displayName: "Cont activ",
        email: "active.account@example.test",
        employeeCode: "active.account",
        locationIds: [barrelsPub],
        roles: ["STAFF"],
        secret: "4826",
      },
      executive,
    );

    await expect(
      service.update(
        created.id,
        {
          active: true,
          displayName: created.displayName,
          email: created.email,
          employeeCode: null,
          locationIds: created.locationIds,
          roles: created.roles,
        },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("preserves the current hash when PIN is omitted and replaces it on reset", async () => {
    const { identity, service } = createService();
    const created = await service.create(
      {
        active: true,
        displayName: "Reset PIN",
        employeeCode: "reset.pin",
        locationIds: [barrelsPub],
        roles: ["STAFF"],
        secret: "4826",
      },
      executive,
    );

    const unchanged = await service.update(
      created.id,
      {
        active: true,
        displayName: "Reset PIN actualizat",
        employeeCode: created.employeeCode,
        locationIds: created.locationIds,
        roles: created.roles,
      },
      executive,
    );
    expect(await identity.authenticate("reset.pin", "4826")).not.toBeNull();

    const reset = await service.update(
      created.id,
      {
        active: true,
        displayName: unchanged.displayName,
        employeeCode: unchanged.employeeCode,
        locationIds: unchanged.locationIds,
        roles: unchanged.roles,
        secret: "5937",
      },
      executive,
    );

    expect(await identity.authenticate("reset.pin", "4826")).toBeNull();
    expect(await identity.authenticate("reset.pin", "5937")).not.toBeNull();
    expect(reset).not.toHaveProperty("secret");
    expect(reset).not.toHaveProperty("secretHash");
  });

  it("unlocks an account when the administrator resets its PIN", async () => {
    const { identity, service } = createService();
    const created = await service.create(
      {
        active: true,
        displayName: "Cont blocat",
        employeeCode: "cont.blocat",
        locationIds: [barrelsPub],
        roles: ["STAFF"],
        secret: "4826",
      },
      executive,
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await identity.authenticate("cont.blocat", "0000")).toBeNull();
    }
    expect(await identity.authenticate("cont.blocat", "4826")).toBeNull();

    await service.update(
      created.id,
      {
        active: true,
        displayName: created.displayName,
        employeeCode: created.employeeCode,
        locationIds: created.locationIds,
        roles: created.roles,
        secret: "5937",
      },
      executive,
    );

    expect(await identity.authenticate("cont.blocat", "5937")).not.toBeNull();
  });

  it("replaces an existing PIN while keeping email as contact information", async () => {
    const { identity, service } = createService();
    const created = await identity.createUser({
      active: true,
      displayName: "Manager în tranziție",
      email: "manager.transition@example.test",
      employeeCode: "manager.transition",
      locationIds: [barrelsPub],
      roles: ["DIVISION_MANAGER"],
      secret: "4826",
    });

    expect(await identity.authenticate("manager.transition", "4826")).not.toBeNull();

    await service.update(
      created.id,
      {
        active: true,
        displayName: created.displayName,
        email: created.email,
        employeeCode: created.employeeCode,
        locationIds: created.locationIds,
        roles: created.roles,
        secret: "5937",
      },
      executive,
    );

    expect(await identity.authenticate("manager.transition", "4826")).toBeNull();
    expect(await identity.authenticate("manager.transition", "5937")).not.toBeNull();
    await expect(identity.findAdminUser(created.id)).resolves.toMatchObject({
      email: "manager.transition@example.test",
    });
  });
});
