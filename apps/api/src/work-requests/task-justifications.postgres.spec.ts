import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Pool, type QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsService } from "./work-requests.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { TaskJustificationsService } from "./task-justifications.service";
import { TaskJustificationRequestsRepository } from "./task-justification-requests.repository";
import { TaskJustificationsController, TaskJustificationNotificationsController } from "./task-justifications.controller";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_manual", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });

describe.skipIf(!harness.target.allowed)("manual justification on disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase, db: DatabaseService, repo: WorkRequestsRepository, service: TaskJustificationsService, pool: Pool;
  const scopes = new TaskManagementScopeAuthorization(new AuthorizationService());
  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_manual_workflow");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString, API_SCHEMA_POLICY: "apply" }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    service = new TaskJustificationsService(db, repo, scopes, new AuditService(db));
    pool = new Pool({ connectionString: created.connectionString, statement_timeout: 10000, lock_timeout: 5000 });
    expect(harness.target.reason).toBe("allowed_local");
    expect((await db.query("SELECT current_setting('bh103.disposable_cluster') AS marker")).rows[0]!.marker).toBe("on");
  }, 60000);
  afterAll(async () => { await pool?.end(); if (created) await harness.closeAndDrop(created, [db]); });

  function barrier() {
    let release!: () => void;
    const promise = new Promise<void>(resolve => { release = resolve; });
    return { promise, release };
  }
  function intercepted(hook: (sql: string, tx: DatabaseTransaction, after: boolean) => Promise<void>) {
    const database = { enabled: true, transaction: <T>(work: (tx: DatabaseTransaction) => Promise<T>) => db.transaction(tx => work({
      query: async <R extends QueryResultRow>(sql: string, values?: readonly unknown[]) => {
        await hook(sql, tx, false);
        const result = await tx.query<R>(sql, values);
        await hook(sql, tx, true);
        return result;
      },
    })) } as DatabaseService;
    return new TaskJustificationsService(database, repo, scopes, new AuditService(db));
  }
  async function waiting(pid: number) {
    for (let i = 0; i < 200; i++) {
      if ((await pool.query("SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0]?.wait_event_type === "Lock") return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Expected real PostgreSQL lock wait");
  }

  async function fixture() {
    const locationId = randomUUID(), divisionId = randomUUID(), stamp = new Date().toISOString();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Synthetic')", [divisionId, `D_${divisionId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), locationId, divisionId]);
    async function user(role: AuthPrincipal["roles"][number]): Promise<AuthPrincipal> {
      const userId = randomUUID();
      await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1::uuid,'Synthetic',$1::text,'not-a-login',true,$2::jsonb,$3::jsonb,now(),now())`, [userId, JSON.stringify([role]), JSON.stringify([locationId])]);
      return { userId, displayName: "Synthetic", roles: [role], locationIds: [locationId] };
    }
    const actor = await user("TECHNICAL"), other = await user("TECHNICAL"), manager = await user("EXECUTIVE_MANAGER"), dm = await user("DIVISION_MANAGER"), lm = await user("LOCATION_MANAGER");
    const scopeId = randomUUID();
    await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)", [scopeId, dm.userId, locationId, divisionId]);
    await db.query("INSERT INTO user_management_scopes(id,user_id,location_id) VALUES($1,$2,$3)", [randomUUID(), lm.userId, locationId]);
    const request: WorkRequestDto = { id: randomUUID(), code: "SYNTHETIC", title: "Synthetic", description: "Synthetic", reporterId: other.userId,
      locationId, kind: "PROBLEM_REPORT", status: "ASSIGNED", createdAt: stamp, updatedAt: stamp };
    await repo.save(request, randomUUID());
    const task: TaskDto = { id: randomUUID(), code: "SYNTHETIC", title: "Synthetic", description: "Synthetic", assigneeId: actor.userId,
      assigneeName: actor.displayName, locationId, responsibleDivisionId: divisionId, sourceRequestId: request.id, sourceRequestCode: request.code,
      status: "ASSIGNED", blockedReviewAt: null, createdAt: stamp, updatedAt: stamp };
    await repo.saveTask(task);
    const cycle = (await service.list(task.id, manager)).assignmentCycleId;
    const create = () => service.create(task.id, { assignmentCycleId: cycle }, manager);
    return { task, actor, other, manager, dm, lm, scopeId, cycle, create };
  }

  // The existing Push contract queues one intent for a newly requested justification.
  // Review/clarification rounds must not create more intents or send any Push in this fixture.
  async function expectOnlyRequestedPush(taskId: string, requestId: string, actorId: string, cycleId: string | null) {
    expect(cycleId).toEqual(expect.any(String));
    const events = (await db.query(`SELECT id,event_type,payload,deduplication_key
      FROM outbox_events WHERE aggregate_id=$1 ORDER BY id`, [taskId])).rows;
    expect(events).toEqual([{
      id: requestId, event_type: "push.task.justification_requested",
      deduplication_key: `push.justification_requested:${requestId}`,
      payload: { v: 1, type: "TASK_JUSTIFICATION_REQUESTED", taskId, recipientUserId: actorId,
        sourceEventId: requestId, url: `/tasks?taskId=${taskId}`,
        expected: {kind:"JUSTIFICATION_PENDING",assigneeId:actorId,assignmentCycleId:cycleId,justificationRequestId:requestId} },
    }]);
    expect((await db.query(`SELECT count(*)::int n FROM push_deliveries d
      JOIN outbox_events e ON e.id=d.outbox_event_id WHERE e.aggregate_id=$1`,[taskId])).rows[0]!.n).toBe(0);
  }

  it("creates manually without deadline, persists one immutable answer and exposes it only to assignee/managers", async () => {
    const f = await fixture();
    const created = await f.create(), id = created.requests[0]!.id;
    expect(created.requests).toHaveLength(1);
    expect((await service.list(f.task.id, f.actor)).requests[0]!.canRespond).toBe(true);
    await expect(service.list(f.task.id, f.other)).rejects.toThrow();
    const answered = await service.respond(f.task.id, id, { reason: "  Synthetic reason  " }, f.actor);
    expect(answered.requests[0]).toMatchObject({ state: "COMPLETED", reason: "Synthetic reason", canRespond: false });
    expect((await service.list(f.task.id, f.lm)).requests[0]!.reason).toBe("Synthetic reason");
    expect((await service.list(f.task.id, f.dm)).requests[0]!.reason).toBe("Synthetic reason");
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(1);
    await expectOnlyRequestedPush(f.task.id,id,f.actor.userId,f.cycle);
    expect((await db.query("SELECT count(*)::int n FROM manager_notifications WHERE task_id=$1", [f.task.id])).rows[0]!.n).toBe(2);
    expect((await repo.findTaskById(f.task.id))!.status).toBe("ASSIGNED");
  });

  it("deduplicates concurrent creates and identical responses, rejects changed response", async () => {
    const f = await fixture();
    const [a, b] = await Promise.all([f.create(), f.create()]);
    expect(a.requests[0]!.id).toBe(b.requests[0]!.id);
    const id = a.requests[0]!.id;
    await Promise.all([service.respond(f.task.id, id, { reason: "Same" }, f.actor), service.respond(f.task.id, id, { reason: "Same" }, f.actor)]);
    await expect(service.respond(f.task.id, id, { reason: "Changed" }, f.actor)).rejects.toThrow();
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(1);
  });

  it("allows exact scoped Task writer, rejects location read-only manager and forged roles", async () => {
    const f = await fixture();
    await expect(service.create(f.task.id, { assignmentCycleId: f.cycle }, f.lm)).rejects.toThrow();
    await expect(service.create(f.task.id, { assignmentCycleId: f.cycle }, { ...f.actor, roles: ["EXECUTIVE_MANAGER"] })).rejects.toThrow();
    await service.create(f.task.id, { assignmentCycleId: f.cycle }, f.dm);
    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [f.scopeId]);
    await expect(service.create(f.task.id, { assignmentCycleId: f.cycle }, f.dm)).rejects.toThrow();
    await expect(service.list(f.task.id, f.dm)).rejects.toThrow();
  });

  it.each(["revoked", "inactive", "wrong-recipient"])("rejects %s and reauthorizes completed retries", async cause => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    if (cause === "revoked") await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    if (cause === "inactive") await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    await expect(service.respond(f.task.id, id, { reason: "Denied" }, cause === "wrong-recipient" ? f.other : f.actor)).rejects.toThrow();
    expect((await service.list(f.task.id, f.manager)).requests[0]!.state).toBe("PENDING");
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(0);
  });

  it("rejects stale assignment cycles and invalidates requests on reassignment", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    await db.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [f.task.id, f.other.userId]);
    await expect(f.create()).rejects.toThrow();
    await expect(service.respond(f.task.id, id, { reason: "Wrong cycle" }, f.actor)).rejects.toThrow();
    await expect(service.respond(f.task.id, id, { reason: "Wrong owner" }, f.other)).rejects.toThrow();
    expect((await service.list(f.task.id, f.manager)).requests[0]!.state).toBe("INVALIDATED");
    const fresh = await service.list(f.task.id, f.manager);
    expect((await service.create(f.task.id, { assignmentCycleId: fresh.assignmentCycleId }, f.manager)).requests).toHaveLength(2);
  });

  it.each(["ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED", "RESOLVED", "ADMIN_CLOSED"])("cannot initiate on %s", async status => {
    const f = await fixture();
    await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{status}',to_jsonb($2::text)) WHERE id=$1", [f.task.id, status]);
    await expect(f.create()).rejects.toThrow();
  });

  it("rejects invalid input and acknowledgement even when status claims ASSIGNED", async () => {
    const f = await fixture();
    await expect(service.create(f.task.id, {}, f.manager)).rejects.toThrow();
    await expect(service.list("invalid", f.manager)).rejects.toThrow();
    const id = (await f.create()).requests[0]!.id;
    for (const reason of ["", "  ", "x".repeat(2001), null]) await expect(service.respond(f.task.id, id, { reason }, f.actor)).rejects.toThrow();
    await expect(service.respond(f.task.id, id, { reason: "ok", recipient: f.other.userId }, f.actor)).rejects.toThrow();
    await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{acknowledgedAt}',to_jsonb(now())) WHERE id=$1", [f.task.id]);
    await expect(f.create()).rejects.toThrow();
  });

  it("audit and completion roll back together on failure", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    class FailingAudit extends AuditService {
      override async record(...args: Parameters<AuditService["record"]>): ReturnType<AuditService["record"]> { await super.record(...args); throw new Error("Synthetic rollback"); }
    }
    const failing = new TaskJustificationsService(db, repo, scopes, new FailingAudit(db));
    await expect(failing.respond(f.task.id, id, { reason: "Atomic" }, f.actor)).rejects.toThrow("Synthetic rollback");
    expect((await service.list(f.task.id, f.manager)).requests[0]!.state).toBe("PENDING");
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(0);
  });

  it("rolls back both writes when failure follows the completion UPDATE", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    const failing = intercepted(async (sql, _tx, after) => {
      if (after && sql.includes("UPDATE task_justification_requests SET state='COMPLETED'")) throw new Error("Synthetic completion failure");
    });
    await expect(failing.respond(f.task.id, id, { reason: "Atomic" }, f.actor)).rejects.toThrow("Synthetic completion failure");
    expect((await service.list(f.task.id, f.manager)).requests[0]!.state).toBe("PENDING");
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(0);
  });

  it.each(["inactive", "revoked"])("rejects %s manager before manual creation", async cause => {
    const f = await fixture();
    await db.query(cause === "inactive" ? "UPDATE users SET active=false WHERE id=$1" : "UPDATE users SET location_ids='[]' WHERE id=$1", [f.manager.userId]);
    await expect(f.create()).rejects.toThrow();
    expect((await db.query("SELECT count(*)::int n FROM task_justification_requests WHERE assignment_cycle_id=$1", [f.cycle])).rows[0]!.n).toBe(0);
  });

  it("same-assignee reassignment creates a distinct context and never reuses the former request", async () => {
    const f = await fixture(), old = (await f.create()).requests[0]!.id;
    await db.transaction(async tx => {
      await tx.query("SELECT set_config('barrels.assignment_task',$1,true),set_config('barrels.assignment_actor',$2,true),set_config('barrels.assignment_new_cycle','on',true)", [f.task.id, f.manager.userId]);
      await tx.query("UPDATE tasks SET updated_at=clock_timestamp() WHERE id=$1", [f.task.id]);
    });
    await expect(service.respond(f.task.id, old, { reason: "Stale" }, f.actor)).rejects.toThrow();
    const fresh = await service.list(f.task.id, f.manager);
    expect(fresh.assignmentCycleId).not.toBe(f.cycle);
    const next = await service.create(f.task.id, { assignmentCycleId: fresh.assignmentCycleId }, f.manager);
    expect(next.requests.map(row => row.state)).toEqual(["INVALIDATED", "PENDING"]);
    expect(next.requests[1]!.id).not.toBe(old);
  });

  it("observes only an explicitly requested legacy assignment; GET never initializes it", async () => {
    const f = await fixture();
    // Synthetic representation of a Task that predates the additive v19 migration.
    // Transaction-local fixture setup only; no deployed trigger/security definition changes.
    await db.transaction(async tx => {
      await tx.query("SET LOCAL session_replication_role=replica");
      await tx.query("UPDATE tasks SET current_assignment_cycle_id=NULL WHERE id=$1", [f.task.id]);
      await tx.query("DELETE FROM task_assignment_cycles WHERE task_id=$1", [f.task.id]);
    });
    expect((await service.list(f.task.id, f.manager)).assignmentCycleId).toBeNull();
    expect((await db.query("SELECT count(*)::int n FROM task_assignment_cycles WHERE task_id=$1", [f.task.id])).rows[0]!.n).toBe(0);
    const created = await service.create(f.task.id, { assignmentCycleId: null }, f.manager);
    expect(created.requests).toHaveLength(1);
    expect(created.assignmentCycleId).not.toBeNull();
    expect((await db.query("SELECT provenance,assigned_at,assigning_actor_id FROM task_assignment_cycles WHERE id=$1", [created.assignmentCycleId])).rows[0]).toMatchObject({ provenance: "OBSERVED_LEGACY", assigned_at: null, assigning_actor_id: null });
    await expect(service.create(f.task.id, { assignmentCycleId: null }, f.manager)).rejects.toThrow();
    expect((await service.list(f.task.id, f.manager)).requests).toHaveLength(1);
  });

  it("reauthorizes an identical completed retry after access revocation", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    await service.respond(f.task.id, id, { reason: "Done" }, f.actor);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    await expect(service.respond(f.task.id, id, { reason: "Done" }, f.actor)).rejects.toThrow();
  });

  it("deadline change preserves the unacknowledged request and ACK does not create a new cycle", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    await db.query("UPDATE tasks SET due_at=now()+interval '1 hour',payload=jsonb_set(payload,'{status}','\"ACKNOWLEDGED\"') WHERE id=$1", [f.task.id]);
    const view = await service.respond(f.task.id, id, { reason: "Existing request" }, f.actor);
    expect(view.assignmentCycleId).toBe(f.cycle);
    expect(view.requests[0]!.state).toBe("COMPLETED");
  });

  it.each(["recipient", "scope", "reassignment"])("waits behind earlier %s revocation/change and rejects without response writes", async mode => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    const reached = barrier(); let pid = 0;
    const hooked = intercepted(async (sql, tx, after) => {
      const marker = mode === "reassignment" ? "FROM tasks WHERE id = $1 FOR UPDATE" : mode === "scope" ? "FROM user_management_scopes WHERE" : "FROM users WHERE id=ANY";
      if (!after && sql.includes(marker)) { pid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() pid")).rows[0]!.pid; reached.release(); }
    });
    const holder = await pool.connect(); let operation: Promise<unknown> | undefined;
    try {
      await holder.query("BEGIN");
      if (mode === "recipient") await holder.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      if (mode === "scope") await holder.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [f.scopeId]);
      if (mode === "reassignment") await holder.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [f.task.id, f.other.userId]);
      operation = (mode === "scope" ? hooked.create(f.task.id, { assignmentCycleId: f.cycle }, f.dm) : hooked.respond(f.task.id, id, { reason: "Denied" }, f.actor)).catch(error => error);
      await reached.promise; await waiting(pid); await holder.query("COMMIT");
      expect(await operation).toBeInstanceOf(Error);
      expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(0);
    } finally { await holder.query("ROLLBACK"); holder.release(); await operation; }
  });

  it("holds authorization until response commit, then permits later revocation", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id, locked = barrier(), proceed = barrier();
    const hooked = intercepted(async (sql, _tx, after) => {
      if (after && sql.includes("FROM users WHERE id=ANY")) { locked.release(); await proceed.promise; }
    });
    const operation = hooked.respond(f.task.id, id, { reason: "Before revocation" }, f.actor);
    const holder = await pool.connect(); let revocation: Promise<unknown> | undefined;
    try {
      await locked.promise; await holder.query("BEGIN");
      const pid = (await holder.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      revocation = holder.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      await waiting(pid); proceed.release();
      expect((await operation).requests[0]!.state).toBe("COMPLETED");
      await revocation; await holder.query("COMMIT");
      await expect(service.list(f.task.id, f.actor)).rejects.toThrow();
    } finally { proceed.release(); await operation.catch(() => undefined); await revocation; await holder.query("ROLLBACK"); holder.release(); }
  });

  it("serves guarded HTTP contracts, persists response and rejects invalid/revoked requests", async () => {
    const f = await fixture();
    class HttpFixture {}
    Reflect.defineMetadata("design:paramtypes", [TaskJustificationsService], TaskJustificationsController);
    Reflect.defineMetadata("design:paramtypes", [TaskJustificationsService], TaskJustificationNotificationsController);
    Reflect.defineMetadata("design:paramtypes", [AuthService], JwtAuthGuard);
    Module({ controllers: [TaskJustificationsController, TaskJustificationNotificationsController], providers: [JwtAuthGuard,
      { provide: TaskJustificationsService, useValue: service },
      { provide: AuthService, useValue: { verify: async (token: string) => token === "manager" ? f.manager : token === "actor" ? f.actor : null } },
    ] })(HttpFixture);
    const app = await NestFactory.create(HttpFixture, { logger: false, abortOnError: false });
    await app.listen(0, "127.0.0.1");
    const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/requests/tasks/${f.task.id}/unacknowledged-justifications`;
    const post = (url: string, actor: string, body: unknown) => fetch(url, { method: "POST", headers: { authorization: `Bearer ${actor}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await fetch(base)).status).toBe(401);
      expect((await post(base, "manager", {})).status).toBe(400);
      const created = await post(base, "manager", { assignmentCycleId: f.cycle });
      expect(created.status).toBe(201);
      expect(created.headers.get("cache-control")).toBe("no-store");
      expect((await fetch(base, { headers: { authorization: "Bearer manager" } })).headers.get("cache-control")).toBe("no-store");
      const id = (await created.json()).requests[0].id as string;
      expect((await post(`${base}/${id}/response`, "manager", { reason: "Not assignee" })).status).toBe(404);
      expect((await post(`${base}/${id}/response`, "actor", { reason: "HTTP synthetic" })).status).toBe(201);
      expect((await post(`${base}/${id}/response`, "actor", { reason: "HTTP synthetic" })).status).toBe(201);
      expect((await post(`${base}/${id}/response`, "actor", { reason: "Different" })).status).toBe(409);
      const review={kind:'ANALYZED',operationId:randomUUID(),predecessorId:null};
      expect((await post(`${base}/${id}/review-events`,'actor',review)).status).toBe(403);
      expect((await post(`${base}/${id}/review-events`,'manager',{...review,kind:'ACCEPTED'})).status).toBe(400);
      expect((await post(`${base}/${id}/review-events`,'manager',review)).status).toBe(201);
      expect((await post(`${base}/${id}/review-events`,'manager',review)).status).toBe(201);
      const inbox = base.replace(`/requests/tasks/${f.task.id}/unacknowledged-justifications`, "/requests/justification-notifications");
      expect((await fetch(inbox)).status).toBe(401);
      const responseInbox = await fetch(inbox, { headers: { authorization: "Bearer manager" } });
      expect(responseInbox.headers.get("cache-control")).toBe("no-store");
      const notices = await responseInbox.json();
      expect(notices).toHaveLength(1);
      expect(notices[0].reason).toBe("HTTP synthetic");
      expect((await post(`${inbox}/${notices[0].id}/read`, "actor", {})).status).toBe(404);
      expect((await post(`${inbox}/${notices[0].id}/read`, "manager", {})).status).toBe(201);
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      expect((await post(`${base}/${id}/response`, "actor", { reason: "HTTP synthetic" })).status).toBe(404);
    } finally { await app.close(); }
  });

  it("persists targeted request and response notifications, read state, and first requester across retries", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    await service.create(f.task.id, { assignmentCycleId: f.cycle }, f.dm);
    expect(await service.inbox(f.other)).toEqual([]);
    expect(await service.inbox(f.manager)).toEqual([]);
    const requested = await service.inbox(f.actor);
    expect(requested).toHaveLength(1);
    expect(requested[0]).toMatchObject({ id, taskId: f.task.id, assignmentCycleId: f.cycle, read: false, type: "JUSTIFICATION_REQUESTED", reason: null });
    await service.markNotificationRead(id, f.actor);
    const refreshed = new TaskJustificationsService(db, repo, scopes, new AuditService(db));
    expect((await refreshed.inbox(f.actor))[0]!.read).toBe(true);
    await Promise.all([service.respond(f.task.id, id, { reason: "Inbox answer" }, f.actor), service.respond(f.task.id, id, { reason: "Inbox answer" }, f.actor)]);
    const answered = await refreshed.inbox(f.manager);
    expect(answered).toHaveLength(1);
    expect(answered[0]).toMatchObject({ reason: "Inbox answer", type: "JUSTIFICATION_RESPONDED", read: false });
    expect(await service.inbox(f.dm)).toEqual([]);
    expect(await service.inbox(f.lm)).toEqual([]);
    await service.markNotificationRead(answered[0]!.id, f.manager);
    expect((await refreshed.inbox(f.manager))[0]!.read).toBe(true);
    expect((await db.query("SELECT count(*)::int n FROM manager_notifications WHERE task_id=$1", [f.task.id])).rows[0]!.n).toBe(2);
  });

  it.each(["inactive", "revoked", "reassigned"])("hides obsolete/unavailable assignee notifications on %s and rejects read mutation", async mode => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    if (mode === "inactive") await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    if (mode === "revoked") await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    if (mode === "reassigned") await db.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [f.task.id, f.other.userId]);
    expect(await service.inbox(f.actor)).toEqual([]);
    expect(await service.inbox(f.other)).toEqual([]);
    await expect(service.markNotificationRead(id, f.actor)).rejects.toThrow();
    expect((await db.query("SELECT payload->'readAtByUserId' AS reads FROM manager_notifications WHERE id=$1", [id])).rows[0]!.reads).toEqual({});
  });

  it.each(["scope", "role", "location", "inactive"])("reauthorizes the requesting manager on %s revocation, including before read marking", async mode => {
    const f = await fixture();
    const id = (await service.create(f.task.id, { assignmentCycleId: f.cycle }, f.dm)).requests[0]!.id;
    await service.respond(f.task.id, id, { reason: "Private answer" }, f.actor);
    const notice = (await service.inbox(f.dm))[0]!;
    if (mode === "scope") await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [f.scopeId]);
    if (mode === "role") await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.dm.userId]);
    if (mode === "location") await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.dm.userId]);
    if (mode === "inactive") await db.query("UPDATE users SET active=false WHERE id=$1", [f.dm.userId]);
    expect(await service.inbox(f.dm)).toEqual([]);
    await expect(service.markNotificationRead(notice.id, f.dm)).rejects.toThrow();
  });

  it("does not invent a requester or retrospectively notify a pre-Slice4 request", async () => {
    const f = await fixture();
    const legacy = await db.transaction(tx => new TaskJustificationRequestsRepository().ensurePending(tx, {
      taskId: f.task.id, recipientId: f.actor.userId, kind: "UNACKNOWLEDGED_ASSIGNMENT",
    }));
    await f.create();
    await service.respond(f.task.id, legacy!.id, { reason: "Legacy answer" }, f.actor);
    expect((await db.query("SELECT count(*)::int n FROM manager_notifications WHERE task_id=$1", [f.task.id])).rows[0]!.n).toBe(0);
  });

  it("does not leak personal justification notifications through legacy manager list/read paths", async () => {
    const f = await fixture(), requestId = (await f.create()).requests[0]!.id;
    await service.respond(f.task.id, requestId, { reason: "Private reason" }, f.actor);
    const legacy = new WorkRequestsService(new AuditService(db), new AuthorizationService(), new OrganizationService(),
      new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db));
    const id = randomUUID();
    await repo.saveManagerNotification({ id, taskId: f.task.id, taskCode: f.task.code, requestId: f.task.sourceRequestId,
      requestCode: f.task.sourceRequestCode, assigneeName: f.actor.displayName, locationId: f.task.locationId,
      title: f.task.title, message: "Legacy notification", createdAt: new Date().toISOString(), type: "TASK_BLOCKED", readAtByUserId: {} });
    const rows = (await legacy.listManagerNotifications(f.manager)).filter(row => row.taskId === f.task.id);
    expect(rows.map(row => row.id)).toEqual([id]);
    const reply = (await service.inbox(f.manager))[0]!;
    await expect(legacy.markManagerNotificationRead(requestId, f.manager)).rejects.toThrow();
    await expect(legacy.markManagerNotificationRead(reply.id, f.manager)).rejects.toThrow();
  });

  it("keeps an authorized manager's historical response context after reassignment, hiding the old executor notice", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    await service.respond(f.task.id, id, { reason: "Original assignment" }, f.actor);
    await db.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [f.task.id, f.other.userId]);
    expect(await service.inbox(f.actor)).toEqual([]);
    expect(await service.inbox(f.other)).toEqual([]);
    expect((await service.inbox(f.manager))[0]).toMatchObject({ reason: "Original assignment", assignmentCycleId: f.cycle, currentAssignment: false });
  });

  it("ignores mismatched recipient/cycle metadata instead of trusting notification payload", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id;
    const duplicate = randomUUID();
    await db.query(`INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
      SELECT $2,task_id,location_id,notification_type,payload,created_at FROM manager_notifications WHERE id=$1`, [id, duplicate]);
    expect(await service.inbox(f.actor)).toHaveLength(1);
    await expect(service.markNotificationRead(duplicate, f.actor)).rejects.toThrow();
    await db.query("UPDATE manager_notifications SET payload=jsonb_set(payload,'{recipientUserId}',to_jsonb($2::text)) WHERE id=$1", [id, f.other.userId]);
    expect(await service.inbox(f.other)).toEqual([]);
    await expect(service.markNotificationRead(id, f.other)).rejects.toThrow();
    await db.query("UPDATE manager_notifications SET payload=jsonb_set(jsonb_set(payload,'{recipientUserId}',to_jsonb($2::text)),'{assignmentCycleId}',to_jsonb($3::text)) WHERE id=$1", [id, f.actor.userId, randomUUID()]);
    expect(await service.inbox(f.actor)).toEqual([]);
    await expect(service.markNotificationRead(id, f.actor)).rejects.toThrow();
  });

  it("waits behind access revocation and rejects read marking without receipt mutation", async () => {
    const f = await fixture(), id = (await f.create()).requests[0]!.id, reached = barrier(); let pid = 0;
    const hooked = intercepted(async (sql, tx, after) => {
      if (!after && sql.includes("FROM users WHERE id=ANY")) { pid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() pid")).rows[0]!.pid; reached.release(); }
    });
    const holder = await pool.connect(); let operation: Promise<unknown> | undefined;
    try {
      await holder.query("BEGIN"); await holder.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      operation = hooked.markNotificationRead(id, f.actor).catch(error => error);
      await reached.promise; await waiting(pid); await holder.query("COMMIT");
      expect(await operation).toBeInstanceOf(Error);
      expect((await db.query("SELECT payload->'readAtByUserId' reads FROM manager_notifications WHERE id=$1", [id])).rows[0]!.reads).toEqual({});
    } finally { await holder.query("ROLLBACK"); holder.release(); await operation; }
  });

  it.each(["JUSTIFICATION_REQUESTED", "JUSTIFICATION_RESPONDED"])("rolls back the whole %s chain when notification insertion fails", async type => {
    const f = await fixture();
    const id = type === "JUSTIFICATION_RESPONDED" ? (await f.create()).requests[0]!.id : null;
    const failing = intercepted(async (sql, _tx, after) => {
      if (after && sql.includes("INSERT INTO manager_notifications")) throw new Error("Synthetic notification rollback");
    });
    await expect(id ? failing.respond(f.task.id, id, { reason: "Atomic" }, f.actor) : failing.create(f.task.id, { assignmentCycleId: f.cycle }, f.manager)).rejects.toThrow("Synthetic notification rollback");
    expect((await db.query("SELECT count(*)::int n FROM manager_notifications WHERE task_id=$1", [f.task.id])).rows[0]!.n).toBe(id ? 1 : 0);
    const view = await service.list(f.task.id, f.manager);
    expect(id ? view.requests[0]!.state : view.requests.length).toBe(id ? "PENDING" : 0);
    if (id) expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1", [id])).rows[0]!.n).toBe(0);
  });

  async function submitted() {
    const f=await fixture(),id=(await f.create()).requests[0]!.id;
    await service.respond(f.task.id,id,{reason:'Initial explanation'},f.actor);
    return {...f,id};
  }
  const reviewCommand=(kind:'ANALYZED'|'CLARIFICATION_REQUESTED'|'CLARIFICATION_RESPONDED',predecessorId:string|null=null,message='Synthetic clarification')=>
    kind==='ANALYZED' ? {operationId:randomUUID(),predecessorId,kind} : {operationId:randomUUID(),predecessorId,kind,message};

  it("preserves initial explanation and unlimited successive review/clarification rounds",async()=>{
    const f=await submitted();
    const original=(await db.query("SELECT response_reference FROM task_justification_requests WHERE id=$1",[f.id])).rows[0]!.response_reference;
    let head:string|null=null;
    const analyzed=await service.review(f.task.id,f.id,reviewCommand('ANALYZED'),f.manager);
    head=analyzed.requests[0]!.reviewHeadId!;
    expect(analyzed.requests[0]).toMatchObject({reason:'Initial explanation',canReview:false,canClarify:true});
    for(let round=0;round<5;round++) {
      const asked=await service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_REQUESTED',head,`Question ${round}`),f.dm);
      head=asked.requests[0]!.reviewHeadId!;
      const actorView=await service.list(f.task.id,f.actor);
      expect(actorView.requests[0]!.canRespondToClarification).toBe(true);
      const answered=await service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_RESPONDED',head,`Answer ${round}`),f.actor);
      head=answered.requests[0]!.reviewHeadId!;
      const reviewed=await service.review(f.task.id,f.id,reviewCommand('ANALYZED',head),f.manager);
      head=reviewed.requests[0]!.reviewHeadId!;
    }
    const view=(await service.list(f.task.id,f.manager)).requests[0]!;
    expect(view.reviewEvents).toHaveLength(16);
    expect(view.reviewEvents!.map(e=>e.ordinal)).toEqual(Array.from({length:16},(_,i)=>String(i+1)));
    expect(view.reason).toBe('Initial explanation');
    expect((await db.query("SELECT response_reference FROM task_justification_requests WHERE id=$1",[f.id])).rows[0]!.response_reference).toBe(original);
    expect((await service.inbox(f.dm)).filter(n=>n.type==='JUSTIFICATION_CLARIFICATION_RESPONDED')).toHaveLength(5);
    expect((await service.inbox(f.manager)).filter(n=>n.type==='JUSTIFICATION_CLARIFICATION_RESPONDED')).toHaveLength(0);
    expect((await service.inbox(f.actor)).filter(n=>n.type==='JUSTIFICATION_ANALYZED')).toHaveLength(6);
    await expectOnlyRequestedPush(f.task.id,f.id,f.actor.userId,f.cycle);
  });

  it("deduplicates concurrent operation UUIDs and refuses changed retry data or repeated ANALYZED",async()=>{
    const f=await submitted(),command=reviewCommand('ANALYZED');
    const results=await Promise.all([service.review(f.task.id,f.id,command,f.manager),service.review(f.task.id,f.id,command,f.manager)]);
    expect(results[0]!.requests[0]!.reviewEvents).toHaveLength(1);
    expect(results[1]!.requests[0]!.reviewHeadId).toBe(command.operationId);
    await expect(service.review(f.task.id,f.id,{...command,kind:'CLARIFICATION_REQUESTED',message:'Different'},f.manager)).rejects.toThrow();
    await expect(service.review(f.task.id,f.id,reviewCommand('ANALYZED',command.operationId),f.manager)).rejects.toThrow();
    expect((await db.query("SELECT count(*)::int n FROM manager_notifications WHERE id=$1",[command.operationId])).rows[0]!.n).toBe(1);
    const refreshed=new TaskJustificationsService(db,repo,scopes,new AuditService(db));
    expect((await refreshed.review(f.task.id,f.id,command,f.manager)).requests[0]!.reviewEvents).toHaveLength(1);
  });

  it("permits only one competing manager intent and one reply for its predecessor",async()=>{
    const f=await submitted();
    const outcomes=await Promise.allSettled([service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_REQUESTED',null,'First'),f.manager),
      service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_REQUESTED',null,'Second'),f.dm)]);
    expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(1);
    expect(outcomes.filter(o=>o.status==='rejected')).toHaveLength(1);
    const head=(await service.list(f.task.id,f.manager)).requests[0]!.reviewHeadId!;
    const replies=await Promise.allSettled([service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_RESPONDED',head,'A'),f.actor),
      service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_RESPONDED',head,'B'),f.actor)]);
    expect(replies.filter(o=>o.status==='fulfilled')).toHaveLength(1);
    expect((await service.list(f.task.id,f.manager)).requests[0]!.reviewEvents).toHaveLength(2);
  });

  it.each(['assignee','other','read-only-manager','inactive','location','scope'])("refuses unauthorized %s managerial review with no events",async mode=>{
    const f=await submitted();
    const actor=mode==='assignee'?f.actor:mode==='other'?f.other:mode==='read-only-manager'?f.lm:f.dm;
    if(mode==='inactive')await db.query('UPDATE users SET active=false WHERE id=$1',[actor.userId]);
    if(mode==='location')await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[actor.userId]);
    if(mode==='scope')await db.query('UPDATE user_management_scopes SET active=false WHERE id=$1',[f.scopeId]);
    const command=reviewCommand('ANALYZED');
    await expect(service.review(f.task.id,f.id,command,actor)).rejects.toThrow();
    expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events WHERE request_id=$1',[f.id])).rows[0]!.n).toBe(0);
    expect((await db.query('SELECT count(*)::int n FROM manager_notifications WHERE id=$1',[command.operationId])).rows[0]!.n).toBe(0);
  });

  it("rejects stale-cycle review/reply/replay while retaining the entire readable history",async()=>{
    const f=await submitted(),command=reviewCommand('CLARIFICATION_REQUESTED');
    await service.review(f.task.id,f.id,command,f.manager);
    await db.query('UPDATE tasks SET assignee_id=$2 WHERE id=$1',[f.task.id,f.other.userId]);
    await expect(service.review(f.task.id,f.id,command,f.manager)).rejects.toThrow();
    await expect(service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_RESPONDED',command.operationId),f.actor)).rejects.toThrow();
    await expect(service.review(f.task.id,f.id,reviewCommand('CLARIFICATION_RESPONDED',command.operationId),f.other)).rejects.toThrow();
    const historical=(await service.list(f.task.id,f.manager)).requests[0]!;
    expect(historical.reviewEvents).toHaveLength(1);
    expect(historical.canClarify).toBe(false);
    expect((await service.list(f.task.id,f.other)).requests).toHaveLength(0);
    expect((await service.inbox(f.actor)).filter(n=>n.type==='JUSTIFICATION_CLARIFICATION_REQUESTED')).toHaveLength(0);
  });

  it.each(['audit','notification'])("rolls back review history and %s side effects together",async marker=>{
    const f=await submitted(),command=reviewCommand('CLARIFICATION_REQUESTED');
    const failing=intercepted(async(sql,_tx,after)=>{
      if(after && sql.includes(marker==='audit'?'INSERT INTO audit_events':'INSERT INTO manager_notifications'))throw new Error('Synthetic review rollback');
    });
    await expect(failing.review(f.task.id,f.id,command,f.manager)).rejects.toThrow('Synthetic review rollback');
    expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events WHERE request_id=$1',[f.id])).rows[0]!.n).toBe(0);
    expect((await db.query('SELECT count(*)::int n FROM manager_notifications WHERE id=$1',[command.operationId])).rows[0]!.n).toBe(0);
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1 AND metadata->>'reviewEventId'=$2",[f.id,command.operationId])).rows[0]!.n).toBe(0);
  });

  it("enforces append-only history, same-request predecessor, input shape and browser ACLs",async()=>{
    const f=await submitted(),g=await submitted();
    const command=reviewCommand('CLARIFICATION_REQUESTED');
    await service.review(f.task.id,f.id,command,f.manager);
    await expect(db.query("UPDATE task_justification_review_events SET message='overwrite' WHERE id=$1",[command.operationId])).rejects.toThrow();
    await expect(db.query('DELETE FROM task_justification_review_events WHERE id=$1',[command.operationId])).rejects.toThrow();
    await expect(service.review(g.task.id,g.id,reviewCommand('ANALYZED',command.operationId),g.manager)).rejects.toThrow();
    for(const input of [reviewCommand('CLARIFICATION_REQUESTED',command.operationId,''),{...reviewCommand('ANALYZED',command.operationId),kind:'ACCEPTED'},
      {...reviewCommand('ANALYZED'),message:'Not accepted'},reviewCommand('CLARIFICATION_REQUESTED',null,'x'.repeat(2001))]) {
      await expect(service.review(f.task.id,f.id,input,f.manager)).rejects.toThrow();
    }
    for(const role of ['anon','authenticated','service_role']) {
      expect((await db.query("SELECT has_table_privilege($1,'public.task_justification_review_events','SELECT,INSERT,UPDATE,DELETE') allowed",[role])).rows[0]!.allowed).toBe(false);
      expect((await db.query("SELECT has_function_privilege($1,'public.task_justification_review_guard_v20()','EXECUTE') allowed",[role])).rows[0]!.allowed).toBe(false);
    }
  });
  it('reauthorizes review retries and rejects reuse on a different authorized request',async()=>{
    const f=await submitted(),g=await submitted(),command=reviewCommand('ANALYZED');
    await service.review(f.task.id,f.id,command,f.manager);
    await expect(service.review(g.task.id,g.id,command,g.manager)).rejects.toThrow('Operation identity conflict');
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.manager.userId]);
    await expect(service.review(f.task.id,f.id,command,f.manager)).rejects.toThrow();
    expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events WHERE request_id=$1',[g.id])).rows[0]!.n).toBe(0);
  });
  it('waits for earlier manager access revocation before any review write',async()=>{
    const f=await submitted(),reached=barrier();let pid=0;
    const hooked=intercepted(async(sql,tx,after)=>{
      if(!after && sql.includes('FROM users WHERE id=ANY')){pid=(await tx.query<{pid:number}>('SELECT pg_backend_pid() pid')).rows[0]!.pid;reached.release();}
    });
    const holder=await pool.connect();let operation:Promise<unknown>|undefined;
    try {
      await holder.query('BEGIN');await holder.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.manager.userId]);
      operation=hooked.review(f.task.id,f.id,reviewCommand('ANALYZED'),f.manager).catch(error=>error);
      await reached.promise;await waiting(pid);await holder.query('COMMIT');
      expect(await operation).toBeInstanceOf(Error);
      expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events WHERE request_id=$1',[f.id])).rows[0]!.n).toBe(0);
    } finally {await holder.query('ROLLBACK');holder.release();await operation;}
  });
  it('fails closed on an ended current cycle or a missing initial-response audit',async()=>{
    const f=await submitted(),g=await submitted();
    await db.query('UPDATE task_assignment_cycles SET ended_at=clock_timestamp() WHERE id=$1',[f.cycle]);
    expect((await service.list(f.task.id,f.manager)).requests[0]!.canReview).toBe(false);
    await expect(service.review(f.task.id,f.id,reviewCommand('ANALYZED'),f.manager)).rejects.toThrow();
    await db.query('DELETE FROM audit_events WHERE id=(SELECT response_reference FROM task_justification_requests WHERE id=$1)',[g.id]);
    await expect(service.review(g.task.id,g.id,reviewCommand('ANALYZED'),g.manager)).rejects.toThrow();
    expect((await db.query('SELECT count(*)::int n FROM task_justification_review_events WHERE request_id=ANY($1::uuid[])',[[f.id,g.id]])).rows[0]!.n).toBe(0);
  });
});
