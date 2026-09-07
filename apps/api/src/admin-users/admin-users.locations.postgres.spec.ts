import { createHash, randomUUID } from "node:crypto";
import {
  type AdminAccessConfigurationInput,
  type AdminCreateUserInput,
  type AuthPrincipal,
  pilotLocations,
} from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { AdminOrganizationController } from "../admin-organization/admin-organization.controller";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AdminOrganizationService } from "../admin-organization/admin-organization.service";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminUserAccessService } from "./admin-user-access.service";
import { AdminUsersController } from "./admin-users.controller";
import { AdminUsersService } from "./admin-users.service";

const pilot = pilotLocations[0]!.id;
const empty: AdminAccessConfigurationInput = { memberships: [], managementScopes: [] };
const modes = ["basic-create", "basic-update", "aggregate-create", "aggregate-update"] as const;
type Mode = (typeof modes)[number];
const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_admin",
  sourceConnectionString: process.env.BH103_ADMIN_ATOMIC_POSTGRES_URL,
});

function input(locationIds: string[] = [pilot]): AdminCreateUserInput {
  return {
    active: true,
    displayName: "Synthetic B0 user",
    employeeCode: `b0.${randomUUID().slice(0, 12)}`,
    secret: "4826",
    roles: ["DIVISION_MANAGER"],
    locationIds,
  };
}

