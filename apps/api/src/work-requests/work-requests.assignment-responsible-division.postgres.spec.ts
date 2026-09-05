import { randomUUID } from "node:crypto";
import type { AuthPrincipal } from "@barrels/contracts";
import { ConflictException } from "@nestjs/common";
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
  prefixRoot: "bh103_rd_assign",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

async function createUser(
  database: DatabaseService,
  roles: AuthPrincipal["roles"],
): Promise<{ id: string; principal: AuthPrincipal }> {
  const id = randomUUID();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, active, roles, location_ids,
        created_at, updated_at)
     VALUES ($1, $2, $3, $4, true, $5::jsonb, $6::jsonb, now(), now())`,
    [
      id,
      "Utilizator PostgreSQL",
      `rd.assignment.${id}`,
      "test:test",
      JSON.stringify(roles),
      JSON.stringify([locationId]),
    ],
  );
  return {
    id,
    principal: {
      displayName: "Utilizator PostgreSQL",
      locationIds: [locationId],
      roles,
      userId: id,
    },
  };
}

async function createDivision(
  database: DatabaseService,
  mappedLocationId = locationId,
): Promise<{ code: string; id: string }> {
  const id = randomUUID();
  const code = `RA_${id.replaceAll("-", "").toUpperCase()}`;
  await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [
    id,
    code,
    `Divizie ${code}`,
  ]);
  await database.query(
    `INSERT INTO location_divisions (id, location_id, division_id)
     VALUES ($1, $2, $3)`,
    [randomUUID(), mappedLocationId, id],
  );
  return { code, id };
}

async function createMembership(
  database: DatabaseService,
  userId: string,
  divisionId: string,
): Promise<void> {
  await database.query(
    `INSERT INTO user_location_divisions (id, user_id, location_id, division_id)
     VALUES ($1, $2, $3, $4)`,
    [randomUUID(), userId, locationId, divisionId],
  );
}

function serviceFixture(database: DatabaseService): {
  audit: AuditService;
  outbox: OutboxService;
  repository: WorkRequestsRepository;
  service: WorkRequestsService;
} {
  const audit = new AuditService(database);
  const outbox = new OutboxService(database);
  const repository = new WorkRequestsRepository(database);
  const config = new ConfigService({ NODE_ENV: "test" });
  return {
    audit,
    outbox,
    repository,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      repository,
      new IdentityService(config, database),
      undefined,
      new AdminTaskResponsibleDivisionRepository(database, repository),
      new AssignmentEligibilityRepository(database),
    ),
  };
}

function directInput(assigneeId: string, responsibleDivisionId?: string) {
  return {
    assigneeId,
    description: "Problemă PostgreSQL atribuită direct.",
    dueAt,
    kind: "PROBLEM_REPORT" as const,
    locationId,
    responsibleDivisionId,
    title: `Atribuire PostgreSQL ${randomUUID()}`,
  };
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
  "new Task responsible Division PostgreSQL assignment",
  () => {
    it("persists the selected relational ID and keeps the old nullable flow intact", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_rd_assign_insert");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const manager = await createUser(database, ["EXECUTIVE_MANAGER"]);
        const assignee = await createUser(database, ["TECHNICAL"]);
        const division = await createDivision(database);
        await createMembership(database, assignee.id, division.id);
        const current = serviceFixture(database);

        const selectedRequest = await current.service.create(
          directInput(assignee.id, division.id),
          randomUUID(),
          manager.principal,
        );
        const selectedTask = await current.repository.findTaskById(
          selectedRequest.assignedTaskId ?? "",
        );
        expect(selectedTask?.responsibleDivisionId).toBe(division.id);

        const selectedRow = await database.query<{
          payload_contains_relation: boolean;
          responsible_division_id: string | null;
        }>(
          `SELECT responsible_division_id,
                  payload ? 'responsibleDivisionId' AS payload_contains_relation
           FROM tasks WHERE id = $1`,
          [selectedTask?.id],
        );
        expect(selectedRow.rows).toEqual([
          { payload_contains_relation: false, responsible_division_id: division.id },
        ]);

        const taskAudit = (await current.audit.list()).filter(
          (event) => event.resourceId === selectedTask?.id,
        );
        expect(taskAudit).toHaveLength(1);
        expect(taskAudit[0]).toMatchObject({
          action: "task.assigned",
          metadata: {
            responsibleDivisionCode: division.code,
            responsibleDivisionId: division.id,
          },
        });
        expect(
          taskAudit.some((event) => event.action.startsWith("task.responsible_division_")),
        ).toBe(false);
        const taskOutbox = (await current.outbox.list()).filter(
          (event) => event.aggregateId === selectedTask?.id,
        );
        expect(taskOutbox).toHaveLength(1);
        expect(taskOutbox[0]?.payload).not.toHaveProperty("responsibleDivisionId");

        const requestRow = await database.query<{ payload: Record<string, unknown> }>(
          "SELECT payload FROM work_requests WHERE id = $1",
          [selectedRequest.id],
        );
        expect(requestRow.rows[0]?.payload).not.toHaveProperty("responsibleDivisionId");

        const legacyRequest = await current.service.create(
          directInput(assignee.id),
          randomUUID(),
          manager.principal,
        );
        const legacyTask = await current.repository.findTaskById(
          legacyRequest.assignedTaskId ?? "",
        );
        expect(legacyTask?.responsibleDivisionId).toBeNull();
        const legacyRow = await database.query<{ responsible_division_id: string | null }>(
          "SELECT responsible_division_id FROM tasks WHERE id = $1",
          [legacyTask?.id],
        );
        expect(legacyRow.rows).toEqual([{ responsible_division_id: null }]);
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);

    it("rejects unavailable active-state selections before any feature-specific mutation", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_rd_assign_invalid");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const manager = await createUser(database, ["DIVISION_MANAGER"]);
        const reporter = await createUser(database, ["STAFF"]);
        const assignee = await createUser(database, ["TECHNICAL"]);
        const crossLocation = await createDivision(database, otherLocationId);
        const current = serviceFixture(database);

        await expectConflict(
          current.service.create(
            directInput(assignee.id, crossLocation.id),
            randomUUID(),
            manager.principal,
          ),
          "responsible_division_not_mapped_to_location",
        );
        expect((await current.repository.list()).length).toBe(0);
        expect((await current.repository.listTasks()).length).toBe(0);

        const inactiveMapping = await createDivision(database);
        const pending = await current.service.create(
          {
            description: "Problemă PostgreSQL în așteptarea aprobării.",
            kind: "PROBLEM_REPORT",
            locationId,
            recommendedAssigneeId: assignee.id,
            title: "Validare mapping PostgreSQL",
          },
          randomUUID(),
          reporter.principal,
        );
        await database.query(
          `UPDATE location_divisions SET active = false
           WHERE location_id = $1 AND division_id = $2`,
          [locationId, inactiveMapping.id],
        );

        await expectConflict(
          current.service.decideAssignment(
            pending.id,
            { action: "APPROVE", dueAt, responsibleDivisionId: inactiveMapping.id },
            manager.principal,
          ),
          "responsible_division_mapping_inactive",
        );
        expect((await current.repository.listTasks()).length).toBe(0);
        await expect(current.repository.findById(pending.id)).resolves.toMatchObject({
          assignmentProposal: { status: "PENDING" },
          status: "AWAITING_ASSIGNMENT_APPROVAL",
        });
        expect((await current.audit.list()).some((event) => event.action === "task.assigned")).toBe(
          false,
        );
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);
  },
);
