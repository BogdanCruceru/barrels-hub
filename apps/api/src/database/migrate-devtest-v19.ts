import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { classifySchema } from "./database-initialization";
import type { SchemaExecutor } from "./schema-contract";
import { applySchemaMigrationV19 } from "./schema-v19";
import { applySchemaMigrationV20 } from "./schema-v20";
import { applySchemaMigrationV21 } from "./schema-v21";
import { applySchemaMigrationV22 } from "./schema-v22";

import { applySchemaMigrationV23 } from "./schema-v23";
const migrations = { 19: applySchemaMigrationV19, 20: applySchemaMigrationV20, 21: applySchemaMigrationV21, 22: applySchemaMigrationV22, 23: applySchemaMigrationV23 };

export class DevTestMigrationError extends Error {
  constructor(readonly code: string) { super(code); }
}
const fail = (code: string): never => { throw new DevTestMigrationError(code); };
const project = "ogjorcenpvkrknjvarve";
const caSha256 = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";

/** Validate before reading a CA or constructing any PostgreSQL connection. No URL override. */
export function validateDevTestMigration(args: string[], env: NodeJS.ProcessEnv, target: keyof typeof migrations = 19) {
  if (args.length !== 4 || args[0] !== `--execute-devtest-v${target}` ||
      args[1] !== "--writers-excluded" || args[2] !== "--ca-file" || !args[3] || args[3].startsWith("--"))
    fail("EXPLICIT_AUTHORIZATION_REQUIRED");
  if (env.RAILWAY_PROJECT_ID !== "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941" ||
      env.RAILWAY_ENVIRONMENT_ID !== "d1e67287-4880-47c7-aae5-f98f48141298" ||
      env.RAILWAY_SERVICE_ID !== "c1bb2912-88df-49d1-9d47-d8de2338050c" ||
      env.API_RELEASE_MODE !== "maintenance" || env.DATA_STORE !== "postgres") fail("DEVELOPMENT_TEST_TARGET_REQUIRED");
  if (env.API_SCHEMA_POLICY !== "apply") fail("EXPLICIT_MIGRATION_POLICY_REQUIRED");
  let url: URL;
  try { url = new URL(env.DATABASE_URL ?? ""); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  let user: string;
  try { user = decodeURIComponent(url.username); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  const direct = url.hostname === `db.${project}.supabase.co` && user === "postgres";
  const session = url.hostname === "aws-1-eu-west-1.pooler.supabase.com" && user === `postgres.${project}`;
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
  const binding = validateDevTestMigration(args, env, target);
  let ca: Buffer;
  try { ca = readFileSync(binding.caFile); } catch { return fail("APPROVED_CA_REQUIRED"); }
  if (createHash("sha256").update(ca).digest("hex") !== caSha256) fail("APPROVED_CA_REQUIRED");
  const client = new Client({ connectionString: binding.connectionString,
    ssl: { ca: ca.toString("utf8"), rejectUnauthorized: true },
    application_name: `barrels-devtest-v${target}-migration`, connectionTimeoutMillis: 10_000 });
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
      exec: async sql => { await client.query(sql); } }, target, "postgres", controller.signal);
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
