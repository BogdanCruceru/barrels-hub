import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Pool, type QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_blockauth",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
const block = { action: "BLOCK", note: "Synthetic blockage reason" };
const inaccessible = { status: 404, message: "Taskul nu a fost găsit." };
function barrier() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe.skipIf(!harness.target.allowed)("BLOCK authorization on real disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let repo: WorkRequestsRepository;
  let pool: Pool;

  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_blockauth_security");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    pool = new Pool({ connectionString: created.connectionString, max: 4,
      statement_timeout: 10_000, lock_timeout: 5_000 });
    expect(harness.target.reason).toBe("allowed_local");
    expect((await pool.query("SELECT current_setting('bh103.disposable_cluster') AS marker")).rows[0].marker).toBe("on");
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    if (created) await harness.closeAndDrop(created, [db]);
  });

  function service(repository = repo) {
    return new WorkRequestsService(new AuditService(db), new AuthorizationService(), new OrganizationService(),
      new OutboxService(db), repository, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
      undefined, new AdminTaskResponsibleDivisionRepository(db, repository), new AssignmentEligibilityRepository(db));
  }

  async function fixture(status: TaskDto["status"] = "ASSIGNED") {
    const locationId = randomUUID(), divisionId = randomUUID(), stamp = new Date(Date.now() - 60_000).toISOString();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic location')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Synthetic division')", [divisionId, `D_${divisionId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), locationId, divisionId]);
    async function user(role: "TECHNICAL" | "EXECUTIVE_MANAGER"): Promise<AuthPrincipal> {
      const userId = randomUUID();
      await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1,'Synthetic user',$2,'test:test',true,$3::jsonb,$4::jsonb,$5,$5)`,
      [userId, `block.${userId}`, JSON.stringify([role]), JSON.stringify([locationId]), stamp]);
      await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
        [randomUUID(), userId, locationId, divisionId]);
      return { userId, displayName: "Synthetic user", roles: [role], locationIds: [locationId] };
    }
    const actor = await user("TECHNICAL"), other = await user("TECHNICAL"), manager = await user("EXECUTIVE_MANAGER");
    const taskId = randomUUID(), requestId = randomUUID();
    const request: WorkRequestDto = { id: requestId, code: `BH-${requestId}`, title: "Synthetic request", description: "Synthetic only",
      reporterId: manager.userId, assignedTaskId: taskId, locationId, kind: "PROBLEM_REPORT", status: "ASSIGNED", createdAt: stamp, updatedAt: stamp };
    const task: TaskDto = { id: taskId, code: `BT-${taskId}`, title: "Synthetic task", description: "Synthetic only",
      assigneeId: actor.userId, assigneeName: actor.displayName, locationId, responsibleDivisionId: divisionId,
      sourceRequestId: requestId, sourceRequestCode: request.code, status, dueAt: stamp, blockedReviewAt: null,
      ...(status === "ACKNOWLEDGED" || status === "IN_PROGRESS" ? { acknowledgedAt: stamp } : {}), createdAt: stamp, updatedAt: stamp };
    await repo.save(request, randomUUID());
    return { task: await repo.saveTask(task), actor, other, manager, request };
  }
  function command(task: TaskDto, actorId = task.assigneeId) {
    return { actorId, taskId: task.id, expectedTaskUpdatedAt: task.updatedAt, initialReviewHours: 2, note: block.note };
  }
  async function snapshot(task: TaskDto) {
    const rows = await Promise.all([
      db.query("SELECT * FROM tasks WHERE id=$1", [task.id]),
      db.query("SELECT * FROM work_requests WHERE id=$1", [task.sourceRequestId]),
      db.query("SELECT * FROM audit_events WHERE resource_id=$1 ORDER BY id", [task.id]),
      db.query("SELECT * FROM manager_notifications WHERE task_id=$1 ORDER BY id", [task.id]),
      db.query("SELECT * FROM outbox_events WHERE aggregate_id=$1 ORDER BY id", [task.id]),
    ]);
    return rows.map(result => result.rows);
  }
  function intercepted(hooks: {
    before?: (sql: string, transaction: DatabaseTransaction) => Promise<void>;
    after?: (sql: string, transaction: DatabaseTransaction) => Promise<void>;
  }) {
    const database = { enabled: true, query: db.query.bind(db),
      transaction: <T>(work: (tx: DatabaseTransaction) => Promise<T>) => db.transaction(tx => work({
        query: async <R extends QueryResultRow>(sql: string, values?: readonly unknown[]) => {
          await hooks.before?.(sql, tx);
          const result = await tx.query<R>(sql, values);
          await hooks.after?.(sql, tx);
          return result;
        },
      })),
    } as unknown as DatabaseService;
    return new WorkRequestsRepository(database);
  }
  async function backendPid(tx: DatabaseTransaction) {
    return (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
  }
  async function assertWaitingForLock(pid: number) {
    const until = Date.now() + 4_000;
    while (Date.now() < until) {
      const state = await pool.query("SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1", [pid]);
      if (state.rows[0]?.wait_event_type === "Lock") return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Expected PostgreSQL lock wait was not observed");
  }

  it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"] as const)("preserves authorized overdue %s BLOCK and its atomic chain", async status => {
    const f = await fixture(status);
    const result = await service().transitionTask(f.task.id, block, f.actor);
    expect(result).toMatchObject({ status: "BLOCKED", dueAt: f.task.dueAt, blockReason: block.note });
    if (status === "ASSIGNED") expect(result.acknowledgedAt).toBeUndefined();
    const state = await snapshot(f.task);
    expect(state[1]![0]!.payload.status).toBe("WAITING");
    expect(state.slice(2).map(rows => rows.length)).toEqual([1, 1, 1]);
  });

  it.each(["revoked", "inactive", "other-assignee", "manager"] as const)("rejects %s at service and repository boundaries without writes", async cause => {
    const f = await fixture();
    if (cause === "revoked") await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.actor.userId]);
    if (cause === "inactive") await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    const principal = cause === "manager" ? f.manager : cause === "other-assignee" ? f.other : f.actor;
    const before = await snapshot(f.task);
    await expect(service().transitionTask(f.task.id, block, principal)).rejects.toMatchObject(inaccessible);
    await expect(repo.blockTask(command(f.task, principal.userId))).rejects.toMatchObject(inaccessible);
    expect(await snapshot(f.task)).toEqual(before);
  });

  it("uses canonical Location rather than a forged payload hint", async () => {
    const f = await fixture(), foreign = randomUUID();
    await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [f.actor.userId, JSON.stringify([foreign])]);
    await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{locationId}',to_jsonb($2::text)) WHERE id=$1", [f.task.id, foreign]);
    const before = await snapshot(f.task);
    await expect(service().transitionTask(f.task.id, block, { ...f.actor, locationIds: [foreign] })).rejects.toMatchObject(inaccessible);
    await expect(repo.blockTask(command(f.task))).rejects.toMatchObject(inaccessible);
    expect(await snapshot(f.task)).toEqual(before);
  });

  it.each(["revoked", "inactive"] as const)("rechecks %s after the successful service precheck", async cause => {
    const f = await fixture(), original = repo.blockTask.bind(repo);
    const before = await snapshot(f.task);
    const spy = vi.spyOn(repo, "blockTask").mockImplementationOnce(async input => {
      await db.query(cause === "revoked" ? "UPDATE users SET location_ids='[]'::jsonb WHERE id=$1" : "UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
      return original(input);
    });
    try { await expect(service().transitionTask(f.task.id, block, f.actor)).rejects.toMatchObject(inaccessible); }
    finally { spy.mockRestore(); }
    expect(await snapshot(f.task)).toEqual(before);
  });

  it.each(["access", "active"] as const)("waits for an earlier %s revocation, then denies without writes", async field => {
    const f = await fixture(), before = await snapshot(f.task), reached = barrier();
    const revoker = await pool.connect();
    let pid = 0;
    const repository = intercepted({ before: async (sql, tx) => {
      if (sql.includes("FROM users WHERE id = $1 FOR SHARE")) { pid = await backendPid(tx); reached.release(); }
    } });
    let operation: Promise<unknown> | undefined;
    try {
      await revoker.query("BEGIN");
      await revoker.query(field === "access" ? "UPDATE users SET location_ids='[]'::jsonb WHERE id=$1" : "UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
      operation = service(repository).transitionTask(f.task.id, block, f.actor).catch(error => error);
      await reached.promise;
      await assertWaitingForLock(pid);
      await revoker.query("COMMIT");
      expect(await operation).toMatchObject(inaccessible);
      expect(await snapshot(f.task)).toEqual(before);
    } finally {
      await revoker.query("ROLLBACK"); revoker.release(); await operation;
    }
  });

  it.each(["access", "active"] as const)("commits authorized BLOCK before a later %s revocation", async field => {
    const f = await fixture(), locked = barrier(), proceed = barrier();
    const repository = intercepted({ after: async sql => {
      if (sql.includes("FROM users WHERE id = $1 FOR SHARE")) { locked.release(); await proceed.promise; }
    } });
    const revoker = await pool.connect();
    const operation = service(repository).transitionTask(f.task.id, block, f.actor);
    let revocation: Promise<unknown> | undefined;
    try {
      await locked.promise;
      await revoker.query("BEGIN");
      const pid = (await revoker.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      revocation = revoker.query(field === "access" ? "UPDATE users SET location_ids='[]'::jsonb WHERE id=$1" : "UPDATE users SET active=false WHERE id=$1", [f.actor.userId]).catch(error => error);
      await assertWaitingForLock(pid);
      proceed.release();
      expect(await operation).toMatchObject({ status: "BLOCKED" });
      expect(await revocation).not.toBeInstanceOf(Error);
      await revoker.query("COMMIT");
      expect((await snapshot(f.task)).slice(2).map(rows => rows.length)).toEqual([1, 1, 1]);
    } finally {
      proceed.release(); await operation.catch(() => undefined); await revocation;
      await revoker.query("ROLLBACK"); revoker.release();
    }
  });

  it("rejects BLOCK waiting behind a real reassignment to another executor", async () => {
    const f = await fixture(), locked = barrier(), proceed = barrier(), blockWaiting = barrier();
    const reassignmentRepo = intercepted({ after: async sql => {
      if (sql.includes("UPDATE tasks")) { locked.release(); await proceed.promise; }
    } });
    let pid = 0;
    const blockingRepo = intercepted({ before: async (sql, tx) => {
      if (sql.includes("FROM tasks WHERE id = $1 FOR UPDATE")) { pid = await backendPid(tx); blockWaiting.release(); }
    } });
    const reassign = service(reassignmentRepo).reassignTask(f.task.id,
      { operationId: randomUUID(), assigneeId: f.other.userId, dueAt: new Date(Date.now() + 86_400_000).toISOString() }, f.manager);
    let pendingBlock: Promise<unknown> | undefined;
    try {
      await locked.promise;
      pendingBlock = service(blockingRepo).transitionTask(f.task.id, block, f.actor).catch(error => error);
      await blockWaiting.promise;
      await assertWaitingForLock(pid);
      proceed.release();
      const reassigned = await reassign;
      const afterReassign = await snapshot(reassigned);
      expect(await pendingBlock).toMatchObject(inaccessible);
      expect(await snapshot(reassigned)).toEqual(afterReassign);
      expect(afterReassign[2]!.map(row => row.action)).toEqual(["task.reassigned"]);
      expect(afterReassign[3]).toHaveLength(0);
    } finally { proceed.release(); await reassign.catch(() => undefined); await pendingBlock; }
  });

  it("rejects a stale Task version without any BLOCK writes", async () => {
    const f = await fixture();
    await repo.updateTask({ ...f.task, updatedAt: new Date().toISOString() });
    const before = await snapshot(f.task);
    await expect(repo.blockTask(command(f.task))).rejects.toBeInstanceOf(Error);
    expect(await snapshot(f.task)).toEqual(before);
  });

  it.each(["UPDATE tasks", "UPDATE work_requests", "INSERT INTO audit_events", "INSERT INTO manager_notifications", "INSERT INTO outbox_events"])("rolls back the entire BLOCK after %s failure", async marker => {
    const f = await fixture(), before = await snapshot(f.task);
    const repository = intercepted({ after: async sql => { if (sql.includes(marker)) throw new Error("synthetic_block_write_failure"); } });
    await expect(service(repository).transitionTask(f.task.id, block, f.actor)).rejects.toThrow("synthetic_block_write_failure");
    expect(await snapshot(f.task)).toEqual(before);
  });
});
