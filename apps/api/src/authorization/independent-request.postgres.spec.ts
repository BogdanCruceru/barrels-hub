import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode, WorkRequestDto, WorkRequestKind } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AuthorizationService } from "./authorization.service";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { AdminTaskResponsibleDivisionRepository } from "../work-requests/admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "../work-requests/assignment-eligibility.repository";
import { AttachmentsService } from "../attachments/attachments.service";
import { AttachmentsRepository } from "../attachments/attachments.repository";
import type { AttachmentRuntime } from "../attachments/attachment-runtime.provider";
import { LinkedApprovalsService } from "../work-requests/linked-approvals.service";
import { TaskManagementScopeAuthorization } from "./task-management-scope.authorization";
import { derivePushPayload, PushDeliveryService } from "../push/push-delivery.service";
import type { PushDeliveryConfig } from "../push/push-delivery.config";
import type { LifecycleOutboxEvent, PushSender } from "../push/push-delivery.types";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_requests",
  sourceConnectionString: process.env.BH104_REQUEST_AUTH_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("independent Request authority — disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService, repo: WorkRequestsRepository, service: WorkRequestsService, push: PushDeliveryRepository;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_requests_policy");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    push = new PushDeliveryRepository(db);
    service = new WorkRequestsService(new AuditService(db), new AuthorizationService(), new OrganizationService(db, new AdminOrganizationRepository(db)),
      new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db), undefined,
      new AdminTaskResponsibleDivisionRepository(db, repo), new AssignmentEligibilityRepository(db));
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); }, 60_000);
  afterEach(() => vi.restoreAllMocks());

  async function fixture(roles: RoleCode[] = ["LOCATION_MANAGER"], kind: WorkRequestKind = "APPROVAL_REQUEST") {
    const location = randomUUID(), division = randomUUID(), actorId = randomUUID(), reporter = randomUUID();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic location')", [location, `L_${location.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Synthetic division')", [division, `D_${division.replaceAll("-", "").toUpperCase()}`]);
    await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), location, division]);
    for (const [id, userRoles] of [[actorId, roles], [reporter, ["STAFF"]]] as const) {
      await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
        VALUES($1,'Synthetic user',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())`,
      [id, `requestauth.${id}`, JSON.stringify(userRoles), JSON.stringify([location])]);
    }
    const actor: AuthPrincipal = { userId: actorId, displayName: "Synthetic", roles, locationIds: [location] };
    const personal: AuthPrincipal = { ...actor, userId: reporter, roles: ["STAFF"] };
    const time = new Date().toISOString(), key = randomUUID();
    const request: WorkRequestDto = { id: randomUUID(), code: `BR-${randomUUID()}`, title: "Synthetic request",
      requestedDecision: kind === "APPROVAL_REQUEST" ? "Synthetic decision" : undefined,
      expectedBenefit: kind === "SUGGESTION" ? "Synthetic benefit" : undefined,
      description: "Local only", locationId: location, reporterId: reporter, kind,
      status: kind === "PROBLEM_REPORT" ? "AWAITING_TRIAGE" : "SUBMITTED", createdAt: time, updatedAt: time };
    await repo.save(request, key);
    const scope = async (specific = false) => {
      const id = randomUUID();
      await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
        [id, actorId, location, specific ? division : null]);
      return id;
    };
    const input = { kind, title: request.title, description: request.description, locationId: location,
      requestedDecision: request.requestedDecision, expectedBenefit: request.expectedBenefit };
    return { actor, personal, request, location, division, reporter, scope, key, input };
  }
  type ListPhase = "load" | "access" | "projection" | "batch";

  // Reference algorithm for GET /requests at 66f6f45. Keep the per-row
  // checks here so fixture comparisons include every projected field and its order.
  async function baselineList(principal: AuthPrincipal, phase?: (name: ListPhase) => void): Promise<WorkRequestDto[]> {
    const audit = new AuditService(db);
    const visible: WorkRequestDto[] = [];
    phase?.("load");
    for (const request of await repo.list()) {
      phase?.("access");
      if (!await repo.canReadRequest(principal, request)) continue;
      phase?.("projection");
      const { decisionComment: _legacyComment, decisionCommentAuthorId: _legacyAuthor, decisionCommentAt: _legacyTime, ...fields } = request;
      const comment = request.kind === "APPROVAL_REQUEST" && ["APPROVED", "REJECTED"].includes(request.status)
        ? await audit.approvalDecisionComment(request.id, request.sourceTaskId) : undefined;
      const allowed = principal.userId === request.reporterId || principal.userId === comment?.actorId;
      visible.push({
        ...fields,
        ...(allowed && comment ? { decisionComment: comment.text, decisionCommentAuthorId: comment.actorId, decisionCommentAt: comment.decidedAt } : {}),
        canManageIndependent: !request.sourceTaskId && await repo.canAccessIndependentRequest(principal, request, "manage"),
      });
    }
    return visible.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async function expectEquivalentList(principal: AuthPrincipal): Promise<WorkRequestDto[]> {
    const actual = await service.list(principal);
    const baseline = await baselineList(principal);
    expect(actual.map(request => request.id)).toEqual(baseline.map(request => request.id));
    expect(actual).toStrictEqual(baseline);
    return actual;
  }

  it("list matches baseline for callers with different location/scopes and decision comment visibility", async () => {
    const f = await fixture();
    const scope = await f.scope();
    const decisionMaker = await fixture(["EXECUTIVE_MANAGER"]);
    const unrelated = await fixture(["DIVISION_MANAGER"]);
    const time = new Date().toISOString();
    await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=ANY($1::uuid[])",
      [[decisionMaker.actor.userId, unrelated.actor.userId], JSON.stringify([f.location])]);
    await repo.update({ ...f.request, status: "APPROVED", decisionComment: "obsolete payload comment" });
    const audit = new AuditService(db);
    await audit.record({
      actorId: decisionMaker.actor.userId, action: "request.review_decided",
      resourceType: "work_request", resourceId: f.request.id,
      metadata: { decisionComment: "canonical comment", decidedAt: time },
    });
    const own = (await expectEquivalentList(f.personal)).find(request => request.id === f.request.id);
    expect(own).toMatchObject({ reporterId: f.reporter, decisionComment: "canonical comment", canManageIndependent: false });
    const managed = (await expectEquivalentList(f.actor)).find(request => request.id === f.request.id);
    expect(managed).toMatchObject({ id: f.request.id, canManageIndependent: true });
    expect(managed?.decisionComment).toBeUndefined();
    const decided = (await expectEquivalentList(decisionMaker.actor)).find(request => request.id === f.request.id);
    expect(decided).toMatchObject({ decisionComment: "canonical comment", decisionCommentAuthorId: decisionMaker.actor.userId });
    expect((await expectEquivalentList(unrelated.actor)).map(row => row.id)).not.toContain(f.request.id);

    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [scope]);
    expect((await expectEquivalentList(f.actor)).map(row => row.id)).not.toContain(f.request.id);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    expect((await expectEquivalentList(f.personal)).map(row => row.id)).not.toContain(f.request.id);
    await db.query("UPDATE users SET active=false WHERE id=$1", [decisionMaker.actor.userId]);
    expect(await expectEquivalentList(decisionMaker.actor)).toEqual([]);
  });

  const kinds = ["PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const;
  async function assertHidden(f: Awaited<ReturnType<typeof fixture>>, actor = f.actor) {
    expect((await service.list(actor)).some(row => row.id === f.request.id)).toBe(false);
    await expect(service.get(f.request.id, actor)).rejects.toThrow();
    expect((await service.listInbox(actor)).some(row => row.id === f.request.id)).toBe(false);
    expect(await push.canAccessIndependentRequest(f.request.id, actor.userId)).toBe(false);
  }
  it.each(kinds)("reporter %s current access; location/active revocation also blocks replay", async kind => {
    const f = await fixture(["STAFF"], kind);
    expect((await service.get(f.request.id, f.personal)).id).toBe(f.request.id);
    expect((await service.create(f.input, f.key, f.personal)).id).toBe(f.request.id);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    await assertHidden(f, f.personal);
    await expect(service.create(f.input, f.key, f.personal)).rejects.toThrow();
    expect(await push.canAccessIndependentRequest(f.request.id, f.reporter, true)).toBe(false);
    await db.query("UPDATE users SET location_ids=$2::jsonb, active=false WHERE id=$1", [f.reporter, JSON.stringify([f.location])]);
    await assertHidden(f, f.personal);
  });
  it.each(kinds)("Executive %s requires current location, not scope", async kind => {
    const f = await fixture(["EXECUTIVE_MANAGER"], kind);
    expect((await service.get(f.request.id, f.actor)).canManageIndependent).toBe(true);
    expect((await service.listInbox(f.actor)).map(row => row.id)).toContain(f.request.id);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    await assertHidden(f);
  });
  it.each(kinds)("scoped LM %s read/inbox/action parity and live revocation", async kind => {
    const f = await fixture(["LOCATION_MANAGER"], kind);
    await assertHidden(f);
    const id = await f.scope();
    expect((await service.get(f.request.id, f.actor)).canManageIndependent).toBe(true);
    expect((await service.listInbox(f.actor)).map(row => row.id)).toContain(f.request.id);
    expect(await push.canAccessIndependentRequest(f.request.id, f.actor.userId)).toBe(true);
    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [id]);
    await assertHidden(f);
  });
  it.each(["specific scope", "inactive location", "location removed", "role removed", "inactive user"])("LM fails closed: %s", async scenario => {
    const f = await fixture(); await f.scope(scenario === "specific scope");
    if (scenario === "inactive location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
    if (scenario === "location removed") await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
    if (scenario === "role removed") await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.actor.userId]);
    if (scenario === "inactive user") await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    await assertHidden(f);
    await expect(service.takeForReview(f.request.id, f.actor)).rejects.toThrow();
  });
  const deniedRoles: RoleCode[][] = [["DIVISION_MANAGER"], ["DEPARTMENT_MANAGER"], ["ACCOUNTING"], ["MARKETING"], ["STAFF"], ["EXTERNAL_PARTNER"], ["DIVISION_MANAGER", "ACCOUNTING"]];
  for (const kind of kinds) it.each(deniedRoles.map(roles => ({ roles })))(`${kind} denies broad $roles even with scope/membership`, async ({ roles }) => {
    const f = await fixture(roles, kind); await f.scope();
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)", [randomUUID(), f.actor.userId, f.location, f.division]);
    await assertHidden(f);
    if (kind !== "PROBLEM_REPORT") {
      await expect(service.takeForReview(f.request.id, f.actor)).rejects.toThrow();
      await expect(service.decideReview(f.request.id, { action: "REJECT" }, f.actor)).rejects.toThrow();
    }
  });
  it("valid mixed LM grant remains independent of DM and accounting roles", async () => {
    const f = await fixture(["LOCATION_MANAGER", "DIVISION_MANAGER", "ACCOUNTING"]); await f.scope();
    expect((await service.get(f.request.id, f.actor)).canManageIndependent).toBe(true);
  });
  it("canonical reporter wins over payload/finalAssigneeId", async () => {
    const f = await fixture(["STAFF"]);
    await db.query("UPDATE work_requests SET payload=payload || jsonb_build_object('reporterId',$2::text,'assignmentProposal',jsonb_build_object('finalAssigneeId',$2::text)) WHERE id=$1", [f.request.id, f.actor.userId]);
    await assertHidden(f);
    expect((await service.get(f.request.id, f.personal)).reporterId).toBe(f.reporter);
  });
  it("generic replay rejects changed semantics and cannot replay canonical linked approval; linked replay unchanged", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"], "PROBLEM_REPORT");
    await expect(service.create({ ...f.input, title: "Changed title" }, f.key, f.personal)).rejects.toThrow();
    const task = { id: randomUUID(), code: `BT-${randomUUID()}`, title: "Synthetic parent", description: "Local only",
      assigneeId: f.reporter, assigneeName: "Synthetic", locationId: f.location, responsibleDivisionId: f.division,
      sourceRequestId: f.request.id, sourceRequestCode: f.request.code, status: "ASSIGNED" as const,
      blockedReviewAt: null, createdAt: f.request.createdAt, updatedAt: f.request.updatedAt };
    await repo.saveTask(task);
    const linked = new LinkedApprovalsService(repo, new AdminTaskResponsibleDivisionRepository(db, repo),
      new TaskManagementScopeAuthorization(new AuthorizationService()), new AuditService(db));
    const input = { title: "Synthetic linked", description: "Local only", requestedDecision: "Synthetic permission",
      approvalAuthorityType: "EXECUTIVE", blocksCompletion: true };
    const key = randomUUID();
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, f.personal);
    const approval = await linked.create(task.id, input, key, f.personal);
    expect((await linked.create(task.id, input, key, f.personal)).id).toBe(approval.id);
    await expect(service.create({ ...input, kind: "APPROVAL_REQUEST", locationId: f.location }, key, f.personal)).rejects.toThrow();
    await expect(service.takeForReview(approval.id, f.actor)).rejects.toThrow();
    expect((await service.list(f.actor)).map(row => row.id)).not.toContain(approval.id);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    await expect(service.get(approval.id, f.personal)).rejects.toThrow();
  });
  it.each(["APPROVAL_REQUEST", "SUGGESTION"] as const)("%s final decision-read rechecks revoked Location even with a saved marker", async kind => {
    const f = await fixture(["EXECUTIVE_MANAGER"], kind);
    await service.takeForReview(f.request.id, f.actor);
    await service.decideReview(f.request.id, { action: kind === "SUGGESTION" ? "ACCEPT" : "APPROVE" }, f.actor);
    const seen = await service.markDecisionRead(f.request.id, f.personal);
    expect(seen.decisionReadAt).toEqual(expect.any(String));
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    await expect(service.markDecisionRead(f.request.id, f.personal)).rejects.toMatchObject({ status: 404 });
    expect((await repo.findById(f.request.id))?.decisionReadAt).toBe(seen.decisionReadAt);
    // Equivalent final, unread fixture: denial must not create the marker either.
    await repo.update({ ...seen, decisionReadAt: undefined });
    await expect(service.markDecisionRead(f.request.id, f.personal)).rejects.toMatchObject({ status: 404 });
    expect((await repo.findById(f.request.id))?.decisionReadAt).toBeUndefined();
  });

  it("linked final decision-read allows current reporter then denies revoked Location before either marker path", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"], "PROBLEM_REPORT");
    const parent = await repo.saveTask({ id: randomUUID(), code: `BT-${randomUUID()}`, title: "Synthetic parent",
      description: "Local only", assigneeId: f.reporter, assigneeName: "Synthetic", locationId: f.location,
      responsibleDivisionId: f.division, sourceRequestId: f.request.id, sourceRequestCode: f.request.code,
      status: "ASSIGNED", blockedReviewAt: null, createdAt: f.request.createdAt, updatedAt: f.request.updatedAt });
    const linked = new LinkedApprovalsService(repo, new AdminTaskResponsibleDivisionRepository(db, repo),
      new TaskManagementScopeAuthorization(new AuthorizationService()), new AuditService(db));
    await service.transitionTask(parent.id, { action: "ACKNOWLEDGE" }, f.personal);
    const approval = await linked.create(parent.id, { title: "Synthetic decision", description: "Local only",
      requestedDecision: "Permission", approvalAuthorityType: "EXECUTIVE", blocksCompletion: true }, randomUUID(), f.personal);
    await linked.decide(parent.id, approval.id, {
      decision: "APPROVE", fulfillmentDivisionId: null, decisionComment: "Linked canonical comment",
    }, f.actor);
    const linkedRequest = (await expectEquivalentList(f.personal)).find(row => row.id === approval.id);
    expect(linkedRequest).toMatchObject({
      sourceTaskId: parent.id, decisionComment: "Linked canonical comment", canManageIndependent: false,
    });
    expect((await expectEquivalentList(f.actor)).map(row => row.id)).not.toContain(approval.id);
    const seen = await service.markDecisionRead(approval.id, f.personal);
    expect(seen.status).toBe("APPROVED");
    expect(seen.decisionReadAt).toEqual(expect.any(String));
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    await expect(service.markDecisionRead(approval.id, f.personal)).rejects.toMatchObject({ status: 404 });
    expect((await repo.findById(approval.id))?.decisionReadAt).toBe(seen.decisionReadAt);
    await db.query("UPDATE work_requests SET payload=payload-'decisionReadAt' WHERE id=$1", [approval.id]);
    await expect(service.markDecisionRead(approval.id, f.personal)).rejects.toMatchObject({ status: 404 });
    expect((await repo.findById(approval.id))?.decisionReadAt).toBeUndefined();
    expect((await expectEquivalentList(f.personal)).map(row => row.id)).not.toContain(approval.id);
  });

  function barrier() {
    let release!: () => void;
    const promise = new Promise<void>(resolve => { release = resolve; });
    return { promise, release };
  }
  async function assignmentFixture() {
    const f = await fixture(["LOCATION_MANAGER"], "PROBLEM_REPORT");
    const scopeId = await f.scope();
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [randomUUID(), f.reporter, f.location, f.division]);
    return { ...f, scopeId, assignment: { assigneeId: f.reporter, responsibleDivisionId: f.division,
      dueAt: new Date(Date.now()+86400000).toISOString() } };
  }
  async function assignmentSnapshot(requestId: string) {
    return {
      request: await repo.findById(requestId),
      tasks: (await db.query("SELECT id,location_id,responsible_division_id FROM tasks WHERE source_request_id=$1", [requestId])).rows,
      audit: (await db.query("SELECT action,resource_id FROM audit_events WHERE resource_id=$1 OR resource_id IN (SELECT id FROM tasks WHERE source_request_id=$1)", [requestId])).rows,
      outbox: (await db.query("SELECT event_type,aggregate_id FROM outbox_events WHERE aggregate_id=$1::uuid OR payload->>'requestId'=($1::uuid)::text", [requestId])).rows,
    };
  }
  it("two authorized managers race on the locked Request: exactly one Task/audit/outbox wins", async () => {
    const f = await assignmentFixture();
    const secondId = randomUUID();
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
      VALUES($1::uuid,'Synthetic manager',($1::uuid)::text,'test:test','["EXECUTIVE_MANAGER"]',$2::jsonb,true,now(),now())`, [secondId, JSON.stringify([f.location])]);
    const second: AuthPrincipal = { ...f.actor, userId: secondId, roles: ["EXECUTIVE_MANAGER"] };
    const entered = barrier(), resume = barrier();
    const lock = repo.lockIndependentAssignmentContext.bind(repo);
    vi.spyOn(repo, "lockIndependentAssignmentContext").mockImplementationOnce(async (...args) => {
      await lock(...args); entered.release(); await resume.promise;
    });
    const winner = service.assignDirectly(f.request.id, f.assignment, f.actor);
    await entered.promise;
    const secondRead = barrier(), find = repo.findById.bind(repo);
    vi.spyOn(repo, "findById").mockImplementationOnce(async id => { const row = await find(id); secondRead.release(); return row; });
    const loser = service.assignDirectly(f.request.id, f.assignment, second);
    const settled = Promise.allSettled([winner, loser]);
    await secondRead.promise; resume.release();
    const results = await settled;
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const denied = results.find(r => r.status === "rejected");
    expect(denied?.status === "rejected" && denied.reason.status).toBe(409);
    const snapshot = await assignmentSnapshot(f.request.id);
    expect(snapshot.tasks).toHaveLength(1);
    expect(snapshot.request?.assignedTaskId).toBe(snapshot.tasks[0]!.id);
    expect(snapshot.tasks[0]).toMatchObject({ location_id: f.location, responsible_division_id: f.division });
    expect(snapshot.audit).toEqual([{ action: "task.assigned", resource_id: snapshot.tasks[0]!.id }]);
    expect(snapshot.outbox).toEqual([{ event_type: "task.assigned", aggregate_id: snapshot.tasks[0]!.id }]);
    await expect(service.assignDirectly(f.request.id, f.assignment, f.actor)).rejects.toMatchObject({ status: 409 });
  });
  it.each(["scope", "role", "location access", "location", "division", "mapping", "membership", "assignee"])(
    "transactional validation rejects interleaved %s revocation with no partial writes", async revoked => {
      const f = await assignmentFixture(), before = await assignmentSnapshot(f.request.id);
      const entered = barrier(), resume = barrier(), lock = repo.lockIndependentAssignmentContext.bind(repo);
      vi.spyOn(repo, "lockIndependentAssignmentContext").mockImplementationOnce(async (...args) => {
        entered.release(); await resume.promise; await lock(...args);
      });
      const operation = service.assignDirectly(f.request.id, f.assignment, f.actor);
      const rejected = expect(operation).rejects.toThrow();
      await entered.promise;
      if (revoked === "scope") await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [f.scopeId]);
      if (revoked === "role") await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.actor.userId]);
      if (revoked === "location access") await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      if (revoked === "location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
      if (revoked === "division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.division]);
      if (revoked === "mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1", [f.location]);
      if (revoked === "membership") await db.query("UPDATE user_location_divisions SET active=false WHERE user_id=$1", [f.reporter]);
      if (revoked === "assignee") await db.query("UPDATE users SET active=false WHERE id=$1", [f.reporter]);
      resume.release(); await rejected;
      expect(await assignmentSnapshot(f.request.id)).toEqual(before);
    });
  it.each(["audit", "outbox"])("late %s failure rolls back inserted Task and every assignment write", async target => {
    const f = await assignmentFixture(), before = await assignmentSnapshot(f.request.id);
    const beforeAudit = (await db.query("SELECT count(*)::int AS n FROM audit_events")).rows[0];
    const beforeOutbox = (await db.query("SELECT count(*)::int AS n FROM outbox_events")).rows[0];
    // Disposable DB only: force a failure after the real Task insert. No production failpoint.
    await db.query(`CREATE FUNCTION test_assignment_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF ${target === "audit" ? "NEW.action" : "NEW.event_type"} = 'task.assigned' THEN
        RAISE EXCEPTION 'synthetic late assignment failure'; END IF; RETURN NEW; END $$`);
    await db.query(`CREATE TRIGGER test_assignment_failure BEFORE INSERT ON ${target === "audit" ? "audit_events" : "outbox_events"}
      FOR EACH ROW EXECUTE FUNCTION test_assignment_failure()`);
    const insert = vi.spyOn(repo, "saveTask");
    try {
      await expect(service.assignDirectly(f.request.id, f.assignment, f.actor)).rejects.toThrow("synthetic late assignment failure");
      expect(insert).toHaveBeenCalledOnce();
      expect(await assignmentSnapshot(f.request.id)).toEqual(before);
      expect((await db.query("SELECT count(*)::int AS n FROM audit_events")).rows[0]).toEqual(beforeAudit);
      expect((await db.query("SELECT count(*)::int AS n FROM outbox_events")).rows[0]).toEqual(beforeOutbox);
    } finally {
      await db.query(`DROP TRIGGER test_assignment_failure ON ${target === "audit" ? "audit_events" : "outbox_events"}`);
      await db.query("DROP FUNCTION test_assignment_failure()");
    }
  });
  it("validated assignment serializes before scope deactivation; admin lock order waits without deadlock", async () => {
    const f = await assignmentFixture(), entered = barrier(), resume = barrier();
    const lock = repo.lockIndependentAssignmentContext.bind(repo);
    vi.spyOn(repo, "lockIndependentAssignmentContext").mockImplementationOnce(async (...args) => {
      await lock(...args); entered.release(); await resume.promise;
    });
    const assignment = service.assignDirectly(f.request.id, f.assignment, f.actor);
    await entered.promise;
    let backendPid = 0;
    const revokerStarted = barrier();
    const revoke = db.transaction(async tx => {
      backendPid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      revokerStarted.release();
      // Same order as Management Scope lifecycle API: target user, then scope.
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [f.actor.userId]);
      await tx.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [f.scopeId]);
    });
    await revokerStarted.promise;
    try {
      // Observe an actual PostgreSQL lock wait, not a timing-only assertion.
      let blocked = false;
      for (let i = 0; i < 100 && !blocked; i++) {
        blocked = (await db.query<{ blocked: boolean }>("SELECT cardinality(pg_blocking_pids($1))>0 AS blocked", [backendPid])).rows[0]!.blocked;
        if (!blocked) await new Promise(resolve => setTimeout(resolve, 5));
      }
      expect(blocked).toBe(true);
    } finally { resume.release(); }
    const assigned = await assignment; await revoke;
    expect(assigned.status).toBe("ASSIGNED");
    expect((await assignmentSnapshot(f.request.id)).tasks).toHaveLength(1);
    expect((await db.query("SELECT active FROM user_management_scopes WHERE id=$1", [f.scopeId])).rows).toEqual([{ active: false }]);
  });
  it("concurrent direct-create idempotency commits one complete Request/Task and replays the winner", async () => {
    const f = await assignmentFixture();
    const key = randomUUID();
    // Exercise real persisted discovery for this non-pilot location, including replay.
    const organization = new OrganizationService(db, new AdminOrganizationRepository(db));
    const creator = new WorkRequestsService(new AuditService(db), new AuthorizationService(), organization,
      new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db), undefined,
      new AdminTaskResponsibleDivisionRepository(db, repo), new AssignmentEligibilityRepository(db));
    const input = { kind: "PROBLEM_REPORT", title: "Synthetic atomic create", description: "Local only",
      locationId: f.location, ...f.assignment };
    const entered = barrier(), resume = barrier(), lock = repo.lockIndependentAssignmentContext.bind(repo);
    vi.spyOn(repo, "lockIndependentAssignmentContext").mockImplementationOnce(async (...args) => {
      await lock(...args); entered.release(); await resume.promise;
    });
    const first = creator.create(input, key, f.actor);
    await entered.promise;
    const second = creator.create(input, key, f.actor);
    resume.release();
    const results = await Promise.all([first, second]);
    expect(results[0].id).toBe(results[1].id);
    expect(results[0].assignedTaskId).toBe(results[1].assignedTaskId);
    const snapshot = await assignmentSnapshot(results[0].id);
    expect(snapshot.tasks).toHaveLength(1);
    expect(snapshot.audit.map(e => e.action).sort()).toEqual(["request.created", "task.assigned"]);
    expect(snapshot.outbox.map(e => e.event_type).sort()).toEqual(["request.created", "task.assigned"]);
  });
  for (const kind of ["APPROVAL_REQUEST", "SUGGESTION"] as const) {
    it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)(`${kind} %s preserves review lifecycle without Inbox ownership`, async role => {
      const f = await fixture([role], kind); if (role === "LOCATION_MANAGER") await f.scope();
      expect((await service.takeForReview(f.request.id, f.actor)).status).toBe("IN_REVIEW");
      expect((await service.listInbox(f.actor)).map(row => row.id)).not.toContain(f.request.id);
      expect((await service.get(f.request.id, f.actor)).canManageIndependent).toBe(true);
      expect((await service.decideReview(f.request.id, { action: kind === "SUGGESTION" ? "ACCEPT" : "APPROVE" }, f.actor)).status).toBe(kind === "SUGGESTION" ? "ACCEPTED" : "APPROVED");
      await expect(service.decideReview(f.request.id, { action: "REJECT" }, f.actor)).rejects.toThrow();
    });
  }
  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)("%s assigns exact Division and eligible member, omission rejected", async role => {
    const f = await fixture([role], "PROBLEM_REPORT"); if (role === "LOCATION_MANAGER") await f.scope();
    const input = { assigneeId: f.reporter, dueAt: new Date(Date.now() + 86400000).toISOString() };
    await expect(service.assignDirectly(f.request.id, input, f.actor)).rejects.toThrow();
    await expect(service.assignDirectly(f.request.id, { ...input, responsibleDivisionId: f.division }, f.actor)).rejects.toThrow();
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)", [randomUUID(), f.reporter, f.location, f.division]);
    const assigned = await service.assignDirectly(f.request.id, { ...input, responsibleDivisionId: f.division }, f.actor);
    expect(await repo.findTaskById(assigned.assignedTaskId!)).toMatchObject({ locationId: f.location, responsibleDivisionId: f.division, assigneeId: f.reporter });
    expect(assigned).not.toHaveProperty("responsibleDivisionId");
  });
  it.each(["DIVISION_MANAGER", "LOCATION_MANAGER"] as const)("%s without scope cannot assign", async role => {
    const f = await fixture([role], "PROBLEM_REPORT");
    await expect(service.assignDirectly(f.request.id, { assigneeId: f.reporter, responsibleDivisionId: f.division, dueAt: new Date(Date.now()+86400000).toISOString() }, f.actor)).rejects.toThrow();
    expect((await repo.findById(f.request.id))?.assignedTaskId).toBeUndefined();
  });
  it.each(["division", "mapping", "location", "unmapped"])("assignment rejects inactive/wrong %s", async state => {
    const f = await fixture(["EXECUTIVE_MANAGER"], "PROBLEM_REPORT");
    if (state === "division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.division]);
    if (state === "location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
    if (state === "mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1", [f.location]);
    await expect(service.assignDirectly(f.request.id, { assigneeId: f.reporter, responsibleDivisionId: state === "unmapped" ? randomUUID() : f.division, dueAt: new Date(Date.now()+86400000).toISOString() }, f.actor)).rejects.toThrow();
    expect((await repo.findById(f.request.id))?.assignedTaskId).toBeUndefined();
  });
  it("independent recipient selection and reporter decisions use current canonical policy", async () => {
    const f = await fixture(); await f.scope();
    const resolver = new PushRecipientResolver(new AuthorizationService(), push);
    const event = { id: randomUUID(), aggregateId: f.request.id, occurredAt: f.request.createdAt, type: "request.created" as const, payload: { kind: f.request.kind } };
    expect(await resolver.resolveRequest(event, { request: f.request })).toEqual([f.actor.userId]);
    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.actor.userId]);
    expect(await resolver.resolveRequest(event, { request: f.request })).toEqual([]);
    const decision = { ...event, type: "request.review_decided" as const };
    expect(await resolver.resolveRequest(decision, { request: f.request })).toEqual([f.reporter]);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    expect(await resolver.resolveRequest(decision, { request: f.request })).toEqual([]);
  });
  it("request attachment list rechecks scope and current personal access", async () => {
    const f = await fixture(); const scope = await f.scope();
    const records = new AttachmentsRepository(db);
    const record = await records.createInitiated({ id: randomUUID(), workRequestId: f.request.id, uploadedByUserId: f.reporter,
      idempotencyKey: randomUUID(), role: "REPORT", stagingObjectKey: "synthetic/local-only", declaredMimeType: "image/jpeg",
      declaredSizeBytes: 100, createdAt: new Date().toISOString() });
    const sign = vi.fn();
    const attachments = new AttachmentsService(new AuditService(db), new AuthorizationService(),
      { enabled: true, storage: { createSignedDownload: sign } } as unknown as AttachmentRuntime, records, repo);
    expect((await attachments.listForRequest(f.request.id, f.actor)).map(row => row.id)).toEqual([record.id]);
    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [scope]);
    await expect(attachments.listForRequest(f.request.id, f.actor)).rejects.toThrow();
    await expect(attachments.createDownload(record.id, f.actor)).rejects.toMatchObject({ status: 404 });
    expect((await attachments.listForRequest(f.request.id, f.personal)).map(row => row.id)).toEqual([record.id]);
    await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.reporter]);
    await expect(attachments.listForRequest(f.request.id, f.personal)).rejects.toThrow();
    await expect(attachments.createDownload(record.id, f.personal)).rejects.toMatchObject({ status: 404 });
    expect(sign).not.toHaveBeenCalled();
  });
  it.each(["scope", "location", "role", "reporter location"])("queued push re-reads PostgreSQL %s before provider send", async revoked => {
    const f = await fixture(); await f.scope();
    const personal = revoked === "reporter location";
    if (personal) await repo.update({ ...f.request, status: "APPROVED" });
    const userId = personal ? f.reporter : f.actor.userId;
    const source: LifecycleOutboxEvent = { id: randomUUID(), aggregateId: f.request.id,
      occurredAt: new Date().toISOString(), type: personal ? "request.review_decided" : "request.created",
      payload: { kind: "APPROVAL_REQUEST", locationId: f.location, decision: "APPROVED", reporterNotificationVersion: 1 } };
    const derived = derivePushPayload(source, userId)!;
    await db.query(`INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4::jsonb,now(),now())`, [randomUUID(), `https://push.invalid/${randomUUID()}`, userId,
      JSON.stringify({ keys: { auth: "synthetic", p256dh: "synthetic" } })]);
    expect(await push.canAccessIndependentRequest(f.request.id, userId, personal)).toBe(true);
    await push.insertDerivedEvent(source, userId, derived.eventType, derived.payload);
    const event = (await db.query<{ id: string }>("SELECT id FROM outbox_events WHERE deduplication_key=$1",
      [`push:${source.type}:${source.id}:${userId}`])).rows[0]!;
    expect(await push.materializeDeliveries(event.id, userId)).toBe(1);
    if (revoked === "scope") await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [userId]);
    else if (revoked === "role") await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [userId]);
    else await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [userId]);
    const sender = { assertConfigured: vi.fn(), send: vi.fn(async () => ({ statusCode: 201 })) };
    const worker = new PushDeliveryService(new AuthorizationService(), {
      enabled: true, batchSize: 100, leaseSeconds: 90, maxAttempts: 6, retryBaseSeconds: 30,
      retryMaxSeconds: 3600, scanIntervalSeconds: 30, ttlSeconds: 300,
    } as PushDeliveryConfig, new PushRecipientResolver(new AuthorizationService(), push), push, sender, () => 0);
    await worker.runOnce();
    expect(sender.send).not.toHaveBeenCalled();
    expect((await db.query("SELECT status,cancellation_reason_code FROM push_deliveries WHERE outbox_event_id=$1", [event.id])).rows)
      .toEqual([{ status: "CANCELLED", cancellation_reason_code: "REQUEST_REVIEW_STATE_CHANGED" }]);
    await worker.runOnce();
    expect(sender.send).not.toHaveBeenCalled();
    expect(await push.materializeDeliveries(event.id, userId)).toBe(0);
  });
  it("real CLOSED fulfillment event traverses dispatcher/resolver/outbox/provider exactly once across restart", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"], "PROBLEM_REPORT");
    await push.ensureCutoverMarker();
    const parent = await repo.saveTask({ id: randomUUID(), code: `BT-${randomUUID()}`, title: "Synthetic parent",
      description: "Local only", assigneeId: f.reporter, assigneeName: "Synthetic", locationId: f.location,
      responsibleDivisionId: f.division, sourceRequestId: f.request.id, sourceRequestCode: f.request.code,
      status: "ASSIGNED", blockedReviewAt: null, createdAt: f.request.createdAt, updatedAt: f.request.updatedAt });
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [randomUUID(), f.reporter, f.location, f.division]);
    const linked = new LinkedApprovalsService(repo, new AdminTaskResponsibleDivisionRepository(db, repo),
      new TaskManagementScopeAuthorization(new AuthorizationService()), new AuditService(db),
      new AssignmentEligibilityRepository(db), new IdentityService(new ConfigService({ NODE_ENV: "test" }), db));
    await service.transitionTask(parent.id, { action: "ACKNOWLEDGE" }, f.personal);
    const approval = await linked.create(parent.id, { title: "Synthetic fulfillment", description: "Local only",
      requestedDecision: "Synthetic permission", approvalAuthorityType: "EXECUTIVE", blocksCompletion: true }, randomUUID(), f.personal);
    const approved = await linked.decide(parent.id, approval.id, { decision: "APPROVE", fulfillmentDivisionId: f.division, fulfillmentAssigneeId: f.reporter,
      fulfillmentDueAt: new Date(Date.now()+86400000).toISOString() }, f.actor);
    const child = approved.fulfillmentTask!.id;
    for (const action of ["ACKNOWLEDGE", "START", "RESOLVE"] as const) {
      await service.transitionTask(child, { action, ...(action === "RESOLVE" ? { note: "Synthetic resolution" } : {}) }, f.personal);
    }
    const completionRows = () => db.query<{ id: string; published_at: unknown }>(
      "SELECT id,published_at FROM outbox_events WHERE aggregate_id=$1 AND event_type='request.fulfillment_completed'", [approval.id]);
    expect((await completionRows()).rows).toEqual([]);
    await service.verifyTaskResolution(child, { action: "CONFIRM_CLOSE", reason: "Synthetic verification" }, f.actor);
    const events = (await completionRows()).rows;
    expect(events).toHaveLength(1);
    const endpoint = `https://push.invalid/${randomUUID()}`;
    await db.query(`INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4::jsonb,now(),now())`, [randomUUID(), endpoint, f.reporter,
      JSON.stringify({ keys: { auth: "synthetic", p256dh: "synthetic" } })]);
    const sender: PushSender = { assertConfigured: vi.fn(), send: vi.fn<PushSender["send"]>().mockResolvedValue({ statusCode: 201 }) };
    const worker = () => new PushDeliveryService(new AuthorizationService(), {
      enabled: true, batchSize: 100, leaseSeconds: 90, maxAttempts: 6, retryBaseSeconds: 30,
      retryMaxSeconds: 3600, scanIntervalSeconds: 30, ttlSeconds: 300,
    } as PushDeliveryConfig, new PushRecipientResolver(new AuthorizationService(), push), push, sender, () => 0);
    await worker().runOnce();
    await worker().runOnce();
    const completionCalls = vi.mocked(sender.send).mock.calls.filter(call => call[1].type === "APPROVAL_FULFILLMENT_COMPLETED");
    expect(completionCalls).toHaveLength(1);
    expect(completionCalls[0]![0]).toMatchObject({ endpoint, userId: f.reporter });
    expect((await completionRows()).rows[0]?.published_at).not.toBeNull();
    expect((await db.query("SELECT id FROM outbox_events WHERE payload->>'sourceEventId'=$1", [events[0]!.id])).rows).toHaveLength(1);
    expect((await repo.findById(approval.id))?.status).toBe("APPROVED");
  });

  it("keeps GET /requests database round trips constant as authorized rows grow", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"], "PROBLEM_REPORT");
    const exec = db as unknown as { acquireConnection(): Promise<import("pg").PoolClient> };
    const queries = db.query.bind(db);
    const acquire = exec.acquireConnection.bind(db);
    const evidence = [];

    function aggregate(samples: Awaited<ReturnType<typeof measure>>[]) {
      const center = (values: number[]) => Math.round(values.sort((a, b) => a - b)[1]! * 1000) / 1000;
      return {
        calls: samples[0]!.calls,
        poolMs: center(samples.map(sample => sample.poolMs)),
        queryIOms: center(samples.map(sample => sample.queryIOms)),
        accessMs: center(samples.map(sample => sample.accessMs)),
        projectionMs: center(samples.map(sample => sample.projectionMs)),
        dtoAndSortMs: center(samples.map(sample => sample.dtoAndSortMs)),
        serviceMs: center(samples.map(sample => sample.serviceMs)),
        serializationMs: center(samples.map(sample => sample.serializationMs)),
        bytes: samples[0]!.bytes,
      };
    }

    async function measure(optimized: boolean) {
      let phase: ListPhase = optimized ? "batch" : "load";
      let sql: { text: string; args: readonly unknown[] } | undefined;
      let calls = 0, poolMs = 0, queryMs = 0;
      const phaseMs: Record<ListPhase, number> = { load: 0, access: 0, projection: 0, batch: 0 };
      const acquisition = vi.spyOn(exec, "acquireConnection").mockImplementation(async () => {
        const start = performance.now();
        try { return await acquire(); }
        finally { poolMs += performance.now() - start; }
      });
      const query = vi.spyOn(db, "query").mockImplementation(async (text, args = []) => {
        const start = performance.now();
        const checkedOutBefore = poolMs;
        calls++;
        if (optimized) sql = { text, args };
        try { return await queries(text, args); }
        finally {
          const duration = performance.now() - start;
          queryMs += duration;
          phaseMs[phase] += duration - (poolMs - checkedOutBefore);
        }
      });
      try {
        const start = performance.now();
        const result = await (optimized ? service.list(f.actor) : baselineList(f.actor, current => { phase = current; }));
        const end = performance.now();
        const serialized = JSON.stringify(result);
        return {
          result, sql, calls, poolMs, queryIOms: queryMs - poolMs,
          accessMs: phaseMs.access, projectionMs: phaseMs.projection, dtoAndSortMs: end - start - queryMs,
          serviceMs: end - start, serializationMs: performance.now() - end, bytes: Buffer.byteLength(serialized),
        };
      } finally {
        query.mockRestore();
        acquisition.mockRestore();
      }
    }

    async function executionMs(text: string, args: readonly unknown[]) {
      const result = await db.query<{ "QUERY PLAN": [{ "Execution Time": number }] }>(
        "EXPLAIN (ANALYZE, FORMAT JSON) " + text, args,
      );
      return result.rows[0]!["QUERY PLAN"][0]["Execution Time"];
    }

    for (const [first, last] of [[1, 31], [32, 127], [128, 511]] as const) {
      await db.query(`
        WITH inserted AS (
          INSERT INTO work_requests(id, reporter_id, idempotency_key, payload, created_at, updated_at)
          SELECT id, $1, gen_random_uuid(), jsonb_build_object(
            'id', id, 'code', 'PERF-'||n, 'kind','APPROVAL_REQUEST', 'status','APPROVED',
            'title','Synthetic benchmark', 'description','Local test only',
            'locationId',$2::text,'reporterId',$1::uuid,
            'createdAt', to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'updatedAt', to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), at, at
          FROM (
            SELECT n, gen_random_uuid() AS id, TIMESTAMPTZ '2026-01-01 00:00:00Z' + n * INTERVAL '1 second' AS at
            FROM generate_series($3::int,$4::int) AS n
          ) source
          RETURNING id, created_at
        )
        INSERT INTO audit_events(id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
        SELECT gen_random_uuid(), $5::uuid, 'request.review_decided', id, 'work_request', created_at,
          jsonb_build_object('decisionComment','Synthetic decision', 'decidedAt','2026-01-01T00:00:00Z')
        FROM inserted`, [f.reporter, f.location, first, last, f.actor.userId]);
      const baseline = [], candidate = [];
      for (let iteration = 0; iteration < 3; iteration++) {
        baseline.push(await measure(false));
        candidate.push(await measure(true));
      }
      expect(candidate[0]!.result).toHaveLength(last + 1);
      expect(candidate.map(sample => sample.calls)).toEqual([1, 1, 1]);
      expect(baseline[0]!.calls).toBeGreaterThan(last * 2);
      for (let iteration = 0; iteration < 3; iteration++) {
        expect(candidate[iteration]!.result).toStrictEqual(baseline[iteration]!.result);
        expect(candidate[iteration]!.bytes).toBe(baseline[iteration]!.bytes);
      }
      const sql = candidate[0]!.sql!;
      const endOfScope = sql.text.indexOf("), visible AS (");
      const scoped = sql.text.slice(0, endOfScope) + ") SELECT id, can_manage_independent FROM scoped WHERE reporter_id=$1 OR can_manage_independent";
      evidence.push({
        visible: last + 1, baseline: aggregate(baseline), candidate: aggregate(candidate),
        postgresBatchExecutionMs: await executionMs(sql.text, sql.args),
        postgresScopeOnlyMs: await executionMs(scoped, sql.args),
      });
    }
    console.info("PERF-01A", JSON.stringify(evidence));
  }, 30_000);
});
