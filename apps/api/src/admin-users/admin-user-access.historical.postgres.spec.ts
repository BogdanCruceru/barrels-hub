import { createHash, randomUUID } from "node:crypto";
import {
  type AdminAccessConfigurationInput,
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
import { requestLocationAccess } from "../authorization/independent-request.policy";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AssignmentEligibilityRepository } from "../work-requests/assignment-eligibility.repository";
import { AdminUserAccessService } from "./admin-user-access.service";
import { AdminUsersController } from "./admin-users.controller";
import { AdminUsersService } from "./admin-users.service";

type Kind = "membership" | "division-scope" | "location-scope";
type Parent = "location" | "division" | "mapping";
type Lifecycle = "active" | "inactive" | "missing";
const kinds: Kind[] = ["membership", "division-scope", "location-scope"];
const cases = kinds.flatMap((kind) =>
  (kind === "location-scope" ? ["location"] : ["location", "division", "mapping"]).map(
    (parent) => ({ kind, parent: parent as Parent }),
  ),
);
const empty: AdminAccessConfigurationInput = { memberships: [], managementScopes: [] };
const pilot = pilotLocations[0]!.id;
const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_admin",
  sourceConnectionString: process.env.BH103_ADMIN_ATOMIC_POSTGRES_URL,
});

