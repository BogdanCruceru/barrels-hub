import { applySchemaMigrationV19 } from "./schema-v19";
import { applySchemaMigrationV20 } from "./schema-v20";
import { applySchemaMigrationV22 } from "./schema-v22";
import { applySchemaMigrationV23 } from "./schema-v23";
import { LEGACY_ATTACHMENT_SCHEMA_VERSION } from "./schema-v24";
import { applySchemaMigrationV21 } from "./schema-v21";
import { connectionTag, safeReleaseErrorCode, schemaPolicy, type ReleaseState } from "../release/release-state";
import { mkdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { postgresTlsOptions } from "./database-tls";

import {
  APPLICATION_TABLES, applyV17, assertFreshTarget, assertZeroOperationalRows, classifySchema, createCleanBaseline,
  CURRENT_SCHEMA_VERSION, INITIALIZATION_LOCK, INITIALIZATION_UNLOCK,
  InitializationError, initializationFailure, type SchemaState,
} from "./database-initialization";
import { applySchemaMigrationV18, POSTGRES_SCHEMA_V18_LOCK_SQL } from "./schema-v18";
import { acquirePgliteOwnership, validateBinding, verifyTargetBinding, type CleanTargetBinding } from "./clean-target";
import { parseProviderProfile, verifyManagedApplication, type ManagedCleanProfile } from "./managed-clean-profile";
import type { SchemaExecutor } from "./schema-contract";
import { commercialStartupVersion, verifyCommercialLegacy } from "./commercial-startup";
import {
  assertBootstrapDemoDisabled, assertExistingBootstrapDirectory, BootstrapError,
  bootstrapFailure, validateBootstrapBinding,
} from "./first-administrator-guard";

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

export const SCHEMA_MIGRATION_V11_SQL = `
  CREATE TABLE IF NOT EXISTS public.auth_session_families (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    idle_expires_at timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    revoked_at timestamptz NULL,
    revocation_reason text NULL,
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT auth_session_families_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT,
    CONSTRAINT auth_session_families_version_positive_check CHECK (version > 0),
    CONSTRAINT auth_session_families_absolute_expiry_check
      CHECK (absolute_expires_at > created_at),
    CONSTRAINT auth_session_families_idle_after_created_check
      CHECK (idle_expires_at > created_at),
    CONSTRAINT auth_session_families_idle_within_absolute_check
      CHECK (idle_expires_at <= absolute_expires_at),
    CONSTRAINT auth_session_families_last_used_check CHECK (last_used_at >= created_at),
    CONSTRAINT auth_session_families_revocation_pair_check CHECK (
      (revoked_at IS NULL AND revocation_reason IS NULL)
      OR (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS public.auth_refresh_tokens (
    id uuid PRIMARY KEY,
    family_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    token_hash_key_version smallint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    rotated_at timestamptz NULL,
    grace_expires_at timestamptz NULL,
    replaced_by uuid NULL,
    generation integer NOT NULL,
    reuse_detected_at timestamptz NULL,
    CONSTRAINT auth_refresh_tokens_id_family_unique UNIQUE (id, family_id),
    CONSTRAINT auth_refresh_tokens_family_id_fkey
      FOREIGN KEY (family_id)
      REFERENCES public.auth_session_families(id) ON DELETE RESTRICT,
    CONSTRAINT auth_refresh_tokens_replacement_same_family_fkey
      FOREIGN KEY (replaced_by, family_id)
      REFERENCES public.auth_refresh_tokens(id, family_id)
      ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT auth_refresh_tokens_hash_key_version_positive_check
      CHECK (token_hash_key_version > 0),
    CONSTRAINT auth_refresh_tokens_generation_positive_check CHECK (generation > 0),
    CONSTRAINT auth_refresh_tokens_hash_length_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT auth_refresh_tokens_expiry_check CHECK (expires_at > created_at),
    CONSTRAINT auth_refresh_tokens_rotation_fields_check CHECK (
      (rotated_at IS NULL AND grace_expires_at IS NULL AND replaced_by IS NULL)
      OR (rotated_at IS NOT NULL AND grace_expires_at IS NOT NULL AND replaced_by IS NOT NULL)
    ),
    CONSTRAINT auth_refresh_tokens_no_self_replacement_check
      CHECK (replaced_by IS NULL OR replaced_by <> id),
    CONSTRAINT auth_refresh_tokens_grace_order_check
      CHECK (rotated_at IS NULL OR grace_expires_at >= rotated_at),
    CONSTRAINT auth_refresh_tokens_reuse_requires_rotation_check
      CHECK (reuse_detected_at IS NULL OR rotated_at IS NOT NULL),
    CONSTRAINT auth_refresh_tokens_reuse_order_check
      CHECK (reuse_detected_at IS NULL OR reuse_detected_at >= rotated_at)
  );

  CREATE INDEX IF NOT EXISTS auth_session_families_active_user_created_idx
    ON public.auth_session_families (user_id, created_at DESC)
    WHERE revoked_at IS NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_tokens_token_hash_unique
    ON public.auth_refresh_tokens (token_hash);

  CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_tokens_family_generation_unique
    ON public.auth_refresh_tokens (family_id, generation);

  CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_tokens_replaced_by_unique
    ON public.auth_refresh_tokens (replaced_by)
    WHERE replaced_by IS NOT NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_tokens_active_family_unique
    ON public.auth_refresh_tokens (family_id)
    WHERE rotated_at IS NULL;
`;

export const POSTGRES_SCHEMA_V11_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v11'))";

export const POSTGRES_SCHEMA_V11_SECURITY_SQL = `
  ALTER TABLE public.auth_session_families ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.auth_refresh_tokens ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE public.auth_session_families FROM PUBLIC;
  REVOKE ALL PRIVILEGES ON TABLE public.auth_refresh_tokens FROM PUBLIC;

  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.auth_session_families FROM anon';
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.auth_refresh_tokens FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.auth_session_families FROM authenticated';
      EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.auth_refresh_tokens FROM authenticated';
    END IF;
  END
  $$;
`;

export const SCHEMA_MIGRATION_V12_SQL = `
  CREATE TABLE public.locations (
    id uuid NOT NULL PRIMARY KEY,
    code text NOT NULL,
    name text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT locations_code_unique UNIQUE (code),
    CONSTRAINT locations_code_canonical_check
      CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
    CONSTRAINT locations_name_check
      CHECK (name = btrim(name) AND char_length(name) >= 1 AND char_length(name) <= 160),
    CONSTRAINT locations_updated_at_check CHECK (updated_at >= created_at)
  );

  CREATE TABLE public.divisions (
    id uuid NOT NULL PRIMARY KEY,
    code text NOT NULL,
    name text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT divisions_code_unique UNIQUE (code),
    CONSTRAINT divisions_code_canonical_check
      CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
    CONSTRAINT divisions_name_check
      CHECK (name = btrim(name) AND char_length(name) >= 1 AND char_length(name) <= 160),
    CONSTRAINT divisions_updated_at_check CHECK (updated_at >= created_at)
  );

  CREATE TABLE public.location_divisions (
    id uuid NOT NULL PRIMARY KEY,
    location_id uuid NOT NULL,
    division_id uuid NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT location_divisions_location_id_fkey
      FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE RESTRICT,
    CONSTRAINT location_divisions_division_id_fkey
      FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE RESTRICT,
    CONSTRAINT location_divisions_location_division_unique UNIQUE (location_id, division_id),
    CONSTRAINT location_divisions_updated_at_check CHECK (updated_at >= created_at)
  );

  CREATE INDEX location_divisions_division_location_idx
    ON public.location_divisions (division_id, location_id);

  INSERT INTO public.locations (id, code, name)
  VALUES
    ('80d56d4a-2165-4c0e-a0e9-d0bf50d69a01', 'BP', 'Barrels Pub'),
    ('80d56d4a-2165-4c0e-a0e9-d0bf50d69a02', 'RN', 'Restaurant Nava'),
    ('80d56d4a-2165-4c0e-a0e9-d0bf50d69a03', 'CP', 'Corner Pub');
`;

export const POSTGRES_SCHEMA_V12_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v12'))";

export const POSTGRES_SCHEMA_V12_SECURITY_SQL = `
  ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.divisions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.location_divisions ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE
    public.locations,
    public.divisions,
    public.location_divisions
  FROM PUBLIC;

  DO $$
  DECLARE
    client_role text;
  BEGIN
    FOR client_role IN
      SELECT rolname
      FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.locations, public.divisions, public.location_divisions FROM %I',
        client_role
      );
    END LOOP;
  END
  $$;
`;

export const SCHEMA_MIGRATION_V13_SQL = `
  CREATE TABLE public.user_location_divisions (
    id uuid NOT NULL PRIMARY KEY,
    user_id uuid NOT NULL,
    location_id uuid NOT NULL,
    division_id uuid NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_location_divisions_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT,
    CONSTRAINT user_location_divisions_location_id_fkey
      FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE RESTRICT,
    CONSTRAINT user_location_divisions_division_id_fkey
      FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE RESTRICT,
    CONSTRAINT user_location_divisions_location_division_fkey
      FOREIGN KEY (location_id, division_id)
      REFERENCES public.location_divisions(location_id, division_id) ON DELETE RESTRICT,
    CONSTRAINT user_location_divisions_user_location_division_unique
      UNIQUE (user_id, location_id, division_id),
    CONSTRAINT user_location_divisions_updated_at_check CHECK (updated_at >= created_at)
  );

  CREATE INDEX user_location_divisions_active_location_division_user_idx
    ON public.user_location_divisions (location_id, division_id, user_id)
    WHERE active;
`;

export const POSTGRES_SCHEMA_V13_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v13'))";

export const POSTGRES_SCHEMA_V13_SECURITY_SQL = `
  ALTER TABLE public.user_location_divisions ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE public.user_location_divisions FROM PUBLIC;

  DO $$
  DECLARE
    client_role text;
  BEGIN
    FOR client_role IN
      SELECT rolname
      FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.user_location_divisions FROM %I',
        client_role
      );
    END LOOP;
  END
  $$;
`;

// Phase A: dormant relational metadata only. No request/task payload is rewritten.
const v16RequestColumns = [
  ["source_task_id", "uuid"], ["approval_location_id", "uuid"],
  ["approval_authority_type", "text"], ["approval_division_id", "uuid"],
  ["fulfillment_division_id", "uuid"], ["blocks_completion", "boolean"],
  ["approval_decided_by_id", "uuid"], ["approval_decided_at", "timestamp with time zone"],
  ["approval_decision_reason", "text"], ["supersedes_approval_id", "uuid"],
] as const;
const v16Constraints = [
  ["tasks", "tasks_v16_id_location_unique", "UNIQUE (id, location_id)"],
  ["work_requests", "work_requests_v16_id_location_unique", "UNIQUE (id, approval_location_id)"],
  ["work_requests", "work_requests_v16_source_task_fk", "FOREIGN KEY (source_task_id) REFERENCES tasks(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_location_fk", "FOREIGN KEY (approval_location_id) REFERENCES locations(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_approval_division_fk", "FOREIGN KEY (approval_division_id) REFERENCES divisions(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_fulfillment_division_fk", "FOREIGN KEY (fulfillment_division_id) REFERENCES divisions(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_decided_by_fk", "FOREIGN KEY (approval_decided_by_id) REFERENCES users(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_supersedes_fk", "FOREIGN KEY (supersedes_approval_id) REFERENCES work_requests(id) ON DELETE RESTRICT"],
  ["tasks", "tasks_v16_fulfillment_fk", "FOREIGN KEY (fulfillment_approval_id) REFERENCES work_requests(id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_parent_location_fk", "FOREIGN KEY (source_task_id, approval_location_id) REFERENCES tasks(id, location_id) ON DELETE RESTRICT"],
  ["tasks", "tasks_v16_fulfillment_location_fk", "FOREIGN KEY (fulfillment_approval_id, location_id) REFERENCES work_requests(id, approval_location_id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_approval_mapping_fk", "FOREIGN KEY (approval_location_id, approval_division_id) REFERENCES location_divisions(location_id, division_id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_fulfillment_mapping_fk", "FOREIGN KEY (approval_location_id, fulfillment_division_id) REFERENCES location_divisions(location_id, division_id) ON DELETE RESTRICT"],
  ["work_requests", "work_requests_v16_authority_check", "CHECK ((approval_authority_type IS NULL AND approval_division_id IS NULL) OR (approval_authority_type IS NOT NULL AND ((approval_authority_type = 'EXECUTIVE' AND approval_division_id IS NULL) OR (approval_authority_type = 'DIVISION' AND approval_division_id IS NOT NULL))))"],
  ["work_requests", "work_requests_v16_link_location_check", "CHECK (source_task_id IS NULL OR approval_location_id IS NOT NULL)"],
  ["work_requests", "work_requests_v16_blocking_check", "CHECK (NOT blocks_completion OR source_task_id IS NOT NULL)"],
  ["work_requests", "work_requests_v16_decision_check", "CHECK ((approval_decided_by_id IS NULL) = (approval_decided_at IS NULL))"],
  ["work_requests", "work_requests_v16_supersedes_check", "CHECK (supersedes_approval_id IS NULL OR supersedes_approval_id <> id)"],
  ["tasks", "tasks_v16_fulfillment_identity_check", "CHECK (fulfillment_approval_id IS NULL OR fulfillment_approval_id = source_request_id)"],
] as const;
// Only parent/gate lookup and identity indexes are needed before runtime routing exists.
const v16Indexes = [
  ["work_requests", "work_requests_v16_source_task_idx", "source_task_id", "source_task_id IS NOT NULL", false],
  ["work_requests", "work_requests_v16_blocking_idx", "source_task_id", "blocks_completion AND source_task_id IS NOT NULL", false],
  ["work_requests", "work_requests_v16_supersedes_unique", "supersedes_approval_id", "supersedes_approval_id IS NOT NULL", true],
  ["tasks", "tasks_v16_fulfillment_unique", "fulfillment_approval_id", "fulfillment_approval_id IS NOT NULL", true],
] as const;
export const POSTGRES_SCHEMA_V16_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v16'))";
export const SCHEMA_MIGRATION_V16_SQL = [
  ...v16RequestColumns.map(([name, type]) =>
    `ALTER TABLE public.work_requests ADD COLUMN ${name} ${type} ${name === "blocks_completion" ? "NOT NULL DEFAULT false" : "NULL"};`),
  "ALTER TABLE public.tasks ADD COLUMN fulfillment_approval_id uuid NULL;",
  ...v16Constraints.map(([table, name, definition]) =>
    `ALTER TABLE public.${table} ADD CONSTRAINT ${name} ${definition};`),
  ...v16Indexes.map(([table, name, column, predicate, unique]) =>
    `CREATE ${unique ? "UNIQUE " : ""}INDEX ${name} ON public.${table} (${column}) WHERE ${predicate};`),
].join("\n");

export const SCHEMA_MIGRATION_V15_SQL = `
  CREATE TABLE public.user_management_scopes (
    id uuid NOT NULL PRIMARY KEY,
    user_id uuid NOT NULL,
    location_id uuid NOT NULL,
    division_id uuid NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_management_scopes_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT,
    CONSTRAINT user_management_scopes_location_id_fkey
      FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE RESTRICT,
    CONSTRAINT user_management_scopes_division_id_fkey
      FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE RESTRICT,
    CONSTRAINT user_management_scopes_location_division_fkey
      FOREIGN KEY (location_id, division_id)
      REFERENCES public.location_divisions(location_id, division_id) ON DELETE RESTRICT,
    CONSTRAINT user_management_scopes_updated_at_check CHECK (updated_at >= created_at)
  );

  CREATE UNIQUE INDEX user_management_scopes_specific_unique
    ON public.user_management_scopes (user_id, location_id, division_id)
    WHERE division_id IS NOT NULL;

  CREATE UNIQUE INDEX user_management_scopes_location_wide_unique
    ON public.user_management_scopes (user_id, location_id)
    WHERE division_id IS NULL;
`;

export const POSTGRES_SCHEMA_V15_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v15'))";

export const POSTGRES_SCHEMA_V15_SECURITY_SQL = `
  ALTER TABLE public.user_management_scopes ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE public.user_management_scopes FROM PUBLIC;

  DO $$
  DECLARE
    client_role text;
  BEGIN
    FOR client_role IN
      SELECT rolname
      FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.user_management_scopes FROM %I',
        client_role
      );
    END LOOP;
  END
  $$;
`;

export const SCHEMA_MIGRATION_V14_SQL = `
  ALTER TABLE public.tasks
    ADD COLUMN responsible_division_id uuid NULL,
    ADD CONSTRAINT tasks_responsible_division_id_fkey
      FOREIGN KEY (responsible_division_id)
      REFERENCES public.divisions(id) ON DELETE RESTRICT,
    ADD CONSTRAINT tasks_location_responsible_division_fkey
      FOREIGN KEY (location_id, responsible_division_id)
      REFERENCES public.location_divisions(location_id, division_id) ON DELETE RESTRICT;
`;

export const POSTGRES_SCHEMA_V14_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v14'))";

export const POSTGRES_SCHEMA_V7_SECURITY_SQL = `
  ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.work_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.manager_notifications ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;

  REVOKE ALL PRIVILEGES ON TABLE
    public.users,
    public.schema_migrations,
    public.tasks,
    public.work_requests,
    public.manager_notifications,
    public.audit_events,
    public.outbox_events
  FROM PUBLIC;

  DO $$
  DECLARE
    client_role text;
  BEGIN
    FOR client_role IN
      SELECT rolname
      FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.users, public.schema_migrations, public.tasks, public.work_requests, public.manager_notifications, public.audit_events, public.outbox_events FROM %I',
        client_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM %I',
        client_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL PRIVILEGES ON SEQUENCES FROM %I',
        client_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL PRIVILEGES ON FUNCTIONS FROM %I',
        client_role
      );
    END LOOP;
  END
  $$;

  ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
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

interface SchemaV11ColumnInvariantsRow extends QueryResultRow {
  column_default: string | null;
  column_name: string;
  data_type: string;
  is_nullable: string;
  table_name: string;
}

interface SchemaV11ConstraintInvariantsRow extends QueryResultRow {
  constraint_name: string;
  constraint_type: string;
  definition: string;
  initially_deferred: boolean;
  is_deferrable: boolean;
  is_validated: boolean;
  on_delete: string;
  table_name: string;
}

interface SchemaV11IndexInvariantsRow extends QueryResultRow {
  access_method: string;
  definition: string;
  first_key: string | null;
  first_key_has_no_collation: boolean;
  first_key_options: number;
  first_opclass: string;
  has_expressions: boolean;
  index_kind: string;
  index_name: string;
  indexed_attribute_count: number;
  is_exclusion: boolean;
  is_immediate: boolean;
  is_live: boolean;
  is_nulls_not_distinct: boolean;
  is_partial: boolean;
  is_primary: boolean;
  is_ready: boolean;
  is_unique: boolean;
  is_valid: boolean;
  key_attribute_count: number;
  predicate: string | null;
  second_key: string | null;
  second_key_has_no_collation: boolean;
  second_key_options: number;
  second_opclass: string | null;
  table_name: string;
}

interface SchemaV11SecurityInvariantsRow extends QueryResultRow {
  anon_privileges_absent: boolean;
  authenticated_privileges_absent: boolean;
  policy_count: string | number;
  public_privileges_absent: boolean;
  rls_enabled: boolean;
  rls_forced: boolean;
  table_name: string;
}

interface SchemaV12ColumnInvariantsRow extends QueryResultRow {
  column_default: string | null;
  column_name: string;
  data_type: string;
  is_nullable: string;
  table_name: string;
}

interface SchemaV12ConstraintInvariantsRow extends QueryResultRow {
  constraint_name: string;
  constraint_type: string;
  definition: string;
  is_validated: boolean;
  on_delete: string;
  table_name: string;
}

interface SchemaV12IndexInvariantsRow extends QueryResultRow {
  access_method: string;
  first_key: string | null;
  has_expressions: boolean;
  index_kind: string;
  index_name: string;
  indexed_attribute_count: number;
  is_exclusion: boolean;
  is_partial: boolean;
  is_primary: boolean;
  is_ready: boolean;
  is_unique: boolean;
  is_valid: boolean;
  key_attribute_count: number;
  second_key: string | null;
  table_name: string;
}

interface SchemaV12SecurityInvariantsRow extends QueryResultRow {
  anon_privileges_absent: boolean;
  authenticated_privileges_absent: boolean;
  policy_count: string | number;
  public_privileges_absent: boolean;
  rls_enabled: boolean;
  rls_forced: boolean;
  table_name: string;
}

interface SchemaV12CatalogLocationRow extends QueryResultRow {
  active: boolean;
  code: string;
  id: string;
  name: string;
}

interface SchemaV12ObjectsRow extends QueryResultRow {
  divisions: string | null;
  location_divisions: string | null;
  locations: string | null;
}

interface SchemaV13ColumnInvariantsRow extends QueryResultRow {
  column_default: string | null;
  column_name: string;
  data_type: string;
  is_nullable: string;
}

interface SchemaV13ConstraintInvariantsRow extends QueryResultRow {
  constraint_name: string;
  constraint_type: string;
  definition: string;
  is_validated: boolean;
  on_delete: string;
}

interface SchemaV13IndexInvariantsRow extends QueryResultRow {
  access_method: string;
  first_key: string | null;
  has_expressions: boolean;
  index_kind: string;
  index_name: string;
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
  third_key: string | null;
}

interface SchemaV13SecurityInvariantsRow extends QueryResultRow {
  anon_privileges_absent: boolean;
  authenticated_privileges_absent: boolean;
  policy_count: string | number;
  public_privileges_absent: boolean;
  rls_enabled: boolean;
  rls_forced: boolean;
}

interface SchemaV14ColumnInvariantsRow extends QueryResultRow {
  column_default: string | null;
  data_type: string;
  is_nullable: string;
}

interface SchemaV14ConstraintInvariantsRow extends QueryResultRow {
  constraint_name: string;
  constraint_type: string;
  definition: string;
  is_validated: boolean;
  match_type: string;
  on_delete: string;
}

interface SchemaV14PartialStateRow extends QueryResultRow {
  composite_fk_exists: boolean;
  division_fk_exists: boolean;
  responsible_division_column_exists: boolean;
}

interface SchemaV14SecurityInvariantsRow extends QueryResultRow {
  anon_privileges_absent: boolean;
  authenticated_privileges_absent: boolean;
  policy_count: string | number;
  public_privileges_absent: boolean;
  rls_enabled: boolean;
  rls_forced: boolean;
}

function normalizeSchemaV10Predicate(predicate: string | null | undefined): string {
  return (predicate ?? "")
    .toLowerCase()
    .replace(/::text\b/g, "")
    .replace(/[\s()]+/g, "");
}

const SCHEMA_V10_EXPECTED_PREDICATE = "blocked_review_atisnotnullandpayload->>'status'='blocked'";

function normalizeSchemaV11IndexSql(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/public\./g, "")
    .replace(/::(?:integer|smallint|text)\b/g, "")
    .replace(/["\s()]+/g, "");
}

function isWrappedByOuterParentheses(value: string): boolean {
  if (!value.startsWith("(") || !value.endsWith(")")) return false;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    if (value[index] === ")") depth -= 1;
    if (depth === 0 && index < value.length - 1) return false;
  }
  return depth === 0;
}

function normalizeSchemaV11ConstraintDefinition(value: string | null | undefined): string {
  const normalized = (value ?? "")
    .toLowerCase()
    .replace(/public\./g, "")
    .replace(/::(?:integer|smallint|text)\b/g, "")
    .replace(/["\s]+/g, "");
  if (!normalized.startsWith("check(") || !normalized.endsWith(")")) return normalized;

  let expression = normalized.slice("check(".length, -1);
  while (isWrappedByOuterParentheses(expression)) expression = expression.slice(1, -1);
  return `check(${expression})`;
}

function normalizeSchemaV11Default(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value.toLowerCase().replace(/\s+/g, "");
}

function normalizeSchemaV12ConstraintDefinition(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/public\./g, "")
    .replace(/::(?:integer|smallint|text)\b/g, "")
    .replace(/["\s()]+/g, "");
}

function normalizeSchemaV13IndexPredicate(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/::boolean\b/g, "")
    .replace(/[\s()]+/g, "");
}

export interface DatabaseTransaction {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private release?: ReleaseState;
  private documentsEnabled = false;
  get supportsAttachmentDocuments(): boolean { return this.documentsEnabled; }

  private isRuntimeSchemaReady(state: SchemaState): boolean {
    return state.version === CURRENT_SCHEMA_VERSION ||
      (state.origin === "LEGACY" && state.version === LEGACY_ATTACHMENT_SCHEMA_VERSION);
  }

  attachRelease(release: ReleaseState): void { this.release=release; }
  get releaseReady(): boolean { return !this.release || this.release.ready; }
  async readiness(): Promise<boolean> {
    if (!this.enabled || !this.releaseReady) return false;
    try { await this.query("SELECT 1"); return this.isRuntimeSchemaReady(await this.schemaState()); }
    catch { return false; }
  }
  private readonly logger = new Logger(DatabaseService.name);
  private pglite?: PGlite;
  private pool?: Pool;
  private releasePgliteOwnership?: () => void;
  private pgliteDirectory?: string;
  private initializationTail: Promise<void> = Promise.resolve();
  private bootstrapTail: Promise<void> = Promise.resolve();

  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.storage !== "memory";
  }

  get storage(): "memory" | "pglite" | "postgres" {
    const configured = this.config.get<string>("DATA_STORE", "pglite").toLowerCase();
    if (configured === "memory" || configured === "postgres") return configured;
    return "pglite";
  }

  /** Operator connection only: never initializes, migrates or seeds a database. */
  async connectExistingPostgres(): Promise<void> {
    if (this.storage !== "postgres" || this.pool || this.pglite) {
      throw new Error("operator_postgres_connection_required");
    }
    const connectionString = this.config.get<string>("DATABASE_URL");
    if (!connectionString) throw new Error("operator_postgres_connection_required");
    this.pool = new Pool({ connectionString, ...postgresTlsOptions(this.config, connectionString), connectionTimeoutMillis: 10_000, max: 1 });
    // Foreground query failures reach the operator's redacted error handler.
    this.pool.on("error", () => undefined);
    await this.pool.query("SELECT 1");
  }

  async onModuleInit(): Promise<void> {
    const commercialVersion = commercialStartupVersion(this.config);
    if (commercialVersion !== undefined) {
      await this.connect();
      const client = await this.pool!.connect();
      let failed = false;
      try {
        await client.query("BEGIN READ ONLY");
        try {
          await verifyCommercialLegacy({
            query: (sql, values) => client.query(sql, values ? [...values] : undefined),
            exec: async () => { throw new Error("COMMERCIAL_STARTUP_WRITE_BLOCKED"); },
          }, commercialVersion);
        } finally { await client.query("ROLLBACK"); }
      } catch (error) { failed = true; throw error; }
      finally { client.release(failed); }
      this.documentsEnabled = commercialVersion === LEGACY_ATTACHMENT_SCHEMA_VERSION;
      this.logger.log(`Schema LEGACY v${commercialVersion} verificata fara initializare sau migrare.`);
      return;
    }
    const policy=schemaPolicy(this.config.get<unknown>("API_SCHEMA_POLICY"));
    const profile = this.providerProfile();
    if (!this.enabled) {
      this.logger.warn("DATA_STORE=memory: datele se reseteaza la repornirea API-ului.");
      return;
    }

    await this.connect();
    if(policy==="verify") {
      const state=await this.schemaState();
      if(!this.isRuntimeSchemaReady(state)) throw new Error("Schema startup verification requires the current schema; migration is not authorized.");
      this.documentsEnabled = state.version === LEGACY_ATTACHMENT_SCHEMA_VERSION;
      if(state.origin==="CLEAN_BASELINE") this.assertCleanDemoDisabled();
      return;
    }
    await this.withInitializationLock(async () => {
      const state = await classifySchema(this.schemaExecutor(), this.persistentEngine(), profile);
      if (this.isRuntimeSchemaReady(state)) {
        this.documentsEnabled = state.version === LEGACY_ATTACHMENT_SCHEMA_VERSION;
        if (state.origin === "CLEAN_BASELINE") this.assertCleanDemoDisabled();
        return;
      }
      if (state.origin === "CLEAN_BASELINE") {
        this.assertCleanDemoDisabled();
        if (state.version < 20) {
          await this.runSchemaMigrationV18();
          await this.runSchemaMigrationV19();
          await this.runSchemaMigrationV20();
        }
        if (state.version < 21) await this.runSchemaMigrationV21();
        await this.runSchemaMigrationV22();
        await this.runSchemaMigrationV23();
        return;
      }
      if (state.version < 20) {
        await this.runLegacyMigrations();
        await this.runSchemaMigrationV17();
        await this.runSchemaMigrationV18();
        await this.runSchemaMigrationV19();
        await this.runSchemaMigrationV20();
      }
      if (state.version < 21) await this.runSchemaMigrationV21();
      await this.runSchemaMigrationV22();
      await this.runSchemaMigrationV23();
    });
    this.logger.log(this.storage + " conectat; schema v" + CURRENT_SCHEMA_VERSION + " este pregatita.");
  }

  private async runLegacyMigrations(): Promise<void> {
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
    await this.runSchemaMigrationV11();
    await this.runSchemaMigrationV12();
    await this.runSchemaMigrationV13();
    await this.runSchemaMigrationV14();
    await this.runSchemaMigrationV15();
    await this.runSchemaMigrationV16();

  }

  async onApplicationShutdown(): Promise<void> {
    if(this.release && (await this.release.drain()).status!=="COMPLETE")
      throw new Error("Release drain INCOMPLETE; database resources remain open.");
    await this.pool?.end();
    this.pool = undefined;
    try { await this.pglite?.close(); } finally {
      this.pglite = undefined;
      this.releasePgliteOwnership?.();
      this.releasePgliteOwnership = undefined;
    }
  }

  private persistentEngine(): "postgres" | "pglite" {
    const storage = this.storage;
    if (storage === "memory") initializationFailure("persistent_database_required");
    return storage;
  }

  private async connect(bootstrap = false): Promise<void> {
    if (this.pool || this.pglite) return;
    if (this.storage === "postgres") {
      const connectionString = this.config.get<string>("DATABASE_URL");
      if (!connectionString) throw new Error("DATABASE_URL este obligatoriu cand DATA_STORE=postgres.");
      this.pool = new Pool({ connectionString, ...postgresTlsOptions(this.config, connectionString), application_name:connectionTag(this.config.get<unknown>("API_RELEASE_ID")), connectionTimeoutMillis: bootstrap ? 10_000 : 2_000 });
      // Pool idle errors are asynchronous; the operator CLI must never emit a raw error/URL.
      if (bootstrap) {
        this.pool.on("error", () => {});
        // pg removes its idle listener at checkout. Keep a safe handler during the transaction too.
        this.pool.on("connect", client => { client.on("error", () => {}); });
      }
      if (!bootstrap) {
        this.pool.on("error", () => this.logger.warn("Database idle connection failed; discarded by pool."));
        await this.queryUntracked("SELECT 1", []);
      }
    } else if (this.storage === "pglite") {
      const directory = resolve(this.config.get<string>("PGLITE_DATA_DIR", "./data/pglite"));
      mkdirSync(directory, { recursive: true });
      this.pgliteDirectory = realpathSync(directory);
      this.releasePgliteOwnership = acquirePgliteOwnership(directory);
      try {
        this.pglite = new PGlite(directory);
        await this.pglite.waitReady;
      } catch (error) {
        this.releasePgliteOwnership(); this.releasePgliteOwnership = undefined;
        throw error;
      }
    } else initializationFailure("persistent_database_required");
  }

  private schemaExecutor(): SchemaExecutor {
    return { query: (sql, values) => this.query(sql, values), exec: async sql => {
      if (this.pglite) await this.pglite.exec(sql); else await this.pool!.query(sql);
    } };
  }

  private async withInitializationLock<Result>(work: () => Promise<Result>): Promise<Result> {
    const previous = this.initializationTail;
    let release!: () => void;
    this.initializationTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    let client: PoolClient | undefined;
    try {
      if (this.pool) {
        client = await this.pool.connect();
        await client.query("SET lock_timeout = '10s'");
        await client.query(INITIALIZATION_LOCK);
      }
      return await work();
    } finally {
      try {
        if (client) {
          try { await client.query(INITIALIZATION_UNLOCK); }
          // Never return a possibly locked/broken coordinator session to the pool.
          finally { client.release(true); }
        }
      } finally { release(); }
    }
  }

  private async runSchemaMigrationV17(): Promise<void> {
    if (this.pglite) {
      await this.pgliteTransaction(db => applyV17(db, "pglite", "LEGACY"));
    } else {
      await this.transaction(async transaction => {
        const executor: SchemaExecutor = { query: transaction.query, exec: async sql => {
          await transaction.query(sql);
        } };
        await applyV17(executor, "postgres", "LEGACY");
      });
    }
  }

  private async runSchemaMigrationV18(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V18_LOCK_SQL);
        await applySchemaMigrationV18(this.postgresMigrationExecutor(client), true);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return;
    }
    if (this.pglite) await this.pgliteTransaction((executor) => applySchemaMigrationV18(executor, false));
  }

  private async runSchemaMigrationV19(): Promise<void> {
    if (this.pglite) {
      await this.pgliteTransaction(db=>applySchemaMigrationV19(db,false));
      return;
    }
    await this.transaction(async tx => {
      if (this.pool) await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v19'))");
      await applySchemaMigrationV19({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, !!this.pool);
    });
  }

  private async runSchemaMigrationV20(): Promise<void> {
    if (this.pglite) {
      await this.pgliteTransaction(db=>applySchemaMigrationV20(db,false));
      return;
    }
    await this.transaction(async tx => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v20'))");
      await applySchemaMigrationV20({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true);
    });
  }

  private async runSchemaMigrationV21(): Promise<void> {
    if (this.pglite) {
      await this.pgliteTransaction(db => applySchemaMigrationV21(db, false));
      return;
    }
    await this.transaction(async tx => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v21'))");
      await applySchemaMigrationV21({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true);
    });
  }

  private async runSchemaMigrationV23(): Promise<void> {
    if (this.pglite) return this.pgliteTransaction(db => applySchemaMigrationV23(db, false));
    await this.transaction(async tx => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v23'))");
      await applySchemaMigrationV23({query:tx.query.bind(tx), exec:async sql => {await tx.query(sql);}}, true);
    });
  }

  private async runSchemaMigrationV22(): Promise<void> {
    if (this.pglite) return this.pgliteTransaction(db => applySchemaMigrationV22(db, false));
    await this.transaction(async tx => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v22'))");
      await applySchemaMigrationV22({query:tx.query.bind(tx), exec:async sql => {await tx.query(sql);}}, true);
    });
  }

  /** The single authority for migration coverage; never fabricate historical ledger entries. */
  async schemaState(): Promise<SchemaState> {
    return classifySchema(this.schemaExecutor(), this.persistentEngine(), this.providerProfile());
  }

  async hasSchemaCapability(version: number): Promise<boolean> {
    if (!Number.isInteger(version) || version < 1 || version > LEGACY_ATTACHMENT_SCHEMA_VERSION) return false;
    try { return (await this.schemaState()).version >= version; }
    catch (error) { if (error instanceof InitializationError) return false; throw error; }
  }

  private providerProfile(binding?: CleanTargetBinding): ManagedCleanProfile | undefined {
    const profile = parseProviderProfile(this.config.get<unknown>("DATABASE_PROVIDER_PROFILE"));
    if (profile && this.storage !== "postgres") initializationFailure("managed_profile_invalid");
    if (binding && (binding.engine === "postgres" ? binding.providerProfile : undefined) !== profile)
      initializationFailure("managed_profile_binding_mismatch");
    return profile;
  }

  private assertCleanDemoDisabled(): void {
    const demo = this.config.get<unknown>("DEMO_USERS_ENABLED");
    if (demo !== undefined && demo !== "false") initializationFailure("clean_origin_demo_seeding_forbidden");
  }

  // Inert production hook; tests inject failures without changing SQL or using live data.
  private async initializationPhase(_phase: string): Promise<void> {}

  async initializeClean(binding: CleanTargetBinding): Promise<{ status: "INITIALIZED" | "ALREADY_INITIALIZED" }> {
    validateBinding(binding, this.config.get<unknown>("DATA_STORE"));
    const profile = this.providerProfile(binding);
    this.assertCleanDemoDisabled();
    if (binding.engine === "pglite" && resolve(this.config.get<string>("PGLITE_DATA_DIR", "")) !== binding.directory) {
      initializationFailure("clean_target_identity_mismatch");
    }
    await this.connect();
    return this.withInitializationLock(async () => {
      let commitAttempted = false;
      let client: PoolClient | undefined;
      const initialize = async (db: SchemaExecutor) => {
        await verifyTargetBinding(db, binding, this.pgliteDirectory);
        await this.initializationPhase("after-binding");
        const objects = await db.query<{ present: boolean }>(
          "SELECT pg_catalog.to_regclass('public.schema_initialization') IS NOT NULL AS present");
        if (objects.rows[0]?.present) {
          const state = await classifySchema(db, this.persistentEngine(), profile);
          if (state.origin !== "CLEAN_BASELINE" || state.receipt?.initialization_id !== binding.initializationId.toLowerCase()) {
            initializationFailure("clean_initialization_identity_conflict");
          }
          await assertZeroOperationalRows(db);
          return { status: "ALREADY_INITIALIZED" as const };
        }
        await assertFreshTarget(db, profile);
        // The frozen DDL/security SQL stays byte-identical. Public is proven empty here;
        // exclude provider helper overloads from its transaction-local execution context.
        if (profile) await db.exec("SET LOCAL search_path = pg_catalog, public");
        await this.initializationPhase("before-baseline");
        await createCleanBaseline(db, this.persistentEngine());
        await this.initializationPhase("after-baseline");
        if (profile) await verifyManagedApplication(db);
        await applyV17(db, this.persistentEngine(), "CLEAN_BASELINE", binding.initializationId, profile);
        await this.initializationPhase("after-v17");
        await applySchemaMigrationV18(db, this.persistentEngine() === "postgres");
        await this.initializationPhase("after-v18");
        await applySchemaMigrationV19(db, this.persistentEngine() === "postgres");
        await applySchemaMigrationV20(db, this.persistentEngine() === "postgres");
        await this.initializationPhase("after-v20");
        await applySchemaMigrationV21(db, this.persistentEngine() === "postgres");
        await this.initializationPhase("after-v21");
        await applySchemaMigrationV22(db, this.persistentEngine() === "postgres");
        await this.initializationPhase("after-v22");
        await applySchemaMigrationV23(db, this.persistentEngine() === "postgres");
        await this.initializationPhase("after-v23");
        await assertZeroOperationalRows(db);
        await this.initializationPhase("before-commit");
        return { status: "INITIALIZED" as const };
      };
      try {
        let result: { status: "INITIALIZED" | "ALREADY_INITIALIZED" };
        if (this.pool) {
          client = await this.pool.connect();
          await client.query("BEGIN");
          // The coordinator connection holds the initialization lock through COMMIT.
          result = await initialize(this.postgresMigrationExecutor(client));
          commitAttempted = true;
          await client.query("COMMIT");
        } else {
          result = await this.pgliteTransaction(async db => {
            const value = await initialize(db);
            commitAttempted = true;
            return value;
          });
        }
        await this.initializationPhase("after-commit");
        return result;
      } catch (error) {
        if (commitAttempted) initializationFailure("clean_initialization_commit_outcome_unknown");
        if (client) await client.query("ROLLBACK");
        throw error;
      } finally { client?.release(commitAttempted); }
    });
  }

  // Inert fault-injection boundary; no environment flags or operator bypasses.
  private async bootstrapPhase(_phase: string): Promise<void> {}

  /** Connects WITHOUT lifecycle/startup/initialization. Every check and write shares one transaction. */
  async firstAdministratorTransaction<Result>(
    target: CleanTargetBinding,
    work: (transaction: DatabaseTransaction & SchemaExecutor) => Promise<Result>,
  ): Promise<Result> {
    const binding = validateBootstrapBinding(target, this.config.get<unknown>("DATA_STORE"));
    const profile = this.providerProfile(binding);
    assertBootstrapDemoDisabled(this.config.get<unknown>("DEMO_USERS_ENABLED"));
    assertExistingBootstrapDirectory(binding, this.config.get<unknown>("PGLITE_DATA_DIR"));
    // Also serializes initial connection acquisition on a shared PGlite handle.
    const previous = this.bootstrapTail;
    let release!: () => void;
    this.bootstrapTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    let client: PoolClient | undefined;
    let commitAttempted = false;
    try {
      await this.connect(true);
      const guarded = async (db: DatabaseTransaction & SchemaExecutor) => {
        await db.exec("SET LOCAL search_path = pg_catalog, public");
        // This does not bypass RLS: it errors if a count would silently filter rows.
        await db.exec("SET LOCAL row_security = off");
        if (this.pool) {
          await db.exec("SET LOCAL lock_timeout = '10s'");
          // Dedicated transaction lock; independent of the Slice 2 session coordinator.
          await db.exec("SELECT pg_catalog.pg_advisory_xact_lock(103, 1701)");
          // Ordinary INSERT/UPDATE/DELETE must also wait, including on empty tables.
          const tables = [...APPLICATION_TABLES, "schema_initialization"].sort();
          await db.exec(`LOCK TABLE ${tables.map(table => `public.${table}`).join(", ")} IN SHARE ROW EXCLUSIVE MODE`);
        }
        await this.bootstrapPhase("after-locks");
        assertBootstrapDemoDisabled(this.config.get<unknown>("DEMO_USERS_ENABLED"));
        let before: SchemaState;
        try {
          await verifyTargetBinding(db, binding, this.pgliteDirectory);
          before = await classifySchema(db, binding.engine, profile);
          if (before.origin !== "CLEAN_BASELINE" || before.version !== CURRENT_SCHEMA_VERSION ||
              before.receipt?.initialization_id !== binding.initializationId.toLowerCase()) {
            throw new Error();
          }
          await assertZeroOperationalRows(db);
        } catch { throw new BootstrapError("first_admin_precondition_failed"); }
        const ledger = (await db.query("SELECT * FROM public.schema_migrations ORDER BY version")).rows;
        const result = await work(db);
        await this.bootstrapPhase("before-postconditions");
        const after = await classifySchema(db, binding.engine, profile);
        const afterLedger = (await db.query("SELECT * FROM public.schema_migrations ORDER BY version")).rows;
        if (JSON.stringify(after) !== JSON.stringify(before) || JSON.stringify(ledger) !== JSON.stringify(afterLedger)) {
          throw new BootstrapError("first_admin_postcondition_failed");
        }
        await this.bootstrapPhase("before-commit");
        return result;
      };
      let result: Result;
      if (this.pool) {
        client = await this.pool.connect();
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        const transaction: DatabaseTransaction & SchemaExecutor = {
          query: (sql, values = []) => client!.query(sql, [...values]),
          exec: async sql => { await client!.query(sql); },
        };
        result = await guarded(transaction);
        commitAttempted = true;
        await client.query("COMMIT");
      } else {
        result = await this.pgliteTransaction(async db => {
          const value = await guarded(db);
          commitAttempted = true;
          return value;
        });
      }
      await this.bootstrapPhase("after-commit");
      return result;
    } catch (error) {
      if (commitAttempted) throw new BootstrapError("first_admin_commit_outcome_unknown_verification_required");
      if (client) { try { await client.query("ROLLBACK"); } catch { /* destroyed below */ } }
      throw bootstrapFailure(error);
    } finally {
      // Never recycle an uncertain or failed bootstrap session.
      client?.release(true);
      release();
    }
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<QueryResult<Row>> {
    if(this.release) return this.release.database(()=>this.queryUntracked<Row>(text,values));
    return this.queryUntracked<Row>(text,values);
  }

  // Retry checkout only: no application SQL has been submitted on this attempt.
  private async acquireConnection(): Promise<PoolClient> {
    const delays = [100, 250];
    for (let attempt = 0; ; attempt++) {
      try { return await this.pool!.connect(); }
      catch (error) {
        const code = (error as {code?: unknown})?.code;
        const transient = typeof code === "string" &&
          ["08001", "08006", "08P01", "57P01", "57P02", "57P03",
            "ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "EAI_AGAIN"].includes(code);
        if (!transient || attempt >= delays.length || this.release?.draining) {
          this.logger.warn("Database connection acquisition unavailable; no SQL submitted on this attempt.");
          throw error;
        }
        this.logger.warn(`Database connection acquisition failed; retry ${attempt + 1}/2.`);
        await new Promise<void>(resolve => setTimeout(resolve, delays[attempt]));
        if (this.release?.draining) throw error;
      }
    }
  }

  private statementOutcomeUnknown(error: unknown): boolean {
    const code = (error as {code?: unknown})?.code;
    return typeof code === "string" && (/^08/.test(code) ||
      ["57P01", "57P02", "57P03", "ECONNRESET", "EPIPE", "ETIMEDOUT"].includes(code));
  }

  private logOperationFailure(phase: "statement" | "begin" | "callback" | "commit" | "rollback", error: unknown): void {
    try {
      this.logger.error({ event: "database_operation_failed", phase, code: safeReleaseErrorCode(error) });
    } catch { /* Diagnostics must not change transaction or uncertainty handling. */ }
  }

  private async queryUntracked<Row extends QueryResultRow>(text:string,values:readonly unknown[]):Promise<QueryResult<Row>> {
    if (this.pool) {
      const client = await this.acquireConnection();
      let failed = false;
      // A checked-out client no longer has pg-pool's idle error listener.
      const onError = () => { failed = true; };
      client.on("error", onError);
      try { return await client.query<Row>(text, [...values]); }
      catch (error) {
        failed = true;
        this.logOperationFailure("statement", error);
        if (this.statementOutcomeUnknown(error)) this.release?.markUnresolved("database_statement_outcome_unknown");
        throw error;
      } finally {
        client.removeListener("error", onError);
        client.release(failed);
      }
    }
    if (this.pglite) {
      try {
        const result = await this.pglite.query<Row>(text, [...values] as never[]);
        return result as unknown as QueryResult<Row>;
      } catch (error) {
        this.logOperationFailure("statement", error);
        if (this.statementOutcomeUnknown(error)) this.release?.markUnresolved("database_statement_outcome_unknown");
        throw error;
      }
    }
    throw new Error("PostgreSQL nu este activ.");
  }

  async transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    if(this.release) return this.release.database(()=>this.transactionUntracked(work));
    return this.transactionUntracked(work);
  }
  private async transactionUntracked<Result>(work:(transaction:DatabaseTransaction)=>Promise<Result>):Promise<Result> {
    if (this.pool) {
      const client = await this.acquireConnection();
      let failed=false;
      const onError=()=>{failed=true;};
      client.on("error",onError);
      let phase: "begin" | "callback" | "commit" = "begin";
      try {
        await client.query("BEGIN");
        phase = "callback";
        const result = await work({
          query: <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            values: readonly unknown[] = [],
          ) => client.query<Row>(text, [...values]),
        });
        phase = "commit";
        await client.query("COMMIT");
        return result;
      } catch (error) {
        failed=true;
        this.logOperationFailure(phase, error);
        // BEGIN may have reached PostgreSQL, but the callback has not started.
        // Discard this empty transaction's connection without replaying any SQL.
        if (phase === "begin") throw error;
        if (phase === "commit") this.release?.markUnresolved("database_commit_unknown");
        try { await client.query("ROLLBACK"); }
        catch (rollbackError) {
          this.logOperationFailure("rollback", rollbackError);
          this.release?.markUnresolved("database_rollback_unknown");
        }
        throw error;
      } finally {
        client.removeListener("error",onError);
        client.release(failed);
      }
    }

    if (this.pglite) return this.pgliteTransaction(work);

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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV3(executor));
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV6(executor, false));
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV7Security(executor, false));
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV8(executor, false));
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV9(executor));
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV10(executor));
  }

  private async runSchemaMigrationV11(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V11_LOCK_SQL);
        await this.applySchemaMigrationV11(this.postgresMigrationExecutor(client), true);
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV11(executor, false));
  }

  private async runSchemaMigrationV12(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V12_LOCK_SQL);
        await this.applySchemaMigrationV12(this.postgresMigrationExecutor(client), true);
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV12(executor, false));
  }

  private async runSchemaMigrationV13(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V13_LOCK_SQL);
        await this.applySchemaMigrationV13(this.postgresMigrationExecutor(client), true);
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV13(executor, false));
  }

  private async runSchemaMigrationV16(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V16_LOCK_SQL);
        await this.applySchemaMigrationV16(this.postgresMigrationExecutor(client));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    } else if (this.pglite) {
      await this.pgliteTransaction((executor) => this.applySchemaMigrationV16(executor));
    }
  }

  private async applySchemaMigrationV16(executor: MigrationExecutor): Promise<void> {
    const ledger = await executor.query<{ version: number }>(
      "SELECT version FROM schema_migrations ORDER BY version",
    );
    const versions = ledger.rows.map((row) => row.version);
    const applied = versions.includes(16);
    if (versions.slice(0, 15).some((version, index) => version !== index + 1) ||
        versions.length < 15 || (!applied && versions.length !== 15)) {
      throw new Error("Schema migration v16 ledger invariant verification failed.");
    }
    if (!applied) await executor.exec(SCHEMA_MIGRATION_V16_SQL);
    await this.verifySchemaMigrationV16(executor);
    if (!applied) await executor.exec("INSERT INTO schema_migrations (version) VALUES (16)");
  }

  private async verifySchemaMigrationV16(executor: MigrationExecutor): Promise<void> {
    const fail = () => { throw new Error("Schema migration v16 invariant verification failed."); };
    const columns = await executor.query<{
      table_name: string; column_name: string; data_type: string;
      is_nullable: string; column_default: string | null;
    }>(`SELECT table_name, column_name, data_type, is_nullable, column_default
        FROM information_schema.columns WHERE table_schema = 'public'
        AND table_name IN ('work_requests', 'tasks')`);
    const expectedColumns = [
      ...v16RequestColumns.map(([name, type]) => ["work_requests", name, type]),
      ["tasks", "fulfillment_approval_id", "uuid"],
    ];
    for (const [table, name, type] of expectedColumns) {
      const column = columns.rows.find((row) => row.table_name === table && row.column_name === name);
      const blocking = name === "blocks_completion";
      if (!column || column.data_type !== type || column.is_nullable !== (blocking ? "NO" : "YES") ||
          column.column_default !== (blocking ? "false" : null)) fail();
    }
    const constraints = await executor.query<{
      table_name: string; conname: string; convalidated: boolean; definition: string;
    }>(`SELECT c.relname AS table_name, k.conname, k.convalidated, pg_get_constraintdef(k.oid) AS definition
        FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname IN ('tasks', 'work_requests')`);
    for (const [table, name, definition] of v16Constraints) {
      const actual = constraints.rows.find((row) => row.table_name === table && row.conname === name);
      if (!actual?.convalidated || normalizeSchemaV12ConstraintDefinition(actual.definition) !==
          normalizeSchemaV12ConstraintDefinition(definition)) fail();
    }
    const indexes = await executor.query<{
      name: string; table_name: string; indisunique: boolean; indisvalid: boolean;
      indisready: boolean; indnatts: number; indnkeyatts: number; key: string; predicate: string;
    }>(`SELECT i.relname AS name, t.relname AS table_name, x.indisunique, x.indisvalid,
        x.indisready, x.indnatts, x.indnkeyatts, pg_get_indexdef(x.indexrelid, 1, true) AS key,
        pg_get_expr(x.indpred, x.indrelid) AS predicate
        FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
        JOIN pg_class t ON t.oid = x.indrelid JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public' AND t.relname IN ('tasks', 'work_requests')`);
    for (const [table, name, key, predicate, unique] of v16Indexes) {
      const actual = indexes.rows.find((row) => row.name === name && row.table_name === table);
      if (!actual || !actual.indisvalid || !actual.indisready || actual.indisunique !== unique ||
          actual.indnatts !== 1 || actual.indnkeyatts !== 1 || actual.key !== key || normalizeSchemaV12ConstraintDefinition(actual.predicate) !==
          normalizeSchemaV12ConstraintDefinition(predicate)) fail();
    }
  }

  private async runSchemaMigrationV15(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V15_LOCK_SQL);
        await this.applySchemaMigrationV15(this.postgresMigrationExecutor(client), true);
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV15(executor, false));
  }

  private async runSchemaMigrationV14(): Promise<void> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(POSTGRES_SCHEMA_V14_LOCK_SQL);
        await this.applySchemaMigrationV14(this.postgresMigrationExecutor(client), true);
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
    await this.pgliteTransaction((executor) => this.applySchemaMigrationV14(executor, false));
  }

  // PGlite's connection-wide transaction mutex covers BEGIN, the complete callback,
  // COMMIT/ROLLBACK and release on failure. Standalone query/exec calls use that same
  // mutex; callback work must use this executor so it does not reacquire its own lock.
  private async pgliteTransaction<Result>(
    work: (executor: DatabaseTransaction & MigrationExecutor) => Promise<Result>,
  ): Promise<Result> {
    if (!this.pglite) throw new Error("PGlite nu este activ.");
    return this.pglite.transaction((transaction) =>
      work({
        exec: async (sql) => {
          await transaction.exec(sql);
        },
        query: async <Row extends QueryResultRow = QueryResultRow>(
          text: string,
          values: readonly unknown[] = [],
        ): Promise<QueryResult<Row>> => {
          const result = await transaction.query<Row>(text, [...values] as never[]);
          return result as unknown as QueryResult<Row>;
        },
      }),
    );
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

  private async applySchemaMigrationV11(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const markerBefore = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 11",
    );
    const markerCount = Number(markerBefore.rows[0]?.count ?? 0);
    if (markerCount !== 0 && markerCount !== 1) {
      throw new Error("Schema migration v11 invariant verification failed.");
    }
    const alreadyApplied = markerCount === 1;

    if (!alreadyApplied) {
      await executor.exec(SCHEMA_MIGRATION_V11_SQL);
      if (includePostgresSecurity) await executor.exec(POSTGRES_SCHEMA_V11_SECURITY_SQL);
    }

    await this.verifySchemaMigrationV11(executor, includePostgresSecurity);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (11)");
    }

    await this.verifySchemaMigrationV11Marker(executor);
  }

  private async verifySchemaMigrationV11(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const expectedColumns = new Map<
      string,
      { dataType: string; defaultValue: string | null; nullable: "NO" | "YES" }
    >([
      ["auth_session_families.id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["auth_session_families.user_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      [
        "auth_session_families.created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "auth_session_families.last_used_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "auth_session_families.idle_expires_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "NO" },
      ],
      [
        "auth_session_families.absolute_expires_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "NO" },
      ],
      [
        "auth_session_families.revoked_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "YES" },
      ],
      [
        "auth_session_families.revocation_reason",
        { dataType: "text", defaultValue: null, nullable: "YES" },
      ],
      ["auth_session_families.version", { dataType: "integer", defaultValue: "1", nullable: "NO" }],
      ["auth_refresh_tokens.id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["auth_refresh_tokens.family_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["auth_refresh_tokens.token_hash", { dataType: "bytea", defaultValue: null, nullable: "NO" }],
      [
        "auth_refresh_tokens.token_hash_key_version",
        { dataType: "smallint", defaultValue: null, nullable: "NO" },
      ],
      [
        "auth_refresh_tokens.created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "auth_refresh_tokens.expires_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "NO" },
      ],
      [
        "auth_refresh_tokens.rotated_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "YES" },
      ],
      [
        "auth_refresh_tokens.grace_expires_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "YES" },
      ],
      [
        "auth_refresh_tokens.replaced_by",
        { dataType: "uuid", defaultValue: null, nullable: "YES" },
      ],
      [
        "auth_refresh_tokens.generation",
        { dataType: "integer", defaultValue: null, nullable: "NO" },
      ],
      [
        "auth_refresh_tokens.reuse_detected_at",
        { dataType: "timestamp with time zone", defaultValue: null, nullable: "YES" },
      ],
    ]);
    const columnResult = await executor.query<SchemaV11ColumnInvariantsRow>(`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('auth_session_families', 'auth_refresh_tokens')
      ORDER BY table_name, ordinal_position
    `);
    const validColumns =
      columnResult.rows.length === expectedColumns.size &&
      columnResult.rows.every((column) => {
        const expected = expectedColumns.get(`${column.table_name}.${column.column_name}`);
        return (
          expected !== undefined &&
          column.data_type === expected.dataType &&
          column.is_nullable === expected.nullable &&
          normalizeSchemaV11Default(column.column_default) === expected.defaultValue
        );
      });
    if (!validColumns) throw new Error("Schema migration v11 invariant verification failed.");

    const expectedConstraints = new Map<
      string,
      {
        deferred?: boolean;
        deferrable?: boolean;
        definition: string;
        onDelete?: string;
        table: string;
        type: string;
      }
    >([
      [
        "auth_session_families_pkey",
        { definition: "primary key (id)", table: "auth_session_families", type: "p" },
      ],
      [
        "auth_session_families_user_id_fkey",
        {
          definition: "foreign key (user_id) references public.users(id) on delete restrict",
          onDelete: "r",
          table: "auth_session_families",
          type: "f",
        },
      ],
      [
        "auth_session_families_version_positive_check",
        { definition: "check (version > 0)", table: "auth_session_families", type: "c" },
      ],
      [
        "auth_session_families_absolute_expiry_check",
        {
          definition: "check (absolute_expires_at > created_at)",
          table: "auth_session_families",
          type: "c",
        },
      ],
      [
        "auth_session_families_idle_after_created_check",
        {
          definition: "check (idle_expires_at > created_at)",
          table: "auth_session_families",
          type: "c",
        },
      ],
      [
        "auth_session_families_idle_within_absolute_check",
        {
          definition: "check (idle_expires_at <= absolute_expires_at)",
          table: "auth_session_families",
          type: "c",
        },
      ],
      [
        "auth_session_families_last_used_check",
        {
          definition: "check (last_used_at >= created_at)",
          table: "auth_session_families",
          type: "c",
        },
      ],
      [
        "auth_session_families_revocation_pair_check",
        {
          definition:
            "check (((revoked_at is null) and (revocation_reason is null)) or ((revoked_at is not null) and (revocation_reason is not null)))",
          table: "auth_session_families",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_pkey",
        { definition: "primary key (id)", table: "auth_refresh_tokens", type: "p" },
      ],
      [
        "auth_refresh_tokens_id_family_unique",
        {
          definition: "unique (id, family_id)",
          table: "auth_refresh_tokens",
          type: "u",
        },
      ],
      [
        "auth_refresh_tokens_family_id_fkey",
        {
          definition:
            "foreign key (family_id) references public.auth_session_families(id) on delete restrict",
          onDelete: "r",
          table: "auth_refresh_tokens",
          type: "f",
        },
      ],
      [
        "auth_refresh_tokens_replacement_same_family_fkey",
        {
          deferred: true,
          deferrable: true,
          definition:
            "foreign key (replaced_by, family_id) references public.auth_refresh_tokens(id, family_id) on delete restrict deferrable initially deferred",
          onDelete: "r",
          table: "auth_refresh_tokens",
          type: "f",
        },
      ],
      [
        "auth_refresh_tokens_hash_key_version_positive_check",
        {
          definition: "check (token_hash_key_version > 0)",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_generation_positive_check",
        { definition: "check (generation > 0)", table: "auth_refresh_tokens", type: "c" },
      ],
      [
        "auth_refresh_tokens_hash_length_check",
        {
          definition: "check (octet_length(token_hash) = 32)",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_expiry_check",
        { definition: "check (expires_at > created_at)", table: "auth_refresh_tokens", type: "c" },
      ],
      [
        "auth_refresh_tokens_rotation_fields_check",
        {
          definition:
            "check (((rotated_at is null) and (grace_expires_at is null) and (replaced_by is null)) or ((rotated_at is not null) and (grace_expires_at is not null) and (replaced_by is not null)))",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_no_self_replacement_check",
        {
          definition: "check ((replaced_by is null) or (replaced_by <> id))",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_grace_order_check",
        {
          definition: "check ((rotated_at is null) or (grace_expires_at >= rotated_at))",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_reuse_requires_rotation_check",
        {
          definition: "check ((reuse_detected_at is null) or (rotated_at is not null))",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
      [
        "auth_refresh_tokens_reuse_order_check",
        {
          definition: "check ((reuse_detected_at is null) or (reuse_detected_at >= rotated_at))",
          table: "auth_refresh_tokens",
          type: "c",
        },
      ],
    ]);
    const constraintResult = await executor.query<SchemaV11ConstraintInvariantsRow>(`
      SELECT table_record.relname AS table_name,
             constraint_record.conname AS constraint_name,
             constraint_record.contype::text AS constraint_type,
             constraint_record.confdeltype::text AS on_delete,
             constraint_record.condeferrable AS is_deferrable,
             constraint_record.condeferred AS initially_deferred,
             constraint_record.convalidated AS is_validated,
             pg_get_constraintdef(constraint_record.oid) AS definition
      FROM pg_constraint constraint_record
      JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
      WHERE table_namespace.nspname = 'public'
        AND table_record.relname IN ('auth_session_families', 'auth_refresh_tokens')
        AND constraint_record.contype <> 'n'
      ORDER BY table_record.relname, constraint_record.conname
    `);
    const validConstraints =
      constraintResult.rows.length === expectedConstraints.size &&
      constraintResult.rows.every((constraint) => {
        const expected = expectedConstraints.get(constraint.constraint_name);
        const definition = normalizeSchemaV11ConstraintDefinition(constraint.definition);
        return (
          expected !== undefined &&
          constraint.table_name === expected.table &&
          constraint.constraint_type === expected.type &&
          constraint.is_validated === true &&
          (expected.onDelete === undefined || constraint.on_delete === expected.onDelete) &&
          constraint.is_deferrable === (expected.deferrable ?? false) &&
          constraint.initially_deferred === (expected.deferred ?? false) &&
          definition === normalizeSchemaV11ConstraintDefinition(expected.definition)
        );
      });
    if (!validConstraints) throw new Error("Schema migration v11 invariant verification failed.");

    const indexResult = await executor.query<SchemaV11IndexInvariantsRow>(`
      SELECT table_relation.relname AS table_name,
             index_relation.relname AS index_name,
             index_relation.relkind AS index_kind,
             access_method.amname AS access_method,
             pg_get_indexdef(index_relation.oid) AS definition,
             index_info.indisvalid AS is_valid,
             index_info.indisready AS is_ready,
             index_info.indislive AS is_live,
             index_info.indisunique AS is_unique,
             index_info.indisprimary AS is_primary,
             index_info.indisexclusion AS is_exclusion,
             index_info.indimmediate AS is_immediate,
             index_info.indnullsnotdistinct AS is_nulls_not_distinct,
             index_info.indnkeyatts AS key_attribute_count,
             index_info.indnatts AS indexed_attribute_count,
             index_info.indpred IS NOT NULL AS is_partial,
             index_info.indexprs IS NOT NULL AS has_expressions,
             first_attribute.attname AS first_key,
             second_attribute.attname AS second_key,
             first_opclass.opcname AS first_opclass,
             second_opclass.opcname AS second_opclass,
             COALESCE(index_info.indcollation[0], 0::oid) = 0::oid
               AS first_key_has_no_collation,
             COALESCE(index_info.indcollation[1], 0::oid) = 0::oid
               AS second_key_has_no_collation,
             COALESCE(index_info.indoption[0], 0) AS first_key_options,
             COALESCE(index_info.indoption[1], 0) AS second_key_options,
             pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate
      FROM pg_index index_info
      JOIN pg_class index_relation ON index_relation.oid = index_info.indexrelid
      JOIN pg_class table_relation ON table_relation.oid = index_info.indrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_relation.relnamespace
      JOIN pg_am access_method ON access_method.oid = index_relation.relam
      JOIN pg_opclass first_opclass ON first_opclass.oid = index_info.indclass[0]
      LEFT JOIN pg_opclass second_opclass ON second_opclass.oid = index_info.indclass[1]
      LEFT JOIN pg_attribute first_attribute
        ON first_attribute.attrelid = table_relation.oid
       AND first_attribute.attnum = index_info.indkey[0]
      LEFT JOIN pg_attribute second_attribute
        ON second_attribute.attrelid = table_relation.oid
       AND second_attribute.attnum = index_info.indkey[1]
      WHERE table_namespace.nspname = 'public'
        AND table_relation.relname IN ('auth_session_families', 'auth_refresh_tokens')
      ORDER BY index_relation.relname
    `);
    const expectedIndexes = new Map<
      string,
      {
        definition: string;
        first: string;
        firstOpclass: string;
        partial?: string;
        primary?: boolean;
        second?: string;
        secondOpclass?: string;
        table: string;
        unique: boolean;
      }
    >([
      [
        "auth_session_families_pkey",
        {
          definition:
            "create unique index auth_session_families_pkey on public.auth_session_families using btree (id)",
          first: "id",
          firstOpclass: "uuid_ops",
          primary: true,
          table: "auth_session_families",
          unique: true,
        },
      ],
      [
        "auth_session_families_active_user_created_idx",
        {
          definition:
            "create index auth_session_families_active_user_created_idx on public.auth_session_families using btree (user_id, created_at desc) where (revoked_at is null)",
          first: "user_id",
          firstOpclass: "uuid_ops",
          partial: "revoked_at is null",
          second: "created_at",
          secondOpclass: "timestamptz_ops",
          table: "auth_session_families",
          unique: false,
        },
      ],
      [
        "auth_refresh_tokens_pkey",
        {
          definition:
            "create unique index auth_refresh_tokens_pkey on public.auth_refresh_tokens using btree (id)",
          first: "id",
          firstOpclass: "uuid_ops",
          primary: true,
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
      [
        "auth_refresh_tokens_id_family_unique",
        {
          definition:
            "create unique index auth_refresh_tokens_id_family_unique on public.auth_refresh_tokens using btree (id, family_id)",
          first: "id",
          firstOpclass: "uuid_ops",
          second: "family_id",
          secondOpclass: "uuid_ops",
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
      [
        "auth_refresh_tokens_token_hash_unique",
        {
          definition:
            "create unique index auth_refresh_tokens_token_hash_unique on public.auth_refresh_tokens using btree (token_hash)",
          first: "token_hash",
          firstOpclass: "bytea_ops",
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
      [
        "auth_refresh_tokens_family_generation_unique",
        {
          definition:
            "create unique index auth_refresh_tokens_family_generation_unique on public.auth_refresh_tokens using btree (family_id, generation)",
          first: "family_id",
          firstOpclass: "uuid_ops",
          second: "generation",
          secondOpclass: "int4_ops",
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
      [
        "auth_refresh_tokens_replaced_by_unique",
        {
          definition:
            "create unique index auth_refresh_tokens_replaced_by_unique on public.auth_refresh_tokens using btree (replaced_by) where (replaced_by is not null)",
          first: "replaced_by",
          firstOpclass: "uuid_ops",
          partial: "replaced_by is not null",
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
      [
        "auth_refresh_tokens_active_family_unique",
        {
          definition:
            "create unique index auth_refresh_tokens_active_family_unique on public.auth_refresh_tokens using btree (family_id) where (rotated_at is null)",
          first: "family_id",
          firstOpclass: "uuid_ops",
          partial: "rotated_at is null",
          table: "auth_refresh_tokens",
          unique: true,
        },
      ],
    ]);
    const validIndexes =
      indexResult.rows.length === expectedIndexes.size &&
      indexResult.rows.every((index) => {
        const expected = expectedIndexes.get(index.index_name);
        const expectedKeyCount = expected?.second ? 2 : 1;
        return (
          expected !== undefined &&
          index.table_name === expected.table &&
          index.index_kind === "i" &&
          index.access_method === "btree" &&
          normalizeSchemaV11IndexSql(index.definition) ===
            normalizeSchemaV11IndexSql(expected.definition) &&
          index.is_valid === true &&
          index.is_ready === true &&
          index.is_live === true &&
          index.is_unique === expected.unique &&
          index.is_primary === (expected.primary ?? false) &&
          index.is_exclusion === false &&
          (expected.unique === false || index.is_immediate === true) &&
          index.is_nulls_not_distinct === false &&
          index.has_expressions === false &&
          Number(index.key_attribute_count) === expectedKeyCount &&
          Number(index.indexed_attribute_count) === expectedKeyCount &&
          index.first_key === expected.first &&
          index.first_opclass === expected.firstOpclass &&
          index.first_key_has_no_collation === true &&
          Number(index.first_key_options) === 0 &&
          (expected.second === undefined
            ? index.second_key === null && index.second_opclass === null
            : index.second_key === expected.second &&
              index.second_opclass === expected.secondOpclass &&
              index.second_key_has_no_collation === true) &&
          (index.index_name === "auth_session_families_active_user_created_idx"
            ? Number(index.second_key_options) === 3
            : Number(index.second_key_options) === 0) &&
          (expected.partial === undefined
            ? index.is_partial === false && index.predicate === null
            : index.is_partial === true &&
              normalizeSchemaV11IndexSql(index.predicate) ===
                normalizeSchemaV11IndexSql(expected.partial))
        );
      });
    if (!validIndexes) throw new Error("Schema migration v11 invariant verification failed.");

    if (includePostgresSecurity) {
      const securityResult = await executor.query<SchemaV11SecurityInvariantsRow>(`
        SELECT table_record.relname AS table_name,
               table_record.relrowsecurity AS rls_enabled,
               table_record.relforcerowsecurity AS rls_forced,
               (
                 SELECT count(*)
                 FROM pg_policy policy_record
                 WHERE policy_record.polrelid = table_record.oid
               ) AS policy_count,
               NOT EXISTS (
                 SELECT 1
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE acl_record.grantee = 0::oid
               ) AS public_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'anon'
                   AND acl_record.grantee = role_record.oid
               ) AS anon_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'authenticated'
                   AND acl_record.grantee = role_record.oid
               ) AS authenticated_privileges_absent
        FROM pg_class table_record
        JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
        WHERE table_namespace.nspname = 'public'
          AND table_record.relname IN ('auth_session_families', 'auth_refresh_tokens')
        ORDER BY table_record.relname
      `);
      const validSecurity =
        securityResult.rows.length === 2 &&
        securityResult.rows.every(
          (table) =>
            table.rls_enabled === true &&
            table.rls_forced === false &&
            Number(table.policy_count) === 0 &&
            table.public_privileges_absent === true &&
            table.anon_privileges_absent === true &&
            table.authenticated_privileges_absent === true,
        );
      if (!validSecurity) throw new Error("Schema migration v11 invariant verification failed.");
    }
  }

  private async verifySchemaMigrationV11Marker(executor: MigrationExecutor): Promise<void> {
    const marker = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 11",
    );
    if (Number(marker.rows[0]?.count ?? 0) !== 1) {
      throw new Error("Schema migration v11 invariant verification failed.");
    }
  }

  private async applySchemaMigrationV12(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const markerBefore = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 12",
    );
    const markerCount = Number(markerBefore.rows[0]?.count ?? 0);
    if (markerCount !== 0 && markerCount !== 1) {
      throw new Error("Schema migration v12 ledger invariant verification failed.");
    }

    const requiredLedger = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version BETWEEN 1 AND 11",
    );
    if (Number(requiredLedger.rows[0]?.count ?? 0) !== 11) {
      throw new Error("Schema migration v12 ledger invariant verification failed.");
    }

    const alreadyApplied = markerCount === 1;
    if (!alreadyApplied) {
      const laterMigrations = await executor.query<ExistsRow>(
        "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 12) AS exists",
      );
      if (laterMigrations.rows[0]?.exists) {
        throw new Error("Schema migration v12 ledger invariant verification failed.");
      }

      const objects = await executor.query<SchemaV12ObjectsRow>(`
        SELECT to_regclass('public.locations')::text AS locations,
               to_regclass('public.divisions')::text AS divisions,
               to_regclass('public.location_divisions')::text AS location_divisions
      `);
      const state = objects.rows[0];
      if (
        state?.locations !== null ||
        state.divisions !== null ||
        state.location_divisions !== null
      ) {
        throw new Error("Schema migration v12 partial state detected.");
      }

      await executor.exec(SCHEMA_MIGRATION_V12_SQL);
      if (includePostgresSecurity) await executor.exec(POSTGRES_SCHEMA_V12_SECURITY_SQL);
    }

    await this.verifySchemaMigrationV12(executor, includePostgresSecurity, !alreadyApplied);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (12)");
    }

    await this.verifySchemaMigrationV12Marker(executor);
  }

  private async verifySchemaMigrationV12(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
    verifyInitialLocationState: boolean,
  ): Promise<void> {
    const expectedColumns = new Map<
      string,
      { dataType: string; defaultValue: string | null; nullable: "NO" | "YES" }
    >([
      ["locations.id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["locations.code", { dataType: "text", defaultValue: null, nullable: "NO" }],
      ["locations.name", { dataType: "text", defaultValue: null, nullable: "NO" }],
      ["locations.active", { dataType: "boolean", defaultValue: "true", nullable: "NO" }],
      [
        "locations.created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "locations.updated_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      ["divisions.id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["divisions.code", { dataType: "text", defaultValue: null, nullable: "NO" }],
      ["divisions.name", { dataType: "text", defaultValue: null, nullable: "NO" }],
      ["divisions.active", { dataType: "boolean", defaultValue: "true", nullable: "NO" }],
      [
        "divisions.created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "divisions.updated_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      ["location_divisions.id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["location_divisions.location_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["location_divisions.division_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["location_divisions.active", { dataType: "boolean", defaultValue: "true", nullable: "NO" }],
      [
        "location_divisions.created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "location_divisions.updated_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
    ]);
    const columns = await executor.query<SchemaV12ColumnInvariantsRow>(`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('locations', 'divisions', 'location_divisions')
      ORDER BY table_name, ordinal_position
    `);
    const validColumns =
      columns.rows.length === expectedColumns.size &&
      columns.rows.every((column) => {
        const expected = expectedColumns.get(`${column.table_name}.${column.column_name}`);
        return (
          expected !== undefined &&
          column.data_type === expected.dataType &&
          column.is_nullable === expected.nullable &&
          normalizeSchemaV11Default(column.column_default) === expected.defaultValue
        );
      });
    if (!validColumns) throw new Error("Schema migration v12 invariant verification failed.");

    const expectedConstraints = new Map<
      string,
      { definition: string; onDelete?: string; table: string; type: string }
    >([
      ["locations_pkey", { definition: "PRIMARY KEY (id)", table: "locations", type: "p" }],
      ["locations_code_unique", { definition: "UNIQUE (code)", table: "locations", type: "u" }],
      [
        "locations_code_canonical_check",
        {
          definition: "CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$')",
          table: "locations",
          type: "c",
        },
      ],
      [
        "locations_name_check",
        {
          definition:
            "CHECK (name = btrim(name) AND char_length(name) >= 1 AND char_length(name) <= 160)",
          table: "locations",
          type: "c",
        },
      ],
      [
        "locations_updated_at_check",
        { definition: "CHECK (updated_at >= created_at)", table: "locations", type: "c" },
      ],
      ["divisions_pkey", { definition: "PRIMARY KEY (id)", table: "divisions", type: "p" }],
      ["divisions_code_unique", { definition: "UNIQUE (code)", table: "divisions", type: "u" }],
      [
        "divisions_code_canonical_check",
        {
          definition: "CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$')",
          table: "divisions",
          type: "c",
        },
      ],
      [
        "divisions_name_check",
        {
          definition:
            "CHECK (name = btrim(name) AND char_length(name) >= 1 AND char_length(name) <= 160)",
          table: "divisions",
          type: "c",
        },
      ],
      [
        "divisions_updated_at_check",
        { definition: "CHECK (updated_at >= created_at)", table: "divisions", type: "c" },
      ],
      [
        "location_divisions_pkey",
        { definition: "PRIMARY KEY (id)", table: "location_divisions", type: "p" },
      ],
      [
        "location_divisions_location_id_fkey",
        {
          definition: "FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE RESTRICT",
          onDelete: "r",
          table: "location_divisions",
          type: "f",
        },
      ],
      [
        "location_divisions_division_id_fkey",
        {
          definition: "FOREIGN KEY (division_id) REFERENCES divisions(id) ON DELETE RESTRICT",
          onDelete: "r",
          table: "location_divisions",
          type: "f",
        },
      ],
      [
        "location_divisions_location_division_unique",
        {
          definition: "UNIQUE (location_id, division_id)",
          table: "location_divisions",
          type: "u",
        },
      ],
      [
        "location_divisions_updated_at_check",
        {
          definition: "CHECK (updated_at >= created_at)",
          table: "location_divisions",
          type: "c",
        },
      ],
    ]);
    const constraints = await executor.query<SchemaV12ConstraintInvariantsRow>(`
      SELECT table_record.relname AS table_name,
             constraint_record.conname AS constraint_name,
             constraint_record.contype::text AS constraint_type,
             constraint_record.confdeltype::text AS on_delete,
             constraint_record.convalidated AS is_validated,
             pg_get_constraintdef(constraint_record.oid) AS definition
      FROM pg_constraint constraint_record
      JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
      WHERE table_namespace.nspname = 'public'
        AND table_record.relname IN ('locations', 'divisions', 'location_divisions')
        AND constraint_record.contype <> 'n'
      ORDER BY table_record.relname, constraint_record.conname
    `);
    const validConstraints =
      constraints.rows.length === expectedConstraints.size &&
      constraints.rows.every((constraint) => {
        const expected = expectedConstraints.get(constraint.constraint_name);
        return (
          expected !== undefined &&
          constraint.table_name === expected.table &&
          constraint.constraint_type === expected.type &&
          constraint.is_validated === true &&
          (expected.onDelete === undefined || constraint.on_delete === expected.onDelete) &&
          normalizeSchemaV12ConstraintDefinition(constraint.definition) ===
            normalizeSchemaV12ConstraintDefinition(expected.definition)
        );
      });
    if (!validConstraints) throw new Error("Schema migration v12 invariant verification failed.");

    const expectedIndexes = new Map<
      string,
      { first: string; primary: boolean; second?: string; table: string; unique: boolean }
    >([
      ["locations_pkey", { first: "id", primary: true, table: "locations", unique: true }],
      [
        "locations_code_unique",
        { first: "code", primary: false, table: "locations", unique: true },
      ],
      ["divisions_pkey", { first: "id", primary: true, table: "divisions", unique: true }],
      [
        "divisions_code_unique",
        { first: "code", primary: false, table: "divisions", unique: true },
      ],
      [
        "location_divisions_pkey",
        { first: "id", primary: true, table: "location_divisions", unique: true },
      ],
      [
        "location_divisions_location_division_unique",
        {
          first: "location_id",
          primary: false,
          second: "division_id",
          table: "location_divisions",
          unique: true,
        },
      ],
      [
        "location_divisions_division_location_idx",
        {
          first: "division_id",
          primary: false,
          second: "location_id",
          table: "location_divisions",
          unique: false,
        },
      ],
    ]);
    const indexes = await executor.query<SchemaV12IndexInvariantsRow>(`
      SELECT table_relation.relname AS table_name,
             index_relation.relname AS index_name,
             index_relation.relkind AS index_kind,
             access_method.amname AS access_method,
             index_info.indisvalid AS is_valid,
             index_info.indisready AS is_ready,
             index_info.indisunique AS is_unique,
             index_info.indisprimary AS is_primary,
             index_info.indisexclusion AS is_exclusion,
             index_info.indnkeyatts AS key_attribute_count,
             index_info.indnatts AS indexed_attribute_count,
             index_info.indpred IS NOT NULL AS is_partial,
             index_info.indexprs IS NOT NULL AS has_expressions,
             first_attribute.attname AS first_key,
             second_attribute.attname AS second_key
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
        AND table_relation.relname IN ('locations', 'divisions', 'location_divisions')
      ORDER BY index_relation.relname
    `);
    const validIndexes =
      indexes.rows.length === expectedIndexes.size &&
      indexes.rows.every((index) => {
        const expected = expectedIndexes.get(index.index_name);
        const expectedKeyCount = expected?.second ? 2 : 1;
        return (
          expected !== undefined &&
          index.table_name === expected.table &&
          index.index_kind === "i" &&
          index.access_method === "btree" &&
          index.is_valid === true &&
          index.is_ready === true &&
          index.is_unique === expected.unique &&
          index.is_primary === expected.primary &&
          index.is_exclusion === false &&
          index.is_partial === false &&
          index.has_expressions === false &&
          Number(index.key_attribute_count) === expectedKeyCount &&
          Number(index.indexed_attribute_count) === expectedKeyCount &&
          index.first_key === expected.first &&
          (expected.second === undefined
            ? index.second_key === null
            : index.second_key === expected.second)
        );
      });
    if (!validIndexes) throw new Error("Schema migration v12 invariant verification failed.");

    const canonicalLocations = await executor.query<SchemaV12CatalogLocationRow>(`
      SELECT id, code, name, active
      FROM public.locations
      WHERE id IN (
        '80d56d4a-2165-4c0e-a0e9-d0bf50d69a01',
        '80d56d4a-2165-4c0e-a0e9-d0bf50d69a02',
        '80d56d4a-2165-4c0e-a0e9-d0bf50d69a03'
      ) OR code IN ('BP', 'RN', 'CP')
      ORDER BY id
    `);
    const expectedLocations = [
      {
        code: "BP",
        id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
        name: "Barrels Pub",
      },
      {
        code: "RN",
        id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
        name: "Restaurant Nava",
      },
      {
        code: "CP",
        id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
        name: "Corner Pub",
      },
    ];
    const validLocations =
      canonicalLocations.rows.length === expectedLocations.length &&
      canonicalLocations.rows.every((location, index) => {
        const expected = expectedLocations[index];
        return (
          expected !== undefined &&
          location.id === expected.id &&
          location.code === expected.code &&
          (!verifyInitialLocationState ||
            (location.name === expected.name && location.active === true))
        );
      });
    if (!validLocations) throw new Error("Schema migration v12 invariant verification failed.");

    if (includePostgresSecurity) {
      const security = await executor.query<SchemaV12SecurityInvariantsRow>(`
        SELECT table_record.relname AS table_name,
               table_record.relrowsecurity AS rls_enabled,
               table_record.relforcerowsecurity AS rls_forced,
               (
                 SELECT count(*)
                 FROM pg_policy policy_record
                 WHERE policy_record.polrelid = table_record.oid
               ) AS policy_count,
               NOT EXISTS (
                 SELECT 1
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE acl_record.grantee = 0::oid
               ) AS public_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'anon'
                   AND acl_record.grantee = role_record.oid
               ) AS anon_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'authenticated'
                   AND acl_record.grantee = role_record.oid
               ) AS authenticated_privileges_absent
        FROM pg_class table_record
        JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
        WHERE table_namespace.nspname = 'public'
          AND table_record.relname IN ('locations', 'divisions', 'location_divisions')
        ORDER BY table_record.relname
      `);
      const validSecurity =
        security.rows.length === 3 &&
        security.rows.every(
          (table) =>
            table.rls_enabled === true &&
            table.rls_forced === false &&
            Number(table.policy_count) === 0 &&
            table.public_privileges_absent === true &&
            table.anon_privileges_absent === true &&
            table.authenticated_privileges_absent === true,
        );
      if (!validSecurity) throw new Error("Schema migration v12 invariant verification failed.");
    }
  }

  private async verifySchemaMigrationV12Marker(executor: MigrationExecutor): Promise<void> {
    const marker = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 12",
    );
    if (Number(marker.rows[0]?.count ?? 0) !== 1) {
      throw new Error("Schema migration v12 invariant verification failed.");
    }
  }

  private async applySchemaMigrationV13(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const markerBefore = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 13",
    );
    const markerCount = Number(markerBefore.rows[0]?.count ?? 0);
    if (markerCount !== 0 && markerCount !== 1) {
      throw new Error("Schema migration v13 ledger invariant verification failed.");
    }

    const requiredLedger = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version BETWEEN 1 AND 12",
    );
    if (Number(requiredLedger.rows[0]?.count ?? 0) !== 12) {
      throw new Error("Schema migration v13 ledger invariant verification failed.");
    }

    const alreadyApplied = markerCount === 1;
    if (!alreadyApplied) {
      const laterMigrations = await executor.query<ExistsRow>(
        "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 13) AS exists",
      );
      if (laterMigrations.rows[0]?.exists) {
        throw new Error("Schema migration v13 ledger invariant verification failed.");
      }

      const objects = await executor.query<{ user_location_divisions: string | null }>(`
        SELECT to_regclass('public.user_location_divisions')::text AS user_location_divisions
      `);
      if (objects.rows[0]?.user_location_divisions !== null) {
        throw new Error("Schema migration v13 partial state detected.");
      }

      await executor.exec(SCHEMA_MIGRATION_V13_SQL);
      if (includePostgresSecurity) await executor.exec(POSTGRES_SCHEMA_V13_SECURITY_SQL);
    }

    await this.verifySchemaMigrationV13(executor, includePostgresSecurity, !alreadyApplied);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (13)");
    }

    await this.verifySchemaMigrationV13Marker(executor);
  }

  private async verifySchemaMigrationV13(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
    verifyNoInitialMemberships: boolean,
  ): Promise<void> {
    const expectedColumns = new Map<
      string,
      { dataType: string; defaultValue: string | null; nullable: "NO" | "YES" }
    >([
      ["id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["user_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["location_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["division_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["active", { dataType: "boolean", defaultValue: "true", nullable: "NO" }],
      [
        "created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "updated_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
    ]);
    const columns = await executor.query<SchemaV13ColumnInvariantsRow>(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'user_location_divisions'
      ORDER BY ordinal_position
    `);
    const validColumns =
      columns.rows.length === expectedColumns.size &&
      columns.rows.every((column) => {
        const expected = expectedColumns.get(column.column_name);
        return (
          expected !== undefined &&
          column.data_type === expected.dataType &&
          column.is_nullable === expected.nullable &&
          normalizeSchemaV11Default(column.column_default) === expected.defaultValue
        );
      });
    if (!validColumns) throw new Error("Schema migration v13 invariant verification failed.");

    const expectedConstraints = new Map<
      string,
      { definition: string; onDelete?: string; type: string }
    >([
      ["user_location_divisions_pkey", { definition: "PRIMARY KEY (id)", type: "p" }],
      [
        "user_location_divisions_user_id_fkey",
        {
          definition: "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_location_divisions_location_id_fkey",
        {
          definition: "FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_location_divisions_division_id_fkey",
        {
          definition: "FOREIGN KEY (division_id) REFERENCES divisions(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_location_divisions_location_division_fkey",
        {
          definition:
            "FOREIGN KEY (location_id, division_id) REFERENCES location_divisions(location_id, division_id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_location_divisions_user_location_division_unique",
        { definition: "UNIQUE (user_id, location_id, division_id)", type: "u" },
      ],
      [
        "user_location_divisions_updated_at_check",
        { definition: "CHECK (updated_at >= created_at)", type: "c" },
      ],
    ]);
    const constraints = await executor.query<SchemaV13ConstraintInvariantsRow>(`
      SELECT constraint_record.conname AS constraint_name,
             constraint_record.contype::text AS constraint_type,
             constraint_record.confdeltype::text AS on_delete,
             constraint_record.convalidated AS is_validated,
             pg_get_constraintdef(constraint_record.oid) AS definition
      FROM pg_constraint constraint_record
      JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
      WHERE table_namespace.nspname = 'public'
        AND table_record.relname = 'user_location_divisions'
        AND constraint_record.contype <> 'n'
      ORDER BY constraint_record.conname
    `);
    const validConstraints =
      constraints.rows.length === expectedConstraints.size &&
      constraints.rows.every((constraint) => {
        const expected = expectedConstraints.get(constraint.constraint_name);
        return (
          expected !== undefined &&
          constraint.constraint_type === expected.type &&
          constraint.is_validated === true &&
          (expected.onDelete === undefined || constraint.on_delete === expected.onDelete) &&
          normalizeSchemaV12ConstraintDefinition(constraint.definition) ===
            normalizeSchemaV12ConstraintDefinition(expected.definition)
        );
      });
    if (!validConstraints) throw new Error("Schema migration v13 invariant verification failed.");

    const expectedIndexes = new Map<
      string,
      {
        first: string;
        partial: boolean;
        predicate?: string;
        primary: boolean;
        second?: string;
        third?: string;
        unique: boolean;
      }
    >([
      [
        "user_location_divisions_pkey",
        { first: "id", partial: false, primary: true, unique: true },
      ],
      [
        "user_location_divisions_user_location_division_unique",
        {
          first: "user_id",
          partial: false,
          primary: false,
          second: "location_id",
          third: "division_id",
          unique: true,
        },
      ],
      [
        "user_location_divisions_active_location_division_user_idx",
        {
          first: "location_id",
          partial: true,
          predicate: "active",
          primary: false,
          second: "division_id",
          third: "user_id",
          unique: false,
        },
      ],
    ]);
    const indexes = await executor.query<SchemaV13IndexInvariantsRow>(`
      SELECT index_relation.relname AS index_name,
             index_relation.relkind AS index_kind,
             access_method.amname AS access_method,
             index_info.indisvalid AS is_valid,
             index_info.indisready AS is_ready,
             index_info.indisunique AS is_unique,
             index_info.indisprimary AS is_primary,
             index_info.indisexclusion AS is_exclusion,
             index_info.indnkeyatts AS key_attribute_count,
             index_info.indnatts AS indexed_attribute_count,
             index_info.indpred IS NOT NULL AS is_partial,
             index_info.indexprs IS NOT NULL AS has_expressions,
             pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate,
             first_attribute.attname AS first_key,
             second_attribute.attname AS second_key,
             third_attribute.attname AS third_key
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
      LEFT JOIN pg_attribute third_attribute
        ON third_attribute.attrelid = table_relation.oid
       AND third_attribute.attnum = index_info.indkey[2]
      WHERE table_namespace.nspname = 'public'
        AND table_relation.relname = 'user_location_divisions'
      ORDER BY index_relation.relname
    `);
    const validIndexes =
      indexes.rows.length === expectedIndexes.size &&
      indexes.rows.every((index) => {
        const expected = expectedIndexes.get(index.index_name);
        const expectedKeyCount = expected?.third ? 3 : expected?.second ? 2 : 1;
        return (
          expected !== undefined &&
          index.index_kind === "i" &&
          index.access_method === "btree" &&
          index.is_valid === true &&
          index.is_ready === true &&
          index.is_unique === expected.unique &&
          index.is_primary === expected.primary &&
          index.is_exclusion === false &&
          index.is_partial === expected.partial &&
          index.has_expressions === false &&
          Number(index.key_attribute_count) === expectedKeyCount &&
          Number(index.indexed_attribute_count) === expectedKeyCount &&
          index.first_key === expected.first &&
          (expected.second === undefined
            ? index.second_key === null
            : index.second_key === expected.second) &&
          (expected.third === undefined
            ? index.third_key === null
            : index.third_key === expected.third) &&
          (expected.predicate === undefined
            ? index.predicate === null
            : normalizeSchemaV13IndexPredicate(index.predicate) === expected.predicate)
        );
      });
    if (!validIndexes) throw new Error("Schema migration v13 invariant verification failed.");

    if (verifyNoInitialMemberships) {
      const memberships = await executor.query<CountRow>(
        "SELECT count(*) AS count FROM public.user_location_divisions",
      );
      if (Number(memberships.rows[0]?.count ?? 0) !== 0) {
        throw new Error("Schema migration v13 invariant verification failed.");
      }
    }

    if (includePostgresSecurity) {
      const security = await executor.query<SchemaV13SecurityInvariantsRow>(`
        SELECT table_record.relrowsecurity AS rls_enabled,
               table_record.relforcerowsecurity AS rls_forced,
               (
                 SELECT count(*)
                 FROM pg_policy policy_record
                 WHERE policy_record.polrelid = table_record.oid
               ) AS policy_count,
               NOT EXISTS (
                 SELECT 1
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE acl_record.grantee = 0::oid
               ) AS public_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'anon'
                   AND acl_record.grantee = role_record.oid
               ) AS anon_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'authenticated'
                   AND acl_record.grantee = role_record.oid
               ) AS authenticated_privileges_absent
        FROM pg_class table_record
        JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
        WHERE table_namespace.nspname = 'public'
          AND table_record.relname = 'user_location_divisions'
      `);
      const table = security.rows[0];
      const validSecurity =
        security.rows.length === 1 &&
        table?.rls_enabled === true &&
        table.rls_forced === false &&
        Number(table.policy_count) === 0 &&
        table.public_privileges_absent === true &&
        table.anon_privileges_absent === true &&
        table.authenticated_privileges_absent === true;
      if (!validSecurity) throw new Error("Schema migration v13 invariant verification failed.");
    }
  }

  private async verifySchemaMigrationV13Marker(executor: MigrationExecutor): Promise<void> {
    const marker = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 13",
    );
    if (Number(marker.rows[0]?.count ?? 0) !== 1) {
      throw new Error("Schema migration v13 invariant verification failed.");
    }
  }

  private async applySchemaMigrationV15(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const markerBefore = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 15",
    );
    const markerCount = Number(markerBefore.rows[0]?.count ?? 0);
    if (markerCount !== 0 && markerCount !== 1) {
      throw new Error("Schema migration v15 ledger invariant verification failed.");
    }

    const requiredLedger = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version BETWEEN 1 AND 14",
    );
    if (Number(requiredLedger.rows[0]?.count ?? 0) !== 14) {
      throw new Error("Schema migration v15 ledger invariant verification failed.");
    }

    const alreadyApplied = markerCount === 1;
    if (!alreadyApplied) {
      const laterMigrations = await executor.query<ExistsRow>(
        "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 15) AS exists",
      );
      if (laterMigrations.rows[0]?.exists) {
        throw new Error("Schema migration v15 ledger invariant verification failed.");
      }

      const objects = await executor.query<{ user_management_scopes: string | null }>(`
        SELECT to_regclass('public.user_management_scopes')::text AS user_management_scopes
      `);
      if (objects.rows[0]?.user_management_scopes !== null) {
        throw new Error("Schema migration v15 partial state detected.");
      }

      await executor.exec(SCHEMA_MIGRATION_V15_SQL);
      if (includePostgresSecurity) await executor.exec(POSTGRES_SCHEMA_V15_SECURITY_SQL);
    }

    await this.verifySchemaMigrationV15(executor, includePostgresSecurity, !alreadyApplied);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (15)");
    }

    await this.verifySchemaMigrationV15Marker(executor);
  }

  private async verifySchemaMigrationV15(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
    verifyNoInitialScopes: boolean,
  ): Promise<void> {
    const expectedColumns = new Map<
      string,
      { dataType: string; defaultValue: string | null; nullable: "NO" | "YES" }
    >([
      ["id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["user_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["location_id", { dataType: "uuid", defaultValue: null, nullable: "NO" }],
      ["division_id", { dataType: "uuid", defaultValue: null, nullable: "YES" }],
      ["active", { dataType: "boolean", defaultValue: "true", nullable: "NO" }],
      [
        "created_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
      [
        "updated_at",
        { dataType: "timestamp with time zone", defaultValue: "now()", nullable: "NO" },
      ],
    ]);
    const columns = await executor.query<SchemaV13ColumnInvariantsRow>(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'user_management_scopes'
      ORDER BY ordinal_position
    `);
    const validColumns =
      columns.rows.length === expectedColumns.size &&
      columns.rows.every((column) => {
        const expected = expectedColumns.get(column.column_name);
        return (
          expected !== undefined &&
          column.data_type === expected.dataType &&
          column.is_nullable === expected.nullable &&
          normalizeSchemaV11Default(column.column_default) === expected.defaultValue
        );
      });
    if (!validColumns) throw new Error("Schema migration v15 invariant verification failed.");

    const expectedConstraints = new Map<
      string,
      { definition: string; onDelete?: string; type: string }
    >([
      ["user_management_scopes_pkey", { definition: "PRIMARY KEY (id)", type: "p" }],
      [
        "user_management_scopes_user_id_fkey",
        {
          definition: "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_management_scopes_location_id_fkey",
        {
          definition: "FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_management_scopes_division_id_fkey",
        {
          definition: "FOREIGN KEY (division_id) REFERENCES divisions(id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_management_scopes_location_division_fkey",
        {
          definition:
            "FOREIGN KEY (location_id, division_id) REFERENCES location_divisions(location_id, division_id) ON DELETE RESTRICT",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "user_management_scopes_updated_at_check",
        { definition: "CHECK (updated_at >= created_at)", type: "c" },
      ],
    ]);
    const constraints = await executor.query<SchemaV13ConstraintInvariantsRow>(`
      SELECT constraint_record.conname AS constraint_name,
             constraint_record.contype::text AS constraint_type,
             constraint_record.confdeltype::text AS on_delete,
             constraint_record.convalidated AS is_validated,
             pg_get_constraintdef(constraint_record.oid) AS definition
      FROM pg_constraint constraint_record
      JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
      WHERE table_namespace.nspname = 'public'
        AND table_record.relname = 'user_management_scopes'
        AND constraint_record.contype <> 'n'
      ORDER BY constraint_record.conname
    `);
    const validConstraints =
      constraints.rows.length === expectedConstraints.size &&
      constraints.rows.every((constraint) => {
        const expected = expectedConstraints.get(constraint.constraint_name);
        return (
          expected !== undefined &&
          constraint.constraint_type === expected.type &&
          constraint.is_validated === true &&
          (expected.onDelete === undefined || constraint.on_delete === expected.onDelete) &&
          normalizeSchemaV12ConstraintDefinition(constraint.definition) ===
            normalizeSchemaV12ConstraintDefinition(expected.definition)
        );
      });
    if (!validConstraints) throw new Error("Schema migration v15 invariant verification failed.");

    const expectedIndexes = new Map<
      string,
      {
        first: string;
        partial: boolean;
        predicate?: string;
        primary: boolean;
        second?: string;
        third?: string;
        unique: boolean;
      }
    >([
      [
        "user_management_scopes_pkey",
        { first: "id", partial: false, primary: true, unique: true },
      ],
      [
        "user_management_scopes_specific_unique",
        {
          first: "user_id",
          predicate: "division_idisnotnull",
          partial: true,
          primary: false,
          second: "location_id",
          third: "division_id",
          unique: true,
        },
      ],
      [
        "user_management_scopes_location_wide_unique",
        {
          first: "user_id",
          partial: true,
          predicate: "division_idisnull",
          primary: false,
          second: "location_id",
          unique: true,
        },
      ],
    ]);
    const indexes = await executor.query<SchemaV13IndexInvariantsRow>(`
      SELECT index_relation.relname AS index_name,
             index_relation.relkind AS index_kind,
             access_method.amname AS access_method,
             index_info.indisvalid AS is_valid,
             index_info.indisready AS is_ready,
             index_info.indisunique AS is_unique,
             index_info.indisprimary AS is_primary,
             index_info.indisexclusion AS is_exclusion,
             index_info.indnkeyatts AS key_attribute_count,
             index_info.indnatts AS indexed_attribute_count,
             index_info.indpred IS NOT NULL AS is_partial,
             index_info.indexprs IS NOT NULL AS has_expressions,
             pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate,
             first_attribute.attname AS first_key,
             second_attribute.attname AS second_key,
             third_attribute.attname AS third_key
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
      LEFT JOIN pg_attribute third_attribute
        ON third_attribute.attrelid = table_relation.oid
       AND third_attribute.attnum = index_info.indkey[2]
      WHERE table_namespace.nspname = 'public'
        AND table_relation.relname = 'user_management_scopes'
      ORDER BY index_relation.relname
    `);
    const validIndexes =
      indexes.rows.length === expectedIndexes.size &&
      indexes.rows.every((index) => {
        const expected = expectedIndexes.get(index.index_name);
        const expectedKeyCount = expected?.third ? 3 : expected?.second ? 2 : 1;
        return (
          expected !== undefined &&
          index.index_kind === "i" &&
          index.access_method === "btree" &&
          index.is_valid === true &&
          index.is_ready === true &&
          index.is_unique === expected.unique &&
          index.is_primary === expected.primary &&
          index.is_exclusion === false &&
          index.is_partial === expected.partial &&
          index.has_expressions === false &&
          Number(index.key_attribute_count) === expectedKeyCount &&
          Number(index.indexed_attribute_count) === expectedKeyCount &&
          index.first_key === expected.first &&
          (expected.second === undefined
            ? index.second_key === null
            : index.second_key === expected.second) &&
          (expected.third === undefined
            ? index.third_key === null
            : index.third_key === expected.third) &&
          (expected.predicate === undefined
            ? index.predicate === null
            : normalizeSchemaV13IndexPredicate(index.predicate) === expected.predicate)
        );
      });
    if (!validIndexes) throw new Error("Schema migration v15 invariant verification failed.");

    if (verifyNoInitialScopes) {
      const scopes = await executor.query<CountRow>(
        "SELECT count(*) AS count FROM public.user_management_scopes",
      );
      if (Number(scopes.rows[0]?.count ?? 0) !== 0) {
        throw new Error("Schema migration v15 invariant verification failed.");
      }
    }

    if (includePostgresSecurity) {
      const security = await executor.query<SchemaV13SecurityInvariantsRow>(`
        SELECT table_record.relrowsecurity AS rls_enabled,
               table_record.relforcerowsecurity AS rls_forced,
               (
                 SELECT count(*)
                 FROM pg_policy policy_record
                 WHERE policy_record.polrelid = table_record.oid
               ) AS policy_count,
               NOT EXISTS (
                 SELECT 1
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE acl_record.grantee = 0::oid
               ) AS public_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'anon'
                   AND acl_record.grantee = role_record.oid
               ) AS anon_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'authenticated'
                   AND acl_record.grantee = role_record.oid
               ) AS authenticated_privileges_absent
        FROM pg_class table_record
        JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
        WHERE table_namespace.nspname = 'public'
          AND table_record.relname = 'user_management_scopes'
      `);
      const table = security.rows[0];
      const validSecurity =
        security.rows.length === 1 &&
        table?.rls_enabled === true &&
        table.rls_forced === false &&
        Number(table.policy_count) === 0 &&
        table.public_privileges_absent === true &&
        table.anon_privileges_absent === true &&
        table.authenticated_privileges_absent === true;
      const columnPrivileges = await executor.query<CountRow>(`
        SELECT count(*) AS count
        FROM pg_attribute attribute
        CROSS JOIN LATERAL aclexplode(attribute.attacl) acl
        WHERE attribute.attrelid = 'public.user_management_scopes'::regclass
          AND (acl.grantee = 0::oid OR acl.grantee IN (
            SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
          ))
      `);
      if (!validSecurity || Number(columnPrivileges.rows[0]?.count ?? 0) !== 0) {
        throw new Error("Schema migration v15 invariant verification failed.");
      }
    }
  }

  private async verifySchemaMigrationV15Marker(executor: MigrationExecutor): Promise<void> {
    const marker = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 15",
    );
    if (Number(marker.rows[0]?.count ?? 0) !== 1) {
      throw new Error("Schema migration v15 invariant verification failed.");
    }
  }

  private async applySchemaMigrationV14(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
  ): Promise<void> {
    const markerBefore = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 14",
    );
    const markerCount = Number(markerBefore.rows[0]?.count ?? 0);
    if (markerCount !== 0 && markerCount !== 1) {
      throw new Error("Schema migration v14 ledger invariant verification failed.");
    }

    const requiredLedger = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version BETWEEN 1 AND 13",
    );
    if (Number(requiredLedger.rows[0]?.count ?? 0) !== 13) {
      throw new Error("Schema migration v14 ledger invariant verification failed.");
    }

    const alreadyApplied = markerCount === 1;
    if (!alreadyApplied) {
      const laterMigrations = await executor.query<ExistsRow>(
        "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 14) AS exists",
      );
      if (laterMigrations.rows[0]?.exists) {
        throw new Error("Schema migration v14 ledger invariant verification failed.");
      }

      const partialState = await executor.query<SchemaV14PartialStateRow>(`
        SELECT EXISTS (
                 SELECT 1
                 FROM information_schema.columns
                 WHERE table_schema = 'public'
                   AND table_name = 'tasks'
                   AND column_name = 'responsible_division_id'
               ) AS responsible_division_column_exists,
               EXISTS (
                 SELECT 1
                 FROM pg_constraint
                 WHERE conname = 'tasks_responsible_division_id_fkey'
                   AND conrelid = 'public.tasks'::regclass
               ) AS division_fk_exists,
               EXISTS (
                 SELECT 1
                 FROM pg_constraint
                 WHERE conname = 'tasks_location_responsible_division_fkey'
                   AND conrelid = 'public.tasks'::regclass
               ) AS composite_fk_exists
      `);
      const state = partialState.rows[0];
      if (
        state?.responsible_division_column_exists ||
        state?.division_fk_exists ||
        state?.composite_fk_exists
      ) {
        throw new Error("Schema migration v14 partial state detected.");
      }

      await executor.exec(SCHEMA_MIGRATION_V14_SQL);
    }

    await this.verifySchemaMigrationV14(executor, includePostgresSecurity, !alreadyApplied);

    if (!alreadyApplied) {
      await executor.exec("INSERT INTO schema_migrations (version) VALUES (14)");
    }

    await this.verifySchemaMigrationV14Marker(executor);
  }

  private async verifySchemaMigrationV14(
    executor: MigrationExecutor,
    includePostgresSecurity: boolean,
    verifyNoInitialResponsibleDivisions: boolean,
  ): Promise<void> {
    const column = await executor.query<SchemaV14ColumnInvariantsRow>(`
      SELECT data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'tasks'
        AND column_name = 'responsible_division_id'
    `);
    const responsibleDivision = column.rows[0];
    if (
      column.rows.length !== 1 ||
      responsibleDivision?.data_type !== "uuid" ||
      responsibleDivision.is_nullable !== "YES" ||
      responsibleDivision.column_default !== null
    ) {
      throw new Error("Schema migration v14 invariant verification failed.");
    }

    const expectedConstraints = new Map<
      string,
      { definition: string; matchType: string; onDelete: string; type: string }
    >([
      [
        "tasks_responsible_division_id_fkey",
        {
          definition:
            "FOREIGN KEY (responsible_division_id) REFERENCES divisions(id) ON DELETE RESTRICT",
          matchType: "s",
          onDelete: "r",
          type: "f",
        },
      ],
      [
        "tasks_location_responsible_division_fkey",
        {
          definition:
            "FOREIGN KEY (location_id, responsible_division_id) REFERENCES location_divisions(location_id, division_id) ON DELETE RESTRICT",
          matchType: "s",
          onDelete: "r",
          type: "f",
        },
      ],
    ]);
    const constraints = await executor.query<SchemaV14ConstraintInvariantsRow>(`
      SELECT constraint_record.conname AS constraint_name,
             constraint_record.contype::text AS constraint_type,
             constraint_record.confdeltype::text AS on_delete,
             constraint_record.confmatchtype::text AS match_type,
             constraint_record.convalidated AS is_validated,
             pg_get_constraintdef(constraint_record.oid) AS definition
      FROM pg_constraint constraint_record
      JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
      JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
      WHERE table_namespace.nspname = 'public'
        AND table_record.relname = 'tasks'
        AND constraint_record.conname IN (
          'tasks_responsible_division_id_fkey',
          'tasks_location_responsible_division_fkey'
        )
      ORDER BY constraint_record.conname
    `);
    const validConstraints =
      constraints.rows.length === expectedConstraints.size &&
      constraints.rows.every((constraint) => {
        const expected = expectedConstraints.get(constraint.constraint_name);
        return (
          expected !== undefined &&
          constraint.constraint_type === expected.type &&
          constraint.on_delete === expected.onDelete &&
          constraint.match_type === expected.matchType &&
          constraint.is_validated === true &&
          normalizeSchemaV12ConstraintDefinition(constraint.definition) ===
            normalizeSchemaV12ConstraintDefinition(expected.definition)
        );
      });
    if (!validConstraints) throw new Error("Schema migration v14 invariant verification failed.");

    if (verifyNoInitialResponsibleDivisions) {
      const populated = await executor.query<CountRow>(
        "SELECT count(*) AS count FROM public.tasks WHERE responsible_division_id IS NOT NULL",
      );
      if (Number(populated.rows[0]?.count ?? 0) !== 0) {
        throw new Error("Schema migration v14 invariant verification failed.");
      }
    }

    if (includePostgresSecurity) {
      const security = await executor.query<SchemaV14SecurityInvariantsRow>(`
        SELECT table_record.relrowsecurity AS rls_enabled,
               table_record.relforcerowsecurity AS rls_forced,
               (
                 SELECT count(*)
                 FROM pg_policy policy_record
                 WHERE policy_record.polrelid = table_record.oid
               ) AS policy_count,
               NOT EXISTS (
                 SELECT 1
                 FROM aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE acl_record.grantee = 0::oid
               ) AS public_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'anon'
                   AND acl_record.grantee = role_record.oid
               ) AS anon_privileges_absent,
               NOT EXISTS (
                 SELECT 1
                 FROM pg_roles role_record
                 CROSS JOIN LATERAL aclexplode(
                   COALESCE(table_record.relacl, acldefault('r', table_record.relowner))
                 ) AS acl_record
                 WHERE role_record.rolname = 'authenticated'
                   AND acl_record.grantee = role_record.oid
               ) AS authenticated_privileges_absent
        FROM pg_class table_record
        JOIN pg_namespace table_namespace ON table_namespace.oid = table_record.relnamespace
        WHERE table_namespace.nspname = 'public'
          AND table_record.relname = 'tasks'
      `);
      const table = security.rows[0];
      const validSecurity =
        security.rows.length === 1 &&
        table?.rls_enabled === true &&
        table.rls_forced === false &&
        Number(table.policy_count) === 0 &&
        table.public_privileges_absent === true &&
        table.anon_privileges_absent === true &&
        table.authenticated_privileges_absent === true;
      if (!validSecurity) throw new Error("Schema migration v14 invariant verification failed.");
    }
  }

  private async verifySchemaMigrationV14Marker(executor: MigrationExecutor): Promise<void> {
    const marker = await executor.query<CountRow>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 14",
    );
    if (Number(marker.rows[0]?.count ?? 0) !== 1) {
      throw new Error("Schema migration v14 invariant verification failed.");
    }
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
