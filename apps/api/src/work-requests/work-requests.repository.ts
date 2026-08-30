import { randomUUID } from "node:crypto";
import type {
  ManagerNotificationDto,
  TaskDto,
  TaskResumePlanDecisionDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import type { AuditEvent, OutboxEvent } from "../audit/audit.service";
import { DatabaseService } from "../database/database.service";

export interface ManagerNotificationRecord extends Omit<ManagerNotificationDto, "read" | "readAt"> {
  readAtByUserId: Record<string, string>;
}

export class TaskVerificationConflictError extends Error {}
export class TaskReassignmentConflictError extends Error {}
export class TaskReassignmentAssigneeError extends Error {}
export class TaskResumePlanLockedError extends Error {}
export class TaskAdminClosureConflictError extends Error {}
export class TaskResumeConflictError extends Error {}
export class TaskResumePlanConflictError extends Error {}
export class TaskResumePlanDeadlineError extends Error {}
export class TaskResumePlanAssigneeError extends Error {}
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

export interface ResumePlanDecisionPersistenceInput {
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

export interface ReassignTaskPersistenceInput {
  actorId: string;
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  expectedTaskUpdatedAt: string;
  taskId: string;
  updatedAt: string;
}

interface PayloadRow<T> {
  payload: T;
}

interface TaskRow {
  assignee_id: string;
  due_at: string | null;
  location_id: string;
  payload: Omit<TaskDto, "dueAt">;
  source_request_id: string;
}

function taskFromRow(row: TaskRow): TaskDto {
  const task = {
    ...row.payload,
    assigneeId: row.assignee_id ?? row.payload.assigneeId,
    locationId: row.location_id ?? row.payload.locationId,
    sourceRequestId: row.source_request_id ?? row.payload.sourceRequestId,
  };
  return row.due_at ? { ...task, dueAt: new Date(row.due_at).toISOString() } : task;
}

function taskPayload(task: TaskDto): Omit<TaskDto, "dueAt"> {
  const { dueAt: _dueAt, ...payload } = task;
  return payload;
}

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
    sourceRequestCode: task.sourceRequestCode,
    sourceRequestId: task.sourceRequestId,
    status: "ASSIGNED",
    title: task.title,
    updatedAt,
  };
}

@Injectable()
export class WorkRequestsRepository {
  private readonly idempotency = new Map<string, string>();
  private readonly managerNotifications = new Map<string, ManagerNotificationRecord>();
  private readonly requests = new Map<string, WorkRequestDto>();
  private readonly tasks = new Map<string, TaskDto>();
  private requestSequence = 0;
  private taskSequence = 0;

  constructor(@Optional() private readonly database?: DatabaseService) {}

  get persistent(): boolean {
    return Boolean(this.database?.enabled);
  }

