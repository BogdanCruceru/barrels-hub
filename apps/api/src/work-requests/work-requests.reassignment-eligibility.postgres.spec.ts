import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const bp = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const rn = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const dueAt = "2035-09-05T12:34:56.789Z";
const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_reassign",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe.skipIf(!harness.target.allowed)("reassignment exact eligibility PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let database: DatabaseService;
  let repository: WorkRequestsRepository;

  beforeAll(async () => {
    created = await harness.createDatabase("bh103_reassign_policy");
    database = new DatabaseService(
      new ConfigService({
        DATA_STORE: "postgres",
        DATABASE_URL: created.connectionString,
      }),
    );
    await database.onModuleInit();
    repository = new WorkRequestsRepository(database);
  }, 60_000);

  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [database]);
  });

  function serviceFor(currentRepository = repository) {
    const eligibility = new AssignmentEligibilityRepository(database);
    const responsibleDivisions = new AdminTaskResponsibleDivisionRepository(
      database,
      currentRepository,
    );
    const audit = new AuditService(database);
    return {
      eligibility,
      classifier: new AdminTaskResponsibleDivisionService(
        audit,
        new AuthorizationService(),
        responsibleDivisions,
      ),
      service: new WorkRequestsService(
        audit,
        new AuthorizationService(),
        new OrganizationService(),
        new OutboxService(database),
        currentRepository,
        new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
        undefined,
        responsibleDivisions,
        eligibility,
      ),
    };
  }

  async function user(roles: RoleCode[] = ["TECHNICAL"]) {
    const id = randomUUID();
    await database.query(
      `INSERT INTO users (id, display_name, employee_code, secret_hash, active, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Executant sintetic', $2, 'test:test', true, $3::jsonb, $4::jsonb, now(), now())`,
      [id, `reassign.${id}`, JSON.stringify(roles), JSON.stringify([bp, rn])],
    );
    return id;
  }

  async function fixture(status: TaskDto["status"] = "ASSIGNED") {
    const technicalId = randomUUID();
    const diningId = randomUUID();
    for (const [id, code] of [
      [technicalId, "TECHNICAL"],
      [diningId, "DINING"],
    ] as const) {
      await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [
        id,
        `${code}_${id.replaceAll("-", "").toUpperCase()}`,
        code,
      ]);
      for (const locationId of [bp, rn]) {
        await database.query(
          "INSERT INTO location_divisions (id, location_id, division_id) VALUES ($1, $2, $3)",
          [randomUUID(), locationId, id],
        );
      }
    }
    const assigneeId = await user();
    const targetId = await user();
    const managerId = await user(["EXECUTIVE_MANAGER"]);
    const manager: AuthPrincipal = {
      userId: managerId,
      displayName: "Manager sintetic",
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: [bp, rn],
    };
    const createdAt = new Date(Date.now() - 60_000).toISOString();
    const taskId = randomUUID();
    const request: WorkRequestDto = {
      id: randomUUID(),
      assignedTaskId: taskId,
      code: `BH-${taskId}`,
      createdAt,
      updatedAt: createdAt,
      description: "Fixture locală",
      title: "Reassign",
      kind: "PROBLEM_REPORT",
      locationId: bp,
      reporterId: managerId,
      status: status === "BLOCKED" ? "WAITING" : "ASSIGNED",
    };
    const task: TaskDto = {
      id: taskId,
      code: `BT-${taskId}`,
      createdAt,
      updatedAt: createdAt,
      description: "Fixture locală",
      title: "Reassign",
      assigneeId,
      assigneeName: "Executant inițial",
      locationId: bp,
      responsibleDivisionId: technicalId,
      sourceRequestId: request.id,
      sourceRequestCode: request.code,
      status,
      dueAt: "2035-09-04T10:00:00.000Z",
      blockedReviewAt: null,
      ...(status === "BLOCKED" ? { blockReason: "Piesă lipsă", blockedAt: createdAt } : {}),
    };
    await repository.save(request, randomUUID());
    const saved = await repository.saveTask(task);
    return { task: saved, request, technicalId, diningId, targetId, manager };
  }

  async function member(userId: string, divisionId: string, locationId = bp, active = true) {
    await database.query(
      "INSERT INTO user_location_divisions (id, user_id, location_id, division_id, active) VALUES ($1, $2, $3, $4, $5)",
      [randomUUID(), userId, locationId, divisionId, active],
    );
  }

  async function snapshot(task: TaskDto) {
    const taskRows = await database.query("SELECT * FROM tasks WHERE id = $1", [task.id]);
    const request = await database.query("SELECT * FROM work_requests WHERE id = $1", [
      task.sourceRequestId,
    ]);
    const audit = await database.query(
      "SELECT * FROM audit_events WHERE resource_id = $1 ORDER BY id",
      [task.id],
    );
    const outbox = await database.query(
      "SELECT * FROM outbox_events WHERE aggregate_id = $1 ORDER BY id",
      [task.id],
    );
    const notifications = await database.query(
      "SELECT * FROM manager_notifications WHERE task_id = $1 ORDER BY id",
      [task.id],
    );
    return {
      task: taskRows.rows,
      request: request.rows,
      audit: audit.rows,
      outbox: outbox.rows,
      notifications: notifications.rows,
    };
  }

  async function conflict(operation: Promise<unknown>, error: string) {
    await expect(operation).rejects.toMatchObject({ status: 409, response: { error } });
  }

  it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)(
    "accepts BP + TECHNICAL exact membership from %s, preserving audit/outbox/request semantics",
    async (status) => {
      const current = await fixture(status);
      await member(current.targetId, current.technicalId);
      const { service, eligibility } = serviceFor();
      const membershipCheck = vi.spyOn(eligibility, "hasActiveMembership");
      const saved = await service.reassignTask(
        current.task.id,
        { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
        current.manager,
      );
      expect(saved).toMatchObject({
        assigneeId: current.targetId,
        assigneeName: "Executant sintetic",
        dueAt,
        status: "ASSIGNED",
        locationId: bp,
        responsibleDivisionId: current.technicalId,
      });
      expect(saved.blockReason).toBeUndefined();
      expect(membershipCheck).toHaveBeenCalledExactlyOnceWith(
        current.targetId,
        bp,
        current.technicalId,
        expect.objectContaining({ query: expect.any(Function) }),
      );
      expect(await repository.findById(current.request.id)).toMatchObject({
        status: "ASSIGNED",
        updatedAt: saved.updatedAt,
      });
      const rows = await snapshot(saved);
      expect(rows.audit).toHaveLength(1);
      expect(rows.audit[0]).toMatchObject({
        action: "task.reassigned",
        actor_id: current.manager.userId,
        metadata: {
          previousAssigneeId: current.task.assigneeId,
          previousDueAt: current.task.dueAt,
          previousStatus: status,
          newAssigneeId: current.targetId,
          newDueAt: dueAt,
        },
      });
      if (status === "BLOCKED")
        expect(rows.audit[0]?.metadata.previousBlockReason).toBe("Piesă lipsă");
      expect(rows.outbox).toHaveLength(1);
      expect(rows.outbox[0]).toMatchObject({
        event_type: "task.reassigned",
        payload: {
          newAssigneeId: current.targetId,
          previousAssigneeId: current.task.assigneeId,
          requestId: current.request.id,
          taskCode: saved.code,
          taskUpdatedAt: saved.updatedAt,
        },
      });
      expect(rows.notifications).toEqual([]);
    },
  );

  it.each(["wrong Division", "wrong Location", "inactive membership"])(
    "rejects %s despite active allowed user + legacy BP access, with zero writes",
    async (kind) => {
      const current = await fixture();
      const divisionId = kind === "wrong Division" ? current.diningId : current.technicalId;
      const locationId = kind === "wrong Location" ? rn : bp;
      await member(current.targetId, divisionId, locationId, kind !== "inactive membership");
      // Near misses satisfy every other predicate, including the other mapping's active state.
      const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), database);
      expect(await identity.isAssignableToLocation(current.targetId, bp)).toBe(true);
      if (kind !== "inactive membership") {
        expect(
          await new AssignmentEligibilityRepository(database).hasActiveMembership(
            current.targetId,
            locationId,
            divisionId,
          ),
        ).toBe(true);
      }
      const before = await snapshot(current.task);
      await conflict(
        serviceFor().service.reassignTask(
          current.task.id,
          { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
          current.manager,
        ),
        "assignee_not_eligible_for_division",
      );
      expect(await snapshot(current.task)).toEqual(before);
      expect(before.audit).toEqual([]);
      expect(before.outbox).toEqual([]);
    },
  );

  it.each(["inactive user", "external partner", "missing legacy access"])(
    "preserves legacy rejection for %s even with exact membership",
    async (kind) => {
      const current = await fixture();
      await member(current.targetId, current.technicalId);
      if (kind === "inactive user")
        await database.query("UPDATE users SET active = false WHERE id = $1", [current.targetId]);
      if (kind === "external partner")
        await database.query(
          "UPDATE users SET roles = '[\"EXTERNAL_PARTNER\"]'::jsonb WHERE id = $1",
          [current.targetId],
        );
      if (kind === "missing legacy access")
        await database.query("UPDATE users SET location_ids = '[]'::jsonb WHERE id = $1", [
          current.targetId,
        ]);
      const before = await snapshot(current.task);
      await expect(
        serviceFor().service.reassignTask(
          current.task.id,
          { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
          current.manager,
        ),
      ).rejects.toMatchObject({ status: 400 });
      expect(await snapshot(current.task)).toEqual(before);
    },
  );

  it.each(["Location", "Division", "mapping"])(
    "rejects inactive %s without writes",
    async (kind) => {
      const current = await fixture();
      await member(current.targetId, current.technicalId);
      try {
        if (kind === "Location")
          await database.query("UPDATE locations SET active = false WHERE id = $1", [bp]);
        if (kind === "Division")
          await database.query("UPDATE divisions SET active = false WHERE id = $1", [
            current.technicalId,
          ]);
        if (kind === "mapping")
          await database.query(
            "UPDATE location_divisions SET active = false WHERE location_id = $1 AND division_id = $2",
            [bp, current.technicalId],
          );
        const before = await snapshot(current.task);
        const code =
          kind === "Location"
            ? "responsible_division_location_inactive"
            : kind === "Division"
              ? "responsible_division_inactive"
              : "responsible_division_mapping_inactive";
        await conflict(
          serviceFor().service.reassignTask(
            current.task.id,
            { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
            current.manager,
          ),
          code,
        );
        expect(await snapshot(current.task)).toEqual(before);
      } finally {
        if (kind === "Location")
          await database.query("UPDATE locations SET active = true WHERE id = $1", [bp]);
      }
    },
  );

  it("rejects NULL Division with 409 task_responsible_division_required and zero Task/request/audit/outbox writes", async () => {
    const current = await fixture();
    await database.query("UPDATE tasks SET responsible_division_id = NULL WHERE id = $1", [
      current.task.id,
    ]);
    await member(current.targetId, current.technicalId);
    const before = await snapshot(current.task);
    await conflict(
      serviceFor().service.reassignTask(
        current.task.id,
        { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
        current.manager,
      ),
      "task_responsible_division_required",
    );
    expect(await snapshot(current.task)).toEqual(before);
    expect(before.audit).toEqual([]);
    expect(before.outbox).toEqual([]);
  });

  it.each(["same assignee", "self assignment"])("allows eligible %s", async (kind) => {
    const current = await fixture();
    const target = kind === "same assignee" ? current.task.assigneeId : current.manager.userId;
    await member(target, current.technicalId);
    expect(
      await serviceFor().service.reassignTask(
        current.task.id,
        { operationId: randomUUID(), assigneeId: target, dueAt },
        current.manager,
      ),
    ).toMatchObject({
      assigneeId: target,
      dueAt,
      responsibleDivisionId: current.technicalId,
      status: "ASSIGNED",
    });
  });

  function interceptedRepository(beforeQuery: (text: string) => Promise<void>) {
    return new WorkRequestsRepository({
      enabled: true,
      query: database.query.bind(database),
      transaction: <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) =>
        database.transaction((transaction) =>
          work({
            query: async <Row extends QueryResultRow = QueryResultRow>(
              text: string,
              values?: readonly unknown[],
            ): Promise<QueryResult<Row>> => {
              await beforeQuery(text);
              return transaction.query<Row>(text, values);
            },
          }),
        ),
    } as DatabaseService);
  }

  it("rejects a DINING-only assignee after classification commits TECHNICAL without changing updatedAt", async () => {
    const current = await fixture();
    await repository.withTaskForUpdate(current.task.id, (_task, transaction) =>
      repository.setTaskResponsibleDivision(current.task.id, current.diningId, transaction),
    );
    await member(current.targetId, current.diningId);
    const entered = gate();
    const proceed = gate();
    const intercepted = interceptedRepository(async (text) => {
      if (text.includes("FROM tasks WHERE id = $1 FOR UPDATE")) {
        entered.release();
        await proceed.promise;
      }
    });
    const { service, eligibility } = serviceFor(intercepted);
    const staleRead = vi.spyOn(intercepted, "findTaskById");
    const membershipCheck = vi.spyOn(eligibility, "hasActiveMembership");
    const pending = service.reassignTask(
      current.task.id,
      { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
      current.manager,
    );
    const outcome = pending.catch((error: unknown) => error);
    try {
      await entered.promise;
      expect(await staleRead.mock.results[0]?.value).toMatchObject({
        responsibleDivisionId: current.diningId,
        updatedAt: current.task.updatedAt,
      });
      const beforeClassification = await snapshot(current.task);
      await serviceFor().classifier.classify(
        current.task.id,
        { responsibleDivisionId: current.technicalId },
        current.manager,
      );
      const beforeReassign = await snapshot(current.task);
      expect(beforeReassign.task[0]?.updated_at).toEqual(beforeClassification.task[0]?.updated_at);
      expect(beforeReassign.task[0]?.payload).toEqual(beforeClassification.task[0]?.payload);
      expect(beforeReassign.request).toEqual(beforeClassification.request);
      proceed.release();
      await expect(pending).rejects.toMatchObject({
        status: 409,
        response: { error: "assignee_not_eligible_for_division" },
      });
      expect(await snapshot(current.task)).toEqual(beforeReassign);
      expect(await repository.findTaskById(current.task.id)).toMatchObject({
        responsibleDivisionId: current.technicalId,
        updatedAt: current.task.updatedAt,
        assigneeId: current.task.assigneeId,
      });
      expect(membershipCheck).toHaveBeenCalledExactlyOnceWith(
        current.targetId,
        bp,
        current.technicalId,
        expect.objectContaining({ query: expect.any(Function) }),
      );
      expect(beforeReassign.audit.map((row) => row.action)).toEqual([
        "task.responsible_division_changed",
      ]);
      expect(beforeReassign.outbox).toEqual([]);
    } finally {
      proceed.release();
      await outcome;
    }
  });

  it("validates authoritative locked Location rather than the old payload/location snapshot", async () => {
    const current = await fixture();
    await member(current.targetId, current.technicalId, bp);
    let moved = false;
    const intercepted = interceptedRepository(async (text) => {
      if (!moved && text.includes("FROM tasks WHERE id = $1 FOR UPDATE")) {
        moved = true;
        await database.query("UPDATE tasks SET location_id = $2 WHERE id = $1", [
          current.task.id,
          rn,
        ]);
      }
    });
    const { service, eligibility } = serviceFor(intercepted);
    const check = vi.spyOn(eligibility, "hasActiveMembership");
    await conflict(
      service.reassignTask(
        current.task.id,
        { operationId: randomUUID(), assigneeId: current.targetId, dueAt },
        current.manager,
      ),
      "assignee_not_eligible_for_division",
    );
    expect(check).toHaveBeenCalledWith(
      current.targetId,
      rn,
      current.technicalId,
      expect.anything(),
    );
    expect(await repository.findTaskById(current.task.id)).toMatchObject({
      assigneeId: current.task.assigneeId,
      locationId: rn,
      updatedAt: current.task.updatedAt,
    });
    const rows = await snapshot(current.task);
    expect(rows.audit).toEqual([]);
    expect(rows.outbox).toEqual([]);
  });
});
