import {
  type AuthPrincipal,
  type TaskDto,
  taskBlockageReviewSchema,
  taskResumePlanDecisionSchema,
  taskTransitionSchema,
} from "@barrels/contracts";
import { ConflictException, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import {
  type ManagerNotificationRecord,
  TaskAdminClosureConflictError,
  TaskReassignmentConflictError,
  TaskStateConflictError,
  WorkRequestsRepository,
} from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const barrelsPub = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const restaurantNava = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const technicalUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const reassignmentDivisionId = "91000000-0000-4000-8000-000000000012";

function createService(reassignment = false): {
  audit: AuditService;
  eligibility: AssignmentEligibilityRepository;
  identity: IdentityService;
  outbox: OutboxService;
  repository: WorkRequestsRepository;
  service: WorkRequestsService;
} {
  const audit = new AuditService();
  const identity = new IdentityService(
    new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }),
  );
  const outbox = new OutboxService();
  const repository = new WorkRequestsRepository();
  const saveNotification = repository.saveManagerNotification.bind(repository);
  vi.spyOn(repository, "saveManagerNotification").mockImplementation(async notification => {
    // Legacy notification-format fixtures used orphan Task IDs. Seed their
    // canonical targets so filtering does not replace the deduplication assertions.
    if (!(await repository.findTaskById(notification.taskId))) {
      await repository.saveTask({ id: notification.taskId, code: notification.taskCode,
        title: notification.title, description: "Synthetic notification target",
        assigneeId: technicalUserId, assigneeName: notification.assigneeName,
        locationId: notification.locationId, sourceRequestId: notification.requestId,
        sourceRequestCode: notification.requestCode, status: "BLOCKED", blockedReviewAt: null,
        createdAt: notification.createdAt, updatedAt: notification.createdAt });
    }
    return saveNotification(notification);
  });
  const responsibleDivisions = new AdminTaskResponsibleDivisionRepository(
    { enabled: false } as DatabaseService,
    repository,
  );
  const eligibility = new AssignmentEligibilityRepository();
  // Lifecycle fixtures use an explicit eligible Division; policy near-misses have dedicated tests.
    responsibleDivisions.seedMemoryCatalog({
      locations: [{ id: barrelsPub, active: true }],
      divisions: [{ id: reassignmentDivisionId, code: "TECHNICAL", name: "Tehnic", active: true }],
      mappings: [{ locationId: barrelsPub, divisionId: reassignmentDivisionId, active: true }],
    });
    vi.spyOn(eligibility, "hasActiveMembership").mockResolvedValue(true);
  if (reassignment) {
    const saveTask = repository.saveTask.bind(repository);
    vi.spyOn(repository, "saveTask").mockImplementation((task) =>
      saveTask({ ...task, responsibleDivisionId: reassignmentDivisionId }),
    );
  }
  return {
    audit,
    eligibility,
    identity,
    outbox,
    repository,
    service: new WorkRequestsService(
      audit,
      new AuthorizationService(),
      new OrganizationService(),
      outbox,
      repository,
      identity,
      undefined,
      responsibleDivisions,
      eligibility,
    ),
  };
}

