import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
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
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import {
  TaskAdminClosureConflictError,
  TaskStateConflictError,
  WorkRequestsRepository,
} from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_taskmeta",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});
const displayKeys = [
  "locationCode",
  "locationName",
  "responsibleDivisionCode",
  "responsibleDivisionName",
];

describe.skipIf(!harness.target.allowed)("Task display and ASSIGNED admin-close PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let database: DatabaseService;
  let repository: WorkRequestsRepository;

  function serviceFor(currentRepository = repository): WorkRequestsService {
    return new WorkRequestsService(
      new AuditService(database),
      new AuthorizationService(),
      new OrganizationService(),
      new OutboxService(database),
      currentRepository,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
      undefined,
      new AdminTaskResponsibleDivisionRepository(database, currentRepository),
      new AssignmentEligibilityRepository(database),
    );
  }

  beforeAll(async () => {
    created = await harness.createDatabase("bh103_taskmeta_slice_a");
    database = new DatabaseService(
      new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
    );
    await database.onModuleInit();
    repository = new WorkRequestsRepository(database);
  }, 60_000);

  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [database]);
  });

  async function fixture(status: TaskDto["status"] = "ASSIGNED", withDivision = true) {
    const locationId = randomUUID();
    const divisionId = randomUUID();
    const suffix = locationId.replaceAll("-", "").toUpperCase();
    const labels = {
      locationCode: `L_${suffix}`,
      locationName: "Locație canonică de test",
      responsibleDivisionCode: `D_${suffix}`,
      responsibleDivisionName: "Divizie canonică de test",
    };
    await database.query("INSERT INTO locations (id, code, name) VALUES ($1, $2, $3)", [
      locationId,
      labels.locationCode,
      labels.locationName,
    ]);
    await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [
      divisionId,
      labels.responsibleDivisionCode,
      labels.responsibleDivisionName,
    ]);
    await database.query(
      "INSERT INTO location_divisions (id, location_id, division_id) VALUES ($1, $2, $3)",
      [randomUUID(), locationId, divisionId],
    );
    const manager: AuthPrincipal = {
      userId: randomUUID(),
      displayName: "Manager sintetic",
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: [locationId],
    };
    const createdAt = new Date(Date.now() - 60_000).toISOString();
    const taskId = randomUUID();
    const request: WorkRequestDto = {
      id: randomUUID(),
      assignedTaskId: taskId,
      code: `BH-${suffix}`,
      createdAt,
      description: "Date exclusiv sintetice.",
      kind: "PROBLEM_REPORT",
      locationId,
      reporterId: randomUUID(),
      status: status === "BLOCKED" ? "WAITING" : "ASSIGNED",
      title: "Sursă test",
      updatedAt: createdAt,
    };
    const task: TaskDto = {
      id: taskId,
      assigneeId: randomUUID(),
      assigneeName: "Executant sintetic",
      blockedReviewAt: null,
      code: `BT-${suffix}`,
      createdAt,
      description: "Date exclusiv sintetice.",
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      locationId,
      responsibleDivisionId: withDivision ? divisionId : null,
      sourceRequestCode: request.code,
      sourceRequestId: request.id,
      status,
      title: "Task test",
      updatedAt: createdAt,
    };
    for (const actor of [manager, {
      userId: task.assigneeId, displayName: task.assigneeName, roles: ["TECHNICAL"],
      locationIds: [locationId],
    }, {
      userId: request.reporterId, displayName: "Reporter sintetic", roles: ["STAFF"],
      locationIds: [locationId],
    }]) {
      await database.query(`INSERT INTO users
        (id, display_name, employee_code, secret_hash, roles, location_ids, active, created_at, updated_at)
        VALUES ($1::uuid, $2, $1::text, 'test-hash', $3::jsonb, $4::jsonb, true, $5, $5)`,
        [actor.userId, actor.displayName, JSON.stringify(actor.roles), JSON.stringify(actor.locationIds), createdAt]);
    }
    await repository.save(request, randomUUID());
    const saved = await repository.saveTask(task);
    return { divisionId, labels, manager, request, task: saved };
  }

  async function snapshot(task: TaskDto) {
    const taskRow = await database.query("SELECT * FROM tasks WHERE id = $1", [task.id]);
    const requestRow = await database.query("SELECT * FROM work_requests WHERE id = $1", [
      task.sourceRequestId,
    ]);
    const audit = await database.query(
      "SELECT * FROM audit_events WHERE resource_id = $1 ORDER BY id",
      [task.id],
    );
    const inbox = await database.query(
      "SELECT * FROM manager_notifications WHERE task_id = $1 ORDER BY id",
      [task.id],
    );
    const outbox = await database.query(
      "SELECT * FROM outbox_events WHERE aggregate_id = $1 ORDER BY id",
      [task.id],
    );
    return {
      task: taskRow.rows,
      request: requestRow.rows,
      audit: audit.rows,
      inbox: inbox.rows,
      outbox: outbox.rows,
    };
  }

  async function addExecutive(locationId: string, displayName: string): Promise<AuthPrincipal> {
    const principal: AuthPrincipal = {
      userId: randomUUID(),
      displayName,
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: [locationId],
    };
    await database.query(`INSERT INTO users
      (id, display_name, employee_code, secret_hash, roles, location_ids, active, created_at, updated_at)
      VALUES ($1::uuid, $2, $1::text, 'test-hash', $3::jsonb, $4::jsonb, true, now(), now())`,
    [principal.userId, principal.displayName, JSON.stringify(principal.roles), JSON.stringify(principal.locationIds)]);
    return principal;
  }

  async function resolvedFixture() {
    const prepared = await fixture();
    const assignee: AuthPrincipal = {
      userId: prepared.task.assigneeId,
      displayName: prepared.task.assigneeName,
      locationIds: [prepared.task.locationId],
      roles: ["TECHNICAL"],
    };
    const service = serviceFor();
    await service.transitionTask(prepared.task.id, { action: "ACKNOWLEDGE" }, assignee);
    await service.transitionTask(prepared.task.id, { action: "START" }, assignee);
    const task = await service.transitionTask(
      prepared.task.id,
      { action: "RESOLVE", note: "Rezolvare sintetică pentru verificare." },
      assignee,
    );
    return { ...prepared, assignee, task };
  }

  function interceptedRepository(
    intercept: (
      transaction: DatabaseTransaction,
      text: string,
      values?: readonly unknown[],
    ) => Promise<void>,
    after = false,
  ) {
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
              if (!after) await intercept(transaction, text, values);
              const result = await transaction.query<Row>(text, values);
              if (after) await intercept(transaction, text, values);
              return result;
            },
          }),
        ),
    } as unknown as DatabaseService);
  }

  describe("canonical Task display", () => {
    it("projects DB labels on save, list, find, locked find and update without storing snapshots", async () => {
      const { labels, task } = await fixture();
      expect(task).toMatchObject(labels);
      expect(await repository.findTaskById(task.id)).toEqual(task);
      expect((await repository.listTasks()).find((row) => row.id === task.id)).toEqual(task);
      await repository.withTaskForUpdate(task.id, async (locked) => {
        expect(locked).toEqual(task);
      });
      const poisoned = {
        ...task,
        locationCode: "WRONG",
        locationName: "Wrong",
        responsibleDivisionCode: "WRONG",
        responsibleDivisionName: "Wrong",
      };
      expect(await repository.updateTask(poisoned)).toMatchObject(labels);
      const stored = await database.query<{ payload: Record<string, unknown> }>(
        "SELECT payload FROM tasks WHERE id = $1",
        [task.id],
      );
      for (const key of displayKeys) expect(stored.rows[0]?.payload).not.toHaveProperty(key);
      expect(stored.rows[0]?.payload).not.toHaveProperty("responsibleDivisionId");
      // INSERT must strip display fields too, not only UPDATE.
      const second = await repository.saveTask({
        ...poisoned,
        id: randomUUID(),
        code: `${task.code}-2`,
      });
      expect(second).toMatchObject(labels);
      const inserted = await database.query<{ payload: Record<string, unknown> }>(
        "SELECT payload FROM tasks WHERE id = $1",
        [second.id],
      );
      for (const key of displayKeys) expect(inserted.rows[0]?.payload).not.toHaveProperty(key);
    });

    it("keeps a historical Task visible when its Location label cannot resolve", async () => {
      const { task } = await fixture("ASSIGNED", false);
      const unresolvedLocationId = randomUUID();
      await database.query("UPDATE tasks SET location_id = $2 WHERE id = $1", [
        task.id,
        unresolvedLocationId,
      ]);
      const before = await snapshot(task);
      const current = await repository.findTaskById(task.id);
      expect(current).toMatchObject({
        id: task.id,
        locationId: unresolvedLocationId,
        locationCode: null,
        locationName: null,
        responsibleDivisionId: null,
        responsibleDivisionCode: null,
        responsibleDivisionName: null,
      });
      expect((await repository.listTasks()).find((row) => row.id === task.id)).toEqual(current);
      expect(await snapshot(task)).toEqual(before);
    });

    it("returns NULL Division labels for NULL canonical ID and ignores stale payload labels", async () => {
      const { task, labels } = await fixture("ASSIGNED", false);
      await database.query("UPDATE tasks SET payload = payload || $2::jsonb WHERE id = $1", [
        task.id,
        JSON.stringify({
          responsibleDivisionId: randomUUID(),
          responsibleDivisionCode: "STALE",
          responsibleDivisionName: "Stale",
          locationCode: "STALE",
        }),
      ]);
      const before = await snapshot(task);
      expect(await repository.findTaskById(task.id)).toMatchObject({
        locationId: task.locationId,
        locationCode: labels.locationCode,
        locationName: labels.locationName,
        responsibleDivisionId: null,
        responsibleDivisionCode: null,
        responsibleDivisionName: null,
      });
      expect(await snapshot(task)).toEqual(before);
    });

    it("reads current renamed labels even when Location, Division and mapping are inactive", async () => {
      const { task, divisionId } = await fixture();
      await database.query("UPDATE locations SET name = $2, active = false WHERE id = $1", [
        task.locationId,
        "Locație redenumită",
      ]);
      await database.query("UPDATE divisions SET name = $2, active = false WHERE id = $1", [
        divisionId,
        "Divizie redenumită",
      ]);
      await database.query(
        "UPDATE location_divisions SET active = false WHERE location_id = $1 AND division_id = $2",
        [task.locationId, divisionId],
      );
      const before = await snapshot(task);
      expect(await repository.findTaskById(task.id)).toMatchObject({
        locationName: "Locație redenumită",
        responsibleDivisionName: "Divizie redenumită",
        locationCode: task.locationCode,
        responsibleDivisionCode: task.responsibleDivisionCode,
        responsibleDivisionId: divisionId,
        updatedAt: task.updatedAt,
      });
      expect((await repository.listTasks()).some((row) => row.id === task.id)).toBe(true);
      expect(await snapshot(task)).toEqual(before);
    });

    it("keeps existing Task visibility and only adds its own safe catalog labels", async () => {
      const visible = await fixture();
      const hidden = await fixture();
      const service = serviceFor();
      const rows = await service.listTasks(visible.manager);
      expect(rows.map((task) => task.id)).toEqual([visible.task.id]);
      expect(rows[0]).toMatchObject(visible.labels);
      expect(rows.some((task) => task.id === hidden.task.id)).toBe(false);
      for (const field of [
        "memberships",
        "users",
        "locations",
        "divisions",
        "locationActive",
        "responsibleDivisionActive",
      ]) {
        expect(rows[0]).not.toHaveProperty(field);
      }
      // Persisted access, not stale principal locationIds, controls assignee visibility.
      expect(
        (
          await service.listTasks({
            ...visible.manager,
            userId: visible.task.assigneeId,
            roles: ["TECHNICAL"],
            locationIds: [],
          })
        ).map((task) => task.id),
      ).toEqual([visible.task.id]);
      await database.query("UPDATE users SET location_ids = '[]'::jsonb WHERE id = $1", [visible.task.assigneeId]);
      expect(await service.listTasks({ ...visible.manager, userId: visible.task.assigneeId,
        roles: ["TECHNICAL"], locationIds: [visible.task.locationId] })).toEqual([]);
    });

    it("refreshes display after changing the canonical Division without touching updatedAt", async () => {
      const { task, divisionId, labels } = await fixture("ASSIGNED", false);
      const changed = await repository.withTaskForUpdate(task.id, (_task, transaction) =>
        repository.setTaskResponsibleDivision(task.id, divisionId, transaction),
      );
      expect(changed).toMatchObject({
        ...labels,
        responsibleDivisionId: divisionId,
        updatedAt: task.updatedAt,
      });
    });

    it.each([false, true])(
      "rejects generic reassignment without memberships (Division set: %s)",
      async (withDivision) => {
        const { task, manager } = await fixture("ASSIGNED", withDivision);
        const userId = randomUUID();
        await database.query(
          `INSERT INTO users (id, display_name, employee_code, secret_hash, roles, location_ids, active, created_at, updated_at)
        VALUES ($1, 'Executant sintetic nou', $2, 'test:test', '["TECHNICAL"]'::jsonb, $3::jsonb, true, now(), now())`,
          [userId, `slice.a.${userId}`, JSON.stringify([task.locationId])],
        );
        await expect(serviceFor().reassignTask(
          task.id,
          { operationId: randomUUID(), assigneeId: userId, dueAt: task.dueAt },
          manager,
        )).rejects.toMatchObject({
          status: 409,
          response: { error: withDivision
            ? "assignee_not_eligible_for_division"
            : "task_responsible_division_required" },
        });
        expect(await repository.findTaskById(task.id)).toEqual(task);
        const memberships = await database.query(
          "SELECT id FROM user_location_divisions WHERE user_id = $1",
          [userId],
        );
        expect(memberships.rows).toHaveLength(0);
      },
    );

    it("keeps canonical display on the assignee-change resume-plan response without changing its eligibility", async () => {
      const { task, request, manager, labels } = await fixture("IN_PROGRESS");
      await repository.update({ ...request, status: "IN_PROGRESS" });
      const userId = randomUUID();
      await database.query(
        `INSERT INTO users (id, display_name, employee_code, secret_hash, roles, location_ids, active, created_at, updated_at)
        VALUES ($1, 'Executant sintetic nou', $2, 'test:test', '["TECHNICAL"]'::jsonb, $3::jsonb, true, now(), now())`,
        [userId, `slice.a.${userId}`, JSON.stringify([task.locationId])],
      );
      const notificationId = randomUUID();
      await repository.saveManagerNotification({
        id: notificationId,
        taskId: task.id,
        taskCode: task.code,
        locationId: task.locationId,
        requestId: request.id,
        requestCode: request.code,
        type: "TASK_RESUMED",
        title: task.title,
        message: "Reluare sintetică",
        createdAt: task.updatedAt,
        dueAt: task.dueAt,
        assigneeName: task.assigneeName,
        readAtByUserId: {},
        resumePlanSnapshot: { assigneeId: task.assigneeId, taskUpdatedAt: task.updatedAt },
      });
      const result = await repository.decideResumePlan({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        taskId: task.id,
        actorId: manager.userId,
        actorName: manager.displayName,
        assigneeId: userId,
        assigneeName: "Executant sintetic nou",
        dueAt: task.dueAt!,
        expectedTaskUpdatedAt: task.updatedAt,
        resumeNotificationId: notificationId,
      });
      expect(result.task).toMatchObject({
        ...labels,
        assigneeId: userId,
        status: "ASSIGNED",
        responsibleDivisionId: task.responsibleDivisionId,
      });
      const stored = await database.query<{ payload: Record<string, unknown> }>(
        "SELECT payload FROM tasks WHERE id = $1",
        [task.id],
      );
      for (const key of displayKeys) expect(stored.rows[0]?.payload).not.toHaveProperty(key);
    });
  });

  describe("guarded lifecycle persistence", () => {
    it.each(["version", "status"] as const)(
      "rejects a different expected %s without changing stored state",
      async (mismatch) => {
        const { task } = await fixture();
        const before = await snapshot(task);
        const expected = {
          status: mismatch === "status" ? ("ACKNOWLEDGED" as const) : task.status,
          updatedAt:
            mismatch === "version"
              ? new Date(Date.parse(task.updatedAt) + 1).toISOString()
              : task.updatedAt,
        };
        await expect(
          repository.updateTask({ ...task, seenAt: task.updatedAt }, expected),
        ).rejects.toBeInstanceOf(TaskStateConflictError);
        expect(await snapshot(task)).toEqual(before);
      },
    );

    it("preserves successful MARK_SEEN, ACKNOWLEDGE, START and RESOLVE with advancing lifecycle time", async () => {
      const { task, labels } = await fixture();
      const principal: AuthPrincipal = {
        userId: task.assigneeId,
        displayName: task.assigneeName,
        locationIds: [task.locationId],
        roles: ["TECHNICAL"],
      };
      const service = serviceFor();
      let current = task;
      for (const [input, status] of [
        [{ action: "MARK_SEEN" }, "ASSIGNED"],
        [{ action: "ACKNOWLEDGE" }, "ACKNOWLEDGED"],
        [{ action: "START" }, "IN_PROGRESS"],
        [{ action: "RESOLVE", note: "Rezolvare sintetică validă." }, "RESOLVED"],
      ] as const) {
        const updated = await service.transitionTask(task.id, input, principal);
        expect(updated).toMatchObject({
          ...labels,
          status,
          assigneeId: task.assigneeId,
          locationId: task.locationId,
          responsibleDivisionId: task.responsibleDivisionId,
          dueAt: task.dueAt,
        });
        expect(Date.parse(updated.updatedAt)).toBeGreaterThan(Date.parse(current.updatedAt));
        current = updated;
      }
      expect(await repository.findById(task.sourceRequestId)).toMatchObject({ status: "RESOLVED" });
      const state = await snapshot(task);
      expect(state.audit.map((row) => row.action).sort()).toEqual([
        "task.acknowledge",
        "task.resolve",
        "task.start",
      ]);
      expect(state.outbox.map((row) => row.event_type).sort()).toEqual([
        "task.acknowledge",
        "task.resolve",
        "task.start",
      ]);
      expect(state.inbox.map((row) => row.notification_type)).toEqual(["TASK_RESOLVED"]);
    });

    it.each([
      ["source request", "UPDATE work_requests"],
      ["manager notification", "INSERT INTO manager_notifications"],
      ["audit", "INSERT INTO audit_events"],
      ["outbox", "INSERT INTO outbox_events"],
    ])("rolls back RESOLVE after an injected %s failure", async (_stage, statement) => {
      const { task } = await fixture();
      const principal: AuthPrincipal = {
        userId: task.assigneeId,
        displayName: task.assigneeName,
        locationIds: [task.locationId],
        roles: ["TECHNICAL"],
      };
      const service = serviceFor();
      await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, principal);
      await service.transitionTask(task.id, { action: "START" }, principal);
      const current = await repository.findTaskById(task.id);
      if (!current) throw new Error("Taskul de test lipsește după START.");
      const before = await snapshot(current);
      const failing = interceptedRepository(async (_transaction, text) => {
        if (text.includes(statement)) throw new Error(`injected_${statement}`);
      }, true);

      await expect(
        serviceFor(failing).transitionTask(
          task.id,
          { action: "RESOLVE", note: "Rezolvare atomică sintetică." },
          principal,
        ),
      ).rejects.toThrow(`injected_${statement}`);
      expect(await snapshot(current)).toEqual(before);
    });

    it("allows a complete RESOLVE retry after an injected rollback", async () => {
      const { task } = await fixture();
      const principal: AuthPrincipal = {
        userId: task.assigneeId,
        displayName: task.assigneeName,
        locationIds: [task.locationId],
        roles: ["TECHNICAL"],
      };
      const service = serviceFor();
      await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, principal);
      await service.transitionTask(task.id, { action: "START" }, principal);
      const failing = interceptedRepository(async (_transaction, text) => {
        if (text.includes("INSERT INTO outbox_events")) throw new Error("injected_retry");
      }, true);
      await expect(
        serviceFor(failing).transitionTask(
          task.id,
          { action: "RESOLVE", note: "Prima încercare." },
          principal,
        ),
      ).rejects.toThrow("injected_retry");

      await expect(
        serviceFor().transitionTask(
          task.id,
          { action: "RESOLVE", note: "Reîncercare completă." },
          principal,
        ),
      ).resolves.toMatchObject({ status: "RESOLVED" });
      const state = await snapshot(task);
      expect(state.audit.filter((row) => row.action === "task.resolve")).toHaveLength(1);
      expect(state.inbox.filter((row) => row.notification_type === "TASK_RESOLVED")).toHaveLength(1);
      expect(state.outbox.filter((row) => row.event_type === "task.resolve")).toHaveLength(1);
    });

    it("serializes concurrent RESOLVE attempts into one coherent winner", async () => {
      const { task } = await fixture();
      const principal: AuthPrincipal = {
        userId: task.assigneeId,
        displayName: task.assigneeName,
        locationIds: [task.locationId],
        roles: ["TECHNICAL"],
      };
      const service = serviceFor();
      await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, principal);
      await service.transitionTask(task.id, { action: "START" }, principal);

      const outcomes = await Promise.allSettled([
        serviceFor(new WorkRequestsRepository(database)).transitionTask(
          task.id,
          { action: "RESOLVE", note: "Rezolvare concurentă A." },
          principal,
        ),
        serviceFor(new WorkRequestsRepository(database)).transitionTask(
          task.id,
          { action: "RESOLVE", note: "Rezolvare concurentă B." },
          principal,
        ),
      ]);
      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);
      const state = await snapshot(task);
      expect(state.audit.filter((row) => row.action === "task.resolve")).toHaveLength(1);
      expect(state.inbox.filter((row) => row.notification_type === "TASK_RESOLVED")).toHaveLength(1);
      expect(state.outbox.filter((row) => row.event_type === "task.resolve")).toHaveLength(1);
    });

    it.each([
      ["CONFIRM_CLOSE", "RESOLVED", "CLOSED", "task.closed"],
      ["REOPEN", "IN_PROGRESS", "REOPENED", "task.reopened"],
    ] as const)(
      "atomically persists %s and makes the resolved signal obsolete for every manager",
      async (action, taskStatus, requestStatus, eventType) => {
        const { manager, request, task } = await resolvedFixture();
        const observingManager = await addExecutive(task.locationId, "Manager observator");
        expect(await serviceFor().getManagerNotificationSummary(observingManager)).toMatchObject({
          resolved: 1,
          unread: 1,
        });

        const verified = await serviceFor().verifyTaskResolution(
          task.id,
          { action, reason: "Decizie managerială sintetică." },
          manager,
        );

        expect(verified).toMatchObject({
          managerDecision: action === "CONFIRM_CLOSE" ? "CLOSED" : "REOPENED",
          status: taskStatus,
          verifiedById: manager.userId,
        });
        expect(await repository.findById(request.id)).toMatchObject({ status: requestStatus });
        const state = await snapshot(task);
        expect(state.audit.filter((row) => row.action === eventType)).toHaveLength(1);
        expect(state.outbox.filter((row) => row.event_type === eventType)).toHaveLength(1);
        expect(state.inbox).toHaveLength(1);
        expect(state.inbox[0]?.payload.readAtByUserId).toHaveProperty(manager.userId);
        expect(state.inbox[0]?.payload.readAtByUserId).not.toHaveProperty(observingManager.userId);
        expect(await serviceFor().getManagerNotificationSummary(observingManager)).toMatchObject({
          resolved: 0,
          unread: 0,
        });
        expect(await serviceFor().listManagerNotifications(observingManager)).toMatchObject([
          { taskId: task.id, type: "TASK_RESOLVED", read: true },
        ]);

        const futureManager = await addExecutive(task.locationId, "Manager viitor");
        expect(await serviceFor().getManagerNotificationSummary(futureManager)).toMatchObject({
          resolved: 0,
          unread: 0,
        });
        expect(await serviceFor().listManagerNotifications(futureManager)).toMatchObject([
          { taskId: task.id, type: "TASK_RESOLVED", read: true },
        ]);
      },
    );

    it.each([
      ["CONFIRM_CLOSE", "task", "UPDATE tasks"],
      ["CONFIRM_CLOSE", "source request", "UPDATE work_requests"],
      ["CONFIRM_CLOSE", "notification read-state", "UPDATE manager_notifications"],
      ["CONFIRM_CLOSE", "audit", "INSERT INTO audit_events"],
      ["CONFIRM_CLOSE", "outbox", "INSERT INTO outbox_events"],
      ["REOPEN", "task", "UPDATE tasks"],
      ["REOPEN", "source request", "UPDATE work_requests"],
      ["REOPEN", "notification read-state", "UPDATE manager_notifications"],
      ["REOPEN", "audit", "INSERT INTO audit_events"],
      ["REOPEN", "outbox", "INSERT INTO outbox_events"],
    ] as const)("rolls back %s after an injected %s failure", async (action, _stage, statement) => {
      const { manager, task } = await resolvedFixture();
      const before = await snapshot(task);
      const failing = interceptedRepository(async (_transaction, text) => {
        if (text.includes(statement)) throw new Error(`injected_${statement}`);
      }, true);

      await expect(
        serviceFor(failing).verifyTaskResolution(
          task.id,
          { action, reason: "Rollback managerial sintetic." },
          manager,
        ),
      ).rejects.toThrow(`injected_${statement}`);
      expect(await snapshot(task)).toEqual(before);
    });

    it.each(["CONFIRM_CLOSE", "REOPEN"] as const)(
      "allows one complete %s retry after an injected rollback",
      async (action) => {
        const { manager, task } = await resolvedFixture();
        const failing = interceptedRepository(async (_transaction, text) => {
          if (text.includes("INSERT INTO outbox_events")) throw new Error("injected_verify_retry");
        }, true);
        await expect(
          serviceFor(failing).verifyTaskResolution(
            task.id,
            { action, reason: "Prima încercare." },
            manager,
          ),
        ).rejects.toThrow("injected_verify_retry");

        await expect(
          serviceFor().verifyTaskResolution(
            task.id,
            { action, reason: "Reîncercare completă." },
            manager,
          ),
        ).resolves.toMatchObject({
          managerDecision: action === "CONFIRM_CLOSE" ? "CLOSED" : "REOPENED",
        });
        const eventType = action === "CONFIRM_CLOSE" ? "task.closed" : "task.reopened";
        const state = await snapshot(task);
        expect(state.audit.filter((row) => row.action === eventType)).toHaveLength(1);
        expect(state.outbox.filter((row) => row.event_type === eventType)).toHaveLength(1);
      },
    );

    it("serializes concurrent verification into one coherent winner and one read owner", async () => {
      const { manager, task } = await resolvedFixture();
      const competingManager = await addExecutive(task.locationId, "Manager concurent");
      const outcomes = await Promise.allSettled([
        serviceFor(new WorkRequestsRepository(database)).verifyTaskResolution(
          task.id,
          { action: "CONFIRM_CLOSE", reason: "Închidere concurentă." },
          manager,
        ),
        serviceFor(new WorkRequestsRepository(database)).verifyTaskResolution(
          task.id,
          { action: "REOPEN", reason: "Redeschidere concurentă." },
          competingManager,
        ),
      ]);
      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);
      const winner = outcomes[0]?.status === "fulfilled" ? manager : competingManager;
      const loser = winner.userId === manager.userId ? competingManager : manager;
      const state = await snapshot(task);
      expect(
        state.audit.filter((row) => ["task.closed", "task.reopened"].includes(row.action)),
      ).toHaveLength(1);
      expect(
        state.outbox.filter((row) => ["task.closed", "task.reopened"].includes(row.event_type)),
      ).toHaveLength(1);
      expect(state.inbox[0]?.payload.readAtByUserId).toHaveProperty(winner.userId);
      expect(state.inbox[0]?.payload.readAtByUserId).not.toHaveProperty(loser.userId);
    });

    it("rejects stale admin-close when the actual ACKNOWLEDGE service commits first", async () => {
      const { task, manager } = await fixture();
      const closeRepository = new WorkRequestsRepository(database);
      const close = closeRepository.adminCloseTask.bind(closeRepository);
      let signalPaused!: () => void;
      let resumeClose!: () => void;
      const paused = new Promise<void>((resolve) => {
        signalPaused = resolve;
      });
      const resume = new Promise<void>((resolve) => {
        resumeClose = resolve;
      });
      const pause = vi
        .spyOn(closeRepository, "adminCloseTask")
        .mockImplementationOnce(async (input) => {
          signalPaused();
          await resume;
          return close(input);
        });
      const outcome = serviceFor(closeRepository)
        .adminCloseTask(task.id, { closureReason: "Stale close." }, manager)
        .then(
          (result) => result,
          (error: unknown) => error,
        );
      try {
        await Promise.race([
          paused,
          outcome.then(() => {
            throw new Error("Admin-close did not reach persistence.");
          }),
        ]);
        const acknowledged = await serviceFor().transitionTask(
          task.id,
          { action: "ACKNOWLEDGE" },
          {
            userId: task.assigneeId,
            displayName: task.assigneeName,
            locationIds: [task.locationId],
            roles: ["TECHNICAL"],
          },
        );
        expect(acknowledged.status).toBe("ACKNOWLEDGED");
        const committed = await snapshot(task);
        resumeClose();
        expect(await outcome).toMatchObject({ status: 409 });
        expect(await snapshot(task)).toEqual(committed);
      } finally {
        resumeClose();
        await outcome;
        pause.mockRestore();
      }
    });
  });

  describe("administrative closure", () => {
    it("does not grant administrative authority to a staff member with an exact active membership", async () => {
      const { task, manager, divisionId } = await fixture();
      const userId = randomUUID();
      await database.query(
        `INSERT INTO users (id, display_name, employee_code, secret_hash, roles, location_ids, active, created_at, updated_at)
        VALUES ($1, 'Membru sintetic', $2, 'test:test', '["STAFF"]'::jsonb, $3::jsonb, true, now(), now())`,
        [userId, `slice.a.${userId}`, JSON.stringify([task.locationId])],
      );
      await database.query(
        "INSERT INTO user_location_divisions (id, user_id, location_id, division_id) VALUES ($1, $2, $3, $4)",
        [randomUUID(), userId, task.locationId, divisionId],
      );
      const before = await snapshot(task);
      await expect(
        serviceFor().adminCloseTask(
          task.id,
          { closureReason: "Nepermis" },
          {
            ...manager,
            userId,
            roles: ["STAFF"],
          },
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(await snapshot(task)).toEqual(before);
    });

    it.each(["ASSIGNED", "BLOCKED"] as const)(
      "atomically closes %s with full preservation and one existing event chain",
      async (status) => {
        const { task, request, manager } = await fixture(status);
        const before = await repository.updateTask({
          ...task,
          seenAt: task.createdAt,
          acknowledgedAt: task.createdAt,
          startedAt: task.createdAt,
          blockedAt: task.createdAt,
          blockReason: "Istoric sintetic păstrat.",
          blockedReviewAt: task.dueAt ?? null,
        });
        const sourceBefore = await repository.update({
          ...request,
          updatedAt: new Date(Date.now() + 2_000).toISOString(),
        });
        const closed = await serviceFor().adminCloseTask(
          task.id,
          { closureReason: "  Anulat justificat.  " },
          manager,
        );
        expect(closed).toEqual({
          ...before,
          blockedReviewAt: null,
          status: "ADMIN_CLOSED",
          closureReason: "Anulat justificat.",
          closedById: manager.userId,
          closedAt: closed.updatedAt,
          updatedAt: closed.updatedAt,
        });
        expect(Date.parse(closed.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
        expect(Date.parse(closed.updatedAt)).toBeGreaterThan(Date.parse(sourceBefore.updatedAt));
        for (const field of [
          "resolvedAt",
          "resolutionNotes",
          "verifiedAt",
          "verificationNote",
          "verifiedById",
        ]) {
          expect(closed).not.toHaveProperty(field);
        }
        expect(await repository.findById(request.id)).toEqual({
          ...sourceBefore,
          status: "CLOSED",
          administrativeClosureReason: closed.closureReason,
          administrativelyClosedById: manager.userId,
          closedAt: closed.closedAt,
          updatedAt: closed.updatedAt,
          // Existing Work Request convention only; no Task verification is created.
          verifiedById: manager.userId,
        });
        const state = await snapshot(task);
        expect(state.task[0]).toMatchObject({
          assignee_id: task.assigneeId,
          location_id: task.locationId,
          responsible_division_id: task.responsibleDivisionId,
          source_request_id: task.sourceRequestId,
          due_at: new Date(task.dueAt!),
          created_at: new Date(task.createdAt),
          updated_at: new Date(closed.updatedAt),
          blocked_review_at: null,
        });
        for (const key of displayKeys) expect(state.task[0]?.payload).not.toHaveProperty(key);
        expect(state.audit).toHaveLength(1);
        expect(state.audit[0]).toMatchObject({
          action: "task.admin_closed",
          metadata: {
            previousStatus: status,
            assigneeId: task.assigneeId,
            dueAt: task.dueAt,
            closureReason: closed.closureReason,
            closedAt: closed.closedAt,
            sourceRequestId: request.id,
          },
        });
        expect(state.inbox).toHaveLength(1);
        expect(state.inbox[0]).toMatchObject({
          notification_type: "TASK_ADMIN_CLOSED",
          payload: { readAtByUserId: { [manager.userId]: closed.closedAt } },
        });
        expect(state.outbox).toHaveLength(1);
        expect(state.outbox[0]).toMatchObject({
          event_type: "task.admin_closed",
          payload: {
            assigneeId: task.assigneeId,
            closedAt: closed.closedAt,
            taskUpdatedAt: closed.updatedAt,
          },
        });
        await expect(
          serviceFor().adminCloseTask(task.id, { closureReason: "Duplicat" }, manager),
        ).rejects.toThrow();
        expect(await snapshot(task)).toEqual(state);
      },
    );

    it.each(["ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "ADMIN_CLOSED", "UNKNOWN"])(
      "authoritatively rejects %s even with the exact current timestamp",
      async (status) => {
        const { task, manager } = await fixture(status as TaskDto["status"]);
        const before = await snapshot(task);
        await expect(
          repository.adminCloseTask({
            // Persistence fixture: authorization is exercised by the service integration suites.
            authorizeTaskWrite: () => undefined,
            actorId: manager.userId,
            taskId: task.id,
            closureReason: "Nepermis.",
            expectedTaskUpdatedAt: task.updatedAt,
          }),
        ).rejects.toBeInstanceOf(TaskAdminClosureConflictError);
        expect(await snapshot(task)).toEqual(before);
      },
    );

    it.each(["audit_events", "manager_notifications", "outbox_events"])(
      "rolls back the entire ASSIGNED close after an injected %s write failure",
      async (table) => {
        const { task, manager } = await fixture();
        const before = await snapshot(task);
        const failing = interceptedRepository(async (_transaction, text) => {
          if (text.includes(`INSERT INTO ${table}`)) throw new Error(`injected_${table}`);
        }, true);
        await expect(
          serviceFor(failing).adminCloseTask(task.id, { closureReason: "Rollback." }, manager),
        ).rejects.toThrow(`injected_${table}`);
        expect(await snapshot(task)).toEqual(before);
      },
    );

    it("enforces the SQL status predicate even after the locked precheck passed", async () => {
      const { task, manager } = await fixture();
      const before = await snapshot(task);
      const raced = interceptedRepository(async (transaction, text) => {
        if (text.includes("UPDATE tasks SET payload")) {
          await transaction.query(
            "UPDATE tasks SET payload = jsonb_set(payload, '{status}', '\"IN_PROGRESS\"') WHERE id = $1",
            [task.id],
          );
        }
      });
      await expect(
        serviceFor(raced).adminCloseTask(task.id, { closureReason: "Stale." }, manager),
      ).rejects.toThrow("Taskul a fost modificat");
      expect(await snapshot(task)).toEqual(before);
    });

    it.each(["ACKNOWLEDGE", "MARK_SEEN"] as const)(
      "rejects stale %s after ASSIGNED admin-close commits first",
      async (action) => {
        const { task, manager } = await fixture();
        const lifecycleRepository = new WorkRequestsRepository(database);
        const write = lifecycleRepository.updateTask.bind(lifecycleRepository);
        let signalPaused!: () => void;
        let resumeWrite!: () => void;
        const paused = new Promise<void>((resolve) => {
          signalPaused = resolve;
        });
        const resume = new Promise<void>((resolve) => {
          resumeWrite = resolve;
        });
        const pause = vi
          .spyOn(lifecycleRepository, "updateTask")
          .mockImplementationOnce(async (...args) => {
            // Pause only scheduling: the original production repository executes the SQL.
            signalPaused();
            await resume;
            return write(...args);
          });
        const outcome = serviceFor(lifecycleRepository)
          .transitionTask(
            task.id,
            { action },
            {
              userId: task.assigneeId,
              displayName: task.assigneeName,
              locationIds: [task.locationId],
              roles: ["TECHNICAL"],
            },
          )
          .then(
            (result) => result,
            (error: unknown) => error,
          );
        try {
          await Promise.race([
            paused,
            outcome.then(() => {
              throw new Error("Lifecycle did not reach persistence.");
            }),
          ]);
          expect(await repository.findTaskById(task.id)).toMatchObject({ status: "ASSIGNED" });
          const closed = await serviceFor().adminCloseTask(
            task.id,
            { closureReason: "Admin-close wins." },
            manager,
          );
          const committed = await snapshot(task);
          expect(committed.task[0]?.payload).toMatchObject({
            status: "ADMIN_CLOSED",
            closedAt: closed.closedAt,
            closedById: manager.userId,
            closureReason: "Admin-close wins.",
          });
          expect(committed.request[0]?.payload).toMatchObject({ status: "CLOSED" });
          expect(committed.audit).toHaveLength(1);
          expect(committed.inbox).toHaveLength(1);
          expect(committed.outbox).toHaveLength(1);
          resumeWrite();
          expect.soft(await outcome).toMatchObject({
            status: 409,
            response: { error: "task_state_changed" },
          });
          // Exact stored-state equality includes timestamps, closure metadata and all events.
          expect(await snapshot(task)).toEqual(committed);
        } finally {
          resumeWrite();
          await outcome;
          pause.mockRestore();
        }
      },
    );

    it("waits for a concurrent writer and rejects stale ASSIGNED when current status becomes IN_PROGRESS", async () => {
      const { task, manager } = await fixture();
      let signalWritten!: () => void;
      let releaseWriter!: () => void;
      const written = new Promise<void>((resolve) => {
        signalWritten = resolve;
      });
      const release = new Promise<void>((resolve) => {
        releaseWriter = resolve;
      });
      const writer = database.transaction(async (transaction) => {
        // Keep updated_at unchanged to prove status authority rather than only version mismatch.
        await transaction.query(
          "UPDATE tasks SET payload = jsonb_set(payload, '{status}', '\"IN_PROGRESS\"') WHERE id = $1",
          [task.id],
        );
        signalWritten();
        await release;
      });
      let closeOutcome: Promise<unknown> | undefined;
      try {
        await Promise.race([written, writer]);
        // Service sees the committed ASSIGNED version, then its repository waits on FOR UPDATE.
        closeOutcome = serviceFor()
          .adminCloseTask(task.id, { closureReason: "Stale concurrent." }, manager)
          .then(
            () => "unexpected_success",
            (error: unknown) => error,
          );
        await vi.waitFor(
          async () => {
            const waits = await database.query<{ waiting: boolean }>(`SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
              AND cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%FROM tasks WHERE id = $1 FOR UPDATE%'
          ) AS waiting`);
            expect(waits.rows[0]?.waiting).toBe(true);
          },
          { timeout: 5_000, interval: 20 },
        );
      } finally {
        releaseWriter();
        await writer;
        await closeOutcome;
      }
      expect(await closeOutcome).toMatchObject({ status: 409 });
      const after = await snapshot(task);
      expect(after.task[0]?.payload).toMatchObject({
        status: "IN_PROGRESS",
        updatedAt: task.updatedAt,
      });
      expect(after.request[0]?.payload).toMatchObject({ status: "ASSIGNED" });
      expect(after.audit).toHaveLength(0);
      expect(after.inbox).toHaveLength(0);
      expect(after.outbox).toHaveLength(0);
    });
  });
});
