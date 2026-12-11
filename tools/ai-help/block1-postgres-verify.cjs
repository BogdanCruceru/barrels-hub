// Synthetic-only extension of the published LEGACY v24 checkpoint and verification.
"use strict";
const assert = require("node:assert/strict");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { promisify } = require("node:util");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join, resolve } = require("node:path");
const root = resolve(__dirname, "../..");
const api = createRequire(join(root, "apps/api/package.json"));
const { Client, Pool } = api("pg");
const { ConfigService } = api("@nestjs/config");
const { DatabaseService } = api("./dist/database/database.service.js");
const { applySchemaMigrationV24, verifySchemaMigrationV24 } = api("./dist/database/schema-v24.js");
const { verifySchemaMigrationV23 } = api("./dist/database/schema-v23.js");
const { HelpBudget } = api("./dist/ai-help/help-budget.js");
const { PushDeliveryRepository } = api("./dist/push/push-delivery.repository.js");
const { configuredHelpProfile } = api("./dist/ai-help/help-provider.js");
const { operationalReservation } = api("./dist/ai-help/operational-limits.js");

const finalPair = process.argv[2] === "--verify-final-pair";
const baselineRecovery = "03ec6955771d2a341ddc5b6f105bff07f15c7fc1";
const container = process.env.BH103_BLOCK1_PG_CONTAINER;
const sourceName = "barrels_ai_block1_source";
const restoreName = "barrels_ai_block1_restored";
const bootstrap = "barrels_ai_block1_test";
const expectedUser = "aih_v26_lab";
const migrationRole = "aih_block1_migration";
const runtimeRole = "aih_block1_runtime";
const operatorRole = "aih_block1_operator";
const instance = "block1-devtest-synthetic-only";
const rootUrl = new URL(process.env.BH103_BLOCK1_PG_URL || "postgres://localhost");
const password = () => randomBytes(36).toString("base64url");
const runtimePassword = password();
const operatorPassword = password();
const profile = configuredHelpProfile({});

function connection(database, login, secret) {
  const url = new URL(rootUrl);
  url.pathname = "/" + database;
  if (login) { url.username = login; url.password = secret; }
  return url.toString();
}
function pg(database, login, secret) {
  return new Client({ connectionString: connection(database, login, secret), connectionTimeoutMillis: 2500 });
}
const binding = database => ({ database, instance });
function budget(pool, target) {
  return new HelpBudget({
    query: (sql, params) => pool.query(sql, params),
    async transaction(work) {
      const conn = await pool.connect();
      try {
        await conn.query("BEGIN");
        const result = await work({ query: (sql, params) => conn.query(sql, params) });
        await conn.query("COMMIT");
        return result;
      } catch (error) {
        await conn.query("ROLLBACK");
        throw error;
      } finally { conn.release(); }
    },
  }, 3, target);
}
function command(args, input) {
  const result = spawnSync("docker", args, { input, encoding: "utf8", timeout: 90_000, windowsHide: true });
  assert.ifError(result.error);
  return result;
}
function migrate(db) {
  return command(["exec", "-i", container, "psql", "-X", "-U", expectedUser, "-d", db,
    "-v", "target_db=" + db, "-v", "instance_binding=" + instance, "-v", "migration_role=" + migrationRole,
    "-v", "runtime_role=" + runtimeRole, "-v", "operator_role=" + operatorRole],
  readFileSync(join(root, "apps/api/src/ai-help/hosted-schema-v1.sql")));
}
async function scalar(client, sql, args) {
  return Object.values((await client.query(sql, args)).rows[0])[0];
}
function verifyLocalContainer() {
  assert.match(container || "", /^[a-f0-9]{64}$/);
  assert.equal(rootUrl.protocol, "postgres:");
  assert.equal(rootUrl.hostname, "127.0.0.1");
  assert.equal(rootUrl.port, "55325");
  assert.equal(rootUrl.username, expectedUser);
  assert.equal(rootUrl.pathname, "/" + bootstrap);
  assert.equal(rootUrl.search, "");
  const identity = command(["inspect", "--format",
    '{{.Name}}|{{index .Config.Labels "barrels.report-track-ai.integration"}}|{{.HostConfig.AutoRemove}}|{{(index (index .HostConfig.PortBindings "5432/tcp") 0).HostIp}}',
    container]);
  assert.equal(identity.status, 0);
  assert.equal(identity.stdout.trim(), "/report-track-ai-block1-recovery|block1-recovery|true|127.0.0.1");
}
function approvedRecovery(scratch) {
  const fromGit = file => execFileSync("git", ["show", baselineRecovery + ":tools/recovery-v23/" + file], { cwd: root });
  const manifest = JSON.parse(fromGit("LEGACY-V24-QUALIFIED-SHA256.json"));
  for (const name of ["checkpoint.cjs", "catalog.cjs", "photo-storage.cjs", "structure.sql"]) {
    const bytes = fromGit(name);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest.assets.find(asset => asset.name === name).gitLfSha256);
    writeFileSync(join(scratch, name), bytes, { flag: "wx" });
  }
  return { ...require(join(scratch, "checkpoint.cjs")),
    aiStructure: readFileSync(join(scratch, "structure.sql"), "utf8").replace("'public','auth','storage'", "'ai_help'") };
}

