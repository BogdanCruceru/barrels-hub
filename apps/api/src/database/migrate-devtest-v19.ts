import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { classifySchema } from "./database-initialization";
import type { SchemaExecutor } from "./schema-contract";
import { applySchemaMigrationV19 } from "./schema-v19";
import { applySchemaMigrationV20 } from "./schema-v20";
import { applySchemaMigrationV21 } from "./schema-v21";
import { validateCommercialTarget } from "./migrate-commercial-v20";
import { caSha256, expectedDatabaseOwner, assertApprovedProductionCa, assertLegacyMigrationEnvironment } from "./migration-connection";
import { verifyProductionV22Operator } from "./target-v22-migration";
import { applySchemaMigrationV22 } from "./schema-v22";

import { applySchemaMigrationV23 } from "./schema-v23";
const migrations = { 19: applySchemaMigrationV19, 20: applySchemaMigrationV20, 21: applySchemaMigrationV21, 22: applySchemaMigrationV22, 23: applySchemaMigrationV23 };

export class DevTestMigrationError extends Error {
  constructor(readonly code: string) { super(code); }
}
const fail = (code: string): never => { throw new DevTestMigrationError(code); };

const developmentTestBinding = Object.freeze({
  scope: "devtest",
  railwayProject: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941",
  railwayEnvironment: "d1e67287-4880-47c7-aae5-f98f48141298",
  railwayService: "c1bb2912-88df-49d1-9d47-d8de2338050c",
  databaseProject: "ogjorcenpvkrknjvarve",
  sessionPooler: "aws-1-eu-west-1.pooler.supabase.com",
  targetError: "DEVELOPMENT_TEST_TARGET_REQUIRED",
});
const clientProductionV21Binding = Object.freeze({
  scope: "client",
  railwayProject: "a8c01a79-56d9-4e44-a50b-b9f5d406b381",
  railwayEnvironment: "864f7470-3b98-467a-9f60-e0042c87df99",
  railwayService: "c0e77764-8416-4994-8c87-d42384cc60f8",
  databaseProject: "hvpvodjhmmqklrgshwsw",
  sessionPooler: "aws-0-eu-central-1.pooler.supabase.com",
  targetError: "CLIENT_PRODUCTION_TARGET_REQUIRED",
});
type PinnedMigrationBinding = typeof developmentTestBinding | typeof clientProductionV21Binding;

