import { randomUUID } from "node:crypto";
import { type AdminUserDto, type AuthPrincipal, type RoleCode, pilotLocations } from "@barrels/contracts";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AdminOrganizationController } from "../admin-organization/admin-organization.controller";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AdminOrganizationService } from "../admin-organization/admin-organization.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AdminUsersService } from "../admin-users/admin-users.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { ReportingRepository } from "../reporting/reporting.repository";
import { ReportingService } from "../reporting/reporting.service";
import { ReportingXlsxService } from "../reporting/reporting-xlsx.service";
import { AdminTaskResponsibleDivisionRepository } from "../work-requests/admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "../work-requests/assignment-eligibility.repository";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { OrganizationController } from "./organization.controller";
import { OrganizationService } from "./organization.service";

const harness = new PostgresTestHarness({
  allowRemote: false, prefixRoot: "bh103_locations",
  sourceConnectionString: process.env.BH103_POSTGRES_URL,
});
const principalFor = (user: AdminUserDto): AuthPrincipal => ({
  userId: user.id, displayName: user.displayName, roles: user.roles, locationIds: user.locationIds,
});

describe.skipIf(!harness.target.allowed)("Administration locations in operational workflows — disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService, identity: IdentityService, users: AdminUsersService;
  let organization: OrganizationService, locations: OrganizationController;
  let admin: AdminOrganizationController, memberships: AdminUserMembershipsService;
  let scopes: AdminUserManagementScopesService, requests: WorkRequestsService, reports: ReportingService;
  let owner: AuthPrincipal;

  beforeAll(async () => {
    created = await harness.createDatabase("bh103_locations_operations");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    const audit = new AuditService(db), authorization = new AuthorizationService();
    const catalog = new AdminOrganizationRepository(db), repository = new WorkRequestsRepository(db);
    identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
    organization = new OrganizationService(db, catalog);
    locations = new OrganizationController(organization);
    admin = new AdminOrganizationController(new AdminOrganizationService(audit, authorization, catalog));
    users = new AdminUsersService(audit, authorization, identity, organization, undefined, catalog);
    memberships = new AdminUserMembershipsService(audit, authorization, new AdminUserMembershipsRepository(db));
    scopes = new AdminUserManagementScopesService(audit, authorization, new AdminUserManagementScopesRepository(db));
    requests = new WorkRequestsService(audit, authorization, organization, new OutboxService(db), repository,
      identity, undefined, new AdminTaskResponsibleDivisionRepository(db, repository), new AssignmentEligibilityRepository(db));
    reports = new ReportingService(audit, authorization, new ReportingRepository(db), new ReportingXlsxService());
    // Synthetic test identity only; this is not a bootstrap implementation.
    owner = principalFor(await identity.createUser({ active: true, displayName: "Synthetic administrator",
      employeeCode: `owner.${randomUUID()}`, secret: "4826", roles: ["EXECUTIVE_MANAGER"], locationIds: [] }));
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); }, 60_000);

  async function user(locationIds: string[], roles: RoleCode[] = ["STAFF"]) {
    const input = { active: true, displayName: "Synthetic operator", employeeCode: `user.${randomUUID()}`,
      secret: "4826", roles, locationIds };
    // Empty-access fixtures exercise fail-closed policies, not Commercial Clean provisioning.
    // The existing Administration contract still requires at least one location.
    return locationIds.length ? users.create(input, owner) : identity.createUser(input);
  }
  async function fixture() {
    const location = await admin.createLocation({ code: `L_${randomUUID().slice(0, 8)}`, name: "New operational location" }, owner);
    const division = await admin.createDivision({ code: `D_${randomUUID().slice(0, 8)}`, name: "Operational division" }, owner);
    await admin.createLocationDivision({ locationId: location.id, divisionId: division.id }, owner);
    const staff = await user([location.id]), manager = await user([location.id], ["EXECUTIVE_MANAGER"]);
    await memberships.create(staff.id, { locationId: location.id, divisionId: division.id }, owner);
    return { location, division, staff, actor: principalFor(staff), manager: principalFor(manager) };
  }
  const suggestion = (locationId: string) => ({ kind: "SUGGESTION", locationId,
    title: "Synthetic suggestion", description: "Local disposable test", expectedBenefit: "Verify operational access" });
  const directProblem = (f: Awaited<ReturnType<typeof fixture>>) => ({ kind: "PROBLEM_REPORT",
    locationId: f.location.id, title: "Synthetic problem", description: "Local disposable test",
    assigneeId: f.staff.id, responsibleDivisionId: f.division.id, dueAt: "2099-01-01T12:00:00.000Z" });

  it("preserves all three persisted legacy locations for authorized users", async () => {
    const actor = principalFor(await user(pilotLocations.map(location => location.id)));
    expect(await locations.list(actor)).toEqual([...pilotLocations].sort((a, b) => a.code.localeCompare(b.code)));
    for (const location of pilotLocations) {
      expect(await organization.locationExists(location.id)).toBe(true);
      expect((await requests.create(suggestion(location.id), randomUUID(), actor)).locationId).toBe(location.id);
      expect((await requests.listAssignableUsers(location.id, actor)).map(row => row.id)).toContain(actor.userId);
    }
  });

  it("uses Administration-created locations for listing, Requests, assignment, filters and scoped reporting", async () => {
    const f = await fixture();
    expect(pilotLocations.some(location => location.id === f.location.id)).toBe(false);
    expect(await organization.locationExists(f.location.id)).toBe(true);
    // Creation never grants even the administrator operational access.
    expect((await identity.findAdminUser(owner.userId))?.locationIds).toEqual([]);
    expect(await locations.list(owner)).toEqual([]);
    expect(await locations.list(f.actor)).toEqual([{ id: f.location.id, code: f.location.code, name: f.location.name }]);
    expect((await requests.create(suggestion(f.location.id), randomUUID(), f.actor)).locationId).toBe(f.location.id);
    expect((await requests.listAssignableUsers(f.location.id, f.actor)).map(row => row.id)).toContain(f.staff.id);
    expect((await requests.listAssignmentDivisionOptions(f.location.id, f.manager, true)).map(row => row.divisionId)).toEqual([f.division.id]);
    expect(await requests.listAssignmentAssigneeOptions(f.location.id, f.division.id, f.manager, true))
      .toEqual([{ userId: f.staff.id, displayName: f.staff.displayName }]);
    const assigned = await requests.create(directProblem(f), randomUUID(), f.manager);
    expect(assigned.assignedTaskId).toEqual(expect.any(String));
    expect((await requests.listTasks(f.actor)).map(task => task.id)).toContain(assigned.assignedTaskId);
    expect((await requests.getTaskFilterOptions(f.actor)).locations.map(row => row.id)).toEqual([f.location.id]);
    const report = await reports.preview({}, f.manager);
    expect(report.total).toBe(1);
    expect(report.items[0]).toMatchObject({ taskId: assigned.assignedTaskId, locationId: f.location.id, locationName: f.location.name });
    expect(await reports.preview({}, owner)).toMatchObject({ items: [], total: 0 });
    expect(await reports.listAssigneeOptions({}, owner)).toEqual([]);
    await expect(reports.preview({ locationIds: f.location.id }, owner)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.preview({}, f.actor)).rejects.toBeInstanceOf(ForbiddenException);
    await admin.updateLocation(f.location.id, { name: "Renamed operational location" }, owner);
    expect((await locations.list(f.actor))[0]?.name).toBe("Renamed operational location");
  });

  it("rejects missing and inactive locations for new work while preserving authorized history and replay", async () => {
    const f = await fixture(), key = randomUUID(), input = suggestion(f.location.id);
    const historical = await requests.create(input, key, f.actor);
    await admin.deactivateLocation(f.location.id, owner);
    expect(await organization.locationExists(f.location.id)).toBe(false);
    expect(await locations.list(f.actor)).toEqual([]);
    expect(await requests.managementLocations(f.manager)).toEqual([]);
    expect((await requests.getTaskFilterOptions(f.manager)).locations).toEqual([]);
    for (const id of [randomUUID(), f.location.id, "not-a-uuid"]) {
      await expect(requests.create(suggestion(id), randomUUID(), f.actor)).rejects.toBeInstanceOf(BadRequestException);
      await expect(requests.listAssignableUsers(id, f.actor)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(requests.listAssignmentDivisionOptions(f.location.id, f.manager, true)).rejects.toThrow();
    await expect(requests.listAssignmentAssigneeOptions(f.location.id, f.division.id, f.manager, true)).rejects.toThrow();
    await expect(requests.create(directProblem(f), randomUUID(), f.manager)).rejects.toBeInstanceOf(BadRequestException);
    expect((await requests.get(historical.id, f.actor)).id).toBe(historical.id);
    expect((await requests.create(input, key, f.actor)).id).toBe(historical.id);
    await admin.activateLocation(f.location.id, owner);
    expect(await organization.locationExists(f.location.id)).toBe(true);
  });

  it("does not treat Membership as Location access, including access revoked after a principal was issued", async () => {
    const f = await fixture();
    // Represent a previously granted user's now-empty persisted access without changing admin contracts.
    await identity.updateUser(f.staff.id, { ...f.staff, locationIds: [] });
    expect((await memberships.list(f.staff.id, owner)).some(row => row.active)).toBe(true);
    const empty = principalFor((await identity.findAdminUser(f.staff.id))!);
    expect(await locations.list(empty)).toEqual([]);
    expect(await requests.managementLocations(empty)).toEqual([]);
    expect((await requests.getTaskFilterOptions(f.actor)).locations).toEqual([]);
    expect(await requests.listAssignmentAssigneeOptions(f.location.id, f.division.id, f.manager, true)).toEqual([]);
    for (const actor of [empty, f.actor]) {
      await expect(requests.create(suggestion(f.location.id), randomUUID(), actor)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(requests.listAssignableUsers(f.location.id, actor)).rejects.toBeInstanceOf(ForbiddenException);
    }
    for (const roles of [["STAFF"], ["EXECUTIVE_MANAGER"], ["LOCATION_MANAGER"], ["DIVISION_MANAGER"]] as RoleCode[][]) {
      const actor = principalFor(await user([], roles));
      expect(await locations.list(actor)).toEqual([]);
      expect(await requests.managementLocations(actor)).toEqual([]);
      expect((await requests.getTaskFilterOptions(actor)).locations).toEqual([]);
      await expect(requests.listAssignmentDivisionOptions(f.location.id, actor, true)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(requests.create(suggestion(f.location.id), randomUUID(), actor)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it("requires independent location-wide Management Scope for a Location Manager, never Membership alone", async () => {
    const f = await fixture(), lm = await user([f.location.id], ["LOCATION_MANAGER"]), actor = principalFor(lm);
    await memberships.create(lm.id, { locationId: f.location.id, divisionId: f.division.id }, owner);
    expect(await requests.managementLocations(actor)).toEqual([]);
    await expect(requests.listAssignmentDivisionOptions(f.location.id, actor, true)).rejects.toBeInstanceOf(ForbiddenException);
    const scope = await scopes.create(lm.id, { locationId: f.location.id, divisionId: null }, owner);
    expect(await requests.managementLocations(actor)).toEqual([f.location.id]);
    expect((await requests.listAssignmentDivisionOptions(f.location.id, actor, true)).map(row => row.divisionId)).toEqual([f.division.id]);
    await scopes.deactivate(lm.id, scope.id, owner);
    expect(await requests.managementLocations(actor)).toEqual([]);
    await expect(requests.listAssignmentDivisionOptions(f.location.id, actor, true)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
