import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

const schemaMigrationV1V2 = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE SEQUENCE IF NOT EXISTS work_request_code_seq;
  CREATE SEQUENCE IF NOT EXISTS task_code_seq;

  CREATE TABLE IF NOT EXISTS work_requests (
    id uuid PRIMARY KEY,
    reporter_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT work_requests_reporter_idempotency_unique
      UNIQUE (reporter_id, idempotency_key)
  );

  CREATE INDEX IF NOT EXISTS work_requests_location_idx
    ON work_requests ((payload->>'locationId'));
  CREATE INDEX IF NOT EXISTS work_requests_status_idx
    ON work_requests ((payload->>'status'));

  CREATE TABLE IF NOT EXISTS tasks (
    id uuid PRIMARY KEY,
    source_request_id uuid NOT NULL REFERENCES work_requests(id),
    assignee_id uuid NOT NULL,
    location_id uuid NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  );

  CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (assignee_id);
  CREATE INDEX IF NOT EXISTS tasks_location_idx ON tasks (location_id);
  CREATE INDEX IF NOT EXISTS tasks_status_idx ON tasks ((payload->>'status'));

  CREATE TABLE IF NOT EXISTS manager_notifications (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES tasks(id),
    location_id uuid NOT NULL,
    notification_type text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL
  );

  CREATE INDEX IF NOT EXISTS manager_notifications_location_created_idx
    ON manager_notifications (location_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS audit_events (
    id uuid PRIMARY KEY,
    actor_id uuid NOT NULL,
    action text NOT NULL,
    resource_id uuid NOT NULL,
    resource_type text NOT NULL,
    occurred_at timestamptz NOT NULL,
    metadata jsonb
  );

  CREATE INDEX IF NOT EXISTS audit_events_resource_idx
    ON audit_events (resource_type, resource_id, occurred_at);

  CREATE TABLE IF NOT EXISTS outbox_events (
    id uuid PRIMARY KEY,
    aggregate_id uuid NOT NULL,
    event_type text NOT NULL,
    occurred_at timestamptz NOT NULL,
    payload jsonb NOT NULL,
    published_at timestamptz
  );

  CREATE INDEX IF NOT EXISTS outbox_events_unpublished_idx
    ON outbox_events (occurred_at) WHERE published_at IS NULL;

  INSERT INTO schema_migrations (version) VALUES (1)
  ON CONFLICT (version) DO NOTHING;

  CREATE TABLE IF NOT EXISTS users (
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
    CONSTRAINT users_login_identifier_required
      CHECK (email IS NOT NULL OR employee_code IS NOT NULL)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique
    ON users (lower(email)) WHERE email IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS users_employee_code_unique
    ON users (lower(employee_code)) WHERE employee_code IS NOT NULL;
  CREATE INDEX IF NOT EXISTS users_active_idx ON users (active);

  INSERT INTO schema_migrations (version) VALUES (2)
  ON CONFLICT (version) DO NOTHING;
`;

export const SCHEMA_MIGRATION_V3_DDL_SQL = `
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint text PRIMARY KEY,
    user_id uuid NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  );

  CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
    ON push_subscriptions (user_id);
`;

const schemaMigrationV4V5 = `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_at timestamptz NULL;

  INSERT INTO schema_migrations (version) VALUES (4)
  ON CONFLICT (version) DO NOTHING;

  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0;

  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS locked_until timestamptz NULL;

  INSERT INTO schema_migrations (version) VALUES (5)
  ON CONFLICT (version) DO NOTHING;
`;

export const POSTGRES_SCHEMA_V3_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v3'))";

export const INCONSISTENT_SCHEMA_MIGRATION_LEDGER = "INCONSISTENT_SCHEMA_MIGRATION_LEDGER";

export class InconsistentSchemaMigrationLedgerError extends Error {
  readonly code = INCONSISTENT_SCHEMA_MIGRATION_LEDGER;

  constructor() {
    super("Schema migration v3 is missing while later migrations are present.");
    this.name = "InconsistentSchemaMigrationLedgerError";
  }
}

const schemaMigrationV6Preparation = `
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint text PRIMARY KEY,
    user_id uuid NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  );

  ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS id uuid NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS expiration_time timestamptz NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS last_success_at timestamptz NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS last_failure_at timestamptz NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS last_status_code integer NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS last_error_code text NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS disabled_at timestamptz NULL;
  ALTER TABLE push_subscriptions
    ADD COLUMN IF NOT EXISTS disabled_reason text NULL;

  UPDATE push_subscriptions
  SET id = gen_random_uuid()
  WHERE id IS NULL;
