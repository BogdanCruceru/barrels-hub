import { seedLegacyLinkedApproval } from "../../test/legacy-linked-approval-fixture";
import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { AuthPrincipal, LinkedApprovalDto, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AuditService, OutboxService } from "../audit/audit.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import type { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { LinkedApprovalsController } from "./linked-approvals.controller";
import { linkedApprovalSatisfied } from "./linked-approvals.policy";
import { LinkedApprovalsService } from "./linked-approvals.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const input = { title: "Local approval", description: "Synthetic local description", requestedDecision: "Synthetic decision",
  approvalAuthorityType: "EXECUTIVE", blocksCompletion: true };
async function fixture(status: TaskDto["status"] = "IN_PROGRESS") {
  const repository = new WorkRequestsRepository();
  const audit = new AuditService();
  const outbox = new OutboxService();
  const catalog = new AdminTaskResponsibleDivisionRepository({ enabled: false } as DatabaseService, repository);
  const locationId = randomUUID();
  const divisionId = randomUUID();
  catalog.seedMemoryCatalog({ locations: [{ id: locationId, active: true }],
    divisions: [{ id: divisionId, code: "SYNTHETIC", name: "Synthetic", active: true }],
    mappings: [{ locationId, divisionId, active: true }] });
  const actor: AuthPrincipal = { userId: randomUUID(), displayName: "Synthetic actor", roles: ["TECHNICAL"], locationIds: [locationId] };
  const executive: AuthPrincipal = { ...actor, userId: randomUUID(), roles: ["EXECUTIVE_MANAGER"] };
  const now = new Date(Date.now() - 60_000).toISOString();
  const request: WorkRequestDto = { id: randomUUID(), code: "BH-TEST", title: "Synthetic source", description: "Synthetic description",
    kind: "PROBLEM_REPORT", locationId, reporterId: executive.userId, status: "IN_PROGRESS", createdAt: now, updatedAt: now };
  const task: TaskDto = { id: randomUUID(), code: "BT-TEST", title: request.title, description: request.description,
    sourceRequestId: request.id, sourceRequestCode: request.code, locationId, responsibleDivisionId: divisionId,
    assigneeId: actor.userId, assigneeName: actor.displayName, status, acknowledgedAt: status === "ASSIGNED" ? undefined : now, createdAt: now, updatedAt: now, blockedReviewAt: null };
  await repository.save(request, randomUUID());
  await repository.saveTask(task);
  const linked = new LinkedApprovalsService(repository, catalog, new TaskManagementScopeAuthorization(new AuthorizationService()), audit);
  const work = new WorkRequestsService(audit, new AuthorizationService(), new OrganizationService(), outbox, repository,
    new IdentityService(new ConfigService({ NODE_ENV: "test" })), undefined, catalog);
  return { repository, audit, outbox, linked, work, task, request, actor, executive, divisionId, catalog };
}

