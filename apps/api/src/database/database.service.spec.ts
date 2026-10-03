import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  POSTGRES_SCHEMA_V6_LOCK_SQL,
  POSTGRES_SCHEMA_V6_SECURITY_SQL,
} from "./database.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

interface ColumnRow extends QueryResultRow {
  column_default: string | null;
  column_name: string;
  is_nullable: "NO" | "YES";
}

interface ConstraintRow extends QueryResultRow {
  constraint_name: string;
}

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface IndexRow extends QueryResultRow {
  indexdef: string;
  indexname: string;
}

interface LegacyOutboxRow extends QueryResultRow {
  deduplication_key: string | null;
  payload: Record<string, unknown>;
  published_at: Date | string | null;
}

interface LegacySubscriptionRow extends QueryResultRow {
  created_at: Date | string;
  endpoint: string;
  id: string;
  payload: Record<string, unknown>;
  updated_at: Date | string;
  user_id: string;
}

function createDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
  );
}

async function insertUser(database: DatabaseService, id = randomUUID()): Promise<string> {
  const now = new Date().toISOString();
  await database.query(
    `INSERT INTO users
       (id, display_name, email, employee_code, secret_hash, active, roles, location_ids,
        created_at, updated_at)
     VALUES ($1, $2, NULL, $3, $4, true, $5::jsonb, $6::jsonb, $7, $7)`,
    [
      id,
      "Test Web Push",
      `push.${id}`,
      "test-only-hash",
      JSON.stringify(["STAFF"]),
      JSON.stringify([locationId]),
      now,
    ],
  );
  return id;
}

async function insertSubscription(
  database: DatabaseService,
  endpoint: string,
  userId: string,
  id?: string,
): Promise<string> {
  const now = new Date().toISOString();
  const result = await database.query<{ id: string }>(
    `INSERT INTO push_subscriptions
       (id, endpoint, user_id, payload, created_at, updated_at)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4::jsonb, $5, $5)
     RETURNING id`,
    [
      id ?? null,
      endpoint,
      userId,
      JSON.stringify({ keys: { auth: "test-auth", p256dh: "test-p256dh" } }),
      now,
    ],
  );
  return result.rows[0]?.id ?? "";
}

async function insertOutbox(
  database: DatabaseService,
  id: string,
  deduplicationKey: string | null,
): Promise<void> {
  await database.query(
    `INSERT INTO outbox_events
       (id, aggregate_id, event_type, occurred_at, payload, published_at, deduplication_key)
     VALUES ($1, $2, 'task.deadline_overdue', now(), $3::jsonb, NULL, $4)`,
    [id, randomUUID(), JSON.stringify({ taskId: randomUUID() }), deduplicationKey],
  );
}

function asIso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