const linuxJwtSecret = password();
const linuxActor = { userId: randomUUID(), displayName: "Operator sintetic Block 1", locationIds: [], roles: ["STAFF"] };
const linuxEnvId = randomUUID();
const linuxToken = new (api("@nestjs/jwt").JwtService)({ secret: linuxJwtSecret }).sign(linuxActor, { expiresIn: "10m" });

function containerConnection(database, login, secret) {
  const url = new URL(connection(database, login, secret));
  url.port = "5432";
  return url.toString();
}
function verifyLinuxStartup(database, scenario, change = {}, image = "candidate", expectedGeneration = false) {
  const env = {
    ...process.env, NODE_ENV: "production", DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify",
    DATABASE_URL: containerConnection(database), PORT: "3013", JWT_SECRET: linuxJwtSecret, BLOCK1_SYNTHETIC_TOKEN: linuxToken,
    AI_HELP_HOSTED_DEVTEST: "true", RAILWAY_ENVIRONMENT_ID: linuxEnvId, AI_HELP_HOSTED_ENVIRONMENT_ID: linuxEnvId,
    AI_HELP_HOSTED_DATABASE: database, AI_HELP_HOSTED_INSTANCE: instance,
    AI_HELP_LEDGER_DATABASE_URL: containerConnection(database, runtimeRole, runtimePassword),
    AI_HELP_OPENAI_API_KEY: ["sk", "proj", password()].join("-"),
    AI_HELP_OPENAI_PROJECT: "proj_block1_synthetic", AI_HELP_OPENAI_ORGANIZATION: "org-block1-synthetic", ...change,
  };
  const names = ["NODE_ENV","DATA_STORE","API_SCHEMA_POLICY","DATABASE_URL","PORT","JWT_SECRET","BLOCK1_SYNTHETIC_TOKEN",
    "AI_HELP_HOSTED_DEVTEST","RAILWAY_ENVIRONMENT_ID","AI_HELP_HOSTED_ENVIRONMENT_ID","AI_HELP_HOSTED_DATABASE",
    "AI_HELP_HOSTED_INSTANCE","AI_HELP_LEDGER_DATABASE_URL","AI_HELP_OPENAI_API_KEY","AI_HELP_OPENAI_PROJECT","AI_HELP_OPENAI_ORGANIZATION"];
  const app = spawnSync("docker", ["run", "--rm", "--detach", "--pull=never", "--network", "container:" + container,
    "--name", "report-track-ai-block1-linux-probe", "--label", "barrels.report-track-ai.integration=block1-linux-startup",
    ...names.filter(name => env[name] !== undefined).flatMap(name => ["--env", name]),
    (finalPair ? "barrels-ai-final-api:" : "barrels-ai-block1-api:") + image],
    { env, encoding: "utf8", timeout: 10000, windowsHide: true });
  assert.ifError(app.error);
  assert.equal(app.status, 0, "Start local API " + scenario);
  const id = app.stdout.trim();
  assert.match(id, /^[a-f0-9]{64}$/);
  try {
    const probe = command(["exec", id, "node", "-e", `
      const root = "http://127.0.0.1:3013/api/v1";
      const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
      (async () => {
        for(let i=0;i<36;i++){
          try {
            const ready = await fetch(root + "/health/ready", {signal: AbortSignal.timeout(1000)});
            if (ready.status !== 200) { await wait(250); continue; }
            const status=await ready.json();
            const catalog=await fetch(root+"/help/catalog?operational=1&proof=1&screen=home",{
              headers:{Authorization:"Bearer " + process.env.BLOCK1_SYNTHETIC_TOKEN}, signal:AbortSignal.timeout(5000)
            });
            const info=await catalog.json();
            console.log(JSON.stringify({ready:ready.status,v24:status.protocols?.attachmentDocuments==="pdf-v24",
              catalog:catalog.status,generationEnabled:info.generationEnabled,
              guides:Array.isArray(info.guides)&&info.guides.length>0,proof:info.revalidation===true}));
            return;
          } catch { await wait(250); }
        }
        process.exitCode=1;
      })();
    `]);
    assert.equal(probe.status, 0, "Linux API readiness " + scenario);
    const result = JSON.parse(probe.stdout);
    assert.deepEqual({ ...result, proof: undefined }, {
      ready: 200, v24: true, catalog: 200, generationEnabled: expectedGeneration, guides: true, proof: undefined,
    }, scenario);
    if (expectedGeneration || finalPair) assert.equal(result.proof, true);
    console.log(JSON.stringify({ linuxStartup: scenario, image, ...result, providerCalls: 0 }));
  } finally { assert.equal(command(["stop", "--time", "2", id]).status, 0); }
}

