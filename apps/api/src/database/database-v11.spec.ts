import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Pool, type QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import { IdentityService } from "../auth/identity.service";
import {
  DatabaseService,
  POSTGRES_SCHEMA_V11_LOCK_SQL,
  POSTGRES_SCHEMA_V11_SECURITY_SQL,
  SCHEMA_MIGRATION_V11_SQL,
} from "./database.service";

interface MigrationExecutorForTest {
  exec(sql: string): Promise<void>;
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DatabaseV11Internals {
  applySchemaMigrationV11(
    executor: MigrationExecutorForTest,
    includePostgresSecurity: boolean,
  ): Promise<void>;
  runSchemaMigrationV11(): Promise<void>;
}

interface FamilyInput {
  absoluteExpiresAt?: string;
  createdAt?: string;
  idleExpiresAt?: string;
  lastUsedAt?: string;
  revocationReason?: string | null;
  revokedAt?: string | null;
  userId: string;
  version?: number;
}

interface TokenInput {
  createdAt?: string;
  expiresAt?: string;
  familyId: string;
  generation?: number;
  graceExpiresAt?: string | null;
  id?: string;
  keyVersion?: number;
  replacedBy?: string | null;
  reuseDetectedAt?: string | null;
  rotatedAt?: string | null;
  tokenHash?: Buffer;
}

const postgresTestUrl = process.env.BH103_V9_POSTGRES_URL;
const remotePostgresTestOptIn =
  process.env.BH103_V11_ALLOW_REMOTE_POSTGRES_TEST?.toLowerCase() === "true";

type PostgresTestTargetReason =
  | "allowed_local"
  | "allowed_remote_test"
  | "invalid_url"
  | "missing_url"
  | "remote_opt_in_required"
  | "source_not_test_only";

interface PostgresTestTarget {
  allowed: boolean;
  reason: PostgresTestTargetReason;
}

interface CreatedPostgresTestDatabase {
  connectionString: string;
  databaseName: string;
}

function classifyPostgresTestTarget(
  rawConnectionString: string | undefined,
  allowRemote: boolean,
): PostgresTestTarget {
  if (!rawConnectionString) return { allowed: false, reason: "missing_url" };

  let url: URL;
  try {
    url = new URL(rawConnectionString);
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return { allowed: false, reason: "invalid_url" };
  }

  const hostname = url.hostname.toLowerCase();
  if (!hostname) return { allowed: false, reason: "invalid_url" };

  let sourceDatabase: string;
  try {
    sourceDatabase = decodeURIComponent(url.pathname.replace(/^\//u, ""));
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
  const hasTestMarker = /(?:^|[-_])(test|testing|ci)(?:[-_]|$)/iu.test(sourceDatabase);
  const hasProductionMarker = /(?:^|[-_])(prod|production|live)(?:[-_]|$)/iu.test(sourceDatabase);
  const isClearlyTestOnly = hasTestMarker && !hasProductionMarker;
  if (!isClearlyTestOnly) {
    return { allowed: false, reason: "source_not_test_only" };
  }

  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]";
  if (isLoopback) {
    return { allowed: true, reason: "allowed_local" };
  }
  if (!allowRemote) return { allowed: false, reason: "remote_opt_in_required" };
  return { allowed: true, reason: "allowed_remote_test" };
}

const postgresTestTarget = classifyPostgresTestTarget(postgresTestUrl, remotePostgresTestOptIn);

function pgliteDatabase(dataDir: string): DatabaseService {
  return new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }));
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

function internals(database: DatabaseService): DatabaseV11Internals {
  return database as unknown as DatabaseV11Internals;
}

async function initializeAtV10(database: DatabaseService): Promise<void> {
  const service = internals(database);
  const original = service.runSchemaMigrationV11.bind(database);
  service.runSchemaMigrationV11 = async () => undefined;
  try {
    await database.onModuleInit();
  } finally {
    service.runSchemaMigrationV11 = original;
  }
}

async function close(database: DatabaseService | undefined): Promise<void> {
  await database?.onApplicationShutdown();
}

async function insertUser(database: DatabaseService, id = randomUUID()): Promise<string> {
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, roles, location_ids, created_at, updated_at)
     VALUES ($1, 'V11 Test User', $2, 'test-only-hash', '["STAFF"]'::jsonb,
             '[]'::jsonb, now(), now())`,
    [id, `v11.${id}`],
  );
  return id;
}

async function insertFamily(
  database: DatabaseService,
  input: FamilyInput,
  id = randomUUID(),
): Promise<string> {
  const createdAt = input.createdAt ?? "2030-01-01T00:00:00.000Z";
  await database.query(
    `INSERT INTO auth_session_families
       (id, user_id, created_at, last_used_at, idle_expires_at, absolute_expires_at,
        revoked_at, revocation_reason, version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      input.userId,
      createdAt,
      input.lastUsedAt ?? createdAt,
      input.idleExpiresAt ?? "2030-01-02T00:00:00.000Z",
      input.absoluteExpiresAt ?? "2030-01-03T00:00:00.000Z",
      input.revokedAt ?? null,
      input.revocationReason ?? null,
      input.version ?? 1,
    ],
  );
  return id;
}

