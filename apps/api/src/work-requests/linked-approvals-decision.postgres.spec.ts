import { seedLegacyLinkedApproval } from "../../test/legacy-linked-approval-fixture";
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
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { derivePushPayload, revalidationFailure } from "../push/push-delivery.service";
import type { LifecycleOutboxEvent } from "../push/push-delivery.types";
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
  let outbox: OutboxService;
  let linked: LinkedApprovalsService;
  let work: WorkRequestsService;
  let catalog: AdminTaskResponsibleDivisionRepository;
  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_decision_behavior");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString, API_SCHEMA_POLICY: "apply" }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    audit = new AuditService(db);
    outbox = new OutboxService(db);
    catalog = new AdminTaskResponsibleDivisionRepository(db, repo);
    const eligibility = new AssignmentEligibilityRepository(db);
    const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
    linked = new LinkedApprovalsService(repo, catalog, new TaskManagementScopeAuthorization(new AuthorizationService()), audit, eligibility, identity);
    work = new WorkRequestsService(audit, new AuthorizationService(), new OrganizationService(), outbox, repo, identity, undefined, catalog, eligibility);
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
  const create = (f: Fixture, extra: Record<string, unknown> = {}) => seedLegacyLinkedApproval(repo, catalog, audit, f.task, f.assignee, { ...createInput, ...extra });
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

  describe("Executive-first workflow on real PostgreSQL", () => {
    const newApproval = async (f: Fixture, key = randomUUID()) => {
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      return linked.create(f.task.id, createInput, key, f.assignee);
    };
    const followUp = (f: Fixture) => ({ ...fulfillmentInput(f), fulfillmentDivisionId: f.fulfillmentDivisionId });

    describe("fulfillment execution Slice C", () => {
      async function childFixture() {
        const f = await fixture();
        const a = await newApproval(f);
        const approved = await decision(f, a.id, followUp(f));
        const child = (await repo.findTaskById(approved.fulfillmentTask!.id))!;
        return { f, a, child };
      }

      it("projects canonical linkage on reads and writes, ignoring title and forged JSON hints", async () => {
        const { f, a, child } = await childFixture();
        expect(child.fulfillmentApprovalId).toBe(a.id);
        await db.query("UPDATE tasks SET payload=payload || $2::jsonb WHERE id=$1", [child.id,
          JSON.stringify({ title: "Ordinary looking title", fulfillmentApprovalId: randomUUID() })]);
        await db.query("UPDATE tasks SET payload=payload || $2::jsonb WHERE id=$1", [f.task.id,
          JSON.stringify({ title: "Executare aprobare: same words", fulfillmentApprovalId: a.id })]);
        expect((await repo.findTaskById(child.id))?.fulfillmentApprovalId).toBe(a.id);
        expect((await repo.findTaskById(f.task.id))?.fulfillmentApprovalId).toBeUndefined();
        expect((await repo.listTasks()).find(t => t.id === child.id)?.fulfillmentApprovalId).toBe(a.id);
        const taken = await work.transitionTask(child.id, { action: "ACKNOWLEDGE" }, f.assignee);
        expect(taken.fulfillmentApprovalId).toBe(a.id);
        expect((await db.query("SELECT payload FROM tasks WHERE id=$1", [child.id])).rows[0]!.payload)
          .not.toHaveProperty("fulfillmentApprovalId");
      });

      it("requires takeover and resolution text, then resolves directly for manager verification", async () => {
        const { f, a, child } = await childFixture();
        await expect(work.transitionTask(child.id, { action: "RESOLVE", note: "Implemented" }, f.assignee)).rejects.toMatchObject({ status: 409 });
        await work.transitionTask(child.id, { action: "ACKNOWLEDGE" }, f.assignee);
        await expect(work.transitionTask(child.id, { action: "RESOLVE", note: " " }, f.assignee)).rejects.toMatchObject({ status: 400 });
        const resolved = await work.transitionTask(child.id, { action: "RESOLVE", note: "Applied the approved action" }, f.assignee);
        expect(resolved).toMatchObject({ status: "RESOLVED", fulfillmentApprovalId: a.id, resolutionNotes: "Applied the approved action" });
        expect(resolved.managerDecision).not.toBe("CLOSED");
        await expect(gate(f)).rejects.toMatchObject(gateBlocked);
        await work.verifyTaskResolution(child.id, { action: "CONFIRM_CLOSE", reason: "Implementation verified" }, f.executive);
        await expect(gate(f)).resolves.toBeUndefined();
        await expect(work.transitionTask(f.task.id, { action: "RESOLVE", note: "Normal task still needs START" }, f.assignee)).rejects.toMatchObject({ status: 409 });
      });

      it("denies manual overdue blockage before takeover at service and locked repository boundaries", async () => {
        const { f, child } = await childFixture();
        const overdue = await repo.updateTask({ ...child, dueAt: new Date(Date.now() - 60_000).toISOString() });
        const before = await snapshot(f);
        await expect(work.transitionTask(child.id, { action: "BLOCK", note: "Cannot implement" }, f.assignee)).rejects.toMatchObject({ status: 409 });
        await expect(repo.blockTask({ actorId: f.assignee.userId, taskId: child.id,
          expectedTaskUpdatedAt: overdue.updatedAt, note: "Crafted manual call", initialReviewHours: 2 })).rejects.toThrow();
        expect(await snapshot(f)).toEqual(before);
        await work.transitionTask(child.id, { action: "ACKNOWLEDGE" }, f.assignee);
        const blocked = await work.transitionTask(child.id, { action: "BLOCK", note: "Cannot implement" }, f.assignee);
        expect(blocked).toMatchObject({ status: "BLOCKED", blockReason: "Cannot implement", fulfillmentApprovalId: child.fulfillmentApprovalId });
        expect(blocked.blockedReviewAt).toBeTruthy();
        const resumed = await work.transitionTask(child.id, { action: "RESUME", dueAt: future() }, f.assignee);
        expect(resumed).toMatchObject({ status: "IN_PROGRESS", fulfillmentApprovalId: child.fulfillmentApprovalId });
      });

      it("preserves recursive approval rejection and management-only reassignment recovery", async () => {
        const { f, a, child } = await childFixture();
        await work.transitionTask(child.id, { action: "ACKNOWLEDGE" }, f.assignee);
        await expect(linked.create(child.id, createInput, randomUUID(), f.assignee))
          .rejects.toMatchObject({ response: { error: "linked_approval_recursive_parent" } });
        await expect(work.reassignTask(child.id, { operationId: randomUUID(), assigneeId: f.executive.userId, dueAt: future() }, f.assignee)).rejects.toMatchObject({ status: 403 });
        await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",
          [randomUUID(), f.executive.userId, f.locationId, f.fulfillmentDivisionId]);
        const reassigned = await work.reassignTask(child.id, { operationId: randomUUID(), assigneeId: f.executive.userId, dueAt: future() }, f.executive);
        expect(reassigned).toMatchObject({ status: "ASSIGNED", assigneeId: f.executive.userId, fulfillmentApprovalId: a.id });
        expect(reassigned.acknowledgedAt).toBeUndefined();
        await expect(work.transitionTask(child.id, { action: "RESOLVE", note: "Stale takeover" }, f.executive)).rejects.toMatchObject({ status: 409 });
      });
    });

    it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("requires actual current takeover in %s", async status => {
      const f = await fixture();
      await repo.updateTask({ ...f.task, status, acknowledgedAt: undefined });
      const before = await snapshot(f);
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.assignee))
        .rejects.toMatchObject({ response: { error: "linked_approval_takeover_required" } });
      expect(await snapshot(f)).toEqual(before);
      const taken = await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      expect(taken.status).toBe(status === "ASSIGNED" ? "ACKNOWLEDGED" : status);
      expect(taken.acknowledgedAt).toBeTruthy();
      const approval = await linked.create(f.task.id, createInput, randomUUID(), f.assignee);
      expect(approval).toMatchObject({ linkedApprovalWorkflow: "EXECUTIVE_FIRST", approvalAuthorityType: "EXECUTIVE",
        approvalDivision: null, fulfillmentDivision: null });
    });

    it("explicit takeover of overdue blocked assignment preserves its blockage and deadline", async () => {
      const f = await fixture();
      const overdue = { ...f.task, dueAt: new Date(Date.now() - 60_000).toISOString() };
      await repo.updateTask(overdue);
      await work.transitionTask(f.task.id, { action: "BLOCK", note: "Overdue before takeover" }, f.assignee);
      const blocked = (await repo.findTaskById(f.task.id))!;
      expect(blocked.acknowledgedAt).toBeUndefined();
      const taken = await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      expect(taken).toMatchObject({ status: "BLOCKED", dueAt: overdue.dueAt, blockReason: blocked.blockReason, blockedAt: blocked.blockedAt });
      expect(taken.acknowledgedAt).toBeTruthy();
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.assignee)).resolves.toMatchObject({ status: "SUBMITTED" });
    });

    it.each(["executive", "dm"] as const)("non-assignee %s cannot create despite decision/read authority", async role => {
      const f = await fixture();
      await scope(f, f.divisionId);
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      await expect(linked.create(f.task.id, createInput, randomUUID(), f[role])).rejects.toMatchObject({ status: 403 });
      expect(await repo.listLinkedApprovals(f.task.id)).toEqual([]);
    });

    it.each(["authority", "approvalDivision", "fulfillment"])("rejects crafted creation %s without writes", async field => {
      const f = await fixture();
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      const extra = field === "authority" ? { approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId }
        : field === "approvalDivision" ? { approvalDivisionId: f.divisionId } : { fulfillmentDivisionId: f.fulfillmentDivisionId };
      const before = await snapshot(f);
      await expect(linked.create(f.task.id, { ...createInput, ...extra }, randomUUID(), f.assignee)).rejects.toMatchObject({ status: 400 });
      expect(await snapshot(f)).toEqual(before);
    });

    it("safe compatibility fields and omitted routing both resolve to Executive", async () => {
      const f = await fixture();
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      const { approvalAuthorityType: _ignored, ...minimal } = createInput;
      for (const input of [minimal, { ...createInput, approvalDivisionId: null, fulfillmentDivisionId: null }]) {
        expect(await linked.create(f.task.id, input, randomUUID(), f.assignee)).toMatchObject({
          approvalAuthorityType: "EXECUTIVE", approvalDivision: null, fulfillmentDivision: null });
      }
    });

    it.each(["inactive", "location-revoked"])("creation rechecks canonical actor access after %s", async change => {
      const f = await fixture();
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
      if (change === "inactive") await db.query("UPDATE users SET active=false WHERE id=$1", [f.assignee.userId]);
      else await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.assignee.userId]);
      const before = await snapshot(f);
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.assignee)).rejects.toMatchObject({ status: 403 });
      expect(await snapshot(f)).toEqual(before);
    });

    it("reassignment clears takeover and rejects stale previous assignee", async () => {
      const f = await fixture();
      await newApproval(f);
      await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",
        [randomUUID(), f.executive.userId, f.locationId, f.divisionId]);
      const reassigned = await work.reassignTask(f.task.id, { operationId: randomUUID(), assigneeId: f.executive.userId, dueAt: future() }, f.executive);
      expect(reassigned.acknowledgedAt).toBeUndefined();
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.assignee)).rejects.toMatchObject({ status: 403 });
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.executive)).rejects.toMatchObject({ status: 409 });
      await work.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.executive);
      await expect(linked.create(f.task.id, createInput, randomUUID(), f.executive)).resolves.toMatchObject({ status: "SUBMITTED" });
    });

    it("no follow-up satisfies the gate and persists audit/events without a child", async () => {
      const f = await fixture(); const a = await newApproval(f);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      const approved = await decision(f, a.id, { decision: "APPROVE", fulfillmentDivisionId: null });
      expect(approved).toMatchObject({ status: "APPROVED", fulfillmentDivision: null, fulfillmentTask: null });
      await expect(gate(f)).resolves.toBeUndefined();
      expect((await db.query("SELECT id FROM tasks WHERE fulfillment_approval_id=$1", [a.id])).rows).toHaveLength(0);
      expect((await db.query("SELECT id FROM outbox_events WHERE aggregate_id=$1 AND event_type='request.review_decided'", [a.id])).rows).toHaveLength(1);
      expect((await audit.list()).some(e => e.action === "task.approval_approved" && e.resourceId === f.task.id)).toBe(true);
    });

    it("decision-time follow-up retains original creation idempotency and blocks until verified CLOSED", async () => {
      const f = await fixture(); const key = randomUUID(); const a = await newApproval(f, key);
      const approved = await decision(f, a.id, followUp(f));
      expect(approved.fulfillmentDivision?.id).toBe(f.fulfillmentDivisionId);
      expect(await linked.create(f.task.id, createInput, key, f.assignee)).toEqual(approved);
      expect(await repo.listLinkedApprovals(f.task.id)).toHaveLength(1);
      const child = approved.fulfillmentTask!.id;
      expect((await db.query("SELECT id FROM tasks WHERE fulfillment_approval_id=$1", [a.id])).rows).toHaveLength(1);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      for (const action of ["ACKNOWLEDGE", "START", "RESOLVE"] as const) {
        await work.transitionTask(child, { action, ...(action === "RESOLVE" ? { note: "Completed follow-up" } : {}) }, f.assignee);
        await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      }
      await work.verifyTaskResolution(child, { action: "CONFIRM_CLOSE", reason: "Verified follow-up" }, f.executive);
      await expect(gate(f)).resolves.toBeUndefined();
      const events = await db.query("SELECT event_type FROM outbox_events WHERE aggregate_id=$1", [child]);
      expect(events.rows.some(e => e.event_type === "task.assigned")).toBe(true);
    });

    it.each(["division", "inactive", "mapping", "wrong-location", "assignee", "past", "invalid-date"])("invalid follow-up %s rolls back all effects", async kind => {
      const f = await fixture(); const a = await newApproval(f); const input = followUp(f);
      if (kind === "division") input.fulfillmentDivisionId = randomUUID();
      if (kind === "inactive") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.fulfillmentDivisionId]);
      if (kind === "mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2", [f.locationId, f.fulfillmentDivisionId]);
      if (kind === "wrong-location") input.fulfillmentDivisionId = (await fixture()).divisionId;
      if (kind === "assignee") input.fulfillmentAssigneeId = f.executive.userId;
      if (kind === "past") input.fulfillmentDueAt = new Date(Date.now() - 1_000).toISOString();
      if (kind === "invalid-date") input.fulfillmentDueAt = "tomorrow";
      const before = await snapshot(f);
      await expect(decision(f, a.id, input)).rejects.toBeDefined();
      expect(await snapshot(f)).toEqual(before);
    });

    it("decision options authorize the specific approval and selected location/division", async () => {
      const f = await fixture(); const a = await newApproval(f);
      await expect(linked.decisionOptions(f.task.id, a.id, undefined, f.assignee)).rejects.toMatchObject({ status: 403 });
      await expect(linked.decisionOptions(f.task.id, a.id, undefined, f.dm)).rejects.toMatchObject({ status: 403 });
      const options = await linked.decisionOptions(f.task.id, a.id, f.fulfillmentDivisionId, f.executive);
      expect(options.divisions.map(d => d.divisionId)).toContain(f.fulfillmentDivisionId);
      expect(options.assignees.map(u => u.userId)).toEqual([f.assignee.userId]);
      await expect(linked.decisionOptions(f.task.id, a.id, (await fixture()).divisionId, f.executive)).rejects.toMatchObject({ status: 409 });
    });

    it.each(["audit", "outbox"])("new follow-up rolls back Division, decision and child on %s failure", async failure => {
      const f = await fixture(); const a = await newApproval(f); const before = await snapshot(f);
      const spy = failure === "audit" ? vi.spyOn(audit, "recordMany").mockRejectedValueOnce(new Error("Synthetic write failure"))
        : vi.spyOn(repo, "publishLinkedEvents").mockRejectedValueOnce(new Error("Synthetic write failure"));
      try { await expect(decision(f, a.id, followUp(f))).rejects.toThrow("Synthetic write failure"); }
      finally { spy.mockRestore(); }
      expect(await snapshot(f)).toEqual(before);
    });

    it("new decisions deny unauthorized actors and reject missing or mixed follow-up choices", async () => {
      const f = await fixture(); const a = await newApproval(f); const before = await snapshot(f);
      for (const actor of [f.assignee, f.dm]) {
        await expect(decision(f, a.id, { decision: "APPROVE", fulfillmentDivisionId: null }, actor)).rejects.toMatchObject({ status: 403 });
      }
      for (const input of [{ decision: "APPROVE" }, { ...fulfillmentInput(f), fulfillmentDivisionId: null }]) {
        await expect(decision(f, a.id, input)).rejects.toMatchObject({ status: 400 });
      }
      expect(await snapshot(f)).toEqual(before);
    });

    it("multiple Executives share one approval; overlapping decisions produce one child", async () => {
      const f = await fixture(); const other = (await fixture()).executive;
      other.locationIds = [f.locationId];
      await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [other.userId, JSON.stringify(other.locationIds)]);
      const a = await newApproval(f);
      const pushRepo = new PushDeliveryRepository(db);
      const resolver = new PushRecipientResolver(new AuthorizationService(), pushRepo);
      const event = (await db.query("SELECT id,event_type,aggregate_id,payload FROM outbox_events WHERE aggregate_id=$1 AND event_type='request.created'", [a.id])).rows[0]!;
      const recipients = await resolver.resolveRequest({ id: event.id, type: event.event_type, aggregateId: event.aggregate_id, payload: event.payload } as LifecycleOutboxEvent, (await pushRepo.findRequest(a.id))!);
      expect(new Set(recipients)).toEqual(new Set([f.executive.userId, other.userId]));
      const entered = barrier(), release = barrier(); const original = repo.lockLinkedApproval.bind(repo);
      const spy = vi.spyOn(repo, "lockLinkedApproval").mockImplementationOnce(async (...args) => {
        const row = await original(...args); entered.release(); await release.promise; return row;
      });
      const first = decision(f, a.id, followUp(f)); await entered.promise;
      const second = decision(f, a.id, followUp(f), other); release.release();
      const results = await Promise.allSettled([first, second]); spy.mockRestore();
      expect(results.map(r => r.status)).toEqual(["fulfilled", "rejected"]);
      expect((await db.query("SELECT id FROM tasks WHERE fulfillment_approval_id=$1", [a.id])).rows).toHaveLength(1);
      expect(await repo.listLinkedApprovals(f.task.id)).toHaveLength(1);
    });

    it("new rejection/revision retains server routing and supersession while rejecting injected follow-up", async () => {
      const f = await fixture(); const a = await newApproval(f);
      await expect(decision(f, a.id, { ...followUp(f), decision: "REJECT", decisionReason: "No" })).rejects.toMatchObject({ status: 400 });
      await decision(f, a.id, { decision: "REJECT", decisionReason: "Revise" });
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      const revision = { title: "Revised title", description: a.description, requestedDecision: a.requestedDecision };
      await expect(linked.supersede(f.task.id, a.id, { ...revision, fulfillmentDivisionId: f.fulfillmentDivisionId }, randomUUID(), f.assignee)).rejects.toMatchObject({ status: 400 });
      const next = await linked.supersede(f.task.id, a.id, revision, randomUUID(), f.assignee);
      expect(next).toMatchObject({ linkedApprovalWorkflow: "EXECUTIVE_FIRST", approvalAuthorityType: "EXECUTIVE", approvalDivision: null, fulfillmentDivision: null });
      await decision(f, next.id, { decision: "APPROVE", fulfillmentDivisionId: null });
      await expect(gate(f)).resolves.toBeUndefined();
    });
  });

  describe("Phase D supersession and scoped notifications", () => {
    it.each(["APPROVE","REJECT"])("%s notification is personal to non-manager requester",async action=>{
      const f=await fixture();const a=await seedLegacyLinkedApproval(repo,catalog,audit,f.task,f.assignee,createInput);
      await decision(f,a.id,{decision:action,...(action==="REJECT"?{decisionReason:"Synthetic"}:{})});
      const pushRepo=new PushDeliveryRepository(db);const resolver=new PushRecipientResolver(new AuthorizationService(),pushRepo);
      expect(await resolver.resolveRequest(await source(a.id,"request.review_decided"),(await pushRepo.findRequest(a.id))!)).toEqual([f.assignee.userId]);
      const inbox=await work.listInbox(f.assignee);expect(inbox.find(r=>r.id===a.id)?.decisionReadAt).toBeUndefined();
      expect((await work.listInbox(f.dm)).some(r=>r.id===a.id)).toBe(false);
      const seen=await work.markDecisionRead(a.id,f.assignee);expect(seen.decisionReadAt).toEqual(expect.any(String));
      expect((await work.listInbox(f.assignee)).find(r=>r.id===a.id)?.decisionReadAt).toBe(seen.decisionReadAt);
    });
    it("fulfillment verification and personal event roll back together if event persistence fails",async()=>{
      const f=await fixture();const a=await create(f,{fulfillmentDivisionId:f.fulfillmentDivisionId});
      const approved=await decision(f,a.id,fulfillmentInput(f));const id=approved.fulfillmentTask!.id;
      for(const action of ["ACKNOWLEDGE","START","RESOLVE"] as const)await work.transitionTask(id,{action,...(action==="RESOLVE"?{note:"Synthetic"}:{})},f.assignee);
      const before=await snapshot(f);const spy=vi.spyOn(repo,"publishLinkedEvents").mockRejectedValueOnce(new Error("Synthetic delivery failure"));
      await expect(work.verifyTaskResolution(id,{action:"CONFIRM_CLOSE",reason:"Synthetic"},f.executive)).rejects.toThrow("Synthetic delivery failure");
      spy.mockRestore();expect(await snapshot(f)).toEqual(before);
    });
    it("fulfillment completion rolls back when the final task event cannot be persisted",async()=>{
      const f=await fixture();const a=await create(f,{fulfillmentDivisionId:f.fulfillmentDivisionId});
      const approved=await decision(f,a.id,fulfillmentInput(f));
      if (!approved.fulfillmentTask) throw new Error("Synthetic fulfillment task missing");
      const id=approved.fulfillmentTask.id;
      for(const action of ["ACKNOWLEDGE","START","RESOLVE"] as const)await work.transitionTask(id,{action,...(action==="RESOLVE"?{note:"Synthetic"}:{})},f.assignee);
      const before=await snapshot(f);const append=outbox.append.bind(outbox);
      const spy=vi.spyOn(outbox,"append").mockImplementation(async(event,tx)=>{
        if(event.type==="task.closed")throw new Error("Synthetic final outbox failure");
        return append(event,tx);
      });
      await expect(work.verifyTaskResolution(id,{action:"CONFIRM_CLOSE",reason:"Synthetic"},f.executive)).rejects.toThrow("Synthetic final outbox failure");
      spy.mockRestore();expect(await snapshot(f)).toEqual(before);
    });
    it("decision, child, audit and personal/assignment events roll back together",async()=>{
      const f=await fixture();const a=await create(f,{fulfillmentDivisionId:f.fulfillmentDivisionId});const before=await snapshot(f);
      const spy=vi.spyOn(repo,"publishLinkedEvents").mockRejectedValueOnce(new Error("Synthetic event failure"));
      await expect(decision(f,a.id,fulfillmentInput(f))).rejects.toThrow("Synthetic event failure");spy.mockRestore();
      expect(await snapshot(f)).toEqual(before);
    });
    it("revocation removes Inbox and suppresses a genuinely queued push at delivery time", async()=>{
      const f=await fixture();await scope(f,f.divisionId);
      const a=await create(f,{approvalAuthorityType:"DIVISION",approvalDivisionId:f.divisionId});
      const pushRepo=new PushDeliveryRepository(db);
      const event=await source(a.id,"request.created");const derived=derivePushPayload(event,f.dm.userId)!;
      const subId=randomUUID();const endpoint=`https://push.example.test/${subId}`;
      await db.query(`INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
        VALUES ($1,$2,$3,$4::jsonb,now(),now())`,[subId,endpoint,f.dm.userId,JSON.stringify({keys:{auth:"synthetic",p256dh:"synthetic"}})]);
      await pushRepo.insertDerivedEvent(event,f.dm.userId,derived.eventType,derived.payload);
      const outboxId=(await db.query<{id:string}>("SELECT id FROM outbox_events WHERE payload->>'sourceEventId'=$1",[event.id])).rows[0]!.id;
      expect(await pushRepo.materializeDeliveries(outboxId,f.dm.userId)).toBe(1);
      const worker=randomUUID();const claim=(await pushRepo.claimDeliveries(worker,100,90)).find(c=>c.outboxEventId===outboxId)!;
      const before=await pushRepo.loadDeliveryContext(claim,worker);
      expect(before?.linkedAuthorityAllowed).toBe(true);
      expect(revalidationFailure(before!,new AuthorizationService())).toBeNull();
      expect((await work.listInbox(f.dm)).map(r=>r.id)).toContain(a.id);
      await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1",[f.dm.userId]);
      expect((await work.listInbox(f.dm)).map(r=>r.id)).not.toContain(a.id);
      const after=await pushRepo.loadDeliveryContext(claim,worker);
      expect(after?.linkedAuthorityAllowed).toBe(false);
      const reason=revalidationFailure(after!,new AuthorizationService());
      expect(reason).toBe("REQUEST_REVIEW_STATE_CHANGED");
      await pushRepo.cancelDelivery(claim.deliveryId,worker,reason!);
      expect((await db.query<{status:string}>("SELECT status FROM push_deliveries WHERE id=$1",[claim.deliveryId])).rows[0]?.status).toBe("CANCELLED");
      await expect(decision(f,a.id,{decision:"REJECT",decisionReason:"Synthetic"},f.dm)).rejects.toMatchObject({status:403});
    });
    const revised = { title: "Synthetic revised title", description: "Synthetic revised description", requestedDecision: "Synthetic revised decision" };
    const reject = (f: Fixture, id: string) => decision(f, id, { decision: "REJECT", decisionReason: "Synthetic reason" });
    const supersede = (f: Fixture, id: string, key = randomUUID(), actor = f.assignee) => linked.supersede(f.task.id, id, revised, key, actor);
    async function events(id: string) {
      return (await db.query<{id:string;event_type:string;payload:Record<string,unknown>;occurred_at:Date}>(
        "SELECT id,event_type,payload,occurred_at FROM outbox_events WHERE aggregate_id=$1 ORDER BY occurred_at,id", [id])).rows;
    }
    async function source(id: string, type: LifecycleOutboxEvent["type"]): Promise<LifecycleOutboxEvent> {
      const event = (await events(id)).find(e => e.event_type === type)!;
      return { aggregateId: id, id: event.id, occurredAt: event.occurred_at.toISOString(), payload: event.payload, type };
    }
    it("inherits all routing, preserves history, retries once and rejects conflicting keys/second successors", async () => {
      const f = await fixture(); const a = await create(f, { fulfillmentDivisionId: f.fulfillmentDivisionId }); await reject(f,a.id);
      const before = await approvalRow(a.id); const key = randomUUID();
      const b = await supersede(f,a.id,key);
      expect(b).toMatchObject({ ...revised, status: "SUBMITTED", sourceTaskId: f.task.id, locationId: f.locationId,
        approvalAuthorityType: a.approvalAuthorityType, approvalDivision: a.approvalDivision,
        fulfillmentDivision: a.fulfillmentDivision, blocksCompletion: a.blocksCompletion, supersedesApprovalId: a.id });
      expect(await approvalRow(a.id)).toEqual(before);
      expect((await supersede(f,a.id,key)).id).toBe(b.id);
      await expect(supersede(f,a.id)).rejects.toMatchObject({ status:409 });
      await expect(linked.supersede(f.task.id,a.id,{ ...revised,title:"Another title" },key,f.assignee)).rejects.toMatchObject({status:409});
      expect((await linked.list(f.task.id,f.assignee)).find(row => row.id===a.id)?.supersededByApprovalId).toBe(b.id);
      expect((await events(b.id)).map(e => e.event_type)).toEqual(["request.created"]);
      expect((await audit.list()).filter(e => e.action==="task.approval_superseded" && e.resourceId===f.task.id))
        .toMatchObject([{metadata:{parentTaskId:f.task.id,oldApprovalId:a.id,newApprovalId:b.id}}]);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
    });
    it("inherits DIVISION authority and non-blocking semantics without rerouting", async () => {
      const f = await fixture(); await scope(f,f.divisionId);
      const a = await create(f,{approvalAuthorityType:"DIVISION",approvalDivisionId:f.divisionId,blocksCompletion:false});
      await decision(f,a.id,{decision:"REJECT",decisionReason:"Synthetic"},f.dm);
      const b = await supersede(f,a.id,randomUUID(),f.dm);
      expect(b).toMatchObject({approvalAuthorityType:"DIVISION",approvalDivision:a.approvalDivision,blocksCompletion:false});
      await expect(gate(f)).resolves.toBeUndefined();
    });
    it.each(["SUBMITTED","APPROVED"])("cannot revise %s", async status => {
      const f = await fixture(); const a = await create(f); if(status==="APPROVED") await decision(f,a.id);
      const before=await snapshot(f); await expect(supersede(f,a.id)).rejects.toMatchObject({status:409});
      expect(await snapshot(f)).toEqual(before);
    });
    it.each(["independent","wrong-parent","wrong-location","reporter-only","unscoped-dm","reroute"])("supersession BOLA/contract rejects %s atomically", async kind => {
      const f=await fixture(); const a=await create(f); await reject(f,a.id);
      const before=await snapshot(f); let id=a.id; let parent=f.task.id; let actor=f.assignee;
      if(kind==="independent") id=f.request.id;
      if(kind==="wrong-parent") parent=(await fixture()).task.id;
      if(kind==="wrong-location") actor={...actor,locationIds:[]};
      if(kind==="reporter-only") actor={...f.executive,roles:["STAFF"]};
      if(kind==="unscoped-dm") actor=f.dm;
      await expect(linked.supersede(parent,id,kind==="reroute"?{...revised,blocksCompletion:false}:revised,randomUUID(),actor)).rejects.toBeDefined();
      // The independent fixture above adds unrelated rows; compare this parent's data only.
      expect((await repo.listLinkedApprovals(f.task.id)).map(r=>r.id)).toEqual([a.id]);
      if(kind!=="wrong-parent") expect(await snapshot(f)).toEqual(before);
    });
    it("serializes two actual overlapping replacements to one successor", async () => {
      const f=await fixture(); const a=await create(f); await reject(f,a.id);
      const entered=barrier(), release=barrier(); const original=repo.lockLinkedApproval.bind(repo);
      const spy=vi.spyOn(repo,"lockLinkedApproval").mockImplementationOnce(async(...args)=>{const row=await original(...args);entered.release();await release.promise;return row;});
      const first=supersede(f,a.id); await entered.promise; const second=supersede(f,a.id); release.release();
      const results=await Promise.allSettled([first,second]);spy.mockRestore();
      expect(results.map(r=>r.status)).toEqual(["fulfilled","rejected"]);
      expect((await repo.listLinkedApprovals(f.task.id)).filter(r=>r.supersedesApprovalId===a.id)).toHaveLength(1);
    });
    it.each(["audit","outbox"])("rolls back successor plus audit on %s failure", async failure => {
      const f=await fixture();const a=await create(f);await reject(f,a.id);const before=await snapshot(f);
      const spy=failure==="audit"?vi.spyOn(audit,"record").mockRejectedValueOnce(new Error("Synthetic atomic failure")):
        vi.spyOn(repo,"publishLinkedEvents").mockRejectedValueOnce(new Error("Synthetic atomic failure"));
      await expect(supersede(f,a.id)).rejects.toThrow("Synthetic atomic failure");spy.mockRestore();
      expect(await snapshot(f)).toEqual(before);
    });
    it("gates leaves across successive revisions and independent chains", async()=>{
      const f=await fixture(); const a=await create(f);await reject(f,a.id);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      const b=await supersede(f,a.id);await decision(f,b.id);
      await expect(gate(f)).resolves.toBeUndefined();
      const c=await create(f);await reject(f,c.id);const d=await supersede(f,c.id);await reject(f,d.id);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      const e=await supersede(f,d.id);await decision(f,e.id);await gate(f);
      expect((await linked.list(f.task.id,f.executive)).filter(r=>!r.supersededByApprovalId)).toHaveLength(2);
    });
    it("revision fulfillment blocks until verified; emits one personal completion and normal assigned notification", async()=>{
      const f=await fixture();const a=await create(f,{fulfillmentDivisionId:f.fulfillmentDivisionId});await reject(f,a.id);
      const b=await supersede(f,a.id); const approved=await decision(f,b.id,fulfillmentInput(f));const child=approved.fulfillmentTask!.id;
      const pushRepo=new PushDeliveryRepository(db);const resolver=new PushRecipientResolver(new AuthorizationService(),pushRepo);
      const assigned=await source(child,"task.assigned");
      expect(await resolver.resolve(assigned,(await pushRepo.findTask(child))!)).toEqual([f.assignee.userId]);
      expect(derivePushPayload(assigned,f.assignee.userId)?.payload.type).toBe("TASK_ASSIGNED");
      expect(await resolver.resolveRequest(await source(b.id,"request.review_decided"),(await pushRepo.findRequest(b.id))!)).toEqual([f.assignee.userId]);
      for(const action of ["ACKNOWLEDGE","START","RESOLVE"] as const) await work.transitionTask(child,{action,...(action==="RESOLVE"?{note:"Synthetic"}:{})},f.assignee);
      expect((await events(b.id)).filter(e=>e.event_type==="request.fulfillment_completed")).toHaveLength(0);
      await expect(gate(f)).rejects.toMatchObject(gateBlocked);
      await work.markDecisionRead(b.id,f.assignee);
      await work.verifyTaskResolution(child,{action:"CONFIRM_CLOSE",reason:"Synthetic verification"},f.executive);
      await gate(f);
      await expect(work.verifyTaskResolution(child,{action:"CONFIRM_CLOSE",reason:"Repeated"},f.executive)).rejects.toBeDefined();
      const completion=await source(b.id,"request.fulfillment_completed");
      expect((await events(b.id)).filter(e=>e.event_type===completion.type)).toHaveLength(1);
      expect(await resolver.resolveRequest(completion,(await pushRepo.findRequest(b.id))!)).toEqual([f.assignee.userId]);
      const dto=(await work.listInbox(f.assignee)).find(r=>r.id===b.id)!;
      expect(dto).toMatchObject({status:"APPROVED",fulfillmentCompletedAt:expect.any(String)});expect(dto.decisionReadAt).toBeUndefined();
      await work.listInbox(f.assignee);await repo.listLinkedApprovals(f.task.id);
      expect((await events(b.id)).filter(e=>e.event_type===completion.type)).toHaveLength(1);
    });
    it.each(["exact","wrong-division","location-wide","membership","inactive","location-inactive","division-inactive","mapping-inactive"])("Inbox/push/decision parity for DM %s",async kind=>{
      const f=await fixture();const a=await create(f,{approvalAuthorityType:"DIVISION",approvalDivisionId:f.divisionId});
      if(kind==="membership") await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES ($1,$2,$3,$4)",[randomUUID(),f.dm.userId,f.locationId,f.divisionId]);
      else await scope(f,kind==="wrong-division"?f.fulfillmentDivisionId:kind==="location-wide"?null:f.divisionId);
      if(kind==="inactive")await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1",[f.dm.userId]);
      if(kind==="location-inactive")await db.query("UPDATE locations SET active=false WHERE id=$1",[f.locationId]);
      if(kind==="division-inactive")await db.query("UPDATE divisions SET active=false WHERE id=$1",[f.divisionId]);
      if(kind==="mapping-inactive")await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2",[f.locationId,f.divisionId]);
      const pushRepo=new PushDeliveryRepository(db);const resolver=new PushRecipientResolver(new AuthorizationService(),pushRepo);
      const allowed=kind==="exact";
      expect((await work.listInbox(f.dm)).some(r=>r.id===a.id)).toBe(allowed);
      expect(await pushRepo.canDecideLinked(a.id,f.dm.userId)).toBe(allowed);
      expect(await resolver.resolveRequest(await source(a.id,"request.created"),(await pushRepo.findRequest(a.id))!)).toEqual(allowed?[f.dm.userId]:[]);
      if(allowed)expect((await decision(f,a.id,{decision:"REJECT",decisionReason:"Synthetic"},f.dm)).status).toBe("REJECTED");
      else await expect(decision(f,a.id,{decision:"REJECT",decisionReason:"Synthetic"},f.dm)).rejects.toMatchObject({status:403});
    });
    it.each(["role","location","inactive"])("Executive recipients revalidate current %s",async change=>{
      const f=await fixture();const a=await create(f);const pushRepo=new PushDeliveryRepository(db);const resolver=new PushRecipientResolver(new AuthorizationService(),pushRepo);
      const event=await source(a.id,"request.created"), snapshot=(await pushRepo.findRequest(a.id))!;
      expect(await resolver.resolveRequest(event,snapshot)).toEqual([f.executive.userId]);
      if(change==="role")await db.query("UPDATE users SET roles='[\"LOCATION_MANAGER\"]' WHERE id=$1",[f.executive.userId]);
      if(change==="location")await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.executive.userId]);
      if(change==="inactive")await db.query("UPDATE users SET active=false WHERE id=$1",[f.executive.userId]);
      expect(await resolver.resolveRequest(event,snapshot)).toEqual([]);
      expect((await work.listInbox(f.executive)).some(r=>r.id===a.id)).toBe(false);
      await expect(decision(f,a.id)).rejects.toMatchObject({status:403});
    });
  });

  it.each(["APPROVE", "REJECT"] as const)("forbids an Executive from %s their own linked approval without writes", async action => {
    const f = await fixture();
    const a = await seedLegacyLinkedApproval(repo, catalog, audit, f.task, f.executive, createInput);
    const before = await snapshot(f);
    expect(await repo.canDecideLinked(a.id, f.executive)).toBe(false);
    await expect(linked.decide(f.task.id, a.id, { decision: action, ...(action === "REJECT" ? { decisionReason: "Synthetic reason" } : {}) }, f.executive)).rejects.toMatchObject({ status: 403 });
    expect(await snapshot(f)).toEqual(before);
  });

  it.each(["APPROVE", "REJECT"] as const)("forbids a Location Manager from %s their own linked approval", async action => {
    const f=await fixture();
    const manager={...f.executive,userId:randomUUID(),roles:["LOCATION_MANAGER"] as RoleCode[]};
    await db.query("INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at) VALUES($1,'Synthetic',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())",[manager.userId,randomUUID(),JSON.stringify(manager.roles),JSON.stringify(manager.locationIds)]);
    await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,NULL)",[randomUUID(),manager.userId,f.locationId]);
    const a=await seedLegacyLinkedApproval(repo,catalog,audit,f.task,manager,createInput);
    const before=await snapshot(f);
    await expect(linked.decide(f.task.id,a.id,{decision:action,...(action==='REJECT'?{decisionReason:'Synthetic reason'}:{})},manager)).rejects.toMatchObject({status:403});
    expect(await snapshot(f)).toEqual(before);
  });

  it("does not admit an Executive's own linked decision when competing with another authorized Executive", async () => {
    const f=await fixture();
    const other={...f.executive,userId:randomUUID()};
    await db.query("INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at) VALUES($1,'Synthetic',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())",[other.userId,randomUUID(),JSON.stringify(other.roles),JSON.stringify(other.locationIds)]);
    const a=await seedLegacyLinkedApproval(repo,catalog,audit,f.task,f.executive,createInput);
    const [self,allowed]=await Promise.allSettled([
      linked.decide(f.task.id,a.id,{decision:'APPROVE'},f.executive),
      linked.decide(f.task.id,a.id,{decision:'APPROVE',decisionComment:'Synthetic'},other),
    ]);
    expect(self.status).toBe('rejected');
    if(self.status==='rejected')expect(self.reason).toMatchObject({status:403});
    expect(allowed.status).toBe('fulfilled');
    const events=(await audit.list()).filter(e=>e.action==='task.approval_approved'&&e.metadata?.approvalRequestId===a.id);
    expect(events).toMatchObject([{actorId:other.userId,metadata:{decisionComment:'Synthetic'}}]);
  });

  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)("rejects own independent decision for %s and preserves audit", async role => {
    const f = await fixture();
    const actor = role === "EXECUTIVE_MANAGER" ? f.executive : { ...f.executive, userId: randomUUID(), roles: [role] as RoleCode[] };
    if (role === "LOCATION_MANAGER") {
      await db.query("INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at) VALUES($1,'Synthetic',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())", [actor.userId, randomUUID(), JSON.stringify(actor.roles), JSON.stringify(actor.locationIds)]);
      await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,NULL)", [randomUUID(),actor.userId,f.locationId]);
    }
    const at=new Date().toISOString();
    const request: WorkRequestDto={id:randomUUID(),code:'BH-SELF',title:'Synthetic',description:'Synthetic',reporterId:actor.userId,locationId:f.locationId,kind:'APPROVAL_REQUEST',requestedDecision:'Synthetic decision',status:'IN_REVIEW',createdAt:at,updatedAt:at};
    await repo.save(request,randomUUID());
    const before=await snapshot(f);
    for(const action of ['APPROVE','REJECT'] as const) await expect(work.decideReview(request.id,{action,decisionComment:'Synthetic'},actor)).rejects.toMatchObject({status:403});
    expect(await snapshot(f)).toEqual(before);
    expect((await work.listInbox(actor)).some(item=>item.id===request.id)).toBe(false);
  });

  it("persists a separate comment and audit in the linked decision transaction", async () => {
    const f = await fixture();
    const a = await create(f);
    const decided = await decision(f, a.id, { decision: "APPROVE", decisionComment: "  Synthetic instruction  " });
    expect(decided).toMatchObject({ decisionComment: "Synthetic instruction", decidedById: f.executive.userId, decidedAt: expect.any(String) });
    expect((await linked.list(f.task.id, f.executive)).find(item => item.id === a.id)?.decisionComment).toBe("Synthetic instruction");
    const concurrent = await Promise.all(Array.from({ length: 12 }, () => linked.list(f.task.id, f.executive)));
    expect(concurrent.every(items => items.find(item => item.id === a.id)?.decisionComment === "Synthetic instruction")).toBe(true);
    const failure = vi.spyOn(audit, "approvalDecisionComment").mockRejectedValueOnce(new Error("synthetic read failure"));
    await expect(linked.list(f.task.id, f.executive)).rejects.toThrow("synthetic read failure");
    failure.mockRestore();
    expect((await linked.list(f.task.id, f.executive)).find(item => item.id === a.id)?.decisionComment).toBe("Synthetic instruction");
    expect((await db.query<{ payload: Record<string, unknown> }>("SELECT payload FROM work_requests WHERE id=$1", [a.id])).rows[0]?.payload).not.toHaveProperty("decisionComment");
    const records = (await audit.list()).filter(event => event.action === "task.approval_approved" && event.metadata?.approvalRequestId === a.id);
    expect(records).toMatchObject([{ actorId: f.executive.userId, metadata: { decisionComment: "Synthetic instruction", decidedAt: decided.decidedAt } }]);
  });

  it("rolls back an independent approval comment and audit if outbox fails", async () => {
    const f = await fixture();
    const id = randomUUID(), at = new Date().toISOString();
    const request = { id, reporterId: f.assignee.userId, kind: "APPROVAL_REQUEST", status: "IN_REVIEW", updatedAt: at } as WorkRequestDto;
    await db.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4::jsonb,$5,$5)`, [id, f.assignee.userId, randomUUID(), JSON.stringify(request), at]);
    await expect(repo.decideReview({ ...request, status: "APPROVED", decisionComment: "Synthetic", updatedAt: new Date(Date.parse(at) + 1000).toISOString() }, at, async tx => {
      await audit.record({ action: "request.review_decided", actorId: f.executive.userId, resourceId: id, resourceType: "work_request" }, tx);
      throw new Error("synthetic outbox failure");
    }, f.executive.userId)).rejects.toThrow("synthetic outbox failure");
    const row = await db.query<{ payload: WorkRequestDto }>("SELECT payload FROM work_requests WHERE id=$1", [id]);
    expect(row.rows[0]?.payload.status).toBe("IN_REVIEW");
    expect(row.rows[0]?.payload.decisionComment).toBeUndefined();
    expect((await audit.list()).filter(event => event.resourceId === id)).toHaveLength(0);
  });

  it("persists an independent approval comment in audit, not the legacy-visible request payload", async () => {
    const f = await fixture();
    const id = randomUUID(), at = new Date().toISOString();
    const request = { id, code: "BH-SYNTHETIC", title: "Synthetic", description: "Synthetic",
      locationId: f.locationId, reporterId: f.assignee.userId, kind: "APPROVAL_REQUEST", status: "IN_REVIEW", createdAt: at, updatedAt: at } as WorkRequestDto;
    await db.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4::jsonb,$5,$5)`, [id, f.assignee.userId, randomUUID(), JSON.stringify(request), at]);
    const decided = await work.decideReview(id, { action: "APPROVE", decisionComment: "  Synthetic instruction  " }, f.executive);
    expect(decided).toMatchObject({ decisionComment: "Synthetic instruction", decisionCommentAuthorId: f.executive.userId });
    expect((await work.get(id, f.assignee)).decisionComment).toBe("Synthetic instruction");
    const stored = await db.query<{ payload: WorkRequestDto }>("SELECT payload FROM work_requests WHERE id=$1", [id]);
    expect(stored.rows[0]?.payload.decisionComment).toBeUndefined();
  });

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
    const newEvents=after.outbox.filter(e=>!before.outbox.some(old=>old.id===e.id));
    expect(newEvents.map(e=>e.event_type).sort()).toEqual(["request.review_decided","task.assigned"]);
    expect(after.outbox.filter(e=>before.outbox.some(old=>old.id===e.id))).toEqual(before.outbox);
    expect(after.notifications).toEqual(before.notifications);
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
    expect(await approvalRow(a.id)).toEqual({ ...approved, payload: { ...approved.payload, fulfillmentCompletedAt: expect.any(String) } }); await gate(f);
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
    await work.reassignTask(second.fulfillmentTask!.id, { operationId: randomUUID(), assigneeId: f.assignee.userId, dueAt: future() }, f.executive);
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