async function application(database, policy) {
  const db = new DatabaseService(new ConfigService({
    DATA_STORE: "postgres", DATABASE_URL: connection(database), API_SCHEMA_POLICY: policy,
  }));
  try { await db.onModuleInit(); return db; }
  catch (error) { await db.onApplicationShutdown(); throw error; }
}
async function provideEmptyStorageFixture(client) {
  await client.query(`
    CREATE SCHEMA vault;
    CREATE TABLE vault.secrets (id uuid PRIMARY KEY);
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL,
      file_size_limit bigint NOT NULL, type text NOT NULL, versioning_status text NOT NULL);
    INSERT INTO storage.buckets VALUES ('barrels-hub-attachments','barrels-hub-attachments',false,10485760,'STANDARD','DISABLED');
    CREATE TABLE storage.objects (bucket_id text, name text, version text, metadata jsonb, is_delete_marker boolean,
      is_versioned boolean, archived_at timestamptz);
    CREATE TABLE storage.s3_multipart_uploads (id text PRIMARY KEY);
    CREATE TABLE storage.s3_multipart_uploads_parts (id text PRIMARY KEY);
    CREATE TABLE storage.buckets_analytics (id text PRIMARY KEY);
    CREATE TABLE storage.buckets_vectors (id text PRIMARY KEY);
    CREATE TABLE storage.vector_indexes (id text PRIMARY KEY);
  `);
}
async function capture(client, recovery) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const applicationState = await recovery.snapshotLegacyV24(client, {
      verifyV23: verifySchemaMigrationV23, verifyV24: verifySchemaMigrationV24,
    });
    const aiStructure = (await client.query(recovery.aiStructure)).rows;
    assert.ok(aiStructure.some(row => row.k === "constraints"));
    assert.ok(aiStructure.some(row => row.k === "routine_access"));
    return { applicationState, aiStructure };
  } finally { await client.query("ROLLBACK"); }
}
async function denied(client, sql, values) {
  await assert.rejects(client.query(sql, values), { code: "42501" });
}


