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

@Injectable()
export class AuditService {
  private readonly events: AuditEvent[] = [];

  constructor(@Optional() private readonly database?: DatabaseService) {}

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

  async list(): Promise<readonly AuditEvent[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<AuditRow>(
        "SELECT * FROM audit_events ORDER BY occurred_at",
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
    return [...this.events];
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
