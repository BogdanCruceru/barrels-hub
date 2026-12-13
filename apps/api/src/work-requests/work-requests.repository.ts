import { createHash, randomUUID } from "node:crypto";
import { recordAssignmentNotification } from "./task-assignment-notifications";
import { TaskAssignmentCyclesRepository } from "./task-assignment-cycles.repository";
import type {
  CreateLinkedApprovalInput,
  AuthPrincipal,
  LinkedApprovalDto,
  ManagerNotificationDto,
  ManagerNotificationSummaryDto,
  TaskSummaryDto,
  TaskDto,
  TaskFilterCatalogDto,
  TaskResumePlanDecisionDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from "@nestjs/common";
import { isUUID } from "class-validator";
import { managerNotificationTypes } from "@barrels/contracts";
import { operationalManagerRoles } from "../authorization/authorization.service";
import { readTaskFilterCatalog } from "./task-filter-options.repository";
import { IdentityService } from "../auth/identity.service";
import { TaskOperationalEventsRepository } from "./task-operational-events.repository";
import { canReadMemoryTask, readableTaskIds, TASK_MANAGEMENT_READ_SQL, TASK_READ_IDS_SQL } from "../authorization/task-read.policy";
import {
  INDEPENDENT_PROBLEM_DIVISION_SQL,
  INDEPENDENT_REQUEST_MANAGER_SQL,
  INDEPENDENT_REQUEST_SCOPE_SQL,
  type IndependentRequestAccess,
  independentRequestAccess,
  memoryRequestAccess,
  requestLocationAccess,
} from "../authorization/independent-request.policy";
import {
  approvalDecisionAuditMatch,
  readApprovalDecisionComment,
  type ApprovalDecisionComment,
  type AuditEvent,
  type OutboxEvent,
} from "../audit/audit.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { closedCohortWritersDrained } from "../reporting/report-analytics";
import { assertLinkedApprovalRetry, canDecideLinkedApproval, linkedApprovalConflict, linkedApprovalSatisfied, LINKED_APPROVAL_DECISION_SQL } from "./linked-approvals.policy";

const requestReadProjection = `CASE WHEN source_task_id IS NULL THEN (payload - 'sourceTaskId') || jsonb_build_object('id',id,'reporterId',reporter_id)
  ELSE payload || jsonb_build_object('sourceTaskId', source_task_id, 'locationId', approval_location_id,
    'reporterId', reporter_id, 'id', id) END AS payload`;

export interface OperationalReadWindow {
  locations: readonly string[];
  from?: string;
  until?: string;
  dateField?: "due";
  division?: string;
  assignee?: string;
  kind?: string;
  subject?: string;
  statuses?: readonly string[];
  dueBefore?: string;
  dueAfter?: string;
  decisionsOnly?: boolean;
}
interface AuthorizedRequestListEntry {
  request: WorkRequestDto;
  canManageIndependent: boolean;
  hasTriageDivision: boolean;
  comment?: ApprovalDecisionComment;
}

interface AuthorizedRequestListRow extends PayloadRow<WorkRequestDto> {
  can_manage_independent: boolean;
  has_triage_division: boolean;
  triage_division_name: string | null;
  decision_actor_id: string | null;
  decision_comment: unknown;
  decision_at: unknown;
}

// Task lifecycle owns only Task progress for linked approvals. Decision metadata,
// status and approval timestamps belong exclusively to the dedicated decision route.
const sourceRequestSyncSet = `payload = CASE WHEN source_task_id IS NULL THEN $2::jsonb ELSE payload END,
  updated_at = CASE WHEN source_task_id IS NULL THEN $3::timestamptz ELSE updated_at END`;

const linkedApprovalProjection = `SELECT wr.payload, wr.id, wr.source_task_id, wr.approval_location_id,
  wr.approval_authority_type, wr.blocks_completion, wr.created_at,
  wr.approval_decided_by_id, wr.approval_decided_at, wr.approval_decision_reason, wr.supersedes_approval_id,
  (SELECT successor.id FROM work_requests successor WHERE successor.supersedes_approval_id=wr.id) AS successor_id,
  jsonb_build_object('id', reporter.id, 'displayName', reporter.display_name) AS reporter,
  CASE WHEN ad.id IS NULL THEN NULL ELSE jsonb_build_object('id',ad.id,'code',ad.code,'name',ad.name) END AS approval_division,
  CASE WHEN fd.id IS NULL THEN NULL ELSE jsonb_build_object('id',fd.id,'code',fd.code,'name',fd.name) END AS fulfillment_division,
  (SELECT jsonb_build_object('id',ft.id,'code',ft.payload->>'code','status',ft.payload->>'status',
    'managerDecision',ft.payload->>'managerDecision') FROM tasks ft
    WHERE ft.fulfillment_approval_id=wr.id AND ft.source_request_id=wr.id AND ft.location_id=wr.approval_location_id) AS fulfillment_task
  FROM work_requests wr JOIN users reporter ON reporter.id=wr.reporter_id
  LEFT JOIN divisions ad ON ad.id=wr.approval_division_id
  LEFT JOIN divisions fd ON fd.id=wr.fulfillment_division_id`;

interface LinkedApprovalRow {
  payload: WorkRequestDto; id: string; source_task_id: string; approval_location_id: string;
  approval_authority_type: LinkedApprovalDto['approvalAuthorityType']; blocks_completion: boolean; created_at: Date | string;
  approval_decided_by_id: string | null; approval_decided_at: Date | string | null; approval_decision_reason: string | null;
  supersedes_approval_id: string | null; reporter: LinkedApprovalDto['reporter'];
  successor_id: string | null;
  approval_division: LinkedApprovalDto['approvalDivision']; fulfillment_division: LinkedApprovalDto['fulfillmentDivision'];
  fulfillment_task: LinkedApprovalDto['fulfillmentTask'];
}
function linkedApprovalFromRow(row: LinkedApprovalRow): LinkedApprovalDto {
  return { id: row.id, code: row.payload.code, sourceTaskId: row.source_task_id, locationId: row.approval_location_id,
    ...(row.payload.linkedApprovalWorkflow === "EXECUTIVE_FIRST" ? { linkedApprovalWorkflow: "EXECUTIVE_FIRST" as const } : {}),
    title: row.payload.title, description: row.payload.description, requestedDecision: row.payload.requestedDecision ?? '',
    status: row.payload.status, approvalAuthorityType: row.approval_authority_type, blocksCompletion: row.blocks_completion,
    approvalDivision: row.approval_division, fulfillmentDivision: row.fulfillment_division,
    reporter: row.reporter, createdAt: new Date(row.created_at).toISOString(), decidedById: row.approval_decided_by_id,
    decidedAt: row.approval_decided_at ? new Date(row.approval_decided_at).toISOString() : null,
    decisionReason: row.approval_decision_reason, supersedesApprovalId: row.supersedes_approval_id,
    supersededByApprovalId: row.successor_id,
    fulfillmentTask: row.fulfillment_task };
}

export interface ManagerNotificationRecord extends Omit<ManagerNotificationDto, "read" | "readAt"> {
  readAtByUserId: Record<string, string>;
}

export class TaskVerificationConflictError extends Error {}
export class TaskReassignmentConflictError extends Error {}
export class TaskReassignmentAssigneeError extends Error {}
export class TaskResumePlanLockedError extends Error {}
export class TaskAdminClosureConflictError extends Error {}
export class TaskStateConflictError extends Error {}
export class TaskResumeConflictError extends Error {}
export class TaskResumePlanConflictError extends Error {}
export class TaskResumePlanDeadlineError extends Error {}
export class TaskResumePlanAssigneeError extends Error {}
export class TaskClarificationIdempotencyConflictError extends Error {}
export class TaskBlockageReviewConflictError extends Error {}
export class TaskBlockageReviewDeadlineError extends Error {}
export class WorkRequestReviewConflictError extends Error {}
export class WorkRequestReviewDecisionConflictError extends Error {}

export interface ResumeTaskPersistenceInput {
  auditEvent: AuditEvent;
  expectedRequestUpdatedAt: string;
  expectedTaskUpdatedAt: string;
  notification: ManagerNotificationRecord;
  outboxEvent: OutboxEvent;
  request: WorkRequestDto;
  task: TaskDto;
}

interface AuthorizedTaskWrite {
  authorizeTaskWrite: (task: TaskDto, transaction?: DatabaseTransaction) => void | Promise<void>;
}

export interface ResumePlanDecisionPersistenceInput extends AuthorizedTaskWrite {
  actorId: string;
  actorName: string;
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  expectedTaskUpdatedAt: string;
  resumeNotificationId: string;
  taskId: string;
}

export interface ResumePlanDecisionPersistenceResult {
  auditEvent: AuditEvent;
  notification: ManagerNotificationRecord;
  outboxEvent?: OutboxEvent;
  task: TaskDto;
}

export interface ReassignTaskPersistenceInput extends AuthorizedTaskWrite {
  operationId?: string;
  actorId: string;
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  expectedTaskUpdatedAt: string;
  taskId: string;
  updatedAt: string;
  validateEligibility: (task: TaskDto, transaction?: DatabaseTransaction) => Promise<void>;
}

export interface BlockedTaskClarificationPersistenceInput extends AuthorizedTaskWrite {
  action: "CONTINUE" | "REASSIGN";
  actorId: string;
  assigneeId?: string;
  assigneeName?: string;
  dueAt?: string;
  eventId: string;
  expectedTaskUpdatedAt: string;
  idempotencyKey: string;
  instructionText: string;
  payloadFingerprint: string;
  taskId: string;
  validateEligibility?: (task: TaskDto, transaction?: DatabaseTransaction) => Promise<void>;
}

export interface BlockedTaskClarificationPersistenceResult {
  replayed: boolean;
  task: TaskDto;
}

export interface BlockTaskPersistenceInput {
  actorId: string;
  expectedTaskUpdatedAt: string;
  initialReviewHours: number;
  note: string;
  taskId: string;
}

export interface TaskMutationPersistenceResult {
  auditEvent: AuditEvent;
  notification: ManagerNotificationRecord;
  outboxEvent: OutboxEvent;
  task: TaskDto;
}

export interface BlockageReviewPersistenceInput extends AuthorizedTaskWrite {
  actorId: string;
  actorName: string;
  expectedBlockedAt: string;
  expectedBlockedReviewAt: string | null;
  expectedTaskUpdatedAt: string;
  note?: string;
  reviewAt: string;
  taskId: string;
}

export interface AdminCloseTaskPersistenceInput extends AuthorizedTaskWrite {
  actorId: string;
  closureReason: string;
  expectedTaskUpdatedAt: string;
  taskId: string;
}

interface PayloadRow<T> {
  payload: T;
}

type TaskDisplayMetadata = Pick<
  TaskDto,
  "locationCode" | "locationName" | "responsibleDivisionCode" | "responsibleDivisionName"
>;
type TaskPayload = Omit<
  TaskDto,
  "blockedReviewAt" | "dueAt" | "responsibleDivisionId" | "fulfillmentApprovalId" | keyof TaskDisplayMetadata
>;

// A scalar LEFT JOIN projection also works in RETURNING and keeps FOR UPDATE
// locking the Task only. Missing/inactive catalog rows must never hide a Task.
const taskDisplayProjection = `fulfillment_approval_id, predecessor_task_id, (SELECT jsonb_build_object(
  'locationCode', location.code, 'locationName', location.name,
  'responsibleDivisionCode', division.code, 'responsibleDivisionName', division.name)
  FROM (VALUES (1)) AS display_root(value)
  LEFT JOIN locations location ON location.id = tasks.location_id
  LEFT JOIN divisions division ON division.id = tasks.responsible_division_id
) AS display_metadata`;

// Both detail and counters choose the last authorized notice before evaluating read state.
const latestManagerNotices = `SELECT DISTINCT ON (n.task_id) n.task_id,n.id,n.created_at,n.notification_type,n.payload
  FROM manager_notifications n JOIN users viewer ON viewer.id=$1
  WHERE n.task_id IN (${TASK_READ_IDS_SQL}) AND n.location_id=ANY($3::uuid[])
    AND viewer.active AND viewer.roles ?| $4::text[]
    AND viewer.location_ids @> jsonb_build_array(n.location_id)
    AND n.notification_type=ANY($5::text[])
    AND n.payload->>'type'=n.notification_type AND n.payload->>'taskId'=n.task_id::text
    AND n.payload->>'locationId'=n.location_id::text
  ORDER BY n.task_id,n.created_at DESC,n.id DESC`;

interface TaskRow {
  fulfillment_approval_id?: string | null;
  predecessor_task_id?: string | null;
  assignee_id: string;
  blocked_review_at: Date | string | null;
  due_at: string | null;
  location_id: string;
  payload: TaskPayload;
  display_metadata?: TaskDisplayMetadata;
  responsible_division_id: string | null;
  source_request_id: string;
}

function taskFromRow(row: TaskRow): TaskDto {
  // Ignore any stale/forged JSON hint: only the relational column owns identity.
  const { fulfillmentApprovalId: _ignored, ...payload } = row.payload as TaskDto;
  const task = {
    ...payload,
    ...(row.fulfillment_approval_id ? { fulfillmentApprovalId: row.fulfillment_approval_id } : {}),
    predecessorTaskId: row.predecessor_task_id ?? null,
    assigneeId: row.assignee_id ?? row.payload.assigneeId,
    locationId: row.location_id ?? row.payload.locationId,
    locationCode: row.display_metadata?.locationCode ?? null,
    locationName: row.display_metadata?.locationName ?? null,
    responsibleDivisionId: row.responsible_division_id ?? null,
    responsibleDivisionCode: row.responsible_division_id
      ? row.display_metadata?.responsibleDivisionCode ?? null : null,
    responsibleDivisionName: row.responsible_division_id
      ? row.display_metadata?.responsibleDivisionName ?? null : null,
    sourceRequestId: row.source_request_id ?? row.payload.sourceRequestId,
    blockedReviewAt: row.blocked_review_at
      ? new Date(row.blocked_review_at).toISOString()
      : null,
  };
  return row.due_at ? { ...task, dueAt: new Date(row.due_at).toISOString() } : task;
}

function taskPayload(task: TaskDto): TaskPayload {
  const {
    fulfillmentApprovalId: _fulfillmentApprovalId,
    predecessorTaskId: _predecessorTaskId,
    blockedReviewAt: _blockedReviewAt,
    dueAt: _dueAt,
    responsibleDivisionId: _responsibleDivisionId,
    locationCode: _locationCode,
    locationName: _locationName,
    responsibleDivisionCode: _responsibleDivisionCode,
    responsibleDivisionName: _responsibleDivisionName,
    ...payload
  } = task;
  return payload;
}

function sameInstant(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  return Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime === rightTime;
}

function sameNullableInstant(left: string | null | undefined, right: string | null): boolean {
  if (left == null || right == null) return left == null && right == null;
  return sameInstant(left, right);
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

function hasCurrentResumePlanReassignmentLock(
  task: TaskDto,
  notification: ManagerNotificationRecord | undefined,
): boolean {
  const snapshot = notification?.resumePlanSnapshot;
  const decision = notification?.resumePlanDecision;
  if (
    notification?.type !== "TASK_RESUMED" ||
    notification.taskId !== task.id ||
    notification.locationId !== task.locationId ||
    !snapshot ||
    !isUuid(snapshot.assigneeId) ||
    typeof snapshot.taskUpdatedAt !== "string" ||
    !notification.dueAt ||
    !Number.isFinite(Date.parse(notification.createdAt)) ||
    !Number.isFinite(Date.parse(notification.dueAt)) ||
    !Number.isFinite(Date.parse(snapshot.taskUpdatedAt)) ||
    !isResumePlanDecision(decision)
  ) {
    return false;
  }
  const expectedStatus =
    decision.resultingAssigneeId === snapshot.assigneeId ? "IN_PROGRESS" : "ASSIGNED";
  return (
    task.status === expectedStatus &&
    task.assigneeId === decision.resultingAssigneeId &&
    sameInstant(task.dueAt, decision.resultingDueAt) &&
    sameInstant(task.updatedAt, decision.resultingTaskUpdatedAt)
  );
}

function reassignedTask(
  task: TaskDto,
  assigneeId: string,
  assigneeName: string,
  dueAt: string,
  updatedAt: string,
): TaskDto {
  return {
    assigneeId,
    assigneeName,
    code: task.code,
    createdAt: task.createdAt,
    description: task.description,
    dueAt,
    id: task.id,
    locationId: task.locationId,
    responsibleDivisionId: task.responsibleDivisionId,
    sourceRequestCode: task.sourceRequestCode,
    sourceRequestId: task.sourceRequestId,
    status: "ASSIGNED",
    title: task.title,
    updatedAt,
    blockedReviewAt: null,
  };
}

@Injectable()
export class WorkRequestsRepository {
  private continuationDeadline(task: TaskDto, replacement: string | undefined, now: string): string | undefined {
    if (!task.dueAt || Date.parse(task.dueAt) > Date.parse(now)) {
      if (replacement) throw new BadRequestException("Continuarea păstrează termenul curent dacă acesta nu a expirat.");
      return task.dueAt;
    }
    if (!replacement) throw new BadRequestException("Termenul actual a expirat. Alege un termen nou pentru a continua taskul.");
    if (!Number.isFinite(Date.parse(replacement)) || Date.parse(replacement) <= Date.parse(now)) {
      throw new BadRequestException("Termenul trebuie să fie în viitor.");
    }
    return replacement;
  }
  private operationalHistory?: TaskOperationalEventsRepository;

  getOperationalEventsRepository(): TaskOperationalEventsRepository {
    return this.operationalHistory ??= new TaskOperationalEventsRepository(this.database);
  }
  private readonly blockedClarificationIdempotency = new Map<string, { fingerprint: string; taskId: string }>();
  private readonly idempotency = new Map<string, string>();
  private readonly managerNotifications = new Map<string, ManagerNotificationRecord>();
  private readonly requests = new Map<string, WorkRequestDto>();
  private readonly linkedApprovals = new Map<string, LinkedApprovalDto>();
  private readonly linkedEvents: OutboxEvent[] = [];
  private readonly tasks = new Map<string, TaskDto>();
  private memoryTaskTransactionTail: Promise<void> = Promise.resolve();
  private memoryDecisionTail: Promise<void> = Promise.resolve();
  private requestSequence = 0;
  private taskSequence = 0;

  constructor(
    @Optional() private readonly database?: DatabaseService,
    @Optional() private readonly identity?: IdentityService,
  ) {}

  async filterReadableTasks(
    principal: AuthPrincipal, tasks: TaskDto[], transaction?: DatabaseTransaction,
  ): Promise<TaskDto[]> {
    if (this.database?.enabled) {
      const allowed = await readableTaskIds(transaction ?? this.database, principal.userId, tasks.map(task => task.id));
      return tasks.filter(task => allowed.has(task.id));
    }
    // HTTP guards already resolve active identity. Re-resolve in the running memory
    // application too; direct unit fixtures can supply their authenticated principal.
    const user = this.identity ? await this.identity.findDirectoryUser(principal.userId) : undefined;
    const actor = this.identity ? (user ? { ...user, userId: user.id } : null) : principal;
    const visible: TaskDto[] = [];
    for (const task of tasks) {
      if (canReadMemoryTask(actor, task, await this.findById(task.sourceRequestId), await this.isFulfillmentTask(task.id))) {
        visible.push(task);
      }
    }
    return visible;
  }

  async canReadTask(principal: AuthPrincipal, task: TaskDto, transaction?: DatabaseTransaction): Promise<boolean> {
    return (await this.filterReadableTasks(principal, [task], transaction)).length === 1;
  }

  async withReadableTaskSnapshot<T>(taskId: string, principal: AuthPrincipal,
    work: (task: TaskDto, transaction?: DatabaseTransaction) => Promise<T>): Promise<T> {
    const read = async (transaction?: DatabaseTransaction): Promise<T> => {
      const task = await this.findTaskById(taskId, transaction);
      const readable = task && await this.canReadTask(principal, task, transaction);
      if (!task || !readable) throw new NotFoundException("Taskul nu a fost găsit.");
      return work(task, transaction);
    };
    if (!this.database?.enabled) return read();
    return this.database.transaction(async transaction => {
      await transaction.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return read(transaction);
    });
  }

  async listReadableTasks(principal: AuthPrincipal, transaction?: DatabaseTransaction, limit?: number,
    window?: OperationalReadWindow, taskIds?: readonly string[]): Promise<TaskDto[]> {
    if (!this.database?.enabled) {
      const candidates = await this.listTasks();
      const ids = taskIds && new Set(taskIds);
      const subject = window?.subject?.toUpperCase();
      const tasks = await this.filterReadableTasks(principal, candidates.filter(task =>
        (!ids || ids.has(task.id)) && (!subject || task.code.toUpperCase() === subject && window!.locations.includes(task.locationId))));
      return limit === undefined ? tasks : tasks.slice(0, limit);
    }
    // Projection and authorization share one snapshot, including when a caller narrows the canonical predicate to exact IDs.
    const due = "COALESCE(due_at, CASE WHEN pg_input_is_valid(payload->>'dueAt', 'timestamptz') THEN (payload->>'dueAt')::timestamptz END)";
    const date = window?.dateField === "due" ? due : "created_at";
    const filters = window ? `AND location_id=ANY($4::uuid[])
      AND ($5::timestamptz IS NULL OR ${date} >= $5) AND ($6::timestamptz IS NULL OR ${date} < $6)
      AND ($7::uuid IS NULL OR responsible_division_id=$7) AND ($8::uuid IS NULL OR assignee_id=$8)
      AND ($9::text[] IS NULL OR payload->>'status'=ANY($9))
      AND ($10::timestamptz IS NULL OR ${due} < $10) AND ($11::timestamptz IS NULL OR ${due} >= $11)
      AND ($12::text IS NULL OR upper(payload->>'code')=upper($12))` : "";
    const parameters = [principal.userId, taskIds ?? null, limit ?? null, ...(window ? [window.locations, window.from ?? null,
      window.until ?? null, window.division ?? null, window.assignee ?? null, window.statuses ?? null,
      window.dueBefore ?? null, window.dueAfter ?? null, window.subject ?? null] : [])];
    const read = (executor: DatabaseTransaction) => executor.query<TaskRow>(
      `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
              responsible_division_id, source_request_id, ${taskDisplayProjection}
       FROM tasks WHERE id IN (${TASK_READ_IDS_SQL}) ${filters} ORDER BY created_at DESC, id LIMIT $3::int`,
      parameters);
    const result = window && !transaction ? await this.database.transaction(async tx => {
      await tx.query("SET LOCAL statement_timeout = '4s'");
      return read(tx);
    }) : await read(transaction ?? this.database);
    return result.rows.map(taskFromRow);
  }

  async readAssistantTaskCohort(principal: AuthPrincipal, limit: number, window: OperationalReadWindow) {
    if (!this.database?.enabled || !window.from || !window.until ||
        !await closedCohortWritersDrained(this.database, window.until)) {
      return { tasks: await this.listReadableTasks(principal, undefined, limit, window), complete: false };
    }
    return this.database.transaction(async tx => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      await tx.query("SET LOCAL statement_timeout = '4s'");
      const tasks = await this.listReadableTasks(principal, tx, limit, window);
      const locations = new Set(tasks.map(task => task.locationId));
      if (tasks.length >= limit || locations.size !== 1) return { tasks, complete: false };
      const [location] = locations;
      // NULL division asks the canonical management predicate for whole-location
      // authority. Personal and division-specific grants cannot prove that cohort.
      const { rows } = await tx.query(`SELECT 1 FROM users u
        JOIN locations l ON l.id=$2 AND l.active
        CROSS JOIN LATERAL (SELECT l.id AS location_id, NULL::uuid AS responsible_division_id) t
        WHERE u.id=$1 AND u.active AND u.location_ids @> jsonb_build_array(t.location_id)
          AND (${TASK_MANAGEMENT_READ_SQL})
          AND NOT EXISTS (SELECT 1 FROM tasks snapshot
            WHERE snapshot.location_id=l.id AND snapshot.created_at >= $3 AND snapshot.created_at < $4
              AND (snapshot.updated_at < snapshot.created_at OR snapshot.updated_at >= $4))`,
      [principal.userId, location, window.from, window.until]);
      return { tasks, complete: rows.length === 1 };
    });
  }

  async readTaskSummary(principal: AuthPrincipal, managerLocations: string[], now: string): Promise<TaskSummaryDto> {
    const { rows } = await this.database!.query<TaskSummaryDto>(`
      WITH visible AS (
        SELECT t.id,t.assignee_id=$1 AS own,t.payload->>'status' AS status,t.blocked_review_at,
          t.location_id=ANY($3::uuid[]) AND u.roles ?| $4::text[] AS manager,
          NULLIF(t.payload->>'seenAt','') IS NULL AS unseen,
          COALESCE(t.due_at,CASE WHEN pg_input_is_valid(t.payload->>'dueAt','timestamptz')
            THEN (t.payload->>'dueAt')::timestamptz END) AS due
        FROM tasks t JOIN users u ON u.id=$1 WHERE t.id IN (${TASK_READ_IDS_SQL})
      ), flags AS (SELECT *,own AND status NOT IN ('RESOLVED','ADMIN_CLOSED') AS active FROM visible)
      SELECT count(*) FILTER (WHERE active)::int AS active,
        CASE WHEN count(*) FILTER (WHERE active)=1 THEN min(id::text) FILTER (WHERE active) END AS "singleActiveTaskId",
        count(*) FILTER (WHERE own AND status='ASSIGNED')::int AS assigned,
        count(*) FILTER (WHERE own AND status='BLOCKED')::int AS blocked,
        count(*) FILTER (WHERE manager AND status='BLOCKED')::int AS "blockedActive",
        count(*) FILTER (WHERE manager AND status='BLOCKED' AND
          (blocked_review_at IS NULL OR blocked_review_at <= $5::timestamptz))::int AS "blockedNeedsDecision",
        count(*) FILTER (WHERE own AND status='IN_PROGRESS')::int AS "inProgress",
        count(*) FILTER (WHERE active AND status<>'BLOCKED' AND due < $5::timestamptz)::int AS overdue,
        count(*) FILTER (WHERE active AND unseen)::int AS unread FROM flags`,
      [principal.userId, null, managerLocations, [...operationalManagerRoles], now]);
    return rows[0]!;
  }

  async listLatestManagerNotices(userId: string, locations: string[], limit?: number) {
    const result = await this.database!.query<TaskRow & { notice: ManagerNotificationRecord }>(`
      WITH latest AS (${latestManagerNotices})
      SELECT n.payload AS notice,tasks.payload,tasks.due_at,tasks.blocked_review_at,tasks.assignee_id,
        tasks.location_id,tasks.responsible_division_id,tasks.source_request_id,${taskDisplayProjection}
      FROM latest n JOIN tasks ON tasks.id=n.task_id ORDER BY n.created_at DESC,n.id DESC LIMIT $6::int`,
      [userId, null, locations, [...operationalManagerRoles], managerNotificationTypes, limit ?? null]);
    return result.rows.map(row => ({ notice: row.notice, task: taskFromRow(row) }));
  }

  async readManagerNoticeSummary(userId: string, locations: string[]): Promise<ManagerNotificationSummaryDto> {
    const result = await this.database!.query<ManagerNotificationSummaryDto>(`
      WITH latest AS (${latestManagerNotices}), unread AS (
        SELECT n.notification_type AS type FROM latest n JOIN tasks t ON t.id=n.task_id
        WHERE NULLIF(n.payload->'readAtByUserId'->>$1::text,'') IS NULL
          AND (n.notification_type<>'TASK_ADMIN_CLOSED' OR t.payload->>'closedById' IS DISTINCT FROM $1::text)
          AND (n.notification_type<>'TASK_RESOLVED' OR
            (t.payload->>'status'='RESOLVED' AND NULLIF(t.payload->>'managerDecision','') IS NULL))
      )
      SELECT count(*)::int AS unread,
        count(*) FILTER (WHERE type='TASK_ADMIN_CLOSED')::int AS "adminClosed",
        count(*) FILTER (WHERE type IN ('TASK_BLOCKED','TASK_BLOCKAGE_REVIEW_DUE','TASK_BLOCKAGE_REVIEW_SCHEDULED'))::int AS blocked,
        count(*) FILTER (WHERE type='TASK_RESUMED')::int AS resumed,
        count(*) FILTER (WHERE type='TASK_RESOLVED')::int AS resolved FROM unread`,
      [userId, null, locations, [...operationalManagerRoles], managerNotificationTypes]);
    return result.rows[0]!;
  }

  get persistent(): boolean {
    return Boolean(this.database?.enabled);
  }

  async listTaskFilterCatalog(userId: string): Promise<TaskFilterCatalogDto> {
    if (!this.database?.enabled) {
      // No authoritative dynamic catalog in memory mode. Never substitute pilot/Admin data.
      throw new ServiceUnavailableException({ error: "task_filter_catalog_unavailable" });
    }
    return readTaskFilterCatalog(this.database, userId);
  }

  async withIndependentAssignment(
    expected: WorkRequestDto,
    work: (current: WorkRequestDto, transaction: DatabaseTransaction) => Promise<WorkRequestDto>,
    creationKey?: string,
  ): Promise<WorkRequestDto> {
    if (!this.database?.enabled) throw new Error("Persistent assignment requires a database.");
    return this.database.transaction(async transaction => {
      if (creationKey !== undefined) {
        const inserted = await transaction.query(`INSERT INTO work_requests
          (id,reporter_id,idempotency_key,payload,created_at,updated_at)
          VALUES($1,$2,$3,$4::jsonb,$5,$6)
          ON CONFLICT(reporter_id,idempotency_key) DO NOTHING RETURNING id`,
        [expected.id,expected.reporterId,creationKey,JSON.stringify(expected),expected.createdAt,expected.updatedAt]);
        if (!inserted.rows.length) {
          // The winning creation transaction has committed. Caller reauthorizes replay
          // after this read-only transaction; never replay a linked row as independent.
          const replay = await transaction.query<PayloadRow<WorkRequestDto>>(
            `SELECT ${requestReadProjection} FROM work_requests WHERE reporter_id=$1 AND idempotency_key=$2`,
            [expected.reporterId, creationKey]);
          if (!replay.rows[0]) throw new ConflictException({ error: "idempotency_conflict" });
          return replay.rows[0].payload;
        }
      }
      const locked = await transaction.query<PayloadRow<WorkRequestDto>>(
        `SELECT ${requestReadProjection} FROM work_requests WHERE id=$1 FOR UPDATE`, [expected.id]);
      const current = locked.rows[0]?.payload;
      if (!current || current.sourceTaskId || current.kind !== "PROBLEM_REPORT" ||
        current.locationId !== expected.locationId || current.updatedAt !== expected.updatedAt ||
        current.assignedTaskId || !["AWAITING_TRIAGE", "AWAITING_ASSIGNMENT_APPROVAL"].includes(current.status)) {
        throw new ConflictException({ error: "request_assignment_conflict" });
      }
      return work(current, transaction);
    });
  }

  async withRequestForUpdate<T>(requestId: string,
    work: (request: WorkRequestDto | undefined, transaction: DatabaseTransaction) => Promise<T>): Promise<T> {
    if (!this.database?.enabled) throw new ServiceUnavailableException({ error: "problem_triage_unavailable" });
    return this.database.transaction(async transaction =>
      work(await this.findById(requestId, transaction, true), transaction));
  }

  async lockIndependentAssignmentContext(transaction: DatabaseTransaction, actorId: string,
    locationId: string, assigneeId?: string, divisionId?: string, sourceDivisionId?: string): Promise<void> {
    // Request first, then users in UUID order. Scope/membership admin mutations also
    // lock their target user before child rows; holding BOTH users avoids lock inversion
    // with reactivation. Catalog mutations never acquire a user/Request lock afterward.
    await transaction.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [[...new Set([actorId, ...(assigneeId ? [assigneeId] : [])])].sort()]);
    await transaction.query("SELECT id FROM locations WHERE id=$1 FOR SHARE", [locationId]);
    const divisionIds = [...new Set([divisionId, sourceDivisionId].filter((id): id is string => !!id))].sort();
    if (divisionIds.length) {
      await transaction.query("SELECT id FROM divisions WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE", [divisionIds]);
      await transaction.query(`SELECT id FROM location_divisions
        WHERE location_id=$1 AND division_id=ANY($2::uuid[]) ORDER BY division_id FOR SHARE`, [locationId, divisionIds]);
      if (assigneeId && divisionId) await transaction.query(`SELECT id FROM user_location_divisions
        WHERE user_id=$1 AND location_id=$2 AND division_id=$3 ORDER BY id FOR SHARE`, [assigneeId, locationId, divisionId]);
    }
    await transaction.query(`SELECT id FROM user_management_scopes
      WHERE user_id=$1 AND location_id=$2 AND (division_id IS NULL OR division_id=ANY($3::uuid[]))
      ORDER BY id FOR SHARE`, [actorId, locationId, divisionIds]);
    // Validation runs in subsequent statements after all locks. Under READ COMMITTED
    // it observes any revocation that committed while we waited, not a stale pre-check.
  }

  private async requestActor(principal: AuthPrincipal): Promise<AuthPrincipal | null> {
    if (!this.identity) return principal;
    const user = await this.identity.findDirectoryUser(principal.userId);
    return user ? { ...user, userId: user.id } : null;
  }

  async canAccessRequestLocation(principal: AuthPrincipal, locationId: string, management = false): Promise<boolean> {
    if (this.database?.enabled) return requestLocationAccess(this.database, principal.userId, locationId, management);
    const actor = await this.requestActor(principal);
    return Boolean(actor?.locationIds.includes(locationId) && (!management || actor.roles.includes("EXECUTIVE_MANAGER")));
  }

  async canAccessIndependentRequest(principal: AuthPrincipal, request: WorkRequestDto,
    purpose: IndependentRequestAccess = "read"): Promise<boolean> {
    if (this.database?.enabled) return independentRequestAccess(this.database, principal.userId, request.id, purpose);
    const current = this.requests.get(request.id);
    return Boolean(current && memoryRequestAccess(await this.requestActor(principal), current, purpose));
  }

  async canReadRequest(principal: AuthPrincipal, request: WorkRequestDto): Promise<boolean> {
    if (!request.sourceTaskId) return this.canAccessIndependentRequest(principal, request);
    // Linked generic reads remain reporter-only, not independent managerial reads.
    return request.reporterId === principal.userId && this.canAccessRequestLocation(principal, request.locationId);
  }

  async canReadRequestPersonally(principal: AuthPrincipal, request: WorkRequestDto): Promise<boolean> {
    return request.sourceTaskId ? request.reporterId === principal.userId && this.canAccessRequestLocation(principal, request.locationId)
      : this.canAccessIndependentRequest(principal, request, "personal");
  }

  async findById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<WorkRequestDto | undefined> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<PayloadRow<WorkRequestDto>>(
        `SELECT ${requestReadProjection} FROM work_requests WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
        [id],
      );
      return result.rows[0]?.payload;
    }
    const request = this.requests.get(id);
    return request ? structuredClone(request) : undefined;
  }

  async findByIdempotency(actorId: string, key: string): Promise<WorkRequestDto | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `SELECT ${requestReadProjection} FROM work_requests WHERE reporter_id = $1 AND idempotency_key = $2`,
        [actorId, key],
      );
      return result.rows[0]?.payload;
    }
    const id = this.idempotency.get(`${actorId}:${key}`);
    return id ? this.findById(id) : undefined;
  }

  async listAuthorizedPostgres(userId: string, independentInbox = false, limit?: number, window?: OperationalReadWindow,
    includeTriage = true): Promise<AuthorizedRequestListEntry[] | undefined> {
    if (!this.database?.enabled) return undefined;
    // Access and the latest audit event must describe the same statement snapshot.
    // Generic linked reads remain reporter-only and use the canonical approval location.
    const scopedFilters = window ? `AND (CASE WHEN r.source_task_id IS NULL THEN r.payload->>'locationId' ELSE r.approval_location_id::text END)=ANY($4::text[])
      AND ($5::timestamptz IS NULL OR r.created_at >= $5) AND ($6::timestamptz IS NULL OR r.created_at < $6)
      AND ($7::text IS NULL OR r.payload->>'kind'=$7) AND ($8::text[] IS NULL OR r.payload->>'status'=ANY($8))
      AND ($9::text IS NULL OR r.id::text=$9 OR upper(r.payload->>'code')=upper($9))` : "";
    const candidateFilter = window && independentInbox ? window.decisionsOnly
      ? "AND reporter_id<>$1 AND can_manage_independent AND payload->>'kind'='APPROVAL_REQUEST' AND payload->>'status'='SUBMITTED'"
      : `AND ((reporter_id=$1 AND ((payload->>'kind'='APPROVAL_REQUEST' AND payload->>'status' IN ('APPROVED','REJECTED'))
        OR (payload->>'kind'='SUGGESTION' AND payload->>'status' IN ('ACCEPTED','REJECTED')))) OR
        ((can_manage_independent ${includeTriage ? "OR has_triage_division" : ""}) AND
          ((payload->>'status'='SUBMITTED' AND (payload->>'kind'='SUGGESTION' OR (payload->>'kind'='APPROVAL_REQUEST' AND reporter_id<>$1)))
          OR (payload->>'kind'='PROBLEM_REPORT' AND payload->>'assignedTaskId' IS NULL AND (payload->>'status'='AWAITING_TRIAGE'
            OR (payload->>'status'='AWAITING_ASSIGNMENT_APPROVAL' AND payload->'assignmentProposal'->>'status'='PENDING'))))))` : "";
    const parameters = [userId, independentInbox, limit ?? null, ...(window ? [window.locations, window.from ?? null,
      window.until ?? null, window.kind ?? null, window.statuses ?? null, window.subject ?? null] : [])];
    const read = (executor: DatabaseTransaction) => executor.query<AuthorizedRequestListRow>(`
      WITH scoped AS MATERIALIZED (
        SELECT r.id, r.source_task_id, r.approval_location_id, r.reporter_id, r.payload, r.created_at,
          CASE WHEN r.source_task_id IS NULL THEN ${INDEPENDENT_REQUEST_MANAGER_SQL} IS TRUE
            ELSE false END AS can_manage_independent,
          (r.source_task_id IS NULL AND ${INDEPENDENT_PROBLEM_DIVISION_SQL}) IS TRUE AS has_triage_division
        FROM work_requests r JOIN users u ON u.id=$1 AND u.active=true
        WHERE ((${INDEPENDENT_REQUEST_SCOPE_SQL})
          OR (r.source_task_id IS NOT NULL AND r.reporter_id=u.id
            AND u.location_ids @> jsonb_build_array(r.approval_location_id::text)))
          AND (NOT $2::boolean OR (r.source_task_id IS NULL AND r.payload->>'status' IN (
            'SUBMITTED','APPROVED','REJECTED','ACCEPTED','AWAITING_TRIAGE','AWAITING_ASSIGNMENT_APPROVAL')))
          ${scopedFilters}
      ), visible AS (
        SELECT id, source_task_id, created_at, can_manage_independent, has_triage_division, ${requestReadProjection}
        FROM scoped
        WHERE (reporter_id=$1 OR can_manage_independent OR has_triage_division) ${candidateFilter}
        ORDER BY created_at DESC, id LIMIT $3::int
      )
      SELECT v.payload, v.can_manage_independent, v.has_triage_division, d.name AS triage_division_name, decision.actor_id AS decision_actor_id,
        decision.metadata->'decisionComment' AS decision_comment, decision.metadata->'decidedAt' AS decision_at
      FROM visible v
      LEFT JOIN divisions d ON d.id::text=v.payload->>'triageDivisionId'
      LEFT JOIN LATERAL (
        SELECT a.actor_id, a.metadata FROM audit_events a
        WHERE v.payload->>'kind'='APPROVAL_REQUEST' AND v.payload->>'status' IN ('APPROVED','REJECTED')
          AND ${approvalDecisionAuditMatch("v.id", "v.source_task_id")}
        ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1
      ) decision ON true
      ORDER BY v.created_at DESC, v.id`, parameters);
    const result = window ? await this.database.transaction(async tx => {
      await tx.query("SET LOCAL statement_timeout = '4s'");
      return read(tx);
    }) : await read(this.database);
    return result.rows.map(row => ({
      request: row.triage_division_name ? { ...row.payload, triageDivisionName: row.triage_division_name } : row.payload,
      canManageIndependent: row.can_manage_independent,
      hasTriageDivision: row.has_triage_division,
      comment: readApprovalDecisionComment(row.decision_actor_id, row.decision_comment, row.decision_at),
    }));
  }

  async listLinkedInboxEntries(userId: string, limit: number, window: OperationalReadWindow) {
    if (!this.database?.enabled) return [];
    const result = await this.database.transaction(async tx => {
      await tx.query("SET LOCAL statement_timeout = '4s'");
      return tx.query<LinkedApprovalRow & Pick<AuthorizedRequestListRow, "decision_actor_id" | "decision_comment" | "decision_at">>(
        `WITH eligible AS (
          SELECT wr.id FROM work_requests wr JOIN users u ON u.id=$1 AND u.active=true
          WHERE wr.source_task_id IS NOT NULL AND wr.approval_location_id=ANY($2::uuid[])
            AND ($3::timestamptz IS NULL OR wr.created_at >= $3) AND ($4::timestamptz IS NULL OR wr.created_at < $4)
            AND ($5::text IS NULL OR wr.payload->>'kind'=$5) AND ($6::text[] IS NULL OR wr.payload->>'status'=ANY($6))
            AND ((NOT $7::boolean AND wr.reporter_id=u.id AND u.location_ids @> jsonb_build_array(wr.approval_location_id::text)
              AND wr.payload->>'kind'='APPROVAL_REQUEST' AND wr.payload->>'status' IN ('APPROVED','REJECTED'))
              OR (wr.payload->>'status' IN ('SUBMITTED','IN_REVIEW') AND ${LINKED_APPROVAL_DECISION_SQL}))
          ORDER BY wr.created_at,wr.id LIMIT $8::int
        ), details AS (${linkedApprovalProjection} JOIN eligible e ON e.id=wr.id)
        SELECT d.*, decision.actor_id AS decision_actor_id, decision.metadata->'decisionComment' AS decision_comment,
          decision.metadata->'decidedAt' AS decision_at
        FROM details d LEFT JOIN LATERAL (
          SELECT a.actor_id,a.metadata FROM audit_events a
          WHERE d.payload->>'status' IN ('APPROVED','REJECTED') AND ${approvalDecisionAuditMatch("d.id","d.source_task_id")}
          ORDER BY a.occurred_at DESC,a.id DESC LIMIT 1
        ) decision ON true ORDER BY d.created_at,d.id`,
        [userId, window.locations, window.from ?? null, window.until ?? null, window.kind ?? null,
          window.statuses ?? null, !!window.decisionsOnly, limit]);
    });
    return result.rows.map(row => ({
      request: { ...row.payload, id: row.id, reporterId: row.reporter.id,
        sourceTaskId: row.source_task_id, locationId: row.approval_location_id },
      approval: linkedApprovalFromRow(row),
      comment: readApprovalDecisionComment(row.decision_actor_id, row.decision_comment, row.decision_at),
    }));
  }
  async list(linkedOnly = false): Promise<WorkRequestDto[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `SELECT ${requestReadProjection} FROM work_requests${linkedOnly ? " WHERE source_task_id IS NOT NULL" : ""} ORDER BY created_at DESC`,
      );
      return result.rows.map((row) => row.payload);
    }
    return [...this.requests.values()].filter(request => !linkedOnly || request.sourceTaskId)
      .map((request) => structuredClone(request));
  }

  async save(request: WorkRequestDto, idempotencyKey: string): Promise<WorkRequestDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `INSERT INTO work_requests
           (id, reporter_id, idempotency_key, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         ON CONFLICT (reporter_id, idempotency_key) DO NOTHING
         RETURNING payload`,
        [
          request.id,
          request.reporterId,
          idempotencyKey,
          JSON.stringify(request),
          request.createdAt,
          request.updatedAt,
        ],
      );
      return (
        result.rows[0]?.payload ??
        (await this.findByIdempotency(request.reporterId, idempotencyKey)) ??
        request
      );
    }
    this.requests.set(request.id, structuredClone(request));
    this.idempotency.set(`${request.reporterId}:${idempotencyKey}`, request.id);
    return structuredClone(request);
  }

  async update(request: WorkRequestDto, transaction?: DatabaseTransaction): Promise<WorkRequestDto> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET ${sourceRequestSyncSet}
         WHERE id = $1
         RETURNING payload`,
        [request.id, JSON.stringify(request), request.updatedAt],
      );
      const saved = result.rows[0]?.payload;
      if (!saved) throw new Error(`Sesizarea ${request.id} nu exista in PostgreSQL.`);
      return saved;
    }
    if (this.linkedApprovals.has(request.id)) return structuredClone(this.requests.get(request.id)!);
    this.requests.set(request.id, structuredClone(request));
    return structuredClone(request);
  }

  async takeForReview(
    request: WorkRequestDto,
    expectedUpdatedAt: string,
  ): Promise<WorkRequestDto> {
    await this.assertLegacyApprovalMutation(request.id);
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
           AND updated_at = $4
           AND payload->>'status' = 'SUBMITTED'
           AND source_task_id IS NULL
           AND payload->>'kind' IN ('APPROVAL_REQUEST', 'SUGGESTION')
         RETURNING payload`,
        [request.id, JSON.stringify(request), request.updatedAt, expectedUpdatedAt],
      );
      const saved = result.rows[0]?.payload;
      if (!saved) throw new WorkRequestReviewConflictError();
      return saved;
    }
    const current = this.requests.get(request.id);
    if (
      !current ||
      current.updatedAt !== expectedUpdatedAt ||
      current.status !== "SUBMITTED" ||
      (current.kind !== "APPROVAL_REQUEST" && current.kind !== "SUGGESTION")
    ) {
      throw new WorkRequestReviewConflictError();
    }
    this.requests.set(request.id, structuredClone(request));
    return structuredClone(request);
  }

  async decideReview(
    request: WorkRequestDto,
    expectedUpdatedAt: string,
    effects?: (transaction?: DatabaseTransaction) => Promise<void>,
    actorId?: string,
  ): Promise<WorkRequestDto> {
    await this.assertLegacyApprovalMutation(request.id);
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const locked = await transaction.query<{ reporter_id: string; kind: string }>(
          "SELECT reporter_id, payload->>'kind' AS kind FROM work_requests WHERE id=$1 FOR UPDATE", [request.id]);
        const identity = locked.rows[0];
        if (!identity) throw new WorkRequestReviewDecisionConflictError();
        if (identity.kind === "APPROVAL_REQUEST" && (!identity.reporter_id || !actorId || identity.reporter_id === actorId)) {
          throw new ForbiddenException("Nu poți aproba sau respinge propria cerere.");
        }
        const result = await transaction.query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
           AND updated_at = $4
           AND payload->>'status' = 'IN_REVIEW'
           AND source_task_id IS NULL
           AND payload->>'kind' IN ('APPROVAL_REQUEST', 'SUGGESTION')
         RETURNING payload`,
        [request.id, JSON.stringify(request), request.updatedAt, expectedUpdatedAt],
      );
        const saved = result.rows[0]?.payload;
        if (!saved) throw new WorkRequestReviewDecisionConflictError();
        await effects?.(transaction);
        return saved;
      });
    }
    const previous = this.memoryDecisionTail;
    let release = (): void => undefined;
    this.memoryDecisionTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      const current = this.requests.get(request.id);
      if (current?.kind === "APPROVAL_REQUEST" && (!isUUID(current.reporterId ?? "") || !actorId || current.reporterId === actorId)) {
        throw new ForbiddenException("Nu poți aproba sau respinge propria cerere.");
      }
      if (
        !current ||
        current.updatedAt !== expectedUpdatedAt ||
        current.status !== "IN_REVIEW" ||
        (current.kind !== "APPROVAL_REQUEST" && current.kind !== "SUGGESTION")
      ) {
        throw new WorkRequestReviewDecisionConflictError();
      }
      await effects?.();
      this.requests.set(request.id, structuredClone(request));
      return structuredClone(request);
    } finally {
      release();
    }
  }

  async assertLegacyApprovalMutation(id: string): Promise<void> {
    const linked = this.database?.enabled
      ? (await this.database.query("SELECT id FROM work_requests WHERE id=$1 AND source_task_id IS NOT NULL", [id])).rows.length > 0
      : this.linkedApprovals.has(id);
    if (linked) throw linkedApprovalConflict("linked_approval_decision_not_available");
  }

  async isFulfillmentTask(id: string, transaction?: DatabaseTransaction): Promise<boolean> {
    if (!this.database?.enabled) return [...this.linkedApprovals.values()].some(a => a.fulfillmentTask?.id === id);
    return (await (transaction ?? this.database).query(
      "SELECT id FROM tasks WHERE id=$1 AND fulfillment_approval_id IS NOT NULL", [id])).rows.length > 0;
  }

  async listLinkedApprovals(taskId: string, transaction?: DatabaseTransaction): Promise<LinkedApprovalDto[]> {
    if (!this.database?.enabled) return [...this.linkedApprovals.values()]
      .filter(a => a.sourceTaskId === taskId).map(a => this.currentMemoryApproval(a));
    const result = await (transaction ?? this.database).query<LinkedApprovalRow>(
      `${linkedApprovalProjection} WHERE wr.source_task_id=$1 ORDER BY wr.created_at,wr.id`,
      [taskId]);
    return result.rows.map(linkedApprovalFromRow);
  }

  private currentMemoryApproval(approval: LinkedApprovalDto): LinkedApprovalDto {
    const task = approval.fulfillmentTask && this.tasks.get(approval.fulfillmentTask.id);
    return structuredClone({ ...approval,
      supersededByApprovalId: [...this.linkedApprovals.values()].find(a => a.supersedesApprovalId === approval.id)?.id ?? null,
      fulfillmentTask: task
      ? { id: task.id, code: task.code, status: task.status, managerDecision: task.managerDecision ?? null }
      : null });
  }

  async canDecideLinked(approvalId: string, principal: AuthPrincipal, transaction?: DatabaseTransaction): Promise<boolean> {
    if (this.database?.enabled) return canDecideLinkedApproval(transaction ?? this.database, approvalId, principal.userId);
    const approval = this.linkedApprovals.get(approvalId);
    return Boolean(approval && approval.approvalAuthorityType === "EXECUTIVE" &&
      approval.reporter?.id && approval.reporter.id !== principal.userId &&
      principal.roles.includes("EXECUTIVE_MANAGER") && principal.locationIds.includes(approval.locationId));
  }

  async publishLinkedEvents(events: OutboxEvent[], transaction?: DatabaseTransaction): Promise<void> {
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Linked events require mutation transaction");
      for (const event of events) await transaction.query(`INSERT INTO outbox_events
        (id,aggregate_id,event_type,occurred_at,payload) VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [event.id,event.aggregateId,event.type,event.occurredAt,JSON.stringify(event.payload)]);
    } else this.linkedEvents.push(...structuredClone(events));
  }

  memoryLinkedEvents(): readonly OutboxEvent[] { return structuredClone(this.linkedEvents); }

  async lockLinkedApproval(taskId: string, approvalId: string, transaction?: DatabaseTransaction): Promise<LinkedApprovalDto | undefined> {
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Linked decision requires parent transaction");
      const row = await transaction.query(`SELECT id FROM work_requests
        WHERE id=$1 AND source_task_id=$2 AND payload->>'kind'='APPROVAL_REQUEST' FOR UPDATE`, [approvalId, taskId]);
      if (!row.rows.length) return undefined;
      return (await this.listLinkedApprovals(taskId, transaction)).find(a => a.id === approvalId);
    }
    const approval = this.linkedApprovals.get(approvalId);
    return approval?.sourceTaskId === taskId && this.requests.get(approvalId)?.kind === "APPROVAL_REQUEST"
      ? this.currentMemoryApproval(approval) : undefined;
  }

  async commitLinkedDecision(
    approval: LinkedApprovalDto,
    fulfillment: TaskDto | undefined,
    audit: (transaction?: DatabaseTransaction) => Promise<void>,
    transaction?: DatabaseTransaction,
    events: OutboxEvent[] = [],
  ): Promise<LinkedApprovalDto> {
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Linked decision requires parent transaction");
      const patch = { status: approval.status, updatedAt: approval.decidedAt,
        ...(fulfillment ? { assignedTaskId: fulfillment.id } : {}) };
      const update = await transaction.query(`UPDATE work_requests
        SET payload=payload || $3::jsonb, updated_at=$4,
          approval_decided_by_id=$5, approval_decided_at=$4, approval_decision_reason=$6, fulfillment_division_id=$7
        WHERE id=$1 AND source_task_id=$2 AND payload->>'kind'='APPROVAL_REQUEST'
          AND payload->>'status' IN ('SUBMITTED','IN_REVIEW') RETURNING id`,
      [approval.id, approval.sourceTaskId, JSON.stringify(patch), approval.decidedAt, approval.decidedById, approval.decisionReason, approval.fulfillmentDivision?.id ?? null]);
      if (update.rows.length !== 1) throw linkedApprovalConflict("linked_approval_already_decided");
      if (fulfillment) {
        if (approval.decidedById) await new TaskAssignmentCyclesRepository().assignmentIntent(transaction, fulfillment.id, approval.decidedById);
        const inserted = await transaction.query(`INSERT INTO tasks
          (id,source_request_id,fulfillment_approval_id,assignee_id,location_id,responsible_division_id,
            due_at,blocked_review_at,payload,created_at,updated_at)
          VALUES ($1,$2,$2,$3,$4,$5,$6,NULL,$7::jsonb,$8,$8)
          ON CONFLICT DO NOTHING RETURNING id`,
        [fulfillment.id, approval.id, fulfillment.assigneeId, approval.locationId, approval.fulfillmentDivision!.id,
          fulfillment.dueAt, JSON.stringify(taskPayload(fulfillment)), fulfillment.createdAt]);
        if (inserted.rows.length !== 1) throw linkedApprovalConflict("linked_approval_fulfillment_conflict");
        await recordAssignmentNotification(transaction, fulfillment.id);
      }
      await audit(transaction);
      await this.publishLinkedEvents(events, transaction);
      return (await this.listLinkedApprovals(approval.sourceTaskId, transaction)).find(a => a.id === approval.id)!;
    }
    const current = this.linkedApprovals.get(approval.id);
    const request = this.requests.get(approval.id);
    if (!current || !request || !["SUBMITTED", "IN_REVIEW"].includes(current.status) || current.fulfillmentTask) {
      throw linkedApprovalConflict("linked_approval_already_decided");
    }
    // Parent memory mutex held by caller. Prepare everything before the atomic audit batch.
    const next = structuredClone(approval);
    const nextRequest = structuredClone({ ...request, status: approval.status, updatedAt: approval.decidedAt!,
      ...(fulfillment ? { assignedTaskId: fulfillment.id } : {}) });
    const nextTask = fulfillment ? structuredClone(fulfillment) : undefined;
    await audit();
    await this.publishLinkedEvents(events);
    this.requests.set(approval.id, nextRequest);
    if (nextTask) this.tasks.set(nextTask.id, nextTask);
    this.linkedApprovals.set(approval.id, next);
    return this.currentMemoryApproval(next);
  }

  async linkedApprovalRetry(actorId: string, key: string, taskId: string, input: CreateLinkedApprovalInput,
    transaction?: DatabaseTransaction, predecessorId: string | null = null): Promise<LinkedApprovalDto | undefined> {
    let existing: LinkedApprovalDto | undefined;
    if (this.database?.enabled) {
      const executor = transaction ?? this.database;
      const row = (await executor.query<{id:string}>(
        "SELECT id FROM work_requests WHERE reporter_id=$1 AND idempotency_key=$2", [actorId,key])).rows[0];
      if (!row) return undefined;
      const linked = (await executor.query<LinkedApprovalRow>(
        `${linkedApprovalProjection} WHERE wr.id=$1 AND wr.source_task_id IS NOT NULL`, [row.id])).rows[0];
      if (linked) existing = linkedApprovalFromRow(linked);
    } else {
      const id = this.idempotency.get(`${actorId}:${key}`);
      if (!id) return undefined;
      const approval = this.linkedApprovals.get(id);
      existing = approval ? this.currentMemoryApproval(approval) : undefined;
    }
    if (!existing) throw linkedApprovalConflict("idempotency_conflict");
    assertLinkedApprovalRetry(existing, taskId, input, predecessorId);
    return structuredClone(existing);
  }

  async insertLinkedApproval(request: WorkRequestDto, dto: LinkedApprovalDto, input: CreateLinkedApprovalInput,
    key: string, audit: (transaction?: DatabaseTransaction) => Promise<unknown>, transaction?: DatabaseTransaction,
    events: OutboxEvent[] = []): Promise<LinkedApprovalDto> {
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Linked approval requires parent transaction");
      const inserted = await transaction.query(`INSERT INTO work_requests
        (id,reporter_id,idempotency_key,payload,created_at,updated_at,source_task_id,approval_location_id,
          approval_authority_type,approval_division_id,fulfillment_division_id,blocks_completion,supersedes_approval_id)
        VALUES ($1,$2,$3,$4::jsonb,$5,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (reporter_id,idempotency_key) DO NOTHING RETURNING id`,
      [request.id,request.reporterId,key,JSON.stringify(request),request.createdAt,dto.sourceTaskId,dto.locationId,
        input.approvalAuthorityType,input.approvalDivisionId,input.fulfillmentDivisionId,input.blocksCompletion,dto.supersedesApprovalId]);
      if (!inserted.rows.length) {
        const existing = await this.linkedApprovalRetry(request.reporterId,key,dto.sourceTaskId,input,transaction,dto.supersedesApprovalId);
        if (!existing) throw linkedApprovalConflict("idempotency_conflict");
        return existing;
      }
      await audit(transaction);
      await this.publishLinkedEvents(events, transaction);
      return (await this.listLinkedApprovals(dto.sourceTaskId,transaction)).find(a => a.id === request.id)!;
    }
    // The caller holds the memory parent lock. Publish maps only after audit succeeds.
    await audit();
    await this.publishLinkedEvents(events);
    this.requests.set(request.id, structuredClone({...request,sourceTaskId:dto.sourceTaskId}));
    this.idempotency.set(`${request.reporterId}:${key}`,request.id);
    this.linkedApprovals.set(request.id,structuredClone(dto));
    return structuredClone(dto);
  }

  async assertCompletionGate(taskId: string, transaction?: DatabaseTransaction): Promise<void> {
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Completion gate requires parent transaction");
      const blocked = await transaction.query(`SELECT wr.id FROM work_requests wr
        WHERE wr.source_task_id=$1 AND wr.blocks_completion=true AND
          NOT EXISTS (SELECT 1 FROM work_requests successor WHERE successor.supersedes_approval_id=wr.id) AND
          (wr.payload->>'status' IS DISTINCT FROM 'APPROVED' OR
           (wr.fulfillment_division_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM tasks ft WHERE ft.fulfillment_approval_id=wr.id
               AND ft.source_request_id=wr.id AND ft.location_id=wr.approval_location_id
               AND ft.payload->>'status'='RESOLVED' AND ft.payload->>'managerDecision'='CLOSED')))
        LIMIT 1`, [taskId]);
      if (blocked.rows.length) throw linkedApprovalConflict("task_approval_gate_blocked");
    } else if ([...this.linkedApprovals.values()].some(a => a.sourceTaskId === taskId && !linkedApprovalSatisfied(this.currentMemoryApproval(a)))) {
      throw linkedApprovalConflict("task_approval_gate_blocked");
    }
  }

  async findTaskById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<TaskDto | undefined> {
    if (this.database?.enabled) {
      const executor = transaction ?? this.database;
      const result = await executor.query<TaskRow>(
        `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                responsible_division_id, source_request_id, ${taskDisplayProjection}
         FROM tasks WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
        [id],
      );
      return result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
    }
    const task = this.tasks.get(id);
    return task ? this.memoryTaskProjection(task) : undefined;
  }

  private memoryTaskProjection(task: TaskDto): TaskDto {
    const { fulfillmentApprovalId: _ignored, ...payload } = task;
    const approval = [...this.linkedApprovals.values()].find(a => a.fulfillmentTask?.id === task.id);
    return structuredClone({ ...payload, ...(approval ? { fulfillmentApprovalId: approval.id } : {}) });
  }

  async withTaskForUpdate<Result>(
    taskId: string,
    work: (
      task: TaskDto | undefined,
      transaction: DatabaseTransaction | undefined,
    ) => Promise<Result>,
    rollbackTaskOnError = true,
  ): Promise<Result> {
    // Shared lock order: authoritative parent Task -> linked approvals -> fulfillment Task.
    // Create and every completion gate hold this lock through their write/commit.
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const task = await this.findTaskById(taskId, transaction, true);
        return work(task, transaction);
      });
    }

    const previous = this.memoryTaskTransactionTail;
    let release = (): void => undefined;
    this.memoryTaskTransactionTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    const snapshot = this.tasks.get(taskId);
    try {
      return await work(snapshot ? this.memoryTaskProjection(snapshot) : undefined, undefined);
    } catch (error) {
      // Commit-once callbacks opt out: they publish only after all checks, so
      // restoring an old snapshot could overwrite a concurrent CAS winner.
      if (rollbackTaskOnError) {
        if (snapshot) this.tasks.set(taskId, structuredClone(snapshot));
        else this.tasks.delete(taskId);
      }
      throw error;
    } finally {
      release();
    }
  }

  async assertCurrentAssigneeLocationAccess(task: TaskDto, transaction: DatabaseTransaction): Promise<void> {
    // Called after locking the Task and matching its assignee. Keep the identity
    // row stable through the write; access updates conflict with FOR SHARE.
    const actor = (await transaction.query<{ active: boolean; location_ids: string[] }>(
      "SELECT active, location_ids FROM users WHERE id = $1 FOR SHARE",
      [task.assigneeId],
    )).rows[0];
    if (!actor?.active || !actor.location_ids.includes(task.locationId)) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
  }

  async setTaskResponsibleDivision(
    taskId: string,
    responsibleDivisionId: string,
    transaction?: DatabaseTransaction,
  ): Promise<TaskDto | undefined> {
    if (this.database?.enabled) {
      if (!transaction) {
        throw new Error("Actualizarea diviziei responsabile necesită o tranzacție.");
      }
      const result = await transaction.query<TaskRow>(
        `UPDATE tasks
         SET responsible_division_id = $2
         WHERE id = $1
         RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                   responsible_division_id, source_request_id, ${taskDisplayProjection}`,
        [taskId, responsibleDivisionId],
      );
      return result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
    }

    const current = this.tasks.get(taskId);
    if (!current) return undefined;
    const saved: TaskDto = { ...current, responsibleDivisionId };
    this.tasks.set(taskId, structuredClone(saved));
    return structuredClone(saved);
  }

  async listTasks(): Promise<TaskDto[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                responsible_division_id, source_request_id, ${taskDisplayProjection}
         FROM tasks ORDER BY created_at DESC`,
      );
      return result.rows.map(taskFromRow);
    }
    return [...this.tasks.values()].map((task) => this.memoryTaskProjection(task));
  }

  async saveTask(task: TaskDto, transaction?: DatabaseTransaction, actorId?: string): Promise<TaskDto> {
    if (this.database?.enabled) {
      if (!transaction) return this.database.transaction(tx => this.saveTask(task, tx, actorId));
      if (actorId) await new TaskAssignmentCyclesRepository().assignmentIntent(transaction,task.id,actorId);
      const result = await (transaction ?? this.database).query<TaskRow>(
        `INSERT INTO tasks
           (id, source_request_id, assignee_id, location_id, responsible_division_id,
            predecessor_task_id, due_at, blocked_review_at, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
         RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                   responsible_division_id, source_request_id, ${taskDisplayProjection}`,
        [
          task.id,
          task.sourceRequestId,
          task.assigneeId,
          task.locationId,
          task.responsibleDivisionId ?? null,
          task.predecessorTaskId ?? null,
          task.dueAt ?? null,
          task.blockedReviewAt,
          JSON.stringify(taskPayload(task)),
          task.createdAt,
          task.updatedAt,
        ],
      );
      await recordAssignmentNotification(transaction, task.id);
      return result.rows[0] ? taskFromRow(result.rows[0]) : task;
    }
    this.tasks.set(task.id, structuredClone(task));
    return this.memoryTaskProjection(task);
  }

  async listTaskFollowUps(predecessorTaskId: string, transaction?: DatabaseTransaction): Promise<TaskDto[]> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskRow>(
        `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                responsible_division_id, source_request_id, ${taskDisplayProjection}
         FROM tasks WHERE predecessor_task_id = $1 ORDER BY created_at ASC`,
        [predecessorTaskId],
      );
      return result.rows.map(taskFromRow);
    }
    return [...this.tasks.values()]
      .filter((task) => task.predecessorTaskId === predecessorTaskId)
      .map((task) => this.memoryTaskProjection(task));
  }

  // Lifecycle callers supply the source snapshot; the unguarded form remains
  // available for existing fixture/setup callers, not stale lifecycle writes.
  async updateTask(
    task: TaskDto,
    expected?: Pick<TaskDto, "updatedAt" | "status">,
    transaction?: DatabaseTransaction,
  ): Promise<TaskDto> {
    if (task.status === "RESOLVED" || task.status === "ADMIN_CLOSED") {
      const persist = async (
        current: TaskDto | undefined,
        currentTransaction: DatabaseTransaction | undefined,
      ): Promise<TaskDto> => {
        // Metadata-only writes on already-terminal tasks are not completion attempts.
        if (current?.status !== task.status) {
          await this.assertCompletionGate(task.id, currentTransaction);
        }
        return this.writeTask(task, expected, currentTransaction);
      };
      if (transaction) {
        const current = await this.findTaskById(task.id, transaction, true);
        return persist(current, transaction);
      }
      return this.withTaskForUpdate(task.id, persist, false);
    }
    return this.writeTask(task, expected, transaction);
  }

  private async writeTask(task: TaskDto, expected?: Pick<TaskDto, "updatedAt" | "status">,
    transaction?: DatabaseTransaction): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskRow>(
        `UPDATE tasks
         SET payload = $2::jsonb, due_at = $3, blocked_review_at = $4, updated_at = $5
         WHERE id = $1${expected ? " AND updated_at = $6 AND payload->>'status' = $7" : ""}
         RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                   responsible_division_id, source_request_id, ${taskDisplayProjection}`,
        [
          task.id,
          JSON.stringify(taskPayload(task)),
          task.dueAt ?? null,
          task.blockedReviewAt,
          task.updatedAt,
          ...(expected ? [expected.updatedAt, expected.status] : []),
        ],
      );
      const saved = result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
      if (!saved && expected) throw new TaskStateConflictError();
      if (!saved) throw new Error(`Taskul ${task.id} nu exista in PostgreSQL.`);
      return saved;
    }
    if (expected) {
      const current = this.tasks.get(task.id);
      if (!current || !sameInstant(current.updatedAt, expected.updatedAt) ||
        current.status !== expected.status) {
        throw new TaskStateConflictError();
      }
    }
    this.tasks.set(task.id, structuredClone(task));
    return this.memoryTaskProjection(task);
  }

  async blockTask(
    input: BlockTaskPersistenceInput,
    memoryIdentity?: Pick<IdentityService, "findDirectoryUser">,
  ): Promise<TaskMutationPersistenceResult> {
    const persist = (
      current: TaskDto,
      request: WorkRequestDto,
      blockedAt: string,
    ): TaskMutationPersistenceResult => {
      const blockedReviewAt = new Date(
        Date.parse(blockedAt) + input.initialReviewHours * 60 * 60 * 1_000,
      ).toISOString();
      const task: TaskDto = {
        ...current,
        blockedAt,
        blockedReviewAt,
        blockReason: input.note,
        seenAt: current.seenAt ?? blockedAt,
        status: "BLOCKED",
        updatedAt: blockedAt,
      };
      const auditEvent: AuditEvent = {
        action: "task.block",
        actorId: input.actorId,
        id: randomUUID(),
        metadata: { blockedReviewAt, note: input.note, status: "BLOCKED" },
        occurredAt: blockedAt,
        resourceId: task.id,
        resourceType: "task",
      };
      const notification: ManagerNotificationRecord = {
        assigneeName: task.assigneeName,
        blockedReviewAt,
        createdAt: blockedAt,
        id: randomUUID(),
        locationId: task.locationId,
        message: `${task.assigneeName} a raportat un blocaj: ${input.note}`,
        readAtByUserId: {},
        requestCode: request.code,
        requestId: request.id,
        taskCode: task.code,
        taskId: task.id,
        title: task.title,
        type: "TASK_BLOCKED",
      };
      const outboxEvent: OutboxEvent = {
        aggregateId: task.id,
        id: randomUUID(),
        occurredAt: blockedAt,
        payload: {
          assigneeId: task.assigneeId,
          blockedAt,
          blockedReviewAt,
          status: task.status,
          taskCode: task.code,
          taskUpdatedAt: task.updatedAt,
        },
        type: "task.block",
      };
      return { auditEvent, notification, outboxEvent, task };
    };

    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                  responsible_division_id, source_request_id, ${taskDisplayProjection}
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = taskResult.rows[0] ? taskFromRow(taskResult.rows[0]) : undefined;
        if (!current || current.assigneeId !== input.actorId) {
          throw new NotFoundException("Taskul nu a fost găsit.");
        }
        await this.assertCurrentAssigneeLocationAccess(current, transaction);
        if (
          (Boolean(current.fulfillmentApprovalId) && !current.acknowledgedAt) ||
          !sameInstant(current.updatedAt, input.expectedTaskUpdatedAt) ||
          !["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"].includes(current.status)
        ) {
          throw new TaskVerificationConflictError();
        }
        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request || request.assignedTaskId !== current.id) throw new TaskVerificationConflictError();
        const clock = await transaction.query<{ current_time: Date | string }>(
          `SELECT GREATEST(
             clock_timestamp(),
             $1::timestamptz + interval '1 millisecond',
             $2::timestamptz + interval '1 millisecond'
           ) AS current_time`,
          [current.updatedAt, request.updatedAt],
        );
        const blockedAt = new Date(clock.rows[0]?.current_time ?? Date.now()).toISOString();
        const result = persist(current, request, blockedAt);
        const taskUpdate = await transaction.query<TaskRow>(
          `UPDATE tasks
           SET payload = $2::jsonb, blocked_review_at = $3, updated_at = $4
           WHERE id = $1 AND updated_at = $5
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [
            current.id,
            JSON.stringify(taskPayload(result.task)),
            result.task.blockedReviewAt,
            blockedAt,
            input.expectedTaskUpdatedAt,
          ],
        );
        if (!taskUpdate.rows[0]) throw new TaskVerificationConflictError();
        const updatedRequest: WorkRequestDto = { ...request, status: "WAITING", updatedAt: blockedAt };
        const requestUpdate = await transaction.query(
          `UPDATE work_requests SET ${sourceRequestSyncSet}
           WHERE id = $1 AND updated_at = $4 RETURNING id`,
          [request.id, JSON.stringify(updatedRequest), blockedAt, request.updatedAt],
        );
        if (requestUpdate.rows.length !== 1) throw new TaskVerificationConflictError();
        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [result.auditEvent.id, result.auditEvent.actorId, result.auditEvent.action,
            result.auditEvent.resourceId, result.auditEvent.resourceType,
            result.auditEvent.occurredAt, JSON.stringify(result.auditEvent.metadata)],
        );
        await transaction.query(
          `INSERT INTO manager_notifications
             (id, task_id, location_id, notification_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          [result.notification.id, result.notification.taskId, result.notification.locationId,
            result.notification.type, JSON.stringify(result.notification), result.notification.createdAt],
        );
        await transaction.query(
          `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [result.outboxEvent.id, result.outboxEvent.aggregateId, result.outboxEvent.type,
            result.outboxEvent.occurredAt, JSON.stringify(result.outboxEvent.payload)],
        );
        return { ...result, task: taskFromRow(taskUpdate.rows[0]) };
      });
    }

    // Never substitute a caller-supplied principal when canonical memory identity
    // is unavailable. Re-read Task state after this asynchronous identity lookup.
    const actor = await (this.identity ?? memoryIdentity)?.findDirectoryUser(input.actorId);
    const current = this.tasks.get(input.taskId);
    if (!actor || !current || current.assigneeId !== actor.id ||
      !actor.locationIds.includes(current.locationId)) {
      throw new NotFoundException("Taskul nu a fost găsit.");
    }
    const request = current ? this.requests.get(current.sourceRequestId) : undefined;
    if (
      !current ||
      !request ||
      current.assigneeId !== input.actorId ||
      (Boolean(this.memoryTaskProjection(current).fulfillmentApprovalId) && !current.acknowledgedAt) ||
      current.updatedAt !== input.expectedTaskUpdatedAt ||
      !["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"].includes(current.status)
    ) {
      throw new TaskVerificationConflictError();
    }
    const blockedAt = new Date(
      Math.max(Date.now(), Date.parse(current.updatedAt) + 1, Date.parse(request.updatedAt) + 1),
    ).toISOString();
    const result = persist(current, request, blockedAt);
    this.tasks.set(result.task.id, structuredClone(result.task));
    if (!this.linkedApprovals.has(request.id)) {
      this.requests.set(request.id, { ...structuredClone(request), status: "WAITING", updatedAt: blockedAt });
    }
    this.managerNotifications.set(result.notification.id, structuredClone(result.notification));
    return structuredClone(result);
  }

  async scheduleBlockageReview(
    input: BlockageReviewPersistenceInput,
  ): Promise<TaskMutationPersistenceResult> {
    const build = (
      current: TaskDto,
      request: WorkRequestDto,
      updatedAt: string,
    ): TaskMutationPersistenceResult => {
      const reviewAt = new Date(input.reviewAt).toISOString();
      const task: TaskDto = { ...current, blockedReviewAt: reviewAt, updatedAt };
      const auditEvent: AuditEvent = {
        action: "task.blockage_review_scheduled",
        actorId: input.actorId,
        id: randomUUID(),
        metadata: {
          blockageStartedAt: current.blockedAt,
          newBlockedReviewAt: reviewAt,
          note: input.note ?? null,
          previousBlockedReviewAt: current.blockedReviewAt,
          sourceRequestId: current.sourceRequestId,
        },
        occurredAt: updatedAt,
        resourceId: current.id,
        resourceType: "task",
      };
      const notification: ManagerNotificationRecord = {
        assigneeName: current.assigneeName,
        blockedReviewAt: reviewAt,
        createdAt: updatedAt,
        id: randomUUID(),
        locationId: current.locationId,
        message: `Blocaj în așteptare — reverificare la ${reviewAt}`,
        readAtByUserId: { [input.actorId]: updatedAt },
        requestCode: request.code,
        requestId: request.id,
        taskCode: current.code,
        taskId: current.id,
        title: current.title,
        type: "TASK_BLOCKAGE_REVIEW_SCHEDULED",
      };
      const outboxEvent: OutboxEvent = {
        aggregateId: current.id,
        id: randomUUID(),
        occurredAt: updatedAt,
        payload: {
          assigneeId: current.assigneeId,
          blockedAt: current.blockedAt,
          blockedReviewAt: reviewAt,
          requestId: current.sourceRequestId,
          taskCode: current.code,
        },
        type: "task.blockage_review_scheduled",
      };
      return { auditEvent, notification, outboxEvent, task };
    };

    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                  responsible_division_id, source_request_id, ${taskDisplayProjection}
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = taskResult.rows[0] ? taskFromRow(taskResult.rows[0]) : undefined;
        if (
          current?.status !== "BLOCKED" || !current.blockedAt ||
          !sameInstant(current.updatedAt, input.expectedTaskUpdatedAt) ||
          !sameInstant(current.blockedAt, input.expectedBlockedAt) ||
          !sameNullableInstant(current.blockedReviewAt, input.expectedBlockedReviewAt)
        ) throw new TaskBlockageReviewConflictError();
        await input.authorizeTaskWrite(current, transaction);
        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request) throw new TaskBlockageReviewConflictError();
        const clock = await transaction.query<{ current_time: Date | string }>(
          `SELECT GREATEST(clock_timestamp(), $1::timestamptz + interval '1 millisecond') AS current_time`,
          [current.updatedAt],
        );
        const updatedAt = new Date(clock.rows[0]?.current_time ?? Date.now()).toISOString();
        if (Date.parse(input.reviewAt) <= Date.parse(updatedAt)) {
          throw new TaskBlockageReviewDeadlineError();
        }
        const result = build(current, request, updatedAt);
        const update = await transaction.query<TaskRow>(
          `UPDATE tasks SET payload = $2::jsonb, blocked_review_at = $3, updated_at = $4
           WHERE id = $1 AND updated_at = $5 AND payload->>'status' = 'BLOCKED'
             AND payload->>'blockedAt' = $6
             AND blocked_review_at IS NOT DISTINCT FROM $7::timestamptz
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [current.id, JSON.stringify(taskPayload(result.task)), result.task.blockedReviewAt,
            updatedAt, input.expectedTaskUpdatedAt, current.blockedAt,
            input.expectedBlockedReviewAt],
        );
        if (!update.rows[0]) throw new TaskBlockageReviewConflictError();
        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [result.auditEvent.id, result.auditEvent.actorId, result.auditEvent.action,
            result.auditEvent.resourceId, result.auditEvent.resourceType,
            result.auditEvent.occurredAt, JSON.stringify(result.auditEvent.metadata)],
        );
        await transaction.query(
          `INSERT INTO manager_notifications
             (id, task_id, location_id, notification_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          [result.notification.id, result.notification.taskId, result.notification.locationId,
            result.notification.type, JSON.stringify(result.notification), result.notification.createdAt],
        );
        await transaction.query(
          `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [result.outboxEvent.id, result.outboxEvent.aggregateId, result.outboxEvent.type,
            result.outboxEvent.occurredAt, JSON.stringify(result.outboxEvent.payload)],
        );
        return { ...result, task: taskFromRow(update.rows[0]) };
      });
    }

    const current = this.tasks.get(input.taskId);
    const request = current ? this.requests.get(current.sourceRequestId) : undefined;
    if (!current || !request || current.status !== "BLOCKED" || !current.blockedAt ||
      current.updatedAt !== input.expectedTaskUpdatedAt ||
      !sameInstant(current.blockedAt, input.expectedBlockedAt) ||
      !sameNullableInstant(current.blockedReviewAt, input.expectedBlockedReviewAt)) {
      throw new TaskBlockageReviewConflictError();
    }
    const authorized = input.authorizeTaskWrite(current);
    if (authorized) {
      await authorized;
      if (this.tasks.get(input.taskId) !== current || this.requests.get(request.id) !== request)
        throw new TaskBlockageReviewConflictError();
    }
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
    if (Date.parse(input.reviewAt) <= Date.parse(updatedAt)) throw new TaskBlockageReviewDeadlineError();
    const result = build(current, request, updatedAt);
    this.tasks.set(current.id, structuredClone(result.task));
    this.managerNotifications.set(result.notification.id, structuredClone(result.notification));
    return structuredClone(result);
  }

  async resumeTask(input: ResumeTaskPersistenceInput): Promise<TaskDto> {
    const dueAt = input.task.dueAt;
    if (!dueAt) throw new TaskResumeConflictError();

    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `UPDATE tasks
           SET payload = $2::jsonb, due_at = $3, blocked_review_at = NULL, updated_at = $4
           WHERE id = $1
             AND assignee_id = $5
             AND updated_at = $6
             AND payload->>'status' = 'BLOCKED'
             AND $3::timestamptz > now()
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [
            input.task.id,
            JSON.stringify(taskPayload(input.task)),
            dueAt,
            input.task.updatedAt,
            input.task.assigneeId,
            input.expectedTaskUpdatedAt,
          ],
        );
        const saved = taskResult.rows[0] ? taskFromRow(taskResult.rows[0]) : undefined;
        if (!saved) throw new TaskResumeConflictError();

        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          `UPDATE work_requests
           SET ${sourceRequestSyncSet}
           WHERE id = $1 AND updated_at = $4
           RETURNING payload`,
          [
            input.request.id,
            JSON.stringify(input.request),
            input.request.updatedAt,
            input.expectedRequestUpdatedAt,
          ],
        );
        if (!requestResult.rows[0]) throw new TaskResumeConflictError();

        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [
            input.auditEvent.id,
            input.auditEvent.actorId,
            input.auditEvent.action,
            input.auditEvent.resourceId,
            input.auditEvent.resourceType,
            input.auditEvent.occurredAt,
            JSON.stringify(input.auditEvent.metadata ?? {}),
          ],
        );
        await transaction.query(
          `INSERT INTO manager_notifications
             (id, task_id, location_id, notification_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          [
            input.notification.id,
            input.notification.taskId,
            input.notification.locationId,
            input.notification.type,
            JSON.stringify(input.notification),
            input.notification.createdAt,
          ],
        );
        await transaction.query(
          `INSERT INTO outbox_events
             (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [
            input.outboxEvent.id,
            input.outboxEvent.aggregateId,
            input.outboxEvent.type,
            input.outboxEvent.occurredAt,
            JSON.stringify(input.outboxEvent.payload),
          ],
        );
        return saved;
      });
    }

    const currentTask = this.tasks.get(input.task.id);
    const currentRequest = this.requests.get(input.request.id);
    if (
      !currentTask ||
      !currentRequest ||
      currentTask.assigneeId !== input.task.assigneeId ||
      currentTask.status !== "BLOCKED" ||
      currentTask.updatedAt !== input.expectedTaskUpdatedAt ||
      currentRequest.updatedAt !== input.expectedRequestUpdatedAt ||
      Date.parse(dueAt) <= Date.now()
    ) {
      throw new TaskResumeConflictError();
    }
    this.tasks.set(input.task.id, structuredClone(input.task));
    if (!this.linkedApprovals.has(input.request.id)) this.requests.set(input.request.id, structuredClone(input.request));
    this.managerNotifications.set(input.notification.id, structuredClone(input.notification));
    return structuredClone(input.task);
  }

  async decideResumePlan(
    input: ResumePlanDecisionPersistenceInput,
  ): Promise<ResumePlanDecisionPersistenceResult> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                  responsible_division_id, source_request_id, ${taskDisplayProjection}
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = taskResult.rows[0] ? taskFromRow(taskResult.rows[0]) : undefined;
        if (!current) throw new TaskResumePlanConflictError();
        await input.authorizeTaskWrite(current, transaction);

        const notificationResult = await transaction.query<PayloadRow<ManagerNotificationRecord>>(
          `SELECT payload FROM manager_notifications
           WHERE task_id = $1 AND notification_type = 'TASK_RESUMED'
           ORDER BY created_at DESC, id DESC
           LIMIT 1
           FOR UPDATE`,
          [input.taskId],
        );
        const notification = notificationResult.rows[0]?.payload;
        const snapshot = notification?.resumePlanSnapshot;
        if (
          !notification ||
          notification.id !== input.resumeNotificationId ||
          notification.taskId !== current.id ||
          notification.locationId !== current.locationId ||
          notification.type !== "TASK_RESUMED" ||
          notification.resumePlanDecision ||
          !snapshot ||
          !isUuid(snapshot.assigneeId) ||
          typeof snapshot.taskUpdatedAt !== "string" ||
          !notification.dueAt ||
          !Number.isFinite(Date.parse(notification.createdAt)) ||
          !Number.isFinite(Date.parse(notification.dueAt)) ||
          !Number.isFinite(Date.parse(snapshot.taskUpdatedAt)) ||
          current.status !== "IN_PROGRESS" ||
          current.assigneeId !== snapshot.assigneeId ||
          !sameInstant(current.dueAt, notification.dueAt) ||
          !sameInstant(current.updatedAt, snapshot.taskUpdatedAt) ||
          !sameInstant(input.expectedTaskUpdatedAt, snapshot.taskUpdatedAt)
        ) {
          throw new TaskResumePlanConflictError();
        }

        const clockResult = await transaction.query<{ current_time: Date | string }>(
          "SELECT clock_timestamp() AS current_time",
        );
        const databaseNow = new Date(clockResult.rows[0]?.current_time ?? Date.now()).getTime();
        const resultingDueAt = new Date(input.dueAt).toISOString();
        if (!Number.isFinite(databaseNow) || Date.parse(resultingDueAt) <= databaseNow) {
          throw new TaskResumePlanDeadlineError();
        }

        const assigneeChanged = input.assigneeId !== snapshot.assigneeId;
        const dueAtChanged = !sameInstant(resultingDueAt, notification.dueAt);
        let resultingAssigneeName = current.assigneeName;
        if (assigneeChanged) {
          const assigneeResult = await transaction.query<{ display_name: string; id: string }>(
            `SELECT id, display_name FROM users
             WHERE id = $1
               AND active = true
               AND location_ids @> $2::jsonb
               AND NOT roles @> '["EXTERNAL_PARTNER"]'::jsonb
             FOR UPDATE`,
            [input.assigneeId, JSON.stringify([current.locationId])],
          );
          const assignee = assigneeResult.rows[0];
          if (!assignee) throw new TaskResumePlanAssigneeError();
          resultingAssigneeName = assignee.display_name;
        }

        const decidedAt = new Date(
          Math.max(databaseNow, Date.parse(current.updatedAt) + 1),
        ).toISOString();
        const resultingTaskUpdatedAt =
          assigneeChanged || dueAtChanged ? decidedAt : current.updatedAt;
        let resultingTask = assigneeChanged
          ? reassignedTask(
              current,
              input.assigneeId,
              resultingAssigneeName,
              resultingDueAt,
              resultingTaskUpdatedAt,
            )
          : dueAtChanged
            ? { ...current, dueAt: resultingDueAt, updatedAt: resultingTaskUpdatedAt }
            : current;

        let updatedRequest: WorkRequestDto | undefined;
        if (assigneeChanged) {
          const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
            `SELECT ${requestReadProjection} FROM work_requests WHERE id = $1 FOR UPDATE`,
            [current.sourceRequestId],
          );
          const request = requestResult.rows[0]?.payload;
          if (!request || (request.status !== "IN_PROGRESS" && !(request.sourceTaskId && request.status === "APPROVED")) || request.assignedTaskId !== current.id) {
            throw new TaskResumePlanConflictError();
          }
          const requestUpdatedAt = new Date(
            Math.max(Date.parse(decidedAt), Date.parse(request.updatedAt) + 1),
          ).toISOString();
          updatedRequest = { ...request, status: "ASSIGNED", updatedAt: requestUpdatedAt };
        }

        if (assigneeChanged) await new TaskAssignmentCyclesRepository().assignmentIntent(transaction,current.id,input.actorId,true);
        if (assigneeChanged || dueAtChanged) {
          const updateResult = await transaction.query<TaskRow>(
            `UPDATE tasks
             SET assignee_id = $2, payload = $3::jsonb, due_at = $4, updated_at = $5
             WHERE id = $1
               AND updated_at = $6
               AND assignee_id = $7
               AND due_at = $8
               AND payload->>'status' = 'IN_PROGRESS'
             RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                       responsible_division_id, source_request_id, ${taskDisplayProjection}`,
            [
              current.id,
              resultingTask.assigneeId,
              JSON.stringify(taskPayload(resultingTask)),
              resultingDueAt,
              resultingTaskUpdatedAt,
              snapshot.taskUpdatedAt,
              snapshot.assigneeId,
              notification.dueAt,
            ],
          );
          if (!updateResult.rows[0]) throw new TaskResumePlanConflictError();
          // Return the same canonical display projection as other Task mutations.
          const display = updateResult.rows[0].display_metadata;
          resultingTask = {
            ...resultingTask,
            locationCode: display?.locationCode ?? null,
            locationName: display?.locationName ?? null,
            responsibleDivisionCode: display?.responsibleDivisionCode ?? null,
            responsibleDivisionName: display?.responsibleDivisionName ?? null,
          };
        }

        if (assigneeChanged) await recordAssignmentNotification(transaction, current.id);
        if (updatedRequest) {
          const requestUpdate = await transaction.query(
            `UPDATE work_requests
             SET ${sourceRequestSyncSet}
             WHERE id = $1
               AND (payload->>'status' = 'IN_PROGRESS' OR (source_task_id IS NOT NULL AND payload->>'status' = 'APPROVED'))
               AND payload->>'assignedTaskId' = $4
             RETURNING id`,
            [
              updatedRequest.id,
              JSON.stringify(updatedRequest),
              updatedRequest.updatedAt,
              current.id,
            ],
          );
          if (requestUpdate.rows.length !== 1) throw new TaskResumePlanConflictError();
        }

        const changes: Array<"ASSIGNEE" | "DUE_AT"> = [];
        if (assigneeChanged) changes.push("ASSIGNEE");
        if (dueAtChanged) changes.push("DUE_AT");
        const decisionStatus = changes.length === 0 ? "CONFIRMED" : "MODIFIED";
        const auditEvent: AuditEvent = {
          action: "task.resume_plan_decided",
          actorId: input.actorId,
          id: randomUUID(),
          metadata: {
            changes,
            decision: decisionStatus,
            previousAssigneeId: current.assigneeId,
            previousAssigneeName: current.assigneeName,
            previousDueAt: current.dueAt,
            previousTaskUpdatedAt: current.updatedAt,
            resultingAssigneeId: resultingTask.assigneeId,
            resultingAssigneeName: resultingTask.assigneeName,
            resultingDueAt,
            resultingTaskUpdatedAt,
            resumeNotificationId: notification.id,
            resumedAt: notification.createdAt,
            sourceRequestId: current.sourceRequestId,
          },
          occurredAt: decidedAt,
          resourceId: current.id,
          resourceType: "task",
        };
        const resumePlanDecision: TaskResumePlanDecisionDto = {
          decidedAt,
          decidedById: input.actorId,
          decidedByName: input.actorName,
          resultingAssigneeId: resultingTask.assigneeId,
          resultingAssigneeName: resultingTask.assigneeName,
          resultingDueAt,
          resultingTaskUpdatedAt,
          status: decisionStatus,
        };
        const updatedNotification: ManagerNotificationRecord = {
          ...notification,
          readAtByUserId: {
            ...notification.readAtByUserId,
            [input.actorId]: decidedAt,
          },
          resumePlanDecision,
        };

        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [
            auditEvent.id,
            auditEvent.actorId,
            auditEvent.action,
            auditEvent.resourceId,
            auditEvent.resourceType,
            auditEvent.occurredAt,
            JSON.stringify(auditEvent.metadata),
          ],
        );
        const notificationUpdate = await transaction.query(
          `UPDATE manager_notifications
           SET payload = $2::jsonb
           WHERE id = $1
             AND task_id = $3
             AND notification_type = 'TASK_RESUMED'
             AND NOT (payload ? 'resumePlanDecision')
           RETURNING id`,
          [notification.id, JSON.stringify(updatedNotification), current.id],
        );
        if (notificationUpdate.rows.length !== 1) throw new TaskResumePlanConflictError();

        const outboxEvent: OutboxEvent = assigneeChanged
          ? {
              aggregateId: current.id,
              id: randomUUID(),
              occurredAt: decidedAt,
              payload: {
                newAssigneeId: resultingTask.assigneeId,
                previousAssigneeId: current.assigneeId,
                requestId: current.sourceRequestId,
                resumeNotificationId: notification.id,
                taskCode: current.code,
                taskUpdatedAt: resultingTaskUpdatedAt,
              },
              type: "task.reassigned",
            }
          : dueAtChanged
            ? {
                aggregateId: current.id,
                id: randomUUID(),
                occurredAt: decidedAt,
                payload: {
                  assigneeId: current.assigneeId,
                  dueAt: resultingDueAt,
                  previousDueAt: current.dueAt,
                  requestId: current.sourceRequestId,
                  resumeNotificationId: notification.id,
                  taskCode: current.code,
                  taskUpdatedAt: resultingTaskUpdatedAt,
                },
                type: "task.deadline_updated",
              }
            : {
                aggregateId: current.id,
                id: randomUUID(),
                occurredAt: decidedAt,
                payload: {
                  assigneeId: current.assigneeId,
                  dueAt: resultingDueAt,
                  requestId: current.sourceRequestId,
                  resumeNotificationId: notification.id,
                  taskCode: current.code,
                  taskUpdatedAt: resultingTaskUpdatedAt,
                },
                type: "task.resume_plan_confirmed",
              };
        await transaction.query(
          `INSERT INTO outbox_events
             (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [
            outboxEvent.id,
            outboxEvent.aggregateId,
            outboxEvent.type,
            outboxEvent.occurredAt,
            JSON.stringify(outboxEvent.payload),
          ],
        );
        return {
          auditEvent,
          notification: updatedNotification,
          outboxEvent,
          task: resultingTask,
        };
      });
    }

    const current = this.tasks.get(input.taskId);
    if (current) {
      const authorized = input.authorizeTaskWrite(current);
      if (authorized) {
        await authorized;
        if (this.tasks.get(input.taskId) !== current) throw new TaskResumePlanConflictError();
      }
    }
    const notification = [...this.managerNotifications.values()]
      .filter((candidate) => candidate.taskId === input.taskId && candidate.type === "TASK_RESUMED")
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      )[0];
    const snapshot = notification?.resumePlanSnapshot;
    if (
      !current ||
      !notification ||
      notification.id !== input.resumeNotificationId ||
      notification.locationId !== current.locationId ||
      notification.resumePlanDecision ||
      !snapshot ||
      !isUuid(snapshot.assigneeId) ||
      typeof snapshot.taskUpdatedAt !== "string" ||
      !notification.dueAt ||
      !Number.isFinite(Date.parse(notification.createdAt)) ||
      !Number.isFinite(Date.parse(notification.dueAt)) ||
      !Number.isFinite(Date.parse(snapshot.taskUpdatedAt)) ||
      current.status !== "IN_PROGRESS" ||
      current.assigneeId !== snapshot.assigneeId ||
      !sameInstant(current.dueAt, notification.dueAt) ||
      !sameInstant(current.updatedAt, snapshot.taskUpdatedAt) ||
      !sameInstant(input.expectedTaskUpdatedAt, snapshot.taskUpdatedAt)
    ) {
      throw new TaskResumePlanConflictError();
    }
    const now = Date.now();
    const resultingDueAt = new Date(input.dueAt).toISOString();
    if (Date.parse(resultingDueAt) <= now) throw new TaskResumePlanDeadlineError();
    const assigneeChanged = input.assigneeId !== snapshot.assigneeId;
    const dueAtChanged = !sameInstant(resultingDueAt, notification.dueAt);
    const decidedAt = new Date(Math.max(now, Date.parse(current.updatedAt) + 1)).toISOString();
    const resultingTaskUpdatedAt = assigneeChanged || dueAtChanged ? decidedAt : current.updatedAt;
    const resultingTask = assigneeChanged
      ? reassignedTask(
          current,
          input.assigneeId,
          input.assigneeName,
          resultingDueAt,
          resultingTaskUpdatedAt,
        )
      : dueAtChanged
        ? { ...current, dueAt: resultingDueAt, updatedAt: resultingTaskUpdatedAt }
        : current;
    let updatedRequest: WorkRequestDto | undefined;
    if (assigneeChanged) {
      const request = this.requests.get(current.sourceRequestId);
      if (!request || (request.status !== "IN_PROGRESS" && !(request.sourceTaskId && request.status === "APPROVED")) || request.assignedTaskId !== current.id) {
        throw new TaskResumePlanConflictError();
      }
      updatedRequest = { ...request, status: "ASSIGNED", updatedAt: decidedAt };
    }
    const changes: Array<"ASSIGNEE" | "DUE_AT"> = [];
    if (assigneeChanged) changes.push("ASSIGNEE");
    if (dueAtChanged) changes.push("DUE_AT");
    const decisionStatus = changes.length === 0 ? "CONFIRMED" : "MODIFIED";
    const auditEvent: AuditEvent = {
      action: "task.resume_plan_decided",
      actorId: input.actorId,
      id: randomUUID(),
      metadata: {
        changes,
        decision: decisionStatus,
        previousAssigneeId: current.assigneeId,
        previousAssigneeName: current.assigneeName,
        previousDueAt: current.dueAt,
        previousTaskUpdatedAt: current.updatedAt,
        resultingAssigneeId: resultingTask.assigneeId,
        resultingAssigneeName: resultingTask.assigneeName,
        resultingDueAt,
        resultingTaskUpdatedAt,
        resumeNotificationId: notification.id,
        resumedAt: notification.createdAt,
        sourceRequestId: current.sourceRequestId,
      },
      occurredAt: decidedAt,
      resourceId: current.id,
      resourceType: "task",
    };
    const updatedNotification: ManagerNotificationRecord = {
      ...notification,
      readAtByUserId: { ...notification.readAtByUserId, [input.actorId]: decidedAt },
      resumePlanDecision: {
        decidedAt,
        decidedById: input.actorId,
        decidedByName: input.actorName,
        resultingAssigneeId: resultingTask.assigneeId,
        resultingAssigneeName: resultingTask.assigneeName,
        resultingDueAt,
        resultingTaskUpdatedAt,
        status: decisionStatus,
      },
    };
    const outboxEvent: OutboxEvent = assigneeChanged
      ? {
          aggregateId: current.id,
          id: randomUUID(),
          occurredAt: decidedAt,
          payload: {
            newAssigneeId: resultingTask.assigneeId,
            previousAssigneeId: current.assigneeId,
            requestId: current.sourceRequestId,
            resumeNotificationId: notification.id,
            taskCode: current.code,
            taskUpdatedAt: resultingTaskUpdatedAt,
          },
          type: "task.reassigned",
        }
      : dueAtChanged
        ? {
            aggregateId: current.id,
            id: randomUUID(),
            occurredAt: decidedAt,
            payload: {
              assigneeId: current.assigneeId,
              dueAt: resultingDueAt,
              previousDueAt: current.dueAt,
              requestId: current.sourceRequestId,
              resumeNotificationId: notification.id,
              taskCode: current.code,
              taskUpdatedAt: resultingTaskUpdatedAt,
            },
            type: "task.deadline_updated",
          }
        : {
            aggregateId: current.id,
            id: randomUUID(),
            occurredAt: decidedAt,
            payload: {
              assigneeId: current.assigneeId,
              dueAt: resultingDueAt,
              requestId: current.sourceRequestId,
              resumeNotificationId: notification.id,
              taskCode: current.code,
              taskUpdatedAt: resultingTaskUpdatedAt,
            },
            type: "task.resume_plan_confirmed",
          };
    if (assigneeChanged || dueAtChanged) this.tasks.set(current.id, structuredClone(resultingTask));
    if (updatedRequest && !this.linkedApprovals.has(updatedRequest.id)) this.requests.set(updatedRequest.id, structuredClone(updatedRequest));
    this.managerNotifications.set(notification.id, structuredClone(updatedNotification));
    return {
      auditEvent,
      notification: structuredClone(updatedNotification),
      outboxEvent,
      task: structuredClone(resultingTask),
    };
  }

  private reassignmentFingerprint(assigneeId: string, dueAt: string): string {
    return createHash("sha256").update(JSON.stringify({assigneeId,dueAt:new Date(dueAt).toISOString()})).digest("hex");
  }

  private async authorizeReassignmentActor(tx: DatabaseTransaction, task: TaskDto, actorId: string): Promise<void> {
    const denied=()=>new ForbiddenException({error:"management_scope_forbidden",message:"Nu ai autoritate managerială pentru acest task."});
    try {
      const actor=(await tx.query<{roles:string[];active:boolean;location_ids:string[]}>(
        "SELECT roles,active,location_ids FROM users WHERE id=$1 FOR SHARE",[actorId])).rows[0];
      if (!actor?.active || !actor.location_ids.includes(task.locationId)) throw denied();
      if (actor.roles.includes("EXECUTIVE_MANAGER")) return;
      if (!actor.roles.includes("DIVISION_MANAGER") || !task.responsibleDivisionId) throw denied();
      await tx.query("SELECT id FROM public.user_management_scopes WHERE user_id=$1 AND location_id=$2 AND division_id=$3 FOR SHARE",[actorId,task.locationId,task.responsibleDivisionId]);
      const scope=await tx.query(`SELECT 1 FROM public.user_management_scopes s JOIN locations l ON l.id=s.location_id AND l.active
        JOIN divisions d ON d.id=s.division_id AND d.active JOIN location_divisions m ON m.location_id=l.id AND m.division_id=d.id AND m.active
        WHERE s.user_id=$1 AND s.location_id=$2 AND s.division_id=$3 AND s.active
        FOR SHARE OF s,l,d,m`,[actorId,task.locationId,task.responsibleDivisionId]);
      if (!scope.rows.length) throw denied();
    } catch {throw denied();}
  }

  private async replayReassignment(tx: DatabaseTransaction, id: string, actorId: string, taskId: string, fingerprint: string): Promise<TaskDto|undefined> {
    const prior=(await tx.query<{actor_id:string;task_id:string;payload_fingerprint:string;state:string;result:TaskDto|null}>(
      "SELECT actor_id,task_id,payload_fingerprint,state,result FROM task_reassignment_operations WHERE id=$1",[id])).rows[0];
    if (!prior) return undefined;
    if (prior.actor_id!==actorId || prior.task_id!==taskId || prior.payload_fingerprint!==fingerprint)
      throw new ConflictException({error:"reassignment_idempotency_conflict"});
    if (prior.state === "ABORTED") throw new ConflictException({error:"reassignment_operation_aborted"});
    if (prior.state !== "COMPLETED" || !prior.result) throw new ServiceUnavailableException({error:"reassignment_operation_unavailable"});
    return prior.result;
  }

  async reconcileReassignment(
    input: {operationId:string;actorId:string;taskId:string;assigneeId:string;dueAt:string},
    authorize: AuthorizedTaskWrite["authorizeTaskWrite"],
  ): Promise<{operationId:string;state:"COMPLETED"|"ABORTED"}> {
    if (!this.database?.enabled) throw new ServiceUnavailableException({error:"reassignment_operation_requires_persistence"});
    return this.database.transaction(async tx => {
      // Shared order with execution: Task -> sorted user rows -> authority ->
      // globally unique operation ID. The Task lock fences even executions
      // that passed service validation before this transaction began.
      const task = await this.findTaskById(input.taskId,tx,true);
      if (!task) throw new NotFoundException();
      await authorize(task,tx);
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[input.actorId]);
      await this.authorizeReassignmentActor(tx,task,input.actorId);
      const fingerprint=this.reassignmentFingerprint(input.assigneeId,input.dueAt);
      await tx.query(`INSERT INTO task_reassignment_operations(id,task_id,actor_id,payload_fingerprint,state,aborted_at)
        VALUES($1,$2,$3,$4,'ABORTED',clock_timestamp()) ON CONFLICT DO NOTHING`,
      [input.operationId,input.taskId,input.actorId,fingerprint]);
      const operation=(await tx.query<{actor_id:string;task_id:string;payload_fingerprint:string;state:string}>(
        "SELECT actor_id,task_id,payload_fingerprint,state FROM task_reassignment_operations WHERE id=$1",[input.operationId])).rows[0];
      if (!operation || operation.actor_id!==input.actorId || operation.task_id!==input.taskId || operation.payload_fingerprint!==fingerprint)
        throw new ConflictException({error:"reassignment_idempotency_conflict"});
      if (operation.state!=="COMPLETED" && operation.state!=="ABORTED")
        throw new ServiceUnavailableException({error:"reassignment_operation_unavailable"});
      // A receipt, never the historical Task DTO. Callers refresh through the
      // existing authorized Task read after either terminal outcome.
      return {operationId:input.operationId,state:operation.state};
    });
  }

  async findReassignmentReplay(input:{operationId:string;actorId:string;taskId:string;assigneeId:string;dueAt:string}, authorize: AuthorizedTaskWrite["authorizeTaskWrite"]): Promise<TaskDto|undefined> {
    if (!this.database?.enabled) throw new ServiceUnavailableException({error:"reassignment_operation_requires_persistence"});
    if (!(await this.database.query("SELECT 1 FROM task_reassignment_operations WHERE id=$1",[input.operationId])).rows.length) return undefined;
    return this.database.transaction(async tx=>{
      const task=await this.findTaskById(input.taskId,tx,true);
      if (!task) throw new NotFoundException();
      await authorize(task,tx);
      await this.authorizeReassignmentActor(tx,task,input.actorId);
      return this.replayReassignment(tx,input.operationId,input.actorId,input.taskId,this.reassignmentFingerprint(input.assigneeId,input.dueAt));
    });
  }

  async reassignTask(input: ReassignTaskPersistenceInput): Promise<TaskDto> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const currentResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                  responsible_division_id, source_request_id, ${taskDisplayProjection}
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = currentResult.rows[0] ? taskFromRow(currentResult.rows[0]) : undefined;
        if (!current) throw new TaskReassignmentConflictError();
        await input.authorizeTaskWrite(current,transaction);
        await transaction.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[[...new Set([input.actorId,input.assigneeId])].sort()]);
        await this.authorizeReassignmentActor(transaction,current,input.actorId);
        if (!input.operationId) throw new ConflictException({error:"reassignment_operation_id_required"});
        const fingerprint=this.reassignmentFingerprint(input.assigneeId,input.dueAt);
        const replay=await this.replayReassignment(transaction,input.operationId,input.actorId,input.taskId,fingerprint);
        if (replay) return replay;
        const inserted=await transaction.query(`INSERT INTO task_reassignment_operations(id,task_id,actor_id,payload_fingerprint)
          VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,[input.operationId,input.taskId,input.actorId,fingerprint]);
        if (!inserted.rows.length) return (await this.replayReassignment(transaction,input.operationId,input.actorId,input.taskId,fingerprint))!;
        if (
          !sameInstant(current.updatedAt, input.expectedTaskUpdatedAt) ||
          !["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(current.status)
        ) {
          throw new TaskReassignmentConflictError();
        }

        const notificationResult = await transaction.query<PayloadRow<ManagerNotificationRecord>>(
          `SELECT payload FROM manager_notifications
           WHERE task_id = $1 AND notification_type = 'TASK_RESUMED'
           ORDER BY created_at DESC, id DESC
           LIMIT 1
           FOR UPDATE`,
          [input.taskId],
        );
        if (hasCurrentResumePlanReassignmentLock(current, notificationResult.rows[0]?.payload)) {
          throw new TaskResumePlanLockedError();
        }

        const assigneeResult = await transaction.query<{ display_name: string; id: string }>(
          `SELECT id, display_name FROM users
           WHERE id = $1
             AND active = true
             AND location_ids @> $2::jsonb
             AND NOT roles @> '["EXTERNAL_PARTNER"]'::jsonb
           FOR UPDATE`,
          [input.assigneeId, JSON.stringify([current.locationId])],
        );
        const assignee = assigneeResult.rows[0];
        if (!assignee) throw new TaskReassignmentAssigneeError();

        // Classification does not bump updatedAt: validate the row locked above,
        // using this same transaction, before any reassignment write.
        await input.validateEligibility(current, transaction);

        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request) throw new TaskReassignmentConflictError();
        const clock=(await transaction.query<{changed_at:Date|string}>(
          "SELECT GREATEST($1::timestamptz,clock_timestamp(),$2::timestamptz+interval '1 millisecond') AS changed_at",
          [input.updatedAt,current.updatedAt])).rows[0];
        if (!clock) throw new Error("Reassignment clock unavailable");
        const changedAt=new Date(clock.changed_at).toISOString();
        const reassigned = reassignedTask(
          current,
          assignee.id,
          assignee.display_name,
          input.dueAt,
          changedAt,
        );
        const updatedRequest: WorkRequestDto = {
          ...request,
          status: "ASSIGNED",
          updatedAt: changedAt,
        };

        await new TaskAssignmentCyclesRepository().assignmentIntent(transaction,current.id,input.actorId,true);
        const updateResult = await transaction.query<TaskRow>(
          `UPDATE tasks
           SET assignee_id = $2, payload = $3::jsonb, due_at = $4,
               blocked_review_at = NULL, updated_at = $5
           WHERE id = $1 AND updated_at = $6
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [
            reassigned.id,
            reassigned.assigneeId,
            JSON.stringify(taskPayload(reassigned)),
            reassigned.dueAt ?? null,
            reassigned.updatedAt,
            input.expectedTaskUpdatedAt,
          ],
        );
        const saved = updateResult.rows[0] ? taskFromRow(updateResult.rows[0]) : undefined;
        if (!saved) throw new TaskReassignmentConflictError();
        await recordAssignmentNotification(transaction, saved.id);

        const requestUpdate = await transaction.query(
          `UPDATE work_requests
           SET ${sourceRequestSyncSet}
           WHERE id = $1
           RETURNING id`,
          [updatedRequest.id, JSON.stringify(updatedRequest), updatedRequest.updatedAt],
        );
        if (requestUpdate.rows.length !== 1) throw new TaskReassignmentConflictError();

        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, 'task.reassigned', $3, 'task', $4, $5::jsonb)`,
          [
            randomUUID(),
            input.actorId,
            current.id,
            changedAt,
            JSON.stringify({
              previousAssigneeId: current.assigneeId,
              previousAssigneeName: current.assigneeName,
              previousBlockReason: current.blockReason,
              previousDueAt: current.dueAt,
              previousStatus: current.status,
              newAssigneeId: assignee.id,
              newAssigneeName: assignee.display_name,
              newDueAt: input.dueAt,
            }),
          ],
        );
        await transaction.query(
          `INSERT INTO outbox_events
             (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, 'task.reassigned', $3, $4::jsonb)`,
          [
            randomUUID(),
            saved.id,
            changedAt,
            JSON.stringify({
              newAssigneeId: saved.assigneeId,
              previousAssigneeId: current.assigneeId,
              requestId: current.sourceRequestId,
              taskCode: current.code,
              taskUpdatedAt: saved.updatedAt,
            }),
          ],
        );
        await transaction.query("UPDATE task_reassignment_operations SET state='COMPLETED',result=$2::jsonb,completed_at=clock_timestamp() WHERE id=$1",[input.operationId,JSON.stringify(saved)]);
        return saved;
      });
    }
    const outcome = await this.withTaskForUpdate(input.taskId, async (current) => {
      // No writes occur until all checks pass. Return failures out of the lock
      // so its rollback cannot overwrite a concurrent in-memory lifecycle write.
      try {
        if (
          !current ||
          current.updatedAt !== input.expectedTaskUpdatedAt ||
          !["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(current.status)
        ) {
          throw new TaskReassignmentConflictError();
        }
        const assertResumePlanUnlocked = (): void => {
          const notification = [...this.managerNotifications.values()]
            .filter((candidate) => candidate.taskId === input.taskId && candidate.type === "TASK_RESUMED")
            .sort(
              (left, right) =>
                right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
            )[0];
          if (hasCurrentResumePlanReassignmentLock(current, notification)) {
            throw new TaskResumePlanLockedError();
          }
        };
        assertResumePlanUnlocked();
        const beforeValidation = this.tasks.get(input.taskId);
        const authorized = input.authorizeTaskWrite(current);
        if (authorized) await authorized;
        await input.validateEligibility(current);
        if (this.tasks.get(input.taskId) !== beforeValidation) {
          throw new TaskReassignmentConflictError();
        }
        // Confirmation can change only the notification while eligibility awaits.
        // Re-read it synchronously; no await may separate this check from the write.
        assertResumePlanUnlocked();
        const reassigned = reassignedTask(
          current,
          input.assigneeId,
          input.assigneeName,
          input.dueAt,
          input.updatedAt,
        );
        this.tasks.set(reassigned.id, structuredClone(reassigned));
        return { task: this.memoryTaskProjection(reassigned) };
      } catch (error) {
        return { error };
      }
    });
    if ("error" in outcome) throw outcome.error;
    return outcome.task;
  }

  async clarifyBlockedTask(
    input: BlockedTaskClarificationPersistenceInput,
  ): Promise<BlockedTaskClarificationPersistenceResult> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const currentResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, blocked_review_at, assignee_id, location_id,
                  responsible_division_id, source_request_id, ${taskDisplayProjection}
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = currentResult.rows[0] ? taskFromRow(currentResult.rows[0]) : undefined;
        if (!current) throw new TaskReassignmentConflictError();
        await input.authorizeTaskWrite(current, transaction);

        const priorEvent = await transaction.query<{ payload_fingerprint: string | null }>(
          `SELECT payload_fingerprint FROM task_operational_events
           WHERE actor_id=$1 AND task_id=$2 AND event_type='BLOCKED_CLARIFICATION' AND idempotency_key=$3
           FOR UPDATE`,
          [input.actorId, input.taskId, input.idempotencyKey],
        );
        if (priorEvent.rows[0]) {
          if (priorEvent.rows[0].payload_fingerprint !== input.payloadFingerprint) {
            throw new TaskClarificationIdempotencyConflictError();
          }
          return { replayed: true, task: current };
        }
        if (current.status !== "BLOCKED" || !sameInstant(current.updatedAt, input.expectedTaskUpdatedAt)) {
          throw new TaskReassignmentConflictError();
        }

        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request) throw new TaskReassignmentConflictError();

        let nextAssigneeId = current.assigneeId;
        let nextAssigneeName = current.assigneeName;
        if (input.action === "REASSIGN") {
          const notificationResult = await transaction.query<PayloadRow<ManagerNotificationRecord>>(
            `SELECT payload FROM manager_notifications WHERE task_id=$1 AND notification_type='TASK_RESUMED'
             ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
            [current.id],
          );
          if (hasCurrentResumePlanReassignmentLock(current, notificationResult.rows[0]?.payload)) {
            throw new TaskResumePlanLockedError();
          }
          if (!input.assigneeId || !input.assigneeName || !input.dueAt || !input.validateEligibility) {
            throw new TaskReassignmentConflictError();
          }
          const assigneeResult = await transaction.query<{ display_name: string; id: string }>(
            `SELECT id, display_name FROM users
             WHERE id=$1 AND active=true AND location_ids @> $2::jsonb
               AND NOT roles @> '["EXTERNAL_PARTNER"]'::jsonb FOR UPDATE`,
            [input.assigneeId, JSON.stringify([current.locationId])],
          );
          const assignee = assigneeResult.rows[0];
          if (!assignee) throw new TaskReassignmentAssigneeError();
          await input.validateEligibility(current, transaction);
          nextAssigneeId = assignee.id;
          nextAssigneeName = assignee.display_name;
        }

        const clock = await transaction.query<{ current_time: Date | string }>(
          `SELECT GREATEST(clock_timestamp(), $1::timestamptz + interval '1 millisecond',
             $2::timestamptz + interval '1 millisecond') AS current_time`,
          [current.updatedAt, request.updatedAt],
        );
        const changedAt = new Date(clock.rows[0]?.current_time ?? Date.now()).toISOString();
        const updated = input.action === "CONTINUE"
          ? { ...current, dueAt: this.continuationDeadline(current, input.dueAt, changedAt), blockedReviewAt: null, seenAt: current.seenAt ?? changedAt, status: "IN_PROGRESS" as const, updatedAt: changedAt }
          : reassignedTask(current, nextAssigneeId, nextAssigneeName, input.dueAt!, changedAt);
        const updatedRequest: WorkRequestDto = { ...request, status: input.action === "CONTINUE" ? "IN_PROGRESS" : "ASSIGNED", updatedAt: changedAt };
        if (input.action === "REASSIGN") await new TaskAssignmentCyclesRepository().assignmentIntent(transaction,current.id,input.actorId,true);
        const taskUpdate = await transaction.query<TaskRow>(
          `UPDATE tasks SET assignee_id=$2, payload=$3::jsonb, due_at=$4, blocked_review_at=NULL, updated_at=$5
           WHERE id=$1 AND updated_at=$6 AND payload->>'status'='BLOCKED'
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [updated.id, updated.assigneeId, JSON.stringify(taskPayload(updated)), updated.dueAt ?? null, changedAt, input.expectedTaskUpdatedAt],
        );
        const saved = taskUpdate.rows[0] ? taskFromRow(taskUpdate.rows[0]) : undefined;
        if (!saved) throw new TaskReassignmentConflictError();
        if (input.action === "REASSIGN") await recordAssignmentNotification(transaction, saved.id);
        const requestUpdate = await transaction.query(
          `UPDATE work_requests SET ${sourceRequestSyncSet} WHERE id=$1 AND updated_at=$4 RETURNING id`,
          [request.id, JSON.stringify(updatedRequest), changedAt, request.updatedAt],
        );
        if (requestUpdate.rows.length !== 1) throw new TaskReassignmentConflictError();

        await transaction.query(
          `INSERT INTO task_operational_events
             (id,task_id,event_type,actor_id,instruction_text,follow_up_task_id,idempotency_key,payload_fingerprint,created_at)
           VALUES ($1,$2,'BLOCKED_CLARIFICATION',$3,$4,NULL,$5,$6,$7)`,
          [input.eventId, current.id, input.actorId, input.instructionText, input.idempotencyKey, input.payloadFingerprint, changedAt],
        );
        const auditAction = input.action === "CONTINUE"
          ? "task.blocked_clarification_continued" : "task.blocked_clarification_reassigned";
        await transaction.query(
          `INSERT INTO audit_events (id,actor_id,action,resource_id,resource_type,occurred_at,metadata)
           VALUES ($1,$2,$3,$4,'task',$5,$6::jsonb)`,
          [randomUUID(), input.actorId, auditAction, current.id, changedAt, JSON.stringify({
            operationalEventId: input.eventId,
            clarification: input.instructionText,
            previousAssigneeId: current.assigneeId,
            previousDueAt: current.dueAt,
            ...(input.action === "CONTINUE" && input.dueAt ? { newDueAt: saved.dueAt } : {}),
            ...(input.action === "REASSIGN" ? { newAssigneeId: saved.assigneeId, newAssigneeName: saved.assigneeName, newDueAt: saved.dueAt } : {}),
          })],
        );
        const outboxType = input.action === "REASSIGN" ? "task.reassigned" : "task.blocked_clarification";
        await transaction.query(
          `INSERT INTO outbox_events (id,aggregate_id,event_type,occurred_at,payload)
           VALUES ($1,$2,$3,$4,$5::jsonb)`,
          [randomUUID(), saved.id, outboxType, changedAt, JSON.stringify(
            input.action === "REASSIGN"
              ? { newAssigneeId: saved.assigneeId, previousAssigneeId: current.assigneeId, requestId: current.sourceRequestId, taskCode: current.code, taskUpdatedAt: saved.updatedAt }
              : { assigneeId: saved.assigneeId, requestId: current.sourceRequestId, taskCode: current.code, taskUpdatedAt: saved.updatedAt },
          )],
        );
        return { replayed: false, task: saved };
      });
    }

    const idempotencyId = `${input.actorId}:${input.taskId}:${input.idempotencyKey}`;
    const prior = this.blockedClarificationIdempotency.get(idempotencyId);
    if (prior) {
      if (prior.fingerprint !== input.payloadFingerprint) throw new TaskClarificationIdempotencyConflictError();
      const replay = this.tasks.get(prior.taskId);
      if (!replay) throw new TaskReassignmentConflictError();
      return { replayed: true, task: this.memoryTaskProjection(replay) };
    }
    const outcome = await this.withTaskForUpdate(input.taskId, async (current) => {
      try {
        if (!current || current.status !== "BLOCKED" || current.updatedAt !== input.expectedTaskUpdatedAt) {
          throw new TaskReassignmentConflictError();
        }
        const authorized = input.authorizeTaskWrite(current);
        if (authorized) await authorized;
        let saved: TaskDto;
        const changedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
        if (input.action === "CONTINUE") {
          saved = { ...current, dueAt: this.continuationDeadline(current, input.dueAt, changedAt), blockedReviewAt: null, seenAt: current.seenAt ?? changedAt, status: "IN_PROGRESS", updatedAt: changedAt };
        } else {
          if (!input.assigneeId || !input.assigneeName || !input.dueAt || !input.validateEligibility) {
            throw new TaskReassignmentConflictError();
          }
          await input.validateEligibility(current);
          saved = reassignedTask(current, input.assigneeId, input.assigneeName, input.dueAt, changedAt);
        }
        const request = this.requests.get(current.sourceRequestId);
        if (!request) throw new TaskReassignmentConflictError();
        this.tasks.set(saved.id, structuredClone(saved));
        if (!this.linkedApprovals.has(request.id)) this.requests.set(request.id, structuredClone({ ...request,
          status: input.action === "CONTINUE" ? "IN_PROGRESS" : "ASSIGNED", updatedAt: changedAt }));
        this.blockedClarificationIdempotency.set(idempotencyId, { fingerprint: input.payloadFingerprint, taskId: saved.id });
        return { task: this.memoryTaskProjection(saved) };
      } catch (error) {
        return { error };
      }
    });
    if ("error" in outcome) throw outcome.error;
    return { replayed: false, task: outcome.task };
  }

  async adminCloseTask(input: AdminCloseTaskPersistenceInput): Promise<TaskDto> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const current = await this.findTaskById(input.taskId, transaction, true);
        if (!current || !["ASSIGNED", "BLOCKED"].includes(current.status) ||
          !sameInstant(current.updatedAt, input.expectedTaskUpdatedAt)) {
          throw new TaskAdminClosureConflictError();
        }
        await input.authorizeTaskWrite(current, transaction);
        await this.assertCompletionGate(current.id, transaction);
        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request) throw new TaskAdminClosureConflictError();
        const clock = await transaction.query<{ current_time: Date | string }>(
          `SELECT GREATEST(clock_timestamp(), $1::timestamptz + interval '1 millisecond',
             $2::timestamptz + interval '1 millisecond') AS current_time`,
          [current.updatedAt, request.updatedAt],
        );
        const closedAt = new Date(clock.rows[0]?.current_time ?? Date.now()).toISOString();
        const closed: TaskDto = {
          ...current,
          blockedReviewAt: null,
          closedAt,
          closedById: input.actorId,
          closureReason: input.closureReason,
          status: "ADMIN_CLOSED",
          updatedAt: closedAt,
        };
        const updatedRequest: WorkRequestDto = {
          ...request,
          administrativeClosureReason: input.closureReason,
          administrativelyClosedById: input.actorId,
          closedAt,
          status: "CLOSED",
          updatedAt: closedAt,
          verifiedById: input.actorId,
        };
        const update = await transaction.query<TaskRow>(
          `UPDATE tasks SET payload = $2::jsonb, blocked_review_at = NULL, updated_at = $3
           WHERE id = $1 AND updated_at = $4 AND payload->>'status' IN ('ASSIGNED', 'BLOCKED')
           RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                     responsible_division_id, source_request_id, ${taskDisplayProjection}`,
          [current.id, JSON.stringify(taskPayload(closed)), closedAt, input.expectedTaskUpdatedAt],
        );
        if (!update.rows[0]) throw new TaskAdminClosureConflictError();
        const requestUpdate = await transaction.query(
          `UPDATE work_requests SET ${sourceRequestSyncSet}
           WHERE id = $1 AND updated_at = $4 RETURNING id`,
          [request.id, JSON.stringify(updatedRequest), closedAt, request.updatedAt],
        );
        if (requestUpdate.rows.length !== 1) throw new TaskAdminClosureConflictError();
        await transaction.query(
          `INSERT INTO audit_events
             (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
           VALUES ($1, $2, 'task.admin_closed', $3, 'task', $4, $5::jsonb)`,
          [randomUUID(), input.actorId, current.id, closedAt, JSON.stringify({
            assigneeId: current.assigneeId,
            assigneeName: current.assigneeName,
            blockReason: current.blockReason,
            closedAt,
            closedById: input.actorId,
            closureReason: input.closureReason,
            dueAt: current.dueAt,
            previousStatus: current.status,
            sourceRequestId: current.sourceRequestId,
            taskId: current.id,
          })],
        );
        const notification: ManagerNotificationRecord = {
          assigneeName: current.assigneeName,
          createdAt: closedAt,
          id: randomUUID(),
          locationId: current.locationId,
          message: `Task închis administrativ: ${input.closureReason}`,
          readAtByUserId: { [input.actorId]: closedAt },
          requestCode: request.code,
          requestId: request.id,
          taskCode: current.code,
          taskId: current.id,
          title: current.title,
          type: "TASK_ADMIN_CLOSED",
        };
        await transaction.query(
          `INSERT INTO manager_notifications
             (id, task_id, location_id, notification_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          [notification.id, notification.taskId, notification.locationId,
            notification.type, JSON.stringify(notification), closedAt],
        );
        await transaction.query(
          `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $2, 'task.admin_closed', $3, $4::jsonb)`,
          [randomUUID(), current.id, closedAt, JSON.stringify({
            assigneeId: current.assigneeId,
            closedAt,
            closedById: input.actorId,
            closureReason: input.closureReason,
            requestId: request.id,
            taskCode: current.code,
            taskUpdatedAt: closedAt,
          })],
        );
        return taskFromRow(update.rows[0]);
      });
    }
    return this.withTaskForUpdate(input.taskId, async () => {
    const current = this.tasks.get(input.taskId);
    if (!current || current.updatedAt !== input.expectedTaskUpdatedAt ||
      !["ASSIGNED", "BLOCKED"].includes(current.status)) {
      throw new TaskAdminClosureConflictError();
    }
    const authorized = input.authorizeTaskWrite(current);
    if (authorized) {
      await authorized;
      if (this.tasks.get(input.taskId) !== current) throw new TaskAdminClosureConflictError();
    }
    const closedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
    await this.assertCompletionGate(current.id);
    if (this.tasks.get(input.taskId) !== current) throw new TaskAdminClosureConflictError();
    const closed: TaskDto = { ...current, blockedReviewAt: null, closedAt,
      closedById: input.actorId, closureReason: input.closureReason,
      status: "ADMIN_CLOSED", updatedAt: closedAt };
    this.tasks.set(current.id, structuredClone(closed));
    return structuredClone(closed);
    }, false);
  }

  async updateTaskAfterResolution(
    task: TaskDto,
    transaction?: DatabaseTransaction,
  ): Promise<TaskDto> {
    const persist = async (currentTransaction: DatabaseTransaction | undefined): Promise<TaskDto> => {
      if (task.managerDecision === "CLOSED") {
        await this.assertCompletionGate(task.id, currentTransaction);
      }
      const saved = await this.writeTaskAfterResolution(task, currentTransaction);
      if (saved.status === "RESOLVED" && saved.managerDecision === "CLOSED") {
        await this.fulfillmentCompleted(saved, currentTransaction);
      }
      return saved;
    };
    if (transaction) return persist(transaction);
    return this.withTaskForUpdate(task.id, (_current, currentTransaction) =>
      persist(currentTransaction), false);
  }

  private async fulfillmentCompleted(task: TaskDto, transaction?: DatabaseTransaction): Promise<void> {
    let approvalId: string | undefined;
    if (this.database?.enabled) {
      if (!transaction) throw new Error("Fulfillment completion requires transaction");
      // CAS and this marker/event share the Task transaction. The marker also deduplicates
      // any future retry; neither reads nor restart paths publish completion.
      const result = await transaction.query<{id:string}>(`UPDATE work_requests wr
        SET payload=(wr.payload - 'decisionReadAt') || jsonb_build_object('fulfillmentCompletedAt',$2::text)
        FROM tasks t WHERE t.id=$1 AND t.fulfillment_approval_id=wr.id AND t.source_request_id=wr.id
          AND t.location_id=wr.approval_location_id AND wr.source_task_id IS NOT NULL
          AND wr.payload->>'status'='APPROVED' AND NOT (wr.payload ? 'fulfillmentCompletedAt')
        RETURNING wr.id`, [task.id,task.updatedAt]);
      approvalId = result.rows[0]?.id;
    } else {
      const approval = [...this.linkedApprovals.values()].find(a => a.fulfillmentTask?.id === task.id);
      const request = approval && this.requests.get(approval.id);
      if (approval?.status === "APPROVED" && request && !request.fulfillmentCompletedAt) {
        const { decisionReadAt: _read, ...unread } = request;
        this.requests.set(approval.id, { ...unread, fulfillmentCompletedAt: task.updatedAt });
        approvalId = approval.id;
      }
    }
    if (approvalId) await this.publishLinkedEvents([{ id: randomUUID(), aggregateId: approvalId,
      occurredAt: task.updatedAt, type: "request.fulfillment_completed", payload: { taskId: task.id } }], transaction);
  }

  async markLinkedDecisionRead(request: WorkRequestDto): Promise<WorkRequestDto> {
    const now = new Date().toISOString();
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(`UPDATE work_requests
        SET payload=payload || jsonb_build_object('decisionReadAt',$3::text)
        WHERE id=$1 AND reporter_id=$2 AND source_task_id IS NOT NULL
          AND payload->>'status' IN ('APPROVED','REJECTED')
          AND (payload->>'fulfillmentCompletedAt') IS NOT DISTINCT FROM $4
        RETURNING ${requestReadProjection}`, [request.id,request.reporterId,now,request.fulfillmentCompletedAt ?? null]);
      return result.rows[0]?.payload ?? (await this.findById(request.id)) ?? request;
    }
    const current = this.requests.get(request.id);
    if (!current) return request;
    const saved = { ...current, decisionReadAt: now };
    this.requests.set(request.id,saved);
    return structuredClone(saved);
  }

  private async writeTaskAfterResolution(task: TaskDto, transaction?: DatabaseTransaction): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskRow>(
        `UPDATE tasks
         SET payload = $2::jsonb, due_at = $3, updated_at = $4
         WHERE id = $1
           AND payload->>'status' = 'RESOLVED'
           AND payload->>'managerDecision' IS NULL
         RETURNING payload, due_at, blocked_review_at, assignee_id, location_id,
                   responsible_division_id, source_request_id, ${taskDisplayProjection}`,
        [task.id, JSON.stringify(taskPayload(task)), task.dueAt ?? null, task.updatedAt],
      );
      const saved = result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
      if (!saved) throw new TaskVerificationConflictError();
      return saved;
    }
    const current = this.tasks.get(task.id);
    if (current?.status !== "RESOLVED" || current.managerDecision) {
      throw new TaskVerificationConflictError();
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async saveManagerNotification(
    notification: ManagerNotificationRecord,
    transaction?: DatabaseTransaction,
  ): Promise<ManagerNotificationRecord> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<PayloadRow<ManagerNotificationRecord>>(
        `INSERT INTO manager_notifications
           (id, task_id, location_id, notification_type, payload, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING payload`,
        [
          notification.id,
          notification.taskId,
          notification.locationId,
          notification.type,
          JSON.stringify(notification),
          notification.createdAt,
        ],
      );
      return result.rows[0]?.payload ?? notification;
    }
    this.managerNotifications.set(notification.id, structuredClone(notification));
    return structuredClone(notification);
  }

  async findManagerNotification(id: string): Promise<ManagerNotificationRecord | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<ManagerNotificationRecord>>(
        "SELECT payload FROM manager_notifications WHERE id = $1",
        [id],
      );
      return result.rows[0]?.payload;
    }
    const notification = this.managerNotifications.get(id);
    return notification ? structuredClone(notification) : undefined;
  }

  async listManagerNotifications(): Promise<ManagerNotificationRecord[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<ManagerNotificationRecord>>(
        "SELECT payload FROM manager_notifications WHERE notification_type<>'TASK_CONVERSATION_MESSAGE' ORDER BY created_at DESC",
      );
      return result.rows.map((row) => row.payload);
    }
    return [...this.managerNotifications.values()].map((notification) =>
      structuredClone(notification),
    );
  }

  async findLatestTaskResumeNotification(
    taskId: string,
  ): Promise<ManagerNotificationRecord | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<ManagerNotificationRecord>>(
        `SELECT payload FROM manager_notifications
         WHERE task_id = $1 AND notification_type = 'TASK_RESUMED'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [taskId],
      );
      return result.rows[0]?.payload;
    }
    const notification = [...this.managerNotifications.values()]
      .filter((candidate) => candidate.taskId === taskId && candidate.type === "TASK_RESUMED")
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      )[0];
    return notification ? structuredClone(notification) : undefined;
  }

  async listTaskBlockageNotifications(taskId: string): Promise<ManagerNotificationRecord[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<ManagerNotificationRecord>>(
        `SELECT payload FROM manager_notifications
         WHERE task_id = $1 AND notification_type = 'TASK_BLOCKED'
         ORDER BY created_at, id`,
        [taskId],
      );
      return result.rows.map((row) => row.payload);
    }
    return [...this.managerNotifications.values()]
      .filter(
        (notification) => notification.taskId === taskId && notification.type === "TASK_BLOCKED",
      )
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
      )
      .map((notification) => structuredClone(notification));
  }

  async markManagerNotificationRead(
    id: string,
    userId: string,
    readAt: string,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    if (this.database?.enabled) {
      await (transaction ?? this.database).query(
        `UPDATE manager_notifications
         SET payload = jsonb_set(payload, ARRAY['readAtByUserId', $2], to_jsonb(COALESCE(payload->'readAtByUserId'->>$2,$3::text)), true)
         WHERE id = $1`,
        [id, userId, readAt],
      );
      return;
    }
    const notification = this.managerNotifications.get(id);
    if (!notification) return;
    notification.readAtByUserId[userId] = readAt;
  }

  async markTaskResolutionNotificationsRead(
    taskId: string,
    userId: string,
    readAt: string,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    if (this.database?.enabled) {
      await (transaction ?? this.database).query(
        `UPDATE manager_notifications
         SET payload = jsonb_set(payload, ARRAY['readAtByUserId', $2], to_jsonb($3::text), true)
         WHERE task_id = $1 AND notification_type = 'TASK_RESOLVED'`,
        [taskId, userId, readAt],
      );
      return;
    }
    for (const notification of this.managerNotifications.values()) {
      if (notification.taskId === taskId && notification.type === "TASK_RESOLVED") {
        notification.readAtByUserId[userId] = readAt;
      }
    }
  }

  async nextRequestCode(transaction?: DatabaseTransaction): Promise<string> {
    if (!this.database?.enabled) this.requestSequence += 1;
    const value = this.database?.enabled
      ? transaction
        ? Number((await transaction.query<{value:string}>("SELECT nextval('work_request_code_seq') AS value")).rows[0]!.value)
        : await this.database.nextSequence("work_request_code_seq")
      : this.requestSequence;
    return `BH-${new Date().getUTCFullYear()}-${String(value).padStart(4, "0")}`;
  }

  async nextTaskCode(transaction?: DatabaseTransaction): Promise<string> {
    if (!this.database?.enabled) this.taskSequence += 1;
    const value = this.database?.enabled
      ? transaction
        ? Number((await transaction.query<{value:string}>("SELECT nextval('task_code_seq') AS value")).rows[0]!.value)
        : await this.database.nextSequence("task_code_seq")
      : this.taskSequence;
    return `BT-${new Date().getUTCFullYear()}-${String(value).padStart(4, "0")}`;
  }
}