async function concurrentReservations(requestId, userId) {
  const env = {
    ...process.env, BH103_BLOCK1_WORKER_URL: connection(sourceName, runtimeRole, runtimePassword),
    BH103_BLOCK1_WORKER_REQUEST: requestId, BH103_BLOCK1_WORKER_USER: userId,
  };
  const exec = promisify(execFile);
  return Promise.all(Array.from({ length: 2 }, async () => {
    const processResult = await exec(process.execPath, [__filename, "--reserve-worker"], { env, windowsHide: true, timeout: 10000 });
    const parsed = JSON.parse(processResult.stdout);
    assert.ok(["duplicate","reserved"].includes(parsed.result));
    assert.ok(Number.isInteger(parsed.pid) && parsed.pid !== process.pid);
    return parsed;
  }));
}
async function runWorker() {
  verifyLocalContainer();
  const url = new URL(process.env.BH103_BLOCK1_WORKER_URL || "postgres://localhost");
  const requestId = process.env.BH103_BLOCK1_WORKER_REQUEST;
  const userId = process.env.BH103_BLOCK1_WORKER_USER;
  assert.equal(url.host, rootUrl.host);
  assert.equal(url.pathname, "/" + sourceName);
  assert.equal(url.username, runtimeRole);
  assert.equal(url.search, "");
  const valid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value || "");
  assert.ok(valid(requestId) && valid(userId));
  const pool = new Pool({ connectionString: url.toString(), connectionTimeoutMillis: 2500 });
  try {
    assert.equal(await scalar(pool, "SELECT current_setting('bh103.disposable_cluster',true)"), "on");
    const journal = budget(pool, binding(sourceName));
    const result = await journal.reserve(userId, requestId, profile, true);
    const claimed = result === "reserved" && await journal.claimOperationalStep(requestId, profile, "route_count");
    console.log(JSON.stringify({ result, claimed, pid: process.pid }));
  } finally { await pool.end(); }
}

