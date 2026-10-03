import { Injectable, Optional } from "@nestjs/common";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

export const TASK_OPERATIONAL_EVENT_TYPES = [
  "BLOCKED_CLARIFICATION",
  "RESOLUTION_CORRECTION",
  "FOLLOW_UP_CREATED",
] as const;

export type TaskOperationalEventType = (typeof TASK_OPERATIONAL_EVENT_TYPES)[number];

export interface TaskOperationalEvent {
  actorId: string;
  createdAt: string;
  eventType: TaskOperationalEventType;
  followUpTaskId: string | null;
  id: string;
  idempotencyKey: string | null;
  instructionText: string;
  payloadFingerprint: string | null;
  taskId: string;
}

interface TaskOperationalEventRow {
  actor_id: string;
  created_at: Date | string;
  event_type: TaskOperationalEventType;
  follow_up_task_id: string | null;
  id: string;
  idempotency_key: string | null;
  instruction_text: string;
  payload_fingerprint: string | null;
  task_id: string;
}

function fromRow(row: TaskOperationalEventRow): TaskOperationalEvent {
  return {
    actorId: row.actor_id,
    createdAt: new Date(row.created_at).toISOString(),
    eventType: row.event_type,
    followUpTaskId: row.follow_up_task_id,
    id: row.id,
    idempotencyKey: row.idempotency_key,
    instructionText: row.instruction_text,
    payloadFingerprint: row.payload_fingerprint,
    taskId: row.task_id,
  };
}

const projection = `id,task_id,event_type,actor_id,instruction_text,follow_up_task_id,
  idempotency_key,payload_fingerprint,created_at`;

/**
 * Persistence-only append-only history for manager instructions and follow-up
 * commands. Authorization and lifecycle transitions remain in later slices.
 */
@Injectable()
export class TaskOperationalEventsRepository {
  private readonly events = new Map<string, TaskOperationalEvent>();

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async append(event: TaskOperationalEvent, transaction?: DatabaseTransaction): Promise<TaskOperationalEvent> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskOperationalEventRow>(
        `INSERT INTO task_operational_events (${projection})
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING ${projection}`,
        [event.id, event.taskId, event.eventType, event.actorId, event.instructionText,
          event.followUpTaskId, event.idempotencyKey, event.payloadFingerprint, event.createdAt],
      );
      return fromRow(result.rows[0]!);
    }
    this.events.set(event.id, structuredClone(event));
    return structuredClone(event);
  }

  async listForTask(taskId: string, transaction?: DatabaseTransaction): Promise<TaskOperationalEvent[]> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskOperationalEventRow>(
        `SELECT ${projection} FROM task_operational_events WHERE task_id=$1 ORDER BY created_at,id`, [taskId],
      );
      return result.rows.map(fromRow);
    }
    return [...this.events.values()]
      .filter((event) => event.taskId === taskId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
      .map((event) => structuredClone(event));
  }

  async findByIdempotency(
    actorId: string,
    taskId: string,
    eventType: TaskOperationalEventType,
    idempotencyKey: string,
    transaction?: DatabaseTransaction,
  ): Promise<TaskOperationalEvent | undefined> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<TaskOperationalEventRow>(
        `SELECT ${projection} FROM task_operational_events
         WHERE actor_id=$1 AND task_id=$2 AND event_type=$3 AND idempotency_key=$4`,
        [actorId, taskId, eventType, idempotencyKey],
      );
      return result.rows[0] ? fromRow(result.rows[0]) : undefined;
    }
    return [...this.events.values()].find((event) =>
      event.actorId === actorId && event.taskId === taskId && event.eventType === eventType &&
      event.idempotencyKey === idempotencyKey,
    );
  }
}