describe.skipIf(!harness.target.allowed)(
  "Admin User dynamic location catalog — disposable PostgreSQL",
  () => {
    let db: DatabaseService;
    let created: CreatedPostgresTestDatabase;
    beforeAll(async () => {
      created = await harness.createDatabase("bh103_admin_locations");
      db = new DatabaseService(
        new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
      );
      await db.onModuleInit();
    }, 60_000);
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      if (created) await harness.closeAndDrop(created, [db]);
    }, 60_000);

    async function fixture() {
      const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
      const actor = await identity.createUser({ ...input(), roles: ["EXECUTIVE_MANAGER"] });
      const principal: AuthPrincipal = { ...actor, userId: actor.id };
      const audit = new AuditService(db);
      const authorization = new AuthorizationService();
      const catalog = new AdminOrganizationRepository(db);
      const organizationService = new AdminOrganizationService(audit, authorization, catalog);
      const organization = new AdminOrganizationController(organizationService);
      const memberships = new AdminUserMembershipsRepository(db);
      const scopes = new AdminUserManagementScopesRepository(db);
      const access = new AdminUserAccessService(
        new AdminUserMembershipsService(audit, authorization, memberships),
        memberships,
        new AdminUserManagementScopesService(audit, authorization, scopes),
        scopes,
      );
      const service = new AdminUsersService(
        audit,
        authorization,
        identity,
        new OrganizationService(),
        access,
        catalog,
      );
      const users = new AdminUsersController(service);
      // Exercise the existing Admin Organization API handler, never insert catalog fixtures directly.
      const location = await organization.createLocation(
        { code: `B0_${randomUUID().replaceAll("-", "")}`, name: "Synthetic new venue" },
        principal,
      );
      const division = await organization.createDivision(
        { code: `B0_${randomUUID().replaceAll("-", "")}`, name: "Synthetic new division" },
        principal,
      );
      const pair = { locationId: location.id, divisionId: division.id };
      await organization.createLocationDivision(pair, principal);
      const both = { memberships: [pair], managementScopes: [pair] };
      return {
        identity,
        actor,
        principal,
        audit,
        catalog,
        organization,
        service,
        users,
        location,
        division,
        pair,
        both,
        memberships,
        scopes,
      };
    }

    // Complete provisioning state, including credential fields and audit rows. Catalog
    // audit events are excluded so an intentional concurrent catalog mutation is visible
    // independently without hiding any user/membership/scope mutation.
    async function state(): Promise<string> {
      const rows = [];
      for (const table of ["users", "user_location_divisions", "user_management_scopes"])
        rows.push((await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows);
      rows.push(
        (
          await db.query(
            "SELECT * FROM audit_events WHERE action LIKE 'user.%' OR action LIKE 'user_membership.%' OR action LIKE 'management_scope.%' ORDER BY id",
          )
        ).rows,
      );
      return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
    }
    async function unchanged(action: () => Promise<unknown>, error: string) {
      const before = await state();
      await expect(action()).rejects.toMatchObject({ response: { error } });
      expect(await state()).toBe(before);
    }
    async function operation(
      f: Awaited<ReturnType<typeof fixture>>,
      mode: Mode,
      locationId = f.location.id,
    ) {
      const body = {
        ...input([locationId]),
        accessConfiguration: mode.startsWith("aggregate") ? f.both : undefined,
      };
      if (mode.endsWith("create")) return () => f.users.create(body, f.principal);
      const original = await f.users.create(input(), f.principal);
      const token = (await f.users.accessState(original.id, f.principal)).accessStateToken;
      return () =>
        f.users.update(
          original.id,
          {
            ...body,
            expectedAccessStateToken: mode.startsWith("aggregate") ? token : undefined,
          },
          f.principal,
        );
    }

    it.each(modes)(
      "accepts an active location created through Admin Organization in %s",
      async (mode) => {
        const f = await fixture();
        expect(pilotLocations.some((item) => item.id === f.location.id)).toBe(false);
        const saved = await (await operation(f, mode))();
        expect(saved.locationIds).toEqual([f.location.id]);
        if (mode.startsWith("aggregate")) {
          expect(saved.accessConfiguration!.memberships).toMatchObject([
            { ...f.pair, active: true },
          ]);
          expect(saved.accessConfiguration!.managementScopes).toMatchObject([
            { ...f.pair, active: true },
          ]);
          expect(await f.users.accessState(saved.id, f.principal)).toEqual(saved);
        } else {
          expect(await f.memberships.listByUserId(saved.id)).toEqual([]);
          expect(await f.scopes.listByUserId(saved.id)).toEqual([]);
        }
      },
    );

    it.each(modes)(
      "rejects nonexistent newly requested location without any provisioning writes in %s",
      async (mode) => {
        const f = await fixture();
        await unchanged(await operation(f, mode, randomUUID()), "user_location_not_found");
      },
    );
    it.each(modes)(
      "rejects inactive newly requested location without any provisioning writes in %s",
      async (mode) => {
        const f = await fixture();
        await f.organization.deactivateLocation(f.location.id, f.principal);
        await unchanged(await operation(f, mode), "user_location_inactive");
      },
    );

    it.each(["inactive", "missing"] as const)(
      "preserves unchanged %s historical IDs during unrelated basic edits",
      async (kind) => {
        const f = await fixture();
        const original = await f.users.create(input([f.location.id]), f.principal);
        let historicalId = f.location.id;
        if (kind === "inactive") await f.organization.deactivateLocation(historicalId, f.principal);
        else {
          historicalId = randomUUID();
          await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [
            original.id,
            JSON.stringify([historicalId]),
          ]);
        }
        const current = await f.identity.findAdminUser(original.id);
        const saved = await f.users.update(
          original.id,
          {
            ...current,
            displayName: "Harmless renamed user",
            email: `historical.${original.id}@example.invalid`,
          },
          f.principal,
        );
        expect(saved.locationIds).toEqual([historicalId]);
        expect(saved.displayName).toBe("Harmless renamed user");
        // A retained historical ID does not bypass validation of a newly added invalid ID.
        await unchanged(
          () =>
            f.users.update(
              saved.id,
              { ...saved, locationIds: [historicalId, randomUUID()] },
              f.principal,
            ),
          "user_location_not_found",
        );
      },
    );

    it("catalog deactivation does not rewrite users; basic and aggregate edits preserve historical relationships", async () => {
      const f = await fixture();
      const user = await f.users.create(
        { ...input([f.location.id]), accessConfiguration: f.both },
        f.principal,
      );
      const before = await state();
      await f.organization.deactivateLocation(f.location.id, f.principal);
      expect(await state()).toBe(before);
      const saved = await f.users.update(
        user.id,
        { ...user, accessConfiguration: undefined, displayName: "Basic edit after deactivation" },
        f.principal,
      );
      expect(saved.locationIds).toEqual([f.location.id]);
      expect(await f.memberships.listByUserId(user.id)).toEqual(
        user.accessConfiguration!.memberships,
      );
      expect(await f.scopes.listByUserId(user.id)).toEqual(
        user.accessConfiguration!.managementScopes,
      );
      const fresh = await f.users.accessState(user.id, f.principal);
      const preserved = await f.users.update(
        user.id,
        {
          ...saved,
          accessConfiguration: f.both,
          expectedAccessStateToken: fresh.accessStateToken,
        },
        f.principal,
      );
      expect(preserved.accessConfiguration).toEqual(user.accessConfiguration);
      const cleared = await f.users.update(
        user.id,
        {
          ...saved,
          accessConfiguration: empty,
          expectedAccessStateToken: preserved.accessStateToken,
        },
        f.principal,
      );
      expect(cleared.locationIds).toEqual([f.location.id]);
      expect(
        [
          ...cleared.accessConfiguration!.memberships,
          ...cleared.accessConfiguration!.managementScopes,
        ].every((row) => !row.active),
      ).toBe(true);
    });

    it("removed inactive access cannot be added back until the catalog location is reactivated", async () => {
      const f = await fixture();
      const user = await f.users.create(input([pilot, f.location.id]), f.principal);
      await f.organization.deactivateLocation(f.location.id, f.principal);
      const removed = await f.users.update(user.id, { ...user, locationIds: [pilot] }, f.principal);
      await unchanged(
        () =>
          f.users.update(user.id, { ...removed, locationIds: [pilot, f.location.id] }, f.principal),
        "user_location_inactive",
      );
      await f.organization.activateLocation(f.location.id, f.principal);
      expect(
        (
          await f.users.update(
            user.id,
            { ...removed, locationIds: [pilot, f.location.id] },
            f.principal,
          )
        ).locationIds,
      ).toEqual([pilot, f.location.id]);
    });

    it("genuine location access changes invalidate old aggregate tokens before any catalog/write activity", async () => {
      const f = await fixture();
      const user = await f.users.create(input(), f.principal);
      const s0 = await f.users.accessState(user.id, f.principal);
      const s1 = await f.users.update(
        user.id,
        {
          ...user,
          locationIds: [pilot, f.location.id],
          accessConfiguration: f.both,
          expectedAccessStateToken: s0.accessStateToken,
        },
        f.principal,
      );
      expect(s1.accessStateToken).not.toBe(s0.accessStateToken);
      const catalog = vi.spyOn(f.catalog, "findLocationsByIdsForUpdate");
      await unchanged(
        () =>
          f.users.update(
            user.id,
            { ...user, accessConfiguration: empty, expectedAccessStateToken: s0.accessStateToken },
            f.principal,
          ),
        "admin_user_state_stale",
      );
      expect(catalog).not.toHaveBeenCalled();
      expect(await f.users.accessState(user.id, f.principal)).toEqual(s1);
    });

    it.each(["create", "update"] as const)(
      "relationship locations cannot expand final locationIds on %s",
      async (mode) => {
        const f = await fixture();
        await unchanged(
          await operation(f, mode === "create" ? "aggregate-create" : "aggregate-update", pilot),
          "access_configuration_location_access_missing",
        );
      },
    );

    it("an active new location does not bypass a missing location/division mapping", async () => {
      const f = await fixture();
      const division = await f.organization.createDivision(
        { code: `B0_${randomUUID().replaceAll("-", "")}`, name: "Unmapped division" },
        f.principal,
      );
      await unchanged(
        () =>
          f.users.create(
            {
              ...input([f.location.id]),
              accessConfiguration: {
                ...empty,
                memberships: [{ locationId: f.location.id, divisionId: division.id }],
              },
            },
            f.principal,
          ),
        "membership_mapping_unavailable",
      );
    });

    it("requires canonical catalog IDs for new grants without normalizing historical strings", async () => {
      const f = await fixture();
      await unchanged(
        () => f.users.create(input([pilot.toUpperCase()]), f.principal),
        "user_location_not_found",
      );
      const user = await f.users.create(input(), f.principal);
      await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [
        user.id,
        JSON.stringify([pilot.toUpperCase()]),
      ]);
      const historical = await f.identity.findAdminUser(user.id);
      expect(
        (
          await f.users.update(
            user.id,
            { ...historical, displayName: "Historical strings unchanged" },
            f.principal,
          )
        ).locationIds,
      ).toEqual([pilot.toUpperCase()]);
    });

    it.each(pilotLocations)(
      "retains support for active historical pilot $code",
      async (location) => {
        const f = await fixture();
        expect((await f.users.create(input([location.id]), f.principal)).locationIds).toEqual([
          location.id,
        ]);
      },
    );

    it.each(modes)(
      "waits for concurrent catalog deactivation and rejects new access in %s",
      async (mode) => {
        const f = await fixture();
        const mutate = await operation(f, mode);
        const original = f.catalog.setLocationActive.bind(f.catalog);
        let release!: () => void,
          reached!: () => void,
          blockerPid = 0;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const ready = new Promise<void>((resolve) => {
          reached = resolve;
        });
        vi.spyOn(f.catalog, "setLocationActive").mockImplementation(async (...args) => {
          const result = await original(...args);
          blockerPid = (await args[2].query<{ pid: number }>("SELECT pg_backend_pid() AS pid"))
            .rows[0]!.pid;
          reached();
          await gate;
          return result;
        });
        const before = await state();
        const deactivate = f.organization.deactivateLocation(f.location.id, f.principal);
        await ready;
        const pending = mutate().then(
          () => ({ status: 200, error: undefined }),
          (error) => ({ status: error.status, error: error.response.error }),
        );
        let observed = false;
        try {
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline) {
            const result = await db.query<{ waiting: boolean }>(
              "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting",
              [blockerPid],
            );
            if (result.rows[0]?.waiting) {
              observed = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
        } finally {
          release();
          await deactivate;
        }
        expect(await pending).toEqual({ status: 400, error: "user_location_inactive" });
        expect(observed).toBe(true);
        expect(await state()).toBe(before);
      },
    );

    it("fails closed when a persisted store has no injected organization catalog", async () => {
      const f = await fixture();
      const service = new AdminUsersService(
        f.audit,
        new AuthorizationService(),
        f.identity,
        new OrganizationService(),
      );
      await unchanged(
        () => service.create(input(), f.principal),
        "organization_catalog_unavailable",
      );
    });
  },
);
