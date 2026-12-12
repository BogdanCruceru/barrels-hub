import { createHash, randomUUID } from "node:crypto";
import {
  managerNotificationTypes,
  conversationCorrectionSchema,
  type ConversationCorrectionInput,
  type AssignmentDecisionInput,
  type AuthPrincipal,
  assignmentDecisionSchema,
  type CreateWorkRequestInput,
  type CreateWorkRequestResultDto,
  createWorkRequestSchema,
  type DirectoryUserDto,
  directAssignmentSchema,
  type ManagerNotificationDto,
  type ManagerNotificationSummaryDto,
  type ProblemAssignmentOptionsDto,
  type ProblemTriageCommand,
  type ProblemTriageDetailDto,
  type ProblemTriageReceiptDto,
  problemTriageCommandSchema,
  type ReviewDecisionInput,
  reviewDecisionSchema,
  type TaskAdminClosureInput,
  type TaskAssignmentAssigneeOptionDto,
  type TaskAssignmentDivisionOptionDto,
  type TaskBlockageReviewInput,
  type TaskDto,
  type TaskFilterCatalogDto,
  type TaskManagerClarificationInput,
  type TaskOperationalHistoryEntryDto,
  type TaskReassignmentInput,
  type TaskResumePlanDecisionDto,
  type TaskResumePlanDecisionInput,
  type TaskResumePlanDecisionResultDto,
  type TaskResumePlanDto,
  type TaskSummaryDto,
  type TaskTransitionInput,
  type TaskVerificationInput,
  taskAdminClosureSchema,
  taskBlockageReviewSchema,
  taskManagerClarificationSchema,
  taskFollowUpSchema,
  type TaskFollowUpResultDto,
  type TaskFollowUpOptionsDto,
  taskReassignmentSchema,
  taskReassignmentReconciliationSchema,
  type TaskReassignmentReconciliationResultDto,
  taskResumePlanDecisionSchema,
  taskTransitionSchema,
  taskVerificationSchema,
  type WorkRequestDto,
  type WorkRequestKind,
  type WorkRequestStatus,
} from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { AuditService, OutboxService, type ApprovalDecisionComment, type ProblemCreationReceipt } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import {
  awaitsProblemTriage, independentRequestAccess, problemTriageAuthority, problemTriageWritesEnabled,
} from "../authorization/independent-request.policy";
import { recordAcknowledgementNotification, recordTaskStartedNotifications } from "./task-assignment-notifications";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import type { DatabaseTransaction } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import {
  AdminTaskResponsibleDivisionRepository,
  type ResponsibleDivisionRecord,
} from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { BlockageReviewConfig } from "./blockage-review.config";
import { TaskOperationalEventsRepository } from "./task-operational-events.repository";
import { TaskConversationService } from "./task-conversation.service";
import { isUUID } from "class-validator";
import type { ManagerNotificationRecord } from "./work-requests.repository";
import {
  TaskAdminClosureConflictError,
  TaskBlockageReviewConflictError,
  TaskBlockageReviewDeadlineError,
  TaskClarificationIdempotencyConflictError,
  TaskReassignmentAssigneeError,
  TaskReassignmentConflictError,
  TaskResumeConflictError,
  TaskResumePlanAssigneeError,
  TaskResumePlanConflictError,
  TaskResumePlanDeadlineError,
  TaskResumePlanLockedError,
  TaskStateConflictError,
  TaskVerificationConflictError,
  WorkRequestReviewConflictError,
  WorkRequestReviewDecisionConflictError,
  WorkRequestsRepository, type OperationalReadWindow,
} from "./work-requests.repository";

function initialStatus(kind: WorkRequestKind, hasRecommendation: boolean): WorkRequestStatus {
  if (kind !== "PROBLEM_REPORT") return "SUBMITTED";
  return hasRecommendation ? "AWAITING_ASSIGNMENT_APPROVAL" : "AWAITING_TRIAGE";
}

function awaitsInitialReview(request: WorkRequestDto): boolean {
  return (
    request.status === "SUBMITTED" &&
    (request.kind === "APPROVAL_REQUEST" || request.kind === "SUGGESTION")
  );
}

function isReporterDecision(request: WorkRequestDto, userId: string): boolean {
  return (
    request.reporterId === userId &&
    ((request.kind === "APPROVAL_REQUEST" &&
      (request.status === "APPROVED" || request.status === "REJECTED")) ||
      (request.kind === "SUGGESTION" &&
        (request.status === "ACCEPTED" || request.status === "REJECTED")))
  );
}

function isTaskOverdue(task: Pick<TaskDto, "dueAt" | "status">, now = Date.now()): boolean {
  if (
    !task.dueAt ||
    task.status === "BLOCKED" ||
    task.status === "RESOLVED" ||
    task.status === "ADMIN_CLOSED"
  ) {
    return false;
  }
  const dueAt = Date.parse(task.dueAt);
  return Number.isFinite(dueAt) && dueAt < now;
}

function timestampAfter(previous: string): string {
  const previousTime = Date.parse(previous);
  return new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0)).toISOString();
}

type InitialAssignmentCommand = AssignmentDecisionInput |
  { action: "DIRECT"; assigneeId: string; dueAt: string; responsibleDivisionId?: string; reason?: string };

