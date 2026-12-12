import { randomUUID } from "node:crypto";
import type { InboxAttentionEntryDto, ProblemRedirectionDto, ProblemTriageReceiptDto } from "@barrels/contracts";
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
  | { mode: "REPORT"; initialTriageDivisionId?: string }
  | { mode: "ASSIGN_DIRECTLY"; taskId: string; fingerprint: string };

interface ProblemTriageAuditReceipt {
  fingerprint: string;
  outcome: ProblemTriageReceiptDto["outcome"];
}

const reporterRedirectionsSql = `
  FROM audit_events a
  JOIN work_requests r ON r.id=a.resource_id
  JOIN users u ON u.id=$1 AND u.active AND r.reporter_id=u.id
  WHERE a.resource_type='work_request' AND a.action='request.redirected'
    AND r.source_task_id IS NULL AND r.payload->>'kind'='PROBLEM_REPORT'
    AND u.location_ids @> jsonb_build_array(r.payload->>'locationId')`;
const redirectionReadSql = `EXISTS (SELECT 1 FROM audit_events seen WHERE seen.resource_type='request_redirection_notice'
  AND seen.resource_id=a.id AND seen.actor_id=u.id AND seen.action='request.redirection_read')`;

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

  async problemTriageReceipt(
    requestId: string, actorId: string, operationId: string, transaction: DatabaseTransaction,
  ): Promise<ProblemTriageAuditReceipt | undefined> {
    const { rows } = await transaction.query<ProblemTriageAuditReceipt>(`SELECT
      metadata->>'fingerprint' AS fingerprint,
      CASE action WHEN 'request.redirected' THEN 'REDIRECTED' ELSE 'ASSIGNED' END AS outcome
      FROM audit_events WHERE resource_type='work_request' AND resource_id=$1 AND actor_id=$2
        AND action IN ('request.redirected','request.triage_assigned') AND metadata->>'operationId'=$3
      LIMIT 1`, [requestId, actorId, operationId]);
    return rows[0];
  }

  async problemRedirectionHistory(requestId: string): Promise<ProblemRedirectionDto[]> {
    if (!this.database?.enabled) return [];
    const { rows } = await this.database.query<{
      id: string; actor_id: string; occurred_at: Date;
      metadata: Pick<ProblemRedirectionDto, "actorName" | "fromDivisionId" | "fromDivisionName" |
        "toDivisionId" | "toDivisionName" | "reason">;
    }>(`SELECT id, actor_id, occurred_at, metadata FROM audit_events
      WHERE resource_type='work_request' AND resource_id=$1 AND action='request.redirected'
      ORDER BY metadata->>'redirectedAt' DESC NULLS LAST, occurred_at DESC, id DESC`, [requestId]);
    return rows.map(({ id, actor_id, occurred_at, metadata }) => ({
      id, actorId: actor_id, occurredAt: occurred_at.toISOString(),
      actorName: metadata.actorName, fromDivisionId: metadata.fromDivisionId, fromDivisionName: metadata.fromDivisionName,
      toDivisionId: metadata.toDivisionId, toDivisionName: metadata.toDivisionName, reason: metadata.reason,
    }));
  }

  async reporterRedirectionNotices(reporterId: string, maxVisible?: number): Promise<InboxAttentionEntryDto[]> {
    if (!this.database?.enabled) return [];
    const read = (executor: DatabaseTransaction) => executor.query<{
      id: string; request_id: string; title: string; division_name: string; occurred_at: Date; read: boolean;
    }>(`SELECT a.id, r.id AS request_id, r.payload->>'title' AS title,
      a.metadata->>'toDivisionName' AS division_name, a.occurred_at,
      ${redirectionReadSql} AS read
      ${reporterRedirectionsSql} ORDER BY a.occurred_at DESC, a.id DESC LIMIT $2::int`,
    [reporterId, maxVisible === undefined ? null : maxVisible + 1]);
    const { rows } = maxVisible === undefined ? await read(this.database) : await this.database.transaction(async tx => {
      await tx.query("SET LOCAL statement_timeout = '4s'");
      return read(tx);
    });
    return rows.map(row => ({ kind: "redirection", id: row.id, requestId: row.request_id, title: row.title,
      divisionName: row.division_name, createdAt: row.occurred_at.toISOString(), action: false, read: row.read }));
  }

  async unreadReporterRedirectionCount(reporterId: string): Promise<number> {
    if (!this.database?.enabled) return 0;
    const { rows } = await this.database.query<{ count: number }>(`SELECT count(*)::int AS count
      ${reporterRedirectionsSql} AND NOT ${redirectionReadSql}`, [reporterId]);
    return rows[0]?.count ?? 0;
  }

  async markRedirectionNoticeRead(noticeId: string, reporterId: string): Promise<boolean> {
    if (!this.database?.enabled) return false;
    return this.database.transaction(async transaction => {
      const notice = await transaction.query(`SELECT a.id ${reporterRedirectionsSql}
        AND a.id=$2 FOR UPDATE OF a`, [reporterId, noticeId]);
      if (!notice.rows.length) return false;
      const seen = await transaction.query(`SELECT id FROM audit_events WHERE
        resource_type='request_redirection_notice' AND resource_id=$1 AND actor_id=$2
        AND action='request.redirection_read'`, [noticeId, reporterId]);
      if (!seen.rows.length) await this.record({ action: "request.redirection_read", actorId: reporterId,
        resourceType: "request_redirection_notice", resourceId: noticeId }, transaction);
      return true;
    });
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