`;

const schemaMigrationV6Completion = `
  ALTER TABLE push_subscriptions ALTER COLUMN id SET DEFAULT gen_random_uuid();
  ALTER TABLE push_subscriptions ALTER COLUMN id SET NOT NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_id_unique
    ON push_subscriptions (id);
  CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
    ON push_subscriptions (user_id);
  CREATE INDEX IF NOT EXISTS push_subscriptions_active_user_idx
    ON push_subscriptions (user_id) WHERE active = true;

  ALTER TABLE outbox_events
    ADD COLUMN IF NOT EXISTS deduplication_key text NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS outbox_events_deduplication_key_unique
    ON outbox_events (deduplication_key)
    WHERE deduplication_key IS NOT NULL;

  CREATE TABLE IF NOT EXISTS push_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    outbox_event_id uuid NOT NULL REFERENCES outbox_events(id) ON DELETE RESTRICT,
    subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'PENDING',
    attempt_count integer NOT NULL DEFAULT 0,
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_owner text NULL,
    lease_expires_at timestamptz NULL,
    last_attempt_at timestamptz NULL,
    sent_at timestamptz NULL,
    cancelled_at timestamptz NULL,
    last_status_code integer NULL,
    last_error_code text NULL,
    cancellation_reason_code text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT push_deliveries_event_subscription_unique
      UNIQUE (outbox_event_id, subscription_id),
    CONSTRAINT push_deliveries_attempt_count_nonnegative
      CHECK (attempt_count >= 0),
    CONSTRAINT push_deliveries_status_valid
      CHECK (
        status IN ('PENDING', 'PROCESSING', 'SENT', 'CANCELLED', 'PERMANENT_FAILURE')
      )
  );

  CREATE INDEX IF NOT EXISTS push_deliveries_pending_idx
    ON push_deliveries (status, available_at, lease_expires_at)
    WHERE status IN ('PENDING', 'PROCESSING');

  CREATE INDEX IF NOT EXISTS tasks_due_at_active_idx
    ON tasks (due_at)
    WHERE due_at IS NOT NULL
      AND (payload->>'status') IN ('ASSIGNED', 'ACKNOWLEDGED', 'IN_PROGRESS');
`;

export const POSTGRES_SCHEMA_V6_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v6'))";

export const POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v7-security'))";

export const POSTGRES_SCHEMA_V6_SECURITY_SQL = `
  ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE push_deliveries ENABLE ROW LEVEL SECURITY;

  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE push_subscriptions FROM anon';
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE push_deliveries FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE push_subscriptions FROM authenticated';
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE push_deliveries FROM authenticated';
    END IF;
  END
  $$;