describe("Phase C memory atomicity and lifecycle", () => {
  async function decisionFixture() {
    const f = await fixture("ACKNOWLEDGED");
    const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }));
    vi.spyOn(identity, "isAssignableToLocation").mockResolvedValue(true);
    vi.spyOn(identity, "findDirectoryUser").mockResolvedValue({ id: f.actor.userId, displayName: f.actor.displayName, roles: f.actor.roles, locationIds: f.actor.locationIds });
    const eligibility = new AssignmentEligibilityRepository();
    eligibility.seedMemoryMemberships([{ active: true, userId: f.actor.userId, locationId: f.task.locationId, divisionId: f.divisionId }]);
    const service = new LinkedApprovalsService(f.repository, f.catalog, new TaskManagementScopeAuthorization(new AuthorizationService()), f.audit, eligibility, identity);
    const approval = await service.create(f.task.id, input, randomUUID(), f.actor);
    const decide = () => service.decide(f.task.id, approval.id, { decision: "APPROVE", fulfillmentDivisionId: f.divisionId, fulfillmentAssigneeId: f.actor.userId, fulfillmentDueAt: new Date(Date.now() + 86_400_000).toISOString() }, f.executive);
    return { ...f, service, approval, decide };
  }
  it("concurrent decisions create one child and one atomic audit batch", async () => {
    const f = await decisionFixture();
    const results = await Promise.allSettled([f.decide(), f.decide()]);
    expect(results.map(r => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(await f.repository.listTasks()).toHaveLength(2);
    expect((await f.audit.list()).map(e => e.action)).toEqual(["task.approval_requested", "task.approval_approved", "task.assigned"]);
    expect(await f.outbox.list()).toHaveLength(0);
  });
  it("persists an optional separate decision comment with author, time and audit", async () => {
    const f = await decisionFixture();
    const result = await f.service.decide(f.task.id, f.approval.id, {
      decision: "APPROVE", decisionComment: "  Synthetic instruction  ",
      fulfillmentDivisionId: f.divisionId, fulfillmentAssigneeId: f.actor.userId, fulfillmentDueAt: new Date(Date.now() + 86_400_000).toISOString(),
    }, f.executive);
    expect(result).toMatchObject({ decisionComment: "Synthetic instruction", decidedById: f.executive.userId, decidedAt: expect.any(String) });
    expect((await f.service.list(f.task.id, f.executive))[0]).toMatchObject({ decisionComment: "Synthetic instruction" });
    expect((await f.service.list(f.task.id, f.actor))[0]).toMatchObject({ decisionComment: "Synthetic instruction" });
    expect((await f.service.list(f.task.id, { ...f.executive, userId: randomUUID() }))[0]?.decisionComment).toBeUndefined();
    expect((await f.audit.list()).find(e => e.action === "task.approval_approved")).toMatchObject({
      actorId: f.executive.userId, metadata: { decisionComment: "Synthetic instruction", decidedAt: result.decidedAt },
    });
  });
  it("memory fulfillment projection follows the relation through takeover and reassignment", async () => {
    const f = await decisionFixture(); const approved = await f.decide();
    const id = approved.fulfillmentTask!.id;
    expect((await f.repository.findTaskById(id))?.fulfillmentApprovalId).toBe(approved.id);
    const taken = await f.work.transitionTask(id, { action: "ACKNOWLEDGE" }, f.actor);
    expect(taken.fulfillmentApprovalId).toBe(approved.id);
    const reassigned = await f.repository.reassignTask({ taskId: id, actorId: f.executive.userId,
      assigneeId: f.actor.userId, assigneeName: f.actor.displayName, dueAt: taken.dueAt!,
      updatedAt: new Date(Date.parse(taken.updatedAt) + 1).toISOString(), expectedTaskUpdatedAt: taken.updatedAt,
      authorizeTaskWrite: () => undefined, validateEligibility: async () => undefined });
    expect(reassigned.fulfillmentApprovalId).toBe(approved.id);
    expect(reassigned.acknowledgedAt).toBeUndefined();
    await f.repository.saveTask({ ...f.task, fulfillmentApprovalId: approved.id });
    expect((await f.repository.findTaskById(f.task.id))?.fulfillmentApprovalId).toBeUndefined();
  });
  it("failed audit batch publishes no decision or child", async () => {
    const f = await decisionFixture();
    const before = { tasks: await f.repository.listTasks(), requests: await f.repository.list(), audit: await f.audit.list() };
    vi.spyOn(f.audit, "recordMany").mockRejectedValueOnce(new Error("Synthetic batch failure"));
    await expect(f.decide()).rejects.toThrow("Synthetic batch failure");
    expect({ tasks: await f.repository.listTasks(), requests: await f.repository.list(), audit: await f.audit.list() }).toEqual(before);
    expect((await f.service.list(f.task.id, f.executive))[0]?.status).toBe("SUBMITTED");
  });
  it("dynamic child projection keeps memory gate blocked until verified, preserving approval", async () => {
    const f = await decisionFixture(); const approved = await f.decide(); const id = approved.fulfillmentTask!.id;
    const request = await f.repository.findById(approved.id);
    for (const action of ["ACKNOWLEDGE", "START", "RESOLVE"] as const) {
      await f.work.transitionTask(id, { action, ...(action === "RESOLVE" ? { note: "Synthetic resolution" } : {}) }, f.actor);
      expect(await f.repository.findById(approved.id)).toEqual(request);
      await expect(f.repository.assertCompletionGate(f.task.id)).rejects.toMatchObject({ status: 409 });
    }
    await f.work.verifyTaskResolution(id, { action: "CONFIRM_CLOSE", reason: "Synthetic verification" }, f.executive);
    expect(await f.repository.findById(approved.id)).toEqual({ ...request, fulfillmentCompletedAt: expect.any(String) });
    expect(f.repository.memoryLinkedEvents().filter(e => e.type === "request.fulfillment_completed")).toHaveLength(1);
    await f.repository.assertCompletionGate(f.task.id);
    expect((await f.service.list(f.task.id, f.executive))[0]?.fulfillmentTask?.managerDecision).toBe("CLOSED");
  });
  it("memory Division authority fails closed without a canonical scope transaction", async () => {
    const f = await fixture();
    const approval = await seedLegacyLinkedApproval(f.repository, f.catalog, f.audit, f.task, f.executive, { ...input, approvalAuthorityType: "DIVISION", approvalDivisionId: f.divisionId });
    await expect(f.linked.decide(f.task.id, approval.id, { decision: "APPROVE" }, { ...f.executive, roles: ["DIVISION_MANAGER"] })).rejects.toMatchObject({ status: 403 });
  });
});

