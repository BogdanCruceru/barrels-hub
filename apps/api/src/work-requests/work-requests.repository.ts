import type { ManagerNotificationDto, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

export interface ManagerNotificationRecord extends Omit<ManagerNotificationDto, "read" | "readAt"> {
  readAtByUserId: Record<string, string>;
}

export class TaskVerificationConflictError extends Error {}

interface PayloadRow<T> {
  payload: T;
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

  async findTaskById(id: string): Promise<TaskDto | undefined> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<TaskDto>>(
        "SELECT payload FROM tasks WHERE id = $1",
        [id],
      );
      return result.rows[0]?.payload;
    }
    const task = this.tasks.get(id);
    return task ? structuredClone(task) : undefined;
  }

  async listTasks(): Promise<TaskDto[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<TaskDto>>(
        "SELECT payload FROM tasks ORDER BY created_at DESC",
      );
      return result.rows.map((row) => row.payload);
    }
    return [...this.tasks.values()].map((task) => structuredClone(task));
  }

  async saveTask(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<TaskDto>>(
        `INSERT INTO tasks
           (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
         RETURNING payload`,
        [
          task.id,
          task.sourceRequestId,
          task.assigneeId,
          task.locationId,
          JSON.stringify(task),
          task.createdAt,
          task.updatedAt,
        ],
      );
      return result.rows[0]?.payload ?? task;
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async updateTask(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<TaskDto>>(
        `UPDATE tasks
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
         RETURNING payload`,
        [task.id, JSON.stringify(task), task.updatedAt],
      );
      const saved = result.rows[0]?.payload;
      if (!saved) throw new Error(`Taskul ${task.id} nu exista in PostgreSQL.`);
      return saved;
    }
    this.tasks.set(task.id, structuredClone(task));
    return structuredClone(task);
  }

  async updateTaskAfterResolution(task: TaskDto): Promise<TaskDto> {
    if (this.database?.enabled) {
      const result = await this.database.query<PayloadRow<TaskDto>>(
        `UPDATE tasks
         SET payload = $2::jsonb, updated_at = $3
         WHERE id = $1
           AND payload->>'status' = 'RESOLVED'
           AND payload->>'managerDecision' IS NULL
         RETURNING payload`,
        [task.id, JSON.stringify(task), task.updatedAt],
      );
      const saved = result.rows[0]?.payload;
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
