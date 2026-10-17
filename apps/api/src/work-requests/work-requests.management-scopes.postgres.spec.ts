import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_scopewrite",
  sourceConnectionString: process.env.BH103_V15_POSTGRES_URL });
const actions = ["reassign", "admin-close", "resume-plan", "blockage-review", "blocked-clarification"] as const;
type Action = typeof actions[number];
const denied = { status: 403, response: { error: "management_scope_forbidden", message: "Nu ai autoritate managerială pentru acest task." } };
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

describe.skipIf(!harness.target.allowed)("Phase 3A Management Scope Task writes — real PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let database: DatabaseService;
  let repository: WorkRequestsRepository;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_scopewrite_policy");
    database = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await database.onModuleInit();
    repository = new WorkRequestsRepository(database);
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [database]); });

  function serviceFor(currentRepository = repository) {
    return new WorkRequestsService(new AuditService(database), new AuthorizationService(), new OrganizationService(),
      new OutboxService(database), currentRepository, new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
      undefined, new AdminTaskResponsibleDivisionRepository(database, currentRepository), new AssignmentEligibilityRepository(database));
  }

  async function fixture(action: Action, options: { location?: "BP" | "RN" | "CP"; roles?: RoleCode[] } = {}) {
    // Every test owns synthetic parents; inactive-parent tests cannot contaminate another case.
    const locations = { BP: randomUUID(), RN: randomUUID(), CP: randomUUID() };
    const divisions = { FOOD: randomUUID(), TECHNICAL: randomUUID() };
    for (const [code, id] of Object.entries(locations)) {
      await database.query("INSERT INTO locations (id, code, name) VALUES ($1, $2, $3)", [id, `${code}_${id.replaceAll("-", "").toUpperCase()}`, code]);
    }
    for (const [code, id] of Object.entries(divisions)) {
      await database.query("INSERT INTO divisions (id, code, name) VALUES ($1, $2, $3)", [id, `${code}_${id.replaceAll("-", "").toUpperCase()}`, code]);
      for (const location of Object.values(locations)) {
        await database.query("INSERT INTO location_divisions (id, location_id, division_id) VALUES ($1, $2, $3)", [randomUUID(), location, id]);
      }
    }
    const actor: AuthPrincipal = { userId: randomUUID(), displayName: "Synthetic manager", locationIds: Object.values(locations), roles: options.roles ?? ["DIVISION_MANAGER"] };
    const assigneeId = randomUUID();
    for (const [id, roles] of [[actor.userId, actor.roles], [assigneeId, ["TECHNICAL"]]] as const) {
      await database.query(`INSERT INTO users (id, display_name, employee_code, secret_hash, active, roles, location_ids, created_at, updated_at)
        VALUES ($1, 'Synthetic user', $2, 'test:test', true, $3::jsonb, $4::jsonb, now(), now())`,
      [id, `scopewrite.${id}`, JSON.stringify(roles), JSON.stringify(actor.locationIds)]);
    }
    const locationId = locations[options.location ?? "BP"];
    // Assignee membership is a separate existing eligibility policy, not manager authority.
    await database.query("INSERT INTO user_location_divisions (id, user_id, location_id, division_id) VALUES ($1, $2, $3, $4)",
      [randomUUID(), assigneeId, locationId, divisions.FOOD]);
    const createdAt = new Date(Date.now() - 60_000).toISOString();
    const dueAt = new Date(Date.now() + 86_400_000).toISOString();
    const status = action === "blockage-review" || action === "blocked-clarification" ? "BLOCKED" : action === "resume-plan" ? "IN_PROGRESS" : "ASSIGNED";
    const taskId = randomUUID();
    const request: WorkRequestDto = { id: randomUUID(), assignedTaskId: taskId, code: `BH-${taskId}`, title: "Synthetic request", description: "Local test only",
      kind: "PROBLEM_REPORT", locationId, reporterId: actor.userId, createdAt, updatedAt: createdAt,
      status: status === "BLOCKED" ? "WAITING" : status === "IN_PROGRESS" ? "IN_PROGRESS" : "ASSIGNED" };
    const task: TaskDto = { id: taskId, code: `BT-${taskId}`, title: "Synthetic task", description: "Local test only", status,
      assigneeId, assigneeName: "Synthetic user", locationId, responsibleDivisionId: divisions.FOOD,
      sourceRequestId: request.id, sourceRequestCode: request.code, createdAt, updatedAt: createdAt, dueAt, blockedReviewAt: null,
      ...(status === "BLOCKED" ? { blockedAt: createdAt, blockReason: "Synthetic blockage" } : {}) };
    await repository.save(request, randomUUID());
    const saved = await repository.saveTask(task);
    const notificationId = randomUUID();
    if (action === "resume-plan") {
      await repository.saveManagerNotification({ id: notificationId, type: "TASK_RESUMED", taskId, taskCode: task.code, locationId,
        requestId: request.id, requestCode: request.code, title: task.title, message: "Synthetic resume", createdAt, dueAt,
        assigneeName: task.assigneeName, readAtByUserId: {}, resumePlanSnapshot: { assigneeId, taskUpdatedAt: saved.updatedAt } });
    }
    return { actor, task: saved, request, locations, divisions, notificationId };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;

  async function scope(current: Fixture, division: string | null = current.divisions.FOOD, location = current.task.locationId, active = true) {
    const id = randomUUID();
    await database.query("INSERT INTO user_management_scopes (id, user_id, location_id, division_id, active) VALUES ($1, $2, $3, $4, $5)",
      [id, current.actor.userId, location, division, active]);
    return id;
  }
  function perform(action: Action, current: Fixture, service = serviceFor()) {
    const task = current.task;
    switch (action) {
      case "reassign": return service.reassignTask(task.id, { operationId: randomUUID(), assigneeId: task.assigneeId, dueAt: task.dueAt }, current.actor);
      case "admin-close": return service.adminCloseTask(task.id, { closureReason: "Synthetic closure" }, current.actor);
      case "resume-plan": return service.decideTaskResumePlan(task.id, { assigneeId: task.assigneeId, dueAt: task.dueAt,
        expectedTaskUpdatedAt: task.updatedAt, resumeNotificationId: current.notificationId }, current.actor);
      case "blockage-review": return service.scheduleTaskBlockageReview(task.id, { reviewAt: task.dueAt,
        expectedTaskUpdatedAt: task.updatedAt, expectedBlockedAt: task.blockedAt, expectedBlockedReviewAt: task.blockedReviewAt }, current.actor);
      case "blocked-clarification": return service.clarifyBlockedTask(task.id, {
        action: "CONTINUE", clarification: "Continuă după clarificarea sintetică.",
        expectedTaskUpdatedAt: task.updatedAt, idempotencyKey: `scope-${task.id}`,
      }, current.actor);
    }
  }
  async function snapshot(task: TaskDto) {
    const taskRows = await database.query("SELECT * FROM tasks WHERE id = $1", [task.id]);
    const request = await database.query("SELECT * FROM work_requests WHERE id = $1", [task.sourceRequestId]);
    const audit = await database.query("SELECT * FROM audit_events WHERE resource_id = $1 ORDER BY id", [task.id]);
    const outbox = await database.query("SELECT * FROM outbox_events WHERE aggregate_id = $1 ORDER BY id", [task.id]);
    const notifications = await database.query("SELECT * FROM manager_notifications WHERE task_id = $1 ORDER BY id", [task.id]);
    return { task: taskRows.rows, request: request.rows, audit: audit.rows, outbox: outbox.rows, notifications: notifications.rows };
  }

  it.each(actions)("%s permits exact DM scope without actor membership", async (action) => {
    const current = await fixture(action);
    await scope(current);
    const actorMemberships = await database.query("SELECT id FROM user_location_divisions WHERE user_id = $1", [current.actor.userId]);
    expect(actorMemberships.rows).toHaveLength(0);
    await perform(action, current);
    const after = await snapshot(current.task);
    expect(after.audit).toHaveLength(1);
    expect(after.outbox).toHaveLength(1);
    expect(await repository.findTaskById(current.task.id)).toMatchObject({ responsibleDivisionId: current.divisions.FOOD,
      status: action === "admin-close" ? "ADMIN_CLOSED" : action === "blocked-clarification" ? "IN_PROGRESS" : current.task.status });
  });

  it.each(actions)("%s Executive succeeds without any scope (NULL retains existing rules)", async (action) => {
    const current = await fixture(action, { roles: ["EXECUTIVE_MANAGER"] });
    await database.query("UPDATE tasks SET responsible_division_id = NULL WHERE id = $1", [current.task.id]);
    if (action === "reassign") {
      const before = await snapshot(current.task);
      await expect(perform(action, current)).rejects.toMatchObject({ status: 409, response: { error: "task_responsible_division_required" } });
      expect(await snapshot(current.task)).toEqual(before);
      await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [current.task.id, current.divisions.FOOD]);
    }
    await perform(action, current);
    expect((await snapshot(current.task)).audit).toHaveLength(1);
  });

  it.each(actions)("%s refuses missing scope atomically", async (action) => {
    const current = await fixture(action);
    const before = await snapshot(current.task);
    await expect(perform(action, current)).rejects.toMatchObject(denied);
    expect(await snapshot(current.task)).toEqual(before);
  });

  it.each(actions)("%s refuses canonical NULL even with an active scope and classified payload", async (action) => {
    const current = await fixture(action);
    await scope(current);
    await database.query("UPDATE tasks SET responsible_division_id = NULL WHERE id = $1", [current.task.id]);
    const before = await snapshot(current.task);
    await expect(perform(action, current)).rejects.toMatchObject(denied);
    expect(await snapshot(current.task)).toEqual(before);
  });

  it("RN + FOOD works only with RN + FOOD scope", async () => {
    const current = await fixture("admin-close", { location: "RN" });
    await scope(current, current.divisions.FOOD, current.locations.BP);
    const before = await snapshot(current.task);
    await expect(perform("admin-close", current)).rejects.toMatchObject(denied);
    expect(await snapshot(current.task)).toEqual(before);
    await scope(current);
    await expect(perform("admin-close", current)).resolves.toMatchObject({ status: "ADMIN_CLOSED" });
  });

  it("mixed LM + DM may close a BLOCKED task only with the exact DM scope", async () => {
    const current = await fixture("blockage-review", { roles: ["LOCATION_MANAGER", "DIVISION_MANAGER"] });
    await scope(current, null);
    const before = await snapshot(current.task);
    await expect(perform("admin-close", current)).rejects.toMatchObject(denied);
    expect(await snapshot(current.task)).toEqual(before);
    await scope(current);
    await expect(perform("admin-close", current)).resolves.toMatchObject({ status: "ADMIN_CLOSED", closedById: current.actor.userId });
  });

  it.each([false, true])("scoped DM resume-plan assignee change preserves delivery (deadline change: %s)", async (changeDeadline) => {
    const current = await fixture("resume-plan");
    await scope(current);
    // Existing Resume Plan rules are deliberately unchanged: legacy assignability applies here.
    const replacement = randomUUID();
    await database.query(`INSERT INTO users (id, display_name, employee_code, secret_hash, active, roles, location_ids, created_at, updated_at)
      VALUES ($1, 'Synthetic replacement', $2, 'test:test', true, '["TECHNICAL"]'::jsonb, $3::jsonb, now(), now())`,
      [replacement, `scopewrite.${replacement}`, JSON.stringify([current.task.locationId])]);
    const dueAt = changeDeadline ? new Date(Date.now() + 172_800_000).toISOString() : current.task.dueAt;
    const result = await serviceFor().decideTaskResumePlan(current.task.id, { assigneeId: replacement, dueAt,
      expectedTaskUpdatedAt: current.task.updatedAt, resumeNotificationId: current.notificationId }, current.actor);
    expect(result.task).toMatchObject({ status: "ASSIGNED", assigneeId: replacement, dueAt, responsibleDivisionId: current.divisions.FOOD });
    const after = await snapshot(current.task);
    expect(after.audit).toHaveLength(1);
    expect(after.audit[0]).toMatchObject({ action: "task.resume_plan_decided" });
    expect(after.outbox).toHaveLength(1);
    expect(after.outbox[0]).toMatchObject({ event_type: "task.reassigned", payload: { newAssigneeId: replacement } });
  });

  it.each(["wrong division", "wrong location", "inactive scope", "inactive user", "inactive location", "inactive division",
    "inactive mapping", "legacy location removed", "database DM role removed", "membership only", "LM + DM location-wide only"] as const)(
    "effective scope rejects %s and preserves all mutation sinks", async (reason) => {
      const current = await fixture("admin-close", { roles: reason === "LM + DM location-wide only" ? ["LOCATION_MANAGER", "DIVISION_MANAGER"] : ["DIVISION_MANAGER"] });
      if (reason === "membership only") {
        await database.query("INSERT INTO user_location_divisions (id, user_id, location_id, division_id) VALUES ($1, $2, $3, $4)",
          [randomUUID(), current.actor.userId, current.task.locationId, current.divisions.FOOD]);
      } else {
        await scope(current, reason === "LM + DM location-wide only" ? null : reason === "wrong division" ? current.divisions.TECHNICAL : current.divisions.FOOD,
          reason === "wrong location" ? current.locations.CP : current.task.locationId, reason !== "inactive scope");
      }
      if (reason === "inactive user") await database.query("UPDATE users SET active = false WHERE id = $1", [current.actor.userId]);
      if (reason === "inactive location") await database.query("UPDATE locations SET active = false WHERE id = $1", [current.task.locationId]);
      if (reason === "inactive division") await database.query("UPDATE divisions SET active = false WHERE id = $1", [current.divisions.FOOD]);
      if (reason === "inactive mapping") await database.query("UPDATE location_divisions SET active = false WHERE location_id = $1 AND division_id = $2", [current.task.locationId, current.divisions.FOOD]);
      if (reason === "legacy location removed") await database.query("UPDATE users SET location_ids = '[]'::jsonb WHERE id = $1", [current.actor.userId]);
      if (reason === "database DM role removed") await database.query("UPDATE users SET roles = '[\"LOCATION_MANAGER\"]'::jsonb WHERE id = $1", [current.actor.userId]);
      const before = await snapshot(current.task);
      await expect(perform("admin-close", current)).rejects.toMatchObject(denied);
      expect(await snapshot(current.task)).toEqual(before);
    },
  );

  // Instrument only the transaction executor; real SQL, Task row locks and rollback are retained.
  function interceptedRepository(intercept: (text: string, values?: readonly unknown[]) => Promise<void>) {
    return new WorkRequestsRepository({ enabled: true, query: database.query.bind(database),
      transaction: <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) => database.transaction((transaction) => work({
        query: async <Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<QueryResult<Row>> => {
          await intercept(text, values);
          return transaction.query<Row>(text, values);
        },
      })),
    } as unknown as DatabaseService);
  }

  it.each(actions)("%s checks the post-lock canonical Division, not stale payload/pretransaction snapshot", async (action) => {
    const current = await fixture(action);
    await scope(current);
    const waiting = gate();
    const changed = gate();
    const checks: Array<readonly unknown[] | undefined> = [];
    const intercepted = interceptedRepository(async (text, values) => {
      if (text.includes("FROM tasks WHERE id = $1 FOR UPDATE")) { waiting.release(); await changed.promise; }
      if (text.includes("FROM user_management_scopes")) checks.push(values);
    });
    const result = perform(action, current, serviceFor(intercepted)).then(() => null, (error: unknown) => error);
    try {
      await Promise.race([waiting.promise, result.then(() => { throw new Error("Mutation finished without reaching the Task lock"); })]);
      // Same real classification semantics: canonical Division only, with no updated_at change.
      await database.query("UPDATE tasks SET responsible_division_id = $2 WHERE id = $1", [current.task.id, current.divisions.TECHNICAL]);
      const before = await snapshot(current.task);
      changed.release();
      expect(await result).toMatchObject(denied);
      expect(checks).toEqual([[current.actor.userId, current.task.locationId, current.divisions.TECHNICAL, JSON.stringify([current.task.locationId])]]);
      expect(await snapshot(current.task)).toEqual(before);
      expect((await repository.findTaskById(current.task.id))?.updatedAt).toBe(current.task.updatedAt);
    } finally { changed.release(); await result; }
  });

  it.each(actions)("%s refuses canonical lookup failure without exposing internals or writing", async (action) => {
    const current = await fixture(action);
    await scope(current);
    const intercepted = interceptedRepository(async (text) => {
      if (text.includes("FROM user_management_scopes")) throw new Error("SQL private/internal connection error");
    });
    const before = await snapshot(current.task);
    await expect(perform(action, current, serviceFor(intercepted))).rejects.toMatchObject(denied);
    expect(await snapshot(current.task)).toEqual(before);
  });

  it("DM self-reassignment still requires the separate assignee membership", async () => {
    const current = await fixture("reassign");
    await scope(current);
    const service = serviceFor();
    const input = { operationId: randomUUID(), assigneeId: current.actor.userId, dueAt: current.task.dueAt };
    const before = await snapshot(current.task);
    await expect(service.reassignTask(current.task.id, input, current.actor)).rejects.toMatchObject({ status: 409, response: { error: "assignee_not_eligible_for_division" } });
    expect(await snapshot(current.task)).toEqual(before);
    await database.query("INSERT INTO user_location_divisions (id, user_id, location_id, division_id) VALUES ($1, $2, $3, $4)",
      [randomUUID(), current.actor.userId, current.task.locationId, current.divisions.FOOD]);
    await expect(service.reassignTask(current.task.id, input, current.actor)).resolves.toMatchObject({ assigneeId: current.actor.userId });
  });
});
