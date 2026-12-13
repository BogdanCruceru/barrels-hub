import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AuthPrincipal, TaskDto } from "@barrels/contracts";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { readableTaskIds } from "../authorization/task-read.policy";
import { TaskAttentionService } from "./task-attention.service";
import { AttentionOverviewService } from "./attention-overview.service";
import { WorkRequestsRepository } from "./work-requests.repository";

describe("attention state and read receipts on disposable local SQL", () => {
  const pg = new PGlite();
  const database = {
    enabled: true,
    query: async (sql: string, values?: readonly unknown[]) => {
      const r = await pg.query(sql, values ? [...values] : undefined);
      return { ...r, rowCount: r.affectedRows ?? r.rows.length };
    },
    transaction: async <T>(work: (tx: DatabaseTransaction) => Promise<T>) =>
      pg.transaction(async (tx) =>
        work({
          query: async (sql: string, values?: readonly unknown[]) => {
            const r = await tx.query(sql, values ? [...values] : undefined);
            return { ...r, rowCount: r.affectedRows ?? r.rows.length } as never;
          },
        }),
      ),
  } as unknown as DatabaseService;
  const location = randomUUID(),
    otherLocation = randomUUID(),
    division = randomUUID(),
    manager = randomUUID(),
    executor = randomUUID(),
    foreign = randomUUID();
  const closed = randomUUID(),
    active = randomUUID(),
    hidden = randomUUID(),
    closedCycle = randomUUID(),
    activeCycle = randomUUID();
  const actor = (userId: string, roles: AuthPrincipal["roles"]): AuthPrincipal => ({
    userId,
    roles,
    displayName: "Synthetic",
    locationIds: [location],
  });
  const repository = {
    listReadableTasks: async (a: AuthPrincipal, tx: DatabaseTransaction = database) => {
      const rows = (await tx.query<{ payload: TaskDto }>("SELECT payload FROM tasks")).rows;
      const ids = await readableTaskIds(
        tx,
        a.userId,
        rows.map((r) => r.payload.id),
      );
      return rows.filter((r) => ids.has(r.payload.id)).map((r) => r.payload);
    },
    findTaskById: async (id: string) =>
      (await database.query<{ payload: TaskDto }>("SELECT payload FROM tasks WHERE id=$1", [id]))
        .rows[0]?.payload,
    canReadTask: async (a: AuthPrincipal, t: TaskDto) =>
      (await readableTaskIds(database, a.userId, [t.id])).has(t.id),
  } as unknown as WorkRequestsRepository;
  const attention = new TaskAttentionService(database, repository);
  beforeAll(async () => {
    await pg.exec(`CREATE TABLE users(id uuid PRIMARY KEY,active boolean,roles jsonb,location_ids jsonb);
   CREATE TABLE locations(id uuid PRIMARY KEY,active boolean);
   CREATE TABLE divisions(id uuid PRIMARY KEY,active boolean);
   CREATE TABLE location_divisions(location_id uuid,division_id uuid,active boolean);
   CREATE TABLE user_management_scopes(id uuid,user_id uuid,location_id uuid,division_id uuid,active boolean);
   CREATE TABLE work_requests(id uuid,source_task_id uuid,reporter_id uuid,payload jsonb);
   CREATE TABLE tasks(id uuid PRIMARY KEY,assignee_id uuid,location_id uuid,responsible_division_id uuid,source_request_id uuid,fulfillment_approval_id uuid,current_assignment_cycle_id uuid,payload jsonb,created_at timestamptz);
   CREATE TABLE task_assignment_cycles(id uuid,task_id uuid,assigned_at timestamptz,ended_at timestamptz,assigning_actor_id uuid);
   CREATE TABLE task_justification_requests(id uuid,assignment_cycle_id uuid,recipient_user_id uuid,kind text,state text,response_reference uuid);
   CREATE TABLE task_justification_review_events(id uuid,request_id uuid,actor_id uuid,kind text,ordinal int);
   CREATE TABLE audit_events(id uuid,actor_id uuid,resource_id uuid,resource_type text,action text,metadata jsonb);
   CREATE TABLE manager_notifications(id uuid PRIMARY KEY,task_id uuid,notification_type text,payload jsonb,created_at timestamptz);`);
    for (const [id, roles] of [
      [manager, ["DIVISION_MANAGER"]],
      [executor, ["TECHNICAL"]],
      [foreign, ["TECHNICAL"]],
    ] as const)
      await pg.query("INSERT INTO users VALUES($1,true,$2,$3)", [
        id,
        JSON.stringify(roles),
        JSON.stringify([location]),
      ]);
    await pg.query("INSERT INTO locations VALUES($1,true),($2,true)", [location, otherLocation]);
    await pg.query("INSERT INTO divisions VALUES($1,true)", [division]);
    await pg.query("INSERT INTO location_divisions VALUES($1,$2,true)", [location, division]);
    await pg.query("INSERT INTO user_management_scopes VALUES($1,$2,$3,$4,true)", [
      randomUUID(),
      manager,
      location,
      division,
    ]);
    for (const [id, status, cycle, loc] of [
      [closed, "ADMIN_CLOSED", closedCycle, location],
      [active, "ASSIGNED", activeCycle, location],
      [hidden, "ASSIGNED", randomUUID(), otherLocation],
    ]) {
      const task = {
        id,
        status,
        locationId: loc,
        responsibleDivisionId: division,
        assigneeId: executor,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      };
      await pg.query("INSERT INTO tasks VALUES($1,$2,$3,$4,NULL,NULL,$5,$6,now())", [
        id,
        executor,
        loc,
        division,
        cycle,
        JSON.stringify(task),
      ]);
      await pg.query(
        "INSERT INTO task_assignment_cycles VALUES($1,$2,now()-interval '10 minutes',NULL)",
        [cycle, id],
      );
      await pg.query(
        "INSERT INTO task_justification_requests VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT','PENDING',NULL)",
        [randomUUID(), cycle, executor],
      );
    }
  }, 30000);
  afterAll(async () => {
    await pg.close();
  });
  it("intersects an exact Task selection with current authorization before the read limit", async () => {
    await pg.exec("ALTER TABLE tasks ADD COLUMN due_at timestamptz, ADD COLUMN blocked_review_at timestamptz," +
      " ADD COLUMN predecessor_task_id uuid; ALTER TABLE locations ADD COLUMN code text, ADD COLUMN name text;" +
      " ALTER TABLE divisions ADD COLUMN code text, ADD COLUMN name text;");
    const canonical = new WorkRequestsRepository(database);
    const principal = actor(manager, ["DIVISION_MANAGER"]);
    const window = { locations: [location, otherLocation] };
    const read = (ids: readonly string[]) => canonical.listReadableTasks(principal, undefined, 1, window, ids);
    await expect(read([active])).resolves.toMatchObject([{ id: active }]);
    await expect(read([hidden, active])).resolves.toMatchObject([{ id: active }]);
    await expect(read([])).resolves.toEqual([]);
    try {
      await pg.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [manager]);
      await expect(read([active])).resolves.toEqual([]);
    } finally {
      await pg.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1", [manager]);
    }
  });

  it("uses canonical visibility and removes only obsolete PENDING attention on closed Tasks", async () => {
    const states = await attention.states(actor(manager, ["DIVISION_MANAGER"]));
    expect(states.map((s) => s.task.id).sort()).toEqual([closed, active].sort());
    expect(states.find((s) => s.task.id === closed)).toMatchObject({
      priority: 5,
      actions: [],
      workloadReasons: [],
    });
    expect(
      (await attention.workload(actor(manager, ["DIVISION_MANAGER"]))).map((s) => s.task.id),
    ).toEqual([active]);
    expect(
      (await pg.query("SELECT state FROM task_justification_requests")).rows.every(
        (r: any) => r.state === "PENDING",
      ),
    ).toBe(true);
  });
  it("role, location and exact scope revocations fail closed even with stale principal claims", async () => {
    await pg.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [manager]);
    expect(await attention.states(actor(manager, ["DIVISION_MANAGER"]))).toEqual([]);
    await pg.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1", [manager]);
    await pg.query("UPDATE users SET location_ids='[]' WHERE id=$1", [manager]);
    expect(await attention.states(actor(manager, ["EXECUTIVE_MANAGER"]))).toEqual([]);
    await pg.query("UPDATE users SET location_ids=$2 WHERE id=$1", [
      manager,
      JSON.stringify([location]),
    ]);
    await pg.query("UPDATE users SET roles='[\"TECHNICAL\"]' WHERE id=$1", [manager]);
    expect(await attention.states(actor(manager, ["EXECUTIVE_MANAGER"]))).toEqual([]);
    await pg.query("UPDATE users SET roles='[\"DIVISION_MANAGER\"]' WHERE id=$1", [manager]);
  });
  it("only the executor receives the outstanding response action", async () => {
    const states = await attention.states(actor(executor, ["TECHNICAL"]));
    expect(states.find((s) => s.task.id === active)?.actions).toContain("Răspunde justificării");
    expect(states.find((s) => s.task.id === closed)?.actions).toEqual([]);
    expect(await attention.states(actor(foreign, ["EXECUTIVE_MANAGER"]))).toEqual([]);
  });
  it("projects an authorized manager card with no notice and removes it after canonical scope revocation or closure", async () => {
    const fresh = randomUUID(),
      cycle = randomUUID();
    // Disposable local database only; no hosted SQL or operational records.
    await pg.query(
      `INSERT INTO tasks SELECT $1::uuid,assignee_id,location_id,responsible_division_id,NULL,NULL,$2::uuid,
      payload || jsonb_build_object('id',$1::text,'code','BT-LOCAL-CARD'),now() FROM tasks WHERE id=$3`,
      [fresh, cycle, active],
    );
    await pg.query(
      "INSERT INTO task_assignment_cycles VALUES($1,$2,now()-interval '10 minutes',NULL)",
      [cycle, fresh],
    );
    const overview = new AttentionOverviewService(
      attention,
      { inbox: async () => [] } as never,
      { listManagerNotifications: async () => [], listInbox: async () => [] } as never,
      repository,
      database,
    );
    try {
      let s = await overview.overview(actor(manager, ["DIVISION_MANAGER"]));
      expect(s.actionCount).toBe(1);
      expect(s.taskActions.map((t) => t.task.id)).toEqual([fresh]);
      expect(s.taskActions[0]?.actions).toContain("Solicită justificare");
      await pg.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [manager]);
      s = await overview.overview(actor(manager, ["DIVISION_MANAGER"]));
      expect(s.actionCount).toBe(0);
      expect(s.taskActions).toEqual([]);
      await pg.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1", [manager]);
      await pg.query(
        `UPDATE tasks SET payload=payload || '{"status":"ADMIN_CLOSED"}'::jsonb WHERE id=$1`,
        [fresh],
      );
      s = await overview.overview(actor(manager, ["DIVISION_MANAGER"]));
      expect(s.actionCount).toBe(0);
      expect(s.taskActions).toEqual([]);
    } finally {
      await pg.query("UPDATE user_management_scopes SET active=true WHERE user_id=$1", [manager]);
      await pg.query("DELETE FROM task_assignment_cycles WHERE id=$1", [cycle]);
      await pg.query("DELETE FROM tasks WHERE id=$1", [fresh]);
    }
  });
  it("assignment information read is idempotent, per-user and does not mutate Tasks or requests", async () => {
    const notice = randomUUID();
    await pg.query("INSERT INTO manager_notifications VALUES($1,$2,'TASK_ASSIGNED',$3,now())", [
      notice,
      active,
      JSON.stringify({ recipientUserId: executor, assignmentCycleId: activeCycle }),
    ]);
    const overview = new AttentionOverviewService(
      attention,
      { inbox: async () => [] } as never,
      { listManagerNotifications: async () => [], listInbox: async () => [] } as never,
      repository,
      database,
    );
    const before = JSON.stringify((await pg.query("SELECT payload FROM tasks ORDER BY id")).rows);
    const input = { items: [{ kind: "assignment", id: notice }] };
    expect(
      (await overview.markInformationRead(input, actor(foreign, ["TECHNICAL"]))).results[0]?.status,
    ).toBe("skipped");
    await Promise.all([
      overview.markInformationRead(input, actor(executor, ["TECHNICAL"])),
      overview.markInformationRead(input, actor(executor, ["TECHNICAL"])),
    ]);
    const receipt = (
      await pg.query<{ payload: any }>("SELECT payload FROM manager_notifications WHERE id=$1", [
        notice,
      ])
    ).rows[0]!.payload;
    expect(Object.keys(receipt.readAtByUserId)).toEqual([executor]);
    await overview.markInformationRead(input, actor(executor, ["TECHNICAL"]));
    expect(
      (
        await pg.query<{ payload: any }>("SELECT payload FROM manager_notifications WHERE id=$1", [
          notice,
        ])
      ).rows[0]!.payload,
    ).toEqual(receipt);
    expect(JSON.stringify((await pg.query("SELECT payload FROM tasks ORDER BY id")).rows)).toBe(
      before,
    );
    expect(
      (await pg.query("SELECT state FROM task_justification_requests")).rows.every(
        (r: any) => r.state === "PENDING",
      ),
    ).toBe(true);
  });
});