async function verifyRuntime(source, operator, runtime, recovery, destination) {
  let first = new Pool({ connectionString: connection(sourceName, runtimeRole, runtimePassword) });
  const second = new Pool({ connectionString: connection(sourceName, runtimeRole, runtimePassword) });
  try {
    const left = budget(first, binding(sourceName));
    const right = budget(second, binding(sourceName));
    const reservedOnly = randomUUID(), claimedOnly = randomUUID(), ambiguous = randomUUID(), cancelled = randomUUID();
    const ambiguousUser = randomUUID(), parallelRequest = randomUUID();
    assert.equal(await left.enabled(profile), false);
    await denied(runtime, "UPDATE ai_help.control SET enabled=true");
    await denied(runtime, "DELETE FROM ai_help.phase3_attempts");
    await denied(runtime, "SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic01')", [cancelled]);
    await denied(operator, "UPDATE ai_help.control SET cap_nanos=1000");
    await denied(operator, "SELECT ai_help.lock_control()");
    await denied(operator, "DELETE FROM ai_help.reconciliation");
    for (const role of ["anon","authenticated","service_role"]) {
      assert.equal(await scalar(source, "SELECT has_schema_privilege($1,'ai_help','USAGE')", [role]), false);
      assert.equal(await scalar(source, "SELECT has_function_privilege($1,'ai_help.lock_control()','EXECUTE')", [role]), false);
    }
    await operator.query("UPDATE ai_help.control SET enabled=true");
    assert.equal(await left.enabled(profile), true);
    assert.equal(await budget(second, { ...binding(sourceName), instance: "different-synthetic-binding" }).enabled(profile), false);
    const wrongRole = new Pool({ connectionString: connection(sourceName) });
    try { assert.equal(await budget(wrongRole, binding(sourceName)).enabled(profile), false); }
    finally { await wrongRole.end(); }
    const actor = randomUUID();
    assert.deepEqual((await Promise.all([left.reserve(actor,reservedOnly,profile,true), right.reserve(actor,reservedOnly,profile,true)])).sort(),
      ["duplicate","reserved"]);
    const workers = await concurrentReservations(parallelRequest, randomUUID());
    assert.deepEqual(workers.map(worker => worker.result).sort(), ["duplicate","reserved"]);
    assert.equal(new Set(workers.map(worker => worker.pid)).size, 2);
    assert.equal(workers.filter(worker => worker.claimed).length, 1);
    assert.equal(await left.reserve(randomUUID(), claimedOnly, profile, true), "reserved");
    assert.deepEqual((await Promise.all([left.claimOperationalStep(claimedOnly,profile,"route_count"),
      right.claimOperationalStep(claimedOnly,profile,"route_count")])).sort(), [false,true]);
    assert.equal(await left.reserve(randomUUID(), cancelled, profile, true), "reserved");
    assert.equal(await left.claimOperationalStep(cancelled, profile, "route_count"), true);
    assert.equal(await left.beginDispatch(cancelled, profile, "route_count"), true);
    await left.recordOperationalStep(cancelled, "route_count", { http: 200, elapsedMs: 42, countedInput: 200 });
    assert.equal(await left.claimOperationalStep(cancelled, profile, "route"), true);
    assert.equal(await left.beginDispatch(cancelled, profile, "route"), true);
    await operator.query("UPDATE ai_help.control SET enabled=false");
    assert.equal(await left.enabled(profile), false);
    assert.equal(await left.beginDispatch(claimedOnly, profile, "route_count"), false);
    await left.cancelUndispatched(cancelled, "route", "disabled");
    await left.settleOperational(cancelled, "disabled", 45);
    assert.deepEqual((await operator.query("SELECT state,charged_nanos,steps->1->>'dispatch' AS dispatch FROM ai_help.phase3_attempts WHERE request_id=$1",
      [cancelled])).rows[0], { state: "settled", charged_nanos: "1000000", dispatch: "not_sent" });
    assert.equal(await scalar(operator,"SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic01')",[reservedOnly]), "0");
    assert.equal(await scalar(operator,"SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic02')",[claimedOnly]), "0");
    assert.equal(await scalar(operator,"SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic04')",[parallelRequest]), "0");
    await operator.query("UPDATE ai_help.control SET enabled=true");
    assert.equal(await left.reserve(ambiguousUser, ambiguous, profile, true), "reserved");
    assert.equal(await left.claimOperationalStep(ambiguous, profile, "route_count"), true);
    assert.equal(await left.beginDispatch(ambiguous, profile, "route_count"), true);
    await first.end();
    first = new Pool({ connectionString: connection(sourceName, runtimeRole, runtimePassword) });
    const restarted = budget(first, binding(sourceName));
    assert.equal(await restarted.reserve(ambiguousUser, randomUUID(), profile, true), "busy");
    assert.equal(await restarted.reserve(ambiguousUser, ambiguous, profile, true), "duplicate");
    assert.equal(await restarted.claimOperationalStep(ambiguous, profile, "route_count"), false);
    await restarted.settleOperational(ambiguous, "timeout", 15000, true);
    assert.equal(await scalar(operator,"SELECT state FROM ai_help.phase3_attempts WHERE request_id=$1",[ambiguous]), "unknown");
    await operator.query("UPDATE ai_help.control SET enabled=false");
    await assert.rejects(operator.query("SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic03')",[ambiguous]),
      { message: "Insufficient evidence for this dispatch state" });
    await source.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos) VALUES($1,$2,'settled','gpt-6.2-sol','high',$3,$3)",
      [randomUUID(),randomUUID(),4_868_000_000]);
    await operator.query("UPDATE ai_help.control SET enabled=true");
    assert.equal(await restarted.reserve(randomUUID(), randomUUID(), profile, true), "budget");
    await operator.query("UPDATE ai_help.control SET enabled=false");
    assert.equal(await scalar(operator, "SELECT reserved_nanos FROM ai_help.phase3_attempts WHERE state='unknown'"), String(operationalReservation));

    const before = await capture(source, recovery);
    const archive = "/tmp/block1-ai-ledger.dump";
    const dump = command(["exec", container, "pg_dump", "--format=custom", "--file=" + archive, "-U", expectedUser, "-d", sourceName]);
    assert.equal(dump.status, 0, "Isolated checkpoint");
    const restore = command(["exec", container, "pg_restore", "--single-transaction", "--exit-on-error", "-U", expectedUser, "-d", restoreName, archive]);
    assert.equal(restore.status, 0, "Isolated restore");
    const after = await capture(destination, recovery);
    const parity = recovery.compare(before.applicationState, after.applicationState);
    assert.deepEqual(before.aiStructure, after.aiStructure);
    assert.equal(parity.applicationTables, 28);
    assert.equal(before.applicationState.datasets.filter(row => row.dataset.startsWith("ai_help.")).length, 5);
    assert.deepEqual((await destination.query("SELECT enabled, runtime_role FROM ai_help.control")).rows[0],
      { enabled: false, runtime_role: runtimeRole });
    assert.equal(await scalar(destination, "SELECT reserved_nanos FROM ai_help.phase3_attempts WHERE state='unknown'"), String(operationalReservation));
    assert.equal(await scalar(destination, "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='ai_help'"), migrationRole);
    const restoredOperator = pg(restoreName, operatorRole, operatorPassword);
    await restoredOperator.connect();
    try {
      assert.equal(await scalar(restoredOperator,"SELECT ai_help.reconcile_attempt($1,'provider_reconciled','req_SYNTHETIC_001',25000)",[ambiguous]), "25000");
      assert.deepEqual((await restoredOperator.query("SELECT operator,evidence_kind,charged_nanos FROM ai_help.reconciliation WHERE request_id=$1",
        [ambiguous])).rows[0], { operator: operatorRole, evidence_kind: "provider_reconciled", charged_nanos: "25000" });
      await assert.rejects(restoredOperator.query("SELECT ai_help.reconcile_attempt($1,'provider_reconciled','req_SYNTHETIC_001',25000)",[ambiguous]),
        { message: "Attempt is already reconciled" });
    } finally { await restoredOperator.end(); }
    console.log(JSON.stringify({ checkpoint: "PASS", restore: "PASS", postgres: "17.6", applicationTables: parity.applicationTables,
      datasets: parity.datasets, aiDatasets: 5, aiStructureCategories: before.aiStructure.length, unknownRestored: 1,
      generationEnabled: false, maximumReservedNanos: operationalReservation, concurrentProcesses: 2, duplicateClaims: 0, providerCalls: 0 }));
  } finally { await Promise.all([first.end(), second.end()]); }
}


