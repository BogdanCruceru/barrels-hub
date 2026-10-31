import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const POSTGRES_IDENTIFIER_MAX_BYTES = 63;
const GENERATED_DATABASE_SEPARATOR = "_test_";
const GENERATED_DATABASE_RANDOM_HEX_LENGTH = 32;
const GENERATED_DATABASE_PREFIX_MAX_BYTES = POSTGRES_IDENTIFIER_MAX_BYTES
  - GENERATED_DATABASE_SEPARATOR.length - GENERATED_DATABASE_RANDOM_HEX_LENGTH;

export type PostgresTestTargetReason =
  | "allowed_local"
  | "allowed_remote_test"
  | "connection_parameters_not_allowed"
  | "invalid_url"
  | "missing_url"
  | "remote_opt_in_required"
  | "source_not_test_only";

export interface PostgresTestTarget {
  allowed: boolean;
  reason: PostgresTestTargetReason;
}

export interface CreatedPostgresTestDatabase {
  connectionString: string;
  databaseName: string;
}

export interface PostgresTestDatabaseHandle {
  onApplicationShutdown(): Promise<void>;
}

export function classifyPostgresTestTarget(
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
  if (url.search !== "" || url.hash !== "") {
    return { allowed: false, reason: "connection_parameters_not_allowed" };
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
  if (!hasTestMarker || hasProductionMarker) {
    return { allowed: false, reason: "source_not_test_only" };
  }

  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]";
  if (isLoopback) return { allowed: true, reason: "allowed_local" };
  if (!allowRemote) return { allowed: false, reason: "remote_opt_in_required" };
  return { allowed: true, reason: "allowed_remote_test" };
}