`;

export const SCHEMA_MIGRATION_V8_SQL = `
  CREATE TABLE attachments (
    id uuid PRIMARY KEY,
    work_request_id uuid NULL REFERENCES work_requests(id) ON DELETE RESTRICT,
    task_id uuid NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    idempotency_key text NOT NULL,
    staging_object_key text NOT NULL UNIQUE,
    object_key text NULL UNIQUE,
    declared_mime_type text NOT NULL,
    declared_size_bytes bigint NOT NULL,
    detected_mime_type text NULL,
    normalized_mime_type text NULL,
    size_bytes bigint NULL,
    normalized_size_bytes bigint NULL,
    width integer NULL,
    height integer NULL,
    sha256 text NULL,
    attachment_role text NOT NULL,
    caption text NULL,
    status text NOT NULL,
    failure_code text NULL,
    processing_attempt_count integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    uploaded_at timestamptz NULL,
    processing_started_at timestamptz NULL,
    available_at timestamptz NULL,
    rejected_at timestamptz NULL,
    cancelled_at timestamptz NULL,
    CONSTRAINT attachments_exactly_one_target_check CHECK (
      (work_request_id IS NOT NULL AND task_id IS NULL)
      OR (work_request_id IS NULL AND task_id IS NOT NULL)
    ),
    CONSTRAINT attachments_role_check CHECK (
      attachment_role IN ('REPORT', 'PROGRESS', 'RESOLUTION')
    ),
    CONSTRAINT attachments_status_check CHECK (
      status IN (
        'INITIATED', 'UPLOADED', 'PROCESSING', 'AVAILABLE',
        'REJECTED', 'FAILED', 'CANCELLED'
      )
    ),
    CONSTRAINT attachments_declared_size_check CHECK (
      declared_size_bytes > 0 AND declared_size_bytes <= 10485760
    ),
    CONSTRAINT attachments_size_check CHECK (
      size_bytes IS NULL OR (size_bytes > 0 AND size_bytes <= 10485760)
    ),
    CONSTRAINT attachments_normalized_size_check CHECK (
      normalized_size_bytes IS NULL OR normalized_size_bytes > 0
    ),
    CONSTRAINT attachments_width_check CHECK (width IS NULL OR width > 0),
    CONSTRAINT attachments_height_check CHECK (height IS NULL OR height > 0),
    CONSTRAINT attachments_pixel_count_check CHECK (
      width IS NULL OR height IS NULL OR width::bigint * height::bigint <= 20000000
    ),
    CONSTRAINT attachments_processing_attempt_count_check CHECK (
      processing_attempt_count >= 0
    ),
    CONSTRAINT attachments_available_check CHECK (
      status <> 'AVAILABLE'
      OR (
        object_key IS NOT NULL
        AND detected_mime_type IS NOT NULL
        AND normalized_mime_type IS NOT NULL
        AND normalized_size_bytes IS NOT NULL
        AND width IS NOT NULL
        AND height IS NOT NULL
        AND sha256 IS NOT NULL
        AND available_at IS NOT NULL
      )
    ),
    CONSTRAINT attachments_uploader_idempotency_unique UNIQUE (
      uploaded_by_user_id, idempotency_key
    )
  );

  CREATE INDEX attachments_work_request_created_idx
    ON attachments (work_request_id, created_at);
  CREATE INDEX attachments_task_created_idx
    ON attachments (task_id, created_at);
  CREATE INDEX attachments_status_updated_idx
    ON attachments (status, updated_at);
`;

export const POSTGRES_SCHEMA_V8_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v8'))";

export const POSTGRES_SCHEMA_V8_SECURITY_SQL = `
  ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;

  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE attachments FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE attachments FROM authenticated';
    END IF;
  END
  $$;
`;

export const SCHEMA_MIGRATION_V9_SQL = `
  ALTER TABLE attachments
    ADD COLUMN attachment_purpose text NULL,
    ADD COLUMN blockage_started_at timestamptz NULL,
    ADD CONSTRAINT attachments_blockage_evidence_check CHECK (
      CASE
        WHEN attachment_purpose IS NULL THEN blockage_started_at IS NULL
        WHEN attachment_purpose = 'BLOCKAGE_EVIDENCE' THEN
          attachment_role = 'PROGRESS'
          AND task_id IS NOT NULL
          AND work_request_id IS NULL
          AND blockage_started_at IS NOT NULL
        ELSE FALSE
      END
    );
`;

export const POSTGRES_SCHEMA_V9_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v9'))";

export const SCHEMA_MIGRATION_V10_SQL = `
  ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS blocked_review_at timestamptz NULL;

  CREATE INDEX IF NOT EXISTS tasks_blocked_review_due_idx
    ON public.tasks (blocked_review_at, id)
    WHERE blocked_review_at IS NOT NULL
      AND payload->>'status' = 'BLOCKED';
