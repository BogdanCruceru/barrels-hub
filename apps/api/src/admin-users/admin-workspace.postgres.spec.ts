import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  AdminAccessConfigurationInput, AdminCreateUserInput, AdminOrganizationPersonDto,
  AdminUserAccessStateDto, AdminUserDto, AuthPrincipal, RoleCode,
} from "@barrels/contracts";
import { type INestApplication, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AdminOrganizationController } from "../admin-organization/admin-organization.controller";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AdminOrganizationService } from "../admin-organization/admin-organization.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AuditService } from "../audit/audit.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { IdentityService } from "../auth/identity.service";
import { RenewableAccessTokenService } from "../auth/renewable-access-token.service";
import { SessionActivation } from "../auth/session.activation";
import { SessionConfig } from "../auth/session.config";
import { SessionRepository } from "../auth/session.repository";
import { SessionService } from "../auth/session.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { applySchemaMigrationV24 } from "../database/schema-v24";
import { OrganizationService } from "../organization/organization.service";
import { AssignmentEligibilityRepository } from "../work-requests/assignment-eligibility.repository";
import { AdminAuthorityProjection } from "./admin-authority-projection";
import { AdminUserAccessService } from "./admin-user-access.service";
import { AdminUsersController } from "./admin-users.controller";
import { AdminUsersService } from "./admin-users.service";

const harness = new PostgresTestHarness({
  allowRemote: false, prefixRoot: "bh103_admin", sourceConnectionString: process.env.BH103_ADMIN_ATOMIC_POSTGRES_URL,
});
const empty: AdminAccessConfigurationInput = { memberships: [], managementScopes: [] };
const pair = (locationId: string, divisionId: string) => ({ locationId, divisionId });
const wide = (locationId: string) => ({ locationId, divisionId: null });
const login = () => `admin.qa.${randomUUID().slice(0, 12)}`;
const syntheticPin = "6824";

