import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthPrincipal, CreateWorkRequestInput, CreateWorkRequestResultDto, RoleCode } from "@barrels/contracts";
import { Module, type INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AuditService, OutboxService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { applySchemaMigrationV24 } from "../database/schema-v24";
import { HealthController } from "../health.controller";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_mgr",
  sourceConnectionString: process.env.BH_MANAGER_SLICE1_POSTGRES_URL,
});

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe.skipIf(!harness.target.allowed)("direct assignment on isolated LEGACY v24", () => {
  let target: CreatedPostgresTestDatabase;
  let database: DatabaseService;
  let repository: WorkRequestsRepository;
  let service: WorkRequestsService;
  let audit: AuditService;
  let app: INestApplication;
  let api: string;
  // Token verification returns the originally issued synthetic identity. The real
  // guard, controller and command must still enforce the PostgreSQL access state.
  const sessions = new Map<string, AuthPrincipal>();

  beforeAll(async () => {
    vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "true");
    await harness.ensureDisposableClusterRoles();
    target = await harness.createDatabase("bh103_mgr_authority");
    const config = { DATA_STORE: "postgres", DATABASE_URL: target.connectionString };
    database = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "apply" }));
    await database.onModuleInit();
    await database.transaction(tx => applySchemaMigrationV24({
      query: tx.query.bind(tx),
      exec: async sql => { await tx.query(sql); },
    }, true));
    await database.onApplicationShutdown();
    database = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "verify" }));
    await database.onModuleInit();
    audit = new AuditService(database);
    repository = new WorkRequestsRepository(database);
    service = new WorkRequestsService(
      audit, new AuthorizationService(), new OrganizationService(database, new AdminOrganizationRepository(database)),
      new OutboxService(database), repository, new IdentityService(new ConfigService({ NODE_ENV: "test" }), database),
      undefined, new AdminTaskResponsibleDivisionRepository(database, repository), new AssignmentEligibilityRepository(database),
    );

    Reflect.defineMetadata("design:paramtypes", [WorkRequestsService], WorkRequestsController);
    Reflect.defineMetadata("design:paramtypes", [DatabaseService], HealthController);
    Reflect.defineMetadata("design:paramtypes", [AuthService], JwtAuthGuard);
    class FixtureModule {}
    Module({
      controllers: [WorkRequestsController, HealthController],
      providers: [
        { provide: WorkRequestsService, useValue: service },
        { provide: DatabaseService, useValue: { readiness: () => database.readiness(), enabled: true, supportsAttachmentDocuments: true } },
        { provide: AuthService, useValue: { verify: async (token: string) => sessions.get(token) ?? null } },
      ],
    })(FixtureModule);
    app = await NestFactory.create(FixtureModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
    api = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    if (target) await harness.closeAndDrop(target, [database]);
    vi.unstubAllEnvs();
  }, 30_000);
  afterEach(() => {
    vi.restoreAllMocks();
    sessions.clear();
  });

  async function catalogEntry(table: "locations" | "divisions", name: string) {
    const id = randomUUID();
    await database.query(`INSERT INTO ${table}(id,code,name) VALUES($1,$2,$3)`,
      [id, `M_${id.replaceAll("-", "").toUpperCase()}`, name]);
    return id;
  }

  async function user(roles: RoleCode[], locationIds: string[], displayName: string): Promise<AuthPrincipal> {
    const userId = randomUUID();
    await database.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES($1,$2,$3,'synthetic-only',true,$4::jsonb,$5::jsonb,now(),now())`,
      [userId, displayName, `mgr.${userId}`, JSON.stringify(roles), JSON.stringify(locationIds)]);
    const principal = { userId, displayName, roles, locationIds };
    sessions.set(userId, principal);
    return principal;
  }

  async function member(person: AuthPrincipal, location: string, division: string) {
    return database.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [randomUUID(), person.userId, location, division]);
  }

  async function scope(person: AuthPrincipal, location: string, division: string | null) {
    const id = randomUUID();
    await database.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [id, person.userId, location, division]);
    return id;
  }

  async function fixture(roles: RoleCode[] = ["DIVISION_MANAGER"]) {
    const a = await catalogEntry("locations", "A");
    const b = await catalogEntry("locations", "Birou Financiar Contabil");
    const c = await catalogEntry("locations", "C");
    const finance = await catalogEntry("divisions", "Financiar Contabil");
    const technical = await catalogEntry("divisions", "Tehnic");
    for (const location of [a, b, c]) {
      for (const division of [finance, technical]) {
        await database.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)",
          [randomUUID(), location, division]);
      }
    }
    const actor = await user(roles, [a, b, c], "Manager sintetic");
    const staff = await user(["STAFF"], [a, b, c], "Executant sintetic");
    for (const location of [a, b, c]) {
      await member(staff, location, finance);
      await member(staff, location, technical);
    }
    return { a, b, c, finance, technical, actor, staff };
  }

  const report = (locationId: string): CreateWorkRequestInput => ({
    kind: "PROBLEM_REPORT", submissionMode: "REPORT", locationId,
    title: "Problemă sintetică", description: "Date de laborator",
  });

  const direct = (locationId: string, responsibleDivisionId: string, executor: AuthPrincipal): CreateWorkRequestInput => ({
    ...report(locationId), submissionMode: "ASSIGN_DIRECTLY", responsibleDivisionId,
    assigneeId: executor.userId, dueAt: new Date(Date.now() + 86_400_000).toISOString(),
  });

  const post = (principal: AuthPrincipal, input: CreateWorkRequestInput, key: string, url = `${api}/requests`) =>
    fetch(url, { method: "POST", headers: {
      "Content-Type": "application/json", Authorization: `Bearer ${principal.userId}`, "Idempotency-Key": key,
    }, body: JSON.stringify(input) });

  it("uses the v24 ledger in verify mode and advertises the independent form capability", async () => {
    expect(await database.schemaState()).toMatchObject({ origin: "LEGACY", version: 24 });
    const versions = await database.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version");
    expect(versions.rows.map(row => row.version)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(await (await fetch(`${api}/health/ready`)).json()).toMatchObject({
      status: "ready", protocols: { problemAssignment: "scoped-report-assignment-v1", attachmentDocuments: "pdf-v24" },
    });
  });

  it("combines complete grants across A, B and C without granting Tehnic in A", async () => {
    const f = await fixture(["DIVISION_MANAGER", "LOCATION_MANAGER"]);
    const financeA = await scope(f.actor, f.a, f.finance);
    await scope(f.actor, f.b, f.finance);
    await scope(f.actor, f.c, f.finance);
    const wideB = await scope(f.actor, f.b, null);
    expect(await service.problemAssignmentOptions(f.a, f.actor)).toMatchObject({
      mode: "DIRECT_OPTIONAL", divisions: [{ divisionId: f.finance }],
    });
    const roster = await fetch(`${api}/requests/problem-assignment/assignees?locationId=${f.a}&responsibleDivisionId=${f.technical}`, {
      headers: { Authorization: `Bearer ${f.actor.userId}` },
    });
    expect(roster.status).toBe(403);
    const forbiddenKey = randomUUID();
    expect((await post(f.actor, direct(f.a, f.technical, f.staff), forbiddenKey)).status).toBe(403);
    expect(await repository.findByIdempotency(f.actor.userId, forbiddenKey)).toBeUndefined();
    expect(await service.problemAssignmentOptions(f.b, f.actor)).toMatchObject({
      mode: "DIRECT_REQUIRED", divisions: [{ divisionId: f.finance }, { divisionId: f.technical }],
    });
    for (const [location, division] of [[f.a, f.finance], [f.b, f.finance], [f.b, f.technical], [f.c, f.finance]] as const) {
      const result = await service.create(direct(location, division, f.staff), randomUUID(), f.actor);
      expect(await repository.findTaskById(result.initialAssignedTaskId!)).toMatchObject({
        sourceRequestId: result.id, locationId: location, responsibleDivisionId: division, assigneeId: f.staff.userId,
      });
    }
    await database.query("UPDATE user_management_scopes SET active=false WHERE id=ANY($1::uuid[])", [[financeA, wideB]]);
    expect((await service.problemAssignmentOptions(f.a, f.actor)).mode).toBe("REPORT_ONLY");
    expect(await service.problemAssignmentOptions(f.b, f.actor)).toMatchObject({
      mode: "DIRECT_OPTIONAL", divisions: [{ divisionId: f.finance }],
    });
    expect(await service.problemAssignmentOptions(f.c, f.actor)).toMatchObject({ mode: "DIRECT_OPTIONAL" });
    await scope(f.actor, f.c, f.technical);
    expect((await service.problemAssignmentOptions(f.c, f.actor)).divisions.map(item => item.divisionId))
      .toEqual([f.finance, f.technical]);
  });

  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)(
    "%s must assign while candidates exist and can report after verified exhaustion", async role => {
      const f = await fixture([role]);
      if (role === "LOCATION_MANAGER") await scope(f.actor, f.a, null);
      expect((await service.problemAssignmentOptions(f.a, f.actor)).mode).toBe("DIRECT_REQUIRED");
      const key = randomUUID();
      await expect(service.create(report(f.a), key, f.actor))
        .rejects.toMatchObject({ status: 409, response: { error: "request_direct_assignment_required" } });
      await expect(service.create({ ...report(f.a), submissionMode: undefined }, key, f.actor)).rejects.toMatchObject({ status: 400 });
      expect(await repository.findByIdempotency(f.actor.userId, key)).toBeUndefined();
      const legacy = await service.create({ ...direct(f.a, f.finance, f.staff), submissionMode: undefined }, randomUUID(), f.actor);
      expect(legacy).toMatchObject({ status: "ASSIGNED", assignedTaskId: expect.any(String) });
      expect(legacy).not.toHaveProperty("initialAssignedTaskId");
      await database.query("UPDATE user_location_divisions SET active=false WHERE user_id=$1 AND location_id=$2", [f.staff.userId, f.a]);
      expect(await service.problemAssignmentOptions(f.a, f.actor)).toEqual({ mode: "NO_ELIGIBLE_ASSIGNEES", divisions: [] });
      const fallback = await service.create(report(f.a), key, f.actor);
      expect(fallback).toMatchObject({ status: "AWAITING_TRIAGE" });
      expect((await database.query("SELECT id FROM tasks WHERE source_request_id=$1", [fallback.id])).rowCount).toBe(0);
      await database.query("UPDATE user_location_divisions SET active=true WHERE user_id=$1 AND location_id=$2", [f.staff.userId, f.a]);
      const staleFallbackKey = randomUUID();
      await expect(service.create(report(f.a), staleFallbackKey, f.actor))
        .rejects.toMatchObject({ status: 409, response: { error: "request_direct_assignment_required" } });
      expect(await repository.findByIdempotency(f.actor.userId, staleFallbackKey)).toBeUndefined();
    },
  );

  it("keeps ordinary reporting and recommendation independent of direct authority and leaves Inbox and approvals scoped", async () => {
    const f = await fixture();
    await scope(f.actor, f.a, f.finance);
    expect((await service.problemAssignmentOptions(f.staff.locationIds[0]!, f.staff)).mode).toBe("REPORT_ONLY");
    const staffReport = await service.create(report(f.a), randomUUID(), f.staff);
    const optionalReport = await service.create({ ...report(f.a), recommendedAssigneeId: f.staff.userId }, randomUUID(), f.actor);
    expect(staffReport.status).toBe("AWAITING_TRIAGE");
    expect(optionalReport.status).toBe("AWAITING_ASSIGNMENT_APPROVAL");
    expect(optionalReport).not.toHaveProperty("responsibleDivisionId");
    expect(await service.problemAssignmentOptions(f.b, f.actor)).toEqual({ mode: "REPORT_ONLY", divisions: [] });
    expect((await service.listInbox(f.actor)).map(row => row.id)).not.toContain(staffReport.id);
    await expect(service.assignDirectly(staffReport.id, direct(f.a, f.finance, f.staff), f.actor)).rejects.toMatchObject({ status: 403 });
    await expect(service.create({ ...report(f.a), kind: "APPROVAL_REQUEST", requestedDecision: "Synthetic" },
      randomUUID(), f.actor)).rejects.toMatchObject({ status: 400 });
    const approval = await service.create({ ...report(f.a), kind: "APPROVAL_REQUEST", submissionMode: undefined,
      requestedDecision: "Aprobare sintetică" }, randomUUID(), f.staff);
    await expect(service.takeForReview(approval.id, f.actor)).rejects.toMatchObject({ status: 403 });
    for (const role of ["STAFF", "DEPARTMENT_MANAGER", "TECHNICAL", "ACCOUNTING", "MARKETING", "CASHIER", "WAREHOUSE_STAFF", "EXTERNAL_PARTNER"] as const) {
      const unscoped = await user([role], [f.a], "Cont fără autoritate");
      expect((await service.problemAssignmentOptions(f.a, unscoped)).mode).toBe("REPORT_ONLY");
      await expect(service.create(direct(f.a, f.finance, f.staff), randomUUID(), unscoped)).rejects.toMatchObject({ status: 403 });
    }
    const executiveWithoutAccess = await user(["EXECUTIVE_MANAGER"], [], "Executive fără acces");
    await expect(service.problemAssignmentOptions(f.a, executiveWithoutAccess)).rejects.toMatchObject({ status: 403 });
    const wrongScope = await user(["LOCATION_MANAGER"], [f.a], "Manager fără scope integral");
    await scope(wrongScope, f.a, f.finance);
    expect((await service.problemAssignmentOptions(f.a, wrongScope)).mode).toBe("REPORT_ONLY");
    expect((await service.problemAssignmentOptions(f.a, f.actor)).mode).toBe("DIRECT_OPTIONAL");
    await member(f.actor, f.a, f.finance);
    expect((await service.create(direct(f.a, f.finance, f.actor), randomUUID(), f.actor)).status).toBe("ASSIGNED");
  });

  it.each([
    ["ASSIGN_DIRECTLY", "ASSIGN_DIRECTLY"],
    ["REPORT", "REPORT"],
    ["ASSIGN_DIRECTLY", "REPORT"],
    ["REPORT", "ASSIGN_DIRECTLY"],
  ] as const)("persists distinct consecutive %s and %s commands from the same HTTP identity", async (first, second) => {
    const f = await fixture();
    await scope(f.actor, f.a, f.finance);
    const requestIds: string[] = [];
    for (const [index, mode] of [first, second].entries()) {
      const input = {
        ...(mode === "ASSIGN_DIRECTLY" ? direct(f.a, f.finance, f.staff) : report(f.a)),
        title: `Problemă consecutivă ${index + 1}`,
      };
      const key = randomUUID();
      const response = await post(f.actor, input, key);
      expect(response.status).toBe(201);
      const created = await response.json() as CreateWorkRequestResultDto;
      requestIds.push(created.id);
      expect(await repository.findByIdempotency(f.actor.userId, key)).toMatchObject({
        id: created.id, title: input.title, reporterId: f.actor.userId,
        status: mode === "ASSIGN_DIRECTLY" ? "ASSIGNED" : "AWAITING_TRIAGE",
      });
      const tasks = await database.query("SELECT id FROM tasks WHERE source_request_id=$1", [created.id]);
      expect(tasks.rows).toEqual(mode === "ASSIGN_DIRECTLY" ? [{ id: created.initialAssignedTaskId }] : []);
    }
    expect(new Set(requestIds).size).toBe(2);
  });

  it.each(["scope", "role", "location access", "location", "division", "association", "membership", "inactive executor", "external executor", "executor location"] as const)(
    "revalidates %s after issuing options and before the write commits", async change => {
      const f = await fixture();
      const scopeId = await scope(f.actor, f.a, f.finance);
      expect((await service.problemAssignmentAssignees(f.a, f.finance, f.actor)).map(row => row.userId)).toEqual([f.staff.userId]);
      const changes = {
        scope: ["UPDATE user_management_scopes SET active=false WHERE id=$1", [scopeId]],
        role: ["UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.actor.userId]],
        "location access": ["UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]],
        location: ["UPDATE locations SET active=false WHERE id=$1", [f.a]],
        division: ["UPDATE divisions SET active=false WHERE id=$1", [f.finance]],
        association: ["UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2", [f.a, f.finance]],
        membership: ["UPDATE user_location_divisions SET active=false WHERE user_id=$1 AND division_id=$2", [f.staff.userId, f.finance]],
        "inactive executor": ["UPDATE users SET active=false WHERE id=$1", [f.staff.userId]],
        "external executor": ["UPDATE users SET roles='[\"STAFF\",\"EXTERNAL_PARTNER\"]' WHERE id=$1", [f.staff.userId]],
        "executor location": ["UPDATE users SET location_ids='[]' WHERE id=$1", [f.staff.userId]],
      } as const;
      const beforeLock = barrier();
      const continueWrite = barrier();
      const lock = repository.lockIndependentAssignmentContext.bind(repository);
      vi.spyOn(repository, "lockIndependentAssignmentContext").mockImplementationOnce(async (...args) => {
        beforeLock.release();
        await continueWrite.promise;
        return lock(...args);
      });
      const key = randomUUID();
      const write = post(f.actor, direct(f.a, f.finance, f.staff), key);
      await beforeLock.promise;
      try {
        const [sql, args] = changes[change];
        await database.query(sql, args);
      } finally { continueWrite.release(); }
      expect([403, 409]).toContain((await write).status);
      expect(await repository.findByIdempotency(f.actor.userId, key)).toBeUndefined();
    },
  );

  it("reconciles an HTTP response lost after commit, even after legitimate Task changes", async () => {
    const f = await fixture();
    await scope(f.actor, f.a, f.finance);
    const input = direct(f.a, f.finance, f.staff), key = randomUUID();
    const bridge = createServer((_request, reply) => {
      void post(f.actor, input, key).then(async response => {
        await response.arrayBuffer();
        reply.destroy(response.ok ? undefined : new Error("Initial assignment failed"));
      }, error => reply.destroy(error));
    });
    await new Promise<void>(resolve => bridge.listen(0, "127.0.0.1", resolve));
    try {
      await expect(post(f.actor, input, key, `http://127.0.0.1:${(bridge.address() as AddressInfo).port}`))
        .rejects.toThrow();
    } finally { await new Promise<void>((resolve, reject) => bridge.close(error => error ? reject(error) : resolve())); }

    const readback = await repository.findByIdempotency(f.actor.userId, key);
    expect(readback?.status).toBe("ASSIGNED");
    const taskId = readback!.assignedTaskId!;
    const original = await repository.findTaskById(taskId);
    expect(original).toMatchObject({ id: taskId, sourceRequestId: readback!.id,
      assigneeId: f.staff.userId, locationId: f.a, responsibleDivisionId: f.finance, dueAt: input.dueAt });
    const counts = (await database.query(`SELECT
      (SELECT count(*)::int FROM tasks WHERE source_request_id=$1) AS tasks,
      (SELECT count(*)::int FROM task_assignment_cycles WHERE task_id=$2 AND provenance='NATIVE' AND assigning_actor_id=$3) AS cycles,
      (SELECT count(*)::int FROM audit_events WHERE resource_id=$1 AND action='request.created') AS creation_audit,
      (SELECT count(*)::int FROM audit_events WHERE resource_id=$2 AND action='task.assigned') AS assignment_audit,
      (SELECT count(*)::int FROM outbox_events WHERE aggregate_id=$1 AND event_type='request.created') AS creation_outbox,
      (SELECT count(*)::int FROM outbox_events WHERE aggregate_id=$2 AND event_type='task.assigned') AS assignment_outbox,
      (SELECT count(*)::int FROM outbox_events WHERE aggregate_id=$2 AND event_type='push.task.assignment_cycle') AS push_intents,
      (SELECT count(*)::int FROM manager_notifications WHERE task_id=$2 AND notification_type='TASK_ASSIGNED') AS inbox`,
      [readback!.id, taskId, f.actor.userId])).rows[0];
    expect(counts).toEqual({ tasks: 1, cycles: 1, creation_audit: 1, assignment_audit: 1,
      creation_outbox: 1, assignment_outbox: 1, push_intents: 1, inbox: 1 });

    const executive = await user(["EXECUTIVE_MANAGER"], [f.a], "Executive sintetic");
    const replacement = await user(["TECHNICAL"], [f.a], "Executant nou");
    await member(replacement, f.a, f.finance);
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();
    await service.reassignTask(taskId, { operationId: randomUUID(), assigneeId: replacement.userId, dueAt: newDueAt }, executive);
    await new AdminTaskResponsibleDivisionService(audit, new AuthorizationService(),
      new AdminTaskResponsibleDivisionRepository(database, repository))
      .classify(taskId, { responsibleDivisionId: f.technical }, executive);
    expect(await repository.findTaskById(taskId)).toMatchObject({
      assigneeId: replacement.userId, dueAt: newDueAt, responsibleDivisionId: f.technical,
    });
    const replay = await post(f.actor, input, key);
    expect(replay.status).toBe(201);
    expect(await replay.json()).toMatchObject({ id: readback!.id, initialAssignedTaskId: taskId });
    expect((await post(f.actor, { ...input, dueAt: newDueAt }, key)).status).toBe(409);
    expect((await post(f.actor, report(f.a), key)).status).toBe(409);
    await database.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    expect((await post(f.actor, input, key)).status).toBe(403);
    expect((await database.query("SELECT id FROM tasks WHERE source_request_id=$1", [readback!.id])).rowCount).toBe(1);
  });

  it("commits once for simultaneous requests and rolls back a late outbox failure", async () => {
    const f = await fixture();
    await scope(f.actor, f.a, f.finance);
    const input = direct(f.a, f.finance, f.staff), key = randomUUID();
    const snapshot = () => database.query(`SELECT
      (SELECT count(*)::int FROM work_requests) AS requests, (SELECT count(*)::int FROM tasks) AS tasks,
      (SELECT count(*)::int FROM task_assignment_cycles) AS cycles, (SELECT count(*)::int FROM audit_events) AS audit,
      (SELECT count(*)::int FROM outbox_events) AS outbox, (SELECT count(*)::int FROM manager_notifications) AS inbox`);
    const before = (await snapshot()).rows[0]!;
    await database.query(`CREATE FUNCTION mgr_test_outbox_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.event_type='task.assigned' THEN RAISE EXCEPTION 'synthetic assignment rollback'; END IF; RETURN NEW; END $$`);
    await database.query("CREATE TRIGGER mgr_test_outbox_fail BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION mgr_test_outbox_fail()");
    try {
      await expect(service.create(input, key, f.actor)).rejects.toThrow("synthetic assignment rollback");
      expect((await snapshot()).rows[0]).toEqual(before);
    } finally {
      await database.query("DROP TRIGGER mgr_test_outbox_fail ON outbox_events");
      await database.query("DROP FUNCTION mgr_test_outbox_fail()");
    }
    const [firstResponse, secondResponse] = await Promise.all([post(f.actor, input, key), post(f.actor, input, key)]);
    expect([firstResponse.status, secondResponse.status]).toEqual([201, 201]);
    const first = await firstResponse.json() as CreateWorkRequestResultDto;
    const second = await secondResponse.json() as CreateWorkRequestResultDto;
    expect(second).toEqual(first);
    expect((await database.query("SELECT id FROM tasks WHERE source_request_id=$1", [first.id])).rows)
      .toEqual([{ id: first.initialAssignedTaskId }]);
    expect((await snapshot()).rows[0]).toEqual({
      requests: before.requests + 1,
      tasks: before.tasks + 1,
      cycles: before.cycles + 1,
      audit: before.audit + 2,
      outbox: before.outbox + 3,
      inbox: before.inbox + 1,
    });
  });
});