const staff: AuthPrincipal = {
  displayName: "Staff Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

const executive: AuthPrincipal = {
  displayName: "Bogdan Cruceru",
  locationIds: [barrelsPub, restaurantNava],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};

const locationManager: AuthPrincipal = {
  displayName: "Manager Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["LOCATION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
};

const departmentManager: AuthPrincipal = {
  displayName: "Department Manager",
  locationIds: [barrelsPub],
  roles: ["DEPARTMENT_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4105",
};

const technical: AuthPrincipal = {
  displayName: "Tehnic Barrels Pub",
  locationIds: [barrelsPub],
  roles: ["TECHNICAL"],
  userId: technicalUserId,
};

const divisionManager: AuthPrincipal = {
  displayName: "Division Manager",
  locationIds: [barrelsPub],
  roles: ["DIVISION_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
};

function problemInput(title: string) {
  return {
    description: "Este necesară o intervenție tehnică.",
    kind: "PROBLEM_REPORT" as const,
    locationId: barrelsPub,
    recommendedAssigneeId: technicalUserId,
    title,
  };
}

const dueAt = new Date(Date.now() + 86_400_000).toISOString();

function directProblemInput(title: string, assigneeId = technicalUserId, deadline = dueAt) {
  return {
    responsibleDivisionId: reassignmentDivisionId,
    assigneeId,
    description: "Este necesară o intervenție tehnică.",
    dueAt: deadline,
    kind: "PROBLEM_REPORT" as const,
    locationId: barrelsPub,
    title,
  };
}

function reviewRequestInput(kind: "APPROVAL_REQUEST" | "SUGGESTION", title: string) {
  return {
    description: "Element sintetic pentru verificarea preluării spre analiză.",
    expectedBenefit: kind === "SUGGESTION" ? "Validarea fluxului de analiză." : undefined,
    kind,
    locationId: barrelsPub,
    requestedDecision:
      kind === "APPROVAL_REQUEST" ? "Aprobarea fluxului sintetic de test." : undefined,
    title,
  };
}

async function createAlternateAssignee(
  identity: IdentityService,
  options: { active?: boolean; locationId?: string; roles?: AuthPrincipal["roles"] } = {},
) {
  return identity.createUser({
    active: options.active ?? true,
    displayName: `Executant alternativ ${crypto.randomUUID().slice(0, 8)}`,
    employeeCode: `alt.${crypto.randomUUID()}`,
    locationIds: [options.locationId ?? barrelsPub],
    roles: options.roles ?? ["TECHNICAL"],
    secret: "2468",
  });
}

async function createAssignedTask(service: WorkRequestsService, key: string) {
  const request = await service.create(problemInput(`Problemă ${key}`), key, staff);
  await service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, executive);
  const task = (await service.listTasks(executive)).find(
    (candidate) => candidate.sourceRequestId === request.id,
  );
  if (!task) throw new Error("Taskul de test lipsește.");
  return { request, task };
}

async function createBlockedTask(service: WorkRequestsService, key: string) {
  const { request, task } = await createAssignedTask(service, key);
  await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
  await service.transitionTask(task.id, { action: "START" }, technical);
  const blocked = await service.transitionTask(
    task.id,
    { action: "BLOCK", note: "Aștept piesa de schimb." },
    technical,
  );
  return { request, task: blocked };
}

async function createAwaitingResumePlan(service: WorkRequestsService, key: string) {
  const { request, task } = await createBlockedTask(service, key);
  const resumed = await service.transitionTask(
    task.id,
    { action: "RESUME", dueAt: new Date(Date.now() + 172_800_000).toISOString() },
    technical,
  );
  const plan = await service.getTaskResumePlan(task.id, executive);
  if (!plan.resumeNotificationId || !plan.snapshot) {
    throw new Error("Planul de reluare de test lipsește.");
  }
  return { plan, request, task: resumed };
}

async function expectResumePlanLocked(work: Promise<unknown>): Promise<void> {
  const caught = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(ConflictException);
  if (!(caught instanceof ConflictException)) return;
  expect(caught.getStatus()).toBe(409);
  expect(caught.getResponse()).toMatchObject({ error: "resume_plan_locked" });
}

async function createResolvedTaskForAssignee(
  service: WorkRequestsService,
  assignee: AuthPrincipal,
  key: string,
) {
  const request = await service.create(
    directProblemInput(`Rezolvare proprie ${key}`, assignee.userId),
    key,
    executive,
  );
  const task = (await service.listTasks(assignee)).find(
    (candidate) => candidate.sourceRequestId === request.id,
  );
  if (!task) throw new Error("Taskul de test lipsește.");
  await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, assignee);
  await service.transitionTask(task.id, { action: "START" }, assignee);
  const resolved = await service.transitionTask(
    task.id,
    { action: "RESOLVE", note: "Intervenția a fost finalizată." },
    assignee,
  );
  return { request, task: resolved };
}

async function setTaskDueAt(
  repository: WorkRequestsRepository,
  taskId: string,
  deadline: string | undefined,
): Promise<TaskDto> {
  const task = await repository.findTaskById(taskId);
  if (!task) throw new Error("Taskul de test lipsește.");
  return repository.updateTask({ ...task, dueAt: deadline });
}

function managerNotification(
  taskId: string,
  type: ManagerNotificationRecord["type"],
  createdAt: string,
  overrides: Partial<ManagerNotificationRecord> = {},
): ManagerNotificationRecord {
  return {
    assigneeName: "Tehnic Barrels Pub",
    createdAt,
    id: crypto.randomUUID(),
    locationId: barrelsPub,
    message: `Eveniment ${type}`,
    readAtByUserId: {},
    requestCode: `BH-${taskId}`,
    requestId: crypto.randomUUID(),
    taskCode: `BT-${taskId}`,
    taskId,
    title: `Task ${taskId}`,
    type,
    ...overrides,
  };
}

describe("Phase 3A memory-mode fail closed", () => {
  it.each(["reassign", "admin-close", "resume-plan", "blockage-review"] as const)(
    "%s refuses DM without canonical scopes and leaves every mutation sink unchanged",
    async (action) => {
      const current = createService(true);
      const { service, repository, audit, outbox } = current;
      const prepared = action === "resume-plan"
        ? await createAwaitingResumePlan(service, `scope-${action}`)
        : action === "blockage-review"
          ? await createBlockedTask(service, `scope-${action}`)
          : await createAssignedTask(service, `scope-${action}`);
      const task = prepared.task;
      const snapshot = async () => ({
        task: await repository.findTaskById(task.id), request: await repository.findById(task.sourceRequestId),
        audit: await audit.list(), outbox: await outbox.list(), notifications: await repository.listManagerNotifications(),
      });
      const before = await snapshot();
      const plan = action === "resume-plan" ? await service.getTaskResumePlan(task.id, executive) : undefined;
      const operation = action === "reassign"
        ? service.reassignTask(task.id, { assigneeId: technicalUserId, dueAt }, divisionManager)
        : action === "admin-close"
          ? service.adminCloseTask(task.id, { closureReason: "Synthetic reason" }, divisionManager)
          : action === "resume-plan"
            ? service.decideTaskResumePlan(task.id, { assigneeId: task.assigneeId, dueAt: task.dueAt,
              expectedTaskUpdatedAt: task.updatedAt, resumeNotificationId: plan?.resumeNotificationId }, divisionManager)
            : service.scheduleTaskBlockageReview(task.id, { reviewAt: dueAt,
              expectedBlockedAt: task.blockedAt, expectedBlockedReviewAt: task.blockedReviewAt,
              expectedTaskUpdatedAt: task.updatedAt }, divisionManager);
      await expect(operation).rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
      expect(await snapshot()).toEqual(before);
    },
  );
});

describe("WorkRequestsService", () => {
  it("deduplicates repeated submissions", async () => {
    const { audit, outbox, service } = createService();
    const input = problemInput("Frigider defect");

    const first = await service.create(input, "same-key", staff);
    const second = await service.create(input, "same-key", staff);

    expect(second.id).toBe(first.id);
    expect(await service.list(staff)).toHaveLength(1);
    expect(await audit.list()).toHaveLength(2);
    expect(await outbox.list()).toHaveLength(2);
  });

  it("rejects creation outside the user's location scope", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          description: "Test acces locație.",
          kind: "PROBLEM_REPORT",
          locationId: restaurantNava,
          title: "Locație interzisă",
        },
        "location-key",
        staff,
      ),
    ).rejects.toThrow();
  });

  it("requires approval-specific information", async () => {
    const { service } = createService();

    await expect(
      service.create(
        {
          description: "Avem nevoie de o achiziție.",
          kind: "APPROVAL_REQUEST",
          locationId: barrelsPub,
          title: "Aprobare achiziție",
        },
        "approval-key",
        staff,
      ),
    ).rejects.toThrow("Bad Request");
  });

  it.each(["APPROVAL_REQUEST", "SUGGESTION"] as const)(
    "signals a submitted %s in authorized manager Inbox until it is taken for review",
    async (kind) => {
      const { audit, outbox, service } = createService();
      const created = await service.create(
        reviewRequestInput(kind, `Preluare ${kind}`),
        `review-${kind}`,
        staff,
      );

      expect(created.status).toBe("SUBMITTED");
      expect((await service.listInbox(executive)).map((item) => item.id)).toContain(
        created.id,
      );
      expect((await service.listInbox(staff)).map((item) => item.id)).not.toContain(created.id);
      expect(
        (
          await service.listInbox({
            ...executive,
            locationIds: [restaurantNava],
          })
        ).map((item) => item.id),
      ).not.toContain(created.id);

      const reviewed = await service.takeForReview(created.id, executive);

      expect(reviewed.status).toBe("IN_REVIEW");
      expect((await service.listInbox(executive)).map((item) => item.id)).not.toContain(
        created.id,
      );
      expect((await service.list(staff)).find((item) => item.id === created.id)?.status).toBe(
        "IN_REVIEW",
      );
      expect(
        (await audit.list()).filter((event) => event.action === "request.review_started"),
      ).toMatchObject([{ actorId: executive.userId, resourceId: created.id }]);
      expect(
        (await outbox.list()).filter((event) => event.type === "request.review_started"),
      ).toMatchObject([{ aggregateId: created.id }]);
    },
  );

  it("enforces manager role and location scope before review takeover", async () => {
    const { service } = createService();
    const created = await service.create(
      reviewRequestInput("APPROVAL_REQUEST", "Aprobare protejată"),
      "protected-review",
      staff,
    );
    const outOfScopeManager = { ...executive, locationIds: [restaurantNava] };

    await expect(service.takeForReview(created.id, staff)).rejects.toThrow();
    await expect(service.takeForReview(created.id, outOfScopeManager)).rejects.toThrow();
    expect((await service.get(created.id, staff)).status).toBe("SUBMITTED");
  });

  it("allows exactly one concurrent takeover and rejects later transitions", async () => {
    const { audit, service } = createService();
    const created = await service.create(
      reviewRequestInput("SUGGESTION", "Sugestie concurentă"),
      "concurrent-review",
      staff,
    );

    const results = await Promise.allSettled([
      service.takeForReview(created.id, executive),
      service.takeForReview(created.id, { ...executive, userId: departmentManager.userId }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await service.get(created.id, staff)).status).toBe("IN_REVIEW");
    expect(
      (await audit.list()).filter((event) => event.action === "request.review_started"),
    ).toHaveLength(1);
    await expect(service.takeForReview(created.id, executive)).rejects.toThrow(
      "Cererea nu mai așteaptă preluarea spre analiză.",
    );
  });

  it.each([
    ["APPROVAL_REQUEST", "APPROVE", "APPROVED"],
    ["APPROVAL_REQUEST", "REJECT", "REJECTED"],
    ["SUGGESTION", "ACCEPT", "ACCEPTED"],
    ["SUGGESTION", "REJECT", "REJECTED"],
  ] as const)(
    "decides an in-review %s with %s and creates exactly one reporter Inbox decision",
    async (kind, action, expectedStatus) => {
      const { audit, outbox, service } = createService();
      const created = await service.create(
        reviewRequestInput(kind, `Decizie ${kind} ${action}`),
        `decision-${kind}-${action}`,
        staff,
      );
      await service.takeForReview(created.id, executive);

      const decided = await service.decideReview(created.id, { action }, executive);

      expect(decided.status).toBe(expectedStatus);
      expect((await service.list(staff)).find((item) => item.id === created.id)?.status).toBe(
        expectedStatus,
      );
      expect((await service.listInbox(staff)).filter((item) => item.id === created.id)).toEqual([
        expect.objectContaining({
          id: created.id,
          reporterId: staff.userId,
          status: expectedStatus,
        }),
      ]);
      expect((await service.listInbox(technical)).map((item) => item.id)).not.toContain(created.id);
      expect((await service.listInbox(executive)).map((item) => item.id)).not.toContain(
        created.id,
      );

      const read = await service.markDecisionRead(created.id, staff);
      expect(read.decisionReadAt).toEqual(expect.any(String));
      expect((await service.listInbox(staff)).find((item) => item.id === created.id)).toEqual(
        expect.objectContaining({
          decisionReadAt: read.decisionReadAt,
          id: created.id,
        }),
      );
      await expect(service.markDecisionRead(created.id, technical)).rejects.toThrow(
        "Decizia nu a fost găsită.",
      );
      expect(
        (await audit.list()).filter((event) => event.action === "request.review_decided"),
      ).toMatchObject([
        {
          actorId: executive.userId,
          metadata: { decision: expectedStatus, kind },
          resourceId: created.id,
        },
      ]);
      expect(
        (await outbox.list()).filter((event) => event.type === "request.review_decided"),
      ).toMatchObject([{ aggregateId: created.id, payload: { decision: expectedStatus, kind } }]);
    },
  );

  it.each(["APPROVE", "REJECT"] as const)("rejects an Executive's own approval decision %s and keeps it out of Inbox", async action => {
    const { service, audit, outbox } = createService();
    const created = await service.create(reviewRequestInput("APPROVAL_REQUEST", "Cerere proprie sintetică"), `self-${action}`, executive);
    expect((await service.listInbox(executive)).some(item => item.id === created.id)).toBe(false);
    await service.takeForReview(created.id, executive);
    const beforeAudit = await audit.list(), beforeOutbox = await outbox.list();
    await expect(service.decideReview(created.id, { action, decisionComment: "Synthetic" }, executive)).rejects.toMatchObject({ status: 403 });
    expect((await service.get(created.id, executive)).status).toBe("IN_REVIEW");
    expect(await audit.list()).toEqual(beforeAudit); expect(await outbox.list()).toEqual(beforeOutbox);
  });

  it("stores an optional approval comment with its author, time and audit, visible to the reporter", async () => {
    const { service, audit } = createService();
    const created = await service.create(reviewRequestInput("APPROVAL_REQUEST", "Comentariu sintetic"), "comment-test", staff);
    await service.takeForReview(created.id, executive);
    const decided = await service.decideReview(created.id, { action: "APPROVE", decisionComment: "  Instrucțiuni sintetice  " }, executive);
    expect(decided).toMatchObject({ decisionComment: "Instrucțiuni sintetice", decisionCommentAuthorId: executive.userId, decisionCommentAt: decided.updatedAt });
    expect((await service.listInbox(staff)).find(item => item.id === created.id)).toMatchObject({ decisionComment: "Instrucțiuni sintetice" });
    expect((await audit.list()).filter(event => event.action === "request.review_decided")).toMatchObject([{ actorId: executive.userId, metadata: { decisionComment: "Instrucțiuni sintetice", decidedAt: decided.updatedAt } }]);
    expect((await service.listInbox(technical)).map(item => item.id)).not.toContain(created.id);
    const otherManager = { ...executive, userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4199" };
    expect((await service.get(created.id, otherManager)).decisionComment).toBeUndefined();
  });

  it("does not commit a decision or its audit when its outbox write fails", async () => {
    const { service, audit, outbox } = createService();
    const created = await service.create(reviewRequestInput("APPROVAL_REQUEST", "Atomicitate sintetică"), "comment-rollback", staff);
    await service.takeForReview(created.id, executive);
    vi.spyOn(outbox, "append").mockRejectedValueOnce(new Error("synthetic outbox failure"));
    await expect(service.decideReview(created.id, { action: "APPROVE", decisionComment: "Test" }, executive)).rejects.toThrow();
    expect((await service.get(created.id, staff)).status).toBe("IN_REVIEW");
    expect((await audit.list()).filter(event => event.action === "request.review_decided")).toHaveLength(0);
  });

  it("enforces review state, action, manager role, and location before a final decision", async () => {
    const { service } = createService();
    const approval = await service.create(
      reviewRequestInput("APPROVAL_REQUEST", "Decizie protejată"),
      "protected-decision",
      staff,
    );

    await expect(
      service.decideReview(approval.id, { action: "APPROVE" }, executive),
    ).rejects.toThrow("Cererea nu mai este în analiză.");
    await service.takeForReview(approval.id, executive);
    await expect(
      service.decideReview(approval.id, { action: "ACCEPT" }, executive),
    ).rejects.toThrow("Cererea de aprobare poate fi aprobată sau respinsă.");
    await expect(service.decideReview(approval.id, { action: "APPROVE" }, staff)).rejects.toThrow();
    await expect(
      service.decideReview(
        approval.id,
        { action: "APPROVE" },
        { ...executive, locationIds: [restaurantNava] },
      ),
    ).rejects.toThrow();
    expect((await service.get(approval.id, staff)).status).toBe("IN_REVIEW");
  });

  it("allows exactly one concurrent final review decision and audits only the winner", async () => {
    const { audit, outbox, service } = createService();
    const created = await service.create(
      reviewRequestInput("SUGGESTION", "Decizie concurentă"),
      "concurrent-decision",
      staff,
    );
    await service.takeForReview(created.id, executive);

    const results = await Promise.allSettled([
      service.decideReview(created.id, { action: "ACCEPT" }, executive),
      service.decideReview(created.id, { action: "REJECT" }, { ...executive, userId: departmentManager.userId }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(["ACCEPTED", "REJECTED"]).toContain((await service.get(created.id, staff)).status);
    expect(
      (await audit.list()).filter((event) => event.action === "request.review_decided"),
    ).toHaveLength(1);
    expect(
      (await outbox.list()).filter((event) => event.type === "request.review_decided"),
    ).toHaveLength(1);
  });

  it("requires Executive or Division Manager for a staff recommendation", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Ușă defectă"), "proposal", staff);

    expect(request.status).toBe("AWAITING_ASSIGNMENT_APPROVAL");
    expect(await service.listTasks(staff)).toHaveLength(0);
    await expect(
      service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, locationManager),
    ).rejects.toThrow();

    const approved = await service.decideAssignment(
      request.id,
      { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId },
      executive,
    );
    expect(approved.status).toBe("ASSIGNED");
    expect(approved.assignmentProposal?.status).toBe("APPROVED");
    expect(await service.listTasks(executive)).toHaveLength(1);
  });

  it("keeps a staff problem without a recommendation in triage without creating a task", async () => {
    const { service } = createService();
    const request = await service.create(
      {
        description: "Problemă fără recomandare.",
        kind: "PROBLEM_REPORT",
        locationId: barrelsPub,
        title: "Problemă de analizat",
      },
      "staff-without-recommendation",
      staff,
    );

    expect(request.status).toBe("AWAITING_TRIAGE");
    expect(request.assignmentProposal).toBeUndefined();
    expect(await service.listTasks(staff)).toHaveLength(0);
    expect((await service.listInbox(executive)).map((item) => item.id)).toContain(request.id);
    expect((await service.listInbox(staff)).map((item) => item.id)).not.toContain(request.id);
  });

  it("returns a rejected recommendation to triage", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Echipament de verificat"), "reject", staff);

    const rejected = await service.decideAssignment(
      request.id,
      { action: "REJECT", reason: "Va fi ales un alt responsabil." },
      executive,
    );

    expect(rejected.status).toBe("AWAITING_TRIAGE");
    expect(rejected.assignmentProposal?.status).toBe("REJECTED");
    expect(await service.listTasks(executive)).toHaveLength(0);
  });

  it("requires a valid future dueAt for approval", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Termen obligatoriu"), "deadline", staff);

    await expect(
      service.decideAssignment(request.id, { action: "APPROVE" }, executive),
    ).rejects.toThrow();
    await expect(
      service.decideAssignment(request.id, { action: "APPROVE", dueAt: "not-a-date" }, executive),
    ).rejects.toThrow();
    await expect(
      service.decideAssignment(
        request.id,
        {
          action: "APPROVE",
          dueAt: new Date(Date.now() - 1_000).toISOString(),
        },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("lets an Executive Manager create and assign a task directly", async () => {
    const { service } = createService();
    const request = await service.create(
      directProblemInput("Problemă tehnică"),
      "direct-executive",
      executive,
    );
    const task = (await service.listTasks(executive))[0];

    expect(request.status).toBe("ASSIGNED");
    expect(request.assignedTaskId).toBe(task?.id);
    expect(request.assignmentProposal).toBeUndefined();
    expect(task).toMatchObject({ assigneeId: technicalUserId, dueAt });
    expect((await service.listInbox(executive)).some((item) => item.id === request.id)).toBe(false);
  });

  it("denies Division Manager direct independent assignment", async () => {
    const { service, repository, audit, outbox } = createService();
    await expect(service.create(directProblemInput("Problemă de divizie"), "direct-division", divisionManager)).rejects.toThrow();
    expect(await repository.list()).toEqual([]);
    expect(await repository.listTasks()).toEqual([]);
    expect(await audit.list()).toEqual([]);
    expect(await outbox.list()).toEqual([]);
  });

  it("requires assignee and dueAt for Executive and Division Manager problem reports", async () => {
    const { service } = createService();
    const withoutAssignee = {
      ...directProblemInput("Fără responsabil"),
      assigneeId: undefined,
    };
    const withoutDueAt = {
      ...directProblemInput("Fără termen"),
      dueAt: undefined,
    };

    await expect(
      service.create(withoutAssignee, "executive-without-assignee", executive),
    ).rejects.toThrow();
    await expect(
      service.create(withoutDueAt, "executive-without-deadline", executive),
    ).rejects.toThrow();
    await expect(
      service.create(withoutAssignee, "division-without-assignee", divisionManager),
    ).rejects.toThrow();
    await expect(
      service.create(withoutDueAt, "division-without-deadline", divisionManager),
    ).rejects.toThrow();
  });

  it("rejects a past dueAt for direct assignment", async () => {
    const { service } = createService();

    await expect(
      service.create(
        directProblemInput(
          "Termen expirat",
          technicalUserId,
          new Date(Date.now() - 1_000).toISOString(),
        ),
        "direct-past-deadline",
        executive,
      ),
    ).rejects.toThrow();
  });

  it("rejects direct assignment by Location or Department Manager", async () => {
    const { service } = createService();
    const input = directProblemInput("Atribuire nepermisă");

    await expect(
      service.create(input, "direct-location-manager", locationManager),
    ).rejects.toThrow();
    await expect(
      service.create(input, "direct-department-manager", departmentManager),
    ).rejects.toThrow();
  });

  it("denies Division Manager approval of unclassified independent Problem Report", async () => {
    const { service, repository } = createService();
    const request = await service.create(problemInput("Aprobare divizie"), "division", staff);
    await expect(service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, divisionManager)).rejects.toThrow();
    expect((await repository.findById(request.id))?.status).toBe("AWAITING_ASSIGNMENT_APPROVAL");
    expect(await repository.listTasks()).toEqual([]);
  });

  it("reads a historical task with a null due_at without inventing a dueAt", async () => {
    const taskPayload = {
      assigneeId: technicalUserId,
      assigneeName: "Tehnic Barrels Pub",
      blockedReviewAt: null,
      code: "BT-2026-0001",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: "Task istoric",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4201",
      locationId: barrelsPub,
      sourceRequestCode: "BH-2026-0001",
      sourceRequestId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4202",
      status: "ASSIGNED" as const,
      title: "Task istoric",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const query = vi.fn().mockResolvedValue({ rows: [{ payload: taskPayload, due_at: null }] });
    const repository = new WorkRequestsRepository({
      enabled: true,
      query,
    } as unknown as DatabaseService);

    const task = await repository.findTaskById(taskPayload.id);

    expect(task).toEqual({ ...taskPayload, responsibleDivisionId: null, predecessorTaskId: null,
      locationCode: null, locationName: null, responsibleDivisionCode: null, responsibleDivisionName: null });
    expect(task).not.toHaveProperty("dueAt");
  });

  it("stores dueAt in due_at and omits it from the persistent payload", async () => {
    const task = {
      assigneeId: technicalUserId,
      assigneeName: "Tehnic Barrels Pub",
      code: "BT-2026-0002",
      blockedReviewAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: "Task cu termen",
      dueAt,
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4203",
      locationId: barrelsPub,
      sourceRequestCode: "BH-2026-0002",
      sourceRequestId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4204",
      status: "ASSIGNED" as const,
      title: "Task cu termen",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const query = vi
      .fn()
      .mockResolvedValue({
        rows: [{ blocked_review_at: null, payload: { ...task, dueAt: undefined }, due_at: dueAt }],
      });
    const repository = new WorkRequestsRepository({
      enabled: true,
      query,
      transaction: (work: (tx: DatabaseTransaction) => Promise<TaskDto>) => work({query} as unknown as DatabaseTransaction),
    } as unknown as DatabaseService);

    const saved = await repository.saveTask(task);
    const insertParams = query.mock.calls[0]?.[1] as unknown[];
    const persistedPayload = JSON.parse(String(insertParams[8])) as Record<string, unknown>;

    expect(insertParams[4]).toBeNull();
    expect(insertParams[5]).toBeNull();
    expect(insertParams[6]).toBe(dueAt);
    expect(persistedPayload).not.toHaveProperty("dueAt");
    expect(persistedPayload).not.toHaveProperty("blockedReviewAt");
    expect(saved.dueAt).toBe(dueAt);
  });

  it("lets an Executive Manager reassign an ASSIGNED task", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-executive");
    const assignee = await createAlternateAssignee(identity);
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();

    const reassigned = await service.reassignTask(
      task.id,
      { assigneeId: assignee.id, dueAt: newDueAt },
      executive,
    );

    expect(reassigned).toMatchObject({
      assigneeId: assignee.id,
      dueAt: newDueAt,
      id: task.id,
      sourceRequestId: task.sourceRequestId,
      status: "ASSIGNED",
    });
  });

  it.each([
    ["an existing responsible division", reassignmentDivisionId],
    ["a null responsible division", null],
  ])("preserves %s during in-memory reassignment", async (_label, responsibleDivisionId) => {
    const { identity, repository, service } = createService(true);
    const { task } = await createAssignedTask(
      service,
      `reassign-responsible-division-${responsibleDivisionId ?? "null"}`,
    );
    await repository.updateTask({ ...task, responsibleDivisionId });
    const assignee = await createAlternateAssignee(identity);

    const operation = service.reassignTask(
      task.id,
      { assigneeId: assignee.id, dueAt: new Date(Date.now() + 172_800_000).toISOString() },
      executive,
    );
    if (!responsibleDivisionId) {
      await expect(operation).rejects.toMatchObject({
        response: { error: "task_responsible_division_required" },
        status: 409,
      });
      expect((await repository.findTaskById(task.id))?.responsibleDivisionId).toBeNull();
      return;
    }
    const reassigned = await operation;
    expect(reassigned.responsibleDivisionId).toBe(responsibleDivisionId);
    expect((await repository.findTaskById(task.id))?.responsibleDivisionId).toBe(
      responsibleDivisionId,
    );
  });

  it("denies memory-mode DM reassignment without a canonical scope, preserving Executive", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-division");
    const assignee = await createAlternateAssignee(identity);

    await expect(service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, divisionManager))
      .rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
    const reassigned = await service.reassignTask(
      task.id,
      { assigneeId: assignee.id, dueAt },
      executive,
    );

    expect(reassigned.assigneeId).toBe(assignee.id);
  });

  it("rejects reassignment by Location Manager or staff", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-permissions");
    const assignee = await createAlternateAssignee(identity);
    const input = { assigneeId: assignee.id, dueAt };

    await expect(service.reassignTask(task.id, input, locationManager)).rejects.toThrow();
    await expect(service.reassignTask(task.id, input, staff)).rejects.toThrow();
  });

  it("rejects an inactive new assignee", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-inactive");
    const assignee = await createAlternateAssignee(identity, { active: false });

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow();
  });

  it("rejects an EXTERNAL_PARTNER new assignee", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-external");
    const assignee = await createAlternateAssignee(identity, { roles: ["EXTERNAL_PARTNER"] });

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow();
  });

  it("rejects a new assignee from another location", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-location");
    const assignee = await createAlternateAssignee(identity, { locationId: restaurantNava });

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow();
  });

  it("requires a future dueAt for reassignment", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-deadline");
    const assignee = await createAlternateAssignee(identity);

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id }, executive),
    ).rejects.toThrow();
    await expect(
      service.reassignTask(
        task.id,
        { assigneeId: assignee.id, dueAt: new Date(Date.now() - 1_000).toISOString() },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("rejects reassignment of a RESOLVED task", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-resolved");
    const assignee = await createAlternateAssignee(identity);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(task.id, { action: "RESOLVE", note: "Rezolvat." }, technical);

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow();
  });

  it("resets current operational state when reassigning an IN_PROGRESS task", async () => {
    const { identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-progress");
    const assignee = await createAlternateAssignee(identity);
    await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);

    const reassigned = await service.reassignTask(
      task.id,
      { assigneeId: assignee.id, dueAt },
      executive,
    );

    expect(reassigned).toMatchObject({ assigneeId: assignee.id, dueAt, status: "ASSIGNED" });
    expect(reassigned.seenAt).toBeUndefined();
    expect(reassigned.acknowledgedAt).toBeUndefined();
    expect(reassigned.startedAt).toBeUndefined();
  });

  it("preserves the previous block reason in audit when reassigning a BLOCKED task", async () => {
    const { audit, identity, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-blocked");
    const assignee = await createAlternateAssignee(identity);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Aștept piesa de schimb." },
      technical,
    );

    const reassigned = await service.reassignTask(
      task.id,
      { assigneeId: assignee.id, dueAt },
      executive,
    );
    const event = (await audit.list()).find((candidate) => candidate.action === "task.reassigned");

    expect(reassigned.status).toBe("ASSIGNED");
    expect(reassigned.blockedReviewAt).toBeNull();
    expect(reassigned.blockReason).toBeUndefined();
    expect(event?.metadata?.previousBlockReason).toBe("Aștept piesa de schimb.");
  });

  it("lets an Executive Manager reassign a task to the same assignee", async () => {
    const { audit, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-same-assignee");
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();

    const reassigned = await service.reassignTask(
      task.id,
      { assigneeId: task.assigneeId, dueAt: newDueAt },
      executive,
    );
    const event = (await audit.list()).find((candidate) => candidate.action === "task.reassigned");

    expect(reassigned).toMatchObject({
      assigneeId: task.assigneeId,
      dueAt: newDueAt,
      id: task.id,
      sourceRequestId: task.sourceRequestId,
      status: "ASSIGNED",
    });
    expect(reassigned.acknowledgedAt).toBeUndefined();
    expect(reassigned.startedAt).toBeUndefined();
    expect(event?.metadata).toMatchObject({
      newAssigneeId: task.assigneeId,
      previousAssigneeId: task.assigneeId,
      previousStatus: "IN_PROGRESS",
    });
  });

  it("does not record a successful reassignment audit when the guarded update conflicts", async () => {
    const { audit, identity, repository, service } = createService(true);
    const { task } = await createAssignedTask(service, "reassign-conflict");
    const assignee = await createAlternateAssignee(identity);
    vi.spyOn(repository, "reassignTask").mockRejectedValueOnce(new TaskReassignmentConflictError());

    await expect(
      service.reassignTask(task.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow("Taskul a fost modificat");

    const unchanged = await repository.findTaskById(task.id);
    expect(unchanged).toMatchObject({
      assigneeId: task.assigneeId,
      dueAt: task.dueAt,
      status: task.status,
    });
    expect((await audit.list()).filter((event) => event.action === "task.reassigned")).toHaveLength(
      0,
    );
  });

  it.each([executive, divisionManager])(
    "preserves Executive ASSIGNED closure and fails closed for $roles without canonical scopes",
    async (manager) => {
      const { audit, outbox, repository, service } = createService();
      const { request, task } = await createAssignedTask(service, "admin-close-assigned");
      const before = await repository.updateTask({
        ...task,
        responsibleDivisionId: crypto.randomUUID(),
        seenAt: task.createdAt,
        acknowledgedAt: task.createdAt,
        startedAt: task.createdAt,
        blockedAt: task.createdAt,
        blockReason: "Istoric păstrat, nu o nouă blocare.",
      });
      if (!manager.roles.includes("EXECUTIVE_MANAGER")) {
        const beforeRequest = await repository.findById(request.id);
        const beforeAudit = await audit.list();
        const beforeOutbox = await outbox.list();
        await expect(service.adminCloseTask(task.id, { closureReason: "Nepermis." }, manager))
          .rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
        expect(await repository.findTaskById(task.id)).toEqual(before);
        expect(await repository.findById(request.id)).toEqual(beforeRequest);
        expect(await audit.list()).toEqual(beforeAudit);
        expect(await outbox.list()).toEqual(beforeOutbox);
        return;
      }
      const closed = await service.adminCloseTask(
        task.id, { closureReason: "  Nu mai este necesar.  " }, manager,
      );
      expect(closed).toEqual({
        ...before, blockedReviewAt: null, status: "ADMIN_CLOSED",
        closureReason: "Nu mai este necesar.", closedById: manager.userId,
        closedAt: closed.updatedAt, updatedAt: closed.updatedAt,
      });
      expect(Date.parse(closed.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
      for (const field of ["resolvedAt", "resolutionNotes", "verifiedAt", "verificationNote", "verifiedById"]) {
        expect(closed).not.toHaveProperty(field);
      }
      expect(await repository.findById(request.id)).toMatchObject({
        status: "CLOSED", administrativeClosureReason: "Nu mai este necesar.",
        administrativelyClosedById: manager.userId, closedAt: closed.closedAt,
        updatedAt: closed.updatedAt,
        // Legacy Work Request metadata is not a Task verification.
        verifiedById: manager.userId,
      });
      const events = (await audit.list()).filter((event) => event.action === "task.admin_closed");
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: manager.userId,
        metadata: {
          previousStatus: "ASSIGNED", assigneeId: before.assigneeId, dueAt: before.dueAt,
          closureReason: closed.closureReason, closedAt: closed.closedAt,
          sourceRequestId: request.id,
        },
      });
      expect(await service.listManagerNotifications(manager)).toMatchObject([
        { type: "TASK_ADMIN_CLOSED", taskId: task.id, taskStatus: "ADMIN_CLOSED" },
      ]);
      const notifications = (await repository.listManagerNotifications())
        .filter((event) => event.type === "TASK_ADMIN_CLOSED");
      expect(notifications).toHaveLength(1);
      const notification = notifications[0];
      if (!notification) throw new Error("Notificarea de închidere administrativă lipsește.");
      await repository.saveManagerNotification({
        ...notification,
        // Simulate a historical row created before actor read-state was persisted.
        readAtByUserId: {},
      });
      expect(await service.listManagerNotifications(manager)).toMatchObject([
        { taskId: task.id, type: "TASK_ADMIN_CLOSED", read: true },
      ]);
      expect(
        await service.listManagerNotifications({ ...executive, userId: crypto.randomUUID() }),
      ).toMatchObject([{ taskId: task.id, type: "TASK_ADMIN_CLOSED", read: false }]);
      const outboxEvents = (await outbox.list()).filter((event) => event.type === "task.admin_closed");
      expect(outboxEvents).toHaveLength(1);
      expect(outboxEvents[0]?.payload).toMatchObject({
        assigneeId: before.assigneeId, closedAt: closed.closedAt,
        requestId: request.id, taskUpdatedAt: closed.updatedAt,
      });
      await expect(service.adminCloseTask(task.id, { closureReason: "Duplicat" }, manager))
        .rejects.toBeInstanceOf(ConflictException);
      expect((await audit.list()).filter((event) => event.action === "task.admin_closed")).toHaveLength(1);
      expect((await outbox.list()).filter((event) => event.type === "task.admin_closed")).toHaveLength(1);
    },
  );

  it.each([staff, locationManager, departmentManager, technical,
    { ...executive, locationIds: [restaurantNava] }])(
    "denies ASSIGNED administrative closure to $roles with location scope $locationIds",
    async (principal) => {
      const { service, repository, audit, outbox } = createService();
      const { task, request } = await createAssignedTask(service, "admin-close-assigned-denied");
      const before = await repository.findTaskById(task.id);
      const sourceBefore = await repository.findById(request.id);
      await expect(service.adminCloseTask(task.id, { closureReason: "Nepermis." }, principal))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(await repository.findTaskById(task.id)).toEqual(before);
      expect(await repository.findById(request.id)).toEqual(sourceBefore);
      expect((await audit.list()).filter((event) => event.action === "task.admin_closed")).toHaveLength(0);
      expect((await outbox.list()).filter((event) => event.type === "task.admin_closed")).toHaveLength(0);
    },
  );

  it.each(["ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "ADMIN_CLOSED", "UNKNOWN"])(
    "rejects administrative closure of %s in service and authoritative memory repository",
    async (status) => {
      const { service, repository } = createService();
      const { task } = await createAssignedTask(service, "admin-close-unsupported");
      const before = await repository.updateTask({ ...task, status: status as TaskDto["status"] });
      await expect(service.adminCloseTask(task.id, { closureReason: "Nepermis." }, executive))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(repository.adminCloseTask({
        // Persistence fixture: authorization is exercised by the service integration suites.
        authorizeTaskWrite: () => undefined,
        taskId: task.id, actorId: executive.userId, closureReason: "Nepermis.",
        expectedTaskUpdatedAt: before.updatedAt,
      })).rejects.toBeInstanceOf(TaskAdminClosureConflictError);
      expect(await repository.findTaskById(task.id)).toEqual(before);
    },
  );

  it.each([{}, { closureReason: "   " }, { closureReason: "x".repeat(2001) }])(
    "rejects an invalid ASSIGNED administrative closure reason %#",
    async (input) => {
      const { service, repository } = createService();
      const { task } = await createAssignedTask(service, "admin-close-invalid-reason");
      await expect(service.adminCloseTask(task.id, input, executive))
        .rejects.toMatchObject({ response: { error: "validation_failed", fields: { closureReason: expect.any(Array) } } });
      expect(await repository.findTaskById(task.id)).toEqual(task);
    },
  );

  it("rejects a stale ASSIGNED administrative close after the memory status changes", async () => {
    const { repository, service, audit, outbox } = createService();
    const { task } = await createAssignedTask(service, "admin-close-stale-assigned");
    const close = repository.adminCloseTask.bind(repository);
    vi.spyOn(repository, "adminCloseTask").mockImplementationOnce(async (input) => {
      // Same timestamp proves the status guard, independently of version protection.
      await repository.updateTask({ ...task, status: "IN_PROGRESS" });
      return close(input);
    });
    await expect(service.adminCloseTask(task.id, { closureReason: "Stale" }, executive))
      .rejects.toBeInstanceOf(ConflictException);
    expect(await repository.findTaskById(task.id)).toMatchObject({ status: "IN_PROGRESS" });
    expect((await audit.list()).filter((event) => event.action === "task.admin_closed")).toHaveLength(0);
    expect((await outbox.list()).filter((event) => event.type === "task.admin_closed")).toHaveLength(0);
  });

  it.each(["ACKNOWLEDGE", "MARK_SEEN"] as const)(
    "rejects stale lifecycle %s after memory admin-close without success side effects",
    async (action) => {
      const { repository, service, audit, outbox } = createService();
      const { task, request } = await createAssignedTask(service, "memory-stale-lifecycle");
      const write = repository.updateTask.bind(repository);
      let closed: TaskDto | undefined;
      let sourceAfterClose: Awaited<ReturnType<WorkRequestsRepository["findById"]>>;
      vi.spyOn(repository, "updateTask").mockImplementationOnce(async (...args) => {
        closed = await service.adminCloseTask(task.id, { closureReason: "Admin-close wins." }, executive);
        sourceAfterClose = await repository.findById(request.id);
        return write(...args);
      });
      await expect(service.transitionTask(task.id, { action }, technical)).rejects.toMatchObject({
        status: 409, response: { error: "task_state_changed" },
      });
      expect(closed).toMatchObject({ status: "ADMIN_CLOSED", closureReason: "Admin-close wins." });
      expect(await repository.findTaskById(task.id)).toEqual(closed);
      expect(await repository.findById(request.id)).toEqual(sourceAfterClose);
      expect((await audit.list()).filter((event) => event.action === `task.${action.toLowerCase()}`)).toHaveLength(0);
      expect((await outbox.list()).filter((event) => event.type === `task.${action.toLowerCase()}`)).toHaveLength(0);
      expect((await audit.list()).filter((event) => event.action === "task.admin_closed")).toHaveLength(1);
      expect((await outbox.list()).filter((event) => event.type === "task.admin_closed")).toHaveLength(1);
      expect((await repository.listManagerNotifications()).filter((event) => event.type === "TASK_ADMIN_CLOSED")).toHaveLength(1);
    },
  );

  it.each(["version", "status"] as const)(
    "rejects guarded lifecycle writes with a different source %s in memory",
    async (mismatch) => {
      const { repository, service } = createService();
      const { task } = await createAssignedTask(service, "memory-lifecycle-cas");
      const expected = {
        status: mismatch === "status" ? "ACKNOWLEDGED" as const : task.status,
        updatedAt: mismatch === "version"
          ? new Date(Date.parse(task.updatedAt) + 1).toISOString() : task.updatedAt,
      };
      await expect(repository.updateTask({ ...task, seenAt: task.createdAt }, expected))
        .rejects.toBeInstanceOf(TaskStateConflictError);
      expect(await repository.findTaskById(task.id)).toEqual(task);
    },
  );

  it("preserves fresh MARK_SEEN status semantics and no-op behavior in memory", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "mark-seen-closed-current");
    const closed = await service.adminCloseTask(task.id, { closureReason: "Închis." }, executive);
    const seen = await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical);
    expect(seen).toEqual({ ...closed, seenAt: seen.updatedAt, updatedAt: seen.updatedAt });
    expect(Date.parse(seen.updatedAt)).toBeGreaterThan(Date.parse(closed.updatedAt));
    const write = vi.spyOn(repository, "updateTask");
    expect(await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical)).toEqual(seen);
    expect(write).not.toHaveBeenCalled();
  });

  it("lets an Executive Manager administratively close a BLOCKED task", async () => {
    const { audit, outbox, service } = createService();
    const { request, task } = await createBlockedTask(service, "admin-close-executive");
    const closureReason = "Intervenția nu mai este necesară.";

    const closed = await service.adminCloseTask(task.id, { closureReason }, executive);
    expect(closed.blockedReviewAt).toBeNull();
    const source = await service.get(request.id, executive);
    const event = (await audit.list()).find(
      (candidate) => candidate.action === "task.admin_closed",
    );
    const notification = (await service.listManagerNotifications(executive)).find(
      (candidate) => candidate.type === "TASK_ADMIN_CLOSED",
    );
    const outboxEvent = (await outbox.list()).find(
      (candidate) => candidate.type === "task.admin_closed",
    );

    expect(closed).toMatchObject({
      blockReason: "Aștept piesa de schimb.",
      closedById: executive.userId,
      closureReason,
      dueAt: task.dueAt,
      id: task.id,
      sourceRequestId: task.sourceRequestId,
      status: "ADMIN_CLOSED",
    });
    expect(closed.closedAt).toBeTruthy();
    expect(closed.resolutionNotes).toBeUndefined();
    expect(closed.managerDecision).toBeUndefined();
    expect(source).toMatchObject({
      administrativeClosureReason: closureReason,
      administrativelyClosedById: executive.userId,
      status: "CLOSED",
    });
    expect(source.status).not.toBe("RESOLVED");
    expect(event?.metadata).toMatchObject({
      assigneeId: task.assigneeId,
      blockReason: task.blockReason,
      closedById: executive.userId,
      closureReason,
      dueAt: task.dueAt,
      previousStatus: "BLOCKED",
      sourceRequestId: task.sourceRequestId,
      taskId: task.id,
    });
    expect(event?.metadata?.closedAt).toBeTruthy();
    expect(notification).toMatchObject({
      message: `Task închis administrativ: ${closureReason}`,
      taskId: task.id,
      taskStatus: "ADMIN_CLOSED",
      type: "TASK_ADMIN_CLOSED",
    });
    expect(outboxEvent?.payload).toMatchObject({ closureReason, requestId: request.id });
  });

  it("denies memory-mode DM BLOCKED closure without a canonical scope, preserving Executive", async () => {
    const { service } = createService();
    const { task } = await createBlockedTask(service, "admin-close-division");

    await expect(service.adminCloseTask(task.id, { closureReason: "Lucrarea a fost anulată." }, divisionManager))
      .rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
    const closed = await service.adminCloseTask(
      task.id,
      { closureReason: "Lucrarea a fost anulată." },
      executive,
    );

    expect(closed).toMatchObject({
      closedById: executive.userId,
      status: "ADMIN_CLOSED",
    });
  });

  it("rejects administrative closure by unauthorized roles", async () => {
    const { service } = createService();
    const { task } = await createBlockedTask(service, "admin-close-permissions");
    const input = { closureReason: "Închidere nepermisă." };

    await expect(service.adminCloseTask(task.id, input, staff)).rejects.toThrow();
    await expect(service.adminCloseTask(task.id, input, locationManager)).rejects.toThrow();
    await expect(service.adminCloseTask(task.id, input, departmentManager)).rejects.toThrow();
  });

  it("rejects an ACKNOWLEDGED task and requires a non-empty closure reason", async () => {
    const { service } = createService();
    const { task: assigned } = await createAssignedTask(service, "admin-close-state");
    await service.transitionTask(assigned.id, { action: "ACKNOWLEDGE" }, technical);

    await expect(
      service.adminCloseTask(assigned.id, { closureReason: "Task deja preluat." }, executive),
    ).rejects.toThrow();

    const { service: blockedService } = createService();
    const { task: blocked } = await createBlockedTask(blockedService, "admin-close-reason");
    await expect(blockedService.adminCloseTask(blocked.id, {}, executive)).rejects.toThrow();
    await expect(
      blockedService.adminCloseTask(blocked.id, { closureReason: "   " }, executive),
    ).rejects.toThrow();
  });

  it("keeps ADMIN_CLOSED terminal and prevents reassignment or reopening", async () => {
    const { identity, service } = createService();
    const { task } = await createBlockedTask(service, "admin-close-terminal");
    const closed = await service.adminCloseTask(
      task.id,
      { closureReason: "Problema ține de un terț." },
      executive,
    );
    const assignee = await createAlternateAssignee(identity);

    for (const transition of [
      { action: "ACKNOWLEDGE" as const },
      { action: "START" as const },
      { action: "RESUME" as const },
      { action: "RESOLVE" as const, note: "Nu trebuie permis." },
    ]) {
      await expect(service.transitionTask(closed.id, transition, technical)).rejects.toThrow();
    }
    await expect(
      service.reassignTask(closed.id, { assigneeId: assignee.id, dueAt }, executive),
    ).rejects.toThrow();
    await expect(
      service.verifyTaskResolution(
        closed.id,
        { action: "REOPEN", reason: "Nu trebuie redeschis." },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("does not create an administrative closure audit when the guarded update conflicts", async () => {
    const { audit, repository, service } = createService();
    const { task } = await createBlockedTask(service, "admin-close-conflict");
    vi.spyOn(repository, "adminCloseTask").mockRejectedValueOnce(
      new TaskAdminClosureConflictError(),
    );

    await expect(
      service.adminCloseTask(task.id, { closureReason: "Închidere concurentă." }, executive),
    ).rejects.toThrow("Taskul a fost modificat");

    expect(await repository.findTaskById(task.id)).toMatchObject({
      blockReason: task.blockReason,
      status: "BLOCKED",
    });
    expect(
      (await audit.list()).filter((event) => event.action === "task.admin_closed"),
    ).toHaveLength(0);
    expect(
      (await service.listManagerNotifications(executive)).filter(
        (notification) => notification.type === "TASK_ADMIN_CLOSED",
      ),
    ).toHaveLength(0);
  });

  it("keeps TASK_RESOLVED semantically distinct from ADMIN_CLOSED", async () => {
    const { service } = createService();
    const { request, task } = await createAssignedTask(service, "resolved-versus-admin-closed");
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    const resolved = await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Problema a fost rezolvată." },
      technical,
    );

    expect(resolved).toMatchObject({
      resolutionNotes: "Problema a fost rezolvată.",
      status: "RESOLVED",
    });
    expect(resolved.closureReason).toBeUndefined();
    const source = await service.get(request.id, executive);
    expect(source.status).toBe("RESOLVED");
    expect(source.administrativeClosureReason).toBeUndefined();
    await expect(
      service.adminCloseTask(
        resolved.id,
        { closureReason: "Nu trebuie convertit în închidere administrativă." },
        executive,
      ),
    ).rejects.toThrow();
  });

  it("returns only the latest repeated TASK_BLOCKED notification for one task", async () => {
    const { repository, service } = createService();
    const older = managerNotification(
      "task-repeated-block",
      "TASK_BLOCKED",
      "2026-08-14T08:00:00.000Z",
    );
    const latest = managerNotification(
      "task-repeated-block",
      "TASK_BLOCKED",
      "2026-08-14T09:00:00.000Z",
    );
    await repository.saveManagerNotification(older);
    await repository.saveManagerNotification(latest);

    expect((await service.listManagerNotifications(executive)).map((item) => item.id)).toEqual([
      latest.id,
    ]);
  });

  it("returns only TASK_RESOLVED after an older TASK_BLOCKED for the same task", async () => {
    const { repository, service } = createService();
    await repository.saveManagerNotification(
      managerNotification("task-resolved-latest", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    const resolved = managerNotification(
      "task-resolved-latest",
      "TASK_RESOLVED",
      "2026-08-14T09:00:00.000Z",
    );
    await repository.saveManagerNotification(resolved);

    expect(await service.listManagerNotifications(executive)).toMatchObject([
      { id: resolved.id, type: "TASK_RESOLVED" },
    ]);
  });

  it("returns only TASK_ADMIN_CLOSED after older blocked and resolved events", async () => {
    const { repository, service } = createService();
    await repository.saveManagerNotification(
      managerNotification("task-admin-closed-latest", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    await repository.saveManagerNotification(
      managerNotification("task-admin-closed-latest", "TASK_RESOLVED", "2026-08-14T09:00:00.000Z"),
    );
    const adminClosed = managerNotification(
      "task-admin-closed-latest",
      "TASK_ADMIN_CLOSED",
      "2026-08-14T10:00:00.000Z",
    );
    await repository.saveManagerNotification(adminClosed);

    expect(await service.listManagerNotifications(executive)).toMatchObject([
      { id: adminClosed.id, type: "TASK_ADMIN_CLOSED" },
    ]);
  });

  it("returns one latest notification for each different task", async () => {
    const { repository, service } = createService();
    const firstLatest = managerNotification(
      "task-first",
      "TASK_RESOLVED",
      "2026-08-14T10:00:00.000Z",
    );
    const secondLatest = managerNotification(
      "task-second",
      "TASK_BLOCKED",
      "2026-08-14T11:00:00.000Z",
    );
    await repository.saveManagerNotification(
      managerNotification("task-first", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    await repository.saveManagerNotification(firstLatest);
    await repository.saveManagerNotification(secondLatest);

    expect((await service.listManagerNotifications(executive)).map((item) => item.id)).toEqual([
      secondLatest.id,
      firstLatest.id,
    ]);
  });

  it("sorts deduplicated manager notifications by createdAt descending", async () => {
    const { repository, service } = createService();
    const middle = managerNotification("task-middle", "TASK_BLOCKED", "2026-08-14T10:00:00.000Z");
    const newest = managerNotification("task-newest", "TASK_RESOLVED", "2026-08-14T12:00:00.000Z");
    const oldest = managerNotification("task-oldest", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z");
    await repository.saveManagerNotification(middle);
    await repository.saveManagerNotification(newest);
    await repository.saveManagerNotification(oldest);

    expect(
      (await service.listManagerNotifications(executive)).map((item) => item.createdAt),
    ).toEqual([newest.createdAt, middle.createdAt, oldest.createdAt]);
  });

  it("counts unread manager notifications only from the latest event per task", async () => {
    const { repository, service } = createService();
    await repository.saveManagerNotification(
      managerNotification("task-read-latest", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    await repository.saveManagerNotification(
      managerNotification("task-read-latest", "TASK_RESOLVED", "2026-08-14T09:00:00.000Z", {
        readAtByUserId: { [executive.userId]: "2026-08-14T09:30:00.000Z" },
      }),
    );
    await repository.saveManagerNotification(
      managerNotification("task-unread-latest", "TASK_BLOCKED", "2026-08-14T10:00:00.000Z"),
    );

    expect(await service.getManagerNotificationSummary(executive)).toEqual({
      adminClosed: 0,
      blocked: 1,
      resumed: 0,
      resolved: 0,
      unread: 1,
    });
  });

  it("keeps all historical manager notifications in the repository", async () => {
    const { repository, service } = createService();
    await repository.saveManagerNotification(
      managerNotification("task-history", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    await repository.saveManagerNotification(
      managerNotification("task-history", "TASK_RESOLVED", "2026-08-14T09:00:00.000Z"),
    );
    await repository.saveManagerNotification(
      managerNotification("task-history", "TASK_BLOCKED", "2026-08-14T10:00:00.000Z"),
    );

    expect(await service.listManagerNotifications(executive)).toHaveLength(1);
    expect(await repository.listManagerNotifications()).toHaveLength(3);
    expect(await repository.listTaskBlockageNotifications("task-history")).toMatchObject([
      { createdAt: "2026-08-14T08:00:00.000Z", type: "TASK_BLOCKED" },
      { createdAt: "2026-08-14T10:00:00.000Z", type: "TASK_BLOCKED" },
    ]);
  });

  it("does not affect pending assignment decisions in the management inbox", async () => {
    const { repository, service } = createService();
    const pending = await service.create(
      problemInput("Decizie de atribuire"),
      "pending-inbox",
      staff,
    );
    await repository.saveManagerNotification(
      managerNotification("unrelated-task", "TASK_BLOCKED", "2026-08-14T08:00:00.000Z"),
    );
    await repository.saveManagerNotification(
      managerNotification("unrelated-task", "TASK_RESOLVED", "2026-08-14T09:00:00.000Z"),
    );

    expect(await service.listInbox(executive)).toMatchObject([
      { id: pending.id, assignmentProposal: { status: "PENDING" } },
    ]);
  });

  it("stores reassigned dueAt only in due_at", async () => {
    const expectedUpdatedAt = "2026-01-02T00:00:00.000Z";
    const task = {
      assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4301",
      assigneeName: "Executant nou",
      code: "BT-2026-0003",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: "Task reatribuit",
      dueAt,
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4302",
      locationId: barrelsPub,
      sourceRequestCode: "BH-2026-0003",
      sourceRequestId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4303",
      status: "ASSIGNED" as const,
      title: "Task reatribuit",
      updatedAt: new Date().toISOString(),
    };
    const query = vi.fn(async (text: string, _values?: readonly unknown[]) => {
      if (text.includes("AS changed_at")) return {rows:[{changed_at:task.updatedAt}]};
      if (text.includes("FROM tasks WHERE id = $1 FOR UPDATE")) {
        return {
          rows: [
            {
              assignee_id: task.assigneeId,
              due_at: dueAt,
              location_id: task.locationId,
              payload: { ...task, dueAt: undefined, updatedAt: expectedUpdatedAt },
              source_request_id: task.sourceRequestId,
            },
          ],
        };
      }
      if (text.includes("task_reassignment_operations") && text.includes("SELECT")) return {rows:[]};
      if (text.includes("INSERT INTO task_reassignment_operations")) return {rows:[{id:"operation"}]};
      if (text.includes("FROM manager_notifications")) return { rows: [] };
      if (text.includes("FROM users")) {
        return { rows: [{ display_name: task.assigneeName, id: task.assigneeId, active:true, location_ids:[barrelsPub], roles:["EXECUTIVE_MANAGER"] }] };
      }
      if (text.includes("FROM work_requests")) {
        return {
          rows: [
            {
              payload: {
                assignedTaskId: task.id,
                code: task.sourceRequestCode,
                createdAt: task.createdAt,
                description: task.description,
                id: task.sourceRequestId,
                kind: "PROBLEM_REPORT",
                locationId: task.locationId,
                reporterId: staff.userId,
                status: "IN_PROGRESS",
                title: task.title,
                updatedAt: expectedUpdatedAt,
              },
            },
          ],
        };
      }
      if (text.includes("UPDATE work_requests")) return { rows: [{ id: task.sourceRequestId }] };
      if (text.includes("INSERT INTO audit_events") || text.includes("INSERT INTO outbox_events")) {
        return { rows: [] };
      }
      return {
        rows: [
          {
            assignee_id: task.assigneeId,
            due_at: dueAt,
            location_id: task.locationId,
            payload: { ...task, dueAt: undefined },
            source_request_id: task.sourceRequestId,
          },
        ],
      };
    });
    const transaction = vi.fn(
      <Result>(work: (transaction: DatabaseTransaction) => Promise<Result>) =>
        work({ query } as unknown as DatabaseTransaction),
    );
    const repository = new WorkRequestsRepository({
      enabled: true,
      query,
      transaction,
    } as unknown as DatabaseService);

    await repository.reassignTask({
      operationId: "30000000-0000-4000-8000-000000000019",
      // Persistence fixture: authorization is exercised by the service integration suites.
      authorizeTaskWrite: () => undefined,
      // Storage serialization test; service eligibility is tested through real fixtures.
      validateEligibility: async () => undefined,
      actorId: executive.userId,
      assigneeId: task.assigneeId,
      assigneeName: task.assigneeName,
      dueAt,
      expectedTaskUpdatedAt: expectedUpdatedAt,
      taskId: task.id,
      updatedAt: task.updatedAt,
    });
    const updateCall = query.mock.calls.find(([text]) => text.includes("UPDATE tasks"));
    const params = updateCall?.[1] as unknown[];
    const payload = JSON.parse(String(params[2])) as Record<string, unknown>;

    expect(params[3]).toBe(dueAt);
    expect(payload).not.toHaveProperty("dueAt");
  });

  it("counts an IN_PROGRESS task with a past dueAt as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-in-progress");
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 1 });
  });

  it("counts an ACKNOWLEDGED task with a past dueAt as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-acknowledged");
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 1 });
  });

  it("counts an ASSIGNED task with a past dueAt as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-assigned");
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 1 });
  });

  it("does not treat an already BLOCKED task with a past dueAt as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createBlockedTask(service, "overdue-blocked");
    const blocked = await setTaskDueAt(
      repository,
      task.id,
      new Date(Date.now() - 60_000).toISOString(),
    );

    expect(blocked).toMatchObject({ blockReason: "Aștept piesa de schimb.", status: "BLOCKED" });
    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 0 });
  });

  it("does not treat a RESOLVED task as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-resolved");
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Intervenția a fost finalizată." },
      technical,
    );
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 0 });
  });

  it("does not treat an ADMIN_CLOSED task as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createBlockedTask(service, "overdue-admin-closed");
    await service.adminCloseTask(
      task.id,
      { closureReason: "Taskul nu mai este necesar." },
      executive,
    );
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 0 });
  });

  it("does not treat a historical task without dueAt as overdue", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-historical");
    await setTaskDueAt(repository, task.id, undefined);

    expect(await service.getTaskSummary(technical)).toMatchObject({ overdue: 0 });
  });

  it("prevents overdue tasks from bypassing BLOCK through normal transitions", async () => {
    const assignedContext = createService();
    const assigned = await createAssignedTask(assignedContext.service, "overdue-bypass-assigned");
    await setTaskDueAt(
      assignedContext.repository,
      assigned.task.id,
      new Date(Date.now() - 60_000).toISOString(),
    );

    const acknowledgedContext = createService();
    const acknowledged = await createAssignedTask(
      acknowledgedContext.service,
      "overdue-bypass-acknowledged",
    );
    await acknowledgedContext.service.transitionTask(
      acknowledged.task.id,
      { action: "ACKNOWLEDGE" },
      technical,
    );
    await setTaskDueAt(
      acknowledgedContext.repository,
      acknowledged.task.id,
      new Date(Date.now() - 60_000).toISOString(),
    );

    const progressContext = createService();
    const progress = await createAssignedTask(progressContext.service, "overdue-bypass-progress");
    await progressContext.service.transitionTask(
      progress.task.id,
      { action: "ACKNOWLEDGE" },
      technical,
    );
    await progressContext.service.transitionTask(progress.task.id, { action: "START" }, technical);
    await setTaskDueAt(
      progressContext.repository,
      progress.task.id,
      new Date(Date.now() - 60_000).toISOString(),
    );

    await expect(
      assignedContext.service.transitionTask(
        assigned.task.id,
        { action: "ACKNOWLEDGE" },
        technical,
      ),
    ).resolves.toMatchObject({ status: "ACKNOWLEDGED", acknowledgedAt: expect.any(String) });
    await expect(assignedContext.service.transitionTask(assigned.task.id, { action: "START" }, technical))
      .rejects.toThrow("Raportează obligatoriu motivul blocajului");
    await expect(
      acknowledgedContext.service.transitionTask(
        acknowledged.task.id,
        { action: "START" },
        technical,
      ),
    ).rejects.toThrow("Raportează obligatoriu motivul blocajului");
    await expect(
      progressContext.service.transitionTask(
        progress.task.id,
        { action: "RESOLVE", note: "Încercare de evitare." },
        technical,
      ),
    ).rejects.toThrow("Raportează obligatoriu motivul blocajului");
  });

  it("allows an overdue task to become BLOCKED with a reason and preserves dueAt", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-block-success");
    const expiredDueAt = new Date(Date.now() - 60_000).toISOString();
    await setTaskDueAt(repository, task.id, expiredDueAt);

    const blocked = await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Termen depășit din cauza lipsei piesei." },
      technical,
    );

    expect(blocked).toMatchObject({
      blockReason: "Termen depășit din cauza lipsei piesei.",
      dueAt: expiredDueAt,
      status: "BLOCKED",
    });
    expect(await service.getManagerNotificationSummary(executive)).toMatchObject({ blocked: 1 });
  });

  it.each(["revoked", "inactive", "session-location-empty"] as const)("denies memory BLOCK after %s without effects", async cause => {
    const f = createService();
    const { task } = await createAssignedTask(f.service, `block-auth-${cause}`);
    await setTaskDueAt(f.repository, task.id, new Date(Date.now() - 60_000).toISOString());
    const before = await f.repository.findTaskById(task.id);
    const requestBefore = await f.repository.findById(task.sourceRequestId);
    const auditBefore = await f.audit.list(), outboxBefore = await f.outbox.list();
    const original = f.identity.findDirectoryUser.bind(f.identity);
    const spy = vi.spyOn(f.identity, "findDirectoryUser").mockImplementation(async id => {
      const user = await original(id);
      return id !== technical.userId || cause === "session-location-empty" ? user
        : cause === "inactive" ? undefined : user ? { ...user, locationIds: [] } : undefined;
    });
    try {
      await expect(f.service.transitionTask(task.id, { action: "BLOCK", note: "Synthetic reason" },
        cause === "session-location-empty" ? { ...technical, locationIds: [] } : technical))
        .rejects.toMatchObject({ status: 404, message: "Taskul nu a fost găsit." });
    } finally { spy.mockRestore(); }
    expect(await f.repository.findTaskById(task.id)).toEqual(before);
    expect(await f.repository.findById(task.sourceRequestId)).toEqual(requestBefore);
    expect(await f.audit.list()).toEqual(auditBefore);
    expect(await f.outbox.list()).toEqual(outboxBefore);
    expect(await f.repository.listManagerNotifications()).toEqual([]);
  });

  it("memory repository fails closed without a canonical identity provider", async () => {
    const f = createService();
    const { task } = await createAssignedTask(f.service, "block-no-identity");
    const repository = new WorkRequestsRepository();
    const request = await f.repository.findById(task.sourceRequestId);
    await repository.save(request!, "synthetic-no-identity");
    await repository.saveTask(task);
    await expect(repository.blockTask({ actorId: task.assigneeId, taskId: task.id,
      expectedTaskUpdatedAt: task.updatedAt, initialReviewHours: 2, note: "Synthetic reason" }))
      .rejects.toMatchObject({ status: 404 });
    expect(await repository.findTaskById(task.id)).toEqual(await f.repository.findTaskById(task.id));
  });

  it("rejects BLOCK without a reason for an overdue task", async () => {
    const { repository, service } = createService();
    const { task } = await createAssignedTask(service, "overdue-block-without-reason");
    await setTaskDueAt(repository, task.id, new Date(Date.now() - 60_000).toISOString());

    await expect(service.transitionTask(task.id, { action: "BLOCK" }, technical)).rejects.toThrow(
      "Bad Request",
    );
    expect(await repository.findTaskById(task.id)).toMatchObject({ status: "ASSIGNED" });
  });

  it("assigns the default two-hour blocked review and exposes separate manager summary counts", async () => {
    const { repository, service } = createService();
    const { task } = await createBlockedTask(service, "blocked-review-summary");
    expect(task.blockedReviewAt).toBeTypeOf("string");
    expect(Date.parse(task.blockedReviewAt ?? "") - Date.parse(task.blockedAt ?? "")).toBe(
      2 * 60 * 60 * 1_000,
    );
    expect(await service.getTaskSummary(executive)).toMatchObject({
      blockedActive: 1,
      blockedNeedsDecision: 0,
    });
    const notification = (await service.listManagerNotifications(executive))[0];
    if (!notification) throw new Error("Blocked manager notification is missing.");
    await service.markManagerNotificationRead(notification.id, executive);
    expect(await service.getTaskSummary(executive)).toMatchObject({
      blockedActive: 1,
      blockedNeedsDecision: 0,
    });

    await repository.updateTask({
      ...task,
      blockedReviewAt: new Date(Date.now() - 1_000).toISOString(),
    });
    expect(await service.getTaskSummary(executive)).toMatchObject({
      blockedActive: 1,
      blockedNeedsDecision: 1,
    });
  });

  it("keeps blockage review input strict and requires the nullable CAS field", () => {
    const valid = {
      expectedBlockedAt: "2026-08-30T10:00:00.000Z",
      expectedBlockedReviewAt: null,
      expectedTaskUpdatedAt: "2026-08-30T10:00:00.000Z",
      reviewAt: "2026-08-30T12:00:00.000Z",
    };
    expect(taskBlockageReviewSchema.safeParse(valid).success).toBe(true);
    expect(taskBlockageReviewSchema.safeParse({ ...valid, unexpected: true }).success).toBe(false);
    expect(
      taskBlockageReviewSchema.safeParse({ ...valid, reviewAt: "2026-08-30T12:00:00" }).success,
    ).toBe(false);
    const { expectedBlockedReviewAt: _omitted, ...withoutCasField } = valid;
    expect(taskBlockageReviewSchema.safeParse(withoutCasField).success).toBe(false);
  });

  it.each([
    ["Executive Manager", executive],
    ["Division Manager", divisionManager],
  ] as const)("enforces memory-mode authority for %s scheduling a future blocked review", async (_label, principal) => {
    const { service } = createService();
    const { task } = await createBlockedTask(
      service,
      `blocked-review-${principal.roles[0]?.toLowerCase()}`,
    );
    const reviewAt = new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString();
    const operation = service.scheduleTaskBlockageReview(
        task.id,
        {
          expectedBlockedAt: task.blockedAt,
          expectedBlockedReviewAt: task.blockedReviewAt,
          expectedTaskUpdatedAt: task.updatedAt,
          note: "Reverificare după livrare.",
          reviewAt,
        },
        principal,
      );
    if (principal.roles.includes("EXECUTIVE_MANAGER")) {
      await expect(operation).resolves.toMatchObject({ blockedReviewAt: reviewAt, status: "BLOCKED" });
    } else {
      await expect(operation).rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
    }
  });

  it.each([
    ["Location Manager", locationManager],
    ["Department Manager", departmentManager],
    ["Staff", staff],
    ["Cross-location Executive", { ...executive, locationIds: [restaurantNava] as string[] }],
  ] as const)("forbids %s from scheduling a blocked review", async (_label, principal) => {
    const { service } = createService();
    const { task } = await createBlockedTask(
      service,
      `blocked-review-forbidden-${principal.roles[0]?.toLowerCase()}`,
    );
    await expect(
      service.scheduleTaskBlockageReview(
        task.id,
        {
          expectedBlockedAt: task.blockedAt,
          expectedBlockedReviewAt: task.blockedReviewAt,
          expectedTaskUpdatedAt: task.updatedAt,
          reviewAt: new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString(),
        },
        principal,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects reassignment when Resume Plan is confirmed during pending eligibility without changing Task", async () => {
    const { audit, eligibility, identity, outbox, repository, service } = createService(true);
    const { plan, request, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-confirmed-during-eligibility",
    );
    const replacement = await createAlternateAssignee(identity);
    expect(plan.state).toBe("AWAITING");
    expect((await repository.findLatestTaskResumeNotification(task.id))?.resumePlanDecision)
      .toBeUndefined();

    // Use actual exact membership eligibility; only pause its completion.
    vi.mocked(eligibility.hasActiveMembership).mockRestore();
    eligibility.seedMemoryMemberships([{
      userId: replacement.id,
      locationId: task.locationId,
      divisionId: reassignmentDivisionId,
      active: true,
    }]);
    const checkMembership = eligibility.hasActiveMembership.bind(eligibility);
    expect(await identity.isAssignableToLocation(replacement.id, task.locationId)).toBe(true);
    expect(await checkMembership(replacement.id, task.locationId, reassignmentDivisionId)).toBe(true);

    let markEligibilityStarted!: () => void;
    let releaseEligibility!: () => void;
    const eligibilityStarted = new Promise<void>((resolve) => { markEligibilityStarted = resolve; });
    const eligibilityReleased = new Promise<void>((resolve) => { releaseEligibility = resolve; });
    const validation = vi.spyOn(eligibility, "hasActiveMembership").mockImplementationOnce(
      async (...args) => {
        markEligibilityStarted();
        await eligibilityReleased;
        return checkMembership(...args);
      },
    );
    const taskBefore = await repository.findTaskById(task.id);
    const requestBefore = await repository.findById(request.id);
    const pending = service.reassignTask(task.id, {
      assigneeId: replacement.id,
      dueAt: new Date(Date.now() + 259_200_000).toISOString(),
    }, executive);
    const settled = pending.then(() => undefined, () => undefined);

    try {
      await Promise.race([
        eligibilityStarted,
        settled.then(() => { throw new Error("Reassignment did not reach pending eligibility."); }),
      ]);
      const confirmed = await service.decideTaskResumePlan(task.id, {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      }, executive);
      expect(confirmed.resumePlan.state).toBe("CONFIRMED");
      expect(confirmed.task).toEqual(taskBefore);
      expect(await repository.findTaskById(task.id)).toEqual(taskBefore);
      expect(await repository.findById(request.id)).toEqual(requestBefore);
      const confirmedAudit = await audit.list();
      const confirmedOutbox = await outbox.list();
      const confirmedNotification = await repository.findLatestTaskResumeNotification(task.id);
      expect(confirmedAudit.filter((event) => event.action === "task.resume_plan_decided"))
        .toHaveLength(1);
      expect(confirmedOutbox.filter((event) => event.type === "task.resume_plan_confirmed"))
        .toHaveLength(1);

      releaseEligibility();
      await expectResumePlanLocked(pending);
      expect(validation).toHaveBeenCalledExactlyOnceWith(
        replacement.id, task.locationId, reassignmentDivisionId, undefined,
      );
      expect(await validation.mock.results[0]?.value).toBe(true);
      expect(await repository.findTaskById(task.id)).toEqual(taskBefore);
      expect(await repository.findById(request.id)).toEqual(requestBefore);
      expect(await audit.list()).toEqual(confirmedAudit);
      expect(await outbox.list()).toEqual(confirmedOutbox);
      expect((await audit.list()).filter((event) => event.action === "task.reassigned"))
        .toHaveLength(0);
      expect((await outbox.list()).filter((event) => event.type === "task.reassigned"))
        .toHaveLength(0);
      expect(await repository.findLatestTaskResumeNotification(task.id)).toEqual(confirmedNotification);
      expect((await service.getTaskResumePlan(task.id, executive)).state).toBe("CONFIRMED");
    } finally {
      releaseEligibility();
      await settled;
    }
  });

  it("rejects ordinary reassignment for a current CONFIRMED resume plan without writes", async () => {
    const { audit, identity, outbox, repository, service } = createService(true);
    const { plan, request, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-confirmed",
    );
    const replacement = await createAlternateAssignee(identity);
    await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );
    const taskBefore = await repository.findTaskById(task.id);
    const requestBefore = await repository.findById(request.id);
    const auditBefore = await audit.list();
    const outboxBefore = await outbox.list();

    await expectResumePlanLocked(
      service.reassignTask(
        task.id,
        {
          assigneeId: replacement.id,
          dueAt: new Date(Date.now() + 259_200_000).toISOString(),
        },
        executive,
      ),
    );

    expect(await repository.findTaskById(task.id)).toEqual(taskBefore);
    expect(await repository.findById(request.id)).toEqual(requestBefore);
    expect(await audit.list()).toEqual(auditBefore);
    expect(await outbox.list()).toEqual(outboxBefore);
  });

  it("rejects ordinary reassignment for a current deadline-only MODIFIED resume plan", async () => {
    const { identity, service } = createService(true);
    const { plan, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-modified-deadline",
    );
    const replacement = await createAlternateAssignee(identity);
    const modifiedDueAt = new Date(Date.now() + 259_200_000).toISOString();
    const decision = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: modifiedDueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(decision.resumePlan.state).toBe("MODIFIED");
    await expectResumePlanLocked(
      service.reassignTask(
        task.id,
        {
          assigneeId: replacement.id,
          dueAt: new Date(Date.now() + 345_600_000).toISOString(),
        },
        executive,
      ),
    );
  });

  it("rejects ordinary reassignment while an assignee-change MODIFIED plan remains current", async () => {
    const { identity, service } = createService(true);
    const { plan, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-modified-assignee",
    );
    const acceptedAssignee = await createAlternateAssignee(identity);
    const laterAssignee = await createAlternateAssignee(identity);
    const decision = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: acceptedAssignee.id,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(decision).toMatchObject({
      resumePlan: { state: "MODIFIED" },
      task: { assigneeId: acceptedAssignee.id, status: "ASSIGNED" },
    });
    await expectResumePlanLocked(
      service.reassignTask(
        task.id,
        {
          assigneeId: laterAssignee.id,
          dueAt: new Date(Date.now() + 345_600_000).toISOString(),
        },
        executive,
      ),
    );
  });

  it("restores ordinary reassignment after a confirmed resume plan becomes SUPERSEDED", async () => {
    const { identity, repository, service } = createService(true);
    const { plan, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-superseded",
    );
    const replacement = await createAlternateAssignee(identity);
    const decision = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );
    const supersededTask = await repository.updateTask({
      ...decision.task,
      dueAt: new Date(Date.parse(decision.task.dueAt ?? "") + 60_000).toISOString(),
      updatedAt: new Date(Date.parse(decision.task.updatedAt) + 1_000).toISOString(),
    });

    expect(await service.getTaskResumePlan(task.id, executive)).toMatchObject({
      state: "SUPERSEDED",
    });
    await expect(
      service.reassignTask(
        task.id,
        {
          assigneeId: replacement.id,
          dueAt: new Date(Date.now() + 345_600_000).toISOString(),
        },
        executive,
      ),
    ).resolves.toMatchObject({ id: task.id, status: "ASSIGNED" });
    expect(supersededTask.status).toBe("IN_PROGRESS");
  });

  it("does not let legacy or malformed resume notifications create a reassignment lock", async () => {
    const { identity, repository, service } = createService(true);
    const replacement = await createAlternateAssignee(identity);
    const cases = [
      { key: "reassign-resume-legacy", malformed: false },
      { key: "reassign-resume-malformed", malformed: true },
    ] as const;

    for (const testCase of cases) {
      const { request, task: resumed } = await createAwaitingResumePlan(service, testCase.key);
      await repository.saveManagerNotification({
        assigneeName: resumed.assigneeName,
        createdAt: new Date(Date.parse(resumed.updatedAt) + 1_000).toISOString(),
        dueAt: resumed.dueAt,
        id: crypto.randomUUID(),
        locationId: resumed.locationId,
        message: "Notificare istorică neacționabilă.",
        readAtByUserId: {},
        requestCode: request.code,
        requestId: request.id,
        resumePlanDecision: {
          decidedAt: new Date(Date.parse(resumed.updatedAt) + 1_000).toISOString(),
          decidedById: executive.userId,
          decidedByName: executive.displayName,
          resultingAssigneeId: resumed.assigneeId,
          resultingAssigneeName: resumed.assigneeName,
          resultingDueAt: resumed.dueAt ?? "",
          resultingTaskUpdatedAt: resumed.updatedAt,
          status: "CONFIRMED",
        },
        resumePlanSnapshot: testCase.malformed
          ? { assigneeId: "not-a-uuid", taskUpdatedAt: resumed.updatedAt }
          : undefined,
        taskCode: resumed.code,
        taskId: resumed.id,
        title: resumed.title,
        type: "TASK_RESUMED",
      });

      await expect(
        service.reassignTask(
          resumed.id,
          {
            assigneeId: replacement.id,
            dueAt: new Date(Date.now() + 345_600_000).toISOString(),
          },
          executive,
        ),
      ).resolves.toMatchObject({ id: resumed.id, status: "ASSIGNED" });
    }
  });

  it("preserves authorization ordering for reassignment of a current confirmed plan", async () => {
    const { identity, repository, service } = createService(true);
    const { plan, task } = await createAwaitingResumePlan(
      service,
      "reassign-resume-authorization",
    );
    const replacement = await createAlternateAssignee(identity);
    await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );
    const write = vi.spyOn(repository, "reassignTask");
    const wrongLocation: AuthPrincipal = {
      ...executive,
      locationIds: [restaurantNava],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4110",
    };

    await expect(
      service.reassignTask(task.id, { assigneeId: replacement.id, dueAt }, locationManager),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.reassignTask(task.id, { assigneeId: replacement.id, dueAt }, wrongLocation),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(write).not.toHaveBeenCalled();
  });

  it("requires an offset-aware dueAt only for RESUME", () => {
    expect(taskTransitionSchema.safeParse({ action: "RESUME" }).success).toBe(false);
    expect(taskTransitionSchema.safeParse({ action: "RESUME", dueAt: "not-a-date" }).success).toBe(
      false,
    );
    expect(
      taskTransitionSchema.safeParse({ action: "RESUME", dueAt: "2030-08-24T12:00:00" }).success,
    ).toBe(false);
    expect(taskTransitionSchema.safeParse({ action: "ACKNOWLEDGE" }).success).toBe(true);
    expect(taskTransitionSchema.safeParse({ action: "START" }).success).toBe(true);
    expect(taskTransitionSchema.safeParse({ action: "RESUME", dueAt }).success).toBe(true);
  });

  it("rejects a past or current revised deadline and preserves the blocked task", async () => {
    const { repository, service } = createService();
    const { task } = await createBlockedTask(service, "resume-past-deadline");

    for (const invalidDueAt of [
      new Date(Date.now() - 60_000).toISOString(),
      new Date().toISOString(),
    ]) {
      await expect(
        service.transitionTask(task.id, { action: "RESUME", dueAt: invalidDueAt }, technical),
      ).rejects.toThrow("Termenul trebuie să fie o dată validă în viitor");
    }
    expect(await repository.findTaskById(task.id)).toMatchObject({
      dueAt: task.dueAt,
      status: "BLOCKED",
    });
  });

  it("atomically models RESUME with a revised deadline, audit, Inbox and outbox data", async () => {
    const { audit, outbox, repository, service } = createService();
    const { request, task } = await createBlockedTask(service, "resume-deadline-success");
    const previousDueAt = task.dueAt;
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();

    const resumed = await service.transitionTask(
      task.id,
      { action: "RESUME", dueAt: newDueAt },
      technical,
    );

    expect(resumed).toMatchObject({ dueAt: newDueAt, status: "IN_PROGRESS" });
    expect(await repository.findTaskById(task.id)).toMatchObject({
      dueAt: newDueAt,
      status: "IN_PROGRESS",
    });
    expect((await service.get(request.id, executive)).status).toBe("IN_PROGRESS");
    expect((await audit.list()).filter((event) => event.action === "task.resume")).toMatchObject([
      {
        actorId: technical.userId,
        metadata: {
          blockageStartedAt: task.blockedAt,
          newDueAt,
          newStatus: "IN_PROGRESS",
          previousDueAt,
          previousStatus: "BLOCKED",
          resumedAt: resumed.updatedAt,
          sourceRequestId: request.id,
        },
      },
    ]);
    expect((await outbox.list()).filter((event) => event.type === "task.resume")).toMatchObject([
      {
        payload: {
          dueAt: newDueAt,
          resumedById: technical.userId,
          taskUpdatedAt: resumed.updatedAt,
        },
      },
    ]);
    expect(await service.listManagerNotifications(executive)).toMatchObject([
      {
        dueAt: newDueAt,
        read: false,
        resumedById: technical.userId,
        resumedByName: technical.displayName,
        type: "TASK_RESUMED",
      },
    ]);
    expect(await service.getManagerNotificationSummary(executive)).toMatchObject({
      blocked: 0,
      resumed: 1,
      unread: 1,
    });
    expect(await service.getManagerNotificationSummary(locationManager)).toMatchObject({
      resumed: 0,
      unread: 0,
    });
    expect((await repository.listManagerNotifications()).map(({ type }) => type)).toEqual([
      "TASK_BLOCKED",
      "TASK_RESUMED",
    ]);
    expect(
      await service.listManagerNotifications({
        ...locationManager,
        locationIds: [restaurantNava],
      }),
    ).toEqual([]);
  });

  it("allows only the current assignee to RESUME a still-BLOCKED task", async () => {
    const { audit, outbox, repository, service } = createService();
    const { task } = await createBlockedTask(service, "resume-authorization");
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();

    await expect(
      service.transitionTask(task.id, { action: "RESUME", dueAt: newDueAt }, staff),
    ).rejects.toThrow("Taskul nu a fost găsit");
    await repository.updateTask({ ...task, status: "IN_PROGRESS" });
    await expect(
      service.transitionTask(task.id, { action: "RESUME", dueAt: newDueAt }, technical),
    ).rejects.toThrow("Numai un task blocat poate fi reluat");
    expect((await audit.list()).filter((event) => event.action === "task.resume")).toHaveLength(0);
    expect((await outbox.list()).filter((event) => event.type === "task.resume")).toHaveLength(0);
  });

  it("allows exactly one concurrent RESUME and creates one history/notification/outbox chain", async () => {
    const { audit, outbox, repository, service } = createService();
    const { task } = await createBlockedTask(service, "resume-concurrency");
    const newDueAt = new Date(Date.now() + 172_800_000).toISOString();

    const results = await Promise.allSettled([
      service.transitionTask(task.id, { action: "RESUME", dueAt: newDueAt }, technical),
      service.transitionTask(task.id, { action: "RESUME", dueAt: newDueAt }, technical),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await audit.list()).filter((event) => event.action === "task.resume")).toHaveLength(1);
    expect((await outbox.list()).filter((event) => event.type === "task.resume")).toHaveLength(1);
    expect(
      (await repository.listManagerNotifications()).filter(
        (notification) => notification.type === "TASK_RESUMED",
      ),
    ).toHaveLength(1);
  });

  it("preserves an ordered deadline chain across repeated blockage/resume cycles", async () => {
    const { audit, service } = createService();
    const { task } = await createBlockedTask(service, "resume-deadline-chain");
    const deadlineB = new Date(Date.now() + 172_800_000).toISOString();
    const deadlineC = new Date(Date.now() + 259_200_000).toISOString();

    await service.transitionTask(task.id, { action: "RESUME", dueAt: deadlineB }, technical);
    const secondBlocked = await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Al doilea blocaj." },
      technical,
    );
    expect(Date.parse(secondBlocked.blockedAt ?? "")).toBeGreaterThan(
      Date.parse(task.blockedAt ?? ""),
    );
    expect(secondBlocked.blockedReviewAt).not.toBe(task.blockedReviewAt);
    expect(
      Date.parse(secondBlocked.blockedReviewAt ?? "") - Date.parse(secondBlocked.blockedAt ?? ""),
    ).toBe(2 * 60 * 60 * 1_000);
    await service.transitionTask(task.id, { action: "RESUME", dueAt: deadlineC }, technical);

    const resumeEvents = (await audit.list()).filter((event) => event.action === "task.resume");
    expect(resumeEvents).toHaveLength(2);
    expect(resumeEvents[0]?.metadata).toMatchObject({
      newDueAt: deadlineB,
      previousDueAt: task.dueAt,
    });
    expect(resumeEvents[1]?.metadata).toMatchObject({
      newDueAt: deadlineC,
      previousDueAt: deadlineB,
    });
  });

  it("validates the strict resume-plan decision contract", () => {
    const valid = {
      assigneeId: technicalUserId,
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      expectedTaskUpdatedAt: new Date().toISOString(),
      resumeNotificationId: crypto.randomUUID(),
    };
    expect(taskResumePlanDecisionSchema.safeParse(valid).success).toBe(true);
    expect(taskResumePlanDecisionSchema.safeParse({ ...valid, assigneeId: "invalid" }).success).toBe(
      false,
    );
    expect(taskResumePlanDecisionSchema.safeParse({ ...valid, dueAt: "2026-09-01T12:00:00" }).success).toBe(
      false,
    );
    expect(taskResumePlanDecisionSchema.safeParse({ ...valid, dueAt: undefined }).success).toBe(false);
    expect(taskResumePlanDecisionSchema.safeParse({ ...valid, decision: "CONFIRMED" }).success).toBe(
      false,
    );
  });

  it("derives NONE, AWAITING and informational manager authorization", async () => {
    const { service } = createService();
    const { task: unrelated } = await createAssignedTask(service, "resume-plan-none");
    expect(await service.getTaskResumePlan(unrelated.id, executive)).toEqual({
      canDecide: false,
      state: "NONE",
    });

    const { plan, task } = await createAwaitingResumePlan(service, "resume-plan-awaiting");
    expect(plan).toMatchObject({
      canDecide: true,
      snapshot: {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        taskUpdatedAt: task.updatedAt,
      },
      state: "AWAITING",
    });
    // No canonical LM scope store exists in this memory fixture: fail closed.
    await expect(service.getTaskResumePlan(task.id, locationManager)).rejects.toMatchObject({ status: 404 });
    await expect(service.getTaskResumePlan(task.id, technical)).rejects.toThrow();
  });

  it("treats a legacy TASK_RESUMED notification without a CAS snapshot as SUPERSEDED", async () => {
    const { repository, service } = createService();
    const { request, task } = await createAwaitingResumePlan(service, "resume-plan-legacy");
    await repository.saveManagerNotification({
      assigneeName: task.assigneeName,
      createdAt: new Date(Date.parse(task.updatedAt) + 1_000).toISOString(),
      dueAt: task.dueAt,
      id: crypto.randomUUID(),
      locationId: task.locationId,
      message: "Notificare istorică fără snapshot.",
      readAtByUserId: {},
      requestCode: request.code,
      requestId: request.id,
      taskCode: task.code,
      taskId: task.id,
      title: task.title,
      type: "TASK_RESUMED",
    });
    expect(await service.getTaskResumePlan(task.id, executive)).toMatchObject({
      canDecide: false,
      state: "SUPERSEDED",
    });
  });

  it("treats a malformed resume-plan snapshot as SUPERSEDED", async () => {
    const { repository, service } = createService();
    const { request, task } = await createAwaitingResumePlan(service, "resume-plan-malformed");
    await repository.saveManagerNotification({
      assigneeName: task.assigneeName,
      createdAt: new Date(Date.parse(task.updatedAt) + 1_000).toISOString(),
      dueAt: task.dueAt,
      id: crypto.randomUUID(),
      locationId: task.locationId,
      message: "Notificare cu snapshot invalid.",
      readAtByUserId: {},
      requestCode: request.code,
      requestId: request.id,
      resumePlanSnapshot: {
        assigneeId: "not-a-uuid",
        taskUpdatedAt: task.updatedAt,
      },
      taskCode: task.code,
      taskId: task.id,
      title: task.title,
      type: "TASK_RESUMED",
    });

    expect(await service.getTaskResumePlan(task.id, executive)).toMatchObject({
      canDecide: false,
      state: "SUPERSEDED",
    });
  });

  it("confirms an unchanged resume plan without task or request writes and emits one confirmation", async () => {
    const { audit, outbox, repository, service } = createService();
    const { plan, request, task } = await createAwaitingResumePlan(service, "resume-plan-confirm");
    const currentRequest = await service.get(request.id, executive);
    const outboxBefore = await outbox.list();
    const result = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(result.task).toMatchObject({ status: "IN_PROGRESS", updatedAt: task.updatedAt });
    expect(result.resumePlan).toMatchObject({ state: "CONFIRMED" });
    expect((await service.get(request.id, executive)).updatedAt).toBe(currentRequest.updatedAt);
    const decisionEvents = (await outbox.list()).slice(outboxBefore.length);
    expect(decisionEvents).toMatchObject([
      {
        aggregateId: task.id,
        payload: {
          assigneeId: task.assigneeId,
          dueAt: task.dueAt,
          resumeNotificationId: plan.resumeNotificationId,
          taskUpdatedAt: task.updatedAt,
        },
        type: "task.resume_plan_confirmed",
      },
    ]);
    expect(decisionEvents.filter((event) => event.type === "task.reassigned")).toHaveLength(0);
    expect((await audit.list()).filter((event) => event.action === "task.resume_plan_decided")).toMatchObject([
      { metadata: { changes: [], decision: "CONFIRMED" } },
    ]);
    const stored = await repository.findManagerNotification(plan.resumeNotificationId ?? "");
    expect(stored?.resumePlanDecision).toMatchObject({ status: "CONFIRMED" });
    expect(stored?.readAtByUserId[executive.userId]).toBeTruthy();
    expect(stored?.readAtByUserId[locationManager.userId]).toBeUndefined();
  });

  it("modifies only the deadline and emits an accurate deadline-update event", async () => {
    const { audit, outbox, service } = createService();
    const { plan, request, task } = await createAwaitingResumePlan(service, "resume-plan-deadline");
    const currentRequest = await service.get(request.id, executive);
    const newDueAt = new Date(Date.now() + 259_200_000).toISOString();
    const result = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: task.assigneeId,
        dueAt: newDueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(result.task).toMatchObject({
      assigneeId: task.assigneeId,
      dueAt: newDueAt,
      status: "IN_PROGRESS",
    });
    expect(result.task.updatedAt).not.toBe(task.updatedAt);
    expect((await service.get(request.id, executive)).updatedAt).toBe(currentRequest.updatedAt);
    expect((await audit.list()).filter((event) => event.action === "task.resume_plan_decided")).toMatchObject([
      { metadata: { changes: ["DUE_AT"], decision: "MODIFIED" } },
    ]);
    expect((await outbox.list()).filter((event) => event.type === "task.deadline_updated")).toMatchObject([
      {
        payload: {
          assigneeId: task.assigneeId,
          dueAt: newDueAt,
          previousDueAt: task.dueAt,
          resumeNotificationId: plan.resumeNotificationId,
          taskUpdatedAt: result.task.updatedAt,
        },
      },
    ]);
    expect(
      (await outbox.list()).filter((event) => event.type === "task.resume_plan_confirmed"),
    ).toHaveLength(0);
  });

  it.each([
    ["assignee only", false],
    ["assignee and deadline", true],
  ])("modifies %s as one decision with genuine reassignment delivery", async (_label, changeDueAt) => {
    const { audit, identity, outbox, service } = createService();
    const replacement = await createAlternateAssignee(identity);
    const { plan, request, task } = await createAwaitingResumePlan(
      service,
      `resume-plan-reassign-${changeDueAt}`,
    );
    const desiredDueAt = changeDueAt
      ? new Date(Date.now() + 345_600_000).toISOString()
      : task.dueAt;
    await expect(service.decideTaskResumePlan(task.id, {
      assigneeId: replacement.id, dueAt: desiredDueAt, expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
      resumeNotificationId: plan.resumeNotificationId,
    }, divisionManager)).rejects.toMatchObject({ status: 403, response: { error: "management_scope_forbidden" } });
    const result = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: replacement.id,
        dueAt: desiredDueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(result.task).toMatchObject({
      assigneeId: replacement.id,
      assigneeName: replacement.displayName,
      dueAt: desiredDueAt,
      status: "ASSIGNED",
    });
    expect(result.task).not.toHaveProperty("blockedAt");
    expect(result.task).not.toHaveProperty("blockReason");
    expect(result.task).not.toHaveProperty("startedAt");
    expect((await service.get(request.id, executive)).status).toBe("ASSIGNED");
    expect((await audit.list()).filter((event) => event.action === "task.resume_plan_decided")).toHaveLength(1);
    expect((await audit.list()).filter((event) => event.action === "task.reassigned")).toHaveLength(0);
    expect((await outbox.list()).filter((event) => event.type === "task.reassigned")).toMatchObject([
      { payload: { newAssigneeId: replacement.id, resumeNotificationId: plan.resumeNotificationId } },
    ]);
    expect(
      (await outbox.list()).filter((event) => event.type === "task.resume_plan_confirmed"),
    ).toHaveLength(0);
  });

  it.each([
    ["an existing responsible division", crypto.randomUUID()],
    ["a null responsible division", null],
  ])("preserves %s during an in-memory Resume Plan reassignment", async (
    _label,
    responsibleDivisionId,
  ) => {
    const { identity, repository, service } = createService();
    const replacement = await createAlternateAssignee(identity);
    const { plan, task } = await createAwaitingResumePlan(
      service,
      `resume-plan-responsible-division-${responsibleDivisionId ?? "null"}`,
    );
    await repository.updateTask({ ...task, responsibleDivisionId });

    const result = await service.decideTaskResumePlan(
      task.id,
      {
        assigneeId: replacement.id,
        dueAt: task.dueAt,
        expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
        resumeNotificationId: plan.resumeNotificationId,
      },
      executive,
    );

    expect(result.task.responsibleDivisionId).toBe(responsibleDivisionId);
    expect((await repository.findTaskById(task.id))?.responsibleDivisionId).toBe(
      responsibleDivisionId,
    );
  });

  it("supersedes a decided plan after a later lifecycle change and rejects stale duplicates", async () => {
    const { audit, outbox, service } = createService();
    const { plan, task } = await createAwaitingResumePlan(service, "resume-plan-superseded");
    const input = {
      assigneeId: task.assigneeId,
      dueAt: task.dueAt,
      expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
      resumeNotificationId: plan.resumeNotificationId,
    };
    await service.decideTaskResumePlan(task.id, input, executive);
    await expect(service.decideTaskResumePlan(task.id, input, divisionManager)).rejects.toThrow();
    await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Un nou blocaj ulterior deciziei." },
      technical,
    );
    expect(await service.getTaskResumePlan(task.id, executive)).toMatchObject({
      canDecide: false,
      state: "SUPERSEDED",
    });
    expect((await audit.list()).filter((event) => event.action === "task.resume_plan_decided")).toHaveLength(1);
    expect(
      (await outbox.list()).filter((event) => event.type === "task.resume_plan_confirmed"),
    ).toHaveLength(1);
  });

  it.each(["ASSIGNEE", "DUE_AT"] as const)(
    "rejects a decision after the current task %s no longer matches the resume snapshot",
    async (changedField) => {
      const { audit, repository, service } = createService();
      const { plan, task } = await createAwaitingResumePlan(
        service,
        `resume-plan-stale-${changedField}`,
      );
      await repository.saveTask(
        changedField === "ASSIGNEE"
          ? { ...task, assigneeId: crypto.randomUUID(), assigneeName: "Alt executant" }
          : { ...task, dueAt: new Date(Date.now() + 432_000_000).toISOString() },
      );

      await expect(
        service.decideTaskResumePlan(
          task.id,
          {
            assigneeId: task.assigneeId,
            dueAt: task.dueAt,
            expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
            resumeNotificationId: plan.resumeNotificationId,
          },
          executive,
        ),
      ).rejects.toThrow();
      expect(
        (await audit.list()).filter((event) => event.action === "task.resume_plan_decided"),
      ).toHaveLength(0);
    },
  );

  it("allows one simultaneous manager decision and rejects the duplicate", async () => {
    const { audit, outbox, service } = createService();
    const { plan, task } = await createAwaitingResumePlan(service, "resume-plan-concurrent");
    const input = {
      assigneeId: task.assigneeId,
      dueAt: task.dueAt,
      expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
      resumeNotificationId: plan.resumeNotificationId,
    };
    const results = await Promise.allSettled([
      service.decideTaskResumePlan(task.id, input, executive),
      service.decideTaskResumePlan(task.id, input, divisionManager),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await audit.list()).filter((event) => event.action === "task.resume_plan_decided")).toHaveLength(1);
    expect(
      (await outbox.list()).filter((event) => event.type === "task.resume_plan_confirmed"),
    ).toHaveLength(1);
  });

  it("allows informational reads but rejects Location Manager decisions", async () => {
    const { service } = createService();
    const { plan, task } = await createAwaitingResumePlan(service, "resume-plan-location-auth");
    await expect(
      service.decideTaskResumePlan(
        task.id,
        {
          assigneeId: task.assigneeId,
          dueAt: task.dueAt,
          expectedTaskUpdatedAt: plan.snapshot?.taskUpdatedAt,
          resumeNotificationId: plan.resumeNotificationId,
        },
        locationManager,
      ),
    ).rejects.toThrow();
    await expect(
      service.getTaskResumePlan(task.id, { ...executive, locationIds: [restaurantNava] }),
    ).rejects.toThrow();
  });

  it("allows an Executive Manager to confirm and close their own resolved task with audit", async () => {
    const { audit, service } = createService();
    const { request, task } = await createResolvedTaskForAssignee(
      service,
      executive,
      "executive-self-close",
    );
    const notification = (await service.listManagerNotifications(executive)).find(
      (candidate) => candidate.taskId === task.id,
    );
    expect(notification).toMatchObject({
      assigneeId: executive.userId,
      taskStatus: "RESOLVED",
      type: "TASK_RESOLVED",
    });

    const closed = await service.verifyTaskResolution(
      task.id,
      { action: "CONFIRM_CLOSE", reason: "Rezolvarea proprie a fost verificată." },
      executive,
    );

    expect(closed).toMatchObject({
      assigneeId: executive.userId,
      managerDecision: "CLOSED",
      status: "RESOLVED",
      verifiedById: executive.userId,
    });
    expect((await service.get(request.id, executive)).status).toBe("CLOSED");
    const event = (await audit.list()).find(
      (candidate) => candidate.action === "task.closed" && candidate.resourceId === task.id,
    );
    expect(event).toMatchObject({
      actorId: executive.userId,
      metadata: {
        assigneeId: executive.userId,
        result: "CLOSED",
        selfVerified: true,
        taskId: task.id,
        verifierId: executive.userId,
      },
      resourceId: task.id,
    });
    expect(event?.occurredAt).toBeTruthy();
  });

  it("does not allow Staff to confirm their own resolved task", async () => {
    const { service } = createService();
    const { task } = await createResolvedTaskForAssignee(service, staff, "staff-self-close");

    await expect(
      service.verifyTaskResolution(task.id, { action: "CONFIRM_CLOSE" }, staff),
    ).rejects.toThrow();
  });

  it("does not allow a Location Manager to confirm their own resolved task", async () => {
    const { service } = createService();
    const { task } = await createResolvedTaskForAssignee(
      service,
      locationManager,
      "location-self-close",
    );

    await expect(
      service.verifyTaskResolution(task.id, { action: "CONFIRM_CLOSE" }, locationManager),
    ).rejects.toThrow("Responsabilul nu își poate verifica propria rezolvare.");
  });

  it("does not allow a Division Manager to confirm their own resolved task", async () => {
    const { identity, service } = createService();
    const user = await createAlternateAssignee(identity, { roles: ["DIVISION_MANAGER"] });
    const selfVerifier: AuthPrincipal = {
      displayName: user.displayName,
      locationIds: user.locationIds,
      roles: user.roles,
      userId: user.id,
    };
    const { task } = await createResolvedTaskForAssignee(
      service,
      selfVerifier,
      "division-self-close",
    );

    await expect(
      service.verifyTaskResolution(task.id, { action: "CONFIRM_CLOSE" }, selfVerifier),
    ).rejects.toThrow("Responsabilul nu își poate verifica propria rezolvare.");
  });

  it("does not allow Executive Manager self-confirmation before RESOLVED", async () => {
    const { service } = createService();
    const request = await service.create(
      directProblemInput("Executiv încă activ", executive.userId),
      "executive-not-resolved",
      executive,
    );
    const task = (await service.listTasks(executive)).find(
      (candidate) => candidate.sourceRequestId === request.id,
    );
    if (!task) throw new Error("Taskul de test lipsește.");

    await expect(
      service.verifyTaskResolution(task.id, { action: "CONFIRM_CLOSE" }, executive),
    ).rejects.toThrow();
  });

  it("does not allow Executive Manager self-confirmation outside their locations", async () => {
    const { service } = createService();
    const { task } = await createResolvedTaskForAssignee(
      service,
      executive,
      "executive-location-denied",
    );
    const restrictedExecutive: AuthPrincipal = {
      ...executive,
      locationIds: [restaurantNava],
    };

    await expect(
      service.verifyTaskResolution(task.id, { action: "CONFIRM_CLOSE" }, restrictedExecutive),
    ).rejects.toThrow("Nu poți verifica acest task.");
  });

  it("does not allow an Executive Manager to reopen their own resolution", async () => {
    const { service } = createService();
    const { task } = await createResolvedTaskForAssignee(
      service,
      executive,
      "executive-self-reopen",
    );

    await expect(
      service.verifyTaskResolution(
        task.id,
        { action: "REOPEN", reason: "Încercare de redeschidere proprie." },
        executive,
      ),
    ).rejects.toThrow("Responsabilul nu își poate verifica propria rezolvare.");
  });

  it("keeps active task counts while the initial assigned signal ends on acknowledgement", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Semnal task nou"), "task-signal", staff);
    await service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, executive);
    const task = (await service.listTasks(technical))[0];
    if (!task) throw new Error("Taskul de test lipsește.");

    expect(await service.getTaskSummary(technical)).toMatchObject({
      active: 1,
      assigned: 1,
      inProgress: 0,
    });

    await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    expect(await service.getTaskSummary(technical)).toMatchObject({
      active: 1,
      assigned: 0,
      inProgress: 0,
    });

    await service.transitionTask(task.id, { action: "START" }, technical);
    expect(await service.getTaskSummary(technical)).toMatchObject({
      active: 1,
      assigned: 0,
      inProgress: 1,
    });
  });

  it("executes and closes a task after manager verification", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Mecanism defect"), "execution", staff);
    await service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, executive);
    const task = (await service.listTasks(technical))[0];
    if (!task) throw new Error("Taskul de test lipsește.");

    expect(await service.getTaskSummary(technical)).toMatchObject({
      active: 1,
      assigned: 1,
      unread: 1,
    });
    await service.transitionTask(task.id, { action: "MARK_SEEN" }, technical);
    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(
      task.id,
      { action: "BLOCK", note: "Aștept o piesă de schimb." },
      technical,
    );
    expect((await service.getManagerNotificationSummary(executive)).blocked).toBe(1);
    await service.transitionTask(
      task.id,
      { action: "RESUME", dueAt: new Date(Date.now() + 172_800_000).toISOString() },
      technical,
    );
    await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Piesa a fost montată și testată." },
      technical,
    );

    const closed = await service.verifyTaskResolution(
      task.id,
      { action: "CONFIRM_CLOSE", reason: "Rezolvarea a fost verificată." },
      executive,
    );
    expect(closed.managerDecision).toBe("CLOSED");
    expect((await service.get(request.id, executive)).status).toBe("CLOSED");
    expect((await service.getManagerNotificationSummary(executive)).resolved).toBe(0);
    const laterManager = { ...executive, userId: crypto.randomUUID() };
    expect(await service.getManagerNotificationSummary(laterManager)).toMatchObject({
      resolved: 0,
      unread: 0,
    });
    expect(await service.listManagerNotifications(laterManager)).toMatchObject([
      { taskId: task.id, type: "TASK_RESOLVED", read: true },
    ]);
  });

  it("reopens a rejected resolution for the assignee", async () => {
    const { service } = createService();
    const request = await service.create(problemInput("Verificare intervenție"), "reopen", staff);
    await service.decideAssignment(request.id, { action: "APPROVE", dueAt, responsibleDivisionId: reassignmentDivisionId }, executive);
    const task = (await service.listTasks(technical))[0];
    if (!task) throw new Error("Taskul de test lipsește.");

    await service.transitionTask(task.id, { action: "ACKNOWLEDGE" }, technical);
    await service.transitionTask(task.id, { action: "START" }, technical);
    await service.transitionTask(
      task.id,
      { action: "RESOLVE", note: "Am efectuat intervenția." },
      technical,
    );
    await expect(
      service.verifyTaskResolution(task.id, { action: "REOPEN" }, locationManager),
    ).rejects.toThrow("Bad Request");

    const reopened = await service.verifyTaskResolution(
      task.id,
      { action: "REOPEN", reason: "Problema este încă vizibilă la testare." },
      locationManager,
    );
    expect(reopened).toMatchObject({ managerDecision: "REOPENED", status: "IN_PROGRESS" });
    expect(reopened.seenAt).toBeUndefined();
    expect((await service.get(request.id, executive)).status).toBe("REOPENED");
    expect(await service.getTaskSummary(technical)).toMatchObject({ active: 1, unread: 1 });
  });
});
