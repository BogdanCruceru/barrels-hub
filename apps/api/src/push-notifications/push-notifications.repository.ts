import type { PushSubscriptionInput } from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService } from "../database/database.service";

export interface PushSubscriptionRecord extends PushSubscriptionInput {
  createdAt: string;
  updatedAt: string;
  userId: string;
}

interface PushSubscriptionRow extends QueryResultRow {
  created_at: Date | string;
  endpoint: string;
  payload: PushSubscriptionInput;
  updated_at: Date | string;
  user_id: string;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

@Injectable()
export class PushNotificationsRepository {
  private readonly subscriptions = new Map<string, PushSubscriptionRecord>();

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async save(userId: string, subscription: PushSubscriptionInput): Promise<void> {
    const now = new Date().toISOString();
    if (this.database?.enabled) {
      await this.database.query(
        `INSERT INTO push_subscriptions (endpoint, user_id, payload, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, $5)
         ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id, payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
        [subscription.endpoint, userId, JSON.stringify(subscription), now, now],
      );
      return;
    }
    const existing = this.subscriptions.get(subscription.endpoint);
    this.subscriptions.set(subscription.endpoint, {
      ...subscription,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      userId,
    });
  }

  async listForUsers(userIds: string[]): Promise<PushSubscriptionRecord[]> {
    if (!userIds.length) return [];
    if (this.database?.enabled) {
      const result = await this.database.query<PushSubscriptionRow>(
        `SELECT endpoint, user_id, payload, created_at, updated_at
         FROM push_subscriptions WHERE user_id = ANY($1::uuid[])`,
        [userIds],
      );
      return result.rows.map((row) => ({
        ...row.payload,
        createdAt: iso(row.created_at),
        endpoint: row.endpoint,
        updatedAt: iso(row.updated_at),
        userId: row.user_id,
      }));
    }
    return [...this.subscriptions.values()]
      .filter((subscription) => userIds.includes(subscription.userId))
      .map((subscription) => structuredClone(subscription));
  }

  async deleteForUser(userId: string, endpoint: string): Promise<void> {
    if (this.database?.enabled) {
      await this.database.query(
        "DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2",
        [endpoint, userId],
      );
      return;
    }
    const subscription = this.subscriptions.get(endpoint);
    if (subscription?.userId === userId) this.subscriptions.delete(endpoint);
  }

  async deleteEndpoint(endpoint: string): Promise<void> {
    if (this.database?.enabled) {
      await this.database.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
      return;
    }
    this.subscriptions.delete(endpoint);
  }
}
