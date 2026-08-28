import type { ManagerNotificationDto, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { AuditEvent, OutboxEvent } from "../audit/audit.service";

export interface ManagerNotificationRecord extends Omit<ManagerNotificationDto, "read" | "readAt"> {
  readAtByUserId: Record<string, string>;
}

export class TaskVerificationConflictError extends Error {}
export class TaskReassignmentConflictError extends Error {}
export class TaskAdminClosureConflictError extends Error {}
export class TaskResumeConflictError extends Error {}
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

  async reassignTask(task: TaskDto, expectedUpdatedAt: string): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<TaskRow>(
        `UPDATE tasks
         SET assignee_id = $2, payload = $3::jsonb, due_at = $4, updated_at = $5
         WHERE id = $1 AND updated_at = $6
         RETURNING payload, due_at, assignee_id, location_id, source_request_id`,
        [
          task.id,
          task.assigneeId,
          JSON.stringify(taskPayload(task)),
          task.dueAt ?? null,
          task.updatedAt,
          expectedUpdatedAt,
        ],
      );
      const saved = result.rows[0] ? taskFromRow(result.rows[0]) : undefined;
      if (!saved) throw new TaskReassignmentConflictError();
      return saved;
    }
    const current = this.tasks.get(task.id);
    if (!current || current.updatedAt !== expectedUpdatedAt) {
      throw new TaskReassignmentConflictError();
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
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