`;

export const POSTGRES_SCHEMA_V10_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v10'))";

export const POSTGRES_SCHEMA_V7_SECURITY_SQL = `
  ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.work_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.manager_notifications ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE public.users FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.tasks FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.work_requests FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.manager_notifications FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.audit_events FROM anon, authenticated;
  REVOKE ALL PRIVILEGES ON TABLE public.outbox_events FROM anon, authenticated;

  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL PRIVILEGES ON FUNCTIONS FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
`;

interface MigrationExecutor {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface ExistsRow extends QueryResultRow {
  exists: boolean;
}

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface SchemaV3InvariantsRow extends QueryResultRow {
  column_count: string | number;
  endpoint_primary_key: boolean;
  user_index: boolean;
}

interface SchemaV10ColumnInvariantsRow extends QueryResultRow {
  column_default: string | null;
  data_type: string;
  is_nullable: string;
}

interface SchemaV10IndexInvariantsRow extends QueryResultRow {
  access_method: string;
  first_key: string | null;
  index_expression: boolean;
  index_kind: string;
  indexed_attribute_count: number;
  is_exclusion: boolean;
  is_partial: boolean;
  is_primary: boolean;
  is_ready: boolean;
  is_unique: boolean;
  is_valid: boolean;
  key_attribute_count: number;
  predicate: string | null;
  second_key: string | null;
  table_name: string;
  table_schema: string;
}

function normalizeSchemaV10Predicate(predicate: string | null | undefined): string {
  return (predicate ?? "")
    .toLowerCase()
    .replace(/::text\b/g, "")
    .replace(/[\s()]+/g, "");
}

const SCHEMA_V10_EXPECTED_PREDICATE =
  "blocked_review_atisnotnullandpayload->>'status'='blocked'";

export interface DatabaseTransaction {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private pglite?: PGlite;
  private pool?: Pool;

  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.storage !== "memory";
  }

  get storage(): "memory" | "pglite" | "postgres" {
    const configured = this.config.get<string>("DATA_STORE", "pglite").toLowerCase();
    if (configured === "memory" || configured === "postgres") return configured;
    return "pglite";
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.warn("DATA_STORE=memory: datele se reseteaza la repornirea API-ului.");
      return;
    }

    if (this.storage === "postgres") {
      const connectionString = this.config.get<string>("DATABASE_URL");
      if (!connectionString) {
        throw new Error("DATABASE_URL este obligatoriu cand DATA_STORE=postgres.");
      }
      this.pool = new Pool({ connectionString });
      await this.pool.query("SELECT 1");
    } else {
      const dataDir = this.config.get<string>("PGLITE_DATA_DIR", "./data/pglite");
      mkdirSync(dataDir, { recursive: true });
      this.pglite = new PGlite(dataDir);
      await this.pglite.waitReady;
    }

    if (this.pglite) await this.pglite.exec(schemaMigrationV1V2);
    else await this.pool?.query(schemaMigrationV1V2);

    await this.runSchemaMigrationV3();

    if (this.pglite) await this.pglite.exec(schemaMigrationV4V5);
    else await this.pool?.query(schemaMigrationV4V5);

    await this.runSchemaMigrationV6();
    await this.runSchemaMigrationV7Security();
    await this.runSchemaMigrationV8();
    await this.runSchemaMigrationV9();
    await this.runSchemaMigrationV10();
    this.logger.log(`${this.storage} conectat; schema v10 este pregatita.`);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
    await this.pglite?.close();
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<QueryResult<Row>> {
    if (this.pool) return this.pool.query<Row>(text, [...values]);
    if (this.pglite) {
      const result = await this.pglite.query<Row>(text, [...values] as never[]);
      return result as unknown as QueryResult<Row>;
    }
    throw new Error("PostgreSQL nu este activ.");
  }

  async transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work({
          query: <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            values: readonly unknown[] = [],
          ) => client.query<Row>(text, [...values]),
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    if (this.pglite) {
      await this.pglite.exec("BEGIN");
      try {
        const result = await work({
          query: async <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            values: readonly unknown[] = [],
          ) => {
            const queryResult = await this.pglite?.query<Row>(text, [...values] as never[]);
            return queryResult as unknown as QueryResult<Row>;
          },
        });
        await this.pglite.exec("COMMIT");
        return result;
      } catch (error) {
        await this.pglite.exec("ROLLBACK");
        throw error;
      }
    }

    throw new Error("PostgreSQL nu este activ.");
  }

  async nextSequence(name: "task_code_seq" | "work_request_code_seq"): Promise<number> {
    const result = await this.query<{ value: string }>(`SELECT nextval('${name}') AS value`);
    const value = result.rows[0]?.value;
    if (!value) throw new Error(`Secventa ${name} nu a returnat o valoare.`);
    return Number(value);
  }

  private async runSchemaMigrationV3(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V3_LOCK_SQL);
        await this.applySchemaMigrationV3(this.postgresMigrationExecutor(client));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;

    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };

    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV3(executor);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private async applySchemaMigrationV3(executor: MigrationExecutor): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 3) AS exists",
    );
    if (applied.rows[0]?.exists) return;

    const laterMigrations = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 3) AS exists",
    );
    if (laterMigrations.rows[0]?.exists) {
      throw new InconsistentSchemaMigrationLedgerError();
    }

    await executor.exec(SCHEMA_MIGRATION_V3_DDL_SQL);
    await this.assertSchemaMigrationV3Invariants(executor);
    await executor.exec(`
      INSERT INTO schema_migrations (version) VALUES (3)
      ON CONFLICT (version) DO NOTHING
    `);
  }

  private async assertSchemaMigrationV3Invariants(executor: MigrationExecutor): Promise<void> {
    const result = await executor.query<SchemaV3InvariantsRow>(`
      SELECT
        (
          SELECT count(*)
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'push_subscriptions'
            AND column_name IN ('endpoint', 'user_id', 'payload', 'created_at', 'updated_at')
        ) AS column_count,
        EXISTS (
          SELECT 1
          FROM information_schema.table_constraints constraint_record
          JOIN information_schema.key_column_usage key_column
            ON key_column.constraint_schema = constraint_record.constraint_schema
           AND key_column.constraint_name = constraint_record.constraint_name
          WHERE constraint_record.table_schema = 'public'
            AND constraint_record.table_name = 'push_subscriptions'
            AND constraint_record.constraint_type = 'PRIMARY KEY'
            AND key_column.column_name = 'endpoint'
        ) AS endpoint_primary_key,
        EXISTS (
          SELECT 1
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename = 'push_subscriptions'
            AND indexname = 'push_subscriptions_user_idx'
        ) AS user_index
    `);
    const invariants = result.rows[0];
    if (
      Number(invariants?.column_count ?? 0) !== 5 ||
      !invariants?.endpoint_primary_key ||
      !invariants.user_index
    ) {
      throw new Error("Schema migration v3 invariant verification failed.");
    }
  }

  private async runSchemaMigrationV6(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V6_LOCK_SQL);
        await this.applySchemaMigrationV6(this.postgresMigrationExecutor(client), true);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;

    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };

    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV6(executor, false);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private async runSchemaMigrationV7Security(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V7_SECURITY_LOCK_SQL);
        await this.applySchemaMigrationV7Security(this.postgresMigrationExecutor(client), true);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;

    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };

    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV7Security(executor, false);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private async runSchemaMigrationV8(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V8_LOCK_SQL);
        await this.applySchemaMigrationV8(this.postgresMigrationExecutor(client), true);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;

    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };

    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV8(executor, false);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private async runSchemaMigrationV9(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V9_LOCK_SQL);
        await this.applySchemaMigrationV9(this.postgresMigrationExecutor(client));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;

    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };

    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV9(executor);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private async runSchemaMigrationV10(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V10_LOCK_SQL);
        await this.applySchemaMigrationV10(this.postgresMigrationExecutor(client));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }

    if (!this.pglite) return;
    const executor: MigrationExecutor = {
      exec: async (sql) => {
        await this.pglite?.exec(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await this.pglite?.query<Row>(text, [...values] as never[]);
        return { rows: result?.rows ?? [] };
      },
    };
    await executor.exec("BEGIN");
    try {
      await this.applySchemaMigrationV10(executor);
      await executor.exec("COMMIT");
    } catch (error) {
      await executor.exec("ROLLBACK");
      throw error;
    }
  }

  private postgresMigrationExecutor(client: PoolClient): MigrationExecutor {
    return {
      exec: async (sql) => {
        await client.query(sql);
      },
      query: async <Row extends QueryResultRow = QueryResultRow>(
        text: string,
        values: readonly unknown[] = [],
      ) => {
        const result = await client.query<Row>(text, [...values]);
        return { rows: result.rows };
      },
    };
  }

  private async applySchemaMigrationV6(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 6) AS exists",
    );
    if (applied.rows[0]?.exists) return;

    await executor.exec(schemaMigrationV6Preparation);

    const nullIds = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM push_subscriptions WHERE id IS NULL",
    );
    if (Number(nullIds.rows[0]?.count ?? 0) !== 0) {
      throw new Error("Migrarea v6 nu a putut genera id pentru toate subscripțiile Web Push.");
    }

    await executor.exec(schemaMigrationV6Completion);

    const orphanUsers = await executor.query<CountRow>(
      `SELECT count(*) AS count
       FROM push_subscriptions subscription
       LEFT JOIN users app_user ON app_user.id = subscription.user_id
       WHERE app_user.id IS NULL`,
    );
    if (Number(orphanUsers.rows[0]?.count ?? 0) !== 0) {
      throw new Error(
        "Migrarea v6 a fost oprită: push_subscriptions conține user_id fără corespondent în users.",
      );
    }

    if (
      !(await this.constraintExists(
        executor,
        "push_subscriptions",
        "push_subscriptions_failure_count_nonnegative",
      ))
    ) {
      await executor.exec(`
        ALTER TABLE push_subscriptions
        ADD CONSTRAINT push_subscriptions_failure_count_nonnegative
        CHECK (failure_count >= 0)
      `);
    }

    if (
      !(await this.constraintExists(
        executor,
        "push_subscriptions",
        "push_subscriptions_user_id_fkey",
      ))
    ) {
      await executor.exec(`
        ALTER TABLE push_subscriptions
        ADD CONSTRAINT push_subscriptions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
      `);
    }

    if (includePostgresSecurity) {
      await executor.exec(POSTGRES_SCHEMA_V6_SECURITY_SQL);
    }

    await executor.exec(`
      INSERT INTO schema_migrations (version) VALUES (6)
      ON CONFLICT (version) DO NOTHING
    `);
  }

  private async applySchemaMigrationV7Security(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 7) AS exists",
    );
    if (applied.rows[0]?.exists) return;

    if (includePostgresSecurity) await executor.exec(POSTGRES_SCHEMA_V7_SECURITY_SQL);

    await executor.exec(`
      INSERT INTO schema_migrations (version) VALUES (7)
      ON CONFLICT (version) DO NOTHING
    `);
  }

  private async applySchemaMigrationV8(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 8) AS exists",
    );
    if (applied.rows[0]?.exists) return;

    await executor.exec(SCHEMA_MIGRATION_V8_SQL);

    if (includePostgresSecurity) {
      await executor.exec(POSTGRES_SCHEMA_V8_SECURITY_SQL);
    }

    await executor.exec(`
      INSERT INTO schema_migrations (version) VALUES (8)
    `);
  }

  private async applySchemaMigrationV9(executor: MigrationExecutor): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 9) AS exists",
    );
    if (applied.rows[0]?.exists) return;

    await executor.exec(SCHEMA_MIGRATION_V9_SQL);

    await executor.exec(`
      INSERT INTO schema_migrations (version) VALUES (9)
    `);
  }

  private async applySchemaMigrationV10(executor: MigrationExecutor): Promise<void> {
    const applied = await executor.query<ExistsRow>(
      "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 10) AS exists",
    );
    const alreadyApplied = Boolean(applied.rows[0]?.exists);
    if (!alreadyApplied) await executor.exec(SCHEMA_MIGRATION_V10_SQL);

    await this.verifySchemaMigrationV10(executor);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (10)");
    }
  }

  private async verifySchemaMigrationV10(executor: MigrationExecutor): Promise<void> {
    const columnInvariant = await executor.query<SchemaV10ColumnInvariantsRow>(`
      SELECT data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'tasks'
        AND column_name = 'blocked_review_at'
    `);
    const column = columnInvariant.rows[0];
    const validColumn =
      columnInvariant.rows.length === 1 &&
      column?.data_type === "timestamp with time zone" &&
      column.is_nullable === "YES" &&
      column.column_default === null;
    if (!validColumn) throw new Error("Schema migration v10 invariant verification failed.");

    const indexInvariant = await executor.query<SchemaV10IndexInvariantsRow>(`
      SELECT table_namespace.nspname AS table_schema,
             table_relation.relname AS table_name,
             index_relation.relkind AS index_kind,
             access_method.amname AS access_method,
             index_info.indisvalid AS is_valid,
             index_info.indisready AS is_ready,
             index_info.indisunique AS is_unique,
             index_info.indisprimary AS is_primary,
             index_info.indisexclusion AS is_exclusion,
             index_info.indnkeyatts AS key_attribute_count,
             index_info.indnatts AS indexed_attribute_count,
             index_info.indexprs IS NOT NULL AS index_expression,
             index_info.indpred IS NOT NULL AS is_partial,
             first_attribute.attname AS first_key,
             second_attribute.attname AS second_key,
             pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate
      FROM pg_index index_info
      JOIN pg_class index_relation ON index_relation.oid = index_info.indexrelid
      JOIN pg_class table_relation ON table_relation.oid = index_info.indrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_relation.relnamespace
      JOIN pg_am access_method ON access_method.oid = index_relation.relam
      LEFT JOIN pg_attribute first_attribute
        ON first_attribute.attrelid = table_relation.oid
       AND first_attribute.attnum = index_info.indkey[0]
      LEFT JOIN pg_attribute second_attribute
        ON second_attribute.attrelid = table_relation.oid
       AND second_attribute.attnum = index_info.indkey[1]
      WHERE table_namespace.nspname = 'public'
        AND table_relation.relname = 'tasks'
        AND index_relation.relname = 'tasks_blocked_review_due_idx'
    `);
    const index = indexInvariant.rows[0];
    const validIndex =
      indexInvariant.rows.length === 1 &&
      index?.table_schema === "public" &&
      index.table_name === "tasks" &&
      index.index_kind === "i" &&
      index.access_method === "btree" &&
      index.is_valid === true &&
      index.is_ready === true &&
      index.is_unique === false &&
      index.is_primary === false &&
      index.is_exclusion === false &&
      Number(index.key_attribute_count) === 2 &&
      Number(index.indexed_attribute_count) === 2 &&
      index.index_expression === false &&
      index.is_partial === true &&
      index.first_key === "blocked_review_at" &&
      index.second_key === "id" &&
      normalizeSchemaV10Predicate(index.predicate) === SCHEMA_V10_EXPECTED_PREDICATE;
    if (!validIndex) throw new Error("Schema migration v10 invariant verification failed.");
  }

  private async constraintExists(
    executor: MigrationExecutor,
    tableName: string,
    constraintName: string,
  ): Promise<boolean> {
    const result = await executor.query<ExistsRow>(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_constraint
         WHERE conrelid = $1::regclass AND conname = $2
       ) AS exists`,
      [tableName, constraintName],
    );
    return result.rows[0]?.exists ?? false;
  }
}