describe.skipIf(!harness.target.allowed)(
  "Historical aggregate relationships — disposable PostgreSQL",
  () => {
    let db: DatabaseService;
    let created: CreatedPostgresTestDatabase;
    beforeAll(async () => {
      created = await harness.createDatabase("bh103_admin_history");
      db = new DatabaseService(
        new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
      );
      await db.onModuleInit();
    }, 60_000);
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      if (created) await harness.closeAndDrop(created, [db]);
    }, 60_000);

    async function state() {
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
      // Include credentials in rollback comparisons without exposing them in test output.
      return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
    }
    async function rejectedUnchanged(action: () => Promise<unknown>, error: string) {
      const before = await state();
      await expect(action()).rejects.toMatchObject({ response: { error } });
      expect(await state()).toBe(before);
    }
    function parentError(kind: Kind, parent: Parent) {
      return `${kind === "membership" ? "membership" : "management_scope"}_${parent === "mapping" ? "mapping_unavailable" : "parent_inactive"}`;
    }

    async function fixture(kind: Kind, lifecycle: Lifecycle = "active") {
      const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
      const actor = await identity.createUser({
        active: true,
        displayName: "Synthetic B1 Executive",
        employeeCode: `b1.${randomUUID()}`,
        secret: "4826",
        roles: ["EXECUTIVE_MANAGER"],
        locationIds: [pilot],
      });
      const principal: AuthPrincipal = { ...actor, userId: actor.id };
      const authorization = new AuthorizationService();
      const audit = new AuditService(db);
      const catalog = new AdminOrganizationRepository(db);
      const organization = new AdminOrganizationController(
        new AdminOrganizationService(audit, authorization, catalog),
      );
      const location = await organization.createLocation(
        { code: `B1_${randomUUID().replaceAll("-", "")}`, name: "Synthetic historical location" },
        principal,
      );
      const division = await organization.createDivision(
        { code: `B1_${randomUUID().replaceAll("-", "")}`, name: "Synthetic historical division" },
        principal,
      );
      const mapping = await organization.createLocationDivision(
        { locationId: location.id, divisionId: division.id },
        principal,
      );
      const mr = new AdminUserMembershipsRepository(db);
      const sr = new AdminUserManagementScopesRepository(db);
      const memberships = new AdminUserMembershipsService(audit, authorization, mr);
      const scopes = new AdminUserManagementScopesService(audit, authorization, sr);
      const access = new AdminUserAccessService(memberships, mr, scopes, sr);
      const users = new AdminUsersController(
        new AdminUsersService(
          audit,
          authorization,
          identity,
          new OrganizationService(),
          access,
          catalog,
        ),
      );
      const pair = { locationId: location.id, divisionId: division.id };
      const desired: AdminAccessConfigurationInput =
        kind === "membership"
          ? { ...empty, memberships: [pair] }
          : {
              ...empty,
              managementScopes: [
                { ...pair, divisionId: kind === "location-scope" ? null : division.id },
              ],
            };
      const user = await users.create(
        {
          active: true,
          displayName: "Synthetic B1 target",
          employeeCode: `b1.${randomUUID()}`,
          secret: "4826",
          roles: [kind === "location-scope" ? "LOCATION_MANAGER" : "DIVISION_MANAGER"],
          locationIds: [location.id, pilot],
          accessConfiguration: lifecycle === "missing" ? empty : desired,
        },
        principal,
      );
      const snapshot = () => users.accessState(user.id, principal);
      // Exercise the existing basic PATCH semantics: no aggregate or expected token.
      const setUserActive = async (active: boolean) => {
        const current = await snapshot();
        return users.update(
          user.id,
          {
            active,
            displayName: current.displayName,
            employeeCode: current.employeeCode,
            email: current.email,
            roles: current.roles,
            locationIds: current.locationIds,
          },
          principal,
        );
      };
      const save = async (overrides: Record<string, unknown> = {}) => {
        const current = await snapshot();
        return users.update(
          user.id,
          {
            ...current,
            accessConfiguration: desired,
            expectedAccessStateToken: current.accessStateToken,
            displayName: `Edited ${randomUUID()}`,
            ...overrides,
          },
          principal,
        );
      };
      if (lifecycle === "inactive") await save({ accessConfiguration: empty });
      const relationships = async () => [
        ...(await mr.listByUserId(user.id)),
        ...(await sr.listByUserId(user.id)),
      ];
      const lifecycleAudit = async () =>
        (
          await db.query(
            "SELECT * FROM audit_events WHERE metadata->>'userId'=$1 AND (action LIKE 'user_membership.%' OR action LIKE 'management_scope.%') ORDER BY id",
            [user.id],
          )
        ).rows;
      const deactivate = (parent: Parent) =>
        parent === "location"
          ? organization.deactivateLocation(location.id, principal)
          : parent === "division"
            ? organization.deactivateDivision(division.id, principal)
            : organization.deactivateLocationDivision(mapping.id, principal);
      const runtimeAllowed = async () => {
        if (kind === "membership")
          return (
            await new AssignmentEligibilityRepository(db).listActiveMemberUserIds(
              location.id,
              division.id,
            )
          ).includes(user.id);
        if (kind === "location-scope")
          return db.transaction((tx) => requestLocationAccess(tx, user.id, location.id, true));
        try {
          await db.transaction((tx) =>
            new TaskManagementScopeAuthorization(authorization).assertExactScope(
              user.id,
              location.id,
              division.id,
              tx,
            ),
          );
          return true;
        } catch (error) {
          if ((error as { status?: number }).status === 403) return false;
          throw error;
        }
      };
      return {
        kind,
        identity,
        actor,
        principal,
        audit,
        catalog,
        organization,
        location,
        division,
        mapping,
        pair,
        mr,
        sr,
        memberships,
        scopes,
        users,
        user,
        desired,
        snapshot,
        setUserActive,
        save,
        relationships,
        lifecycleAudit,
        deactivate,
        runtimeAllowed,
      };
    }

    it.each(cases)(
      "preserves $kind identity and lifecycle audit after $parent deactivation without restoring runtime authority",
      async ({ kind, parent }) => {
        const f = await fixture(kind);
        expect(await f.runtimeAllowed()).toBe(true);
        const rows = await f.relationships(),
          audit = await f.lifecycleAudit(),
          before = await f.snapshot();
        await f.deactivate(parent);
        const current = await f.snapshot();
        expect(current.accessStateToken).toBe(before.accessStateToken); // Catalog lifecycle is not user/access state.
        const saved = await f.save({
          displayName: "Unrelated historical profile edit",
          email: `${f.user.id}@example.invalid`,
        });
        expect(saved.displayName).toBe("Unrelated historical profile edit");
        expect(saved.accessStateToken).not.toBe(current.accessStateToken);
        expect(await f.relationships()).toEqual(rows); // Includes stable IDs, active state and timestamps.
        expect(await f.lifecycleAudit()).toEqual(audit);
        expect(await f.snapshot()).toEqual(saved);
        expect(await f.runtimeAllowed()).toBe(false);
      },
    );

    it.each(
      cases.flatMap((item) =>
        (["missing", "inactive"] as const).map((lifecycle) => ({ ...item, lifecycle })),
      ),
    )(
      "rejects $lifecycle $kind under inactive $parent with no partial user/access/audit writes",
      async ({ kind, parent, lifecycle }) => {
        const f = await fixture(kind, lifecycle);
        await f.deactivate(parent);
        await rejectedUnchanged(() => f.save(), parentError(kind, parent));
      },
    );

    it.each(cases)(
      "explicit omission deactivates historical $kind under inactive $parent with the existing audit",
      async ({ kind, parent }) => {
        const f = await fixture(kind);
        const original = (await f.relationships())[0]!;
        await f.deactivate(parent);
        const beforeAudit = await f.lifecycleAudit();
        await f.save({ accessConfiguration: empty });
        expect(await f.relationships()).toMatchObject([{ id: original.id, active: false }]);
        const events = await f.lifecycleAudit();
        expect(events).toHaveLength(beforeAudit.length + 1);
        expect(events.filter((row) => !beforeAudit.some((old) => old.id === row.id))).toMatchObject(
          [
            {
              action:
                kind === "membership"
                  ? "user_membership.deactivated"
                  : "management_scope.deactivated",
              resource_id: original.id,
            },
          ],
        );
        await rejectedUnchanged(() => f.save(), parentError(kind, parent));
      },
    );

    it.each(kinds)("historical %s still requires final location access", async (kind) => {
      const f = await fixture(kind);
      await f.deactivate("location");
      await rejectedUnchanged(
        () => f.save({ locationIds: [pilot] }),
        "access_configuration_location_access_missing",
      );
      const removed = await f.save({ locationIds: [pilot], accessConfiguration: empty });
      expect(removed.locationIds).toEqual([pilot]);
      expect((await f.relationships())[0]!.active).toBe(false);
    });
    it.each(kinds)(
      "active to inactive aggregate preserves %s but denies runtime use",
      async (kind) => {
        const f = await fixture(kind);
        expect(await f.runtimeAllowed()).toBe(true);
        const rows = await f.relationships(),
          audit = await f.lifecycleAudit();
        const before = await f.snapshot();
        const saved = await f.save({ active: false });
        expect(saved.active).toBe(false);
        expect(saved.accessStateToken).not.toBe(before.accessStateToken);
        expect(await f.snapshot()).toEqual(saved);
        expect(await f.relationships()).toEqual(rows);
        expect(await f.lifecycleAudit()).toEqual(audit);
        expect(await f.runtimeAllowed()).toBe(false);
      },
    );

    describe("inactive target aggregate lifecycle", () => {
      it.each(
        kinds.flatMap((kind) => [false, true].map((inactiveParent) => ({ kind, inactiveParent }))),
      )(
        "already-inactive profile edit preserves $kind with inactiveParent=$inactiveParent",
        async ({ kind, inactiveParent }) => {
          const f = await fixture(kind);
          const rows = await f.relationships(),
            audit = await f.lifecycleAudit();
          await f.setUserActive(false);
          expect(await f.relationships()).toEqual(rows); // Basic PATCH never cascades.
          if (inactiveParent) await f.deactivate("location");
          const before = await f.snapshot();
          const saved = await f.save({
            displayName: "Inactive profile edited",
            email: `${f.user.id}@example.invalid`,
          });
          expect(saved).toMatchObject({
            active: false,
            displayName: "Inactive profile edited",
            email: `${f.user.id}@example.invalid`,
          });
          expect(saved.accessStateToken).not.toBe(before.accessStateToken);
          expect(await f.snapshot()).toEqual(saved);
          expect(await f.relationships()).toEqual(rows);
          expect(await f.lifecycleAudit()).toEqual(audit);
          expect(await f.runtimeAllowed()).toBe(false);
        },
      );

      async function bothFixture() {
        const f = await fixture("membership");
        await f.scopes.create(f.user.id, f.pair, f.principal);
        f.desired.managementScopes = [f.pair];
        return f;
      }

      it.each([false, true])(
        "preserves both collections atomically; already inactive=%s",
        async (alreadyInactive) => {
          const f = await bothFixture();
          if (alreadyInactive) await f.setUserActive(false);
          const rows = await f.relationships(),
            audit = await f.lifecycleAudit();
          const before = await f.snapshot();
          const saved = await f.save({ active: false });
          expect(saved.active).toBe(false);
          expect(saved.accessStateToken).not.toBe(before.accessStateToken);
          expect(await f.snapshot()).toEqual(saved);
          expect(await f.relationships()).toEqual(rows);
          expect(await f.lifecycleAudit()).toEqual(audit);
          expect(await f.runtimeAllowed()).toBe(false);
          await expect(
            db.transaction((tx) =>
              new TaskManagementScopeAuthorization(new AuthorizationService()).assertExactScope(
                f.user.id,
                f.location.id,
                f.division.id,
                tx,
              ),
            ),
          ).rejects.toMatchObject({ status: 403 });
        },
      );

      it.each(
        kinds.flatMap((kind) =>
          (["missing", "inactive"] as const).flatMap((lifecycle) =>
            [false, true].map((alreadyInactive) => ({ kind, lifecycle, alreadyInactive })),
          ),
        ),
      )(
        "rejects $lifecycle $kind for inactive final user; already inactive=$alreadyInactive",
        async ({ kind, lifecycle, alreadyInactive }) => {
          const f = await fixture(kind, lifecycle);
          if (alreadyInactive) await f.setUserActive(false);
          await rejectedUnchanged(
            () => f.save({ active: false }),
            kind === "membership" ? "membership_user_inactive" : "management_scope_user_inactive",
          );
        },
      );

      it.each([...kinds, "both"] as const)(
        "inactive user can omit %s under inactive parent without deleting history",
        async (kind) => {
          const f = kind === "both" ? await bothFixture() : await fixture(kind);
          await f.setUserActive(false);
          await f.deactivate("location");
          const rows = await f.relationships(),
            audit = await f.lifecycleAudit();
          await f.save({ accessConfiguration: empty });
          const after = await f.relationships();
          expect(after).toHaveLength(rows.length);
          expect(after.map((row) => row.id)).toEqual(rows.map((row) => row.id));
          expect(after.every((row) => !row.active)).toBe(true);
          const events = (await f.lifecycleAudit()).filter(
            (event) => !audit.some((old) => old.id === event.id),
          );
          expect(events).toHaveLength(rows.length);
          expect(events.map((event) => event.resource_id).sort()).toEqual(
            rows.map((row) => row.id).sort(),
          );
          expect(events.map((event) => event.action).sort()).toEqual(
            (kind === "both"
              ? ["user_membership.deactivated", "management_scope.deactivated"]
              : [
                  kind === "membership"
                    ? "user_membership.deactivated"
                    : "management_scope.deactivated",
                ]
            ).sort(),
          );
          expect(
            events.every(
              (event) => event.metadata.previousActive === true && event.metadata.active === false,
            ),
          ).toBe(true);
        },
      );

      it.each(kinds)(
        "inactive %s preservation still requires final location access and strict identity",
        async (kind) => {
          const f = await fixture(kind);
          await f.setUserActive(false);
          await rejectedUnchanged(
            () => f.save({ locationIds: [pilot] }),
            "access_configuration_location_access_missing",
          );
          const collection = kind === "membership" ? "memberships" : "managementScopes";
          const pair = f.desired[collection][0]!;
          for (const rows of [[pair, pair], [{ ...pair, id: randomUUID(), userId: randomUUID() }]])
            await rejectedUnchanged(
              () => f.save({ accessConfiguration: { ...empty, [collection]: rows } }),
              "validation_failed",
            );
        },
      );

      it.each(["division-scope", "location-scope"] as const)(
        "inactive %s still requires compatible roles and valid scope shape",
        async (kind) => {
          const f = await fixture(kind);
          await f.setUserActive(false);
          await rejectedUnchanged(
            () => f.save({ roles: ["STAFF"] }),
            "management_scope_role_incompatible",
          );
          await rejectedUnchanged(
            () =>
              f.save({
                accessConfiguration: {
                  ...empty,
                  managementScopes: [{ locationId: f.location.id }],
                },
              }),
            "validation_failed",
          );
          await rejectedUnchanged(
            () =>
              f.save({
                roles: ["DIVISION_MANAGER", "LOCATION_MANAGER"],
                accessConfiguration: {
                  ...empty,
                  managementScopes: [
                    { ...f.pair, divisionId: kind === "location-scope" ? f.division.id : null },
                  ],
                },
              }),
            "management_scope_user_inactive",
          );
        },
      );

      it.each(kinds)(
        "another user's active %s cannot be preserved by an inactive target",
        async (kind) => {
          const f = await fixture(kind, "missing");
          await f.users.create(
            {
              active: true,
              displayName: "Other synthetic owner",
              employeeCode: `b1.${randomUUID()}`,
              secret: "4826",
              roles: f.user.roles,
              locationIds: f.user.locationIds,
              accessConfiguration: f.desired,
            },
            f.principal,
          );
          await f.setUserActive(false);
          await rejectedUnchanged(
            () => f.save(),
            kind === "membership" ? "membership_user_inactive" : "management_scope_user_inactive",
          );
        },
      );

      it.each(kinds)(
        "inactive stale editor cannot restore %s after a newer revocation",
        async (kind) => {
          const f = await fixture(kind);
          await f.setUserActive(false);
          const stale = await f.snapshot();
          const row = (await f.relationships())[0]!;
          if (kind === "membership") await f.memberships.deactivate(f.user.id, row.id, f.principal);
          else await f.scopes.deactivate(f.user.id, row.id, f.principal);
          expect((await f.snapshot()).accessStateToken).not.toBe(stale.accessStateToken);
          await rejectedUnchanged(
            () =>
              f.users.update(
                f.user.id,
                {
                  ...stale,
                  accessConfiguration: f.desired,
                  expectedAccessStateToken: stale.accessStateToken,
                  displayName: "Stale inactive edit",
                },
                f.principal,
              ),
            "admin_user_state_stale",
          );
        },
      );

      it.each(kinds.flatMap((kind) => [false, true].map((revoke) => ({ kind, revoke }))))(
        "user reactivation respects stored $kind lifecycle; explicitly revoked=$revoke",
        async ({ kind, revoke }) => {
          const f = await fixture(kind);
          expect(await f.runtimeAllowed()).toBe(true);
          await f.setUserActive(false);
          await f.save();
          expect(await f.runtimeAllowed()).toBe(false);
          if (revoke) await f.save({ accessConfiguration: empty });
          const rows = await f.relationships(),
            audit = await f.lifecycleAudit();
          await f.setUserActive(true);
          expect(await f.relationships()).toEqual(rows);
          expect(await f.lifecycleAudit()).toEqual(audit);
          expect(await f.runtimeAllowed()).toBe(!revoke);
        },
      );

      it("late inactive aggregate failure rolls back user, both relationship mutations and all audits", async () => {
        const f = await bothFixture();
        await f.setUserActive(false);
        await f.deactivate("location");
        const original = f.scopes.setActiveInTransaction.bind(f.scopes);
        const changedMembership = vi.spyOn(f.memberships, "setActiveInTransaction");
        const changedScope = vi
          .spyOn(f.scopes, "setActiveInTransaction")
          .mockImplementation(async (...args) => {
            await original(...args); // Real scope write + audit, after the real membership write + audit.
            throw new Error("Synthetic late inactive aggregate failure");
          });
        const before = await state();
        await expect(f.save({ accessConfiguration: empty })).rejects.toThrow(
          "Synthetic late inactive aggregate failure",
        );
        expect(changedMembership).toHaveBeenCalledOnce();
        expect(changedScope).toHaveBeenCalledOnce();
        expect(await state()).toBe(before);
      });
    });
    it.each(cases)(
      "historical $kind does not waive $parent existence",
      async ({ kind, parent }) => {
        const f = await fixture(kind);
        // Simulate an unavailable parent lookup without deleting catalog/history data.
        const repository = kind === "membership" ? f.mr : f.sr;
        if (parent === "location")
          vi.spyOn(repository, "findLocationById").mockResolvedValue(undefined);
        else if (parent === "division")
          vi.spyOn(repository, "findDivisionById").mockResolvedValue(undefined);
        else vi.spyOn(repository, "findLocationDivisionByPair").mockResolvedValue(undefined);
        await rejectedUnchanged(
          () => f.save(),
          parent === "mapping" ? parentError(kind, parent) : `${parent}_not_found`,
        );
      },
    );
    it.each(["division-scope", "location-scope"] as const)(
      "historical %s still requires its compatible role",
      async (kind) => {
        const f = await fixture(kind);
        await f.deactivate("location");
        for (const role of ["STAFF", "EXECUTIVE_MANAGER", "DEPARTMENT_MANAGER"])
          await rejectedUnchanged(
            () => f.save({ roles: [role] }),
            "management_scope_role_incompatible",
          );
      },
    );
    it.each(kinds)(
      "historical %s does not permit duplicate pairs or client-supplied relationship identity",
      async (kind) => {
        const f = await fixture(kind);
        await f.deactivate("location");
        const collection = kind === "membership" ? "memberships" : "managementScopes";
        const pair = f.desired[collection][0]!;
        for (const rows of [[pair, pair], [{ ...pair, id: randomUUID(), userId: randomUUID() }]])
          await rejectedUnchanged(
            () => f.save({ accessConfiguration: { ...empty, [collection]: rows } }),
            "validation_failed",
          );
      },
    );
    it("changing a location-wide scope into a division scope is a new grant, not preservation", async () => {
      const f = await fixture("location-scope");
      await f.deactivate("location");
      await rejectedUnchanged(
        () =>
          f.save({
            roles: ["LOCATION_MANAGER", "DIVISION_MANAGER"],
            accessConfiguration: { ...empty, managementScopes: [f.pair] },
          }),
        "management_scope_parent_inactive",
      );
      await rejectedUnchanged(
        () =>
          f.save({
            accessConfiguration: { ...empty, managementScopes: [{ locationId: f.location.id }] },
          }),
        "validation_failed",
      );
    });
    it("changing a membership division is a new grant, not preservation", async () => {
      const f = await fixture("membership");
      const division = await f.organization.createDivision(
        { code: `B1_${randomUUID().replaceAll("-", "")}`, name: "Replacement division" },
        f.principal,
      );
      await f.organization.createLocationDivision(
        { locationId: f.location.id, divisionId: division.id },
        f.principal,
      );
      await f.deactivate("location");
      await rejectedUnchanged(
        () =>
          f.save({
            accessConfiguration: {
              ...empty,
              memberships: [{ locationId: f.location.id, divisionId: division.id }],
            },
          }),
        "membership_parent_inactive",
      );
    });
    it.each(kinds)(
      "another user's active %s does not establish target-owned preservation",
      async (kind) => {
        const f = await fixture(kind, "missing");
        await f.users.create(
          {
            active: true,
            displayName: "Other synthetic target",
            employeeCode: `b1.${randomUUID()}`,
            secret: "4826",
            roles: f.user.roles,
            locationIds: f.user.locationIds,
            accessConfiguration: f.desired,
          },
          f.principal,
        );
        await f.deactivate("location");
        await rejectedUnchanged(() => f.save(), parentError(kind, "location"));
      },
    );

    it.each(kinds)("stale editor cannot preserve %s over a newer revocation", async (kind) => {
      const f = await fixture(kind);
      const stale = await f.snapshot();
      const row = (await f.relationships())[0]!;
      if (kind === "membership") await f.memberships.deactivate(f.user.id, row.id, f.principal);
      else await f.scopes.deactivate(f.user.id, row.id, f.principal);
      await f.deactivate("location");
      await rejectedUnchanged(
        () =>
          f.users.update(
            f.user.id,
            {
              ...stale,
              accessConfiguration: f.desired,
              expectedAccessStateToken: stale.accessStateToken,
              displayName: "Stale edit",
            },
            f.principal,
          ),
        "admin_user_state_stale",
      );
      await rejectedUnchanged(() => f.save(), parentError(kind, "location"));
    });
    it("a revoked Executive cannot use historical preservation", async () => {
      const f = await fixture("membership");
      const current = await f.snapshot();
      await f.deactivate("location");
      await f.identity.updateUser(f.actor.id, { ...f.actor, roles: ["STAFF"] });
      const before = await state();
      await expect(
        f.users.update(
          f.user.id,
          {
            ...current,
            accessConfiguration: f.desired,
            expectedAccessStateToken: current.accessStateToken,
          },
          f.principal,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(await state()).toBe(before);
    });
    it("a later aggregate failure rolls back profile/audit writes after historical membership preservation", async () => {
      const f = await fixture("membership");
      await f.scopes.create(f.user.id, f.pair, f.principal);
      await f.deactivate("location");
      const original = f.scopes.assertPreservedInTransaction.bind(f.scopes);
      const preservedMembership = vi.spyOn(f.memberships, "assertPreservedInTransaction");
      vi.spyOn(f.scopes, "assertPreservedInTransaction").mockImplementation(async (...args) => {
        await original(...args);
        throw new Error("Synthetic late failure after historical validation");
      });
      const before = await state();
      await expect(
        f.save({ accessConfiguration: { memberships: [f.pair], managementScopes: [f.pair] } }),
      ).rejects.toThrow("Synthetic late failure");
      expect(preservedMembership).toHaveBeenCalledOnce();
      expect(await state()).toBe(before);
    });

    // Hold a real catalog write transaction after UPDATE, then prove the aggregate
    // is blocked by that backend before releasing it. No timing-only race assertions.
    it.each(
      cases.flatMap((item) =>
        (["active", "inactive", "missing"] as const).map((lifecycle) => ({ ...item, lifecycle })),
      ),
    )(
      "$lifecycle $kind waits for concurrent $parent deactivation and uses the correct lifecycle branch",
      async ({ kind, parent, lifecycle }) => {
        const f = await fixture(kind, lifecycle);
        const current = await f.snapshot(),
          rows = await f.relationships(),
          audit = await f.lifecycleAudit();
        const before = await state();
        let release!: () => void,
          reached!: () => void,
          blockerPid = 0;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const ready = new Promise<void>((resolve) => {
          reached = resolve;
        });
        const hold = async <T>(work: () => Promise<T>, tx: DatabaseTransaction) => {
          const result = await work();
          blockerPid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!
            .pid;
          reached();
          await gate;
          return result;
        };
        if (parent === "location") {
          const original = f.catalog.setLocationActive.bind(f.catalog);
          vi.spyOn(f.catalog, "setLocationActive").mockImplementation((...args) =>
            hold(() => original(...args), args[2]),
          );
        } else if (parent === "division") {
          const original = f.catalog.setDivisionActive.bind(f.catalog);
          vi.spyOn(f.catalog, "setDivisionActive").mockImplementation((...args) =>
            hold(() => original(...args), args[2]),
          );
        } else {
          const original = f.catalog.setLocationDivisionActive.bind(f.catalog);
          vi.spyOn(f.catalog, "setLocationDivisionActive").mockImplementation((...args) =>
            hold(() => original(...args), args[2]),
          );
        }
        const deactivate = f.deactivate(parent);
        await ready;
        const pending = f.users
          .update(
            f.user.id,
            {
              ...current,
              accessConfiguration: f.desired,
              expectedAccessStateToken: current.accessStateToken,
              displayName: "Concurrent historical edit",
            },
            f.principal,
          )
          .then(
            (saved) => ({ saved, error: undefined }),
            (error) => ({ saved: undefined, error }),
          );
        let observed = false;
        try {
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline) {
            if (
              (
                await db.query<{ waiting: boolean }>(
                  "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting",
                  [blockerPid],
                )
              ).rows[0]?.waiting
            ) {
              observed = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
        } finally {
          release();
          await deactivate;
        }
        const result = await pending;
        expect(observed).toBe(true);
        if (lifecycle === "active") {
          expect(result.error).toBeUndefined();
          expect(result.saved!.displayName).toBe("Concurrent historical edit");
          expect(await f.relationships()).toEqual(rows);
          expect(await f.lifecycleAudit()).toEqual(audit);
          expect(await f.snapshot()).toEqual(result.saved);
          expect(await f.runtimeAllowed()).toBe(false);
        } else {
          expect(result.error).toMatchObject({
            status: 409,
            response: { error: parentError(kind, parent) },
          });
          expect(await state()).toBe(before);
        }
      },
    );
  },
);