async function insertToken(database: DatabaseService, input: TokenInput): Promise<string> {
  const id = input.id ?? randomUUID();
  const createdAt = input.createdAt ?? "2030-01-01T00:00:00.000Z";
  await database.query(
    `INSERT INTO auth_refresh_tokens
       (id, family_id, token_hash, token_hash_key_version, created_at, expires_at,
        rotated_at, grace_expires_at, replaced_by, generation, reuse_detected_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      input.familyId,
      input.tokenHash ?? Buffer.alloc(32, 1),
      input.keyVersion ?? 1,
      createdAt,
      input.expiresAt ?? "2030-01-03T00:00:00.000Z",
      input.rotatedAt ?? null,
      input.graceExpiresAt ?? null,
      input.replacedBy ?? null,
      input.generation ?? 1,
      input.reuseDetectedAt ?? null,
    ],
  );
  return id;
}

async function expectRejected(action: Promise<unknown>): Promise<void> {
  await expect(action).rejects.toBeDefined();
}

async function expectDatabaseError(action: Promise<unknown>, code: string): Promise<void> {
  await expect(action).rejects.toMatchObject({ code });
}

function requirePostgresTestConnectionString(): string {
  if (!postgresTestTarget.allowed || !postgresTestUrl) {
    throw new Error("A safe PostgreSQL v11 test target is required.");
  }
  return postgresTestUrl;
}

function postgresSourceDatabaseName(connectionString: string): string {
  try {
    return decodeURIComponent(new URL(connectionString).pathname.replace(/^\//u, ""));
  } catch {
    throw new Error("A valid PostgreSQL v11 test target is required.");
  }
}

function createPostgresTestDatabaseName(prefix: string, sourceDatabaseName: string): string {
  if (!/^bh103_v11_[a-z0-9_]+$/u.test(prefix)) {
    throw new Error("PostgreSQL v11 test database prefix is unsafe.");
  }
  const databaseName = `${prefix}_test_${randomUUID().replaceAll("-", "")}`;
  if (
    databaseName === sourceDatabaseName ||
    !/^bh103_v11_[a-z0-9_]+_test_[a-f0-9]{32}$/u.test(databaseName)
  ) {
    throw new Error("PostgreSQL v11 generated test database name is unsafe.");
  }
  return databaseName;
}

function assertGeneratedPostgresTestDatabaseName(databaseName: string): void {
  if (!/^bh103_v11_[a-z0-9_]+_test_[a-f0-9]{32}$/u.test(databaseName)) {
    throw new Error("PostgreSQL v11 cleanup target is not a generated test database.");
  }
}

function postgresDatabaseUrl(adminConnectionString: string, databaseName: string): string {
  const url = new URL(adminConnectionString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function createPostgresTestDatabase(prefix: string): Promise<CreatedPostgresTestDatabase> {
  const adminConnectionString = requirePostgresTestConnectionString();
  const databaseName = createPostgresTestDatabaseName(
    prefix,
    postgresSourceDatabaseName(adminConnectionString),
  );
  const admin = new Pool({ connectionString: adminConnectionString });
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }
  return {
    connectionString: postgresDatabaseUrl(adminConnectionString, databaseName),
    databaseName,
  };
}

async function dropPostgresTestDatabase(databaseName: string): Promise<void> {
  assertGeneratedPostgresTestDatabaseName(databaseName);
  const admin = new Pool({ connectionString: requirePostgresTestConnectionString() });
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [databaseName],
    );
    await admin.query(`DROP DATABASE "${databaseName}"`);
  } catch {
    throw new Error("PostgreSQL v11 test database cleanup failed.");
  } finally {
    await admin.end();
  }
}

async function closeAndDropPostgresTestDatabase(
  created: CreatedPostgresTestDatabase,
  databases: (DatabaseService | undefined)[],
): Promise<void> {
  const shutdowns = await Promise.allSettled(databases.map((database) => close(database)));
  await dropPostgresTestDatabase(created.databaseName);
  if (shutdowns.some((shutdown) => shutdown.status === "rejected")) {
    throw new Error("PostgreSQL v11 test database shutdown failed before cleanup.");
  }
}

async function expectMarkerPresentPgliteSchemaRejected(
  prefix: string,
  mutationSql: string | string[],
): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), prefix));
  let database: DatabaseService | undefined;
  try {
    database = pgliteDatabase(dataDir);
    await database.onModuleInit();
    for (const statement of Array.isArray(mutationSql) ? mutationSql : [mutationSql]) {
      await database.query(statement);
    }
    await database.onApplicationShutdown();
    database = pgliteDatabase(dataDir);
    await expect(database.onModuleInit()).rejects.toThrow(
      "Schema migration v11 invariant verification failed",
    );
    const marker = await database.query<{ count: string | number }>(
      "SELECT count(*) AS count FROM schema_migrations WHERE version = 11",
    );
    expect(Number(marker.rows[0]?.count)).toBe(1);
  } finally {
    await close(database);
    rmSync(dataDir, { force: true, recursive: true });
  }
}

describe("DatabaseService schema v11 session foundation", () => {
  it("fails closed when classifying optional real PostgreSQL test targets", () => {
    expect(classifyPostgresTestTarget(undefined, false)).toEqual({
      allowed: false,
      reason: "missing_url",
    });
    expect(classifyPostgresTestTarget("not-a-url", true)).toEqual({
      allowed: false,
      reason: "invalid_url",
    });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@localhost/barrels_test", false),
    ).toEqual({ allowed: true, reason: "allowed_local" });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@127.0.0.1/barrels_ci", false),
    ).toEqual({ allowed: true, reason: "allowed_local" });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@[::1]/barrels_testing", false),
    ).toEqual({ allowed: true, reason: "allowed_local" });
    expect(
      classifyPostgresTestTarget("postgresql://test-user:test-pass@localhost/production", false),
    ).toEqual({ allowed: false, reason: "source_not_test_only" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/app_test",
        false,
      ),
    ).toEqual({ allowed: false, reason: "remote_opt_in_required" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/production",
        true,
      ),
    ).toEqual({ allowed: false, reason: "source_not_test_only" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/production_test",
        true,
      ),
    ).toEqual({ allowed: false, reason: "source_not_test_only" });
    expect(
      classifyPostgresTestTarget(
        "postgresql://test-user:test-pass@db.example.test/barrels_test",
        true,
      ),
    ).toEqual({ allowed: true, reason: "allowed_remote_test" });
  });

  it("does not expose credentials when rejecting a remote target", () => {
    const classification = classifyPostgresTestTarget(
      "postgresql://private-user:private-password@db.example.test/barrels_test",
      false,
    );
    expect(classification).toEqual({ allowed: false, reason: "remote_opt_in_required" });
    expect(Object.keys(classification).sort()).toEqual(["allowed", "reason"]);
  });

  it("generates a fresh unmistakably test-only database name instead of the source name", () => {
    const sourceDatabaseName = "barrels_test";
    const databaseName = createPostgresTestDatabaseName("bh103_v11_safety", sourceDatabaseName);
    expect(databaseName).not.toBe(sourceDatabaseName);
    expect(databaseName).toMatch(/^bh103_v11_safety_test_[a-f0-9]{32}$/u);
  });

  it("declares only the approved schema, lock, and PostgreSQL security posture", () => {
    expect(SCHEMA_MIGRATION_V11_SQL).toContain(
      "CREATE TABLE IF NOT EXISTS public.auth_session_families",
    );
    expect(SCHEMA_MIGRATION_V11_SQL).toContain(
      "CREATE TABLE IF NOT EXISTS public.auth_refresh_tokens",
    );
    expect(SCHEMA_MIGRATION_V11_SQL).toContain("FOREIGN KEY (replaced_by, family_id)");
    expect(SCHEMA_MIGRATION_V11_SQL).toContain("DEFERRABLE INITIALLY DEFERRED");
    expect(SCHEMA_MIGRATION_V11_SQL).toContain(
      "CONSTRAINT auth_refresh_tokens_no_self_replacement_check",
    );
    expect(SCHEMA_MIGRATION_V11_SQL).toContain("WHERE rotated_at IS NULL");
    expect(SCHEMA_MIGRATION_V11_SQL).not.toMatch(
      /\b(?:UPDATE|DROP|TRUNCATE)\b|\bDELETE\s+FROM\b/iu,
    );
    expect(POSTGRES_SCHEMA_V11_LOCK_SQL).toContain("pg_advisory_xact_lock");
    expect(POSTGRES_SCHEMA_V11_LOCK_SQL).toContain("barrels-hub-schema-v11");
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).toContain(
      "ALTER TABLE public.auth_session_families ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).toContain(
      "ALTER TABLE public.auth_refresh_tokens ENABLE ROW LEVEL SECURITY",
    );
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).toContain("FROM PUBLIC");
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).toContain("rolname = 'anon'");
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).toContain("rolname = 'authenticated'");
    expect(POSTGRES_SCHEMA_V11_SECURITY_SQL).not.toMatch(
      /FORCE ROW LEVEL SECURITY|CREATE POLICY/iu,
    );
  });

  it("creates exact ledger 1..11, empty session tables, and the exact catalog shape", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-fresh-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const ledger = await database.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(ledger.rows.map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      const counts = await database.query<{ families: string | number; tokens: string | number }>(
        `SELECT (SELECT count(*) FROM auth_session_families) AS families,
                (SELECT count(*) FROM auth_refresh_tokens) AS tokens`,
      );
      expect(Number(counts.rows[0]?.families)).toBe(0);
      expect(Number(counts.rows[0]?.tokens)).toBe(0);
      const columns = await database.query<{ count: string | number }>(
        `SELECT count(*) AS count FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name IN ('auth_session_families', 'auth_refresh_tokens')`,
      );
      const constraints = await database.query<{ count: string | number }>(
        `SELECT count(*) AS count
         FROM pg_constraint constraint_record
         JOIN pg_class table_record ON table_record.oid = constraint_record.conrelid
         JOIN pg_namespace namespace_record ON namespace_record.oid = table_record.relnamespace
         WHERE namespace_record.nspname = 'public'
           AND table_record.relname IN ('auth_session_families', 'auth_refresh_tokens')
           AND constraint_record.contype <> 'n'`,
      );
      const indexes = await database.query<{ count: string | number }>(
        `SELECT count(*) AS count
         FROM pg_index index_record
         JOIN pg_class table_record ON table_record.oid = index_record.indrelid
         JOIN pg_namespace namespace_record ON namespace_record.oid = table_record.relnamespace
         WHERE namespace_record.nspname = 'public'
           AND table_record.relname IN ('auth_session_families', 'auth_refresh_tokens')`,
      );
      expect(Number(columns.rows[0]?.count)).toBe(20);
      expect(Number(constraints.rows[0]?.count)).toBe(21);
      expect(Number(indexes.rows[0]?.count)).toBe(8);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("upgrades a production-like v10 database without changing existing business rows", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-upgrade-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV10(database);
      const userId = await insertUser(database);
      const requestId = randomUUID();
      const taskId = randomUUID();
      await database.query(
        `INSERT INTO work_requests
           (id, reporter_id, idempotency_key, payload, created_at, updated_at)
         VALUES ($1, $2, $3, '{"source":"v11-preservation"}'::jsonb, now(), now())`,
        [requestId, userId, randomUUID()],
      );
      await database.query(
        `INSERT INTO tasks
           (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, '{"status":"OPEN"}'::jsonb, now(), now())`,
        [taskId, requestId, userId, randomUUID()],
      );
      await internals(database).runSchemaMigrationV11();
      const preserved = await database.query<{
        request_count: string | number;
        task_count: string | number;
        user_count: string | number;
      }>(
        `SELECT (SELECT count(*) FROM users WHERE id = $1) AS user_count,
                (SELECT count(*) FROM work_requests WHERE id = $2) AS request_count,
                (SELECT count(*) FROM tasks WHERE id = $3) AS task_count`,
        [userId, requestId, taskId],
      );
      expect(Number(preserved.rows[0]?.user_count)).toBe(1);
      expect(Number(preserved.rows[0]?.request_count)).toBe(1);
      expect(Number(preserved.rows[0]?.task_count)).toBe(1);
      const ledger = await database.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(ledger.rows.map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("accepts correct PostgreSQL-generated grouping on marker-present restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-rerun-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const before = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 11",
      );
      await database.onApplicationShutdown();
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const after = await database.query<{ applied_at: Date | string }>(
        "SELECT applied_at FROM schema_migrations WHERE version = 11",
      );
      expect(after.rows).toHaveLength(1);
      expect(new Date(after.rows[0]?.applied_at ?? 0).toISOString()).toBe(
        new Date(before.rows[0]?.applied_at ?? 0).toISOString(),
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it.each([
    {
      label: "a missing required index",
      mutationSql: "DROP INDEX auth_refresh_tokens_active_family_unique",
    },
    {
      label: "a weakened same-name CHECK",
      mutationSql: [
        `ALTER TABLE auth_refresh_tokens
           DROP CONSTRAINT auth_refresh_tokens_hash_length_check`,
        `ALTER TABLE auth_refresh_tokens
           ADD CONSTRAINT auth_refresh_tokens_hash_length_check
           CHECK (octet_length(token_hash) = 32 OR true)`,
      ],
    },
    {
      label: "the same rotation tokens and operators with different grouping",
      mutationSql: [
        `ALTER TABLE auth_refresh_tokens
           DROP CONSTRAINT auth_refresh_tokens_rotation_fields_check`,
        `ALTER TABLE auth_refresh_tokens
           ADD CONSTRAINT auth_refresh_tokens_rotation_fields_check CHECK (
             ((rotated_at IS NULL AND grace_expires_at IS NULL AND replaced_by IS NULL)
               OR rotated_at IS NOT NULL)
             AND grace_expires_at IS NOT NULL
             AND replaced_by IS NOT NULL
           )`,
      ],
    },
    {
      label: "a more restrictive same-name CHECK made by regrouping",
      mutationSql: [
        `ALTER TABLE auth_session_families
           DROP CONSTRAINT auth_session_families_revocation_pair_check`,
        `ALTER TABLE auth_session_families
           ADD CONSTRAINT auth_session_families_revocation_pair_check CHECK (
             ((revoked_at IS NULL AND revocation_reason IS NULL)
               OR revoked_at IS NOT NULL)
             AND revocation_reason IS NOT NULL
           )`,
      ],
    },
    {
      label: "a weaker same-name CHECK made by regrouping",
      mutationSql: [
        `ALTER TABLE auth_session_families
           DROP CONSTRAINT auth_session_families_revocation_pair_check`,
        `ALTER TABLE auth_session_families
           ADD CONSTRAINT auth_session_families_revocation_pair_check CHECK (
             revoked_at IS NULL
             AND (revocation_reason IS NULL OR revoked_at IS NOT NULL)
             OR revocation_reason IS NOT NULL
           )`,
      ],
    },
    {
      label: "a missing no-self-replacement CHECK",
      mutationSql: `ALTER TABLE auth_refresh_tokens
                      DROP CONSTRAINT auth_refresh_tokens_no_self_replacement_check`,
    },
    {
      label: "a malformed NULLS NOT DISTINCT index",
      mutationSql: [
        "DROP INDEX auth_refresh_tokens_token_hash_unique",
        `CREATE UNIQUE INDEX auth_refresh_tokens_token_hash_unique
           ON auth_refresh_tokens (token_hash) NULLS NOT DISTINCT`,
      ],
    },
  ])(
    "rejects marker-present schema with $label",
    async ({ mutationSql }) => {
      await expectMarkerPresentPgliteSchemaRejected("barrels-schema-v11-malformed-", mutationSql);
    },
    60_000,
  );

  it("rolls back both new tables and the marker after a controlled migration failure", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-rollback-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await initializeAtV10(database);
      const service = internals(database);
      const original = service.applySchemaMigrationV11.bind(database);
      service.applySchemaMigrationV11 = async (executor) => {
        await executor.exec(SCHEMA_MIGRATION_V11_SQL);
        throw new Error("controlled-v11-failure");
      };
      await expect(service.runSchemaMigrationV11()).rejects.toThrow("controlled-v11-failure");
      const state = await database.query<{
        families: string | null;
        marker_count: string | number;
        tokens: string | null;
      }>(
        `SELECT to_regclass('public.auth_session_families')::text AS families,
                to_regclass('public.auth_refresh_tokens')::text AS tokens,
                (SELECT count(*) FROM schema_migrations WHERE version = 11) AS marker_count`,
      );
      expect(state.rows[0]).toEqual({ families: null, marker_count: 0, tokens: null });
      service.applySchemaMigrationV11 = original;
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("enforces user and family foreign keys with RESTRICT deletion", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-fks-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      await expectDatabaseError(insertFamily(database, { userId: randomUUID() }), "23503");
      const userId = await insertUser(database);
      const familyId = await insertFamily(database, { userId });
      await expectDatabaseError(
        database.query("DELETE FROM users WHERE id = $1", [userId]),
        "23001",
      );
      await expectDatabaseError(insertToken(database, { familyId: randomUUID() }), "23503");
      const tokenId = await insertToken(database, { familyId });
      await expectDatabaseError(
        database.query("DELETE FROM auth_session_families WHERE id = $1", [familyId]),
        "23001",
      );
      expect(tokenId).toBeTypeOf("string");
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("enforces token hash, family-generation, active-token, and replacement uniqueness", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-unique-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const familyId = await insertFamily(database, { userId: await insertUser(database) });
      const firstId = await insertToken(database, { familyId, tokenHash: Buffer.alloc(32, 7) });
      await expectDatabaseError(
        insertToken(database, {
          familyId: await insertFamily(database, { userId: await insertUser(database) }),
          tokenHash: Buffer.alloc(32, 7),
        }),
        "23505",
      );
      await expectDatabaseError(
        insertToken(database, { familyId, generation: 1, tokenHash: Buffer.alloc(32, 8) }),
        "23505",
      );
      await expectDatabaseError(
        insertToken(database, { familyId, generation: 2, tokenHash: Buffer.alloc(32, 9) }),
        "23505",
      );
      await expectDatabaseError(
        insertToken(database, {
          familyId,
          generation: 1,
          graceExpiresAt: "2030-01-01T02:00:00.000Z",
          replacedBy: firstId,
          rotatedAt: "2030-01-01T01:00:00.000Z",
          tokenHash: Buffer.alloc(32, 10),
        }),
        "23505",
      );
      await insertToken(database, {
        familyId,
        generation: 2,
        graceExpiresAt: "2030-01-01T02:00:00.000Z",
        replacedBy: firstId,
        rotatedAt: "2030-01-01T01:00:00.000Z",
        tokenHash: Buffer.alloc(32, 11),
      });
      await expectDatabaseError(
        insertToken(database, {
          familyId,
          generation: 3,
          graceExpiresAt: "2030-01-01T02:00:00.000Z",
          replacedBy: firstId,
          rotatedAt: "2030-01-01T01:00:00.000Z",
          tokenHash: Buffer.alloc(32, 12),
        }),
        "23505",
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("rejects every invalid family and token lifecycle state", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-checks-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const userId = await insertUser(database);
      await expectRejected(insertFamily(database, { userId, version: 0 }));
      await expectRejected(
        insertFamily(database, { userId, absoluteExpiresAt: "2030-01-01T00:00:00.000Z" }),
      );
      await expectRejected(
        insertFamily(database, { userId, idleExpiresAt: "2030-01-01T00:00:00.000Z" }),
      );
      await expectRejected(
        insertFamily(database, { userId, idleExpiresAt: "2030-01-04T00:00:00.000Z" }),
      );
      await expectRejected(
        insertFamily(database, { userId, lastUsedAt: "2029-12-31T23:59:59.000Z" }),
      );
      await expectRejected(
        insertFamily(database, { userId, revokedAt: "2030-01-01T01:00:00.000Z" }),
      );
      await expectRejected(insertFamily(database, { userId, revocationReason: "test" }));

      const familyId = await insertFamily(database, { userId });
      await expectDatabaseError(insertToken(database, { familyId, keyVersion: 0 }), "23514");
      await expectDatabaseError(insertToken(database, { familyId, generation: 0 }), "23514");
      await expectDatabaseError(
        insertToken(database, { familyId, tokenHash: Buffer.alloc(31) }),
        "23514",
      );
      await expectDatabaseError(
        insertToken(database, { familyId, expiresAt: "2030-01-01T00:00:00.000Z" }),
        "23514",
      );
      await expectDatabaseError(
        insertToken(database, { familyId, rotatedAt: "2030-01-01T01:00:00.000Z" }),
        "23514",
      );
      await expectDatabaseError(
        insertToken(database, { familyId, reuseDetectedAt: "2030-01-01T01:00:00.000Z" }),
        "23514",
      );

      const replacement = await insertToken(database, {
        familyId,
        tokenHash: Buffer.alloc(32, 31),
      });
      await expectDatabaseError(
        insertToken(database, {
          familyId,
          generation: 2,
          graceExpiresAt: "2030-01-01T00:30:00.000Z",
          replacedBy: replacement,
          rotatedAt: "2030-01-01T01:00:00.000Z",
          tokenHash: Buffer.alloc(32, 32),
        }),
        "23514",
      );
      await expectDatabaseError(
        insertToken(database, {
          familyId,
          generation: 2,
          graceExpiresAt: "2030-01-01T03:00:00.000Z",
          replacedBy: replacement,
          reuseDetectedAt: "2030-01-01T00:30:00.000Z",
          rotatedAt: "2030-01-01T01:00:00.000Z",
          tokenHash: Buffer.alloc(32, 33),
        }),
        "23514",
      );
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("permits a deferred same-family rotation chain and rejects cross-family replacement", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-replacement-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const firstFamily = await insertFamily(database, { userId: await insertUser(database) });
      const secondFamily = await insertFamily(database, { userId: await insertUser(database) });
      const firstToken = await insertToken(database, {
        familyId: firstFamily,
        tokenHash: Buffer.alloc(32, 20),
      });
      const crossFamilyToken = await insertToken(database, {
        familyId: secondFamily,
        tokenHash: Buffer.alloc(32, 21),
      });
      const rotatedAt = "2030-01-01T01:00:00.000Z";
      await expectDatabaseError(
        database.transaction(async (tx) => {
          await tx.query(
            `UPDATE auth_refresh_tokens
             SET rotated_at = $2, grace_expires_at = $3, replaced_by = $4
             WHERE id = $1`,
            [firstToken, rotatedAt, "2030-01-01T02:00:00.000Z", crossFamilyToken],
          );
        }),
        "23503",
      );
      const selfReplacingToken = randomUUID();
      await expectDatabaseError(
        insertToken(database, {
          familyId: firstFamily,
          generation: 2,
          graceExpiresAt: "2030-01-01T02:00:00.000Z",
          id: selfReplacingToken,
          replacedBy: selfReplacingToken,
          rotatedAt,
          tokenHash: Buffer.alloc(32, 23),
        }),
        "23514",
      );
      await database.transaction(async (tx) => {
        const replacement = randomUUID();
        await tx.query(
          `UPDATE auth_refresh_tokens
           SET rotated_at = $2, grace_expires_at = $3, replaced_by = $4
           WHERE id = $1`,
          [firstToken, rotatedAt, "2030-01-01T02:00:00.000Z", replacement],
        );
        await tx.query(
          `INSERT INTO auth_refresh_tokens
             (id, family_id, token_hash, token_hash_key_version, created_at, expires_at, generation)
           VALUES ($1, $2, $3, 1, $4, $5, 2)`,
          [
            replacement,
            firstFamily,
            Buffer.alloc(32, 22),
            "2030-01-01T01:00:00.000Z",
            "2030-01-03T00:00:00.000Z",
          ],
        );
      });
      const rows = await database.query<{ generation: number; replaced_by: string | null }>(
        `SELECT generation, replaced_by FROM auth_refresh_tokens
         WHERE family_id = $1 ORDER BY generation`,
        [firstFamily],
      );
      expect(rows.rows).toHaveLength(2);
      expect(rows.rows[0]?.replaced_by).toBeTruthy();
      expect(rows.rows[1]).toMatchObject({ generation: 2, replaced_by: null });
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);

  it("leaves current seed and PIN authentication behavior unchanged", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-schema-v11-auth-"));
    let database: DatabaseService | undefined;
    try {
      database = pgliteDatabase(dataDir);
      await database.onModuleInit();
      const identity = new IdentityService(database);
      await identity.onModuleInit();
      await expect(identity.authenticate("staff.pub", "2468")).resolves.toMatchObject({
        displayName: "Staff Barrels Pub",
      });
      const counts = await database.query<{ families: string | number; tokens: string | number }>(
        `SELECT (SELECT count(*) FROM auth_session_families) AS families,
                (SELECT count(*) FROM auth_refresh_tokens) AS tokens`,
      );
      expect(Number(counts.rows[0]?.families)).toBe(0);
      expect(Number(counts.rows[0]?.tokens)).toBe(0);
    } finally {
      await close(database);
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 60_000);
});

describe.skipIf(!postgresTestTarget.allowed)("PostgreSQL v11 migration proof", () => {
  it("serializes concurrent startup and applies RLS/revokes without policies", async () => {
    const created = await createPostgresTestDatabase("bh103_v11_concurrent");
    let setup: DatabaseService | undefined;
    let first: DatabaseService | undefined;
    let second: DatabaseService | undefined;
    try {
      setup = postgresDatabase(created.connectionString);
      await initializeAtV10(setup);
      await setup.onApplicationShutdown();
      setup = undefined;

      first = postgresDatabase(created.connectionString);
      second = postgresDatabase(created.connectionString);
      await Promise.all([first.onModuleInit(), second.onModuleInit()]);
      const ledger = await first.query<{ version: number }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      expect(ledger.rows.map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      const marker = await first.query<{ count: string | number }>(
        "SELECT count(*) AS count FROM schema_migrations WHERE version = 11",
      );
      expect(Number(marker.rows[0]?.count)).toBe(1);
      const security = await first.query<{
        policy_count: string | number;
        relforcerowsecurity: boolean;
        relname: string;
        relrowsecurity: boolean;
        unsafe_acl_count: string | number;
      }>(
        `SELECT table_record.relname,
                table_record.relrowsecurity,
                table_record.relforcerowsecurity,
                (SELECT count(*) FROM pg_policy WHERE polrelid = table_record.oid) AS policy_count,
                (
                  SELECT count(*)
                  FROM aclexplode(COALESCE(table_record.relacl, acldefault('r', table_record.relowner))) acl
                  LEFT JOIN pg_roles role_record ON role_record.oid = acl.grantee
                  WHERE acl.grantee = 0::oid
                     OR role_record.rolname IN ('anon', 'authenticated')
                ) AS unsafe_acl_count
         FROM pg_class table_record
         JOIN pg_namespace namespace_record ON namespace_record.oid = table_record.relnamespace
         WHERE namespace_record.nspname = 'public'
           AND table_record.relname IN ('auth_session_families', 'auth_refresh_tokens')
         ORDER BY table_record.relname`,
      );
      expect(security.rows).toHaveLength(2);
      for (const table of security.rows) {
        expect(table.relrowsecurity, table.relname).toBe(true);
        expect(table.relforcerowsecurity, table.relname).toBe(false);
        expect(Number(table.policy_count), table.relname).toBe(0);
        expect(Number(table.unsafe_acl_count), table.relname).toBe(0);
      }
    } finally {
      await closeAndDropPostgresTestDatabase(created, [setup, first, second]);
    }
  }, 120_000);

  it("rejects a marker-present unvalidated constraint", async () => {
    const created = await createPostgresTestDatabase("bh103_v11_unvalidated");
    let database: DatabaseService | undefined;
    try {
      database = postgresDatabase(created.connectionString);
      await database.onModuleInit();
      await database.query(
        `ALTER TABLE auth_refresh_tokens
           DROP CONSTRAINT auth_refresh_tokens_hash_length_check`,
      );
      await database.query(
        `ALTER TABLE auth_refresh_tokens
           ADD CONSTRAINT auth_refresh_tokens_hash_length_check
           CHECK (octet_length(token_hash) = 32) NOT VALID`,
      );
      const validation = await database.query<{ convalidated: boolean }>(
        `SELECT convalidated
         FROM pg_constraint
         WHERE conname = 'auth_refresh_tokens_hash_length_check'`,
      );
      expect(validation.rows).toEqual([{ convalidated: false }]);
      await database.onApplicationShutdown();
      database = postgresDatabase(created.connectionString);
      await expect(database.onModuleInit()).rejects.toThrow(
        "Schema migration v11 invariant verification failed",
      );
    } finally {
      await closeAndDropPostgresTestDatabase(created, [database]);
    }
  }, 120_000);
});
