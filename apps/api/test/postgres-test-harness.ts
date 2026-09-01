import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const POSTGRES_IDENTIFIER_MAX_BYTES = 63;
const GENERATED_DATABASE_SEPARATOR = "_test_";
const GENERATED_DATABASE_RANDOM_HEX_LENGTH = 32;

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
    if (!/^bh103_[a-z0-9_]+$/u.test(options.prefixRoot)) {
      throw new Error("postgres_test_prefix_invalid");
    }
    this.#allowRemote = options.allowRemote;
    this.#prefixRoot = options.prefixRoot;
    this.#sourceConnectionString = options.sourceConnectionString;
    this.target = classifyPostgresTestTarget(options.sourceConnectionString, options.allowRemote);
  }

  createDatabaseName(prefix: string, sourceName: string): string {
    this.#assertPrefix(prefix);
    const databaseName = `${prefix}${GENERATED_DATABASE_SEPARATOR}${randomUUID().replaceAll("-", "")}`;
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
    const generatedNameBytes = Buffer.byteLength(
      `${prefix}${GENERATED_DATABASE_SEPARATOR}${"0".repeat(GENERATED_DATABASE_RANDOM_HEX_LENGTH)}`,
      "utf8",
    );
    if (
      !prefix.startsWith(`${this.#prefixRoot}_`) ||
      !/^bh103_[a-z0-9_]+$/u.test(prefix) ||
      generatedNameBytes > POSTGRES_IDENTIFIER_MAX_BYTES
    ) {
      throw new Error("postgres_test_prefix_invalid");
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
