import { Injectable, Optional } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService } from "../database/database.service";

export const maxActivePushSubscriptionsPerUser = 10;

export interface StoredPushSubscriptionInput {
  endpoint: string;
  expirationTime: string | null;
  keys: {
    auth: string;
    p256dh: string;
  };
  userId: string;
}

export type PushSubscriptionSaveOutcome = "conflict" | "created" | "limit" | "updated";
export type PushSubscriptionDisableOutcome = "foreign" | "success";

interface PushSubscriptionRecord {
  active: boolean;
  endpoint: string;
  expirationTime: string | null;
  keys: StoredPushSubscriptionInput["keys"];
  userId: string;
}

interface SubscriptionRow extends QueryResultRow {
  active: boolean;
  endpoint: string;
  expiration_time: Date | string | null;
  payload: { keys?: StoredPushSubscriptionInput["keys"] };
  user_id: string;
}

interface CountRow extends QueryResultRow {
  count: number | string;
}

function fromRow(row: SubscriptionRow): PushSubscriptionRecord {
  return {
    active: row.active,
    endpoint: row.endpoint,
    expirationTime: row.expiration_time
      ? new Date(row.expiration_time).toISOString()
      : null,
    keys: {
      auth: row.payload.keys?.auth ?? "",
      p256dh: row.payload.keys?.p256dh ?? "",
    },
    userId: row.user_id,
  };
}

@Injectable()
export class PushSubscriptionsRepository {
  private readonly subscriptions = new Map<string, PushSubscriptionRecord>();

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async save(input: StoredPushSubscriptionInput): Promise<PushSubscriptionSaveOutcome> {
    if (!this.database?.enabled) return this.saveMemory(input);

    const now = new Date().toISOString();
    const inserted = await this.database.query<SubscriptionRow>(
      `INSERT INTO push_subscriptions
         (endpoint, user_id, payload, expiration_time, active, created_at, updated_at)
       SELECT $1, $2, $3::jsonb, $4, true, $5, $5
       WHERE (
         SELECT count(*)
         FROM push_subscriptions
         WHERE user_id = $2 AND active = true
       ) < $6
       ON CONFLICT (endpoint) DO NOTHING
       RETURNING endpoint, user_id, payload, expiration_time, active`,
      [
        input.endpoint,
        input.userId,
        JSON.stringify({ keys: input.keys }),
        input.expirationTime,
        now,
        maxActivePushSubscriptionsPerUser,
      ],
    );
    if (inserted.rows[0]) return "created";

    const existing = await this.find(input.endpoint);
    if (!existing) return "limit";
    if (existing.userId !== input.userId) return "conflict";

    if (!existing.active && (await this.countActive(input.userId)) >= maxActivePushSubscriptionsPerUser) {
      return "limit";
    }

    const updated = await this.database.query<SubscriptionRow>(
      `UPDATE push_subscriptions
       SET payload = $3::jsonb,
           expiration_time = $4,
           active = true,
           disabled_at = NULL,
           disabled_reason = NULL,
           failure_count = 0,
           last_failure_at = NULL,
           last_status_code = NULL,
           last_error_code = NULL,
           updated_at = $5
       WHERE endpoint = $1 AND user_id = $2
       RETURNING endpoint, user_id, payload, expiration_time, active`,
      [input.endpoint, input.userId, JSON.stringify({ keys: input.keys }), input.expirationTime, now],
    );
    return updated.rows[0] ? "updated" : "conflict";
  }

  async disable(
    endpoint: string,
    userId: string,
  ): Promise<PushSubscriptionDisableOutcome> {
    if (!this.database?.enabled) {
      const existing = this.subscriptions.get(endpoint);
      if (!existing) return "success";
      if (existing.userId !== userId) return "foreign";
      existing.active = false;
      return "success";
    }

    const existing = await this.find(endpoint);
    if (!existing) return "success";
    if (existing.userId !== userId) return "foreign";

    await this.database.query(
      `UPDATE push_subscriptions
       SET active = false,
           disabled_at = COALESCE(disabled_at, $3),
           disabled_reason = COALESCE(disabled_reason, 'USER_UNSUBSCRIBED'),
           updated_at = $3
       WHERE endpoint = $1 AND user_id = $2 AND active = true`,
      [endpoint, userId, new Date().toISOString()],
    );
    return "success";
  }

  async isActive(endpoint: string, userId: string): Promise<boolean> {
    if (!this.database?.enabled) {
      const existing = this.subscriptions.get(endpoint);
      return Boolean(existing?.active && existing.userId === userId);
    }

    const result = await this.database.query<{ active: boolean }>(
      `SELECT active
       FROM push_subscriptions
       WHERE endpoint = $1 AND user_id = $2`,
      [endpoint, userId],
    );
    return result.rows[0]?.active === true;
  }

  private async find(endpoint: string): Promise<PushSubscriptionRecord | undefined> {
    const result = await this.database?.query<SubscriptionRow>(
      `SELECT endpoint, user_id, payload, expiration_time, active
       FROM push_subscriptions
       WHERE endpoint = $1`,
      [endpoint],
    );
    return result?.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  private async countActive(userId: string): Promise<number> {
    const result = await this.database?.query<CountRow>(
      `SELECT count(*) AS count
       FROM push_subscriptions
       WHERE user_id = $1 AND active = true`,
      [userId],
    );
    return Number(result?.rows[0]?.count ?? 0);
  }

  private saveMemory(input: StoredPushSubscriptionInput): PushSubscriptionSaveOutcome {
    const existing = this.subscriptions.get(input.endpoint);
    if (existing && existing.userId !== input.userId) return "conflict";

    const activeCount = [...this.subscriptions.values()].filter(
      (subscription) => subscription.userId === input.userId && subscription.active,
    ).length;
    if ((!existing || !existing.active) && activeCount >= maxActivePushSubscriptionsPerUser) {
      return "limit";
    }

    this.subscriptions.set(input.endpoint, {
      active: true,
      endpoint: input.endpoint,
      expirationTime: input.expirationTime,
      keys: { ...input.keys },
      userId: input.userId,
    });
    return existing ? "updated" : "created";
  }
}
