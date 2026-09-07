import { createHash, randomUUID } from "node:crypto";
import {
  type AdminAccessConfigurationInput,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AuthPrincipal,
  adminCreateUserSchema,
  adminUpdateUserSchema,
  pilotLocations,
} from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import { AuditService } from "../audit/audit.service";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AssignmentEligibilityRepository } from "../work-requests/assignment-eligibility.repository";
import { AdminUserAccessService } from "./admin-user-access.service";
import { AdminUsersService } from "./admin-users.service";

const locations = pilotLocations.map((location) => location.id);
const location = locations[0]!;
const division = randomUUID();
const otherDivision = randomUUID();
const pair = { locationId: location, divisionId: division };
const empty: AdminAccessConfigurationInput = { memberships: [], managementScopes: [] };
const both: AdminAccessConfigurationInput = { memberships: [pair], managementScopes: [pair] };
function input(accessConfiguration?: AdminAccessConfigurationInput): AdminCreateUserInput {
  return {
    active: true,
    displayName: "Synthetic provisioning",
    employeeCode: `slice.${randomUUID().slice(0, 12)}`,
    roles: ["DIVISION_MANAGER"],
    locationIds: [location],
    secret: "4826",
    accessConfiguration,
  };
}
const tokenShape = `v1:${"0".repeat(64)}`;
const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

describe("Aggregate access contracts and memory compatibility", () => {
  it.each([undefined, null, "", "v2:" + "0".repeat(64), "v1:bad"])(
    "rejects a missing or malformed expected token (%#)",
    (expectedAccessStateToken) => {
      expect(
        adminUpdateUserSchema.safeParse({ ...input(empty), expectedAccessStateToken }).success,
      ).toBe(false);
    },
  );
  it("rejects an orphan token and keeps create and legacy update token-free", () => {
    expect(
      adminUpdateUserSchema.safeParse({ ...input(), expectedAccessStateToken: tokenShape }).success,
    ).toBe(false);
    expect(adminUpdateUserSchema.safeParse(input()).success).toBe(true);
    expect(adminCreateUserSchema.safeParse(input(both)).success).toBe(true);
  });
  it("distinguishes omission from explicit empty and retains legacy top-level stripping", () => {
    expect(
      adminCreateUserSchema.parse({ ...input(), legacyExtra: true }).accessConfiguration,
    ).toBeUndefined();
    expect(
      adminUpdateUserSchema.parse({ ...input(empty), expectedAccessStateToken: tokenShape })
        .accessConfiguration,
    ).toEqual(empty);
  });
  it.each([
    null,
    {},
    { memberships: [] },
    { ...empty, extra: true },
    { ...empty, memberships: [{ ...pair, active: true }] },
    { ...empty, managementScopes: [{ ...pair, userId: randomUUID() }] },
    { ...empty, memberships: [{ ...pair, divisionId: null }] },
    { ...empty, managementScopes: [{ locationId: location }] },
    { ...empty, memberships: [{ ...pair, locationId: "bad" }] },
    { ...empty, memberships: [pair, { ...pair, divisionId: division.toUpperCase() }] },
    {
      ...empty,
      managementScopes: [
        { ...pair, divisionId: null },
        { ...pair, divisionId: null },
      ],
    },
  ])("rejects malformed, extra or duplicate aggregate fields (%#)", (accessConfiguration) => {
    for (const schema of [adminCreateUserSchema, adminUpdateUserSchema]) {
      expect(
        schema.safeParse({ ...input(), accessConfiguration, expectedAccessStateToken: tokenShape })
          .success,
      ).toBe(false);
    }
  });
  it("rejects aggregate create/update in memory before identity or audit mutation; old payloads work", async () => {
    const identity = new IdentityService(
      new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }),
    );
    const audit = new AuditService();
    const service = new AdminUsersService(
      audit,
      new AuthorizationService(),
      identity,
      new OrganizationService(),
    );
    const actor = (await identity.listAdminUsers()).find((user) =>
      user.roles.includes("EXECUTIVE_MANAGER"),
    )!;
    const principal = { ...actor, userId: actor.id };
    const user = await service.create(input(), principal);
    await service.update(user.id, { ...input(), employeeCode: user.employeeCode }, principal);
    const before = digest([await identity.listAdminUsers(), await audit.list()]);
    for (const access of [empty, both]) {
      await expect(service.create(input(access), principal)).rejects.toMatchObject({
        response: { error: "access_configuration_storage_unsupported" },
      });
      await expect(
        service.update(
          user.id,
          { ...input(access), expectedAccessStateToken: tokenShape },
          principal,
        ),
      ).rejects.toMatchObject({
        response: { error: "access_configuration_storage_unsupported" },
      });
    }
    expect(digest([await identity.listAdminUsers(), await audit.list()])).toBe(before);
    await expect(service.accessState(user.id, principal)).rejects.toMatchObject({
      response: { error: "access_configuration_storage_unsupported" },
    });
  });
});

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_admin",
  sourceConnectionString: process.env.BH103_ADMIN_ATOMIC_POSTGRES_URL,
});

