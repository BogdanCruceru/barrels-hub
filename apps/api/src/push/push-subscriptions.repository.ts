import { maxActivePushSubscriptionsPerUser } from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

export interface StoredPushSubscriptionInput {
  endpoint: string;
  expirationTime: string | null;
  keys: {
    auth: string;
    p256dh: string;
  };
  userId: string;
}

export type PushSubscriptionSaveOutcome = "conflict" | "created" | "expired" | "gone" | "limit" | "updated";
export type PushSubscriptionDisableOutcome = "foreign" | "success";

interface PushSubscriptionRecord extends StoredPushSubscriptionInput {
  active: boolean;
}

function isExpired(expirationTime: string | null, now: number): boolean {
  return expirationTime !== null && Date.parse(expirationTime) <= now;
}

@Injectable()
export class PushSubscriptionsRepository {
  private readonly subscriptions = new Map<string, PushSubscriptionRecord>();

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async save(input: StoredPushSubscriptionInput): Promise<PushSubscriptionSaveOutcome> {
    if (!this.database?.enabled) return this.saveMemory(input);

    return this.database.transaction(async (tx) => {
      // Serialize even the first two registrations for an account. Take the lock
      // before the count so READ COMMITTED observes the previous commit.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 6))", [input.userId]);
      const { rows } = await tx.query<{ user_id: string; active: boolean; disabled_reason: string | null }>(
        `SELECT user_id, active AND (expiration_time IS NULL OR expiration_time > statement_timestamp()) AS active,
                disabled_reason
         FROM push_subscriptions WHERE endpoint = $1 FOR UPDATE`,
        [input.endpoint],
      );
      const existing = rows[0];
      if (existing && existing.user_id !== input.userId) return "conflict";
      if (existing?.disabled_reason === "PROVIDER_GONE") return "gone";
      if (isExpired(input.expirationTime, Date.now())) return "expired";

      if (!existing?.active) {
        const count = await tx.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM push_subscriptions
           WHERE user_id = $1 AND active AND (expiration_time IS NULL OR expiration_time > statement_timestamp())`,
          [input.userId],
        );
        if (count.rows[0]!.count >= maxActivePushSubscriptionsPerUser) return "limit";
      }

      const values = [input.endpoint, input.userId, JSON.stringify({ keys: input.keys }), input.expirationTime];
      if (existing) {
        await tx.query(
          `UPDATE push_subscriptions
           SET payload = $3::jsonb, expiration_time = $4, active = true,
               disabled_at = NULL, disabled_reason = NULL, failure_count = 0,
               last_failure_at = NULL, last_status_code = NULL, last_error_code = NULL,
               updated_at = statement_timestamp()
           WHERE endpoint = $1 AND user_id = $2`,
          values,
        );
      } else {
        // A different account can race on the same endpoint. Never take it over.
        const inserted = await tx.query(
          `INSERT INTO push_subscriptions
             (endpoint, user_id, payload, expiration_time, active, created_at, updated_at)
           VALUES ($1, $2, $3::jsonb, $4, true, statement_timestamp(), statement_timestamp())
           ON CONFLICT (endpoint) DO NOTHING RETURNING id`,
          values,
        );
        if (!inserted.rows.length) return "conflict";
      }

      if (!existing?.active) {
        // Only reconcile explicit expirations on a successful admission. Preserve
        // history, unknown expirations and all other owners' subscriptions.
        await tx.query(
          `UPDATE push_subscriptions
           SET active = false, disabled_at = statement_timestamp(), disabled_reason = 'EXPIRED',
               updated_at = statement_timestamp()
           WHERE user_id = $1 AND active AND expiration_time <= statement_timestamp()
             AND endpoint <> $2`,
          [input.userId, input.endpoint],
        );
      }
      return existing ? "updated" : "created";
    });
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

    const { rows } = await this.database.query<{ user_id: string }>(
      "SELECT user_id FROM push_subscriptions WHERE endpoint = $1",
      [endpoint],
    );
    if (!rows[0]) return "success";
    if (rows[0].user_id !== userId) return "foreign";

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
      return Boolean(existing?.active && existing.userId === userId && !isExpired(existing.expirationTime, Date.now()));
    }

    const result = await this.database.query<{ active: boolean }>(
      `SELECT active AND (expiration_time IS NULL OR expiration_time > statement_timestamp()) AS active
       FROM push_subscriptions
       WHERE endpoint = $1 AND user_id = $2`,
      [endpoint, userId],
    );
    return result.rows[0]?.active === true;
  }

  private saveMemory(input: StoredPushSubscriptionInput): PushSubscriptionSaveOutcome {
    const existing = this.subscriptions.get(input.endpoint);
    if (existing && existing.userId !== input.userId) return "conflict";

    const now = Date.now();
    if (isExpired(input.expirationTime, now)) return "expired";
    const activeCount = [...this.subscriptions.values()].filter(
      (subscription) => subscription.userId === input.userId && subscription.active && !isExpired(subscription.expirationTime, now),
    ).length;
    if ((!existing?.active || isExpired(existing.expirationTime, now)) && activeCount >= maxActivePushSubscriptionsPerUser) {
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
