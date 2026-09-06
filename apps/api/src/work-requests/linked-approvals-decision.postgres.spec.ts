import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { linkedApprovalDecisionSchema, type AuthPrincipal, type RoleCode, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { GUARDS_METADATA, HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { LinkedApprovalsController } from "./linked-approvals.controller";
import { LinkedApprovalsService } from "./linked-approvals.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_decision",
  sourceConnectionString: process.env.BH103_LINKED_APPROVALS_POSTGRES_URL });
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const createInput = { title: "Synthetic decision", description: "Disposable approval context", requestedDecision: "Synthetic permission",
  approvalAuthorityType: "EXECUTIVE", blocksCompletion: true };
const gateBlocked = { status: 409, response: { error: "task_approval_gate_blocked" } };
function barrier() { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }

describe("Linked approval decision contract", () => {
  it("mounts a dedicated authenticated POST with HTTP 200", () => {
    const handler = LinkedApprovalsController.prototype.decide;
    expect(Reflect.getMetadata(PATH_METADATA, LinkedApprovalsController)).toBe("requests/tasks/:taskId/approvals");
    expect(Reflect.getMetadata(GUARDS_METADATA, LinkedApprovalsController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(":approvalId/decision");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200);
  });
  it.each([
    { decision: "OTHER" }, { decision: "REJECT" }, { decision: "REJECT", decisionReason: "  " },
    { decision: "REJECT", decisionReason: "No", fulfillmentAssigneeId: randomUUID() },
    { decision: "APPROVE", fulfillmentDueAt: "tomorrow" }, { decision: "APPROVE", fulfillmentDueAt: "2026-09-05T20:00:00" },
    { decision: "APPROVE", decisionReason: "x".repeat(2001) }, { decision: "APPROVE", sourceTaskId: randomUUID() },
  ])("rejects malformed/extra input %j", input => expect(linkedApprovalDecisionSchema.safeParse(input).success).toBe(false));
  it("trims reason and accepts explicit timezone offsets", () => {
    expect(linkedApprovalDecisionSchema.parse({ decision: "REJECT", decisionReason: "  No  " }).decisionReason).toBe("No");
    expect(linkedApprovalDecisionSchema.safeParse({ decision: "APPROVE", fulfillmentDueAt: "2099-09-05T20:00:00+03:00" }).success).toBe(true);
  });
});

describe.skipIf(!harness.target.allowed)("Phase C real disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let repo: WorkRequestsRepository;
  let audit: AuditService;
  let linked: LinkedApprovalsService;
  let work: WorkRequestsService;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_decision_behavior");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    audit = new AuditService(db);
    const catalog = new AdminTaskResponsibleDivisionRepository(db, repo);
    const eligibility = new AssignmentEligibilityRepository(db);
    const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
    linked = new LinkedApprovalsService(repo, catalog, new TaskManagementScopeAuthorization(new AuthorizationService()), audit, eligibility, identity);
    work = new WorkRequestsService(audit, new AuthorizationService(), new OrganizationService(), new OutboxService(db), repo, identity, undefined, catalog, eligibility);
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); });
  async function fixture() {
    const locationId = randomUUID();
    const divisionId = randomUUID();
    const fulfillmentDivisionId = randomUUID();
    await db.query("INSERT INTO locations(id,code,name) VALUES ($1,$2,'Synthetic location')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
    for (const id of [divisionId, fulfillmentDivisionId]) {
      await db.query("INSERT INTO divisions(id,code,name) VALUES ($1,$2,'Synthetic division')", [id, `D_${id.replaceAll("-", "").toUpperCase()}`]);
      await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES ($1,$2,$3)", [randomUUID(), locationId, id]);
    }
    async function actor(role: RoleCode): Promise<AuthPrincipal> {
      const userId = randomUUID();
      await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
        VALUES ($1,'Synthetic actor',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())`,
      [userId, `decision.${userId}`, JSON.stringify([role]), JSON.stringify([locationId])]);
      return { userId, displayName: "Synthetic actor", roles: [role], locationIds: [locationId] };
    }
    const executive = await actor("EXECUTIVE_MANAGER");
    const dm = await actor("DIVISION_MANAGER");
    const assignee = await actor("TECHNICAL");
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",
      [randomUUID(), assignee.userId, locationId, fulfillmentDivisionId]);
    const now = new Date(Date.now() - 60_000).toISOString();
    const request: WorkRequestDto = { id: randomUUID(), code: `BH-${randomUUID()}`, title: "Synthetic source", description: "Disposable",
      kind: "PROBLEM_REPORT", locationId, reporterId: executive.userId, status: "ASSIGNED", createdAt: now, updatedAt: now };
    const task: TaskDto = { id: randomUUID(), code: `BT-${randomUUID()}`, title: request.title, description: request.description,
      locationId, responsibleDivisionId: divisionId, sourceRequestId: request.id, sourceRequestCode: request.code,
      assigneeId: assignee.userId, assigneeName: "Synthetic actor", status: "ASSIGNED", dueAt: future(), blockedReviewAt: null, createdAt: now, updatedAt: now };
    request.assignedTaskId = task.id;
    await repo.save(request, randomUUID()); await repo.saveTask(task);
    return { locationId, divisionId, fulfillmentDivisionId, executive, dm, assignee, request, task };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const create = (f: Fixture, extra: Record<string, unknown> = {}) => linked.create(f.task.id, { ...createInput, ...extra }, randomUUID(), f.executive);
  const decision = (f: Fixture, id: string, input: Record<string, unknown> = { decision: "APPROVE" }, actor = f.executive) => linked.decide(f.task.id, id, input, actor);
  const fulfillmentInput = (f: Fixture) => ({ decision: "APPROVE", fulfillmentAssigneeId: f.assignee.userId, fulfillmentDueAt: future() });
  const scope = (f: Fixture, divisionId: string | null) => db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)", [randomUUID(), f.dm.userId, f.locationId, divisionId]);
  const gate = (f: Fixture) => repo.withTaskForUpdate(f.task.id, (_task, tx) => repo.assertCompletionGate(f.task.id, tx));
  async function snapshot(f: Fixture) {
    return {
      tasks: (await db.query("SELECT * FROM tasks WHERE location_id=$1 ORDER BY id", [f.locationId])).rows,
      requests: (await db.query("SELECT * FROM work_requests WHERE payload->>'locationId'=$1 ORDER BY id", [f.locationId])).rows,
      audit: await audit.list(), outbox: (await db.query("SELECT * FROM outbox_events ORDER BY id")).rows,
      notifications: (await db.query("SELECT * FROM manager_notifications ORDER BY id")).rows,
    };
  }
  async function approvalRow(id: string) { return (await db.query("SELECT * FROM work_requests WHERE id=$1", [id])).rows[0]!; }

  it.each(["SUBMITTED", "IN_REVIEW"])("Executive approves %s without fulfillment and satisfies gate", async status => {
    const f = await fixture(); const a = await create(f);
    if (status === "IN_REVIEW") await db.query("UPDATE work_requests SET payload=jsonb_set(payload,'{status}','\"IN_REVIEW\"') WHERE id=$1", [a.id]);
    await expect(gate(f)).rejects.toMatchObject(gateBlocked);
    const parentBefore = await repo.findTaskById(f.task.id);
    const result = await decision(f, a.id, { decision: "APPROVE", decisionReason: "  Agreed  " });
    expect(result).toMatchObject({ status: "APPROVED", decidedById: f.executive.userId, decisionReason: "Agreed", fulfillmentTask: null });
    const row = await approvalRow(a.id);
    expect(row.approval_decided_by_id).toBe(f.executive.userId);
    expect(new Date(row.approval_decided_at).toISOString()).toBe(result.decidedAt);
    expect(row.approval_decision_reason).toBe("Agreed");
    expect(await repo.findTaskById(f.task.id)).toEqual(parentBefore);
    expect((await db.query("SELECT id FROM tasks WHERE source_request_id=$1", [a.id])).rows).toHaveLength(0);
    await gate(f);
  });
  it("rejects with reason, no fulfillment, gate stays blocking", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const result = await decision(f, a.id, { decision: "REJECT", decisionReason: "Denied" });
    expect(result).toMatchObject({ status: "REJECTED", decisionReason: "Denied", decidedById: f.executive.userId, fulfillmentTask: null });
    expect((await db.query("SELECT id FROM tasks WHERE source_request_id=$1", [a.id])).rows).toHaveLength(0);
    await expect(gate(f)).rejects.toMatchObject(gateBlocked);
  });
  it.each(["dm-executive", "assignee", "wrong-scope", "location-wide", "membership-only", "inactive-scope", "inactive-actor", "stale-role", "stale-access", "inactive-location", "inactive-division", "inactive-mapping", "foreign-location"])("authority denial %s is atomic", async kind => {
    const f = await fixture();
    const a = await create(f, kind === "dm-executive" || kind === "assignee" ? {} : { approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId });
    let actor = kind === "assignee" ? f.assignee : f.dm;
    if (kind === "wrong-scope") await scope(f, f.fulfillmentDivisionId);
    else if (kind === "location-wide") { await scope(f, null); actor = { ...actor, roles: ["DIVISION_MANAGER", "LOCATION_MANAGER"] }; }
    else if (kind === "membership-only") await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)", [randomUUID(), f.dm.userId, f.locationId, f.divisionId]);
    else if (!["dm-executive", "assignee"].includes(kind)) await scope(f, f.divisionId);
    if (kind === "inactive-scope") await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.dm.userId]);
    if (kind === "inactive-actor") await db.query("UPDATE users SET active=false WHERE id=$1", [f.dm.userId]);
    if (kind === "stale-role") await db.query("UPDATE users SET roles='[\"LOCATION_MANAGER\"]'::jsonb WHERE id=$1", [f.dm.userId]);
    if (kind === "stale-access") await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.dm.userId]);
    if (kind === "inactive-location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.locationId]);
    if (kind === "inactive-division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.divisionId]);
    if (kind === "inactive-mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2", [f.locationId, f.divisionId]);
    if (kind === "foreign-location") actor = { ...actor, locationIds: [] };
    const before = await snapshot(f);
    await expect(decision(f, a.id, { decision: "APPROVE" }, actor)).rejects.toBeDefined();
    expect(await snapshot(f)).toEqual(before);
  });
  it("uses approval Division rather than parent Task Division", async () => {
    const f = await fixture(); await scope(f, f.fulfillmentDivisionId);
    const a = await create(f, { approvalAuthorityType: "DIVISION", approvalDivisionId: f.fulfillmentDivisionId });
    expect((await decision(f, a.id, { decision: "APPROVE" }, f.dm)).status).toBe("APPROVED");
  });
  it("DM needs both scopes to dispatch across Divisions", async () => {
    const f = await fixture(); await scope(f, f.divisionId);
    const a = await create(f, { approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId, fulfillmentDivisionId: f.fulfillmentDivisionId });
    const before = await snapshot(f);
    await expect(decision(f, a.id, fulfillmentInput(f), f.dm)).rejects.toMatchObject({ status: 403 });
    expect(await snapshot(f)).toEqual(before);
    await scope(f, f.fulfillmentDivisionId);
    expect((await decision(f, a.id, fulfillmentInput(f), f.dm)).fulfillmentTask).not.toBeNull();
  });
  it("Executive-only role cannot decide DIVISION authority, nor can mixed roles replace a missing exact scope", async () => {
    const f = await fixture(); const a = await create(f, { approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId, fulfillmentDivisionId: f.fulfillmentDivisionId });
    await expect(decision(f, a.id, fulfillmentInput(f))).rejects.toMatchObject({ status: 403 });
    await scope(f, f.divisionId);
    const mixed = { ...f.dm, roles: ["DIVISION_MANAGER", "EXECUTIVE_MANAGER"] as RoleCode[] };
    await expect(decision(f, a.id, fulfillmentInput(f), mixed)).rejects.toMatchObject({ status: 403 });
    expect((await approvalRow(a.id)).payload.status).toBe("SUBMITTED");
  });
  it("same-Division DM dispatch needs only one scope and allows eligible self-assignment", async () => {
    const f = await fixture(); await scope(f, f.fulfillmentDivisionId);
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)", [randomUUID(), f.dm.userId, f.locationId, f.fulfillmentDivisionId]);
    const a = await create(f, { approvalAuthorityType: "DIVISION", approvalDivisionId: f.fulfillmentDivisionId, fulfillmentDivisionId: f.fulfillmentDivisionId });
    const result = await decision(f, a.id, { ...fulfillmentInput(f), fulfillmentAssigneeId: f.dm.userId }, f.dm);
    expect((await repo.findTaskById(result.fulfillmentTask!.id))?.assigneeId).toBe(f.dm.userId);
  });
  it.each(["missing-member", "wrong-division", "wrong-location", "inactive-user", "inactive-membership", "inactive-mapping", "inactive-division", "inactive-location", "no-access", "external", "past-due", "no-due", "no-assignee", "bad-due"])("fulfillment denial %s has no partial data/events", async kind => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const input: Record<string, unknown> = fulfillmentInput(f);
    if (kind === "missing-member") await db.query("DELETE FROM user_location_divisions WHERE user_id=$1", [f.assignee.userId]);
    if (kind === "wrong-division") await db.query("UPDATE user_location_divisions SET division_id=$2 WHERE user_id=$1", [f.assignee.userId, f.divisionId]);
    if (kind === "wrong-location") {
      const other = await fixture();
      await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), other.locationId, f.fulfillmentDivisionId]);
      await db.query("UPDATE user_location_divisions SET location_id=$2 WHERE user_id=$1", [f.assignee.userId, other.locationId]);
      await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [f.assignee.userId, JSON.stringify([f.locationId, other.locationId])]);
    }
    if (kind === "inactive-user") await db.query("UPDATE users SET active=false WHERE id=$1", [f.assignee.userId]);
    if (kind === "inactive-membership") await db.query("UPDATE user_location_divisions SET active=false WHERE user_id=$1", [f.assignee.userId]);
    if (kind === "inactive-mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2", [f.locationId, f.fulfillmentDivisionId]);
    if (kind === "inactive-division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.fulfillmentDivisionId]);
    if (kind === "inactive-location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.locationId]);
    if (kind === "no-access") await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.assignee.userId]);
    if (kind === "external") await db.query("UPDATE users SET roles='[\"EXTERNAL_PARTNER\",\"TECHNICAL\"]'::jsonb WHERE id=$1", [f.assignee.userId]);
    if (kind === "past-due") input.fulfillmentDueAt = new Date(Date.now() - 60_000).toISOString();
    if (kind === "no-due") delete input.fulfillmentDueAt;
    if (kind === "no-assignee") delete input.fulfillmentAssigneeId;
    if (kind === "bad-due") input.fulfillmentDueAt = "invalid";
    const before = await snapshot(f);
    await expect(decision(f, a.id, input)).rejects.toBeDefined();
    expect(await snapshot(f)).toEqual(before);
  });
  it("does not accept fulfillment fields for approval without fulfillment Division", async () => {
    const f = await fixture(); const a = await create(f); const before = await snapshot(f);
    await expect(decision(f, a.id, fulfillmentInput(f))).rejects.toMatchObject({ status: 400 });
    expect(await snapshot(f)).toEqual(before);
  });
  it.each(["independent", "wrong-parent", "wrong-kind"])("rejects noncanonical relationship %s", async kind => {
    const f = await fixture(); const a = await create(f);
    let id = a.id;
    if (kind === "independent") { const request = { ...f.request, id: randomUUID(), kind: "APPROVAL_REQUEST" as const, status: "SUBMITTED" as const }; await repo.save(request, randomUUID()); id = request.id; }
    if (kind === "wrong-kind") id = f.request.id;
    const before = await snapshot(f);
    if (kind === "wrong-parent") { const other = await fixture(); await expect(linked.decide(other.task.id, id, { decision: "APPROVE" }, { ...f.executive, locationIds: [other.locationId] })).rejects.toMatchObject({ status: 404 }); }
    else await expect(decision(f, id)).rejects.toMatchObject({ status: 404 });
    expect((await approvalRow(a.id)).payload.status).toBe("SUBMITTED");
    if (kind !== "wrong-parent") expect(await snapshot(f)).toEqual(before);
  });
  it("creates one canonical Task and two safe audits without broad notification routing", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const before = await snapshot(f); const input = fulfillmentInput(f);
    const result = await decision(f, a.id, input);
    expect(result.status).toBe("APPROVED");
    const rows = (await db.query("SELECT * FROM tasks WHERE source_request_id=$1", [a.id])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fulfillment_approval_id: a.id, source_request_id: a.id, location_id: f.locationId, responsible_division_id: f.fulfillmentDivisionId, assignee_id: f.assignee.userId });
    expect(rows[0]!.payload).toMatchObject({ title: `Executare aprobare: ${a.title}`, description: a.description, sourceRequestCode: a.code, status: "ASSIGNED" });
    expect(new Date(rows[0]!.due_at).toISOString()).toBe(input.fulfillmentDueAt);
    const after = await snapshot(f);
    expect(after.audit.slice(before.audit.length).map(e => e.action)).toEqual(["task.approval_approved", "task.assigned"]);
    expect(JSON.stringify(after.audit.slice(before.audit.length))).not.toContain(createInput.description);
    expect(after.outbox).toEqual(before.outbox); expect(after.notifications).toEqual(before.notifications);
    await expect(gate(f)).rejects.toMatchObject(gateBlocked);
    const stable = await snapshot(f);
    await expect(decision(f, a.id, input)).rejects.toMatchObject({ status: 409 });
    await expect(decision(f, a.id, { decision: "REJECT", decisionReason: "Duplicate" })).rejects.toMatchObject({ status: 409 });
    expect(await snapshot(f)).toEqual(stable);
  });
  it.each(["first-audit", "second-audit"])("rolls back decision and fulfillment on %s failure", async kind => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId }); const before = await snapshot(f);
    const original = audit.record.bind(audit); let calls = 0;
    const spy = vi.spyOn(audit, "record").mockImplementation(async (event, tx) => {
      if (++calls === (kind === "first-audit" ? 1 : 2)) throw new Error("Synthetic audit failure");
      return original(event, tx);
    });
    try { await expect(decision(f, a.id, fulfillmentInput(f))).rejects.toThrow("Synthetic audit failure"); }
    finally { spy.mockRestore(); }
    expect(await snapshot(f)).toEqual(before);
  });
  it("reject audit failure rolls back metadata and does not consume the pending decision", async () => {
    const f = await fixture(); const a = await create(f); const before = await snapshot(f);
    const spy = vi.spyOn(audit, "record").mockRejectedValueOnce(new Error("Synthetic reject audit failure"));
    try { await expect(decision(f, a.id, { decision: "REJECT", decisionReason: "Denied" })).rejects.toThrow("Synthetic reject audit failure"); }
    finally { spy.mockRestore(); }
    expect(await snapshot(f)).toEqual(before);
    await decision(f, a.id, { decision: "REJECT", decisionReason: "Denied" });
    const stable = await snapshot(f);
    await expect(decision(f, a.id)).rejects.toMatchObject({ status: 409 });
    expect(await snapshot(f)).toEqual(stable);
  });
  it("DB fulfillment uniqueness conflict is a safe 409 and rolls back approval + events", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const original = repo.nextTaskCode.bind(repo);
    const spy = vi.spyOn(repo, "nextTaskCode").mockImplementationOnce(async tx => {
      const code = await original(tx);
      // Synthetic racing insert into the same disposable transaction, after validation.
      await tx!.query(`INSERT INTO tasks(id,source_request_id,fulfillment_approval_id,location_id,assignee_id,responsible_division_id,payload,created_at,updated_at)
        VALUES($1,$2,$2,$3,$4,$5,$6::jsonb,now(),now())`,
      [randomUUID(), a.id, f.locationId, f.assignee.userId, f.fulfillmentDivisionId, JSON.stringify({ ...f.task, sourceRequestId: a.id })]);
      return code;
    });
    const before = await snapshot(f);
    try { await expect(decision(f, a.id, fulfillmentInput(f))).rejects.toMatchObject({ status: 409, response: { error: "linked_approval_fulfillment_conflict" } }); }
    finally { spy.mockRestore(); }
    expect(await snapshot(f)).toEqual(before);
  });
  it("serializes concurrent APPROVE into one Task and one decision audit", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId }); const input = fulfillmentInput(f);
    const entered = barrier(); const release = barrier(); const original = repo.lockLinkedApproval.bind(repo);
    const spy = vi.spyOn(repo, "lockLinkedApproval").mockImplementationOnce(async (...args) => { const locked = await original(...args); entered.release(); await release.promise; return locked; });
    const first = decision(f, a.id, input); await entered.promise;
    const second = decision(f, a.id, input); release.release();
    const results = await Promise.allSettled([first, second]); spy.mockRestore();
    expect(results.map(r => r.status)).toEqual(["fulfilled", "rejected"]);
    expect((results[1] as PromiseRejectedResult).reason).toMatchObject({ status: 409 });
    expect((await db.query("SELECT id FROM tasks WHERE fulfillment_approval_id=$1", [a.id])).rows).toHaveLength(1);
    expect((await audit.list()).filter(e => e.action === "task.approval_approved" && e.resourceId === f.task.id)).toHaveLength(1);
  });
  it.each(["decision-first", "completion-first"])("decision vs parent completion lock order %s", async order => {
    const f = await fixture(); const a = await create(f); const entered = barrier(); const release = barrier();
    if (order === "decision-first") {
      const original = repo.lockLinkedApproval.bind(repo);
      const spy = vi.spyOn(repo, "lockLinkedApproval").mockImplementationOnce(async (...args) => { const locked = await original(...args); entered.release(); await release.promise; return locked; });
      const approve = decision(f, a.id); await entered.promise;
      const close = work.adminCloseTask(f.task.id, { closureReason: "Synthetic close" }, f.executive); release.release();
      await approve; expect((await close).status).toBe("ADMIN_CLOSED"); spy.mockRestore();
    } else {
      const close = repo.adminCloseTask({ taskId: f.task.id, actorId: f.executive.userId, closureReason: "Synthetic close", expectedTaskUpdatedAt: f.task.updatedAt,
        authorizeTaskWrite: async () => { entered.release(); await release.promise; } });
      const rejected = expect(close).rejects.toMatchObject(gateBlocked); await entered.promise;
      const approve = decision(f, a.id); release.release(); await rejected; await approve;
      expect((await repo.findTaskById(f.task.id))?.status).toBe("ASSIGNED");
    }
  });
  it("preserves APPROVED through acknowledge/start/resolve/verify and gates only verified fulfillment", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const result = await decision(f, a.id, fulfillmentInput(f)); const id = result.fulfillmentTask!.id;
    const approved = await approvalRow(a.id);
    for (const action of ["ACKNOWLEDGE", "START", "RESOLVE"] as const) {
      await work.transitionTask(id, { action, ...(action === "RESOLVE" ? { note: "Synthetic resolution" } : {}) }, f.assignee);
      expect(await approvalRow(a.id)).toEqual(approved);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
    }
    await work.verifyTaskResolution(id, { action: "CONFIRM_CLOSE", reason: "Synthetic verification" }, f.executive);
    expect(await approvalRow(a.id)).toEqual(approved); await gate(f);
    expect((await linked.list(f.task.id, f.executive))[0]?.fulfillmentTask).toMatchObject({ status: "RESOLVED", managerDecision: "CLOSED" });
  });
  it("preserves approval across block/resume/reassign/admin-close; admin-close never satisfies gate", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const result = await decision(f, a.id, fulfillmentInput(f)); const id = result.fulfillmentTask!.id; const approved = await approvalRow(a.id);
    await work.transitionTask(id, { action: "ACKNOWLEDGE" }, f.assignee);
    await work.transitionTask(id, { action: "BLOCK", note: "Synthetic block" }, f.assignee);
    expect(await approvalRow(a.id)).toEqual(approved);
    await work.transitionTask(id, { action: "RESUME", dueAt: future() }, f.assignee);
    expect(await approvalRow(a.id)).toEqual(approved);
    // Resume-plan lock is covered separately; admin-close a second fresh fulfillment.
    const b = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const second = await decision(f, b.id, fulfillmentInput(f));
    await work.reassignTask(second.fulfillmentTask!.id, { assigneeId: f.assignee.userId, dueAt: future() }, f.executive);
    const stable = await approvalRow(b.id);
    await work.adminCloseTask(second.fulfillmentTask!.id, { closureReason: "Synthetic close" }, f.executive);
    expect(await approvalRow(b.id)).toEqual(stable); expect(stable.payload.status).toBe("APPROVED");
    await expect(gate(f)).rejects.toMatchObject(gateBlocked);
  });
  it("resume-plan assignee change and reopen keep the source approval immutable", async () => {
    const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId });
    const result = await decision(f, a.id, fulfillmentInput(f)); const id = result.fulfillmentTask!.id; const approved = await approvalRow(a.id);
    await work.transitionTask(id, { action: "ACKNOWLEDGE" }, f.assignee);
    await work.transitionTask(id, { action: "BLOCK", note: "Synthetic block" }, f.assignee);
    await work.transitionTask(id, { action: "RESUME", dueAt: future() }, f.assignee);
    const notification = (await repo.findLatestTaskResumeNotification(id))!;
    const current = (await repo.findTaskById(id))!;
    await work.decideTaskResumePlan(id, { assigneeId: f.executive.userId, dueAt: future(), expectedTaskUpdatedAt: current.updatedAt, resumeNotificationId: notification.id }, f.executive);
    expect(await approvalRow(a.id)).toEqual(approved);
    for (const action of ["ACKNOWLEDGE", "START", "RESOLVE"] as const) await work.transitionTask(id, { action, ...(action === "RESOLVE" ? { note: "Synthetic" } : {}) }, f.executive);
    // A different manager may reopen the resolution under the existing verification rules.
    await work.verifyTaskResolution(id, { action: "REOPEN", reason: "Synthetic reopen" }, f.dm);
    expect(await approvalRow(a.id)).toEqual(approved);
    expect((await repo.findTaskById(id))?.status).toBe("IN_PROGRESS");
    await expect(gate(f)).rejects.toMatchObject(gateBlocked);
  });
  it("leaves independent review available and denies both legacy linked decisions", async () => {
    const f = await fixture(); const a = await create(f);
    await expect(work.takeForReview(a.id, f.executive)).rejects.toMatchObject({ response: { error: "linked_approval_decision_not_available" } });
    await expect(work.decideReview(a.id, {}, f.executive)).rejects.toMatchObject({ response: { error: "linked_approval_decision_not_available" } });
    const independent: WorkRequestDto = { ...f.request, id: randomUUID(), kind: "APPROVAL_REQUEST", status: "SUBMITTED" };
    await repo.save(independent, randomUUID());
    expect((await work.takeForReview(independent.id, f.executive)).status).toBe("IN_REVIEW");
    for (const id of [independent.id, a.id]) {
      await expect(work.assignDirectly(id, { assigneeId: f.assignee.userId, dueAt: future(), responsibleDivisionId: f.fulfillmentDivisionId }, f.executive)).rejects.toBeDefined();
      expect((await db.query("SELECT id FROM tasks WHERE source_request_id=$1", [id])).rows).toHaveLength(0);
    }
  });
});