describe("DatabaseService schema v6 on a fresh PGlite database", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v6-fresh-"));
  let database = createDatabase(dataDir);

  beforeAll(async () => {
    await database.onModuleInit();
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("creates push_subscriptions v6 on a database without the legacy table", async () => {
    const columns = await database.query<ColumnRow>(
      `SELECT column_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_name = 'push_subscriptions'`,
    );
    const names = columns.rows.map((column) => column.column_name);

    expect(names).toEqual(
      expect.arrayContaining([
        "endpoint",
        "user_id",
        "payload",
        "created_at",
        "updated_at",
        "id",
        "active",
        "expiration_time",
        "failure_count",
        "last_success_at",
        "last_failure_at",
        "last_status_code",
        "last_error_code",
        "disabled_at",
        "disabled_reason",
      ]),
    );
  });

  it("makes subscription id non-null with a UUID default and unique identity", async () => {
    const columns = await database.query<ColumnRow>(
      `SELECT column_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_name = 'push_subscriptions' AND column_name = 'id'`,
    );
    expect(columns.rows[0]?.is_nullable).toBe("NO");
    expect(columns.rows[0]?.column_default).toContain("gen_random_uuid");

    const userId = await insertUser(database);
    const id = await insertSubscription(database, "https://push.example.test/id-first", userId);
    await expect(
      insertSubscription(database, "https://push.example.test/id-duplicate", userId, id),
    ).rejects.toThrow();
  });

  it("enforces the users foreign key for subscriptions", async () => {
    const constraints = await database.query<ConstraintRow>(
      `SELECT conname AS constraint_name
       FROM pg_constraint
       WHERE conname = 'push_subscriptions_user_id_fkey'`,
    );
    expect(constraints.rows).toHaveLength(1);

    await expect(
      insertSubscription(
        database,
        "https://push.example.test/orphan-insert",
        randomUUID(),
      ),
    ).rejects.toThrow();
  });

  it("rejects a negative subscription failure_count", async () => {
    const userId = await insertUser(database);
    const now = new Date().toISOString();
    await expect(
      database.query(
        `INSERT INTO push_subscriptions
           (endpoint, user_id, payload, failure_count, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, -1, $4, $4)`,
        [
          "https://push.example.test/negative-failure",
          userId,
          JSON.stringify({ keys: {} }),
          now,
        ],
      ),
    ).rejects.toThrow();
  });

  it("allows multiple subscriptions for one user", async () => {
    const userId = await insertUser(database);
    await insertSubscription(database, "https://push.example.test/device-a", userId);
    await insertSubscription(database, "https://push.example.test/device-b", userId);
    const result = await database.query<CountRow>(
      "SELECT count(*) AS count FROM push_subscriptions WHERE user_id = $1",
      [userId],
    );
    expect(Number(result.rows[0]?.count)).toBe(2);
  });

  it("keeps endpoint globally unique", async () => {
    const firstUser = await insertUser(database);
    const secondUser = await insertUser(database);
    const endpoint = "https://push.example.test/owned-endpoint";
    await insertSubscription(database, endpoint, firstUser);
    await expect(insertSubscription(database, endpoint, secondUser)).rejects.toThrow();
  });

  it("allows multiple historical outbox rows with null deduplication keys", async () => {
    await insertOutbox(database, randomUUID(), null);
    await insertOutbox(database, randomUUID(), null);
    const result = await database.query<CountRow>(
      "SELECT count(*) AS count FROM outbox_events WHERE deduplication_key IS NULL",
    );
    expect(Number(result.rows[0]?.count)).toBeGreaterThanOrEqual(2);
  });

  it("rejects duplicate non-null outbox deduplication keys", async () => {
    const key = `task.deadline_overdue:${randomUUID()}:2026-08-18T10:00:00.000Z`;
    await insertOutbox(database, randomUUID(), key);
    await expect(insertOutbox(database, randomUUID(), key)).rejects.toThrow();
  });

  it("enforces the push delivery foreign key to outbox", async () => {
    const userId = await insertUser(database);
    const subscriptionId = await insertSubscription(
      database,
      "https://push.example.test/delivery-outbox-fk",
      userId,
    );
    await expect(
      database.query(
        "INSERT INTO push_deliveries (outbox_event_id, subscription_id) VALUES ($1, $2)",
        [randomUUID(), subscriptionId],
      ),
    ).rejects.toThrow();
  });

  it("enforces the push delivery foreign key to subscription id", async () => {
    const eventId = randomUUID();
    await insertOutbox(database, eventId, null);
    await expect(
      database.query(
        "INSERT INTO push_deliveries (outbox_event_id, subscription_id) VALUES ($1, $2)",
        [eventId, randomUUID()],
      ),
    ).rejects.toThrow();
  });

  it("rejects duplicate delivery pairs", async () => {
    const userId = await insertUser(database);
    const subscriptionId = await insertSubscription(
      database,
      "https://push.example.test/delivery-unique",
      userId,
    );
    const eventId = randomUUID();
    await insertOutbox(database, eventId, null);
    await database.query(
      "INSERT INTO push_deliveries (outbox_event_id, subscription_id) VALUES ($1, $2)",
      [eventId, subscriptionId],
    );
    await expect(
      database.query(
        "INSERT INTO push_deliveries (outbox_event_id, subscription_id) VALUES ($1, $2)",
        [eventId, subscriptionId],
      ),
    ).rejects.toThrow();
  });

  it("rejects invalid delivery statuses", async () => {
    const userId = await insertUser(database);
    const subscriptionId = await insertSubscription(
      database,
      "https://push.example.test/delivery-status",
      userId,
    );
    const eventId = randomUUID();
    await insertOutbox(database, eventId, null);
    await expect(
      database.query(
        `INSERT INTO push_deliveries (outbox_event_id, subscription_id, status)
         VALUES ($1, $2, 'UNKNOWN')`,
        [eventId, subscriptionId],
      ),
    ).rejects.toThrow();
  });

  it("rejects negative delivery attempt counts", async () => {
    const userId = await insertUser(database);
    const subscriptionId = await insertSubscription(
      database,
      "https://push.example.test/delivery-attempts",
      userId,
    );
    const eventId = randomUUID();
    await insertOutbox(database, eventId, null);
    await expect(
      database.query(
        `INSERT INTO push_deliveries (outbox_event_id, subscription_id, attempt_count)
         VALUES ($1, $2, -1)`,
        [eventId, subscriptionId],
      ),
    ).rejects.toThrow();
  });

  it("creates the partial deadline index without using now()", async () => {
    const indexes = await database.query<IndexRow>(
      `SELECT indexname, indexdef
       FROM pg_indexes
       WHERE indexname = 'tasks_due_at_active_idx'`,
    );
    expect(indexes.rows).toHaveLength(1);
    expect(indexes.rows[0]?.indexdef).toContain("due_at IS NOT NULL");
    expect(indexes.rows[0]?.indexdef).toContain("ASSIGNED");
    expect(indexes.rows[0]?.indexdef).toContain("ACKNOWLEDGED");
    expect(indexes.rows[0]?.indexdef).toContain("IN_PROGRESS");
    expect(indexes.rows[0]?.indexdef).not.toContain("now()");
  });

  it("records schema version 6 only after the successful migration", async () => {
    const result = await database.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 6",
    );
    expect(Number(result.rows[0]?.count)).toBe(1);
  });

  it("commits and rolls back generic database transactions", async () => {
    const committedId = randomUUID();
    await database.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
         VALUES ($1, $1, 'test.transaction.committed', now(), '{}'::jsonb)`,
        [committedId],
      );
    });
    const committed = await database.query<CountRow>(
      "SELECT count(*) AS count FROM outbox_events WHERE id = $1",
      [committedId],
    );
    expect(Number(committed.rows[0]?.count)).toBe(1);

    const rolledBackId = randomUUID();
    await expect(
      database.transaction(async (transaction) => {
        await transaction.query(
          `INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
           VALUES ($1, $1, 'test.transaction.rolled_back', now(), '{}'::jsonb)`,
          [rolledBackId],
        );
        throw new Error("rollback-test");
      }),
    ).rejects.toThrow("rollback-test");
    const rolledBack = await database.query<CountRow>(
      "SELECT count(*) AS count FROM outbox_events WHERE id = $1",
      [rolledBackId],
    );
    expect(Number(rolledBack.rows[0]?.count)).toBe(0);
  });

  it("can start again without duplicating or corrupting schema v6", async () => {
    await database.onApplicationShutdown();
    database = createDatabase(dataDir);
    await database.onModuleInit();
    const versions = await database.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 6",
    );
    const tables = await database.query<CountRow>(
      `SELECT count(*) AS count
       FROM information_schema.tables
       WHERE table_name = 'push_deliveries'`,
    );
    expect(Number(versions.rows[0]?.count)).toBe(1);
    expect(Number(tables.rows[0]?.count)).toBe(1);
  }, 60_000);
});

describe("DatabaseService schema v6 legacy upgrade", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v6-legacy-"));
  const userId = randomUUID();
  const legacyEndpoint = "https://push.example.test/legacy";
  const legacyPayload = { endpoint: legacyEndpoint, keys: { auth: "legacy-auth", p256dh: "legacy-key" } };
  const legacyCreatedAt = "2026-08-10T08:00:00.000Z";
  const legacyUpdatedAt = "2026-08-11T09:30:00.000Z";
  const publishedEventId = randomUUID();
  const unpublishedEventId = randomUUID();
  let database: DatabaseService;

  beforeAll(async () => {
    const pglite = new PGlite(dataDir);
    await pglite.waitReady;
    await pglite.exec(`
      CREATE TABLE schema_migrations (
        version integer PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO schema_migrations (version) VALUES (1), (2), (3), (4), (5);

      CREATE TABLE users (
        id uuid PRIMARY KEY,
        display_name text NOT NULL,
        email text,
        employee_code text,
        secret_hash text NOT NULL,
        active boolean NOT NULL DEFAULT true,
        roles jsonb NOT NULL,
        location_ids jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        failed_login_attempts integer NOT NULL DEFAULT 0,
        locked_until timestamptz NULL
      );

      CREATE TABLE push_subscriptions (
        endpoint text PRIMARY KEY,
        user_id uuid NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );

      CREATE TABLE outbox_events (
        id uuid PRIMARY KEY,
        aggregate_id uuid NOT NULL,
        event_type text NOT NULL,
        occurred_at timestamptz NOT NULL,
        payload jsonb NOT NULL,
        published_at timestamptz NULL
      );
    `);
    const now = new Date().toISOString();
    await pglite.query(
      `INSERT INTO users
         (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
       VALUES ($1, 'Legacy User', 'legacy.user', 'test-only-hash', $2::jsonb, $3::jsonb, $4, $4)`,
      [userId, JSON.stringify(["STAFF"]), JSON.stringify([locationId]), now],
    );
    await pglite.query(
      `INSERT INTO push_subscriptions
         (endpoint, user_id, payload, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5)`,
      [legacyEndpoint, userId, JSON.stringify(legacyPayload), legacyCreatedAt, legacyUpdatedAt],
    );
    await pglite.query(
      `INSERT INTO outbox_events
         (id, aggregate_id, event_type, occurred_at, payload, published_at)
       VALUES
         ($1, $3, 'task.resolve', '2026-08-12T10:00:00.000Z', $4::jsonb,
          '2026-08-12T10:05:00.000Z'),
         ($2, $3, 'task.start', '2026-08-12T09:00:00.000Z', $5::jsonb, NULL)`,
      [
        publishedEventId,
        unpublishedEventId,
        randomUUID(),
        JSON.stringify({ historical: "published" }),
        JSON.stringify({ historical: "unpublished" }),
      ],
    );
    await pglite.close();

    database = createDatabase(dataDir);
    await database.onModuleInit();
  }, 60_000);

  afterAll(async () => {
    await database.onApplicationShutdown();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("preserves the legacy subscription and its ownership payload and timestamps", async () => {
    const result = await database.query<LegacySubscriptionRow>(
      `SELECT id, endpoint, user_id, payload, created_at, updated_at
       FROM push_subscriptions WHERE endpoint = $1`,
      [legacyEndpoint],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      endpoint: legacyEndpoint,
      payload: legacyPayload,
      user_id: userId,
    });
    expect(asIso(result.rows[0]?.created_at ?? null)).toBe(legacyCreatedAt);
    expect(asIso(result.rows[0]?.updated_at ?? null)).toBe(legacyUpdatedAt);
  });

  it("assigns a UUID id to the legacy subscription", async () => {
    const result = await database.query<LegacySubscriptionRow>(
      "SELECT id FROM push_subscriptions WHERE endpoint = $1",
      [legacyEndpoint],
    );
    expect(result.rows[0]?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("preserves historical outbox payloads and published_at values", async () => {
    const published = await database.query<LegacyOutboxRow>(
      `SELECT payload, published_at, deduplication_key
       FROM outbox_events WHERE id = $1`,
      [publishedEventId],
    );
    const unpublished = await database.query<LegacyOutboxRow>(
      `SELECT payload, published_at, deduplication_key
       FROM outbox_events WHERE id = $1`,
      [unpublishedEventId],
    );
    expect(published.rows[0]?.payload).toEqual({ historical: "published" });
    expect(asIso(published.rows[0]?.published_at ?? null)).toBe(
      "2026-08-12T10:05:00.000Z",
    );
    expect(published.rows[0]?.deduplication_key).toBeNull();
    expect(unpublished.rows[0]).toMatchObject({
      deduplication_key: null,
      payload: { historical: "unpublished" },
      published_at: null,
    });
  });
});

describe("DatabaseService schema v6 rollback and PostgreSQL-only protections", () => {
  it("rolls back all v6 changes and omits version 6 when a legacy user_id is orphaned", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v6-orphan-"));
    const pglite = new PGlite(dataDir);
    await pglite.waitReady;
    await pglite.exec(`
      CREATE TABLE schema_migrations (
        version integer PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO schema_migrations (version) VALUES (1), (2), (3), (4), (5);

      CREATE TABLE users (
        id uuid PRIMARY KEY,
        display_name text NOT NULL,
        email text,
        employee_code text,
        secret_hash text NOT NULL,
        active boolean NOT NULL DEFAULT true,
        roles jsonb NOT NULL,
        location_ids jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        failed_login_attempts integer NOT NULL DEFAULT 0,
        locked_until timestamptz NULL
      );

      CREATE TABLE push_subscriptions (
        endpoint text PRIMARY KEY,
        user_id uuid NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
    `);
    await pglite.query(
      `INSERT INTO push_subscriptions
         (endpoint, user_id, payload, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, now(), now())`,
      [
        "https://push.example.test/orphan-legacy",
        randomUUID(),
        JSON.stringify({ keys: {} }),
      ],
    );
    await pglite.close();

    const database = createDatabase(dataDir);
    await expect(database.onModuleInit()).rejects.toThrow(/user_id fără corespondent/);
    await database.onApplicationShutdown();

    const inspection = new PGlite(dataDir);
    await inspection.waitReady;
    const version = await inspection.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 6",
    );
    const idColumn = await inspection.query<CountRow>(
      `SELECT count(*) AS count
       FROM information_schema.columns
       WHERE table_name = 'push_subscriptions' AND column_name = 'id'`,
    );
    const deliveryTable = await inspection.query<CountRow>(
      `SELECT count(*) AS count
       FROM information_schema.tables
       WHERE table_name = 'push_deliveries'`,
    );
    expect(Number(version.rows[0]?.count)).toBe(0);
    expect(Number(idColumn.rows[0]?.count)).toBe(0);
    expect(Number(deliveryTable.rows[0]?.count)).toBe(0);
    await inspection.close();
    rmSync(dataDir, { force: true, recursive: true });
  }, 60_000);

  it("uses a PostgreSQL advisory transaction lock for concurrent API startups", () => {
    expect(POSTGRES_SCHEMA_V6_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V6_LOCK_SQL).toContain("barrels-hub-schema-v6");
  });

  it("enables RLS and revokes direct anon and authenticated access in PostgreSQL", () => {
    expect(POSTGRES_SCHEMA_V6_SECURITY_SQL).toContain(
      "ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V6_SECURITY_SQL).toContain(
      "ALTER TABLE push_deliveries ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V6_SECURITY_SQL).toContain(
      "REVOKE ALL PRIVILEGES ON TABLE push_subscriptions FROM anon",
    );
    expect(POSTGRES_SCHEMA_V6_SECURITY_SQL).toContain(
      "REVOKE ALL PRIVILEGES ON TABLE push_deliveries FROM authenticated",
    );
    expect(POSTGRES_SCHEMA_V6_SECURITY_SQL).not.toContain("FORCE ROW LEVEL SECURITY");
  });
});