async function verifyFinalPair(source, runtime, operator) {
  const local = new Pool({ connectionString: connection(sourceName, runtimeRole, runtimePassword) });
  const historical = randomUUID(), known = randomUUID(), uncertain = randomUUID();
  await source.query(`INSERT INTO ai_help.attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos)
    VALUES($1,$2,'settled','gpt-6.2-sol','high',65960000,1500000)`, [historical, randomUUID()]);
  await operator.query("UPDATE ai_help.control SET enabled=true");
  try {
    const ledger = budget(local, binding(sourceName));
    const knownUser = randomUUID(), uncertainUser = randomUUID();
    for (const [id, user] of [[known, knownUser], [uncertain, uncertainUser]]) {
      assert.equal(await ledger.reserve(user, id, profile, true), "reserved");
      assert.equal(await ledger.claimOperationalStep(id, profile, "route_count"), true);
      assert.equal(await ledger.admitDispatch(id, user, profile, "route_count", async () => true), "admitted");
    }
    await ledger.recordOperationalStep(known, "route_count", { http:200, elapsedMs:1, countedInput:300 });
    await ledger.settleOperational(known, "disabled", 2);
    await ledger.settleOperational(uncertain, "timeout", 2, true);
  } finally {
    await operator.query("UPDATE ai_help.control SET enabled=false");
    await local.end();
  }
  const state = async () => ({
    application: (await source.query("SELECT version FROM public.schema_migrations ORDER BY version")).rows,
    origin: await scalar(source, "SELECT origin FROM public.schema_initialization"),
    revision: await scalar(runtime, "SELECT version FROM ai_help.schema_revision"),
    history: (await runtime.query("SELECT * FROM ai_help.attempts ORDER BY request_id")).rows,
    current: (await runtime.query("SELECT * FROM ai_help.phase3_attempts ORDER BY request_id")).rows,
    enabled: await scalar(operator, "SELECT enabled FROM ai_help.control"),
  });
  const before = await state();
  assert.equal(before.origin, "LEGACY");
  assert.deepEqual(before.application.map(item => item.version), Array.from({length:24}, (_, index) => index+1));
  assert.equal(before.revision, 1);
  assert.equal(before.history.length, 1);
  assert.deepEqual(before.current.map(row => row.state).sort(), ["settled", "unknown"]);
  assert.equal(before.enabled, false);
  verifyLinuxStartup(sourceName, "final-candidate-off");
  verifyLinuxStartup(sourceName, "qualified-fallback-off", {}, "fallback");
  verifyLinuxStartup(sourceName, "final-candidate-reopen-off");
  assert.deepEqual(await state(), before);
  console.log(JSON.stringify({ pairHistory: "unchanged", legacyVersion: 24, aiRevision: 1, historicalRows: 1,
    phase3Rows: 2, unknownReservedNanos: Number(before.current.find(row => row.state === "unknown").reserved_nanos),
    generationEnabled: false, providerCalls: 0 }));
}

