import { createHash, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { classifySchema } from "./database-initialization";
import type { SchemaExecutor } from "./schema-contract";
import { applySchemaMigrationV19 } from "./schema-v19";
import { applySchemaMigrationV20 } from "./schema-v20";

export class CommercialMigrationError extends Error {
  constructor(readonly code: string) { super(code); }
}
const fail = (code: string): never => { throw new CommercialMigrationError(code); };

/** This validates all operator and target gates before opening a connection. */
export function validateCommercialTarget(args: string[], env: NodeJS.ProcessEnv, version: 20 | 21 | 22 | 23 = 20) {
  if (args.length !== 4 || args[0] !== `--execute-commercial-v${version}` ||
      args[1] !== "--writers-excluded" || args[2] !== "--ca-file" || !args[3] || args[3].startsWith("--") ||
      env.COMMERCIAL_MIGRATION_APPROVED !== ({20: "v18-to-v20", 21: "v20-to-v21", 22: "v21-to-v22", 23: "v22-to-v23"}[version])) fail("EXPLICIT_APPROVAL_REQUIRED");
  if (env.RAILWAY_PROJECT_ID !== "e46cb947-e96d-4fbe-8812-cefb98b64425" ||
      env.RAILWAY_ENVIRONMENT_ID !== "05f0f479-ad4a-4594-a747-465f008784bb" ||
      env.RAILWAY_SERVICE_ID !== "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d" ||
      env.API_RELEASE_MODE !== "maintenance" || env.DATA_STORE !== "postgres") fail("COMMERCIAL_TARGET_REQUIRED");
  if (["NODE_TLS_REJECT_UNAUTHORIZED", "PGSSLMODE", "PGSSLROOTCERT", "PGOPTIONS"].some(key => env[key] !== undefined))
    fail("UNEXPECTED_CONNECTION_OVERRIDE");
  if (version === 20 && !/^[a-f0-9]{64}$/.test(env.COMMERCIAL_CA_SHA256 ?? "")) fail("VERIFIED_CA_FINGERPRINT_REQUIRED");
  if (version >= 21 && (env.API_SCHEMA_POLICY !== "apply" || env.DATABASE_TLS_MODE !== "verify-full"))
    fail("VERIFIED_TLS_AND_MIGRATION_POLICY_REQUIRED");
  let url: URL;
  try { url = new URL(env.DATABASE_URL ?? ""); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  let user: string;
  try { user = decodeURIComponent(url.username); } catch { return fail("DATABASE_BINDING_REJECTED"); }
  const pooler = url.hostname === "aws-0-eu-central-1.pooler.supabase.com" && user === "postgres.iejwixsxkesqyfrwscdr";
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !pooler ||
      (url.port !== "" && url.port !== "5432") || url.pathname !== "/postgres" ||
      url.hash || url.search || !url.password) fail("DATABASE_BINDING_REJECTED");
  return { connectionString: url.toString(), caFile: args[3]!, caSha256: env.COMMERCIAL_CA_SHA256! };
}

export function validateCommercialCa(bytes: Buffer, expectedSha256: string, now = Date.now()): string {
  if (!/^[a-f0-9]{64}$/.test(expectedSha256) || createHash("sha256").update(bytes).digest("hex") !== expectedSha256)
    return fail("CA_FINGERPRINT_MISMATCH");
  let certificate: X509Certificate;
  try { certificate = new X509Certificate(bytes); } catch { return fail("CA_INVALID"); }
  if (!certificate.ca || Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) < now)
    return fail("CA_INVALID");
  return bytes.toString("utf8");
}

/** Shared migration primitives on an explicitly supplied connection; no HTTP server, seeds or workers. */
export async function migrateCommercialSchema(db: SchemaExecutor, expectedDatabase: string, signal?: AbortSignal): Promise<void> {
  let began = false, committing = false;
  try {
    signal?.throwIfAborted();
    await db.exec("BEGIN"); began = true;
    await db.exec("SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='10s'");
    await db.query("SELECT pg_advisory_xact_lock(hashtext('barrels-hub-commercial-v18-v20'))");
    const identity = (await db.query<{name: string; version: number}>(
      "SELECT current_database() AS name, current_setting('server_version_num')::int AS version",
    )).rows[0];
    if (identity?.name !== expectedDatabase || identity.version < 170000 || identity.version >= 180000)
      fail("RUNTIME_DATABASE_REJECTED");
    const before = await classifySchema(db, "postgres");
    if (before.origin !== "LEGACY" || before.version !== 18) fail("LEGACY_V18_REQUIRED");
    signal?.throwIfAborted();
    await applySchemaMigrationV19(db, true);
    const v19 = await classifySchema(db, "postgres");
    if (v19.origin !== "LEGACY" || v19.version !== 19) fail("V19_VERIFICATION_FAILED");
    signal?.throwIfAborted();
    await applySchemaMigrationV20(db, true);
    const after = await classifySchema(db, "postgres");
    if (after.origin !== "LEGACY" || after.version !== 20) fail("V20_VERIFICATION_FAILED");
    signal?.throwIfAborted();
    committing = true;
    await db.exec("COMMIT");
  } catch (error) {
    if (committing) fail("COMMIT_OUTCOME_UNKNOWN");
    if (!began) fail("TRANSACTION_NOT_STARTED");
    try { await db.exec("ROLLBACK"); } catch { fail("CONNECTION_LOST_STATE_CHECK_REQUIRED"); }
    if (error instanceof CommercialMigrationError) throw error;
    if (signal?.aborted) fail("INTERRUPTED_ROLLED_BACK");
    fail("MIGRATION_FAILED_ROLLED_BACK");
  }
}

export async function runCommercialMigration(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  const binding = validateCommercialTarget(args, env);
  let bytes: Buffer;
  try { bytes = readFileSync(binding.caFile); } catch { return fail("CA_READ_FAILED"); }
  const ca = validateCommercialCa(bytes, binding.caSha256);
  const client = new Client({ connectionString: binding.connectionString,
    ssl: { ca, rejectUnauthorized: true }, application_name: "report-track-commercial-v20-migration", connectionTimeoutMillis: 10_000 });
  const controller = new AbortController();
  let connected = false, finished = false, interrupted = false;
  const disconnect = () => { if (!finished) { controller.abort(); void client.end().catch(() => {}); } };
  const interrupt = () => { interrupted = true; disconnect(); };
  client.on("error", disconnect);
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  try {
    await client.connect(); connected = true;
    await migrateCommercialSchema({ query: (sql, values) => client.query(sql, values ? [...values] : undefined),
      exec: async sql => { await client.query(sql); } }, "postgres", controller.signal);
    finished = true;
  } catch (error) {
    if (error instanceof CommercialMigrationError) throw error;
    fail(interrupted ? "INTERRUPTED_STATE_CHECK_REQUIRED" : connected ? "MIGRATION_STATE_CHECK_REQUIRED" : "CONNECTION_FAILED");
  } finally {
    finished = true;
    process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt);
    await client.end().catch(() => {});
  }
}

if (require.main === module) {
  void runCommercialMigration(process.argv.slice(2), process.env).then(() => {
    console.log(JSON.stringify({ result: "PASS", schema: 20, http: false, workers: false }));
  }).catch(error => {
    console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof CommercialMigrationError ? error.code : "MIGRATION_FAILED" }));
    process.exitCode = 1;
  });
}