  async findById(id: string): Promise<WorkRequestDto | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        "SELECT payload FROM work_requests WHERE id = $1",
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
        "SELECT payload FROM work_requests WHERE reporter_id = $1 AND idempotency_key = $2",
        [actorId, key],
      );
      return result.rows[0]?.payload;
    }
    const id = this.idempotency.get(`${actorId}:${key}`);
    return id ? this.findById(id) : undefined;
  }

  async list(): Promise<WorkRequestDto[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        "SELECT payload FROM work_requests ORDER BY created_at DESC",
      );
      return result.rows.map((row) => row.payload);
    }
    return [...this.requests.values()].map((request) => structuredClone(request));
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

  async update(request: WorkRequestDto): Promise<WorkRequestDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
         RETURNING payload`,
        [request.id, JSON.stringify(request), request.updatedAt],
      );
      const saved = result.rows[0]?.payload;
      if (!saved) throw new Error(`Sesizarea ${request.id} nu exista in PostgreSQL.`);
      return saved;
    }
    this.requests.set(request.id, structuredClone(request));
    return structuredClone(request);
  }

  async takeForReview(
    request: WorkRequestDto,
    expectedUpdatedAt: string,
  ): Promise<WorkRequestDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
           AND updated_at = $4
           AND payload->>'status' = 'SUBMITTED'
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
  ): Promise<WorkRequestDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<WorkRequestDto>>(
        `UPDATE work_requests
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
           AND updated_at = $4
           AND payload->>'status' = 'IN_REVIEW'
           AND payload->>'kind' IN ('APPROVAL_REQUEST', 'SUGGESTION')
         RETURNING payload`,
        [request.id, JSON.stringify(request), request.updatedAt, expectedUpdatedAt],
      );
      const saved = result.rows[0]?.payload;
      if (!saved) throw new WorkRequestReviewDecisionConflictError();
      return saved;
    }
    const current = this.requests.get(request.id);
    if (
      !current ||
      current.updatedAt !== expectedUpdatedAt ||
      current.status !== "IN_REVIEW" ||
      (current.kind !== "APPROVAL_REQUEST" && current.kind !== "SUGGESTION")
    ) {
      throw new WorkRequestReviewDecisionConflictError();
    }
    this.requests.set(request.id, structuredClone(request));
    return structuredClone(request);
  }

  async findTaskById(id: string): Promise<TaskDto | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `SELECT payload, due_at, assignee_id, location_id, source_request_id
         FROM tasks WHERE id = $1`,
        [id],
      );
      return result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
    }
    const task = this.tasks.get(id);
    return task ? structuredClone(task) : undefined;
  }

  async listTasks(): Promise<TaskDto[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `SELECT payload, due_at, assignee_id, location_id, source_request_id
         FROM tasks ORDER BY created_at DESC`,
      );
      return result.rows.map(taskFromRow);
    }
    return [...this.tasks.values()].map((task) => structuredClone(task));
  }

  async saveTask(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `INSERT INTO tasks
           (id, source_request_id, assignee_id, location_id, due_at, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
         RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
        [
          task.id,
          task.sourceRequestId,
          task.assigneeId,
          task.locationId,
          task.dueAt ?? null,
          JSON.stringify(taskPayload(task)),
          task.createdAt,
          task.updatedAt,
        ],
      );
      return result.rows[0] ? taskFromRow(result.rows[0]) : task;
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async updateTask(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `UPDATE tasks
         SET payload = $2::jsonb, due_at = $3, updated_at = $4
         WHERE id = $1
         RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
        [task.id, JSON.stringify(taskPayload(task)), task.dueAt ?? null, task.updatedAt],
      );
      const saved = result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
      if (!saved) throw new Error(`Taskul ${task.id} nu exista in PostgreSQL.`);
      return saved;
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async resumeTask(input: ResumeTaskPersistenceInput): Promise<TaskDto> {
    const dueAt = input.task.dueAt;
    if (!dueAt) throw new TaskResumeConflictError();

    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `UPDATE tasks
           SET payload = $2::jsonb, due_at = $3, updated_at = $4
           WHERE id = $1
             AND assignee_id = $5
             AND updated_at = $6
             AND payload->>'status' = 'BLOCKED'
             AND $3::timestamptz > now()
           RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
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
           SET payload = $2::jsonb, updated_at = $3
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
    this.requests.set(input.request.id, structuredClone(input.request));
    this.managerNotifications.set(input.notification.id, structuredClone(input.notification));
    return structuredClone(input.task);
  }

  async decideResumePlan(
    input: ResumePlanDecisionPersistenceInput,
  ): Promise<ResumePlanDecisionPersistenceResult> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const taskResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, assignee_id, location_id, source_request_id
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = taskResult.rows[0] ? taskFromRow(taskResult.rows[0]) : undefined;
        if (!current) throw new TaskResumePlanConflictError();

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
        const resultingTask = assigneeChanged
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
            "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
            [current.sourceRequestId],
          );
          const request = requestResult.rows[0]?.payload;
          if (request?.status !== "IN_PROGRESS" || request.assignedTaskId !== current.id) {
            throw new TaskResumePlanConflictError();
          }
          const requestUpdatedAt = new Date(
            Math.max(Date.parse(decidedAt), Date.parse(request.updatedAt) + 1),
          ).toISOString();
          updatedRequest = { ...request, status: "ASSIGNED", updatedAt: requestUpdatedAt };
        }

        if (assigneeChanged || dueAtChanged) {
          const updateResult = await transaction.query<TaskRow>(
            `UPDATE tasks
             SET assignee_id = $2, payload = $3::jsonb, due_at = $4, updated_at = $5
             WHERE id = $1
               AND updated_at = $6
               AND assignee_id = $7
               AND due_at = $8
               AND payload->>'status' = 'IN_PROGRESS'
             RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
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
        }

        if (updatedRequest) {
          const requestUpdate = await transaction.query(
            `UPDATE work_requests
             SET payload = $2::jsonb, updated_at = $3
             WHERE id = $1
               AND payload->>'status' = 'IN_PROGRESS'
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
      if (request?.status !== "IN_PROGRESS" || request.assignedTaskId !== current.id) {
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
    if (updatedRequest) this.requests.set(updatedRequest.id, structuredClone(updatedRequest));
    this.managerNotifications.set(notification.id, structuredClone(updatedNotification));
    return {
      auditEvent,
      notification: structuredClone(updatedNotification),
      outboxEvent,
      task: structuredClone(resultingTask),
    };
  }

  async reassignTask(input: ReassignTaskPersistenceInput): Promise<TaskDto> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        const currentResult = await transaction.query<TaskRow>(
          `SELECT payload, due_at, assignee_id, location_id, source_request_id
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [input.taskId],
        );
        const current = currentResult.rows[0] ? taskFromRow(currentResult.rows[0]) : undefined;
        if (
          !current ||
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

        const requestResult = await transaction.query<PayloadRow<WorkRequestDto>>(
          "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
          [current.sourceRequestId],
        );
        const request = requestResult.rows[0]?.payload;
        if (!request) throw new TaskReassignmentConflictError();
        const reassigned = reassignedTask(
          current,
          assignee.id,
          assignee.display_name,
          input.dueAt,
          input.updatedAt,
        );
        const updatedRequest: WorkRequestDto = {
          ...request,
          status: "ASSIGNED",
          updatedAt: input.updatedAt,
        };

        const updateResult = await transaction.query<TaskRow>(
          `UPDATE tasks
           SET assignee_id = $2, payload = $3::jsonb, due_at = $4, updated_at = $5
           WHERE id = $1 AND updated_at = $6
           RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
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

        const requestUpdate = await transaction.query(
          `UPDATE work_requests
           SET payload = $2::jsonb, updated_at = $3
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
            input.updatedAt,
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
            input.updatedAt,
            JSON.stringify({
              newAssigneeId: saved.assigneeId,
              previousAssigneeId: current.assigneeId,
              requestId: current.sourceRequestId,
              taskCode: current.code,
              taskUpdatedAt: saved.updatedAt,
            }),
          ],
        );
        return saved;
      });
    }
    const current = this.tasks.get(input.taskId);
    if (
      !current ||
      current.updatedAt !== input.expectedTaskUpdatedAt ||
      !["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(current.status)
    ) {
      throw new TaskReassignmentConflictError();
    }
    const notification = [...this.managerNotifications.values()]
      .filter((candidate) => candidate.taskId === input.taskId && candidate.type === "TASK_RESUMED")
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      )[0];
    if (hasCurrentResumePlanReassignmentLock(current, notification)) {
      throw new TaskResumePlanLockedError();
    }
    const reassigned = reassignedTask(
      current,
      input.assigneeId,
      input.assigneeName,
      input.dueAt,
      input.updatedAt,
    );
    this.tasks.set(reassigned.id, structuredClone(reassigned));
    return structuredClone(reassigned);
  }

  async adminCloseTask(task: TaskDto, expectedUpdatedAt: string): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `UPDATE tasks
         SET payload = $2::jsonb, due_at = $3, updated_at = $4
         WHERE id = $1
           AND updated_at = $5
           AND payload->>'status' = 'BLOCKED'
         RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
        [
          task.id,
          JSON.stringify(taskPayload(task)),
          task.dueAt ?? null,
          task.updatedAt,
          expectedUpdatedAt,
        ],
      );
      const saved = result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
      if (!saved) throw new TaskAdminClosureConflictError();
      return saved;
    }
    const current = this.tasks.get(task.id);
    if (
      !current ||
      current.updatedAt !== expectedUpdatedAt ||
      current.status !== "BLOCKED"
    ) {
      throw new TaskAdminClosureConflictError();
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async updateTaskAfterResolution(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `UPDATE tasks
         SET payload = $2::jsonb, due_at = $3, updated_at = $4
         WHERE id = $1
           AND payload->>'status' = 'RESOLVED'
           AND payload->>'managerDecision' IS NULL
         RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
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
  ): Promise<ManagerNotificationRecord> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<ManagerNotificationRecord>>(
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
        "SELECT payload FROM manager_notifications ORDER BY created_at DESC",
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

  async markManagerNotificationRead(id: string, userId: string, readAt: string): Promise<void> {
    if (this.database?.enabled) {
      await this.database.query(
        `UPDATE manager_notifications
         SET payload = jsonb_set(payload, ARRAY['readAtByUserId', $2], to_jsonb($3::text), true)
         WHERE id = $1`,
        [id, userId, readAt],
      );
      return;
    }
    const notification = this.managerNotifications.get(id);
    if (!notification) return;
    notification.readAtByUserId[userId] = readAt;
  }

  async nextRequestCode(): Promise<string> {
    if (!this.database?.enabled) this.requestSequence += 1;
    const value = this.database?.enabled
      ? await this.database.nextSequence("work_request_code_seq")
      : this.requestSequence;
    return `BH-${new Date().getUTCFullYear()}-${String(value).padStart(4, "0")}`;
  }

  async nextTaskCode(): Promise<string> {
    if (!this.database?.enabled) this.taskSequence += 1;
    const value = this.database?.enabled
      ? await this.database.nextSequence("task_code_seq")
      : this.taskSequence;
    return `BT-${new Date().getUTCFullYear()}-${String(value).padStart(4, "0")}`;
  }
}