/** Validate before reading a CA or constructing any PostgreSQL connection. No URL override. */
function validatePinnedMigration(args: string[], env: NodeJS.ProcessEnv, target: keyof typeof migrations, binding: PinnedMigrationBinding) {
  if (args.length !== 4 || args[0] !== `--execute-${binding.scope}-v${target}` ||
      args[1] !== "--writers-excluded" || args[2] !== "--ca-file" || !args[3] || args[3].startsWith("--"))
    fail("EXPLICIT_AUTHORIZATION_REQUIRED");
  if (env.RAILWAY_PROJECT_ID !== binding.railwayProject ||
      env.RAILWAY_ENVIRONMENT_ID !== binding.railwayEnvironment ||
      env.RAILWAY_SERVICE_ID !== binding.railwayService ||
      env.API_RELEASE_MODE !== "maintenance" || env.DATA_STORE !== "postgres") fail(binding.targetError);
  if (env.API_SCHEMA_POLICY !== "apply") fail("EXPLICIT_MIGRATION_POLICY_REQUIRED");
  let url: URL;
  try { url = new URL(env.DATABASE_URL ?? ""); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  let user: string;
  try { user = decodeURIComponent(url.username); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  const direct = url.hostname === `db.${binding.databaseProject}.supabase.co` && user === "postgres";
  const session = url.hostname === binding.sessionPooler && user === `postgres.${binding.databaseProject}`;
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !(direct || session) ||
      (url.port !== "" && url.port !== "5432") || url.pathname !== "/postgres" || url.hash || !url.password)
    fail("DATABASE_BINDING_REJECTED");
  // Reject host/user/SSL overrides and client-certificate paths; pin CA + hostname verification below.
  for (const [key, value] of url.searchParams) {
    if (key !== "sslmode" || !["require", "verify-full"].includes(value)) fail("DATABASE_PARAMETERS_REJECTED");
  }
  url.search = "";
  return { connectionString: url.toString(), caFile: args[3]! };
}

export function validateDevTestMigration(args: string[], env: NodeJS.ProcessEnv, target: keyof typeof migrations = 19) {
  return validatePinnedMigration(args, env, target, developmentTestBinding);
}

/** Separate, fixed Client Production v20 -> v21 boundary. Never a generic target override. */
export function validateClientV21Migration(args: string[], env: NodeJS.ProcessEnv) {
  return validatePinnedMigration(args, env, 21, clientProductionV21Binding);
}

/** Existing v19 DDL only: no historical migrations, initializer, seeds, AppModule or workers. */
export async function migrateLegacyV18ToV19(
  db: SchemaExecutor,
  expectedDatabase = "postgres",
  signal?: AbortSignal,
): Promise<void> {
  return migrateLegacyDevTestSchema(db, 19, expectedDatabase, signal);
}

/** Shared one-shot transaction; historical CLI keeps its exact v18 -> v19 boundary. */
export async function migrateLegacyDevTestSchema(
  db: SchemaExecutor,
  target: keyof typeof migrations,
  expectedDatabase = "postgres",
  signal?: AbortSignal,
  scope: "devtest" | "client" | "commercial" = "devtest",
  approvedDatabaseOwner?: string,
): Promise<void> {
  let began = false, committing = false;
  try {
    signal?.throwIfAborted();
    await db.exec("BEGIN"); began = true;
    await db.exec("SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='10s'");
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v${target}'))`);
    const identity = (await db.query<{ name: string; version: number }>(
      "SELECT current_database() AS name, current_setting('server_version_num')::int AS version",
    )).rows[0];
    if (identity?.name !== expectedDatabase || identity.version < 170000 || identity.version >= 180000)
      fail("RUNTIME_DATABASE_REJECTED");
    const state = await classifySchema(db, "postgres");
    if (state.origin !== "LEGACY" || state.version !== target - 1) fail(`LEGACY_V${target - 1}_REQUIRED`);
    signal?.throwIfAborted();
    if (target === 22 && scope !== "devtest") await verifyProductionV22Operator(db, approvedDatabaseOwner);
    await migrations[target](db, true);
    signal?.throwIfAborted();
    const after = await classifySchema(db, "postgres");
    if (after.origin !== "LEGACY" || after.version !== target) fail(`V${target}_VERIFICATION_FAILED`);
    signal?.throwIfAborted();
    committing = true;
    await db.exec("COMMIT");
  } catch (error) {
    // Once COMMIT was sent, a lost acknowledgement cannot be called a rollback or retried automatically.
    if (committing) fail("COMMIT_OUTCOME_UNKNOWN");
    if (!began) fail("TRANSACTION_NOT_STARTED");
    if (began) {
      try { await db.exec("ROLLBACK"); }
      catch { fail("CONNECTION_LOST_STATE_CHECK_REQUIRED"); }
    }
    if (error instanceof DevTestMigrationError) throw error;
    if (signal?.aborted) fail("INTERRUPTED_ROLLED_BACK");
    fail("MIGRATION_FAILED_ROLLED_BACK");
  }
}

/** Container/operator entrypoint. Secrets remain in the existing process environment, never in output. */
export async function runDevTestMigration(args: string[], env: NodeJS.ProcessEnv, target: keyof typeof migrations = 19): Promise<void> {
  return runValidatedMigration(validateDevTestMigration(args, env, target), target, "devtest");
}

export async function runClientV21Migration(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return runValidatedMigration(validateClientV21Migration(args, env), 21, "client");
}

export async function runCommercialV21Migration(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return runValidatedMigration(validateCommercialTarget(args, env, 21), 21, "commercial");
}

export function validateCommercialV22Migration(args: string[], env: NodeJS.ProcessEnv) {
  assertLegacyMigrationEnvironment(env);
  return { ...validateCommercialTarget(args, env, 22), databaseOwner: expectedDatabaseOwner(env) };
}

export async function runCommercialV22Migration(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return runValidatedMigration(validateCommercialV22Migration(args, env), 22, "commercial");
}

async function runValidatedMigration(binding: ReturnType<typeof validatePinnedMigration> & { databaseOwner?: string }, target: keyof typeof migrations, scope: "devtest" | "client" | "commercial"): Promise<void> {
  let ca: Buffer;
  try { ca = readFileSync(binding.caFile); } catch { return fail("APPROVED_CA_REQUIRED"); }
  if (createHash("sha256").update(ca).digest("hex") !== caSha256) fail("APPROVED_CA_REQUIRED");
  if (target === 22 && scope !== "devtest") assertApprovedProductionCa(ca);
  const client = new Client({ connectionString: binding.connectionString,
    ssl: { ca: ca.toString("utf8"), rejectUnauthorized: true },
    application_name: `barrels-${scope}-v${target}-migration`, connectionTimeoutMillis: 10_000 });
  const controller = new AbortController();
  let connected = false, finished = false, interrupted = false;
  // Never let a pg asynchronous error print a URL or an unhandled stack.
  const disconnect = () => { if (!finished) { controller.abort(); void client.end().catch(() => {}); } };
  const interrupt = () => { interrupted = true; disconnect(); };
  client.on("error", disconnect);
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  try {
    await client.connect(); connected = true;
    await migrateLegacyDevTestSchema({ query: (sql, values) => client.query(sql, values ? [...values] : undefined),
      exec: async sql => { await client.query(sql); } }, target, "postgres", controller.signal, scope, binding.databaseOwner);
    finished = true;
  } catch (error) {
    if (error instanceof DevTestMigrationError) throw error;
    fail(interrupted ? "INTERRUPTED_STATE_CHECK_REQUIRED" : connected ? "MIGRATION_STATE_CHECK_REQUIRED" : "CONNECTION_FAILED");
  } finally {
    finished = true;
    process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt);
    await client.end().catch(() => {});
  }
}

if (require.main === module) {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log("node dist/database/migrate-devtest-v19.js --execute-devtest-v19 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runDevTestMigration(process.argv.slice(2), process.env).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 19, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
