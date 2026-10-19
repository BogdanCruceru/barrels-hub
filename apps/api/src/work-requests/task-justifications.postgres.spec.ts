import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Pool, type QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { TaskJustificationsService } from "./task-justifications.service";
import { TaskJustificationsController } from "./task-justifications.controller";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_manual", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });

describe.skipIf(!harness.target.allowed)("manual justification on disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase, db: DatabaseService, repo: WorkRequestsRepository, service: TaskJustificationsService, pool: Pool;
  const scopes = new TaskManagementScopeAuthorization(new AuthorizationService());
  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_manual_workflow");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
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
    for (const table of ["outbox_events", "manager_notifications", "push_deliveries"]) expect((await db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0]!.n).toBe(0);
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
    Reflect.defineMetadata("design:paramtypes", [AuthService], JwtAuthGuard);
    Module({ controllers: [TaskJustificationsController], providers: [JwtAuthGuard,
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
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      expect((await post(`${base}/${id}/response`, "actor", { reason: "HTTP synthetic" })).status).toBe(404);
    } finally { await app.close(); }
  });
});