describe.skipIf(!harness.target.allowed)("Administration workspace on isolated LEGACY v24 PostgreSQL", () => {
  let target: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let api: INestApplication;
  let base: string;
  let identity: IdentityService;
  let auth: AuthService;
  let jwt: JwtService;
  let users: AdminUsersService;
  let organization: AdminOrganizationService;
  let root: AuthPrincipal;
  let rootToken: string;
  let locations: [string, string, string];
  let finance: string;
  let technical: string;

  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    target = await harness.createDatabase("bh103_admin_workspace");
    const config = { DATA_STORE: "postgres", DATABASE_URL: target.connectionString };
    // Build the repository's existing schema in the fresh disposable fixture.
    db = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "apply" }));
    await db.onModuleInit();
    await db.transaction(tx => applySchemaMigrationV24({
      query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); },
    }, true));
    await db.onApplicationShutdown();
    db = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "verify" }));
    await db.onModuleInit();
    const roles = new AuthorizationService();
    const audit = new AuditService(db);
    const authConfig = new ConfigService({ NODE_ENV: "test", AUTH_RENEWABLE_SESSIONS_MODE: "disabled" });
    identity = new IdentityService(authConfig, db);
    jwt = new JwtService({ secret: randomBytes(32).toString("base64"), signOptions: { expiresIn: "20m" } });
    const sessionConfig = new SessionConfig(authConfig);
    const activation = new SessionActivation(authConfig, sessionConfig);
    const sessions = new SessionService(sessionConfig, new SessionRepository(db));
    auth = new AuthService(audit, identity, jwt, new RenewableAccessTokenService(activation, sessions), sessions, activation);
    const catalog = new AdminOrganizationRepository(db);
    const members = new AdminUserMembershipsRepository(db);
    const scopes = new AdminUserManagementScopesRepository(db);
    organization = new AdminOrganizationService(audit, roles, catalog);
    const access = new AdminUserAccessService(new AdminUserMembershipsService(audit, roles, members), members,
      new AdminUserManagementScopesService(audit, roles, scopes), scopes);
    users = new AdminUsersService(audit, roles, identity, new OrganizationService(db, catalog), access, catalog, new AdminAuthorityProjection());
    const owner = await identity.createUser({
      displayName: "Executive sintetic fără locații", employeeCode: login(), secret: syntheticPin,
      roles: ["EXECUTIVE_MANAGER"], locationIds: [], active: true,
    });
    root = { userId: owner.id, displayName: owner.displayName, roles: owner.roles, locationIds: owner.locationIds };
    rootToken = jwt.sign({ userId: root.userId });

    locations = await Promise.all(["A", "B", "C"].map(async code =>
      (await organization.createLocation({ code: "MGR_" + code, name: "Locație sintetică " + code }, root)).id,
    )) as [string, string, string];
    finance = (await organization.createDivision({ code: "MGR_FIN", name: "Financiar Contabil" }, root)).id;
    technical = (await organization.createDivision({ code: "MGR_TECH", name: "Tehnic" }, root)).id;
    for (const locationId of locations) await organization.createLocationDivision(pair(locationId, finance), root);
    for (const locationId of [locations[0], locations[2]]) await organization.createLocationDivision(pair(locationId, technical), root);

    Reflect.defineMetadata("design:paramtypes", [AuthService], JwtAuthGuard);
    Reflect.defineMetadata("design:paramtypes", [AdminUsersService], AdminUsersController);
    Reflect.defineMetadata("design:paramtypes", [AdminOrganizationService], AdminOrganizationController);
    class FixtureModule {}
    Module({ controllers: [AdminUsersController, AdminOrganizationController], providers: [
      { provide: AuthService, useValue: auth },
      { provide: AdminUsersService, useValue: users },
      { provide: AdminOrganizationService, useValue: organization },
    ] })(FixtureModule);
    api = await NestFactory.create(FixtureModule, { logger: false, abortOnError: false });
    await api.listen(0, "127.0.0.1");
    base = `http://127.0.0.1:${(api.getHttpServer().address() as AddressInfo).port}`;
  }, 60_000);
  afterAll(async () => {
    await api?.close();
    if (target) await harness.closeAndDrop(target, [db]);
  });

  function req(path: string, method = "GET", data?: unknown, token = rootToken) {
    return fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  }
  function input(roles: RoleCode[], accessConfiguration = empty, overrides: Partial<AdminCreateUserInput> = {}): AdminCreateUserInput {
    return { displayName: "Utilizator sintetic", employeeCode: login(), secret: syntheticPin, active: true,
      roles, locationIds: [...locations], accessConfiguration, ...overrides };
  }
  async function create(payload: AdminCreateUserInput): Promise<AdminUserAccessStateDto> {
    const reply = await req("/admin/users?includeAuthority=1", "POST", payload);
    expect(await reply.clone().text(), "create synthetic aggregate").not.toContain("secret_hash");
    expect(reply.status).toBe(201);
    return reply.json();
  }
  const activeAccess = (user: AdminUserAccessStateDto): AdminAccessConfigurationInput => ({
    memberships: user.accessConfiguration.memberships.filter(r => r.active).map(r => pair(r.locationId, r.divisionId)),
    managementScopes: user.accessConfiguration.managementScopes.filter(r => r.active)
      .map(r => ({ locationId: r.locationId, divisionId: r.divisionId })),
  });
  const edit = (user: AdminUserAccessStateDto, overrides = {}) => ({ active: user.active, roles: user.roles,
    locationIds: user.locationIds, employeeCode: user.employeeCode, displayName: user.displayName,
    expectedAccessStateToken: user.accessStateToken, accessConfiguration: activeAccess(user), ...overrides });
  const userPath = (id: string) => `/admin/users/${id}`;
  const details = async (id: string, authority = true) => (await req(userPath(id) + "/access-state" +
    (authority ? "?includeAuthority=1" : ""))).json() as Promise<AdminUserAccessStateDto>;
  async function digest() {
    const rows = [];
    for (const table of ["users", "locations", "divisions", "location_divisions", "user_location_divisions", "user_management_scopes", "audit_events"])
      rows.push((await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows);
    return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  }

  it("verifies the exact v24 ledger and preserves the initial Executive's empty explicit access", async () => {
    expect(await db.schemaState()).toMatchObject({ origin: "LEGACY", version: 24 });
    expect((await db.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version")).rows.map(row => row.version))
      .toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    const original = await details(root.userId);
    expect(original.authority).toMatchObject({ accessibleLocationIds: [], operationalScopes: [] });
    const reply = await req(userPath(root.userId), "PATCH", edit(original, { displayName: "Executive sintetic actualizat" }));
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({ locationIds: [], roles: ["EXECUTIVE_MANAGER"], accessConfiguration: empty });
    const unset = await details(root.userId, false);
    expect(unset.authority).toBeUndefined();
    expect(JSON.stringify(unset)).not.toMatch(/secret|hash|\bPIN\b/i);
  });

  it("round-trips saved profiles with exact roles, memberships and original inactive history across consecutive operations", async () => {
    const [a, b, c] = locations;
    const fixtures = [
      input(["STAFF"]),
      input(["STAFF", "ACCOUNTING"], { ...empty, memberships: [pair(a, finance), pair(c, technical)] }),
      input(["DIVISION_MANAGER", "MARKETING"], { ...empty, managementScopes: [pair(a, finance), pair(c, finance)] }),
      input(["LOCATION_MANAGER"], { ...empty, managementScopes: [wide(b)] }),
      input(["DEPARTMENT_MANAGER", "TECHNICAL", "EXTERNAL_PARTNER"], { ...empty, memberships: [pair(a, technical)] }),
      input(["DIVISION_MANAGER", "LOCATION_MANAGER"], { memberships: [pair(c, finance)], managementScopes: [wide(b), pair(b, finance), pair(c, finance)] }),
    ];
    const ids = new Set<string>();
    for (const data of fixtures) {
      const created = await create(data);
      ids.add(created.id);
      const membership = created.accessConfiguration.memberships[0];
      if (membership) await db.query("UPDATE user_location_divisions SET active=false WHERE id=$1", [membership.id]);
      const before = await details(created.id);
      const response = await req(userPath(created.id) + "?includeAuthority=1", "PATCH", edit(before));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        roles: data.roles, locationIds: data.locationIds, accessConfiguration: before.accessConfiguration,
      });
      expect((await details(created.id, false)).accessConfiguration).toEqual(before.accessConfiguration);
    }
    expect(ids.size).toBe(fixtures.length);
  });

  it("confirms Maria's exact effective grants and their revocation in the same authenticated session", async () => {
    const [a, b, c] = locations;
    const operations = (await organization.createDivision({ code: "MGR_OPS", name: "Operațiuni" }, root)).id;
    await organization.createLocationDivision(pair(b, operations), root);
    await create(input(["STAFF"], { ...empty, memberships: [
      pair(a, finance), pair(b, finance), pair(c, finance), pair(a, technical), pair(c, technical), pair(b, operations),
    ] }));
    const maria = await create(input(["DIVISION_MANAGER", "LOCATION_MANAGER", "ACCOUNTING"], {
      memberships: [], managementScopes: [pair(a, finance), pair(b, finance), pair(c, finance), wide(b)],
    }, { displayName: "Maria Popescu" }));
    const mariaToken = jwt.sign({ userId: maria.id });
    const eligible = new AssignmentEligibilityRepository(db);
    const prior = await auth.verify(mariaToken);
    expect(prior?.userId).toBe(maria.id);
    expect(maria.authority?.operationalScopes.filter(x => x.assignsProblemsDirectly)
      .map(row => [row.locationId, row.divisionId]).sort()).toEqual([[a, finance], [b, finance], [b, operations], [c, finance]].sort());
    expect(maria.authority?.operationalScopes.some(row => row.locationId === b && row.divisionId === null && row.seesProblemQueue)).toBe(true);
    expect(maria.authority?.operationalScopes.some(row => [a, c].includes(row.locationId) && row.divisionId === technical)).toBe(false);
    expect((await eligible.problemAssignmentContext(maria.id, a))?.divisions.map(row => row.divisionId)).toEqual([finance]);
    const reply = await req(userPath(maria.id) + "?includeAuthority=1", "PATCH", edit(maria, {
      accessConfiguration: { ...empty, managementScopes: [pair(b, finance), pair(c, finance), wide(b)] },
    }));
    expect(reply.status).toBe(200);
    const after: AdminUserAccessStateDto = await reply.json();
    expect(after.accessConfiguration.managementScopes.filter(row => row.active)).toHaveLength(3);
    expect(after.accessConfiguration.managementScopes.find(row => row.locationId === a)?.active).toBe(false);
    expect(after.authority?.relationships.find(row => row.locationId === a)?.issue).toBe("relationship_inactive");
    expect(await auth.verify(mariaToken)).toEqual(prior);
    expect((await eligible.problemAssignmentContext(maria.id, a))?.divisions).toEqual([]);
    expect((await eligible.problemAssignmentContext(maria.id, b))?.mandatory).toBe(true);
    expect((await eligible.problemAssignmentContext(maria.id, b))?.divisions.map(row => row.divisionId)).toContain(operations);
    expect((await eligible.problemAssignmentContext(maria.id, c))?.divisions.map(row => row.divisionId)).toEqual([finance]);
    expect((await db.query("SELECT action FROM audit_events WHERE resource_id=$1", [
      after.accessConfiguration.managementScopes.find(row => row.locationId === a)!.id,
    ])).rows).toContainEqual({ action: "management_scope.deactivated" });
  });

  it("shares one association from either perspective and leaves users and related grants untouched", async () => {
    const b = locations[1];
    const later = (await organization.createDivision({ code: "MGR_EXTRA", name: "Divizie suplimentară" }, root)).id;
    const integrity = async () => (await Promise.all(["users", "user_location_divisions", "user_management_scopes"].map(async table =>
      (await db.query(`SELECT count(*)::int AS count, md5(COALESCE(string_agg(to_jsonb(t)::text, ',' ORDER BY id), '')) AS digest FROM ${table} t`)).rows[0],
    )));
    const before = await integrity();
    const first = await req("/admin/location-divisions", "POST", pair(b, technical));
    const second = await req("/admin/location-divisions", "POST", pair(b, later));
    expect([first.status, second.status]).toEqual([201, 201]);
    const firstRow = await first.json();
    const duplicate = await req("/admin/location-divisions", "POST", pair(b, technical));
    expect(duplicate.status).toBe(409);
    const locationPeople = await (await req(`/admin/users/organization-people?dimension=location&id=${b}`)).json() as AdminOrganizationPersonDto[];
    const divisionPeople = await (await req(`/admin/users/organization-people?dimension=division&id=${technical}`)).json() as AdminOrganizationPersonDto[];
    expect(locationPeople.some(row => row.kind === "management_scope" && row.locationId === b && row.divisionId === null)).toBe(true);
    expect(divisionPeople.some(row => row.kind === "management_scope" && row.locationId === b && row.divisionId === null)).toBe(true);
    expect((await req(`/admin/location-divisions/${firstRow.id}/deactivate`, "POST")).status).toBe(200);
    const retained = (await db.query("SELECT id, active FROM location_divisions WHERE location_id=$1 AND division_id=$2", [b, technical])).rows;
    expect(retained).toEqual([{ id: firstRow.id, active: false }]);
    expect(await integrity()).toEqual(before);
  });

  it("rolls back a late aggregate validation failure and rejects stale concurrent edits", async () => {
    const [a, b] = locations;
    const victim = await create(input(["DIVISION_MANAGER"]));
    const before = await digest();
    const failed = await req(userPath(victim.id), "PATCH", edit(victim, {
      displayName: "Name must roll back",
      accessConfiguration: { memberships: [pair(a, finance)], managementScopes: [pair(b, technical)] },
    }));
    expect(failed.status).toBe(409);
    expect(await digest()).toBe(before);
    const outcomes = await Promise.all(["Editor sinteză unu", "Editor sinteză doi"].map(displayName =>
      req(userPath(victim.id), "PATCH", edit(victim, { displayName }))));
    expect(outcomes.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await digest())).not.toBe(before);
    const stale = await digest();
    expect((await req(userPath(victim.id), "PATCH", edit(victim))).status).toBe(409);
    expect(await digest()).toBe(stale);
  });

  it("reconciles a lost response by username and saved access, without a duplicate account", async () => {
    const data = input(["STAFF"], { ...empty, memberships: [pair(locations[0], finance)] });
    let committedStatus: number | undefined;
    const proxy = createServer(async (request) => {
      try {
        const reply = await req("/admin/users?includeAuthority=1", "POST", data);
        committedStatus = reply.status;
        await reply.arrayBuffer();
      } finally { request.socket.destroy(); }
    });
    await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
    try { await expect(fetch(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, { method: "POST" })).rejects.toThrow(); }
    finally { await new Promise<void>(resolve => proxy.close(() => resolve())); }
    expect(committedStatus).toBe(201);
    const records: AdminUserDto[] = await (await req("/admin/users")).json();
    const matching = records.filter(row => row.employeeCode === data.employeeCode);
    expect(matching).toHaveLength(1);
    const restored = await details(matching[0]!.id);
    expect(activeAccess(restored)).toEqual(data.accessConfiguration);
    const before = await digest();
    expect((await req("/admin/users", "POST", data)).status).toBe(409);
    expect(await digest()).toBe(before);
  });

  it("preserves one current Executive through competing demotions and denies stale administrative authority", async () => {
    const other = await create(input(["EXECUTIVE_MANAGER"]));
    const otherToken = jwt.sign({ userId: other.id });
    const savedRoot = await details(root.userId);
    const selfBefore = await digest();
    expect((await req(userPath(root.userId), "PATCH", edit(savedRoot, { roles: ["STAFF"], locationIds: [locations[0]] }))).status).toBe(403);
    expect(await digest()).toBe(selfBefore);
    const outcomes = await Promise.all([
      req(userPath(other.id), "PATCH", edit(other, { roles: ["STAFF"] })),
      req(userPath(root.userId), "PATCH", edit(savedRoot, { roles: ["STAFF"], locationIds: [locations[0]] }), otherToken),
    ]);
    expect(outcomes.map(r => r.status).sort()).toEqual([200, 403]);
    const remaining = await db.query<{ id: string }>("SELECT id FROM users WHERE active AND roles @> '[\"EXECUTIVE_MANAGER\"]'::jsonb");
    expect(remaining.rows).toHaveLength(1);
    const revoked = remaining.rows[0]!.id === root.userId ? other : savedRoot;
    const revokedToken = revoked.id === root.userId ? rootToken : otherToken;
    const stalePrincipal: AuthPrincipal = { userId: revoked.id, displayName: revoked.displayName,
      roles: ["EXECUTIVE_MANAGER"], locationIds: revoked.locationIds };
    const before = await digest();
    expect((await req(`/admin/users/organization-people?dimension=location&id=${locations[0]}`, "GET", undefined, revokedToken)).status).toBe(403);
    await expect(organization.createLocation({ code: "REVOKED", name: "Refused write" }, stalePrincipal)).rejects.toMatchObject({ status: 403 });
    expect(await digest()).toBe(before);
  });
});