async function main() {
  verifyLocalContainer();
  const scratch = mkdtempSync(join(root, "node_modules/.cache", "block1-recovery-"));
  const admin = pg(bootstrap), source = pg(sourceName), destination = pg(restoreName);
  const clients = [admin];
  let step = "preflight";
  try {
    await admin.connect();
    assert.deepEqual((await admin.query("SELECT current_database() AS database, current_user AS owner, current_setting('bh103.disposable_cluster',true) AS marked, current_setting('server_version_num') AS version")).rows[0],
      { database: bootstrap, owner: expectedUser, marked: "on", version: "170006" });
    step = "roles";
    await admin.query(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE ROLE ${migrationRole} NOLOGIN;
      CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${runtimePassword}' NOSUPERUSER NOBYPASSRLS NOINHERIT;
      CREATE ROLE ${operatorRole} LOGIN PASSWORD '${operatorPassword}' NOSUPERUSER NOBYPASSRLS NOINHERIT;
    `);
    await admin.query("CREATE DATABASE " + sourceName);
    if (!finalPair) await admin.query("CREATE DATABASE " + restoreName);
    await source.connect();
    clients.push(source);
    if (!finalPair) { await destination.connect(); clients.push(destination); }
    await source.query("GRANT CREATE ON DATABASE " + sourceName + " TO " + migrationRole);
    if (!finalPair) await destination.query("GRANT CREATE ON DATABASE " + restoreName + " TO " + migrationRole);
    step = "v23";
    const seeded = await application(sourceName, "apply");
    try {
      assert.notEqual(migrate(sourceName).status, 0, "Migration refused LEGACY v23");
      await seeded.transaction(tx => applySchemaMigrationV24({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true));
    } finally { await seeded.onApplicationShutdown(); }
    step = "v24-without-ai";
    const original = await application(sourceName, "verify");
    try {
      assert.equal(await original.readiness(), true);
      assert.equal(await scalar(source, "SELECT to_regnamespace('ai_help') IS NULL"), true);
      await new PushDeliveryRepository(original).ensureCutoverMarker();
      await source.query("INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at) VALUES($1,$2,'block1-lab-only','unusable-lab-hash',true,$3::jsonb,'[]'::jsonb,now(),now())",
        [linuxActor.userId, linuxActor.displayName, JSON.stringify(linuxActor.roles)]);
    } finally { await original.onApplicationShutdown(); }
    const checkLinux = process.env.BH103_BLOCK1_RUN_IMAGES === "true";
    if (checkLinux && !finalPair) { step = "linux-no-ledger"; verifyLinuxStartup(sourceName, "schema-absent"); }
    step = "migration";
    await source.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + migrationRole + " GRANT SELECT ON TABLES TO anon");
    assert.notEqual(migrate(sourceName).status, 0, "Migration refused unexpected default grants");
    assert.equal(await scalar(source, "SELECT to_regnamespace('ai_help') IS NULL"), true);
    await source.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + migrationRole + " REVOKE SELECT ON TABLES FROM anon");
    const installed = migrate(sourceName);
    if (installed.status !== 0) throw Object.assign(new Error("Local psql migration"), { diagnostic: installed.stderr.trim() });
    assert.equal(await scalar(source, "SELECT count(*)::int FROM public.schema_migrations"), 24);
    if (!finalPair) await provideEmptyStorageFixture(source);
    step = "acl-and-ledger";
    const runtime = pg(sourceName,runtimeRole,runtimePassword), operator = pg(sourceName,operatorRole,operatorPassword);
    await runtime.connect(); clients.push(runtime);
    await operator.connect(); clients.push(operator);
    if (finalPair) { await verifyFinalPair(source, runtime, operator); return; }
    await verifyRuntime(source,operator,runtime,approvedRecovery(scratch),destination);
    if (checkLinux) {
      step = "linux-rollback";
      const before = await scalar(destination, "SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY request_id)::text) FROM ai_help.phase3_attempts a");
      verifyLinuxStartup(restoreName, "ledger-off");
      verifyLinuxStartup(restoreName, "key-absent", { AI_HELP_OPENAI_API_KEY: undefined });
      verifyLinuxStartup(restoreName, "environment-mismatch", { RAILWAY_ENVIRONMENT_ID: randomUUID() });
      verifyLinuxStartup(restoreName, "fallback", { AI_HELP_HOSTED_DEVTEST: "false" }, "fallback");
      verifyLinuxStartup(restoreName, "candidate-restart");
      assert.equal(await scalar(destination, "SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY request_id)::text) FROM ai_help.phase3_attempts a"), before);
      await destination.query("UPDATE ai_help.control SET enabled=true");
      try { verifyLinuxStartup(restoreName, "eligible-catalog-only", {}, "candidate", true); }
      finally { await destination.query("UPDATE ai_help.control SET enabled=false"); }
    }
    step = "v24-after-restore";
    const restored = await application(restoreName,"verify");
    try { assert.equal(await restored.readiness(), true); }
    finally { await restored.onApplicationShutdown(); }
  } catch (error) {
    // All values here are from disposable synthetic fixtures. Server diagnostics stay local.
    console.error("BLOCK1_RECOVERY_STAGE", step, error.code || error.name,
      error.diagnostic || error.message?.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED]"));
    process.exitCode = 1;
  } finally {
    await Promise.all(clients.map(client => client.end()));
    for (const artifact of ["checkpoint.cjs", "catalog.cjs", "photo-storage.cjs", "structure.sql"]) {
      try { unlinkSync(join(scratch, artifact)); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    rmdirSync(scratch);
  }
}
void (process.argv[2] === "--reserve-worker" ? runWorker() : main()).catch(() => {
  console.error("BLOCK1_RECOVERY_PREFLIGHT");
  process.exitCode = 1;
});
