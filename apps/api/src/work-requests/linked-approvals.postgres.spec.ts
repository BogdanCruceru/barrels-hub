import { seedLegacyLinkedApproval } from "../../test/legacy-linked-approval-fixture";
import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { LinkedApprovalsService } from "./linked-approvals.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_linked",
  sourceConnectionString: process.env.BH103_LINKED_APPROVALS_POSTGRES_URL });
const input = { title: "Synthetic approval", description: "Disposable test only", requestedDecision: "Allow synthetic work",
  approvalAuthorityType: "EXECUTIVE", blocksCompletion: true };
const blocked = { status: 409, response: { error: "task_approval_gate_blocked" } };
function barrier() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe.skipIf(!harness.target.allowed)("Linked approvals Phase B — real disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let repo: WorkRequestsRepository;
  let audit: AuditService;
  let linked: LinkedApprovalsService;
  let work: WorkRequestsService;
  let catalog: AdminTaskResponsibleDivisionRepository;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_linked_behavior");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    audit = new AuditService(db);
    catalog = new AdminTaskResponsibleDivisionRepository(db, repo);
    linked = new LinkedApprovalsService(repo, catalog, new TaskManagementScopeAuthorization(new AuthorizationService()), audit);
    work = new WorkRequestsService(audit, new AuthorizationService(), new OrganizationService(), new OutboxService(db), repo,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), db), undefined, catalog);
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); });

  async function fixture(status: TaskDto["status"] = "IN_PROGRESS") {
    const locationId = randomUUID();
    const divisionId = randomUUID();
    await db.query("INSERT INTO locations (id,code,name) VALUES ($1,$2,'Synthetic location')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO divisions (id,code,name) VALUES ($1,$2,'Canonical division')", [divisionId, `D_${divisionId.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO location_divisions (id,location_id,division_id) VALUES ($1,$2,$3)", [randomUUID(), locationId, divisionId]);
    async function actor(role: RoleCode): Promise<AuthPrincipal> {
      const userId = randomUUID();
      await db.query(`INSERT INTO users (id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
        VALUES ($1,'Canonical actor',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())`,
      [userId, `linked.${userId}`, JSON.stringify([role]), JSON.stringify([locationId])]);
      return { userId, displayName: "Stale JWT display", roles: [role], locationIds: [locationId] };
    }
    const assignee = await actor("TECHNICAL");
    const executive = await actor("EXECUTIVE_MANAGER");
    const dm = await actor("DIVISION_MANAGER");
    const reporter = await actor("TECHNICAL");
    const now = new Date(Date.now() - 60_000).toISOString();
    const request: WorkRequestDto = { id: randomUUID(), code: `BH-${randomUUID()}`, kind: "PROBLEM_REPORT", title: "Synthetic source",
      description: "Disposable only", locationId, reporterId: reporter.userId, status: "IN_PROGRESS", createdAt: now, updatedAt: now };
    const task: TaskDto = { id: randomUUID(), code: `BT-${randomUUID()}`, title: request.title, description: request.description,
      sourceRequestId: request.id, sourceRequestCode: request.code, assigneeId: assignee.userId, assigneeName: "Canonical actor",
      locationId, responsibleDivisionId: divisionId, status, acknowledgedAt: status === "ASSIGNED" ? undefined : now, createdAt: now, updatedAt: now,
      dueAt: new Date(Date.now() + 86_400_000).toISOString(), blockedReviewAt: null };
    await repo.save(request, randomUUID());
    await repo.saveTask(task);
    return { task, request, assignee, executive, dm, reporter, locationId, divisionId };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const create = (f: Fixture, extra: Record<string, unknown> = {}, actor = f.assignee, key: string = randomUUID()) =>
    linked.create(f.task.id, { ...input, ...extra }, key, actor);
  async function scope(f: Fixture, divisionId: string | null = f.divisionId) {
    await db.query("INSERT INTO user_management_scopes (id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",
      [randomUUID(), f.dm.userId, f.locationId, divisionId]);
  }
  async function snapshot(f: Fixture) {
    const query = async (sql: string, params: string[]) => (await db.query(sql, params)).rows;
    return {
      task: await query("SELECT * FROM tasks WHERE id=$1", [f.task.id]),
      requests: await query("SELECT * FROM work_requests WHERE id=$1 OR source_task_id=$2 ORDER BY id", [f.request.id, f.task.id]),
      audit: await query("SELECT * FROM audit_events WHERE resource_id=$1 ORDER BY id", [f.task.id]),
      outbox: await query("SELECT * FROM outbox_events WHERE aggregate_id IN ($1,$2) ORDER BY id", [f.task.id, f.request.id]),
      notifications: await query("SELECT * FROM manager_notifications WHERE task_id=$1 ORDER BY id", [f.task.id]),
    };
  }
  async function futureApproval(id: string, status: string) {
    // Synthetic future states are seeded ONLY in the harness-owned disposable database.
    await db.query("UPDATE work_requests SET payload=jsonb_set(payload,'{status}',to_jsonb($2::text)) WHERE id=$1", [id, status]);
  }
  async function futureFulfillment(f: Fixture, approvalId: string, status: TaskDto["status"], managerDecision?: "CLOSED") {
    const task = { ...f.task, id: randomUUID(), code: `BT-${randomUUID()}`, sourceRequestId: approvalId, status, managerDecision };
    await repo.saveTask(task);
    await db.query("UPDATE tasks SET fulfillment_approval_id=$2 WHERE id=$1", [task.id, approvalId]);
    return task;
  }
  const complete = (f: Fixture, action: "resolve" | "confirm" | "admin-close") => action === "resolve"
    ? work.transitionTask(f.task.id, { action: "RESOLVE", note: "Synthetic resolution" }, f.assignee)
    : action === "confirm" ? work.verifyTaskResolution(f.task.id, { action: "CONFIRM_CLOSE", reason: "Synthetic confirmation" }, f.executive)
      : work.adminCloseTask(f.task.id, { closureReason: "Synthetic closure" }, f.executive);

  it.each(["assignee", "executive", "dm"] as const)("%s creation obeys assignee-only Executive routing", async role => {
    const f = await fixture();
    if (role === "dm") await scope(f);
    if (role !== "assignee") {
      const before = await snapshot(f);
      await expect(create(f, {}, f[role])).rejects.toMatchObject({ status: 403 });
      expect(await snapshot(f)).toEqual(before);
      return;
    }
    const result = await create(f);
    expect(result).toMatchObject({ sourceTaskId: f.task.id, locationId: f.locationId, status: "SUBMITTED",
      reporter: { id: f[role].userId, displayName: "Canonical actor" }, approvalAuthorityType: "EXECUTIVE", approvalDivision: null, fulfillmentDivision: null, linkedApprovalWorkflow: "EXECUTIVE_FIRST" });
    expect(await linked.list(f.task.id, f[role])).toEqual([result]);
    const row = (await db.query("SELECT * FROM work_requests WHERE id=$1", [result.id])).rows[0]!;
    expect(row).toMatchObject({ source_task_id: f.task.id, approval_location_id: f.locationId, approval_division_id: null });
    expect(row.payload).not.toHaveProperty("sourceTaskId");
    expect(row.payload).not.toHaveProperty("approvalAuthorityType");
    const state = await snapshot(f);
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({ action: "task.approval_requested", actor_id: f[role].userId,
      metadata: { taskId: f.task.id, approvalRequestId: result.id, blocksCompletion: true } });
    expect(JSON.stringify(state.audit)).not.toContain(input.description);
    expect(state.outbox).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
  });

  it.each(["reporter", "wrong-division", "location-wide", "membership-only", "foreign-location"])("denies %s without mutations", async kind => {
    const f = await fixture();
    let actor = f.dm;
    if (kind === "reporter") actor = f.reporter;
    if (kind === "wrong-division") {
      const other = await fixture();
      await db.query("INSERT INTO location_divisions (id,location_id,division_id) VALUES ($1,$2,$3)", [randomUUID(), f.locationId, other.divisionId]);
      await scope(f, other.divisionId);
    }
    if (kind === "location-wide") await scope(f, null);
    if (kind === "membership-only") await db.query("INSERT INTO user_location_divisions (id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",
      [randomUUID(), f.dm.userId, f.locationId, f.divisionId]);
    if (kind === "foreign-location") actor = { ...f.executive, locationIds: [] };
    const before = await snapshot(f);
    await expect(create(f, {}, actor)).rejects.toMatchObject({ status: kind === "foreign-location" ? 404 : 403 });
    await expect(linked.list(f.task.id, actor)).rejects.toBeDefined();
    expect(await snapshot(f)).toEqual(before);
  });

  it.each(["RESOLVED", "ADMIN_CLOSED"] as const)("denies terminal %s", async status => {
    const f = await fixture(status);
    const before = await snapshot(f);
    await expect(create(f)).rejects.toMatchObject({ response: { error: "linked_approval_parent_terminal" } });
    expect(await snapshot(f)).toEqual(before);
  });
  it("denies recursive fulfillment parent", async () => {
    const f = await fixture();
    const approval = await seedLegacyLinkedApproval(repo, catalog, audit, f.task, f.assignee, { ...input, fulfillmentDivisionId: f.divisionId });
    const child = await futureFulfillment(f, approval.id, "IN_PROGRESS");
    await expect(linked.create(child.id, input, randomUUID(), f.assignee)).rejects.toMatchObject({ response: { error: "linked_approval_recursive_parent" } });
    expect(await linked.list(child.id, f.assignee)).toHaveLength(0);
  });
  it.each([
    { sourceTaskId: randomUUID() }, { approvalLocationId: randomUUID() }, { reporterId: randomUUID() }, { status: "APPROVED" },
    { approvalAuthorityType: "DIVISION" }, { approvalDivisionId: randomUUID() }, { blocksCompletion: "true" },
  ])("strict contract rejects injected/invalid fields %j", async extra => {
    const f = await fixture();
    await expect(create(f, extra)).rejects.toMatchObject({ status: 400 });
    expect(await linked.list(f.task.id, f.assignee)).toHaveLength(0);
  });
  it.each(["location", "division", "mapping", "fulfillment", "cross-location"])("validates active canonical %s", async kind => {
    const f = await fixture();
    const extra: Record<string, unknown> = kind === "location" ? {} : { approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId };
    if (kind === "location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.locationId]);
    if (kind === "division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.divisionId]);
    if (kind === "mapping" || kind === "fulfillment") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1", [f.locationId]);
    if (kind === "fulfillment") Object.assign(extra, { approvalAuthorityType: "EXECUTIVE", approvalDivisionId: null, fulfillmentDivisionId: f.divisionId });
    if (kind === "cross-location") extra.approvalDivisionId = (await fixture()).divisionId;
    await expect(create(f, extra)).rejects.toMatchObject({ status: kind === "location" ? 409 : 400 });
    expect(await repo.listLinkedApprovals(f.task.id)).toHaveLength(0);
  });
  it("idempotency reuses one row and one audit; changed content and parent conflict", async () => {
    const f = await fixture();
    const key = randomUUID();
    const first = await create(f, {}, f.assignee, key);
    const results = await Promise.all([create(f, {}, f.assignee, key), create(f, {}, f.assignee, key)]);
    expect(results.map(r => r.id)).toEqual([first.id, first.id]);
    await expect(create(f, { title: "Different content" }, f.assignee, key)).rejects.toMatchObject({ response: { error: "idempotency_conflict" } });
    const otherTask = { ...f.task, id: randomUUID(), code: `BT-${randomUUID()}` };
    await repo.saveTask(otherTask);
    await expect(linked.create(otherTask.id, input, key, f.assignee)).rejects.toMatchObject({ response: { error: "idempotency_conflict" } });
    expect((await snapshot(f)).audit).toHaveLength(1);
    expect(await linked.list(f.task.id, f.assignee)).toHaveLength(1);
  });
  it("audit failure rolls back inserted approval; retry can succeed", async () => {
    const f = await fixture();
    const before = await snapshot(f);
    const key = randomUUID();
    const actual = audit.record.bind(audit);
    const spy = vi.spyOn(audit, "record").mockImplementationOnce(async (event, tx) => {
      await actual(event, tx);
      throw new Error("synthetic audit failure");
    });
    try { await expect(create(f, {}, f.assignee, key)).rejects.toThrow("synthetic audit failure"); }
    finally { spy.mockRestore(); }
    expect(await snapshot(f)).toEqual(before);
    await create(f, {}, f.assignee, key);
    expect(await linked.list(f.task.id, f.assignee)).toHaveLength(1);
  });
  it("idempotency collision with an independent request cannot reuse or convert it", async () => {
    const f = await fixture();
    const key = randomUUID();
    await repo.save({ ...f.request, id: randomUUID(), reporterId: f.assignee.userId, kind: "APPROVAL_REQUEST", status: "SUBMITTED" }, key);
    const before = await snapshot(f);
    await expect(create(f, {}, f.assignee, key)).rejects.toMatchObject({ response: { error: "idempotency_conflict" } });
    expect(await snapshot(f)).toEqual(before);
  });
  it("retry after completion returns the existing nonblocking approval, never a new obligation", async () => {
    const f = await fixture();
    const key = randomUUID();
    const approval = await create(f, { blocksCompletion: false }, f.assignee, key);
    await complete(f, "resolve");
    const before = await snapshot(f);
    expect((await create(f, { blocksCompletion: false }, f.assignee, key)).id).toBe(approval.id);
    expect(await snapshot(f)).toEqual(before);
  });
  it("canonical Task location/division win over contradictory JSON projection", async () => {
    const f = await fixture();
    await scope(f);
    await db.query("UPDATE tasks SET payload=payload || $2::jsonb WHERE id=$1", [f.task.id,
      JSON.stringify({ locationId: randomUUID(), responsibleDivisionId: randomUUID(), assigneeId: randomUUID() })]);
    const approval = await create(f, {}, f.assignee);
    expect(approval.locationId).toBe(f.locationId);
    expect(approval.sourceTaskId).toBe(f.task.id);
  });
  it("list separates parents/independent approvals and reads canonical renamed labels", async () => {
    const f = await fixture();
    const other = await fixture();
    const result = await seedLegacyLinkedApproval(repo, catalog, audit, f.task, f.assignee, { ...input, fulfillmentDivisionId: f.divisionId });
    await create(other);
    await repo.save({ ...f.request, id: randomUUID(), kind: "APPROVAL_REQUEST", status: "SUBMITTED" }, randomUUID());
    await db.query("UPDATE divisions SET name='Historical renamed division',active=false WHERE id=$1", [f.divisionId]);
    expect(await linked.list(f.task.id, f.executive)).toMatchObject([{ id: result.id,
      fulfillmentDivision: { name: "Historical renamed division" }, fulfillmentTask: null }]);
    expect(await linked.list(f.task.id, f.executive)).toHaveLength(1);
  });
  it("legacy review cannot mutate linked approval; broad manager inbox/read cannot leak it", async () => {
    const f = await fixture();
    const approval = await create(f);
    const before = await snapshot(f);
    const denied = { response: { error: "linked_approval_decision_not_available" } };
    await expect(work.takeForReview(approval.id, f.executive)).rejects.toMatchObject(denied);
    await expect(work.decideReview(approval.id, { decision: "APPROVE", reason: "Synthetic decision" }, f.executive)).rejects.toMatchObject(denied);
    const generic = await repo.findById(approval.id);
    expect(new AuthorizationService().canReadRequest(f.executive, generic!)).toBe(false);
    expect(new AuthorizationService().canReadRequest(f.assignee, generic!)).toBe(true);
    expect((await work.listInbox(f.executive)).some(r => r.id === approval.id)).toBe(true);
    expect(await snapshot(f)).toEqual(before);
  });

  it.each(["resolve", "confirm", "admin-close"] as const)("%s denial has zero task/source/audit/outbox/notification changes", async action => {
    const f = await fixture(action === "admin-close" ? "BLOCKED" : "IN_PROGRESS");
    await create(f);
    if (action === "confirm") await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{status}','\"RESOLVED\"') WHERE id=$1", [f.task.id]);
    const before = await snapshot(f);
    await expect(complete(f, action)).rejects.toMatchObject(blocked);
    expect(await snapshot(f)).toEqual(before);
  });
  it.each(["none", "nonblocking", "approved"])("resolve succeeds with %s obligations", async kind => {
    const f = await fixture();
    if (kind !== "none") {
      const approval = await create(f, { blocksCompletion: kind !== "nonblocking" });
      if (kind === "approved") await futureApproval(approval.id, "APPROVED");
    }
    expect(await complete(f, "resolve")).toMatchObject({ status: "RESOLVED" });
  });
  it.each(["SUBMITTED", "IN_REVIEW", "REJECTED"])("one unsatisfied %s among multiple approvals blocks", async status => {
    const f = await fixture();
    await futureApproval((await create(f)).id, "APPROVED");
    await create(f, { blocksCompletion: false });
    await futureApproval((await create(f)).id, status);
    await expect(complete(f, "resolve")).rejects.toMatchObject(blocked);
  });
  it.each(["confirm", "admin-close"] as const)("%s allows nonblocking pending approval", async action => {
    const f = await fixture(action === "admin-close" ? "BLOCKED" : "IN_PROGRESS");
    await create(f, { blocksCompletion: false });
    if (action === "confirm") await complete(f, "resolve");
    expect(await complete(f, action)).toMatchObject(action === "confirm" ? { managerDecision: "CLOSED" } : { status: "ADMIN_CLOSED" });
  });
  it.each(["missing", "ASSIGNED", "RESOLVED", "CLOSED", "ADMIN_CLOSED"])("fulfillment state %s is evaluated canonically", async state => {
    const f = await fixture();
    const approval = await seedLegacyLinkedApproval(repo, catalog, audit, f.task, f.assignee, { ...input, fulfillmentDivisionId: f.divisionId });
    await futureApproval(approval.id, "APPROVED");
    if (state !== "missing") await futureFulfillment(f, approval.id, state === "CLOSED" ? "RESOLVED" : state as TaskDto["status"], state === "CLOSED" ? "CLOSED" : undefined);
    if (state === "CLOSED") expect(await complete(f, "resolve")).toMatchObject({ status: "RESOLVED" });
    else {
      const before = await snapshot(f);
      await expect(complete(f, "resolve")).rejects.toMatchObject(blocked);
      expect(await snapshot(f)).toEqual(before);
    }
  });

  it.each(["resolve", "admin-close"] as const)("create-first vs %s: parent lock forces completion denial", async action => {
    const f = await fixture(action === "admin-close" ? "BLOCKED" : "IN_PROGRESS");
    const acquired = barrier();
    const release = barrier();
    const attempted = barrier();
    const original = WorkRequestsRepository.prototype.findTaskById.bind(repo);
    let lockedCalls = 0;
    const spy = vi.spyOn(repo, "findTaskById").mockImplementation(async (id, tx, lock) => {
      if (id === f.task.id && lock) {
        const order = ++lockedCalls;
        if (order === 2) attempted.release();
        const row = await original(id, tx, lock);
        if (order === 1) { acquired.release(); await release.promise; }
        return row;
      }
      return original(id, tx, lock);
    });
    try {
      const creating = create(f);
      await acquired.promise;
      const completing = complete(f, action).then(value => ({ value }), error => ({ error }));
      await attempted.promise;
      release.release();
      await creating;
      const before = await snapshot(f);
      expect(await completing).toMatchObject({ error: blocked });
      expect(await snapshot(f)).toEqual(before);
      expect((await repo.findTaskById(f.task.id))?.status).toBe(f.task.status);
      expect((await snapshot(f)).audit).toHaveLength(1);
    } finally { release.release(); spy.mockRestore(); }
  });
  it.each(["resolve", "admin-close"] as const)("%s-first vs create: terminal parent forces create denial", async action => {
    const f = await fixture(action === "admin-close" ? "BLOCKED" : "IN_PROGRESS");
    const acquired = barrier();
    const release = barrier();
    const attempted = barrier();
    const original = WorkRequestsRepository.prototype.findTaskById.bind(repo);
    let lockedCalls = 0;
    const spy = vi.spyOn(repo, "findTaskById").mockImplementation(async (id, tx, lock) => {
      if (id === f.task.id && lock) {
        const order = ++lockedCalls;
        if (order === 2) attempted.release();
        const row = await original(id, tx, lock);
        if (order === 1) { acquired.release(); await release.promise; }
        return row;
      }
      return original(id, tx, lock);
    });
    try {
      const completing = complete(f, action);
      await acquired.promise;
      const creating = create(f).then(value => ({ value }), error => ({ error }));
      await attempted.promise;
      release.release();
      await completing;
      expect(await creating).toMatchObject({ error: { response: { error: "linked_approval_parent_terminal" } } });
      expect(await repo.listLinkedApprovals(f.task.id)).toHaveLength(0);
      expect((await snapshot(f)).audit.some(row => row.action === "task.approval_requested")).toBe(false);
    } finally { release.release(); spy.mockRestore(); }
  });
});