describe.skipIf(!harness.target.allowed)(
  "Atomic aggregate provisioning — real disposable PostgreSQL",
  () => {
    let db: DatabaseService;
    let created: CreatedPostgresTestDatabase;
    beforeAll(async () => {
      created = await harness.createDatabase("bh103_admin_access");
      db = new DatabaseService(
        new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
      );
      await db.onModuleInit();
      for (const [id, code] of [
        [division, "FINANCE"],
        [otherDivision, "SLICE_OTHER"],
      ]) {
        await db.query("INSERT INTO divisions(id,code,name,active) VALUES($1,$2,$2,true)", [
          id,
          code,
        ]);
        for (const locationId of locations)
          await db.query(
            "INSERT INTO location_divisions(id,location_id,division_id,active) VALUES($1,$2,$3,true)",
            [randomUUID(), locationId, id],
          );
      }
    }, 60_000);
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      if (created) await harness.closeAndDrop(created, [db]);
    }, 60_000);

    async function fixture() {
      const audit = new AuditService(db);
      const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
      const authorization = new AuthorizationService();
      const mr = new AdminUserMembershipsRepository(db);
      const sr = new AdminUserManagementScopesRepository(db);
      const memberships = new AdminUserMembershipsService(audit, authorization, mr);
      const scopes = new AdminUserManagementScopesService(audit, authorization, sr);
      const access = new AdminUserAccessService(memberships, mr, scopes, sr);
      const service = new AdminUsersService(
        audit,
        authorization,
        identity,
        new OrganizationService(),
        access,
        new AdminOrganizationRepository(db),
      );
      const actor = await identity.createUser({
        ...input(),
        roles: ["EXECUTIVE_MANAGER"],
        locationIds: locations,
      });
      const principal: AuthPrincipal = { ...actor, userId: actor.id };
      return {
        audit,
        identity,
        authorization,
        mr,
        sr,
        memberships,
        scopes,
        access,
        service,
        actor,
        principal,
      };
    }
    async function updateCurrent(
      f: Awaited<ReturnType<typeof fixture>>,
      userId: string,
      body: Omit<AdminUpdateUserInput, "expectedAccessStateToken">,
      principal: AuthPrincipal,
    ) {
      const expectedAccessStateToken = body.accessConfiguration
        ? (await f.service.accessState(userId, principal)).accessStateToken
        : undefined;
      return f.service.update(userId, { ...body, expectedAccessStateToken }, principal);
    }
    // Compare complete persisted state without exposing credential hashes in assertion diffs.
    async function snapshot(): Promise<string> {
      const rows = [];
      for (const table of [
        "users",
        "user_location_divisions",
        "user_management_scopes",
        "audit_events",
      ]) {
        rows.push((await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows);
      }
      return digest(rows);
    }
    async function rejectedUnchanged(
      action: () => Promise<unknown>,
      code?: string,
      injectedError?: string,
    ) {
      const before = await snapshot();
      if (code) await expect(action()).rejects.toMatchObject({ response: { error: code } });
      else await expect(action()).rejects.toThrow(injectedError);
      expect(await snapshot()).toBe(before);
    }

    function desiredFrom(
      state: Awaited<ReturnType<AdminUsersService["accessState"]>>,
    ): AdminAccessConfigurationInput {
      const activePairs = (rows: typeof state.accessConfiguration.managementScopes) =>
        rows
          .filter((row) => row.active)
          .map(({ locationId, divisionId }) => ({ locationId, divisionId }));
      return {
        memberships: state.accessConfiguration.memberships
          .filter((row) => row.active)
          .map(({ locationId, divisionId }) => ({ locationId, divisionId })),
        managementScopes: activePairs(state.accessConfiguration.managementScopes),
      };
    }

    async function assertStaleUnchanged(
      f: Awaited<ReturnType<typeof fixture>>,
      userId: string,
      body: AdminUpdateUserInput,
      principal = f.principal,
    ) {
      const before = await snapshot();
      const write = vi.spyOn(f.identity, "updateUser");
      const audit = vi.spyOn(f.audit, "record");
      await expect(f.service.update(userId, body, principal)).rejects.toMatchObject({
        status: 409,
        response: { error: "admin_user_state_stale" },
      });
      expect(write).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
      expect(await snapshot()).toBe(before);
      write.mockRestore();
      audit.mockRestore();
    }

    it("rejects the second stale aggregate editor without changing S1 or adding audit; current token succeeds", async () => {
      const f = await fixture();
      const second = await fixture();
      const { secret, ...basic } = input(both);
      const user = await f.service.create(
        { ...basic, secret, locationIds: locations },
        f.principal,
      );
      const s0 = await f.service.accessState(user.id, second.principal);
      const extra = { locationId: locations[1]!, divisionId: otherDivision };
      const s1 = await f.service.update(
        user.id,
        {
          ...basic,
          displayName: "New authoritative name",
          employeeCode: `new.${randomUUID().slice(0, 12)}`,
          email: "synthetic@example.invalid",
          roles: ["DIVISION_MANAGER", "ACCOUNTING"],
          locationIds: [extra.locationId],
          accessConfiguration: { memberships: [extra], managementScopes: [extra] },
          expectedAccessStateToken: s0.accessStateToken,
        },
        f.principal,
      );
      expect(s1.accessStateToken).not.toBe(s0.accessStateToken);
      await assertStaleUnchanged(
        f,
        user.id,
        {
          ...basic,
          displayName: "Stale unrelated edit",
          locationIds: locations,
          expectedAccessStateToken: s0.accessStateToken,
        },
        second.principal,
      );
      expect(await f.service.accessState(user.id, f.principal)).toEqual(s1);
      const fresh = await f.service.accessState(user.id, second.principal);
      const cleared = await f.service.update(
        user.id,
        {
          ...basic,
          locationIds: fresh.locationIds,
          accessConfiguration: empty,
          expectedAccessStateToken: fresh.accessStateToken,
        },
        second.principal,
      );
      expect(cleared.accessStateToken).not.toBe(fresh.accessStateToken);
      expect(
        [
          ...cleared.accessConfiguration!.memberships,
          ...cleared.accessConfiguration!.managementScopes,
        ].every((row) => !row.active),
      ).toBe(true);
      expect(await f.service.accessState(user.id, f.principal)).toEqual(cleared);
      await assertStaleUnchanged(f, user.id, {
        ...basic,
        locationIds: fresh.locationIds,
        expectedAccessStateToken: fresh.accessStateToken,
      });
    });

    it.each([
      ["membership", "create"],
      ["membership", "activate"],
      ["membership", "deactivate"],
      ["scope", "create"],
      ["scope", "activate"],
      ["scope", "deactivate"],
    ] as const)(
      "standalone %s %s invalidates the token and survives stale aggregate replacement",
      async (kind, action) => {
        const f = await fixture();
        const { secret, ...body } = input(action === "create" ? empty : both);
        const user = await f.service.create({ ...body, secret }, f.principal);
        const lifecycle = kind === "membership" ? f.memberships : f.scopes;
        const collection = kind === "membership" ? "memberships" : "managementScopes";
        const row = user.accessConfiguration![collection][0];
        if (action === "activate") await lifecycle.deactivate(user.id, row!.id, f.principal);
        const s0 = await f.service.accessState(user.id, f.principal);
        const changed =
          action === "create"
            ? await lifecycle.create(user.id, pair, f.principal)
            : await lifecycle[action](user.id, row!.id, f.principal);
        const s1 = await f.service.accessState(user.id, f.principal);
        expect(s1.updatedAt).toBe(s0.updatedAt); // Child mutations do not advance users.updated_at.
        expect(s1.accessStateToken).not.toBe(s0.accessStateToken);
        expect(
          s1.accessConfiguration[collection].find((item) => item.id === changed.id)?.active,
        ).toBe(action !== "deactivate");
        await assertStaleUnchanged(f, user.id, {
          ...body,
          displayName: "Stale edit must not undo lifecycle",
          accessConfiguration: desiredFrom(s0),
          expectedAccessStateToken: s0.accessStateToken,
        });
        expect(await f.service.accessState(user.id, f.principal)).toEqual(s1);
        const accepted = await f.service.update(
          user.id,
          {
            ...body,
            displayName: "Current editor",
            accessConfiguration: desiredFrom(s1),
            expectedAccessStateToken: s1.accessStateToken,
          },
          f.principal,
        );
        expect(accepted.accessStateToken).not.toBe(s1.accessStateToken);
        expect(accepted.accessConfiguration).toEqual(s1.accessConfiguration);
      },
    );

    it.each([
      "displayName",
      "roles",
      "locationIds",
      "active",
      "employeeCode",
      "email",
      "secret",
    ] as const)("a legacy basic %s edit invalidates the aggregate token", async (field) => {
      const f = await fixture();
      const { secret, ...body } = input(empty);
      const user = await f.service.create({ ...body, secret }, f.principal);
      const s0 = await f.service.accessState(user.id, f.principal);
      const changes = {
        displayName: "Changed basic name",
        roles: ["STAFF"],
        locationIds: [locations[1]!],
        active: false,
        employeeCode: `edited.${randomUUID().slice(0, 12)}`,
        email: "changed@example.invalid",
        secret: "1937",
      };
      await f.service.update(
        user.id,
        {
          ...body,
          accessConfiguration: undefined,
          [field]: changes[field],
        },
        f.principal,
      );
      // Credential state must be detected even if the timestamp did not advance.
      if (field === "secret")
        await db.query("UPDATE users SET updated_at=$2 WHERE id=$1", [user.id, s0.updatedAt]);
      const s1 = await f.service.accessState(user.id, f.principal);
      expect(s1.accessStateToken).not.toBe(s0.accessStateToken);
      await assertStaleUnchanged(f, user.id, {
        ...body,
        expectedAccessStateToken: s0.accessStateToken,
      });
      expect(await f.service.accessState(user.id, f.principal)).toEqual(s1);
    });

    it.each([undefined, "bad", null])(
      "missing/malformed token (%#) cannot mutate or audit aggregate state",
      async (expectedAccessStateToken) => {
        const f = await fixture();
        const user = await f.service.create(input(both), f.principal);
        const write = vi.spyOn(f.identity, "updateUser");
        const audit = vi.spyOn(f.audit, "record");
        await rejectedUnchanged(
          () =>
            f.service.update(
              user.id,
              {
                ...input(empty),
                expectedAccessStateToken,
              },
              f.principal,
            ),
          "validation_failed",
        );
        expect(write).not.toHaveBeenCalled();
        expect(audit).not.toHaveBeenCalled();
      },
    );

    it("snapshot tokens are stable across reads and unordered collections and expose no credential state", async () => {
      const f = await fixture();
      const extra = { locationId: locations[1]!, divisionId: otherDivision };
      const body = {
        ...input({ memberships: [pair, extra], managementScopes: [pair, extra] }),
        roles: ["DIVISION_MANAGER", "ACCOUNTING"] as AdminCreateUserInput["roles"],
        locationIds: locations,
      };
      const user = await f.service.create(body, f.principal);
      await f.memberships.deactivate(
        user.id,
        user.accessConfiguration!.memberships[0]!.id,
        f.principal,
      );
      await f.scopes.deactivate(
        user.id,
        user.accessConfiguration!.managementScopes[0]!.id,
        f.principal,
      );
      const before = await snapshot();
      const state = await f.service.accessState(user.id, f.principal);
      expect(await f.service.accessState(user.id, f.principal)).toEqual(state);
      expect(await snapshot()).toBe(before); // GET creates no audit or other persisted state.
      expect(state.accessStateToken).toMatch(/^v1:[a-f0-9]{64}$/);
      expect(state.accessConfiguration.memberships.some((row) => !row.active)).toBe(true);
      expect(state.accessConfiguration.managementScopes.some((row) => !row.active)).toBe(true);
      const credentials = await db.query<{ secret_hash: string }>(
        "SELECT secret_hash FROM users WHERE id=$1",
        [user.id],
      );
      expect(JSON.stringify(state).includes(credentials.rows[0]!.secret_hash)).toBe(false);
      expect(state).not.toHaveProperty("secret");
      expect(state).not.toHaveProperty("secretHash");
      expect(state).not.toHaveProperty("secret_hash");
      await db.query("UPDATE users SET roles=$2::jsonb, location_ids=$3::jsonb WHERE id=$1", [
        user.id,
        JSON.stringify([...body.roles].reverse()),
        JSON.stringify([...locations].reverse()),
      ]);
      const memberships = f.mr.listByUserId.bind(f.mr);
      const scopes = f.sr.listByUserId.bind(f.sr);
      vi.spyOn(f.mr, "listByUserId").mockImplementation(async (...args) =>
        (await memberships(...args)).reverse(),
      );
      vi.spyOn(f.sr, "listByUserId").mockImplementation(async (...args) =>
        (await scopes(...args)).reverse(),
      );
      expect((await f.service.accessState(user.id, f.principal)).accessStateToken).toBe(
        state.accessStateToken,
      );
    });

    it("access-state read rejects invalid IDs, missing users and revoked/forged actors without auditing", async () => {
      const f = await fixture();
      const user = await f.service.create(input(both), f.principal);
      await rejectedUnchanged(() => f.service.accessState("bad", f.principal), "validation_failed");
      await expect(f.service.accessState(randomUUID(), f.principal)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        f.service.accessState(user.id, { ...f.principal, roles: ["STAFF"] }),
      ).rejects.toMatchObject({ status: 403 });
      await f.identity.updateUser(f.actor.id, { ...input(), roles: ["STAFF"] });
      await rejectedUnchanged(() => f.service.accessState(user.id, f.principal));
    });

    it("snapshot and stale update wait for a real standalone revocation and observe its committed state", async () => {
      const f = await fixture();
      const { secret, ...body } = input(both);
      const user = await f.service.create({ ...body, secret }, f.principal);
      const s0 = await f.service.accessState(user.id, f.principal);
      const original = f.scopes.setActiveInTransaction.bind(f.scopes);
      let release!: () => void;
      let reached!: () => void;
      let blockerPid = 0;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        reached = resolve;
      });
      vi.spyOn(f.scopes, "setActiveInTransaction").mockImplementation(async (...args) => {
        const result = await original(...args);
        blockerPid = (await args[4].query<{ pid: number }>("SELECT pg_backend_pid() AS pid"))
          .rows[0]!.pid;
        reached();
        await gate;
        return result;
      });
      const beforeAudits = await f.audit.list();
      const revoke = f.scopes.deactivate(
        user.id,
        s0.accessConfiguration.managementScopes[0]!.id,
        f.principal,
      );
      await ready;
      const write = vi.spyOn(f.identity, "updateUser");
      const read = f.service.accessState(user.id, f.principal);
      const stale = f.service
        .update(user.id, { ...body, expectedAccessStateToken: s0.accessStateToken }, f.principal)
        .then(
          () => ({ status: 200, error: undefined }),
          (error) => ({ status: error.status, error: error.response.error }),
        );
      let observed = false;
      try {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const blocking = await db.query<{ waiting: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting",
            [blockerPid],
          );
          if (blocking.rows[0]?.waiting) {
            observed = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      } finally {
        release();
        await revoke;
      }
      const state = await read;
      expect(await stale).toEqual({ status: 409, error: "admin_user_state_stale" });
      expect(observed).toBe(true);
      expect(write).not.toHaveBeenCalled();
      expect(state.accessConfiguration.managementScopes[0]!.active).toBe(false);
      expect(state.accessStateToken).not.toBe(s0.accessStateToken);
      expect(await f.service.accessState(user.id, f.principal)).toEqual(state);
      const addedAudits = (await f.audit.list()).filter(
        (event) => !beforeAudits.some((old) => old.id === event.id),
      );
      expect(addedAudits.map((event) => event.action)).toEqual(["management_scope.deactivated"]);
    });

    const cases: Array<
      [string, AdminCreateUserInput["roles"], AdminAccessConfigurationInput, string[]]
    > = [
      ["Staff", ["STAFF"], { memberships: [pair], managementScopes: [] }, [location]],
      [
        "Location Manager",
        ["LOCATION_MANAGER"],
        { memberships: [], managementScopes: [{ locationId: location, divisionId: null }] },
        [location],
      ],
      ["Division Manager one location", ["DIVISION_MANAGER"], both, [location]],
      [
        "Division Manager three locations",
        ["DIVISION_MANAGER"],
        {
          memberships: locations.map((locationId) => ({ locationId, divisionId: division })),
          managementScopes: locations.map((locationId) => ({ locationId, divisionId: division })),
        },
        locations,
      ],
    ];
    it.each(cases)(
      "creates and edits %s with exact relationships, user state and audit",
      async (_name, roles, accessConfiguration, locationIds) => {
        const f = await fixture();
        const body = { ...input(accessConfiguration), roles, locationIds };
        const saved = await f.service.create(body, f.principal);
        expect(saved.roles).toEqual(roles);
        expect(saved.locationIds).toEqual(locationIds);
        expect(saved.active).toBe(true);
        const state = saved.accessConfiguration!;
        expect(
          state.memberships.map(({ locationId, divisionId }) => ({ locationId, divisionId })),
        ).toEqual(accessConfiguration.memberships);
        expect(
          state.managementScopes.map(({ locationId, divisionId }) => ({ locationId, divisionId })),
        ).toEqual(accessConfiguration.managementScopes);
        expect(
          [...state.memberships, ...state.managementScopes].every(
            (row) => row.active && row.userId === saved.id,
          ),
        ).toBe(true);
        expect(await f.mr.listByUserId(saved.id)).toEqual(state.memberships);
        expect(await f.sr.listByUserId(saved.id)).toEqual(state.managementScopes);
        const events = (await f.audit.list()).filter((event) => event.actorId === f.actor.id);
        expect(events.map((event) => event.action).sort()).toEqual(
          [
            "user.created",
            ...state.memberships.map(() => "user_membership.created"),
            ...state.managementScopes.map(() => "management_scope.created"),
          ].sort(),
        );
        expect(
          events.every((event) => !/secret|pin|hash/i.test(JSON.stringify(event.metadata))),
        ).toBe(true);
        const edited = await updateCurrent(
          f,
          saved.id,
          { ...body, secret: undefined, displayName: "Edited synthetic" },
          f.principal,
        );
        expect(edited.displayName).toBe("Edited synthetic");
        expect(edited.accessConfiguration).toEqual(state);
        expect((await f.audit.list()).filter((event) => event.actorId === f.actor.id)).toHaveLength(
          events.length + 1,
        );
      },
    );

    it("old create writes no relationships; old update leaves active and revoked relationships unchanged", async () => {
      const f = await fixture();
      const old = await f.service.create(input(), f.principal);
      expect(old.accessConfiguration).toBeUndefined();
      expect(await f.mr.listByUserId(old.id)).toEqual([]);
      expect(await f.sr.listByUserId(old.id)).toEqual([]);
      const user = await f.service.create(input(both), f.principal);
      await f.scopes.deactivate(
        user.id,
        user.accessConfiguration!.managementScopes[0]!.id,
        f.principal,
      );
      const before = [await f.mr.listByUserId(user.id), await f.sr.listByUserId(user.id)];
      const updated = await updateCurrent(
        f,
        user.id,
        { ...input(), roles: ["DIVISION_MANAGER", "ACCOUNTING"] },
        f.principal,
      );
      expect(updated.accessConfiguration).toBeUndefined();
      expect([await f.mr.listByUserId(user.id), await f.sr.listByUserId(user.id)]).toEqual(before);
    });

    it("membership is not authority; scope is not eligibility; FINANCE is not ACCOUNTING", async () => {
      const f = await fixture();
      const member = await f.service.create(
        input({ memberships: [pair], managementScopes: [] }),
        f.principal,
      );
      const manager = await f.service.create(
        input({ memberships: [], managementScopes: [pair] }),
        f.principal,
      );
      const eligibility = new AssignmentEligibilityRepository(db);
      expect(await eligibility.hasActiveMembership(member.id, location, division)).toBe(true);
      expect(await eligibility.hasActiveMembership(manager.id, location, division)).toBe(false);
      const authority = new TaskManagementScopeAuthorization(f.authorization);
      await db.transaction(async (tx) => {
        await expect(
          authority.assertExactScope(member.id, location, division, tx),
        ).rejects.toThrow();
        await authority.assertExactScope(manager.id, location, division, tx);
        await expect(
          authority.assertExactScope(manager.id, locations[1]!, division, tx),
        ).rejects.toThrow();
        await expect(
          authority.assertExactScope(manager.id, location, otherDivision, tx),
        ).rejects.toThrow();
      });
      expect(member.roles).toEqual(["DIVISION_MANAGER"]);
      expect(manager.roles).toEqual(["DIVISION_MANAGER"]);
      for (const role of ["ACCOUNTING", "EXECUTIVE_MANAGER", "DEPARTMENT_MANAGER"] as const) {
        const user = await f.service.create({ ...input(empty), roles: [role] }, f.principal);
        expect(user.accessConfiguration).toEqual(empty);
        expect(user.roles).toEqual([role]);
      }
    });

    it("external membership remains permitted but never makes an external partner assignable", async () => {
      const f = await fixture();
      const user = await f.service.create(
        { ...input({ memberships: [pair], managementScopes: [] }), roles: ["EXTERNAL_PARTNER"] },
        f.principal,
      );
      expect(user.accessConfiguration!.memberships).toHaveLength(1);
      expect(
        await new AssignmentEligibilityRepository(db).hasActiveMembership(
          user.id,
          location,
          division,
        ),
      ).toBe(false);
    });
    it.each([
      ["DIVISION_MANAGER", null],
      ["LOCATION_MANAGER", division],
      ["DEPARTMENT_MANAGER", division],
      ["STAFF", division],
      ["EXTERNAL_PARTNER", division],
      ["EXECUTIVE_MANAGER", division],
    ] as const)(
      "rejects incompatible %s scope %s without partial writes",
      async (role, divisionId) => {
        const f = await fixture();
        await rejectedUnchanged(
          () =>
            f.service.create(
              {
                ...input({ ...empty, managementScopes: [{ locationId: location, divisionId }] }),
                roles: [role],
              },
              f.principal,
            ),
          "management_scope_role_incompatible",
        );
      },
    );
    it.each(["memberships", "managementScopes"] as const)(
      "rejects inactive target and missing current location for %s",
      async (collection) => {
        const f = await fixture();
        await rejectedUnchanged(() =>
          f.service.create(
            { ...input({ ...empty, [collection]: [pair] }), active: false },
            f.principal,
          ),
        );
        await rejectedUnchanged(
          () =>
            f.service.create(
              input({ ...empty, [collection]: [{ ...pair, locationId: locations[1] }] }),
              f.principal,
            ),
          "access_configuration_location_access_missing",
        );
      },
    );
    it("rejects forged actor and extra aggregate fields without touching state", async () => {
      const f = await fixture();
      await rejectedUnchanged(() =>
        f.service.create(input(both), { ...f.principal, roles: ["STAFF"] }),
      );
      await rejectedUnchanged(
        () =>
          f.service.create(
            { ...input(both), accessConfiguration: { ...both, roles: ["EXECUTIVE_MANAGER"] } },
            f.principal,
          ),
        "validation_failed",
      );
    });

    it.each(["user", "membership", "scope", "audit"] as const)(
      "rolls back ALL create state after %s has been written",
      async (stage) => {
        const f = await fixture();
        if (stage === "user") {
          const original = f.identity.createUser.bind(f.identity);
          vi.spyOn(f.identity, "createUser").mockImplementation(async (...args) => {
            await original(...args);
            throw new Error("injected after user");
          });
        } else if (stage === "membership") {
          const original = f.memberships.createInTransaction.bind(f.memberships);
          vi.spyOn(f.memberships, "createInTransaction").mockImplementation(async (...args) => {
            await original(...args);
            throw new Error("injected after membership");
          });
        } else if (stage === "scope") {
          const original = f.scopes.createInTransaction.bind(f.scopes);
          vi.spyOn(f.scopes, "createInTransaction").mockImplementation(async (...args) => {
            await original(...args);
            throw new Error("injected after scope");
          });
        } else {
          const original = f.audit.record.bind(f.audit);
          vi.spyOn(f.audit, "record").mockImplementation(async (...args) => {
            const saved = await original(...args);
            if (args[0].action === "management_scope.created")
              throw new Error("injected late audit");
            return saved;
          });
        }
        const body = input(both);
        await rejectedUnchanged(
          () => f.service.create(body, f.principal),
          undefined,
          stage === "audit" ? "injected late audit" : `injected after ${stage}`,
        );
        expect(
          (await db.query("SELECT id FROM users WHERE employee_code=$1", [body.employeeCode])).rows,
        ).toHaveLength(0);
      },
    );

    it("reconciles stable identities, explicit empty, reactivation and unrelated revoked history", async () => {
      const f = await fixture();
      const extra = { locationId: locations[1]!, divisionId: otherDivision };
      const initial = { memberships: [pair, extra], managementScopes: [pair, extra] };
      const body = {
        ...input(initial),
        locationIds: locations,
        roles: ["DIVISION_MANAGER", "ACCOUNTING"] as AdminCreateUserInput["roles"],
      };
      const user = await f.service.create(body, f.principal);
      const original = user.accessConfiguration!;
      await updateCurrent(f, user.id, { ...body, accessConfiguration: empty }, f.principal);
      const revoked = [await f.mr.listByUserId(user.id), await f.sr.listByUserId(user.id)];
      expect(revoked.flat().every((row) => !row.active)).toBe(true);
      const restored = await updateCurrent(
        f,
        user.id,
        { ...body, accessConfiguration: both },
        f.principal,
      );
      for (const collection of ["memberships", "managementScopes"] as const) {
        const rows = restored.accessConfiguration![collection];
        expect(rows.map((row) => row.id)).toEqual(original[collection].map((row) => row.id));
        expect(rows.find((row) => row.locationId === location)!.active).toBe(true);
        expect(rows.find((row) => row.locationId === extra.locationId)).toEqual(
          revoked[collection === "memberships" ? 0 : 1]!.find(
            (row) => row.locationId === extra.locationId,
          ),
        );
      }
      const again = await updateCurrent(
        f,
        user.id,
        { ...body, accessConfiguration: both },
        f.principal,
      );
      expect(again.accessConfiguration).toEqual(restored.accessConfiguration);
      expect(again.roles).toEqual(body.roles);
    });

    it.each(["scope", "audit"] as const)(
      "restores EXACT active/inactive/user/audit state on late update %s failure",
      async (stage) => {
        const f = await fixture();
        const extra = { locationId: locations[1]!, divisionId: otherDivision };
        const user = await f.service.create(
          {
            ...input({ memberships: [pair, extra], managementScopes: [pair, extra] }),
            locationIds: locations,
          },
          f.principal,
        );
        await f.memberships.deactivate(
          user.id,
          user.accessConfiguration!.memberships[1]!.id,
          f.principal,
        );
        await f.scopes.deactivate(
          user.id,
          user.accessConfiguration!.managementScopes[1]!.id,
          f.principal,
        );
        if (stage === "scope") {
          const original = f.scopes.setActiveInTransaction.bind(f.scopes);
          vi.spyOn(f.scopes, "setActiveInTransaction").mockImplementation(async (...args) => {
            const result = await original(...args);
            if (args[2]) throw new Error("injected reactivation failure");
            return result;
          });
        } else {
          const original = f.audit.record.bind(f.audit);
          vi.spyOn(f.audit, "record").mockImplementation(async (...args) => {
            const saved = await original(...args);
            if (args[0].action === "management_scope.reactivated")
              throw new Error("injected update audit");
            return saved;
          });
        }
        await rejectedUnchanged(
          () =>
            updateCurrent(
              f,
              user.id,
              {
                ...input({ memberships: [extra], managementScopes: [extra] }),
                locationIds: locations,
                roles: ["DIVISION_MANAGER", "ACCOUNTING"],
                displayName: "Must roll back",
                secret: "1937",
              },
              f.principal,
            ),
          undefined,
          stage === "scope" ? "injected reactivation failure" : "injected update audit",
        );
      },
    );

    it.each(["location", "division", "mapping", "missing-division", "missing-location"] as const)(
      "validates catalog %s for both collections",
      async (state) => {
        const f = await fixture();
        const sql =
          state === "location"
            ? "UPDATE locations SET active=$1 WHERE id=$2"
            : state === "division"
              ? "UPDATE divisions SET active=$1 WHERE id=$2"
              : state === "mapping"
                ? "UPDATE location_divisions SET active=$1 WHERE division_id=$2"
                : undefined;
        const target = state === "location" ? location : division;
        if (sql) await db.query(sql, [false, target]);
        try {
          for (const collection of ["memberships", "managementScopes"] as const) {
            const requested = {
              ...pair,
              ...(state === "missing-division" ? { divisionId: randomUUID() } : {}),
              ...(state === "missing-location" ? { locationId: randomUUID() } : {}),
            };
            await rejectedUnchanged(() =>
              f.service.create(
                {
                  ...input({ ...empty, [collection]: [requested] }),
                  locationIds: [requested.locationId],
                },
                f.principal,
              ),
            );
          }
        } finally {
          if (sql) await db.query(sql, [true, target]);
        }
      },
    );

    it("validates preserved active scopes against changed roles; explicit removal permits inactive target", async () => {
      const f = await fixture();
      const user = await f.service.create(input(both), f.principal);
      await rejectedUnchanged(
        () => updateCurrent(f, user.id, { ...input(both), roles: ["STAFF"] }, f.principal),
        "management_scope_role_incompatible",
      );
      const inactive = await updateCurrent(
        f,
        user.id,
        { ...input(empty), active: false, roles: ["STAFF"] },
        f.principal,
      );
      expect(inactive.active).toBe(false);
      expect(
        [
          ...inactive.accessConfiguration!.memberships,
          ...inactive.accessConfiguration!.managementScopes,
        ].every((row) => !row.active),
      ).toBe(true);
    });

    it.each(["create", "update"] as const)(
      "rechecks actor after waiting for real concurrent revocation on %s",
      async (operation) => {
        const f = await fixture();
        const user = await f.service.create(input(both), f.principal);
        let release!: () => void;
        let locked!: () => void;
        let blockerPid = 0;
        const ready = new Promise<void>((resolve) => {
          locked = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const revoke = db.transaction(async (tx) => {
          blockerPid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!
            .pid;
          await tx.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.actor.id]);
          locked();
          await gate;
        });
        await ready;
        const before = await snapshot();
        const body = input(both);
        const pending = (
          operation === "create"
            ? f.service.create(body, f.principal)
            : f.service.update(
                user.id,
                { ...body, expectedAccessStateToken: user.accessStateToken },
                f.principal,
              )
        ).then(
          () => ({ status: 200 }),
          (error: { status: number }) => ({ status: error.status }),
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
          await revoke;
        }
        expect(await pending).toEqual({ status: 403 });
        expect(observed).toBe(true);
        // Restore only the intentional concurrent change to compare every aggregate row.
        await db.query("UPDATE users SET roles='[\"EXECUTIVE_MANAGER\"]'::jsonb WHERE id=$1", [
          f.actor.id,
        ]);
        expect(await snapshot()).toBe(before);
      },
    );

    it("serializes duplicate aggregate creates to one complete user and audit set", async () => {
      const f = await fixture();
      const body = input(both);
      const result = await Promise.allSettled([
        f.service.create(body, f.principal),
        f.service.create(body, f.principal),
      ]);
      expect(result.filter((row) => row.status === "fulfilled")).toHaveLength(1);
      expect(result.filter((row) => row.status === "rejected")).toHaveLength(1);
      expect(
        (await db.query("SELECT id FROM users WHERE employee_code=$1", [body.employeeCode])).rows,
      ).toHaveLength(1);
      expect((await f.audit.list()).filter((event) => event.actorId === f.actor.id)).toHaveLength(
        3,
      );
    });

    it("uses one transaction and publishes no user, relationship or audit before complete commit", async () => {
      const f = await fixture();
      const original = f.scopes.createInTransaction.bind(f.scopes);
      let release!: () => void;
      let reached!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const before = await snapshot();
      const transaction = vi.spyOn(db, "transaction");
      vi.spyOn(f.scopes, "createInTransaction").mockImplementation(async (...args) => {
        const saved = await original(...args);
        reached();
        await gate;
        return saved;
      });
      const body = input(both);
      const pending = f.service.create(body, f.principal);
      try {
        await ready;
        expect(transaction).toHaveBeenCalledTimes(1);
        expect(await snapshot()).toBe(before);
      } finally {
        release();
      }
      const saved = await pending;
      expect(
        (await db.query("SELECT id FROM users WHERE employee_code=$1", [body.employeeCode])).rows,
      ).toEqual([{ id: saved.id }]);
      expect(saved.accessConfiguration!.managementScopes).toHaveLength(1);
    });

    it("different actors and targets with reversed catalog input complete without lock inversion", async () => {
      const first = await fixture();
      const second = await fixture();
      const pairs = locations.map((locationId) => ({ locationId, divisionId: division }));
      const bodies = [pairs, [...pairs].reverse()].map((relationships) => ({
        ...input({ memberships: relationships, managementScopes: relationships }),
        locationIds: locations,
      }));
      const saved = await Promise.all([
        first.service.create(bodies[0], first.principal),
        second.service.create(bodies[1], second.principal),
      ]);
      expect(
        saved.every(
          (user) =>
            user.accessConfiguration!.memberships.length === 3 &&
            user.accessConfiguration!.managementScopes.length === 3,
        ),
      ).toBe(true);
    });
  },
);
