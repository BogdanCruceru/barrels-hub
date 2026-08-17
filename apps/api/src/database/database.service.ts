import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool, type QueryResult, type QueryResultRow } from "pg";

const schemaMigration = `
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

  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_at timestamptz NULL;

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

  INSERT INTO schema_migrations (version) VALUES (4)
  ON CONFLICT (version) DO NOTHING;

  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0;

  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS locked_until timestamptz NULL;

  INSERT INTO schema_migrations (version) VALUES (5)
  ON CONFLICT (version) DO NOTHING;
`;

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

    if (this.pglite) await this.pglite.exec(schemaMigration);
    else await this.pool?.query(schemaMigration);
    this.logger.log(`${this.storage} conectat; schema v5 este pregatita.`);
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

  async nextSequence(name: "task_code_seq" | "work_request_code_seq"): Promise<number> {
    const result = await this.query<{ value: string }>(`SELECT nextval('${name}') AS value`);
    const value = result.rows[0]?.value;
    if (!value) throw new Error(`Secventa ${name} nu a returnat o valoare.`);
    return Number(value);
  }
}