function sameInstant(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  return Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime === rightTime;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function isResumePlanDecision(value: unknown): value is TaskResumePlanDecisionDto {
  if (!value || typeof value !== "object") return false;
  const decision = value as Record<string, unknown>;
  return (
    (decision.status === "CONFIRMED" || decision.status === "MODIFIED") &&
    typeof decision.decidedById === "string" &&
    typeof decision.decidedByName === "string" &&
    typeof decision.resultingAssigneeId === "string" &&
    typeof decision.resultingAssigneeName === "string" &&
    typeof decision.decidedAt === "string" &&
    typeof decision.resultingDueAt === "string" &&
    typeof decision.resultingTaskUpdatedAt === "string" &&
    Number.isFinite(Date.parse(decision.decidedAt)) &&
    Number.isFinite(Date.parse(decision.resultingDueAt)) &&
    Number.isFinite(Date.parse(decision.resultingTaskUpdatedAt))
  );
}

@Injectable()
export class WorkRequestsService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly organization: OrganizationService,
    private readonly outbox: OutboxService,
    private readonly repository: WorkRequestsRepository,
    private readonly identity: IdentityService,
    @Optional() private readonly blockageConfig?: BlockageReviewConfig,
    @Optional()
    private readonly responsibleDivisions?: AdminTaskResponsibleDivisionRepository,
    @Optional()
    private readonly assignmentEligibility?: AssignmentEligibilityRepository,
    @Optional()
    private readonly taskWriteScopes: TaskManagementScopeAuthorization = new TaskManagementScopeAuthorization(authorization),
    @Optional() private readonly operationalEvents: TaskOperationalEventsRepository = repository.getOperationalEventsRepository(),
    @Optional() private readonly conversation?: TaskConversationService,
  ) {}

  async create(
    rawInput: unknown,
    idempotencyKey: string | undefined,
    principal: AuthPrincipal,
  ): Promise<CreateWorkRequestResultDto> {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException("Headerul Idempotency-Key este obligatoriu.");
    }

    const parsed = createWorkRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const input: CreateWorkRequestInput = parsed.data;
    const existing = await this.repository.findByIdempotency(principal.userId, idempotencyKey);
    if (existing) return this.authorizeRequestReplay(existing, input, principal);
    if (!(await this.organization.locationExists(input.locationId))) {
      throw new BadRequestException("Locația nu există.");
    }
    if (!(await this.repository.canAccessRequestLocation(principal, input.locationId))) {
      throw new ForbiddenException({ error: "request_forbidden" });
    }

    const {
      assigneeId: requestedAssigneeId,
      dueAt: requestedDueAt,
      responsibleDivisionId: requestedResponsibleDivisionId,
      submissionMode,
      ...requestInput
    } = input;
    if (submissionMode && !this.repository.persistent) {
      throw new ServiceUnavailableException({ error: "problem_assignment_unavailable" });
    }
    if (input.triageDivisionId) this.assertTriageWritesAllowed();
    // Older PWAs omit the mode. They retain the existing location-wide rule.
    const legacyDirectAssignment = !submissionMode &&
      input.kind === "PROBLEM_REPORT" &&
      await this.repository.canAccessRequestLocation(principal, input.locationId, true);

    if (
      input.kind !== "PROBLEM_REPORT" &&
      (input.recommendedAssigneeId ||
        requestedAssigneeId ||
        requestedDueAt ||
        requestedResponsibleDivisionId)
    ) {
      throw new BadRequestException(
        "Responsabilul și termenul pot fi stabilite numai la raportarea unei probleme.",
      );
    }

    let directAssignment: { assigneeId: string; dueAt: string; responsibleDivisionId: string } | undefined;
    let recommendedAssignee: DirectoryUserDto | undefined;
    if (legacyDirectAssignment || submissionMode === "ASSIGN_DIRECTLY") {
      if (input.triageDivisionId) throw new BadRequestException({ error: "triage_division_report_only" });
      if (input.recommendedAssigneeId || input.recommendationReason) {
        throw new BadRequestException(
          "Managerul atribuie direct problema și nu poate trimite o recomandare.",
        );
      }
      if (!requestedAssigneeId) {
        throw new BadRequestException("Responsabilul este obligatoriu.");
      }
      this.assertFutureDueAt(requestedDueAt);
      if (!requestedResponsibleDivisionId) throw new BadRequestException({ error: "responsible_division_required" });
      directAssignment = {
        assigneeId: requestedAssigneeId,
        dueAt: requestedDueAt,
        responsibleDivisionId: requestedResponsibleDivisionId,
      };
    } else {
      if (requestedAssigneeId || requestedDueAt || requestedResponsibleDivisionId) {
        throw new ForbiddenException({ error: "request_management_forbidden" });
      }
      recommendedAssignee = input.recommendedAssigneeId
        ? await this.getAssignableUser(input.recommendedAssigneeId, input.locationId)
        : undefined;
    }

    const legacySelection = legacyDirectAssignment && directAssignment
      ? await this.resolveAssignmentSelection(directAssignment.assigneeId, input.locationId, directAssignment.responsibleDivisionId)
      : undefined;
    const now = new Date().toISOString();
    const request: WorkRequestDto = {
      ...requestInput,
      code: await this.repository.nextRequestCode(),
      createdAt: now,
      id: randomUUID(),
      ...(input.triageDivisionId ? { triageRevision: randomUUID() } : {}),
      reporterId: principal.userId,
      status: initialStatus(input.kind, Boolean(recommendedAssignee)),
      updatedAt: now,
    };

    if (recommendedAssignee) {
      request.assignmentProposal = {
        id: randomUUID(),
        proposedAssigneeId: recommendedAssignee.id,
        proposedAssigneeName: recommendedAssignee.displayName,
        proposedAt: now,
        proposedById: principal.userId,
        reason: input.recommendationReason,
        status: "PENDING",
      };
    }

    if (directAssignment && this.repository.persistent) {
      const explicit = submissionMode === "ASSIGN_DIRECTLY";
      const saved = await this.assignProblemAtomically(
        request, { action: "DIRECT", ...directAssignment }, principal, idempotencyKey, explicit,
      );
      if (saved.id !== request.id) return this.authorizeRequestReplay(saved, input, principal);
      return explicit ? { ...saved, initialAssignedTaskId: saved.assignedTaskId } : saved;
    }

    if (submissionMode === "REPORT" || input.triageDivisionId) {
      const saved = await this.repository.withIndependentAssignment(request, async (current, transaction) => {
        await this.repository.lockIndependentAssignmentContext(transaction, principal.userId,
          current.locationId, undefined, current.triageDivisionId);
        const context = await this.getAssignmentEligibilityRepository()
          .problemAssignmentContext(principal.userId, current.locationId, transaction);
        if (!context) throw new ForbiddenException({ error: "request_forbidden" });
        if (context.mandatory && context.divisions.some(division => division.hasEligibleAssignees)) {
          throw new ConflictException({
            error: "request_direct_assignment_required",
            message: "Există executanți eligibili. Alege divizia și atribuie problema.",
          });
        }
        if (current.triageDivisionId) {
          await this.validateResponsibleDivision(current.locationId, current.triageDivisionId, transaction);
        }
        await this.recordRequestCreation(current, principal.userId, transaction, {
          mode: "REPORT", initialTriageDivisionId: current.triageDivisionId,
        });
        return current;
      }, idempotencyKey);
      return saved.id === request.id ? saved : this.authorizeRequestReplay(saved, input, principal);
    }

    const saved = await this.repository.save(request, idempotencyKey);
    if (saved.id !== request.id) return this.authorizeRequestReplay(saved, input, principal);
    await this.recordRequestCreation(saved, principal.userId, undefined,
      saved.kind === "PROBLEM_REPORT" && !directAssignment ? { mode: "REPORT" } : undefined);

    if (directAssignment && legacySelection) {
      return this.createAssignedTask(
        saved, legacySelection.assignee, principal.userId, directAssignment.dueAt, legacySelection.responsibleDivision,
      );
    }
    return saved;
  }

  private async recordRequestCreation(
    request: WorkRequestDto, actorId: string, transaction?: DatabaseTransaction,
    problemSubmission?: ProblemCreationReceipt,
  ): Promise<void> {
    const metadata = { code: request.code, kind: request.kind, locationId: request.locationId,
      ...(request.triageDivisionId ? { triageDivisionId: request.triageDivisionId, triageRevision: request.triageRevision } : {}) };
    await this.audit.record({
      action: "request.created",
      actorId,
      metadata: problemSubmission ? { ...metadata, problemSubmission } : metadata,
      resourceId: request.id,
      resourceType: "work_request",
    }, transaction);
    await this.outbox.append({
      aggregateId: request.id,
      payload: metadata,
      type: request.triageRevision ? "request.triage_created" : "request.created",
    }, transaction);

    if (request.assignmentProposal?.status === "PENDING") {
      const { proposedAssigneeId, proposedAssigneeName } = request.assignmentProposal;
      await this.audit.record({
        action: "assignment.proposed",
        actorId,
        metadata: { proposedAssigneeId, proposedAssigneeName },
        resourceId: request.id,
        resourceType: "work_request",
      }, transaction);
      await this.outbox.append({
        aggregateId: request.id,
        payload: { proposedAssigneeId },
        type: "assignment.approval_requested",
      }, transaction);
    }
  }

  async get(id: string, principal: AuthPrincipal): Promise<WorkRequestDto> {
    const request = await this.repository.findById(id);
    if (!request || !(await this.repository.canReadRequest(principal, request))) {
      throw new NotFoundException("Cererea nu a fost găsită.");
    }
    return this.projectRequest(request, principal);
  }

  async list(principal: AuthPrincipal, limit?: number, window?: OperationalReadWindow): Promise<WorkRequestDto[]> {
    const entries = await this.repository.listAuthorizedPostgres(principal.userId, false, limit, window);
    let visible: WorkRequestDto[];
    if (entries) {
      visible = entries.map(({ request, canManageIndependent, hasTriageDivision, comment }) =>
        this.projectRequestFields(request, principal.userId, canManageIndependent, comment, hasTriageDivision));
    } else {
      visible = [];
      for (const request of await this.repository.list()) {
        if (await this.repository.canReadRequest(principal, request)) visible.push(await this.projectRequest(request, principal));
      }
    }
    return visible.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  private async projectRequest(request: WorkRequestDto, principal: AuthPrincipal): Promise<WorkRequestDto> {
    const [comment, canManageIndependent, hasTriageDivision, division] = await Promise.all([
      request.kind === "APPROVAL_REQUEST" && ["APPROVED", "REJECTED"].includes(request.status)
        ? this.audit.approvalDecisionComment(request.id, request.sourceTaskId) : undefined,
      !request.sourceTaskId && this.repository.canAccessIndependentRequest(principal, request, "manage"),
      !!request.triageDivisionId && this.repository.canAccessIndependentRequest(principal, request, "division"),
      request.triageDivisionId ? this.getResponsibleDivisionRepository().findDivisionById(request.triageDivisionId) : undefined,
    ]);
    return this.projectRequestFields(division ? { ...request, triageDivisionName: division.name } : request,
      principal.userId, canManageIndependent, comment, hasTriageDivision);
  }

  private projectRequestFields(
    request: WorkRequestDto, userId: string, canManageIndependent: boolean, comment?: ApprovalDecisionComment,
    hasTriageDivision = false,
  ): WorkRequestDto {
    const { decisionComment: _legacyComment, decisionCommentAuthorId: _legacyAuthor, decisionCommentAt: _legacyTime, ...visible } = request;
    const allowed = userId === request.reporterId || userId === comment?.actorId;
    return { ...visible, ...(allowed && comment ? { decisionComment: comment.text, decisionCommentAuthorId: comment.actorId, decisionCommentAt: comment.decidedAt } : {}),
      canManageIndependent,
      ...(this.repository.persistent && request.triageDivisionId && awaitsProblemTriage(request) && problemTriageWritesEnabled() ? {
        canAssignTriage: canManageIndependent || hasTriageDivision,
        canRedirectTriage: hasTriageDivision,
      } : {}) };
  }

  async managementLocations(principal: AuthPrincipal): Promise<string[]> {
    const allowed: string[] = [];
    if (principal.locationIds.length === 0) return allowed;
    const available = new Set((await this.organization.listLocations()).map((location) => location.id));
    for (const id of principal.locationIds) {
      if (available.has(id) && await this.repository.canAccessRequestLocation(principal, id, true)) allowed.push(id);
    }
    return allowed;
  }

  async problemAssignmentOptions(locationId: string, principal: AuthPrincipal): Promise<ProblemAssignmentOptionsDto> {
    if (!isUuid(locationId)) throw this.invalidResponsibleDivision("Locația trebuie să fie un UUID valid.");
    const context = await this.getAssignmentEligibilityRepository().problemAssignmentContext(principal.userId, locationId);
    if (!context) throw new ForbiddenException({ error: "request_forbidden" });
    const divisions = context.divisions
      .filter(division => division.hasEligibleAssignees)
      .map(({ code, divisionId, name }) => ({ code, divisionId, name }))
      .sort((left, right) => left.name.localeCompare(right.name, "ro") || left.divisionId.localeCompare(right.divisionId));
    if (!context.mandatory && !context.divisions.length) return { mode: "REPORT_ONLY", divisions };
    if (!divisions.length) return { mode: "NO_ELIGIBLE_ASSIGNEES", divisions };
    return { mode: context.mandatory ? "DIRECT_REQUIRED" : "DIRECT_OPTIONAL", divisions };
  }

  async problemAssignmentAssignees(
    locationId: string, divisionId: string, principal: AuthPrincipal,
  ): Promise<TaskAssignmentAssigneeOptionDto[]> {
    if (!isUuid(locationId) || !isUuid(divisionId)) {
      throw this.invalidResponsibleDivision("Locația și divizia trebuie să fie identificatori valizi.");
    }
    const assignees = await this.getAssignmentEligibilityRepository()
      .problemAssignmentAssignees(principal.userId, locationId, divisionId);
    if (!assignees) throw new ForbiddenException({ error: "request_management_forbidden" });
    return assignees.sort((left, right) =>
      left.displayName.localeCompare(right.displayName, "ro") || left.userId.localeCompare(right.userId));
  }

  async listReportDivisions(locationId: string, principal: AuthPrincipal): Promise<TaskAssignmentDivisionOptionDto[]> {
    if (!isUuid(locationId)) throw this.invalidResponsibleDivision("Locația trebuie să fie un UUID valid.");
    if (!(await this.organization.locationExists(locationId)) ||
        !(await this.repository.canAccessRequestLocation(principal, locationId))) {
      throw new NotFoundException("Locația nu a fost găsită.");
    }
    return (await this.getResponsibleDivisionRepository().listSelectableDivisions(locationId))
      .sort((left, right) => left.name.localeCompare(right.name, "ro") || left.divisionId.localeCompare(right.divisionId));
  }

  async problemTriageDetail(id: string, principal: AuthPrincipal): Promise<ProblemTriageDetailDto> {
    const request = await this.getTriageRequest(id, principal);
    const canAssign = this.canAssignFromTriage(request);
    const [context, redirectionDivisions, history] = await Promise.all([
      canAssign
        ? this.getAssignmentEligibilityRepository().problemAssignmentContext(principal.userId, request.locationId) : undefined,
      request.canRedirectTriage ? this.listReportDivisions(request.locationId, principal) : [],
      this.audit.problemRedirectionHistory(id),
    ]);
    const assignmentDivisions = (context?.divisions ?? [])
      .filter(option => option.hasEligibleAssignees && (context?.mandatory || option.divisionId === request.triageDivisionId))
      .map(({ code, divisionId, name }) => ({ code, divisionId, name,
        ...(divisionId === request.triageDivisionId ? { preferred: true as const } : {}) }))
      .sort((left, right) => left.name.localeCompare(right.name, "ro") || left.divisionId.localeCompare(right.divisionId));
    return {
      canAssign,
      assignmentDivisions,
      redirectionDivisions: redirectionDivisions.filter(option => option.divisionId !== request.triageDivisionId),
      history,
      canRejectRecommendation: Boolean(request.canManageIndependent && request.assignmentProposal?.status === "PENDING" &&
        awaitsProblemTriage(request)),
    };
  }

  async problemTriageAssignees(id: string, divisionId: string, principal: AuthPrincipal): Promise<TaskAssignmentAssigneeOptionDto[]> {
    const request = await this.getTriageRequest(id, principal);
    if (!this.canAssignFromTriage(request) || (!request.canManageIndependent && request.triageDivisionId !== divisionId)) {
      throw new ForbiddenException({ error: "request_management_forbidden" });
    }
    return this.problemAssignmentAssignees(request.locationId, divisionId, principal);
  }

  private canAssignFromTriage(request: WorkRequestDto): boolean {
    return this.repository.persistent && problemTriageWritesEnabled() && awaitsProblemTriage(request) &&
      Boolean(request.canManageIndependent || request.canAssignTriage);
  }

  private async getTriageRequest(id: string, principal: AuthPrincipal): Promise<WorkRequestDto> {
    if (!isUuid(id)) throw new NotFoundException("Cererea nu a fost găsită.");
    const request = await this.get(id, principal);
    if (request.kind !== "PROBLEM_REPORT" || request.sourceTaskId) throw new NotFoundException("Cererea nu a fost găsită.");
    return request;
  }

  private assertTriageWritesAllowed(): void {
    if (!this.repository.persistent) throw new ServiceUnavailableException({ error: "problem_triage_unavailable" });
    if (!problemTriageWritesEnabled()) throw new ConflictException({ error: "problem_triage_read_only",
      message: "Triajul este temporar disponibil doar pentru consultare." });
  }

  async commandProblemTriage(id: string, rawInput: unknown, principal: AuthPrincipal): Promise<ProblemTriageReceiptDto> {
    if (!isUuid(id)) throw new NotFoundException("Cererea nu a fost găsită.");
    const parsed = problemTriageCommandSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException({ error: "validation_failed", fields: parsed.error.flatten().fieldErrors });
    const command: ProblemTriageCommand = parsed.data;
    const { action, operationId, reason, expectedUpdatedAt } = command;
    const target = action === "ASSIGN" ? command.responsibleDivisionId : command.destinationDivisionId;
    const assignee = action === "ASSIGN" ? command.assigneeId : undefined;
    const fingerprint = createHash("sha256").update(JSON.stringify([
      action, new Date(expectedUpdatedAt).toISOString(), target, reason,
      action === "ASSIGN" ? [assignee, new Date(command.dueAt).toISOString()] : null,
    ])).digest("hex");
    return this.repository.withRequestForUpdate(id, async (current, transaction) => {
      if (!current || current.kind !== "PROBLEM_REPORT" || current.sourceTaskId) {
        throw new NotFoundException("Cererea nu a fost găsită.");
      }
      // Replaying is scoped to the original actor, Request and exact command.
      // A receipt confirms an outcome without yielding today's Request or Task.
      const replay = await this.audit.problemTriageReceipt(id, principal.userId, operationId, transaction);
      if (replay) {
        if (replay.fingerprint !== fingerprint) throw new ConflictException({ error: "idempotency_conflict" });
        return { operationId, outcome: replay.outcome };
      }
      this.assertTriageWritesAllowed();
      await this.repository.lockIndependentAssignmentContext(transaction, principal.userId, current.locationId,
        assignee, target, current.triageDivisionId);
      const authority = await problemTriageAuthority(transaction, principal.userId, id);
      if (action === "REDIRECT" ? !authority.division :
        !authority.wide && (!authority.division || current.triageDivisionId !== target)) {
        throw new ForbiddenException({ error: "request_management_forbidden" });
      }
      if (!awaitsProblemTriage(current) || !sameInstant(current.updatedAt, expectedUpdatedAt)) {
        throw new ConflictException({ error: "problem_triage_changed",
          message: "Problema a fost actualizată între timp. Reîncarcă detaliile." });
      }
      // Older records may predate the atomic Request update. Check the actual
      // relation while holding the same Request lock used for assignment.
      const existingTask = await transaction.query(
        "SELECT id FROM tasks WHERE source_request_id=$1 LIMIT 1", [current.id]);
      if (existingTask.rows.length) throw new ConflictException({ error: "problem_triage_changed",
        message: "Problema are deja un Task asociat." });
      if (action === "ASSIGN") {
        const saved = await this.applyInitialAssignment(current, { action: "DIRECT", assigneeId: command.assigneeId,
          responsibleDivisionId: target, dueAt: command.dueAt, reason }, principal, transaction);
        await this.audit.record({ action: "request.triage_assigned", actorId: principal.userId,
          resourceType: "work_request", resourceId: id,
          metadata: { operationId, fingerprint, assignedTaskId: saved.assignedTaskId } }, transaction);
        return { operationId, outcome: "ASSIGNED" };
      }
      if (!current.triageDivisionId || current.triageDivisionId === target) {
        throw new BadRequestException({ error: "problem_triage_same_division",
          message: "Alege o altă divizie pentru redirecționare." });
      }
      const origin = await this.validateResponsibleDivision(current.locationId, current.triageDivisionId, transaction);
      const destination = await this.validateResponsibleDivision(current.locationId, target, transaction);
      const triageRevision = randomUUID();
      const redirectedAt = timestampAfter(current.updatedAt);
      await this.repository.update({ ...current, triageDivisionId: destination.id,
        triageRevision, updatedAt: redirectedAt }, transaction);
      await this.audit.record({ action: "request.redirected", actorId: principal.userId,
        resourceType: "work_request", resourceId: id, metadata: { operationId, fingerprint,
          actorName: principal.displayName, redirectedAt, fromDivisionId: origin.id, fromDivisionName: origin.name,
          toDivisionId: destination.id, toDivisionName: destination.name, reason } }, transaction);
      await this.outbox.append({ type: "request.redirected", aggregateId: id, payload: {
        locationId: current.locationId, triageDivisionId: destination.id, triageRevision,
      } }, transaction);
      return { operationId, outcome: "REDIRECTED" };
    });
  }

  private async assertManageIndependent(request: WorkRequestDto, principal: AuthPrincipal): Promise<void> {
    if (!(await this.repository.canAccessIndependentRequest(principal, request, "manage"))) {
      throw new ForbiddenException({ error: "request_management_forbidden" });
    }
  }

  private async authorizeRequestReplay(request: WorkRequestDto, input: CreateWorkRequestInput,
    principal: AuthPrincipal): Promise<CreateWorkRequestResultDto> {
    if (request.sourceTaskId) throw new ConflictException({ error: "idempotency_conflict" });
    if (!(await this.repository.canReadRequestPersonally(principal, request))) {
      throw new ForbiddenException({ error: "request_forbidden" });
    }
    const { assigneeId, dueAt, responsibleDivisionId, submissionMode, triageDivisionId, ...originalFields } = input;
    const keys: Array<keyof typeof originalFields> = ["kind", "locationId", "title", "description", "categoryCode",
      "reportedSeverity", "recommendedAssigneeId", "recommendationReason", "requestedDecision", "expectedBenefit"];
    if (keys.some(key => request[key] !== originalFields[key])) {
      throw new ConflictException({ error: "idempotency_conflict" });
    }
    const includesAssignment = Boolean(assigneeId || dueAt || responsibleDivisionId);
    const requestsAssignment = submissionMode === "ASSIGN_DIRECTLY" || includesAssignment;
    const receipt = input.kind === "PROBLEM_REPORT"
      ? await this.audit.problemCreationReceipt(request.id, principal.userId) : undefined;
    if (input.kind === "PROBLEM_REPORT" &&
        triageDivisionId !== (receipt?.mode === "REPORT" ? receipt.initialTriageDivisionId : undefined)) {
      throw new ConflictException({ error: "idempotency_conflict" });
    }
    if ((submissionMode === "REPORT" && includesAssignment) || (receipt?.mode === "REPORT" && requestsAssignment)) {
      throw new ConflictException({ error: "idempotency_conflict" });
    }
    if (receipt?.mode === "ASSIGN_DIRECTLY") {
      if (!assigneeId || !dueAt || !responsibleDivisionId ||
          receipt.fingerprint !== this.initialAssignmentFingerprint(assigneeId, dueAt, responsibleDivisionId)) {
        throw new ConflictException({ error: "idempotency_conflict" });
      }
      return submissionMode ? { ...request, initialAssignedTaskId: receipt.taskId } : request;
    }
    // Older persisted rows have no operation receipt. Retain the legacy replay check.
    if (requestsAssignment) {
      const task = request.assignedTaskId ? await this.repository.findTaskById(request.assignedTaskId) : undefined;
      if (!task || task.assigneeId !== assigneeId || task.responsibleDivisionId !== responsibleDivisionId ||
        !sameInstant(task.dueAt, dueAt)) throw new ConflictException({ error: "idempotency_conflict" });
    }
    return request;
  }

  async listInbox(principal: AuthPrincipal, includeTriage = true, limit?: number, window?: OperationalReadWindow): Promise<WorkRequestDto[]> {
    const bounded = this.repository.persistent && limit !== undefined;
    const selection = bounded ? window ?? { locations: principal.locationIds } : undefined;
    const [requests, entries, linkedEntries] = await Promise.all([
      selection ? [] : this.repository.list(this.repository.persistent),
      this.repository.listAuthorizedPostgres(principal.userId, true, selection ? limit! + 1 : undefined, selection, includeTriage),
      selection ? this.repository.listLinkedInboxEntries(principal.userId, limit! + 1, selection) : [],
    ]);
    if (selection && linkedEntries.length + (entries?.length ?? 0) > limit!) {
      throw new ServiceUnavailableException({ error: "attention_read_limit" });
    }
    const linked: WorkRequestDto[] = linkedEntries.map(({ request, approval, comment }) => {
      const projected = this.projectRequestFields(request, principal.userId, false, comment);
      return { ...projected, linkedApproval: projected.decisionComment
        ? { ...approval, decisionComment: projected.decisionComment } : approval };
    });
    for (const request of requests) {
      if (!request.sourceTaskId) continue;
      const personal = isReporterDecision(request, principal.userId) && await this.repository.canReadRequestPersonally(principal, request);
      const managerial = ["SUBMITTED", "IN_REVIEW"].includes(request.status) &&
        await this.repository.canDecideLinked(request.id, principal);
      if (personal || managerial) {
        const approval = (await this.repository.listLinkedApprovals(request.sourceTaskId)).find(a => a.id === request.id);
        if (approval) {
          const projected = await this.projectRequest(request, principal);
          linked.push({ ...projected, linkedApproval: projected.decisionComment
            ? { ...approval, decisionComment: projected.decisionComment } : approval });
        }
      }
    }
    const independent: WorkRequestDto[] = [];
    const needsAttention = (request: WorkRequestDto): boolean =>
      (awaitsInitialReview(request) && !(request.kind === "APPROVAL_REQUEST" && request.reporterId === principal.userId))
      || awaitsProblemTriage(request);
    if (entries) {
      for (const { request, canManageIndependent, hasTriageDivision, comment } of entries) {
        if (isReporterDecision(request, principal.userId) ||
          ((canManageIndependent || (includeTriage && hasTriageDivision)) && needsAttention(request))) {
          independent.push(this.projectRequestFields(request, principal.userId, canManageIndependent, comment, hasTriageDivision));
        }
      }
    } else {
      for (const request of requests) {
        if (request.sourceTaskId) continue;
        const personal = isReporterDecision(request, principal.userId) && await this.repository.canReadRequestPersonally(principal, request);
        if (personal || (needsAttention(request) && await this.repository.canAccessIndependentRequest(principal, request, "manage"))) {
          independent.push(await this.projectRequest(request, principal));
        }
      }
    }
    if (limit !== undefined && linked.length + independent.length > limit) {
      throw new ServiceUnavailableException({ error: "attention_read_limit" });
    }
    return [...linked, ...independent]
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async takeForReview(id: string, principal: AuthPrincipal): Promise<WorkRequestDto> {
    await this.repository.assertLegacyApprovalMutation(id);
    const request = await this.repository.findById(id);
    if (!request) throw new NotFoundException("Cererea nu a fost găsită.");

    await this.assertManageIndependent(request, principal);
    if (request.kind !== "APPROVAL_REQUEST" && request.kind !== "SUGGESTION") {
      throw new ConflictException("Numai aprobările și sugestiile pot fi preluate spre analiză.");
    }
    if (request.status !== "SUBMITTED") {
      throw new ConflictException("Cererea nu mai așteaptă preluarea spre analiză.");
    }

    const updated: WorkRequestDto = {
      ...request,
      status: "IN_REVIEW",
      updatedAt: new Date().toISOString(),
    };
    let saved: WorkRequestDto;
    try {
      saved = await this.repository.takeForReview(updated, request.updatedAt);
    } catch (error) {
      if (error instanceof WorkRequestReviewConflictError) {
        throw new ConflictException("Cererea nu mai așteaptă preluarea spre analiză.");
      }
      throw error;
    }

    await this.audit.record({
      action: "request.review_started",
      actorId: principal.userId,
      metadata: { code: saved.code, kind: saved.kind, locationId: saved.locationId },
      resourceId: saved.id,
      resourceType: "work_request",
    });
    await this.outbox.append({
      aggregateId: saved.id,
      payload: { code: saved.code, kind: saved.kind, locationId: saved.locationId },
      type: "request.review_started",
    });
    return saved;
  }

  async decideReview(
    id: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    await this.repository.assertLegacyApprovalMutation(id);
    const parsed = reviewDecisionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }
    const input: ReviewDecisionInput = parsed.data;
    const request = await this.repository.findById(id);
    if (!request) throw new NotFoundException("Cererea nu a fost găsită.");

    await this.assertManageIndependent(request, principal);
    if (request.kind !== "APPROVAL_REQUEST" && request.kind !== "SUGGESTION") {
      throw new ConflictException("Numai aprobările și sugestiile pot primi o decizie.");
    }
    if (request.kind !== "APPROVAL_REQUEST" && input.decisionComment) {
      throw new BadRequestException({ error: "approval_comment_not_allowed" });
    }
    if (request.status !== "IN_REVIEW") {
      throw new ConflictException("Cererea nu mai este în analiză.");
    }

    let status: WorkRequestStatus;
    if (request.kind === "APPROVAL_REQUEST") {
      if (input.action === "ACCEPT") {
        throw new BadRequestException("Cererea de aprobare poate fi aprobată sau respinsă.");
      }
      status = input.action === "APPROVE" ? "APPROVED" : "REJECTED";
    } else {
      if (input.action === "APPROVE") {
        throw new BadRequestException("Sugestia poate fi acceptată sau respinsă.");
      }
      status = input.action === "ACCEPT" ? "ACCEPTED" : "REJECTED";
    }

    const updated: WorkRequestDto = {
      ...request,
      status,
      updatedAt: new Date().toISOString(),
    };
    let saved: WorkRequestDto;
    try {
      saved = await this.repository.decideReview(updated, request.updatedAt, async transaction => {
        const auditEvent = await this.audit.record({
          action: "request.review_decided", actorId: principal.userId,
          metadata: { code: updated.code, decision: updated.status, kind: updated.kind,
            locationId: updated.locationId,
            ...(input.decisionComment ? { decisionComment: input.decisionComment, decidedAt: updated.updatedAt } : {}) },
          resourceId: updated.id, resourceType: "work_request",
        }, transaction);
        try { await this.outbox.append({ aggregateId: updated.id,
          payload: { code: updated.code, decision: updated.status, kind: updated.kind,
            locationId: updated.locationId, reporterNotificationVersion: 1 },
          type: "request.review_decided" }, transaction); }
        catch (error) {
          if (!transaction) this.audit.discardUncommittedMemoryEvent(auditEvent.id);
          throw error;
        }
      }, principal.userId);
    } catch (error) {
      if (error instanceof WorkRequestReviewDecisionConflictError) {
        throw new ConflictException("Cererea nu mai este în analiză.");
      }
      throw error;
    }

    return this.projectRequest(saved, principal);
  }

  async markDecisionRead(id: string, principal: AuthPrincipal): Promise<WorkRequestDto> {
    const request = await this.repository.findById(id);
    if (!request || !isReporterDecision(request, principal.userId) ||
      !(await this.repository.canReadRequestPersonally(principal, request))) {
      throw new NotFoundException("Decizia nu a fost găsită.");
    }
    if (request.decisionReadAt) return request;
    if (request.sourceTaskId) return this.repository.markLinkedDecisionRead(request);
    return this.repository.update({
      ...request,
      decisionReadAt: new Date().toISOString(),
    });
  }

  async listAssignableUsers(
    locationId: string,
    principal: AuthPrincipal,
  ): Promise<DirectoryUserDto[]> {
    if (!(await this.organization.locationExists(locationId))) {
      throw new BadRequestException("Locația nu există.");
    }
    this.authorization.assertCanCreateRequest(principal, locationId);
    if (!(await this.repository.canAccessRequestLocation(principal, locationId))) {
      throw new ForbiddenException({ error: "request_forbidden" });
    }
    return this.identity.listAssignableUsers(locationId);
  }

  async listAssignmentDivisionOptions(
    locationId: string,
    principal: AuthPrincipal,
    independent = false,
    requestId?: string,
  ): Promise<TaskAssignmentDivisionOptionDto[]> {
    if (!isUuid(locationId)) {
      throw new BadRequestException({
        error: "responsible_division_invalid",
        fields: { locationId: ["Locația trebuie să fie un UUID valid."] },
      });
    }
    if (independent) {
      if (!(await this.repository.canAccessRequestLocation(principal, locationId, true)))
        throw new ForbiddenException({ error: "request_management_forbidden" });
    } else this.authorization.assertCanApproveAssignment(principal, locationId);

    const repository = this.getResponsibleDivisionRepository();
    const location = await repository.findLocationById(locationId);
    if (!location) throw this.invalidResponsibleDivision("Locația nu există.");
    if (!location.active) throw this.responsibleDivisionLocationInactive();

    let memberId = principal.userId;
    if (independent && requestId !== undefined) {
      const request = isUuid(requestId) ? await this.repository.findById(requestId) : undefined;
      if (!request || request.locationId !== locationId || request.kind !== "PROBLEM_REPORT" ||
        !(await this.repository.canAccessIndependentRequest(principal, request, "manage"))) {
        throw new NotFoundException("Cererea nu a fost găsită.");
      }
      const proposal = request.assignmentProposal;
      memberId = proposal?.status === "PENDING" && proposal.proposedAssigneeId
        ? proposal.proposedAssigneeId : request.reporterId;
    }

    const options = (await repository.listSelectableDivisions(locationId)).sort(
      (left, right) =>
        left.name.localeCompare(right.name, "ro") ||
        left.code.localeCompare(right.code, "ro") ||
        left.divisionId.localeCompare(right.divisionId),
    );
    if (independent && this.assignmentEligibility && options.length) {
      const memberDivisions = await this.assignmentEligibility.listActiveMemberDivisionIds(memberId, locationId);
      const eligible = options.filter(option => memberDivisions.includes(option.divisionId));
      if (eligible.length === 1) {
        return options.map(option => option === eligible[0] ? { ...option, preferred: true as const } : option);
      }
    }
    return options;
  }

  async listAssignmentAssigneeOptions(
    locationId: string,
    responsibleDivisionId: string,
    principal: AuthPrincipal,
    independent = false,
  ): Promise<TaskAssignmentAssigneeOptionDto[]> {
    if (!isUuid(locationId) || !isUuid(responsibleDivisionId)) {
      throw new BadRequestException({
        error: "responsible_division_invalid",
        fields: {
          ...(!isUuid(locationId)
            ? { locationId: ["Locația trebuie să fie un UUID valid."] }
            : {}),
          ...(!isUuid(responsibleDivisionId)
            ? { responsibleDivisionId: ["Divizia trebuie să fie un UUID valid."] }
            : {}),
        },
      });
    }
    if (independent) {
      if (!(await this.repository.canAccessRequestLocation(principal, locationId, true)))
        throw new ForbiddenException({ error: "request_management_forbidden" });
    } else this.authorization.assertCanApproveAssignment(principal, locationId);
    await this.validateResponsibleDivision(locationId, responsibleDivisionId);

    const activeMemberIds = new Set(
      await this.getAssignmentEligibilityRepository().listActiveMemberUserIds(
        locationId,
        responsibleDivisionId,
      ),
    );
    return (await this.identity.listAssignableUsers(locationId))
      .filter((user) => activeMemberIds.has(user.id))
      .map((user) => ({ displayName: user.displayName, userId: user.id }))
      .sort(
        (left, right) =>
          left.displayName.localeCompare(right.displayName, "ro") ||
          left.userId.localeCompare(right.userId),
      );
  }

  async listTasks(principal: AuthPrincipal): Promise<TaskDto[]> {
    const visibleTasks = await this.repository.listReadableTasks(principal);
    return visibleTasks.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  getTaskFilterOptions(principal: AuthPrincipal): Promise<TaskFilterCatalogDto> {
    return this.repository.listTaskFilterCatalog(principal.userId);
  }

  private managerLocations(principal: AuthPrincipal): string[] {
    return principal.locationIds.filter(id => this.authorization.canReceiveTaskNotifications(principal, id));
  }

  async getTaskSummary(principal: AuthPrincipal): Promise<TaskSummaryDto> {
    if (this.repository.persistent) {
      return this.repository.readTaskSummary(principal, this.managerLocations(principal), new Date().toISOString());
    }
    const allTasks = await this.listTasks(principal);
    const ownTasks = allTasks.filter(
      (task) => task.assigneeId === principal.userId,
    );
    const now = Date.now();
    const managerBlocked: TaskDto[] = [];
    for (const task of allTasks) {
      if (task.status !== "BLOCKED" ||
        !this.authorization.canReceiveTaskNotifications(principal, task.locationId)) continue;
      managerBlocked.push(task);
    }
    const active = ownTasks.filter(task => task.status !== "RESOLVED" && task.status !== "ADMIN_CLOSED");
    return {
      active: active.length,
      singleActiveTaskId: active.length === 1 ? active[0]!.id : null,
      assigned: ownTasks.filter((task) => task.status === "ASSIGNED").length,
      blocked: ownTasks.filter((task) => task.status === "BLOCKED").length,
      blockedActive: managerBlocked.length,
      blockedNeedsDecision: managerBlocked.filter((task) =>
        !task.blockedReviewAt || Date.parse(task.blockedReviewAt) <= now).length,
      inProgress: ownTasks.filter((task) => task.status === "IN_PROGRESS").length,
      overdue: ownTasks.filter((task) => isTaskOverdue(task, now)).length,
      unread: ownTasks.filter(
        (task) =>
          task.status !== "RESOLVED" && task.status !== "ADMIN_CLOSED" && !task.seenAt,
      ).length,
    };
  }

  async getTaskResumePlan(taskId: string, principal: AuthPrincipal): Promise<TaskResumePlanDto> {
    const task = await this.repository.findTaskById(taskId);
    if (!task || !(await this.repository.canReadTask(principal, task))) throw new NotFoundException("Taskul nu a fost găsit.");
    if (!this.authorization.canReceiveTaskNotifications(principal, task.locationId)) {
      throw new ForbiddenException("Nu poți consulta planul de reluare pentru acest task.");
    }
    const notification = await this.repository.findLatestTaskResumeNotification(task.id);
    return this.toTaskResumePlan(
      task,
      notification,
      this.authorization.canApproveAssignment(principal, task.locationId),
    );
  }

  async decideTaskResumePlan(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskResumePlanDecisionResultDto> {
    const parsed = taskResumePlanDecisionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }
    const input: TaskResumePlanDecisionInput = parsed.data;
    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException("Taskul nu a fost găsit.");
    this.authorization.assertCanApproveAssignment(principal, task.locationId);

    const notification = await this.repository.findLatestTaskResumeNotification(task.id);
    const currentPlan = this.toTaskResumePlan(task, notification, true);
    if (
      currentPlan.state !== "AWAITING" ||
      currentPlan.resumeNotificationId !== input.resumeNotificationId ||
      !currentPlan.snapshot ||
      !sameInstant(currentPlan.snapshot.taskUpdatedAt, input.expectedTaskUpdatedAt)
    ) {
      throw new ConflictException({
        error: "resume_plan_conflict",
        message: "Planul de reluare a fost modificat între timp. Reîncarcă și încearcă din nou.",
      });
    }
    this.assertFutureDueAt(input.dueAt);
    const assignee =
      input.assigneeId === task.assigneeId
        ? { displayName: task.assigneeName, id: task.assigneeId }
        : await this.getAssignableUser(input.assigneeId, task.locationId);

    try {
      const result = await this.repository.decideResumePlan({
        authorizeTaskWrite: (current, transaction) => this.taskWriteScopes.assertCanWrite(principal, current, transaction),
        actorId: principal.userId,
        actorName: principal.displayName,
        assigneeId: assignee.id,
        assigneeName: assignee.displayName,
        dueAt: new Date(input.dueAt).toISOString(),
        expectedTaskUpdatedAt: new Date(input.expectedTaskUpdatedAt).toISOString(),
        resumeNotificationId: input.resumeNotificationId,
        taskId,
      });
      if (!this.repository.persistent) {
        await this.audit.record({
          action: result.auditEvent.action,
          actorId: result.auditEvent.actorId,
          metadata: result.auditEvent.metadata,
          resourceId: result.auditEvent.resourceId,
          resourceType: result.auditEvent.resourceType,
        });
        if (result.outboxEvent) {
          await this.outbox.append({
            aggregateId: result.outboxEvent.aggregateId,
            payload: result.outboxEvent.payload,
            type: result.outboxEvent.type,
          });
        }
      }
      return {
        resumePlan: this.toTaskResumePlan(result.task, result.notification, false),
        task: result.task,
      };
    } catch (error) {
      if (error instanceof TaskResumePlanDeadlineError) {
        throw new BadRequestException("Termenul trebuie să fie o dată validă în viitor.");
      }
      if (error instanceof TaskResumePlanAssigneeError) {
        throw new BadRequestException("Responsabilul nu este activ sau nu aparține locației.");
      }
      if (error instanceof TaskResumePlanConflictError) {
        throw new ConflictException({
          error: "resume_plan_conflict",
          message: "Planul de reluare a fost modificat între timp. Reîncarcă și încearcă din nou.",
        });
      }
      throw error;
    }
  }

  async listManagerNotifications(principal: AuthPrincipal, limit?: number): Promise<ManagerNotificationDto[]> {
    const locations = this.managerLocations(principal);
    if (!locations.length) return [];
    if (this.repository.persistent) {
      const rows = await this.repository.listLatestManagerNotices(principal.userId, locations, limit === undefined ? undefined : limit + 1);
      if (limit !== undefined && rows.length > limit) throw new ServiceUnavailableException({ error: "attention_read_limit" });
      return rows.map(({ notice, task }) => this.toManagerNotificationDto(notice, principal.userId, task));
    }
    const readable = new Map((await this.listTasks(principal)).map(task => [task.id, task]));
    const records = this.latestManagerNotificationPerTask(
      (await this.repository.listManagerNotifications()).filter((notification) =>
        managerNotificationTypes.includes(notification.type) && readable.has(notification.taskId) && this.authorization.canReceiveTaskNotifications(principal, notification.locationId),
      ),
    );
    return records.map(notice => this.toManagerNotificationDto(notice, principal.userId, readable.get(notice.taskId)));
  }

  async getManagerNotificationSummary(
    principal: AuthPrincipal,
  ): Promise<ManagerNotificationSummaryDto> {
    if (this.repository.persistent) {
      const locations = this.managerLocations(principal);
      if (locations.length) return this.repository.readManagerNoticeSummary(principal.userId, locations);
    }
    const unread = (await this.listManagerNotifications(principal)).filter(
      (notification) => !notification.read,
    );
    return {
      adminClosed: unread.filter(
        (notification) => notification.type === "TASK_ADMIN_CLOSED",
      ).length,
      blocked: unread.filter((notification) =>
        ["TASK_BLOCKED", "TASK_BLOCKAGE_REVIEW_SCHEDULED", "TASK_BLOCKAGE_REVIEW_DUE"].includes(
          notification.type,
        )).length,
      resumed: unread.filter((notification) => notification.type === "TASK_RESUMED").length,
      resolved: unread.filter((notification) => notification.type === "TASK_RESOLVED").length,
      unread: unread.length,
    };
  }

  async markManagerNotificationRead(
    notificationId: string,
    principal: AuthPrincipal,
  ): Promise<ManagerNotificationDto> {
    const notification = await this.repository.findManagerNotification(notificationId);
    const task = notification ? await this.repository.findTaskById(notification.taskId) : undefined;
    if (
      !notification ||
      !managerNotificationTypes.includes(notification.type) ||
      !task || !(await this.repository.canReadTask(principal, task)) ||
      !this.authorization.canReceiveTaskNotifications(principal, notification.locationId)
    ) {
      throw new NotFoundException("Notificarea nu a fost găsită.");
    }
    const readAt = new Date().toISOString();
    await this.repository.markManagerNotificationRead(notification.id, principal.userId, readAt);
    return this.toManagerNotificationDto(
      {
        ...notification,
        readAtByUserId: { ...notification.readAtByUserId, [principal.userId]: readAt },
      },
      principal.userId, task,
    );
  }

  async transitionTask(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskTransitionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const transition: TaskTransitionInput = parsed.data;
    if (this.repository.persistent && (transition.action === "ACKNOWLEDGE" || transition.action === "START")) {
      return this.repository.withTaskForUpdate(taskId, (task, transaction) =>
        this.transitionCurrentTask(task, transition, principal, transaction));
    }
    return this.transitionCurrentTask(await this.repository.findTaskById(taskId), transition, principal);
  }

  private async transitionCurrentTask(
    task: TaskDto | undefined,
    transition: TaskTransitionInput,
    principal: AuthPrincipal,
    transaction?: DatabaseTransaction,
  ): Promise<TaskDto> {
    if (!task || task.assigneeId !== principal.userId) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
    if ((transition.action === "ACKNOWLEDGE" || transition.action === "START") &&
      (!principal.locationIds.includes(task.locationId) || !(await this.repository.canReadTask(principal, task, transaction)))) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
    if (transition.action === "RESUME") {
      return this.resumeTask(task, transition, principal);
    }
    if (transition.action === "BLOCK") {
      return this.blockTask(task, transition, principal);
    }
    if (transition.action === "RESOLVE" && this.repository.persistent) {
      return this.resolveTaskAtomically(task, transition, principal);
    }
    const now = timestampAfter(task.updatedAt);
    if (transition.action === "MARK_SEEN") {
      if (task.seenAt) return task;
      return this.persistTaskTransition({ ...task, seenAt: now, updatedAt: now }, task);
    }

    const overdue = isTaskOverdue(task, Date.parse(now));
    if (overdue && transition.action !== "ACKNOWLEDGE") {
      throw new ConflictException(
        "Termenul taskului este depășit. Raportează obligatoriu motivul blocajului.",
      );
    }

    const updated = this.applyTaskTransition(task, transition, now, overdue);
    const saved = await this.persistTaskTransition(updated, task, transaction);
    const request = await this.repository.findById(task.sourceRequestId, transaction, Boolean(transaction));
    if (request) {
      const requestStatus =
        transition.action === "RESOLVE"
          ? "RESOLVED"
          : transition.action === "START"
            ? "IN_PROGRESS"
            : request.status;
      await this.repository.update({ ...request, status: requestStatus, updatedAt: now }, transaction);
      if (transition.action === "RESOLVE") {
        await this.createManagerNotification(saved, request, transition, now);
      }
    }

    await this.audit.record({
      action: `task.${transition.action.toLowerCase()}`,
      actorId: principal.userId,
      metadata: { note: transition.note, status: saved.status },
      resourceId: saved.id,
      resourceType: "task",
    }, transaction);
    await this.outbox.append({
      aggregateId: saved.id,
      payload: {
        assigneeId: saved.assigneeId,
        resolvedAt: transition.action === "RESOLVE" ? saved.resolvedAt : undefined,
        status: saved.status,
        taskCode: saved.code,
        taskUpdatedAt: saved.updatedAt,
      },
      type: `task.${transition.action.toLowerCase()}`,
    }, transaction);
    if (transaction && transition.action === "ACKNOWLEDGE") {
      await recordAcknowledgementNotification(transaction, saved.id, saved.assigneeId, saved.locationId, now);
    } else if (transaction && transition.action === "START") {
      await recordTaskStartedNotifications(transaction, saved.id, now);
    }
    return saved;
  }

  async reconcileTaskReassignment(
    taskId: string, operationId: string, rawInput: unknown, principal: AuthPrincipal,
  ): Promise<TaskReassignmentReconciliationResultDto> {
    const parsed=taskReassignmentReconciliationSchema.safeParse({
      ...(typeof rawInput === "object" && rawInput !== null ? rawInput : {}), operationId,
    });
    if (!parsed.success) throw new BadRequestException({error:"validation_failed",fields:parsed.error.flatten().fieldErrors});
    return this.repository.reconcileReassignment({...parsed.data,taskId,actorId:principal.userId},
      (current,tx)=>this.taskWriteScopes.assertCanWrite(principal,current,tx));
  }

  async reassignTask(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskReassignmentSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException("Taskul nu a fost găsit.");
    this.authorization.assertCanApproveAssignment(principal, task.locationId);
    const input: TaskReassignmentInput = parsed.data;
    if (input.operationId) {
      const replay = await this.repository.findReassignmentReplay({
        operationId:input.operationId, actorId:principal.userId, taskId,
        assigneeId:input.assigneeId, dueAt:input.dueAt,
      }, (current,tx)=>this.taskWriteScopes.assertCanWrite(principal,current,tx));
      if (replay) return replay;
    } else if (this.repository.persistent) {
      throw new ConflictException({error:"reassignment_operation_id_required",message:"Reîncarcă aplicația înainte de reatribuire."});
    }
    // A completed operation is replayed above after current authorization. Later
    // lifecycle changes must not turn a lost response into a new command.
    if (task.status === "RESOLVED") {
      throw new ConflictException("Taskul rezolvat trebuie redeschis înainte de reatribuire.");
    }
    if (!["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status)) {
      throw new ConflictException("Taskul nu poate fi reatribuit în starea curentă.");
    }
    this.assertFutureDueAt(input.dueAt);
    const assignee = await this.identity.findDirectoryUser(input.assigneeId);
    if (!assignee) throw new BadRequestException("Responsabilul nu există.");
    const now = new Date().toISOString();
    const dueAt = new Date(input.dueAt).toISOString();

    let saved: TaskDto;
    try {
      saved = await this.repository.reassignTask({
        operationId:input.operationId,
        authorizeTaskWrite: (current, transaction) => this.taskWriteScopes.assertCanWrite(principal, current, transaction),
        actorId: principal.userId,
        assigneeId: assignee.id,
        assigneeName: assignee.displayName,
        dueAt,
        expectedTaskUpdatedAt: task.updatedAt,
        taskId: task.id,
        updatedAt: now,
        validateEligibility: async (current, transaction) => {
          this.authorization.assertCanApproveAssignment(principal, current.locationId);
          if (!current.responsibleDivisionId) {
            throw new ConflictException({
              error: "task_responsible_division_required",
              message: "Selectează divizia responsabilă a taskului înainte de reatribuire.",
            });
          }
          await this.validateResponsibleDivision(
            current.locationId,
            current.responsibleDivisionId,
            transaction,
          );
          // PostgreSQL already revalidates/locks the user in the repository.
          // Memory mode must apply the same legacy rules, using current context.
          if (!transaction) await this.getAssignableUser(assignee.id, current.locationId);
          if (!(await this.getAssignmentEligibilityRepository().hasActiveMembership(
            assignee.id,
            current.locationId,
            current.responsibleDivisionId,
            transaction,
          ))) {
            throw this.assigneeNotEligibleForDivision();
          }
        },
      });
    } catch (error) {
      if (error instanceof TaskResumePlanLockedError) {
        throw new ConflictException({
          error: "resume_plan_locked",
          message:
            "Planul curent de reluare a fost confirmat sau modificat. Reatribuirea obișnuită este blocată.",
        });
      }
      if (error instanceof TaskReassignmentConflictError) {
        throw new ConflictException("Taskul a fost modificat între timp. Reîncarcă și încearcă din nou.");
      }
      if (error instanceof TaskReassignmentAssigneeError) {
        throw new BadRequestException("Responsabilul nu este activ sau nu aparține locației.");
      }
      throw error;
    }

    if (this.repository.persistent) return saved;

    await this.audit.record({
      action: "task.reassigned",
      actorId: principal.userId,
      metadata: {
        previousAssigneeId: task.assigneeId,
        previousAssigneeName: task.assigneeName,
        previousBlockReason: task.blockReason,
        previousDueAt: task.dueAt,
        previousStatus: task.status,
        newAssigneeId: assignee.id,
        newAssigneeName: assignee.displayName,
        newDueAt: dueAt,
      },
      resourceId: task.id,
      resourceType: "task",
    });

    const request = await this.repository.findById(task.sourceRequestId);
    if (request) {
      await this.repository.update({ ...request, status: "ASSIGNED", updatedAt: now });
    }
    await this.outbox.append({
      aggregateId: saved.id,
      payload: {
        newAssigneeId: saved.assigneeId,
        previousAssigneeId: task.assigneeId,
        requestId: task.sourceRequestId,
        taskCode: task.code,
        taskUpdatedAt: saved.updatedAt,
      },
      type: "task.reassigned",
    });
    return saved;
  }

  async createTaskFollowUp(taskId: string, rawInput: unknown, principal: AuthPrincipal): Promise<TaskFollowUpResultDto> {
    const parsed = taskFollowUpSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException({ error: "validation_failed", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    // Unlike legacy memory commands, this compound action requires real rollback.
    if (!this.repository.persistent) throw new ServiceUnavailableException({ error: "follow_up_persistence_required" });
    const dueAt = new Date(input.dueAt).toISOString();
    const expectedTaskUpdatedAt = new Date(input.expectedTaskUpdatedAt).toISOString();
    const fingerprint = createHash("sha256").update(JSON.stringify({ instruction: input.instruction,
      assigneeId: input.assigneeId, responsibleDivisionId: input.responsibleDivisionId, dueAt, expectedTaskUpdatedAt })).digest("hex");
    return this.repository.withTaskForUpdate(taskId, async (current, transaction) => {
      if (!current) throw new NotFoundException("Taskul nu a fost găsit.");
      if (!transaction) throw new ServiceUnavailableException({ error: "follow_up_persistence_required" });
      const request = await this.repository.findById(current.sourceRequestId, transaction, true);
      if (!request) throw new ConflictException({ error: "follow_up_state_changed" });
      // Existing order: Task -> Request -> sorted users -> catalogs/memberships.
      const divisions = [...new Set([current.responsibleDivisionId, input.responsibleDivisionId].filter((id): id is string => Boolean(id)))].sort();
      for (const divisionId of divisions) await this.repository.lockIndependentAssignmentContext(
        transaction, principal.userId, current.locationId, input.assigneeId, divisionId);
      await this.assertFollowUpAuthority(current, principal, transaction, input.responsibleDivisionId);
      const prior = await this.operationalEvents.findByIdempotency(principal.userId, current.id, "FOLLOW_UP_CREATED", input.idempotencyKey, transaction);
      if (prior) {
        if (prior.payloadFingerprint !== fingerprint) throw new ConflictException({ error: "idempotency_conflict" });
        const child = prior.followUpTaskId && await this.repository.findTaskById(prior.followUpTaskId, transaction);
        if (!child || child.predecessorTaskId !== current.id || child.sourceRequestId !== request.id) {
          throw new ConflictException({ error: "follow_up_state_changed" });
        }
        return { predecessor: current, task: child };
      }
      if (!this.isCurrentFollowUpPredecessor(current, request) || !sameInstant(current.updatedAt, expectedTaskUpdatedAt)) {
        throw new ConflictException({ error: "follow_up_state_changed" });
      }
      if (!(await this.supportsTaskFollowUp(current, request, transaction))) {
        throw new ConflictException({ error: "follow_up_scope_not_supported" });
      }
      if ((await this.repository.listTaskFollowUps(current.id, transaction)).length) throw new ConflictException({ error: "follow_up_already_exists" });
      const division = await this.validateResponsibleDivision(current.locationId, input.responsibleDivisionId, transaction);
      if (!(await this.getAssignmentEligibilityRepository().hasActiveMembership(input.assigneeId, current.locationId, division.id, transaction))) {
        throw this.assigneeNotEligibleForDivision();
      }
      const assignee = (await transaction.query<{ id: string; display_name: string }>(
        "SELECT id,display_name FROM users WHERE id=$1 AND active=true", [input.assigneeId])).rows[0];
      if (!assignee) throw this.assigneeNotEligibleForDivision();
      const clock = (await transaction.query<{ now: Date | string }>(
        "SELECT GREATEST(clock_timestamp(),$1::timestamptz + interval '1 millisecond',$2::timestamptz + interval '1 millisecond') AS now",
        [current.updatedAt, request.updatedAt])).rows[0]!;
      const now = new Date(clock.now).toISOString();
      if (Date.parse(dueAt) <= Date.parse(now)) throw new BadRequestException("Termenul trebuie să fie în viitor.");
      // Keep existing acceptance/completion gates and evidence on the predecessor.
      const predecessor = await this.repository.updateTaskAfterResolution({ ...current, managerDecision: "CLOSED",
        verifiedAt: now, verifiedById: principal.userId, updatedAt: now }, transaction);
      const child = await this.repository.saveTask({ id: randomUUID(), code: await this.repository.nextTaskCode(transaction),
        title: current.title, description: input.instruction, predecessorTaskId: current.id,
        sourceRequestId: request.id, sourceRequestCode: request.code, locationId: current.locationId,
        responsibleDivisionId: division.id, assigneeId: assignee.id, assigneeName: assignee.display_name,
        dueAt, status: "ASSIGNED", blockedReviewAt: null, createdAt: now, updatedAt: now }, transaction, principal.userId);
      const event = await this.operationalEvents.append({ id: randomUUID(), actorId: principal.userId, taskId: current.id,
        eventType: "FOLLOW_UP_CREATED", followUpTaskId: child.id, instructionText: input.instruction,
        idempotencyKey: input.idempotencyKey, payloadFingerprint: fingerprint, createdAt: now }, transaction);
      await this.repository.update({ ...request, assignedTaskId: child.id, status: "ASSIGNED", updatedAt: now }, transaction);
      await this.markTaskResolutionNotificationsRead(current.id, principal.userId, now, transaction);
      await this.audit.record({ action: "task.closed", actorId: principal.userId, resourceId: current.id, resourceType: "task",
        metadata: { assigneeId: current.assigneeId, result: "CLOSED", selfVerified: current.assigneeId === principal.userId,
          taskId: current.id, verifierId: principal.userId, followUpTaskId: child.id } }, transaction);
      await this.audit.record({ action: "task.follow_up_created", actorId: principal.userId, resourceId: child.id, resourceType: "task",
        metadata: { predecessorTaskId: current.id, operationalEventId: event.id, instruction: input.instruction,
          assigneeId: child.assigneeId, responsibleDivisionId: division.id, dueAt } }, transaction);
      await this.outbox.append({ aggregateId: current.id, type: "task.closed", payload: { assigneeId: current.assigneeId,
        requestId: request.id, taskCode: current.code, taskUpdatedAt: predecessor.updatedAt, verifiedAt: now } }, transaction);
      await this.outbox.append({ aggregateId: child.id, type: "task.assigned", payload: { assigneeId: child.assigneeId,
        requestId: request.id, taskCode: child.code, taskUpdatedAt: child.updatedAt } }, transaction);
      return { predecessor, task: child };
    });
  }

  private isCurrentFollowUpPredecessor(task: TaskDto, request: WorkRequestDto): boolean {
    return task.status === "RESOLVED" && !task.managerDecision && request.status === "RESOLVED" && request.assignedTaskId === task.id;
  }

  private async supportsTaskFollowUp(task: TaskDto, request: WorkRequestDto, transaction: DatabaseTransaction): Promise<boolean> {
    const linked = (await transaction.query("SELECT id FROM work_requests WHERE source_task_id=$1 LIMIT 1", [task.id])).rows.length > 0;
    return request.kind === "PROBLEM_REPORT" && !request.sourceTaskId && !task.fulfillmentApprovalId && !linked && request.locationId === task.locationId;
  }

  private async assertFollowUpAuthority(task: TaskDto, principal: AuthPrincipal, transaction: DatabaseTransaction,
    childDivisionId?: string): Promise<AuthPrincipal> {
    const actor = (await transaction.query<{ active: boolean; roles: AuthPrincipal["roles"]; location_ids: string[] }>(
      "SELECT active,roles,location_ids FROM users WHERE id=$1", [principal.userId])).rows[0];
    if (!actor?.active) throw new ForbiddenException({ error: "follow_up_forbidden" });
    const canonicalPrincipal = { ...principal, roles: actor.roles, locationIds: actor.location_ids };
    // Both supplied session access and current canonical access must allow this Location.
    await this.taskWriteScopes.assertCanWrite(principal, task, transaction);
    await this.taskWriteScopes.assertCanWrite(canonicalPrincipal, task, transaction);
    if (childDivisionId) await this.taskWriteScopes.assertCanWrite(canonicalPrincipal, { ...task, responsibleDivisionId: childDivisionId }, transaction);
    if (task.assigneeId === principal.userId && !canonicalPrincipal.roles.includes("EXECUTIVE_MANAGER")) {
      throw new ForbiddenException("Responsabilul nu își poate verifica propria rezolvare.");
    }
    return canonicalPrincipal;
  }

  async taskFollowUpOptions(taskId: string, principal: AuthPrincipal): Promise<TaskFollowUpOptionsDto> {
    if (!isUuid(taskId)) throw new BadRequestException({ error: "task_id_invalid" });
    return this.repository.withReadableTaskSnapshot(taskId, principal, async (task, transaction) => {
      const unavailable: TaskFollowUpOptionsDto = { canCreateFollowUp: false, responsibleDivisions: [] };
      if (!transaction) return unavailable;
      let canonicalPrincipal: AuthPrincipal;
      try { canonicalPrincipal = await this.assertFollowUpAuthority(task, principal, transaction); }
      catch (error) { if (error instanceof ForbiddenException) return unavailable; throw error; }
      const request = await this.repository.findById(task.sourceRequestId, transaction);
      if (!request || !this.isCurrentFollowUpPredecessor(task, request) || !(await this.supportsTaskFollowUp(task, request, transaction))
        || (await this.repository.listTaskFollowUps(task.id, transaction)).length) return unavailable;
      const catalog = this.getResponsibleDivisionRepository();
      if (!(await catalog.findLocationById(task.locationId, transaction))?.active) return unavailable;
      const responsibleDivisions: TaskAssignmentDivisionOptionDto[] = [];
      for (const division of await catalog.listSelectableDivisions(task.locationId, transaction)) {
        try {
          await this.taskWriteScopes.assertCanWrite(canonicalPrincipal, { ...task, responsibleDivisionId: division.divisionId }, transaction);
          responsibleDivisions.push(division);
        } catch (error) { if (!(error instanceof ForbiddenException)) throw error; }
      }
      responsibleDivisions.sort((a, b) => a.name.localeCompare(b.name, "ro") || a.divisionId.localeCompare(b.divisionId));
      return { canCreateFollowUp: responsibleDivisions.length > 0, responsibleDivisions };
    });
  }

  async clarifyBlockedTask(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskManagerClarificationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }
    const input: TaskManagerClarificationInput = parsed.data;
    if (input.action === "REASSIGN" && input.dueAt) this.assertFutureDueAt(input.dueAt);
    const assignee = input.action === "REASSIGN" && input.assigneeId
      ? await this.identity.findDirectoryUser(input.assigneeId)
      : undefined;
    if (input.action === "REASSIGN" && !assignee) {
      throw new BadRequestException("Responsabilul nu există.");
    }
    const dueAt = input.dueAt ? new Date(input.dueAt).toISOString() : undefined;
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({
        action: input.action,
        assigneeId: input.assigneeId ?? null,
        clarification: input.clarification,
        dueAt: dueAt ?? null,
        expectedTaskUpdatedAt: input.expectedTaskUpdatedAt,
      }))
      .digest("hex");

    let result;
    try {
      result = await this.repository.clarifyBlockedTask({
        action: input.action,
        actorId: principal.userId,
        assigneeId: assignee?.id,
        assigneeName: assignee?.displayName,
        authorizeTaskWrite: (current, transaction) =>
          this.taskWriteScopes.assertCanWrite(principal, current, transaction),
        dueAt,
        eventId: randomUUID(),
        expectedTaskUpdatedAt: input.expectedTaskUpdatedAt,
        idempotencyKey: input.idempotencyKey,
        instructionText: input.clarification,
        payloadFingerprint: fingerprint,
        taskId,
        validateEligibility: async (current, transaction) => {
          if (!assignee) throw new TaskReassignmentAssigneeError();
          if (!current.responsibleDivisionId) {
            throw new ConflictException({
              error: "task_responsible_division_required",
              message: "Selectează divizia responsabilă a taskului înainte de reatribuire.",
            });
          }
          await this.validateResponsibleDivision(current.locationId, current.responsibleDivisionId, transaction);
          if (!transaction) await this.getAssignableUser(assignee.id, current.locationId);
          if (!(await this.getAssignmentEligibilityRepository().hasActiveMembership(
            assignee.id,
            current.locationId,
            current.responsibleDivisionId,
            transaction,
          ))) throw this.assigneeNotEligibleForDivision();
        },
      });
    } catch (error) {
      if (error instanceof TaskClarificationIdempotencyConflictError) {
        throw new ConflictException({ error: "idempotency_conflict" });
      }
      if (error instanceof TaskResumePlanLockedError) {
        throw new ConflictException({ error: "resume_plan_locked" });
      }
      if (error instanceof TaskReassignmentAssigneeError) {
        throw new BadRequestException("Responsabilul nu este activ sau nu aparține locației.");
      }
      if (error instanceof TaskReassignmentConflictError) {
        throw new ConflictException({
          error: "task_state_changed",
          message: "Taskul nu mai este blocat în versiunea curentă. Reîncarcă și încearcă din nou.",
        });
      }
      throw error;
    }

    if (!result.replayed && !this.repository.persistent) {
      const eventId = randomUUID();
      await this.operationalEvents?.append({
        actorId: principal.userId,
        createdAt: result.task.updatedAt,
        eventType: "BLOCKED_CLARIFICATION",
        followUpTaskId: null,
        id: eventId,
        idempotencyKey: input.idempotencyKey,
        instructionText: input.clarification,
        payloadFingerprint: fingerprint,
        taskId: result.task.id,
      });
      await this.audit.record({
        action: input.action === "CONTINUE" ? "task.blocked_clarification_continued" : "task.blocked_clarification_reassigned",
        actorId: principal.userId,
        metadata: { operationalEventId: eventId, clarification: input.clarification,
          ...(input.action === "REASSIGN" ? { newAssigneeName: result.task.assigneeName } : {}) },
        resourceId: result.task.id,
        resourceType: "task",
      });
      await this.outbox.append({
        aggregateId: result.task.id,
        payload: input.action === "REASSIGN"
          ? { newAssigneeId: result.task.assigneeId, taskUpdatedAt: result.task.updatedAt }
          : { assigneeId: result.task.assigneeId, taskUpdatedAt: result.task.updatedAt },
        type: input.action === "REASSIGN" ? "task.reassigned" : "task.blocked_clarification",
      });
    }
    return result.task;
  }

  async listTaskOperationalHistory(
    taskId: string,
    principal: AuthPrincipal,
  ): Promise<TaskOperationalHistoryEntryDto[]> {
    const task = await this.repository.findTaskById(taskId);
    if (!task || !(await this.repository.canReadTask(principal, task))) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
    const events = await this.operationalEvents?.listForTask(taskId) ?? [];
    const auditByEventId = new Map(
      (await this.audit.list(taskId))
        .filter((entry) => entry.resourceType === "task" && entry.resourceId === taskId)
        .map((entry) => [typeof entry.metadata?.operationalEventId === "string" ? entry.metadata.operationalEventId : "", entry]),
    );
    return Promise.all(events.filter((event) => event.eventType === "BLOCKED_CLARIFICATION" || event.eventType === "RESOLUTION_CORRECTION").map(async (event) => {
      const audit = auditByEventId.get(event.id);
      const actor = await this.identity.findDirectoryUser(event.actorId);
      return {
        action: event.eventType === "RESOLUTION_CORRECTION" ? "RESOLUTION_CORRECTION" as const
          : audit?.action === "task.blocked_clarification_reassigned" ? "REASSIGN" as const : "CONTINUE" as const,
        actorName: actor?.displayName ?? "Manager",
        createdAt: event.createdAt,
        instructionText: event.instructionText,
        ...(typeof audit?.metadata?.newAssigneeName === "string"
          ? { reassignedToName: audit.metadata.newAssigneeName } : {}),
      };
    }));
  }

  async adminCloseTask(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskAdminClosureSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException("Taskul nu a fost găsit.");
    this.authorization.assertCanApproveAssignment(principal, task.locationId);
    if (!["ASSIGNED", "BLOCKED"].includes(task.status)) {
      throw new ConflictException("Numai un task nepreluat sau blocat poate fi închis administrativ.");
    }
    const request = await this.repository.findById(task.sourceRequestId);
    if (!request) throw new NotFoundException("Problema sursă nu a fost găsită.");

    const input: TaskAdminClosureInput = parsed.data;
    let saved: TaskDto;
    try {
      saved = await this.repository.adminCloseTask({
        authorizeTaskWrite: (current, transaction) => this.taskWriteScopes.assertCanWrite(principal, current, transaction),
        actorId: principal.userId,
        closureReason: input.closureReason,
        expectedTaskUpdatedAt: task.updatedAt,
        taskId: task.id,
      });
    } catch (error) {
      if (error instanceof TaskAdminClosureConflictError) {
        throw new ConflictException(
          "Taskul a fost modificat între timp. Reîncarcă și încearcă din nou.",
        );
      }
      throw error;
    }

    if (this.repository.persistent) return saved;
    const now = saved.updatedAt;

    await this.repository.update({
      ...request,
      administrativeClosureReason: input.closureReason,
      administrativelyClosedById: principal.userId,
      closedAt: now,
      status: "CLOSED",
      updatedAt: now,
      verifiedById: principal.userId,
    });
    await this.audit.record({
      action: "task.admin_closed",
      actorId: principal.userId,
      metadata: {
        assigneeId: task.assigneeId,
        assigneeName: task.assigneeName,
        blockReason: task.blockReason,
        closedAt: now,
        closedById: principal.userId,
        closureReason: input.closureReason,
        dueAt: task.dueAt,
        previousStatus: task.status,
        sourceRequestId: task.sourceRequestId,
        taskId: task.id,
      },
      resourceId: task.id,
      resourceType: "task",
    });
    await this.repository.saveManagerNotification({
      assigneeName: task.assigneeName,
      createdAt: now,
      id: randomUUID(),
      locationId: task.locationId,
      message: `Task închis administrativ: ${input.closureReason}`,
      readAtByUserId: { [principal.userId]: now },
      requestCode: request.code,
      requestId: request.id,
      taskCode: task.code,
      taskId: task.id,
      title: task.title,
      type: "TASK_ADMIN_CLOSED",
    });
    await this.outbox.append({
      aggregateId: task.id,
      payload: {
        closedById: principal.userId,
        closedAt: saved.closedAt,
        closureReason: input.closureReason,
        assigneeId: saved.assigneeId,
        requestId: request.id,
        taskCode: task.code,
        taskUpdatedAt: saved.updatedAt,
      },
      type: "task.admin_closed",
    });
    return saved;
  }

  async correctInConversation(taskId: string, raw: unknown, principal: AuthPrincipal): Promise<TaskDto> {
    if (!this.conversation?.enabled || !isUUID(taskId)) throw new NotFoundException();
    const input = conversationCorrectionSchema.safeParse(raw);
    if (!input.success) throw new BadRequestException("Instrucțiunea sau identificarea rezolvării este invalidă.");
    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException();
    return this.verifyTaskResolutionAtomically(task, { action: "REOPEN", expectedTaskUpdatedAt: input.data.expectedTaskUpdatedAt,
      idempotencyKey: input.data.idempotencyKey }, principal, false, input.data);
  }

  async verifyTaskResolution(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskVerificationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException("Taskul nu a fost găsit.");
    if (!this.authorization.canReceiveTaskNotifications(principal, task.locationId)) {
      throw new ForbiddenException("Nu poți verifica acest task.");
    }
    const decision: TaskVerificationInput = parsed.data;
    const selfVerification = task.assigneeId === principal.userId;
    const executiveSelfClose =
      selfVerification &&
      principal.roles.includes("EXECUTIVE_MANAGER") &&
      task.status === "RESOLVED" &&
      decision.action === "CONFIRM_CLOSE";
    if (selfVerification && !executiveSelfClose) {
      throw new ForbiddenException("Responsabilul nu își poate verifica propria rezolvare.");
    }
    if (decision.action === "REOPEN" && this.repository.persistent) {
      return this.verifyTaskResolutionAtomically(task, decision, principal, selfVerification);
    }
    if (decision.action === "REOPEN" && await this.replayResolutionCorrection(task, decision, principal)) return task;
    if (task.status !== "RESOLVED" || task.managerDecision === "CLOSED") {
      throw new ConflictException("Rezolvarea nu mai așteaptă verificarea managerului.");
    }
    if (decision.expectedTaskUpdatedAt && !sameInstant(task.updatedAt, decision.expectedTaskUpdatedAt)) {
      throw new ConflictException("Rezolvarea a fost deja verificată de alt manager.");
    }
    if (this.repository.persistent) {
      return this.verifyTaskResolutionAtomically(task, decision, principal, selfVerification);
    }

    const request = await this.repository.findById(task.sourceRequestId);
    if (!request) throw new NotFoundException("Problema sursă nu a fost găsită.");
    const now = new Date().toISOString();
    const reopened = decision.action === "REOPEN";
    let savedTask: TaskDto;
    try {
      savedTask = await this.repository.updateTaskAfterResolution(
        reopened
          ? {
              ...task,
              managerDecision: "REOPENED",
              reopenedAt: now,
              reopenReason: decision.reason,
              seenAt: undefined,
              status: "IN_PROGRESS",
              updatedAt: now,
              verifiedAt: undefined,
              verifiedById: principal.userId,
            }
          : {
              ...task,
              managerDecision: "CLOSED",
              updatedAt: now,
              verificationNote: decision.reason,
              verifiedAt: now,
              verifiedById: principal.userId,
            },
      );
    } catch (error) {
      if (error instanceof TaskVerificationConflictError) {
        throw new ConflictException("Rezolvarea a fost deja verificată de alt manager.");
      }
      throw error;
    }

    await this.repository.update(
      reopened
        ? {
            ...request,
            reopenedAt: now,
            reopenReason: decision.reason,
            status: "REOPENED",
            updatedAt: now,
            verifiedById: principal.userId,
          }
        : {
            ...request,
            closedAt: now,
            status: "CLOSED",
            updatedAt: now,
            verifiedById: principal.userId,
          },
    );
    await this.markTaskResolutionNotificationsRead(task.id, principal.userId, now);

    const eventType = reopened ? "task.reopened" : "task.closed";
    if (reopened) await this.appendResolutionCorrection(savedTask, decision, principal);
    await this.audit.record({
      action: eventType,
      actorId: principal.userId,
      metadata: {
        assigneeId: task.assigneeId,
        reason: decision.reason,
        result: reopened ? "REOPENED" : "CLOSED",
        selfVerified: selfVerification,
        taskId: task.id,
        verifierId: principal.userId,
      },
      resourceId: task.id,
      resourceType: "task",
    });
    await this.outbox.append({
      aggregateId: task.id,
      payload: {
        assigneeId: savedTask.assigneeId,
        reason: decision.reason,
        reopenedAt: reopened ? savedTask.reopenedAt : undefined,
        requestId: request.id,
        taskCode: task.code,
        taskUpdatedAt: savedTask.updatedAt,
        verifiedAt: reopened ? undefined : savedTask.verifiedAt,
      },
      type: eventType,
    });
    return savedTask;
  }

  async assignDirectly(
    id: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    const parsed = directAssignmentSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const request = await this.getRequestForAssignment(id);
    if (this.repository.persistent) {
      return this.assignProblemAtomically(request, { ...parsed.data, action: "DIRECT" }, principal);
    }
    await this.assertManageIndependent(request, principal);
    this.assertProblemCanBeAssigned(request);
    this.assertFutureDueAt(parsed.data.dueAt);
    const { assignee, responsibleDivision } = await this.resolveAssignmentSelection(
      parsed.data.assigneeId,
      request.locationId,
      parsed.data.responsibleDivisionId,
    );

    if (request.assignmentProposal?.status === "PENDING") {
      request.assignmentProposal = {
        ...request.assignmentProposal,
        decidedAt: new Date().toISOString(),
        decidedById: principal.userId,
        finalAssigneeId: assignee.id,
        finalAssigneeName: assignee.displayName,
        status:
          request.assignmentProposal.proposedAssigneeId === assignee.id
            ? "APPROVED"
            : "APPROVED_WITH_CHANGE",
      };
    }

    return this.createAssignedTask(
      request,
      assignee,
      principal.userId,
      parsed.data.dueAt,
      responsibleDivision,
    );
  }

  async decideAssignment(
    id: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    const parsed = assignmentDecisionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const request = await this.getRequestForAssignment(id);
    if (this.repository.persistent) return this.assignProblemAtomically(request, parsed.data, principal);
    await this.assertManageIndependent(request, principal);
    this.assertProblemCanBeAssigned(request);
    const proposal = request.assignmentProposal;
    if (proposal?.status !== "PENDING") {
      throw new ConflictException("Propunerea nu mai este în așteptarea unei decizii.");
    }

    const decision: AssignmentDecisionInput = parsed.data;
    const decidedAt = new Date().toISOString();
    if (decision.action === "REJECT") {
      request.assignmentProposal = {
        ...proposal,
        decidedAt,
        decidedById: principal.userId,
        decisionReason: decision.reason,
        status: "REJECTED",
      };
      request.status = "AWAITING_TRIAGE";
      request.updatedAt = decidedAt;
      const saved = await this.repository.update(request);
      await this.audit.record({
        action: "assignment.rejected",
        actorId: principal.userId,
        metadata: { reason: decision.reason },
        resourceId: saved.id,
        resourceType: "work_request",
      });
      await this.outbox.append({
        aggregateId: saved.id,
        payload: { reason: decision.reason },
        type: "assignment.rejected",
      });
      return saved;
    }

    this.assertFutureDueAt(decision.dueAt);

    const selectedAssigneeId =
      decision.action === "CHANGE" ? decision.assigneeId : proposal.proposedAssigneeId;
    if (!selectedAssigneeId) {
      throw new BadRequestException("Responsabilul este obligatoriu.");
    }
    const { assignee, responsibleDivision } = await this.resolveAssignmentSelection(
      selectedAssigneeId,
      request.locationId,
      decision.responsibleDivisionId,
    );
    request.assignmentProposal = {
      ...proposal,
      decidedAt,
      decidedById: principal.userId,
      decisionReason: decision.reason,
      finalAssigneeId: assignee.id,
      finalAssigneeName: assignee.displayName,
      status: decision.action === "CHANGE" ? "APPROVED_WITH_CHANGE" : "APPROVED",
    };

    return this.createAssignedTask(
      request,
      assignee,
      principal.userId,
      decision.dueAt,
      responsibleDivision,
    );
  }

  private assertProblemCanBeAssigned(request: WorkRequestDto): void {
    if (request.kind !== "PROBLEM_REPORT") {
      throw new BadRequestException("Numai problemele pot fi atribuite prin acest flux.");
    }
    if (request.assignedTaskId) {
      throw new ConflictException("Problema are deja un task atribuit.");
    }
  }

  private async createManagerNotification(
    task: TaskDto,
    request: WorkRequestDto,
    transition: TaskTransitionInput,
    createdAt: string,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    const blocked = transition.action === "BLOCK";
    await this.repository.saveManagerNotification({
      assigneeName: task.assigneeName,
      createdAt,
      id: randomUUID(),
      locationId: task.locationId,
      message: blocked
        ? `${task.assigneeName} a raportat un blocaj: ${transition.note}`
        : `${task.assigneeName} a raportat rezolvarea: ${transition.note}`,
      readAtByUserId: {},
      requestCode: request.code,
      requestId: request.id,
      taskCode: task.code,
      taskId: task.id,
      title: task.title,
      type: blocked ? "TASK_BLOCKED" : "TASK_RESOLVED",
    }, transaction);
  }

  private toManagerNotificationDto(
    notification: ManagerNotificationRecord,
    userId: string,
    task: TaskDto | undefined,
  ): ManagerNotificationDto {
    const readAt = notification.readAtByUserId[userId];
    const administrativeClosePerformedByCurrentUser =
      notification.type === "TASK_ADMIN_CLOSED" && task?.closedById === userId;
    const obsoleteResolution =
      notification.type === "TASK_RESOLVED" &&
      !(task?.status === "RESOLVED" && !task.managerDecision);
    const resumePlan =
      notification.type === "TASK_RESUMED" && task
        ? this.toTaskResumePlan(task, notification, false)
        : undefined;
    return {
      assigneeId: task?.assigneeId,
      taskUpdatedAt: task?.updatedAt,
      assigneeName: notification.assigneeName,
      blockedReviewAt: task?.status === "BLOCKED" ? task.blockedReviewAt : null,
      createdAt: notification.createdAt,
      dueAt: notification.dueAt,
      id: notification.id,
      locationId: notification.locationId,
      message: notification.message,
      read: Boolean(readAt) || administrativeClosePerformedByCurrentUser || obsoleteResolution,
      readAt,
      requestCode: notification.requestCode,
      requestId: notification.requestId,
      resumePlanDecision: notification.resumePlanDecision,
      resumePlanSnapshot: notification.resumePlanSnapshot,
      resumePlanState: resumePlan?.state,
      taskCode: notification.taskCode,
      taskId: notification.taskId,
      taskManagerDecision: task?.managerDecision,
      taskStatus: task?.status,
      title: notification.title,
      type: notification.type,
      resumedById: notification.resumedById,
      resumedByName: notification.resumedByName,
    };
  }

  async scheduleTaskBlockageReview(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskBlockageReviewSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }
    const input: TaskBlockageReviewInput = parsed.data;
    const task = await this.repository.findTaskById(taskId);
    if (!task) throw new NotFoundException("Taskul nu a fost găsit.");
    this.authorization.assertCanApproveAssignment(principal, task.locationId);
    if (task.status !== "BLOCKED" || !task.blockedAt) {
      throw new ConflictException({
        error: "blockage_review_conflict",
        message: "Blocajul s-a schimbat între timp. Reîncarcă și încearcă din nou.",
      });
    }
    try {
      const result = await this.repository.scheduleBlockageReview({
        authorizeTaskWrite: (current, transaction) => this.taskWriteScopes.assertCanWrite(principal, current, transaction),
        actorId: principal.userId,
        actorName: principal.displayName,
        expectedBlockedAt: new Date(input.expectedBlockedAt).toISOString(),
        expectedBlockedReviewAt: input.expectedBlockedReviewAt
          ? new Date(input.expectedBlockedReviewAt).toISOString()
          : null,
        expectedTaskUpdatedAt: new Date(input.expectedTaskUpdatedAt).toISOString(),
        note: input.note,
        reviewAt: new Date(input.reviewAt).toISOString(),
        taskId,
      });
      if (!this.repository.persistent) {
        await this.audit.record({
          action: result.auditEvent.action,
          actorId: result.auditEvent.actorId,
          metadata: result.auditEvent.metadata,
          resourceId: result.auditEvent.resourceId,
          resourceType: result.auditEvent.resourceType,
        });
        await this.outbox.append({
          aggregateId: result.outboxEvent.aggregateId,
          payload: result.outboxEvent.payload,
          type: result.outboxEvent.type,
        });
      }
      return result.task;
    } catch (error) {
      if (error instanceof TaskBlockageReviewDeadlineError) {
        throw new BadRequestException("Data reverificării trebuie să fie în viitor.");
      }
      if (error instanceof TaskBlockageReviewConflictError) {
        throw new ConflictException({
          error: "blockage_review_conflict",
          message: "Blocajul s-a schimbat între timp. Reîncarcă și încearcă din nou.",
        });
      }
      throw error;
    }
  }

  private toTaskResumePlan(
    task: TaskDto,
    notification: ManagerNotificationRecord | undefined,
    authorizedToDecide: boolean,
  ): TaskResumePlanDto {
    if (!notification) return { canDecide: false, state: "NONE" };
    const storedSnapshot = notification.resumePlanSnapshot;
    if (
      notification.type !== "TASK_RESUMED" ||
      !storedSnapshot ||
      !isUuid(storedSnapshot.assigneeId) ||
      typeof storedSnapshot.taskUpdatedAt !== "string" ||
      !notification.dueAt ||
      !Number.isFinite(Date.parse(notification.createdAt)) ||
      !Number.isFinite(Date.parse(notification.dueAt)) ||
      !Number.isFinite(Date.parse(storedSnapshot.taskUpdatedAt))
    ) {
      return {
        canDecide: false,
        resumeNotificationId: notification.id,
        state: "SUPERSEDED",
      };
    }
    const snapshot = {
      assigneeId: storedSnapshot.assigneeId,
      assigneeName: notification.assigneeName,
      dueAt: new Date(notification.dueAt).toISOString(),
      resumedAt: new Date(notification.createdAt).toISOString(),
      taskUpdatedAt: new Date(storedSnapshot.taskUpdatedAt).toISOString(),
    };
    const decision = isResumePlanDecision(notification.resumePlanDecision)
      ? notification.resumePlanDecision
      : undefined;
    if (notification.resumePlanDecision && !decision) {
      return {
        canDecide: false,
        resumeNotificationId: notification.id,
        snapshot,
        state: "SUPERSEDED",
      };
    }
    if (decision) {
      const expectedStatus =
        decision.resultingAssigneeId === snapshot.assigneeId ? "IN_PROGRESS" : "ASSIGNED";
      const current =
        task.status === expectedStatus &&
        task.assigneeId === decision.resultingAssigneeId &&
        sameInstant(task.dueAt, decision.resultingDueAt) &&
        sameInstant(task.updatedAt, decision.resultingTaskUpdatedAt);
      return {
        canDecide: false,
        decision,
        resumeNotificationId: notification.id,
        snapshot,
        state: current ? decision.status : "SUPERSEDED",
      };
    }
    const awaiting =
      task.status === "IN_PROGRESS" &&
      task.assigneeId === snapshot.assigneeId &&
      sameInstant(task.dueAt, snapshot.dueAt) &&
      sameInstant(task.updatedAt, snapshot.taskUpdatedAt);
    return {
      canDecide: awaiting && authorizedToDecide,
      resumeNotificationId: notification.id,
      snapshot,
      state: awaiting ? "AWAITING" : "SUPERSEDED",
    };
  }

  private async resumeTask(
    task: TaskDto,
    transition: TaskTransitionInput,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    this.assertTaskStatus(task, ["BLOCKED"], "Numai un task blocat poate fi reluat.");
    this.assertFutureDueAt(transition.dueAt);
    const request = await this.repository.findById(task.sourceRequestId);
    if (!request) throw new NotFoundException("Problema sursă nu a fost găsită.");

    const resumedAt = timestampAfter(task.updatedAt);
    const newDueAt = new Date(transition.dueAt).toISOString();
    const resumed: TaskDto = {
      ...task,
      blockedReviewAt: null,
      dueAt: newDueAt,
      seenAt: task.seenAt ?? resumedAt,
      status: "IN_PROGRESS",
      updatedAt: resumedAt,
    };
    const updatedRequest: WorkRequestDto = {
      ...request,
      status: "IN_PROGRESS",
      updatedAt: resumedAt,
    };
    const auditEvent = {
      action: "task.resume",
      actorId: principal.userId,
      id: randomUUID(),
      metadata: {
        blockageStartedAt: task.blockedAt ?? null,
        newDueAt,
        newStatus: "IN_PROGRESS",
        previousDueAt: task.dueAt ?? null,
        previousStatus: "BLOCKED",
        resumedAt,
        sourceRequestId: task.sourceRequestId,
      },
      occurredAt: resumedAt,
      resourceId: task.id,
      resourceType: "task",
    } as const;
    const notification: ManagerNotificationRecord = {
      assigneeName: task.assigneeName,
      createdAt: resumedAt,
      dueAt: newDueAt,
      id: randomUUID(),
      locationId: task.locationId,
      message: `${principal.displayName} a reluat lucrul.`,
      readAtByUserId: {},
      requestCode: request.code,
      requestId: request.id,
      resumePlanSnapshot: {
        assigneeId: task.assigneeId,
        taskUpdatedAt: resumedAt,
      },
      resumedById: principal.userId,
      resumedByName: principal.displayName,
      taskCode: task.code,
      taskId: task.id,
      title: task.title,
      type: "TASK_RESUMED",
    };
    const outboxEvent = {
      aggregateId: task.id,
      id: randomUUID(),
      occurredAt: resumedAt,
      payload: {
        assigneeId: task.assigneeId,
        dueAt: newDueAt,
        requestId: request.id,
        resumedAt,
        resumedById: principal.userId,
        taskCode: task.code,
        taskUpdatedAt: resumedAt,
      },
      type: "task.resume",
    };

    let saved: TaskDto;
    try {
      saved = await this.repository.resumeTask({
        auditEvent,
        expectedRequestUpdatedAt: request.updatedAt,
        expectedTaskUpdatedAt: task.updatedAt,
        notification,
        outboxEvent,
        request: updatedRequest,
        task: resumed,
      });
    } catch (error) {
      if (error instanceof TaskResumeConflictError) {
        throw new ConflictException(
          "Taskul nu mai poate fi reluat în starea curentă. Reîncarcă și încearcă din nou.",
        );
      }
      throw error;
    }

    if (!this.repository.persistent) {
      await this.audit.record({
        action: auditEvent.action,
        actorId: auditEvent.actorId,
        metadata: auditEvent.metadata,
        resourceId: auditEvent.resourceId,
        resourceType: auditEvent.resourceType,
      });
      await this.outbox.append({
        aggregateId: outboxEvent.aggregateId,
        payload: outboxEvent.payload,
        type: outboxEvent.type,
      });
    }
    return saved;
  }

  private async blockTask(
    task: TaskDto,
    transition: TaskTransitionInput,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    // This entry point is manual executor reporting; automatic deadline handling is separate.
    const actor = await this.identity.findDirectoryUser(principal.userId);
    if (!actor || actor.id !== task.assigneeId ||
      !principal.locationIds.includes(task.locationId) || !actor.locationIds.includes(task.locationId)) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
    if (task.fulfillmentApprovalId && !task.acknowledgedAt) {
      throw new ConflictException("Confirmă preluarea taskului înainte de a raporta un blocaj.");
    }
    const overdue = isTaskOverdue(task);
    this.assertTaskStatus(
      task,
      overdue ? ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"] : ["ACKNOWLEDGED", "IN_PROGRESS"],
      "Taskul nu poate fi blocat în starea curentă.",
    );
    if (!transition.note) throw new BadRequestException("Motivul blocajului este obligatoriu.");
    try {
      const result = await this.repository.blockTask({
        actorId: principal.userId,
        expectedTaskUpdatedAt: task.updatedAt,
        initialReviewHours: this.blockageConfig?.initialReviewHours ?? 2,
        note: transition.note,
        taskId: task.id,
      }, this.identity);
      if (!this.repository.persistent) {
        await this.audit.record({
          action: result.auditEvent.action,
          actorId: result.auditEvent.actorId,
          metadata: result.auditEvent.metadata,
          resourceId: result.auditEvent.resourceId,
          resourceType: result.auditEvent.resourceType,
        });
        await this.outbox.append({
          aggregateId: result.outboxEvent.aggregateId,
          payload: result.outboxEvent.payload,
          type: result.outboxEvent.type,
        });
      }
      return result.task;
    } catch (error) {
      if (error instanceof TaskVerificationConflictError) {
        throw new ConflictException("Taskul a fost modificat între timp. Reîncarcă și încearcă din nou.");
      }
      throw error;
    }
  }

  private async resolveTaskAtomically(
    expected: TaskDto,
    transition: TaskTransitionInput,
    principal: AuthPrincipal,
  ): Promise<TaskDto> {
    try {
      return await this.repository.withTaskForUpdate(expected.id, async (current, transaction) => {
        if (
          !current ||
          !transaction ||
          current.assigneeId !== principal.userId ||
          current.status !== expected.status ||
          current.updatedAt !== expected.updatedAt
        ) {
          throw new TaskStateConflictError();
        }
        await this.repository.assertCurrentAssigneeLocationAccess(current, transaction);
        if (isTaskOverdue(current)) {
          throw new ConflictException(
            "Termenul taskului este depășit. Raportează obligatoriu motivul blocajului.",
          );
        }

        const now = timestampAfter(current.updatedAt);
        const updated = this.applyTaskTransition(current, transition, now, false);
        const saved = await this.repository.updateTask(
          updated,
          { status: current.status, updatedAt: current.updatedAt },
          transaction,
        );
        const request = await this.repository.findById(current.sourceRequestId, transaction, true);
        if (!request) throw new TaskStateConflictError();
        await this.repository.update({ ...request, status: "RESOLVED", updatedAt: now }, transaction);
        await this.createManagerNotification(saved, request, transition, now, transaction);
        await this.audit.record({
          action: "task.resolve",
          actorId: principal.userId,
          metadata: { note: transition.note, status: saved.status },
          resourceId: saved.id,
          resourceType: "task",
        }, transaction);
        await this.outbox.append({
          aggregateId: saved.id,
          payload: {
            assigneeId: saved.assigneeId,
            resolvedAt: saved.resolvedAt,
            status: saved.status,
            taskCode: saved.code,
            taskUpdatedAt: saved.updatedAt,
          },
          type: "task.resolve",
        }, transaction);
        return saved;
      });
    } catch (error) {
      if (error instanceof TaskStateConflictError) {
        throw new ConflictException({
          error: "task_state_changed",
          message: "Taskul a fost modificat între timp. Reîncarcă și încearcă din nou.",
        });
      }
      throw error;
    }
  }

  private async verifyTaskResolutionAtomically(
    expected: TaskDto,
    decision: TaskVerificationInput,
    principal: AuthPrincipal,
    selfVerification: boolean,
    correction?: ConversationCorrectionInput,
  ): Promise<TaskDto> {
    try {
      return await this.repository.withTaskForUpdate(expected.id, async (current, transaction) => {
        let link: { conversationMessageId: string; conversationMode: "new" | "reuse" } | undefined;
        let fingerprint: string | undefined;
        let instructionAt: string | undefined;
        let participants: Awaited<ReturnType<TaskConversationService["lockParticipants"]>> = [];
        if (correction && current && transaction) {
          participants = await this.conversation!.lockParticipants(current, principal, transaction);
          if (!participants.some(person => person.id === principal.userId)) throw new NotFoundException();
          if (current.assigneeId === principal.userId || !this.authorization.canReceiveTaskNotifications(principal,current.locationId)) {
            throw new ForbiddenException("Nu poți solicita corectarea acestei rezolvări.");
          }
          fingerprint = createHash("sha256").update(JSON.stringify(["conversation-correction-v1",correction.assigneeId,
            new Date(correction.resolvedAt).toISOString(),new Date(correction.expectedTaskUpdatedAt).toISOString(),correction.instruction])).digest("hex");
          const prior = await this.operationalEvents.findByIdempotency(principal.userId,current.id,"RESOLUTION_CORRECTION",correction.idempotencyKey,transaction);
          if (prior) {
            if (prior.payloadFingerprint !== fingerprint) throw new ConflictException({error:"idempotency_conflict"});
            if (current.managerDecision !== "REOPENED" || !sameInstant(current.reopenedAt,prior.createdAt)) throw new TaskVerificationConflictError();
            return current;
          }
          if (current.assigneeId !== correction.assigneeId || !sameInstant(current.resolvedAt,correction.resolvedAt)) throw new TaskVerificationConflictError();
        }
        if (!correction && current && transaction && decision.action === "REOPEN") {
          // Keep the existing review authority, not Slice B's narrower write policy.
          if (!this.authorization.canReceiveTaskNotifications(principal, current.locationId) || current.assigneeId === principal.userId) {
            throw new ForbiddenException("Nu poți verifica acest task.");
          }
          if (await this.replayResolutionCorrection(current, decision, principal, transaction)) return current;
        }
        if (
          !current ||
          !transaction ||
          current.status !== "RESOLVED" ||
          current.managerDecision ||
          current.updatedAt !== expected.updatedAt ||
          (decision.expectedTaskUpdatedAt && !sameInstant(current.updatedAt, decision.expectedTaskUpdatedAt))
        ) {
          throw new TaskVerificationConflictError();
        }
        const request = await this.repository.findById(current.sourceRequestId, transaction, true);
        if (!request) throw new TaskVerificationConflictError();
        if (correction) {
          if (request.assignedTaskId !== current.id || request.status !== "RESOLVED") throw new TaskVerificationConflictError();
          const instruction = correction.instruction;
          const message = instruction.mode === "reuse"
            ? (await transaction.query<{id:string; text:string; sentAt:Date}>(`SELECT id,body AS text,created_at AS "sentAt" FROM task_conversation_messages
                WHERE id=$1 AND task_id=$2 AND author_id=$3 AND body IS NOT NULL AND created_at>$4::timestamptz`,
                [instruction.messageId,current.id,principal.userId,current.resolvedAt])).rows[0]
            : await this.conversation!.insertMessage(transaction,current,participants.find(person => person.id === principal.userId)!,
                participants,randomUUID(),instruction.text,current.assigneeId,instruction.attachmentIds);
          if (!message || !message.text.trim() || message.text.length > 2000) throw new ConflictException("Mesajul nu este eligibil pentru rezolvarea curentă.");
          instructionAt = new Date(message.sentAt).toISOString();
          decision = {...decision,reason:message.text};
          link = {conversationMessageId:message.id,conversationMode:instruction.mode};
        }
        const latestUpdatedAt =
          Date.parse(request.updatedAt) > Date.parse(current.updatedAt)
            ? request.updatedAt
            : current.updatedAt;
        const now = timestampAfter(instructionAt && Date.parse(instructionAt) > Date.parse(latestUpdatedAt) ? instructionAt : latestUpdatedAt);
        const reopened = decision.action === "REOPEN";
        const savedTask = await this.repository.updateTaskAfterResolution(
          reopened
            ? {
                ...current,
                managerDecision: "REOPENED",
                reopenedAt: now,
                reopenReason: decision.reason,
                seenAt: undefined,
                status: "IN_PROGRESS",
                updatedAt: now,
                verifiedAt: undefined,
                verifiedById: principal.userId,
              }
            : {
                ...current,
                managerDecision: "CLOSED",
                updatedAt: now,
                verificationNote: decision.reason,
                verifiedAt: now,
                verifiedById: principal.userId,
              },
          transaction,
        );
        await this.repository.update(
          reopened
            ? {
                ...request,
                reopenedAt: now,
                reopenReason: decision.reason,
                status: "REOPENED",
                updatedAt: now,
                verifiedById: principal.userId,
              }
            : {
                ...request,
                closedAt: now,
                status: "CLOSED",
                updatedAt: now,
                verifiedById: principal.userId,
              },
          transaction,
        );
        await this.markTaskResolutionNotificationsRead(
          current.id,
          principal.userId,
          now,
          transaction,
        );
        const eventType = reopened ? "task.reopened" : "task.closed";
        const event = reopened ? await this.appendResolutionCorrection(savedTask, decision, principal, transaction, fingerprint) : undefined;
        await this.audit.record({
          action: eventType,
          actorId: principal.userId,
          metadata: {
            assigneeId: current.assigneeId,
            ...(link && event ? {operationalEventId:event.id, ...link} : {}),
            reason: decision.reason,
            result: reopened ? "REOPENED" : "CLOSED",
            selfVerified: selfVerification,
            taskId: current.id,
            verifierId: principal.userId,
          },
          resourceId: current.id,
          resourceType: "task",
        }, transaction);
        await this.outbox.append({
          aggregateId: current.id,
          payload: {
            assigneeId: savedTask.assigneeId,
            reason: decision.reason,
            reopenedAt: reopened ? savedTask.reopenedAt : undefined,
            requestId: request.id,
            taskCode: current.code,
            taskUpdatedAt: savedTask.updatedAt,
            verifiedAt: reopened ? undefined : savedTask.verifiedAt,
          },
          type: eventType,
        }, transaction);
        return savedTask;
      });
    } catch (error) {
      if (error instanceof TaskVerificationConflictError) {
        throw new ConflictException("Rezolvarea a fost deja verificată de alt manager.");
      }
      throw error;
    }
  }

  private correctionFingerprint(decision: TaskVerificationInput): string {
    return createHash("sha256").update(JSON.stringify({
      reason: decision.reason,
      expectedTaskUpdatedAt: decision.expectedTaskUpdatedAt
        ? new Date(decision.expectedTaskUpdatedAt).toISOString() : null,
    })).digest("hex");
  }

  private async replayResolutionCorrection(task: TaskDto, decision: TaskVerificationInput,
    principal: AuthPrincipal, transaction?: DatabaseTransaction): Promise<boolean> {
    if (!decision.idempotencyKey) return false;
    const prior = await this.operationalEvents.findByIdempotency(
      principal.userId, task.id, "RESOLUTION_CORRECTION", decision.idempotencyKey, transaction,
    );
    if (!prior) return false;
    if (prior.payloadFingerprint !== this.correctionFingerprint(decision)) {
      throw new ConflictException({ error: "idempotency_conflict" });
    }
    return true;
  }

  private async appendResolutionCorrection(task: TaskDto, decision: TaskVerificationInput,
    principal: AuthPrincipal, transaction?: DatabaseTransaction, fingerprint?: string) {
    return this.operationalEvents.append({
      id: randomUUID(), taskId: task.id, actorId: principal.userId,
      eventType: "RESOLUTION_CORRECTION", instructionText: decision.reason!,
      createdAt: task.updatedAt, followUpTaskId: null,
      idempotencyKey: decision.idempotencyKey ?? null,
      payloadFingerprint: fingerprint ?? (decision.idempotencyKey ? this.correctionFingerprint(decision) : null),
    }, transaction);
  }

  private latestManagerNotificationPerTask(
    notifications: ManagerNotificationRecord[],
  ): ManagerNotificationRecord[] {
    const latestByTaskId = new Map<string, ManagerNotificationRecord>();
    for (const notification of notifications) {
      const current = latestByTaskId.get(notification.taskId);
      if (
        !current ||
        notification.createdAt > current.createdAt ||
        (notification.createdAt === current.createdAt && notification.id > current.id)
      ) {
        latestByTaskId.set(notification.taskId, notification);
      }
    }
    return [...latestByTaskId.values()].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
  }

  private async markTaskResolutionNotificationsRead(
    taskId: string,
    userId: string,
    readAt: string,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    await this.repository.markTaskResolutionNotificationsRead(
      taskId,
      userId,
      readAt,
      transaction,
    );
  }

  private async persistTaskTransition(
    updated: TaskDto, expected: TaskDto, transaction?: DatabaseTransaction,
  ): Promise<TaskDto> {
    try {
      return await this.repository.updateTask(updated, {
        updatedAt: expected.updatedAt,
        status: expected.status,
      }, transaction);
    } catch (error) {
      if (error instanceof TaskStateConflictError) {
        throw new ConflictException({
          error: "task_state_changed",
          message: "Taskul a fost modificat între timp. Reîncarcă și încearcă din nou.",
        });
      }
      throw error;
    }
  }

  private applyTaskTransition(
    task: TaskDto,
    transition: TaskTransitionInput,
    now: string,
    overdue: boolean,
  ): TaskDto {
    const base = { ...task, seenAt: task.seenAt ?? now, updatedAt: now };
    switch (transition.action) {
      case "ACKNOWLEDGE":
        this.assertTaskStatus(task, ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"], "Taskul nu mai poate fi preluat.");
        if (task.acknowledgedAt) throw new ConflictException("Taskul a fost deja preluat.");
        // Overdue/resumed assignments still require explicit takeover. Preserve their lifecycle.
        return { ...base, acknowledgedAt: now, status: task.status === "ASSIGNED" ? "ACKNOWLEDGED" : task.status };
      case "START":
        this.assertTaskStatus(task, ["ACKNOWLEDGED"], "Taskul trebuie mai întâi preluat.");
        return { ...base, startedAt: now, status: "IN_PROGRESS" };
      case "BLOCK":
        this.assertTaskStatus(
          task,
          overdue ? ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"] : ["ACKNOWLEDGED", "IN_PROGRESS"],
          "Taskul nu poate fi blocat în starea curentă.",
        );
        return {
          ...base,
          blockedAt: now,
          blockReason: transition.note,
          status: "BLOCKED",
        };
      case "RESUME":
        this.assertTaskStatus(task, ["BLOCKED"], "Numai un task blocat poate fi reluat.");
        return { ...base, status: "IN_PROGRESS" };
      case "RESOLVE":
        if (task.fulfillmentApprovalId && !task.acknowledgedAt) {
          throw new ConflictException("Confirmă preluarea taskului înainte de a trimite spre verificare.");
        }
        this.assertTaskStatus(
          task,
          task.fulfillmentApprovalId ? ["ACKNOWLEDGED", "IN_PROGRESS"] : ["IN_PROGRESS"],
          "Numai un task aflat în lucru poate fi rezolvat.",
        );
        return {
          ...base,
          managerDecision: undefined,
          resolutionNotes: transition.note,
          resolvedAt: now,
          status: "RESOLVED",
          verificationNote: undefined,
          verifiedAt: undefined,
          verifiedById: undefined,
        };
      default:
        throw new BadRequestException("Tranziția taskului nu este validă.");
    }
  }

  private assertTaskStatus(task: TaskDto, allowed: TaskDto["status"][], message: string): void {
    if (!allowed.includes(task.status)) throw new ConflictException(message);
  }

  private async assignProblemAtomically(
    expected: WorkRequestDto,
    input: InitialAssignmentCommand,
    principal: AuthPrincipal,
    creationKey?: string,
    scopedCreation = false,
  ): Promise<WorkRequestDto> {
    return this.repository.withIndependentAssignment(expected, async (current, transaction) => {
      const proposal = current.assignmentProposal;
      if (input.action !== "DIRECT" && proposal?.status !== "PENDING")
        throw new ConflictException({ error: "request_assignment_conflict" });
      const assigneeId = input.action === "REJECT" ? undefined : input.action === "APPROVE"
        ? proposal?.proposedAssigneeId : input.assigneeId;
      const divisionId = input.action === "REJECT" ? undefined : input.responsibleDivisionId;
      await this.repository.lockIndependentAssignmentContext(transaction, principal.userId,
        current.locationId, assigneeId, divisionId);
      const allowed = scopedCreation
        ? (await this.getAssignmentEligibilityRepository()
            .problemAssignmentContext(principal.userId, current.locationId, transaction))
            ?.divisions.some(division => division.divisionId === divisionId)
        : await independentRequestAccess(transaction, principal.userId, current.id, "manage");
      if (!allowed)
        throw new ForbiddenException({ error: "request_management_forbidden" });

      if (input.action === "REJECT") {
        const updated = await this.repository.update({ ...current, status: "AWAITING_TRIAGE",
          updatedAt: new Date().toISOString(), assignmentProposal: { ...proposal!, status: "REJECTED",
            decidedAt: new Date().toISOString(), decidedById: principal.userId, decisionReason: input.reason } }, transaction);
        await this.audit.record({ action: "assignment.rejected", actorId: principal.userId,
          metadata: { reason: input.reason }, resourceId: current.id, resourceType: "work_request" }, transaction);
        await this.outbox.append({ aggregateId: current.id, payload: { reason: input.reason }, type: "assignment.rejected" }, transaction);
        return updated;
      }
      return this.applyInitialAssignment(current, input, principal, transaction, creationKey !== undefined);
    }, creationKey);
  }

  private async applyInitialAssignment(current: WorkRequestDto, input: Exclude<InitialAssignmentCommand, { action: "REJECT" }>,
    principal: AuthPrincipal, transaction: DatabaseTransaction, creatingRequest = false): Promise<WorkRequestDto> {
    const divisionId = input.responsibleDivisionId;
    if (!divisionId) throw new BadRequestException({ error: "responsible_division_required" });
    this.assertFutureDueAt(input.dueAt);
    const division = await this.validateResponsibleDivision(current.locationId, divisionId, transaction);
    const proposal = current.assignmentProposal;
    const assigneeId = input.action === "APPROVE" ? proposal?.proposedAssigneeId : input.assigneeId;
    if (!assigneeId || !(await this.getAssignmentEligibilityRepository()
      .hasActiveMembership(assigneeId, current.locationId, divisionId, transaction))) throw this.assigneeNotEligibleForDivision();
    const row = (await transaction.query<{ id: string; display_name: string }>(
      "SELECT id,display_name FROM users WHERE id=$1 AND active=true", [assigneeId])).rows[0];
    if (!row) throw this.assigneeNotEligibleForDivision();
    if (proposal?.status === "PENDING") current.assignmentProposal = { ...proposal,
      decidedAt: new Date().toISOString(), decidedById: principal.userId, decisionReason: input.reason,
      finalAssigneeId: row.id, finalAssigneeName: row.display_name,
      status: input.action === "CHANGE" || (input.action === "DIRECT" && proposal.proposedAssigneeId !== row.id)
        ? "APPROVED_WITH_CHANGE" : "APPROVED" };
    const taskId = randomUUID();
    if (creatingRequest) await this.recordRequestCreation(current, principal.userId, transaction, {
      mode: "ASSIGN_DIRECTLY", taskId,
      fingerprint: this.initialAssignmentFingerprint(row.id, input.dueAt, division.id),
    });
    return this.createAssignedTask(current, { id: row.id, displayName: row.display_name },
      principal.userId, input.dueAt, division, transaction, taskId);
  }

  private initialAssignmentFingerprint(assigneeId: string, dueAt: string, divisionId: string): string {
    return createHash("sha256")
      .update(JSON.stringify([assigneeId, new Date(dueAt).toISOString(), divisionId]))
      .digest("hex");
  }

  private async createAssignedTask(
    request: WorkRequestDto,
    assignee: Pick<DirectoryUserDto, "id" | "displayName">,
    actorId: string,
    dueAt: string,
    responsibleDivision?: ResponsibleDivisionRecord,
    transaction?: DatabaseTransaction,
    taskId = randomUUID(),
  ): Promise<WorkRequestDto> {
    this.assertProblemCanBeAssigned(request);
    const now = new Date().toISOString();
    const task: TaskDto = {
      assigneeId: assignee.id,
      assigneeName: assignee.displayName,
      blockedReviewAt: null,
      code: await this.repository.nextTaskCode(transaction),
      createdAt: now,
      description: request.description,
      dueAt: new Date(dueAt).toISOString(),
      id: taskId,
      locationId: request.locationId,
      responsibleDivisionId: responsibleDivision?.id ?? null,
      sourceRequestCode: request.code,
      sourceRequestId: request.id,
      status: "ASSIGNED",
      title: request.title,
      updatedAt: now,
    };
    await this.repository.saveTask(task, transaction, actorId);

    const saved = await this.repository.update({
      ...request,
      assignedTaskId: task.id,
      status: "ASSIGNED",
      updatedAt: now,
    }, transaction);
    await this.audit.record({
      action: "task.assigned",
      actorId,
      metadata: {
        assigneeId: assignee.id,
        assigneeName: assignee.displayName,
        dueAt: task.dueAt,
        ...(responsibleDivision
          ? {
              responsibleDivisionCode: responsibleDivision.code,
              responsibleDivisionId: responsibleDivision.id,
            }
          : {}),
        taskCode: task.code,
      },
      resourceId: task.id,
      resourceType: "task",
    }, transaction);
    await this.outbox.append({
      aggregateId: task.id,
      payload: {
        assigneeId: assignee.id,
        requestId: request.id,
        taskCode: task.code,
        taskUpdatedAt: task.updatedAt,
      },
      type: "task.assigned",
    }, transaction);
    return saved;
  }

  private async validateResponsibleDivision(
    locationId: string,
    divisionId: string,
    transaction?: DatabaseTransaction,
  ): Promise<ResponsibleDivisionRecord> {
    const repository = this.getResponsibleDivisionRepository();
    const location = await repository.findLocationById(locationId, transaction);
    if (!location) throw this.invalidResponsibleDivision("Locația nu există.");
    if (!location.active) throw this.responsibleDivisionLocationInactive();

    const division = await repository.findDivisionById(divisionId, transaction);
    if (!division) throw this.invalidResponsibleDivision("Divizia responsabilă nu există.");
    if (!division.active) {
      throw new ConflictException({
        error: "responsible_division_inactive",
        message: "Divizia responsabilă trebuie să fie activă.",
      });
    }

    const mapping = await repository.findMapping(locationId, divisionId, transaction);
    if (!mapping) {
      throw new ConflictException({
        error: "responsible_division_not_mapped_to_location",
        message: "Divizia nu este asociată locației atribuirii.",
      });
    }
    if (!mapping.active) {
      throw new ConflictException({
        error: "responsible_division_mapping_inactive",
        message: "Asocierea dintre locație și divizie trebuie să fie activă.",
      });
    }
    return division;
  }

  private getResponsibleDivisionRepository(): AdminTaskResponsibleDivisionRepository {
    if (!this.responsibleDivisions) {
      throw new Error("Repository-ul pentru divizii responsabile nu este configurat.");
    }
    return this.responsibleDivisions;
  }

  private getAssignmentEligibilityRepository(): AssignmentEligibilityRepository {
    if (!this.assignmentEligibility) {
      throw new Error("Repository-ul pentru eligibilitatea atribuirii nu este configurat.");
    }
    return this.assignmentEligibility;
  }

  private invalidResponsibleDivision(message: string): BadRequestException {
    return new BadRequestException({ error: "responsible_division_invalid", message });
  }

  private responsibleDivisionLocationInactive(): ConflictException {
    return new ConflictException({
      error: "responsible_division_location_inactive",
      message: "Locația atribuirii trebuie să fie activă.",
    });
  }

  private assertFutureDueAt(dueAt: string | undefined): asserts dueAt is string {
    if (!dueAt || !Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).getTime() <= Date.now()) {
      throw new BadRequestException("Termenul trebuie să fie o dată validă în viitor.");
    }
  }

  private async getAssignableUser(userId: string, locationId: string): Promise<DirectoryUserDto> {
    if (!(await this.identity.isAssignableToLocation(userId, locationId))) {
      throw new BadRequestException("Responsabilul nu este activ sau nu aparține locației.");
    }
    const user = await this.identity.findDirectoryUser(userId);
    if (!user) throw new BadRequestException("Responsabilul nu există.");
    return user;
  }

  private async resolveAssignmentSelection(
    userId: string,
    locationId: string,
    responsibleDivisionId?: string,
  ): Promise<{
    assignee: DirectoryUserDto;
    responsibleDivision?: ResponsibleDivisionRecord;
  }> {
    if (!responsibleDivisionId) throw new BadRequestException({ error: "responsible_division_required" });
    const responsibleDivision = await this.validateResponsibleDivision(locationId, responsibleDivisionId);
    const assignee = await this.getAssignableUser(userId, locationId);
    if (
      responsibleDivision &&
      !(await this.getAssignmentEligibilityRepository().hasActiveMembership(
        assignee.id,
        locationId,
        responsibleDivision.id,
      ))
    ) {
      throw this.assigneeNotEligibleForDivision();
    }
    return { assignee, responsibleDivision };
  }

  private assigneeNotEligibleForDivision(): ConflictException {
    return new ConflictException({
      error: "assignee_not_eligible_for_division",
      message: "Responsabilul selectat nu este eligibil pentru locația și divizia alese.",
    });
  }

  private async getRequestForAssignment(id: string): Promise<WorkRequestDto> {
    const request = await this.repository.findById(id);
    if (!request) throw new NotFoundException("Cererea nu a fost găsită.");
    return request;
  }
}