function sourceDatabaseName(connectionString: string): string {
  try {
    return decodeURIComponent(new URL(connectionString).pathname.replace(/^\//u, ""));
  } catch {
    throw new Error("postgres_test_target_invalid");
  }
}

function databaseUrl(adminConnectionString: string, databaseName: string): string {
  const url = new URL(adminConnectionString);
  if (url.search !== "" || url.hash !== "") {
    throw new Error("postgres_test_target_invalid");
  }
  url.pathname = `/${databaseName}`;
  return url.toString();
}

export class PostgresTestHarness {
  readonly target: PostgresTestTarget;
  readonly #allowRemote: boolean;
  readonly #createdDatabaseNames = new Set<string>();
  readonly #prefixRoot: string;
  readonly #sourceConnectionString: string | undefined;

  constructor(options: {
    allowRemote: boolean;
    prefixRoot: string;
    sourceConnectionString: string | undefined;
  }) {
    if (!/^bh103_[a-z0-9_]+$/u.test(options.prefixRoot)
      || Buffer.byteLength(options.prefixRoot, "utf8") > GENERATED_DATABASE_PREFIX_MAX_BYTES - 2) {
      throw new Error("postgres_test_prefix_invalid");
    }
    this.#allowRemote = options.allowRemote;
    this.#prefixRoot = options.prefixRoot;
    this.#sourceConnectionString = options.sourceConnectionString;
    this.target = classifyPostgresTestTarget(options.sourceConnectionString, options.allowRemote);
  }

  createDatabaseName(prefix: string, sourceName: string): string {
    this.#assertPrefix(prefix);
    // Prefixes are ASCII-only; truncate the descriptive part, never the UUID entropy.
    const boundedPrefix = prefix.slice(0, GENERATED_DATABASE_PREFIX_MAX_BYTES);
    const databaseName = `${boundedPrefix}${GENERATED_DATABASE_SEPARATOR}${randomUUID().replaceAll("-", "")}`;
    if (
      databaseName === sourceName ||
      Buffer.byteLength(databaseName, "utf8") > POSTGRES_IDENTIFIER_MAX_BYTES ||
      !this.#isGeneratedName(databaseName)
    ) {
      throw new Error("postgres_test_generated_name_invalid");
    }
    return databaseName;
  }

  async createDatabase(prefix: string): Promise<CreatedPostgresTestDatabase> {
    const adminConnectionString = this.#requireConnectionString();
    const databaseName = this.createDatabaseName(prefix, sourceDatabaseName(adminConnectionString));
    const admin = new Pool({ connectionString: adminConnectionString });
    let failed = false;
    let databaseCreated = false;
    try {
      await admin.query(`CREATE DATABASE "${databaseName}"`);
      databaseCreated = true;
    } catch {
      failed = true;
    } finally {
      try {
        await admin.end();
      } catch {
        failed = true;
      }
    }
    if (databaseCreated) this.#createdDatabaseNames.add(databaseName);
    if (failed) {
      if (databaseCreated) await this.#dropDatabase(databaseName).catch(() => undefined);
      throw new Error("postgres_test_database_creation_failed");
    }
    return {
      connectionString: databaseUrl(adminConnectionString, databaseName),
      databaseName,
    };
  }

  async closeAndDrop(
    created: CreatedPostgresTestDatabase,
    databases: Array<PostgresTestDatabaseHandle | undefined>,
  ): Promise<void> {
    if (sourceDatabaseName(created.connectionString) !== created.databaseName) {
      throw new Error("postgres_test_cleanup_target_invalid");
    }
    const shutdowns = await Promise.allSettled(
      databases.map((database) => database?.onApplicationShutdown()),
    );
    await this.#dropDatabase(created.databaseName);
    if (shutdowns.some((shutdown) => shutdown.status === "rejected")) {
      throw new Error("postgres_test_database_shutdown_failed");
    }
  }

  #assertPrefix(prefix: string): void {
    if (
      !prefix.startsWith(`${this.#prefixRoot}_`) ||
      prefix.length <= this.#prefixRoot.length + 1 ||
      !/^bh103_[a-z0-9_]+$/u.test(prefix)
    ) {
      throw new Error("postgres_test_prefix_invalid");
    }
  }

  async ensureDisposableClusterRoles(): Promise<void> {
    const connectionString = this.#requireConnectionString();
    if (classifyPostgresTestTarget(connectionString, false).reason !== "allowed_local") {
      throw new Error("postgres_test_disposable_cluster_required");
    }
    // Advisory locks are database-local, but roles are cluster-wide. Every caller
    // must use the same maintenance DB, regardless of its supplied test root DB.
    // postgres exists in our disposable PostgreSQL containers. If it is absent
    // or inaccessible, fail; never fall back to a per-root lock namespace.
    const pool = new Pool({ connectionString: databaseUrl(connectionString, "postgres") });
    try {
      const client = await pool.connect();
      try {
        // Roles are cluster-wide. A test-named child DB alone is NOT sufficient.
        // Start the dedicated container with: postgres -c bh103.disposable_cluster=on
        const marker = await client.query<{ disposable: string | null }>(
          "SELECT current_setting('bh103.disposable_cluster', true) AS disposable",
        );
        if (marker.rows[0]?.disposable !== "on") {
          throw new Error("postgres_test_disposable_cluster_required");
        }
        await client.query("BEGIN");
        try {
          // This lock and CREATE ROLE both run in the canonical postgres DB.
          await client.query("SELECT pg_advisory_xact_lock(103, 1600)");
          await client.query(`DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
              CREATE ROLE anon NOLOGIN;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
              CREATE ROLE authenticated NOLOGIN;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
              CREATE ROLE service_role NOLOGIN;
            END IF;
          END $$`);
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
    }
  }

  #isGeneratedName(databaseName: string): boolean {
    const prefix = `${this.#prefixRoot}_`;
    if (!databaseName.startsWith(prefix)) return false;
    const suffix = databaseName.slice(prefix.length);
    return /^[a-z0-9_]+_test_[a-f0-9]{32}$/u.test(suffix);
  }

  #requireConnectionString(): string {
    const target = classifyPostgresTestTarget(this.#sourceConnectionString, this.#allowRemote);
    if (!target.allowed || !this.#sourceConnectionString) {
      throw new Error("postgres_test_target_required");
    }
    return this.#sourceConnectionString;
  }

  async #dropDatabase(databaseName: string): Promise<void> {
    if (!this.#isGeneratedName(databaseName) || !this.#createdDatabaseNames.has(databaseName)) {
      throw new Error("postgres_test_cleanup_target_invalid");
    }
    const admin = new Pool({ connectionString: this.#requireConnectionString() });
    let dropped = false;
    try {
      await admin.query(
        `SELECT pg_terminate_backend(pid)
         FROM pg_stat_activity
         WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [databaseName],
      );
      await admin.query(`DROP DATABASE "${databaseName}"`);
      dropped = true;
    } catch {
      throw new Error("postgres_test_database_cleanup_failed");
    } finally {
      await admin.end().catch(() => undefined);
      if (dropped) this.#createdDatabaseNames.delete(databaseName);
    }
  }
}
