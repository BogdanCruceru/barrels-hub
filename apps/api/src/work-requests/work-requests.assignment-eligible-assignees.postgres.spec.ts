import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode } from "@barrels/contracts";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const dueAt = "2030-09-04T12:00:00.000Z";
const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_elig",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

async function createUser(
  database: DatabaseService,
  roles: RoleCode[],
  options: { active?: boolean; locationIds?: string[]; name?: string } = {},
): Promise<{ id: string; principal: AuthPrincipal }> {
  const id = randomUUID();
  const name = options.name ?? `Utilizator ${id}`;
  const userLocationIds = options.locationIds ?? [locationId];
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, active, roles, location_ids,
        created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, now(), now())`,
    [
      id,
      name,
      `assignment.eligibility.${id}`,
      "test:test",
      options.active ?? true,
      JSON.stringify(roles),
      JSON.stringify(userLocationIds),
    ],
  );
  return {
    id,
    principal: {
      displayName: name,
      locationIds: userLocationIds,
      roles,
      userId: id,
    },
  };
}

async function createDivision(database: DatabaseService, code: string): Promise<string> {
  const id = randomUUID();
  await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [
    id,
    `${code}_${id.replaceAll("-", "").toUpperCase()}`,
    code,
  ]);
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [randomUUID(), locationId, id],
  );
  return id;
}

async function createLocationDivisionMapping(
  database: DatabaseService,
  mappedLocationId: string,
  divisionId: string,
): Promise<void> {
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [randomUUID(), mappedLocationId, divisionId],
  );
}

async function createMembership(
  database: DatabaseService,
  userId: string,
  divisionId: string,
  options: { active?: boolean; locationId?: string } = {},
): Promise<void> {
  await database.query(
    `INSERT INTO user_location_divisions (id, user_id, location_id, division_id, active)
     VALUES ($1, $2, $3, $4, $5)`,
    [randomUUID(), userId, options.locationId ?? locationId, divisionId, options.active ?? true],
  );
}

function serviceFixture(database: DatabaseService): {
  audit: AuditService;
  repository: WorkRequestsRepository;
  service: WorkRequestsService;
} {
  const audit = new AuditService(database);
  const outbox = new OutboxService(database);
  const repository = new WorkRequestsRepository(database);
  return {
    audit,
    repository,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      repository,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
      undefined,
      new AdminTaskResponsibleDivisionRepository(database, repository),
      new AssignmentEligibilityRepository(database),
    ),
  };
}

type AssignmentPath = "direct-create" | "assign" | "approve" | "change";
const assignmentPaths: AssignmentPath[] = ["direct-create", "assign", "approve", "change"];

async function createThroughPath(
  current: ReturnType<typeof serviceFixture>,
  path: AssignmentPath,
  manager: AuthPrincipal,
  reporter: AuthPrincipal,
  assigneeId: string,
  responsibleDivisionId?: string,
) {
  if (path === "direct-create") {
    const request = await current.service.create(
      {
        assigneeId,
        description: "Problemă PostgreSQL pentru eligibilitate.",
        dueAt,
        kind: "PROBLEM_REPORT",
        locationId,
        responsibleDivisionId,
        title: `Direct ${randomUUID()}`,
      },
      randomUUID(),
      manager,
    );
    return current.repository.findTaskById(request.assignedTaskId ?? "");
  }

  const request = await current.service.create(
    {
      description: "Problemă PostgreSQL în așteptarea atribuirii.",
      kind: "PROBLEM_REPORT",
      locationId,
      recommendedAssigneeId: path === "assign" ? undefined : assigneeId,
      title: `${path} ${randomUUID()}`,
    },
    randomUUID(),
    reporter,
  );
  if (path === "assign") {
    await current.service.assignDirectly(
      request.id,
      { assigneeId, dueAt, responsibleDivisionId },
      manager,
    );
  } else {
    await current.service.decideAssignment(
      request.id,
      path === "approve"
        ? { action: "APPROVE", dueAt, responsibleDivisionId }
        : { action: "CHANGE", assigneeId, dueAt, responsibleDivisionId },
      manager,
    );
  }
  return (await current.repository.listTasks()).find((task) => task.sourceRequestId === request.id);
}

async function expectConflict(operation: Promise<unknown>, code: string): Promise<void> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConflictException);
  expect((error as ConflictException).getResponse()).toMatchObject({ error: code });
}

describe.skipIf(!postgresTestHarness.target.allowed)(
  "assignment eligible assignees PostgreSQL",
  () => {
    it("uses exact active relational membership and preserves current assignable rules", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_elig_opt");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const manager = await createUser(database, ["EXECUTIVE_MANAGER"]);
        const eligible = await createUser(database, ["TECHNICAL"], { name: "Eligibil" });
        const oldRoleExcluded = await createUser(database, ["EXTERNAL_PARTNER"], {
          name: "Partener",
        });
        const inactive = await createUser(database, ["TECHNICAL"], {
          active: false,
          name: "Inactiv",
        });
        const wrongMembershipLocation = await createUser(database, ["TECHNICAL"], {
          name: "Membership în altă locație",
        });
        const wrongMembershipDivision = await createUser(database, ["TECHNICAL"], {
          name: "Membership în altă divizie",
        });
        const inactiveMembership = await createUser(database, ["STAFF"], {
          name: "Membership inactiv",
        });
        const divisionId = await createDivision(database, "DINING");
        const otherDivisionId = await createDivision(database, "TECHNICAL");
        await createLocationDivisionMapping(database, otherLocationId, divisionId);
        for (const user of [eligible, oldRoleExcluded, inactive]) {
          await createMembership(database, user.id, divisionId);
        }
        await createMembership(database, wrongMembershipLocation.id, divisionId, {
          locationId: otherLocationId,
        });
        await createMembership(database, wrongMembershipDivision.id, otherDivisionId);
        await createMembership(database, inactiveMembership.id, divisionId, { active: false });

        const current = serviceFixture(database);
        const options = await current.service.listAssignmentAssigneeOptions(
          locationId,
          divisionId,
          manager.principal,
        );
        expect(options).toEqual([{ displayName: "Eligibil", userId: eligible.id }]);
        const optionUserIds = options.map((option) => option.userId);
        expect(optionUserIds).toContain(eligible.id);
        expect(optionUserIds).not.toContain(wrongMembershipLocation.id);
        expect(optionUserIds).not.toContain(wrongMembershipDivision.id);
        expect(Object.keys(options[0] ?? {}).sort()).toEqual(["displayName", "userId"]);

        await database.query(
          `UPDATE location_divisions SET active = false
           WHERE location_id = $1 AND division_id = $2`,
          [locationId, divisionId],
        );
        await expectConflict(
          current.service.listAssignmentAssigneeOptions(locationId, divisionId, manager.principal),
          "responsible_division_mapping_inactive",
        );
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);

    it("suggests only one active membership of the reporter or proposed executor on an authorized request", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_elig_preferred");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const { service } = serviceFixture(database);
        const manager = await createUser(database, ["EXECUTIVE_MANAGER", "STAFF"], { locationIds: [locationId, otherLocationId] });
        const reporter = await createUser(database, ["STAFF"]);
        const proposed = await createUser(database, ["STAFF"]);
        const dining = await createDivision(database, "DINING");
        const technical = await createDivision(database, "TECHNICAL");
        await createMembership(database, manager.id, technical);
        await createMembership(database, reporter.id, dining);
        await createMembership(database, reporter.id, technical, { active: false });
        await createMembership(database, proposed.id, technical);
        const report = {
          description: "Sesizare sintetică.", kind: "PROBLEM_REPORT" as const, locationId,
          title: "Divizie implicită",
        };
        const ordinary = await service.create(report, randomUUID(), reporter.principal);
        const recommendation = await service.create(
          { ...report, recommendedAssigneeId: proposed.id }, randomUUID(), reporter.principal,
        );
        const preferred = async (requestId?: string) => (
          await service.listAssignmentDivisionOptions(locationId, manager.principal, true, requestId)
        ).filter(option => option.preferred).map(option => option.divisionId);
        expect(await preferred()).toEqual([technical]);
        expect(await preferred(ordinary.id)).toEqual([dining]);
        expect(await preferred(recommendation.id)).toEqual([technical]);
        await expect(service.listAssignmentDivisionOptions(otherLocationId, manager.principal, true, ordinary.id))
          .rejects.toMatchObject({ status: 404 });
        await expect(service.listAssignmentDivisionOptions(locationId, reporter.principal, true, ordinary.id))
          .rejects.toMatchObject({ status: 403 });
        await database.query("UPDATE user_location_divisions SET active=true WHERE user_id=$1", [reporter.id]);
        expect(await preferred(ordinary.id)).toEqual([]);
        await database.query("UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2", [locationId, dining]);
        expect(await preferred(ordinary.id)).toEqual([technical]);
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);

    it("enforces exact eligibility on all creation paths and rejects Division omission", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_elig_paths");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const manager = await createUser(database, ["EXECUTIVE_MANAGER"]);
        const reporter = await createUser(database, ["STAFF"]);
        const eligible = await createUser(database, ["TECHNICAL"]);
        const noMembership = await createUser(database, ["TECHNICAL"]);
        const external = await createUser(database, ["EXTERNAL_PARTNER"]);
        const divisionId = await createDivision(database, "TECHNICAL");
        await createMembership(database, eligible.id, divisionId);
        await createMembership(database, external.id, divisionId);
        const current = serviceFixture(database);

        for (const path of assignmentPaths) {
          await expect(
            createThroughPath(
              current,
              path,
              manager.principal,
              reporter.principal,
              eligible.id,
              divisionId,
            ),
          ).resolves.toMatchObject({
            assigneeId: eligible.id,
            responsibleDivisionId: divisionId,
          });
        }

        for (const path of assignmentPaths) {
          await expectConflict(
            createThroughPath(
              current,
              path,
              manager.principal,
              reporter.principal,
              noMembership.id,
              divisionId,
            ),
            "assignee_not_eligible_for_division",
          );
        }

        await expect(
          createThroughPath(
            current,
            "direct-create",
            manager.principal,
            reporter.principal,
            external.id,
            divisionId,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
        await expect(
          createThroughPath(
            current,
            "direct-create",
            manager.principal,
            reporter.principal,
            noMembership.id,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);
  },
);
