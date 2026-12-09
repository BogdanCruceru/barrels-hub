import { randomUUID } from "node:crypto";
import { Injectable, Optional } from "@nestjs/common";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

export interface AuditEvent {
  id: string;
  actorId: string;
  action: string;
  resourceId: string;
  resourceType: string;
  occurredAt: string;
  metadata?: Record<string, unknown>;
}

export interface OutboxEvent {
  id: string;
  aggregateId: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  type: string;
}

interface AuditRow {
  id: string;
  actor_id: string;
  action: string;
  resource_id: string;
  resource_type: string;
  occurred_at: Date;
  metadata: Record<string, unknown> | null;
}

interface OutboxRow {
  id: string;
  aggregate_id: string;
  occurred_at: Date;
  payload: Record<string, unknown>;
  event_type: string;
}

interface OccurredAtRow {
  occurred_at: Date | string;
}

export interface ApprovalDecisionComment {
  text: string;
  actorId: string;
  decidedAt: string;
}

export type ProblemCreationReceipt =
  | { mode: "REPORT" }
  | { mode: "ASSIGN_DIRECTLY"; taskId: string; fingerprint: string };

/** All callers pass fixed SQL expressions from the current statement. */
export function approvalDecisionAuditMatch(requestIdSql: string, taskIdSql: string): string {
  return `((${taskIdSql} IS NULL AND a.resource_type='work_request' AND a.resource_id=${requestIdSql}
    AND a.action='request.review_decided')
    OR (${taskIdSql} IS NOT NULL AND a.resource_type='task' AND a.resource_id=${taskIdSql}
      AND a.action IN ('task.approval_approved','task.approval_rejected')
      AND a.metadata->>'approvalRequestId'=${requestIdSql}::text))`;
}

export function readApprovalDecisionComment(
  actorId: string | null | undefined, text: unknown, decidedAt: unknown,
): ApprovalDecisionComment | undefined {
  return typeof actorId === "string" && typeof text === "string" && typeof decidedAt === "string"
    ? { text, actorId, decidedAt } : undefined;
}

@Injectable()
export class AuditService {
  private readonly events: AuditEvent[] = [];

  discardUncommittedMemoryEvent(id: string): void {
    if (this.database?.enabled) throw new Error("Memory audit rollback cannot be used with a database.");
    const index = this.events.findIndex(event => event.id === id);
    if (index >= 0) this.events.splice(index, 1);
  }

  async approvalDecisionComment(requestId: string, taskId?: string, transaction?: DatabaseTransaction): Promise<ApprovalDecisionComment | undefined> {
    let event: AuditEvent | undefined;
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<AuditRow>(
        `SELECT a.* FROM audit_events a WHERE ${approvalDecisionAuditMatch("$1::uuid", "$2::uuid")}
          ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1`, [requestId, taskId ?? null]);
      const row = result.rows[0];
      if (row) event = { id: row.id, actorId: row.actor_id, action: row.action, resourceId: row.resource_id,
        resourceType: row.resource_type, occurredAt: new Date(row.occurred_at).toISOString(), metadata: row.metadata ?? undefined };
    } else {
      event = [...this.events].reverse().find(item => taskId
        ? item.resourceId === taskId && ["task.approval_approved", "task.approval_rejected"].includes(item.action) && item.metadata?.approvalRequestId === requestId
        : item.resourceId === requestId && item.action === "request.review_decided");
    }
    return readApprovalDecisionComment(event?.actorId, event?.metadata?.decisionComment, event?.metadata?.decidedAt);
  }

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async problemCreationReceipt(requestId: string, reporterId: string): Promise<ProblemCreationReceipt | undefined> {
    if (!this.database?.enabled) return undefined;
    const { rows } = await this.database.query<{ receipt: ProblemCreationReceipt | null }>(
      `SELECT metadata->'problemSubmission' AS receipt FROM audit_events
       WHERE resource_type='work_request' AND resource_id=$1 AND actor_id=$2 AND action='request.created'
       ORDER BY occurred_at, id LIMIT 1`, [requestId, reporterId]);
    return rows[0]?.receipt ?? undefined;
  }

  async record(
    event: Omit<AuditEvent, "id" | "occurredAt">,
    transaction?: DatabaseTransaction,
  ): Promise<AuditEvent> {
    const saved = { ...event, id: randomUUID(), occurredAt: new Date().toISOString() };
    const executor = transaction ?? (this.database?.enabled ? this.database : undefined);
    if (executor) {
      await executor.query(
        `INSERT INTO audit_events
           (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          saved.id,
          saved.actorId,
          saved.action,
          saved.resourceId,
          saved.resourceType,
          saved.occurredAt,
          saved.metadata ? JSON.stringify(saved.metadata) : null,
        ],
      );
    } else {
      this.events.push(saved);
    }
    return saved;
  }

  async list(taskId?: string): Promise<readonly AuditEvent[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<AuditRow>(
        taskId ? "SELECT * FROM audit_events WHERE resource_type='task' AND resource_id=$1 ORDER BY occurred_at" : "SELECT * FROM audit_events ORDER BY occurred_at",
        taskId ? [taskId] : [],
      );
      return result.rows.map((row) => ({
        action: row.action,
        actorId: row.actor_id,
        id: row.id,
        metadata: row.metadata ?? undefined,
        occurredAt: row.occurred_at.toISOString(),
        resourceId: row.resource_id,
        resourceType: row.resource_type,
      }));
    }
    return taskId ? this.events.filter(event => event.resourceType === "task" && event.resourceId === taskId) : [...this.events];
  }

  async recordMany(
    events: Array<Omit<AuditEvent, "id" | "occurredAt">>,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    if (transaction) {
      for (const event of events) await this.record(event, transaction);
    } else if (this.database?.enabled) {
      await this.database.transaction(tx => this.recordMany(events, tx));
    } else {
      // Build the complete batch before publishing anything in memory mode.
      const occurredAt = new Date().toISOString();
      const saved = events.map(event => ({ ...structuredClone(event), id: randomUUID(), occurredAt }));
      this.events.push(...saved);
    }
  }
}

@Injectable()
export class OutboxService {
  private readonly events: OutboxEvent[] = [];

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async append(event: Omit<OutboxEvent, "id" | "occurredAt">, transaction?: DatabaseTransaction): Promise<OutboxEvent> {
    let saved = { ...event, id: randomUUID(), occurredAt: new Date().toISOString() };
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<OccurredAtRow>(
        `INSERT INTO outbox_events
           (id, aggregate_id, event_type, occurred_at, payload)
         VALUES ($1, $2, $3, now(), $4::jsonb)
         RETURNING occurred_at`,
        [saved.id, saved.aggregateId, saved.type, JSON.stringify(saved.payload)],
      );
      const occurredAt = result.rows[0]?.occurred_at;
      if (occurredAt) {
        saved = { ...saved, occurredAt: new Date(occurredAt).toISOString() };
      }
    } else {
      this.events.push(saved);
    }
    return saved;
  }

  async list(): Promise<readonly OutboxEvent[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<OutboxRow>(
        "SELECT * FROM outbox_events ORDER BY occurred_at",
      );
      return result.rows.map((row) => ({
        aggregateId: row.aggregate_id,
        id: row.id,
        occurredAt: row.occurred_at.toISOString(),
        payload: row.payload,
        type: row.event_type,
      }));
    }
    return [...this.events];
  }
}