describe("Linked approvals — focused memory/service contract", () => {
  it("authenticated supersede route delegates exact parent/predecessor and forbids routing fields",async()=>{
    const f=await fixture();const a=await f.linked.create(f.task.id,input,randomUUID(),f.actor);
    await f.linked.decide(f.task.id,a.id,{decision:"REJECT",decisionReason:"Synthetic"},f.executive);
    const controller=new LinkedApprovalsController(f.linked);
    expect(Reflect.getMetadata(PATH_METADATA,controller.supersede)).toBe(":approvalId/supersede");
    expect(Reflect.getMetadata(METHOD_METADATA,controller.supersede)).toBe(RequestMethod.POST);
    const revision={title:"Revised title",description:"Revised description",requestedDecision:"Revised decision"};
    await expect(controller.supersede(f.task.id,a.id,{...revision,approvalAuthorityType:"EXECUTIVE"},randomUUID(),f.actor)).rejects.toMatchObject({status:400});
    const revisionKey=randomUUID();
    const b=await controller.supersede(f.task.id,a.id,revision,revisionKey,f.actor);
    expect(b).toMatchObject({...revision,supersedesApprovalId:a.id,status:"SUBMITTED"});
    expect((await controller.list(f.task.id,f.actor)).find(row=>row.id===a.id)).toMatchObject({status:"REJECTED",supersededByApprovalId:b.id});
    await f.linked.decide(f.task.id,b.id,{decision:"REJECT",decisionReason:"Synthetic"},f.executive);
    const c=await controller.supersede(f.task.id,b.id,revision,randomUUID(),f.actor);
    expect(await controller.supersede(f.task.id,a.id,revision,revisionKey,f.actor)).toMatchObject({id:b.id,supersededByApprovalId:c.id,status:"REJECTED"});
  });
  it("options uses CREATE access for current Staff assignee, returning only active mapped division fields", async () => {
    const f = await fixture();
    const inactive = randomUUID(); const unmapped = randomUUID(); const disabledMapping = randomUUID();
    f.catalog.seedMemoryCatalog({ locations: [{ id: f.task.locationId, active: true }],
      divisions: [
        { id: f.divisionId, code: "ACTIVE", name: "Active", active: true },
        { id: inactive, code: "OFF", name: "Inactive", active: false },
        { id: unmapped, code: "OTHER", name: "Unmapped", active: true },
        { id: disabledMapping, code: "MAPPING_OFF", name: "Disabled mapping", active: true },
      ], mappings: [{ locationId: f.task.locationId, divisionId: f.divisionId, active: true },
        { locationId: f.task.locationId, divisionId: inactive, active: true },
        { locationId: f.task.locationId, divisionId: disabledMapping, active: false }] });
    const controller = new LinkedApprovalsController(f.linked);
    expect(Reflect.getMetadata(PATH_METADATA, controller.options)).toBe("options");
    expect(Reflect.getMetadata(METHOD_METADATA, controller.options)).toBe(RequestMethod.GET);
    expect(await controller.options(f.task.id, f.actor)).toEqual([{ divisionId: f.divisionId, code: "ACTIVE", name: "Active" }]);
    expect(await f.audit.list()).toEqual([]); expect(await f.outbox.list()).toEqual([]);
  });
  it("options denies BOLA, unauthorized reporter, missing Task and invalid ID", async () => {
    const f = await fixture();
    await expect(f.linked.options(f.task.id, { ...f.actor, locationIds: [] })).rejects.toMatchObject({ status: 404 });
    await expect(f.linked.options(f.task.id, { ...f.executive, roles: ["TECHNICAL"] })).rejects.toMatchObject({ status: 403 });
    await expect(f.linked.options(randomUUID(), f.actor)).rejects.toMatchObject({ status: 404 });
    await expect(f.linked.options("invalid", f.actor)).rejects.toMatchObject({ status: 400 });
    expect(await f.audit.list()).toEqual([]);
  });
  it("options allows Executive and fails closed for DM without exact scope", async () => {
    const f = await fixture();
    expect(await f.linked.options(f.task.id, f.executive)).toHaveLength(1);
    await expect(f.linked.options(f.task.id, { ...f.executive, roles: ["DIVISION_MANAGER"] })).rejects.toMatchObject({ status: 403 });
  });
  it("options rejects terminal, inactive location and fulfillment parents like CREATE", async () => {
    const f = await fixture("RESOLVED");
    await expect(f.linked.options(f.task.id, f.actor)).rejects.toMatchObject({ status: 409 });
    await f.repository.saveTask({ ...f.task, status: "ASSIGNED" });
    vi.spyOn(f.catalog, "findLocationById").mockResolvedValue({ id: f.task.locationId, active: false });
    await expect(f.linked.options(f.task.id, f.actor)).rejects.toMatchObject({ response: { error: "linked_approval_location_inactive" } });
    vi.spyOn(f.repository, "isFulfillmentTask").mockResolvedValue(true);
    await expect(f.linked.options(f.task.id, f.actor)).rejects.toMatchObject({ response: { error: "linked_approval_recursive_parent" } });
  });
  it("mounts only authenticated POST and GET, delegating canonical route taskId", async () => {
    const f = await fixture();
    const controller = new LinkedApprovalsController(f.linked);
    expect(Reflect.getMetadata(PATH_METADATA, LinkedApprovalsController)).toBe("requests/tasks/:taskId/approvals");
    expect(Reflect.getMetadata(GUARDS_METADATA, LinkedApprovalsController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata(METHOD_METADATA, controller.create)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(METHOD_METADATA, controller.list)).toBe(RequestMethod.GET);
    const approval = await controller.create(f.task.id, input, randomUUID(), f.actor);
    expect(await controller.list(f.task.id, f.actor)).toEqual([approval]);
  });
  it("serializes concurrent retries to one approval and one audit", async () => {
    const f = await fixture();
    const key = randomUUID();
    const approvals = await Promise.all([f.linked.create(f.task.id, input, key, f.actor), f.linked.create(f.task.id, input, key, f.actor)]);
    expect(approvals[0]).toEqual(approvals[1]);
    expect(await f.audit.list()).toHaveLength(1);
    expect(await f.outbox.list()).toHaveLength(0);
    await expect(f.linked.create(f.task.id, { ...input, blocksCompletion: false }, key, f.actor)).rejects.toMatchObject({ status: 409 });
  });
  it("does not publish approval/idempotency on audit failure", async () => {
    const f = await fixture();
    const key = randomUUID();
    vi.spyOn(f.audit, "record").mockRejectedValueOnce(new Error("synthetic failure"));
    await expect(f.linked.create(f.task.id, input, key, f.actor)).rejects.toThrow("synthetic failure");
    expect(await f.linked.list(f.task.id, f.actor)).toHaveLength(0);
    expect(await f.repository.list()).toEqual([f.request]);
    expect(await f.audit.list()).toHaveLength(0);
    await f.linked.create(f.task.id, input, key, f.actor);
    expect(await f.linked.list(f.task.id, f.actor)).toHaveLength(1);
  });
  it.each(["resolve", "confirm", "admin-close"] as const)("%s gate denial preserves memory side effects", async action => {
    const f = await fixture(action === "admin-close" ? "BLOCKED" : "IN_PROGRESS");
    await f.linked.create(f.task.id, input, randomUUID(), f.actor);
    if (action === "confirm") await f.repository.saveTask({ ...f.task, status: "RESOLVED" });
    const snapshot = async () => ({ task: await f.repository.findTaskById(f.task.id), requests: await f.repository.list(),
      audit: await f.audit.list(), outbox: await f.outbox.list(), notifications: await f.repository.listManagerNotifications() });
    const before = structuredClone(await snapshot());
    const operation = action === "resolve" ? f.work.transitionTask(f.task.id, { action: "RESOLVE", note: "Synthetic resolution" }, f.actor)
      : action === "confirm" ? f.work.verifyTaskResolution(f.task.id, { action: "CONFIRM_CLOSE", reason: "Synthetic confirmation" }, f.executive)
        : f.work.adminCloseTask(f.task.id, { closureReason: "Synthetic closure" }, f.executive);
    await expect(operation).rejects.toMatchObject({ status: 409, response: { error: "task_approval_gate_blocked" } });
    expect(await snapshot()).toEqual(before);
  });
  it.each(["ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("accepts operational state %s", async status => {
    const f = await fixture(status);
    await expect(f.linked.create(f.task.id, input, randomUUID(), f.actor)).resolves.toMatchObject({ status: "SUBMITTED" });
  });
  it.each(["RESOLVED", "ADMIN_CLOSED"] as const)("rejects terminal state %s", async status => {
    const f = await fixture(status);
    await expect(f.linked.create(f.task.id, input, randomUUID(), f.actor)).rejects.toMatchObject({ response: { error: "linked_approval_parent_terminal" } });
  });
  it("rejects absent idempotency key and invalid task ID", async () => {
    const f = await fixture();
    await expect(f.linked.create(f.task.id, input, undefined, f.actor)).rejects.toMatchObject({ status: 400 });
    await expect(f.linked.list("not-a-uuid", f.actor)).rejects.toMatchObject({ status: 400 });
  });
  it("gate does not change MARK_SEEN semantics on an already-resolved task", async () => {
    const f = await fixture();
    await f.linked.create(f.task.id, input, randomUUID(), f.actor);
    // Test-only future-state fixture: finalization is guarded separately from metadata.
    await f.repository.saveTask({ ...f.task, status: "RESOLVED" });
    expect(await f.work.transitionTask(f.task.id, { action: "MARK_SEEN" }, f.actor)).toMatchObject({ status: "RESOLVED" });
    expect((await f.repository.findTaskById(f.task.id))?.seenAt).toBeDefined();
    await expect(f.work.verifyTaskResolution(f.task.id, { action: "CONFIRM_CLOSE", reason: "Synthetic" }, f.executive))
      .rejects.toMatchObject({ response: { error: "task_approval_gate_blocked" } });
  });
  it("linked legacy mutations are denied while reporter attachment access remains personal", async () => {
    const f = await fixture();
    const approval = await f.linked.create(f.task.id, input, randomUUID(), f.actor);
    const request = (await f.repository.findById(approval.id))!;
    expect(new AuthorizationService().canReadRequest(f.actor, request)).toBe(true);
    expect(new AuthorizationService().canReadRequest(f.executive, request)).toBe(false);
    await expect(f.work.takeForReview(approval.id, f.executive)).rejects.toMatchObject({ response: { error: "linked_approval_decision_not_available" } });
    await expect(f.work.decideReview(approval.id, {}, f.executive)).rejects.toMatchObject({ response: { error: "linked_approval_decision_not_available" } });
    expect(await f.audit.list()).toHaveLength(1);
  });
  it("does not roll back a newer task mutation when stale admin close is denied", async () => {
    const f = await fixture("BLOCKED");
    const newer = { ...f.task, status: "ACKNOWLEDGED" as const, updatedAt: new Date().toISOString() };
    await expect(f.repository.adminCloseTask({ taskId: f.task.id, actorId: f.executive.userId,
      expectedTaskUpdatedAt: f.task.updatedAt, closureReason: "Synthetic close",
      authorizeTaskWrite: async () => { await f.repository.updateTask(newer); } })).rejects.toBeDefined();
    expect(await f.repository.findTaskById(f.task.id)).toMatchObject(newer);
  });
});

describe("Future-compatible gate policy", () => {
  it.each([
    [false, "SUBMITTED", false, undefined, undefined, true],
    [true, "SUBMITTED", false, undefined, undefined, false],
    [true, "IN_REVIEW", false, undefined, undefined, false],
    [true, "REJECTED", false, undefined, undefined, false],
    [true, "APPROVED", false, undefined, undefined, true],
    [true, "APPROVED", true, undefined, undefined, false],
    [true, "APPROVED", true, "ASSIGNED", undefined, false],
    [true, "APPROVED", true, "RESOLVED", undefined, false],
    [true, "APPROVED", true, "RESOLVED", "CLOSED", true],
    [true, "APPROVED", true, "ADMIN_CLOSED", "CLOSED", false],
  ] as const)("blocking=%s status=%s fulfillment=%s/%s/%s => %s", (blocksCompletion, status, fulfillment, taskStatus, decision, expected) => {
    const dto: LinkedApprovalDto = { id: randomUUID(), code: "BH-TEST", sourceTaskId: randomUUID(), locationId: randomUUID(),
      title: input.title, description: input.description, requestedDecision: input.requestedDecision, blocksCompletion, status,
      approvalAuthorityType: "EXECUTIVE", approvalDivision: null, fulfillmentDivision: fulfillment ? { id: randomUUID(), code: "TEST", name: "Test" } : null,
      fulfillmentTask: taskStatus ? { id: randomUUID(), code: "BT-TEST", status: taskStatus, managerDecision: decision ?? null } : null,
      reporter: { id: randomUUID(), displayName: "Synthetic" }, createdAt: new Date().toISOString(),
      decidedById: null, decidedAt: null, decisionReason: null, supersedesApprovalId: null };
    expect(linkedApprovalSatisfied(dto)).toBe(expected);
  });
});
