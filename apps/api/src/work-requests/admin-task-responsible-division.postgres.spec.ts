import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConflictException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { WorkRequestsRepository } from "./work-requests.repository";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const postgresTestHarness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_rd_class",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

async function createUser(
  database: DatabaseService,
  roles: string[],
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
      `rd.${id}`,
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
      roles: roles as AuthPrincipal["roles"],
      userId: id,
    },
  };
}

async function createDivision(
  database: DatabaseService,
  mappedLocationId: string,
): Promise<{ code: string; id: string }> {
  const id = randomUUID();
  const code = `RD_${id.replaceAll("-", "").toUpperCase()}`;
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

async function createTask(
  repository: WorkRequestsRepository,
  reporterId: string,
  assigneeId: string,
  status: TaskDto["status"] = "RESOLVED",
): Promise<{ request: WorkRequestDto; task: TaskDto }> {
  const createdAt = "2026-09-03T08:00:00.000Z";
  const taskId = randomUUID();
  const requestId = randomUUID();
  const task: TaskDto = {
    assigneeId,
    assigneeName: "Utilizator PostgreSQL",
    blockedReviewAt: null,
    code: `TASK-${taskId}`,
    createdAt,
    description: "Payload PostgreSQL care trebuie să rămână identic.",
    dueAt: "2026-09-10T08:00:00.000Z",
    id: taskId,
    locationId,
    resolutionNotes: status === "RESOLVED" ? "Rezolvare existentă." : undefined,
    resolvedAt: status === "RESOLVED" ? "2026-09-03T08:45:00.000Z" : undefined,
    sourceRequestCode: `REQ-${requestId}`,
    sourceRequestId: requestId,
    status,
    title: "Task PostgreSQL",
    updatedAt: "2026-09-03T09:00:00.000Z",
  };
  const request: WorkRequestDto = {
    assignedTaskId: task.id,
    code: task.sourceRequestCode,
    createdAt,
    description: "Work Request PostgreSQL nemodificat.",
    id: requestId,
    kind: "PROBLEM_REPORT",
    locationId,
    reporterId,
    status: "ASSIGNED",
    title: "Request PostgreSQL",
    updatedAt: task.updatedAt,
  };
  await repository.save(request, randomUUID());
  await repository.saveTask(task);
  return { request, task };
}

function service(
  database: DatabaseService,
  repository: WorkRequestsRepository,
  audit: AuditService,
): AdminTaskResponsibleDivisionService {
  return new AdminTaskResponsibleDivisionService(
    audit,
    new AuthorizationService(),
    new AdminTaskResponsibleDivisionRepository(database, repository),
  );
}

describe.skipIf(!postgresTestHarness.target.allowed)(
  "Admin Task responsible division PostgreSQL classification",
  () => {
    it("updates only the relational classification and commits exactly one audit event", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_rd_class_valid");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const workRequests = new WorkRequestsRepository(database);
        const executive = await createUser(database, ["EXECUTIVE_MANAGER"]);
        const assignee = await createUser(database, ["TECHNICAL"]);
        const valid = await createDivision(database, locationId);
        const crossLocation = await createDivision(database, otherLocationId);
        const entities = await createTask(workRequests, executive.id, assignee.id);
        const classification = service(database, workRequests, new AuditService(database));

        const beforeTask = await database.query<{
          payload_text: string;
          updated_at: Date;
        }>("SELECT payload::text AS payload_text, updated_at FROM tasks WHERE id = $1", [
          entities.task.id,
        ]);
        const beforeRequest = await database.query<{ payload_text: string }>(
          "SELECT payload::text AS payload_text FROM work_requests WHERE id = $1",
          [entities.request.id],
        );

        await classification.classify(
          entities.task.id,
          { responsibleDivisionId: valid.id },
          executive.principal,
        );

        const afterTask = await database.query<{
          payload_text: string;
          responsible_division_id: string | null;
          updated_at: Date;
        }>(
          `SELECT payload::text AS payload_text, responsible_division_id, updated_at
           FROM tasks WHERE id = $1`,
          [entities.task.id],
        );
        const afterRequest = await database.query<{ payload_text: string }>(
          "SELECT payload::text AS payload_text FROM work_requests WHERE id = $1",
          [entities.request.id],
        );
        expect(afterTask.rows[0]?.responsible_division_id).toBe(valid.id);
        expect(afterTask.rows[0]?.payload_text).toBe(beforeTask.rows[0]?.payload_text);
        expect(afterTask.rows[0]?.updated_at.toISOString()).toBe(
          beforeTask.rows[0]?.updated_at.toISOString(),
        );
        expect(afterRequest.rows[0]?.payload_text).toBe(beforeRequest.rows[0]?.payload_text);

        const audit = await database.query<{
          action: string;
          metadata: Record<string, unknown>;
        }>(
          "SELECT action, metadata FROM audit_events WHERE resource_id = $1 ORDER BY occurred_at",
          [entities.task.id],
        );
        expect(audit.rows).toEqual([
          {
            action: "task.responsible_division_set",
            metadata: {
              locationId,
              newDivisionCode: valid.code,
              newDivisionId: valid.id,
              oldDivisionCode: null,
              oldDivisionId: null,
              taskStatus: "RESOLVED",
            },
          },
        ]);

        await classification.classify(
          entities.task.id,
          { responsibleDivisionId: valid.id },
          executive.principal,
        );
        expect(
          Number(
            (
              await database.query<{ count: string }>(
                "SELECT count(*) AS count FROM audit_events WHERE resource_id = $1",
                [entities.task.id],
              )
            ).rows[0]?.count,
          ),
        ).toBe(1);

        await expect(
          classification.classify(
            entities.task.id,
            { responsibleDivisionId: crossLocation.id },
            executive.principal,
          ),
        ).rejects.toBeInstanceOf(ConflictException);
        expect((await workRequests.findTaskById(entities.task.id))?.responsibleDivisionId).toBe(
          valid.id,
        );
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);

    it("rolls back the relational update when audit persistence fails", async () => {
      const created = await postgresTestHarness.createDatabase("bh103_rd_class_rollback");
      let database: DatabaseService | undefined;
      try {
        database = postgresDatabase(created.connectionString);
        await database.onModuleInit();
        const workRequests = new WorkRequestsRepository(database);
        const executive = await createUser(database, ["EXECUTIVE_MANAGER"]);
        const assignee = await createUser(database, ["TECHNICAL"]);
        const valid = await createDivision(database, locationId);
        const entities = await createTask(workRequests, executive.id, assignee.id, "ASSIGNED");
        const failingAudit = {
          record: async (_event: unknown, transaction?: DatabaseTransaction) => {
            if (!transaction) throw new Error("missing_transaction");
            await transaction.query(
              `INSERT INTO audit_events
                 (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
               VALUES ($1, $2, NULL, $3, 'task', now(), '{}'::jsonb)`,
              [randomUUID(), executive.id, entities.task.id],
            );
          },
        } as unknown as AuditService;
        const classification = service(database, workRequests, failingAudit);

        await expect(
          classification.classify(
            entities.task.id,
            { responsibleDivisionId: valid.id },
            executive.principal,
          ),
        ).rejects.toThrow();

        const stored = await database.query<{ responsible_division_id: string | null }>(
          "SELECT responsible_division_id FROM tasks WHERE id = $1",
          [entities.task.id],
        );
        expect(stored.rows[0]?.responsible_division_id).toBeNull();
        expect(
          Number(
            (
              await database.query<{ count: string }>(
                "SELECT count(*) AS count FROM audit_events WHERE resource_id = $1",
                [entities.task.id],
              )
            ).rows[0]?.count,
          ),
        ).toBe(0);
      } finally {
        await postgresTestHarness.closeAndDrop(created, [database]);
      }
    }, 120_000);
  },
);
