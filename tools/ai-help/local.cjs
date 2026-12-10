"use strict";

// Operator entry point for the disposable, loopback-only Windows DevTest lab.
const { createRequire } = require("node:module");
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { randomUUID, randomBytes, scryptSync } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const root = join(__dirname, "../..");
const api = createRequire(join(root, "apps/api/package.json"));
const apiPort = 4188;
const webPorts = [4189, 4191];
const base = `http://127.0.0.1:${apiPort}/api/v1`;
const cases = [
  ["home", "Cum raportez o problema?", "report-problem"],
  ["home", "Ce pași urmez ca să solicit o aprobare și unde o urmăresc?", "request-approval"],
  ["home", "Cum trimit o informare către colegi?", "send-notice"],
  ["tasks", "Cum preiau un task care mi-a fost atribuit?", "acknowledge-task"],
  ["tasks", "Cum raportez un blocaj la taskul meu?", "block-task"],
  ["tasks", "Cum transmit rezolvarea unui task?", "resolve-task"],
  ["tasks", "Și apoi?", "resolve-task", ["Cum transmit rezolvarea unui task?"]],
  ["requests", "Unde urmaresc cererile trimise?", "open-requests"],
  ["requests", "Cum răspund unei solicitări de clarificare?", "request-clarification"],
  ["reports", "Cum folosesc filtrele din Rapoarte?", "reports-filters"],
];
const secretHash = pin => {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(pin, salt, 64).toString("hex");
};

function assertEnvironment(command) {
  const live = ["enable", "models", "evaluate"].includes(command);
  if ((live && process.platform !== "win32") || process.env.NODE_ENV !== "development" ||
      process.env.DATA_STORE !== "postgres" || !/^\d{4}$/.test(process.env.AI_HELP_LAB_PIN ?? "") ||
      Object.keys(process.env).some(key => /^(RAILWAY_|SUPABASE_|PGOPTIONS$|OPENAI_API_KEY$)/i.test(key))) {
    throw new Error("LAB_ENVIRONMENT");
  }
  const db = new URL(process.env.DATABASE_URL);
  if (!["postgresql:", "postgres:"].includes(db.protocol) || db.hostname !== "127.0.0.1" ||
      db.pathname !== "/barrels_ai_help_devtest" || db.port !== "55320" || db.search || db.hash ||
      [root, join(root, "apps/api"), process.cwd()].some(dir => existsSync(join(dir, ".env")))) {
    throw new Error("LAB_TARGET");
  }
  process.env.DEMO_USERS_ENABLED = "false";
  process.env.ATTACHMENTS_ENABLED = "false";
  process.env.WEB_PUSH_ENABLED = "false";
  process.env.WEB_PUSH_DELIVERY_ENABLED = "false";
  process.env.TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED = "false";
  process.env.API_SCHEMA_POLICY = "verify";
}

async function ensureLab(pool) {
  const marker = await pool.query("SELECT current_setting('bh103.disposable_cluster', true) AS disposable");
  if (marker.rows[0]?.disposable !== "on") throw new Error("LAB_MARKER");
  const tables = await pool.query("SELECT to_regclass('public.users') AS users");
  if (tables.rows[0]?.users) {
    const { users: phaseThreeFixtures } = require("./phase3-fixture.cjs");
    const rows = await pool.query("SELECT id,employee_code FROM public.users");
    if (rows.rows.some(row => !["aihelp-staff", "aihelp-exec"].includes(row.employee_code) &&
        !phaseThreeFixtures.some(user => user.username === row.employee_code && user.userId === row.id))) {
      throw new Error("LAB_USERS");
    }
  }
}

async function setup(pool) {
  const { DatabaseService } = api("./dist/database/database.service.js");
  const { ConfigService } = api("@nestjs/config");
  const { applySchemaMigrationV24 } = api("./dist/database/schema-v24.js");
  const database = new DatabaseService(new ConfigService({ ...process.env, API_SCHEMA_POLICY: "apply" }));
  try {
    await database.onModuleInit();
    if ((await database.schemaState()).version === 23) {
      await database.transaction(tx => applySchemaMigrationV24({
        query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); },
      }, true));
    }
  } finally { await database.onApplicationShutdown(); }
  await pool.query(readFileSync(join(root, "apps/api/src/ai-help/local-schema.sql"), "utf8"));
  await pool.query("INSERT INTO locations (id, code, name) VALUES($1, 'AI_HELP_LAB', 'Atelier sintetic') ON CONFLICT (code) DO NOTHING", [randomUUID()]);
  const location = (await pool.query("SELECT id FROM locations WHERE code = 'AI_HELP_LAB'")).rows[0].id;
  for (const [username, role] of [["aihelp-staff", "STAFF"], ["aihelp-exec", "EXECUTIVE_MANAGER"]]) {
    await pool.query(`INSERT INTO users (id, employee_code, display_name, secret_hash, active, roles, location_ids, created_at, updated_at)
      VALUES ($1, $2, $2, $3, true, $4::jsonb, $5::jsonb, now(), now())
      ON CONFLICT (lower(employee_code)) WHERE employee_code IS NOT NULL DO UPDATE SET secret_hash = excluded.secret_hash`,
    [randomUUID(), username, secretHash(process.env.AI_HELP_LAB_PIN), JSON.stringify([role]), JSON.stringify([location])]);
  }
  console.log("AI_HELP_LAB_READY");
}

async function serve() {
  api("reflect-metadata");
  const { NestFactory } = api("@nestjs/core");
  const { AppModule } = api("./dist/app.module.js");
  const app = await NestFactory.create(AppModule, { logger: ["warn", "error"], abortOnError: false });
  app.setGlobalPrefix("api/v1");
  app.enableCors({ origin: webPorts.map(port => `http://127.0.0.1:${port}`), credentials: true });
  app.enableShutdownHooks();
  await app.listen(apiPort, "127.0.0.1");
  console.log("AI_HELP_LOCAL_API_READY");
}

async function web(path, token, body) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST", redirect: "error", cache: "no-store",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(155_000),
  });
  if (!response.ok) throw new Error("LOCAL_HTTP_" + response.status);
  return response.json();
}

async function evaluate(pool) {
  const { aiHelpCatalogSchema, aiHelpReplySchema } = api("@barrels/contracts");
  const { helpReservation, localPhaseTwoBudget } = api("./dist/ai-help/help-provider.js");
  const hasUnreconciledAttempts = async () => (await pool.query(
    "SELECT 1 FROM ai_help.attempts WHERE state IN ('counting', 'running', 'unknown') LIMIT 1",
  )).rowCount > 0;
  if (await hasUnreconciledAttempts()) {
    console.log(JSON.stringify({ stopReason: "unreconciled_attempt" }));
    await status(pool);
    throw new Error("LAB_UNRECONCILED_ATTEMPT");
  }
  const requestIds = cases.map((_, index) => `b103a1e2-0010-4000-8000-${String(index + 1).padStart(12, "0")}`);
  const settled = await pool.query("SELECT coalesce(sum(coalesce(charged_nanos, reserved_nanos)),0) AS spent FROM ai_help.attempts");
  const already = await pool.query("SELECT request_id FROM ai_help.attempts WHERE request_id = ANY($1::uuid[])", [requestIds]);
  const done = new Set(already.rows.map(row => row.request_id));
  const reserved = Number(settled.rows[0]?.spent) + (cases.length - done.size) * helpReservation;
  if (reserved > localPhaseTwoBudget) throw new Error("SUITE_NOT_WITHIN_BUDGET");
  const login = async username => (await web("/auth/login", undefined, { username, pin: process.env.AI_HELP_LAB_PIN })).accessToken;
  const staff = await login("aihelp-staff");
  const executive = await login("aihelp-exec");
  const results = [];
  let stopReason = null;
  try {
    for (const [index, [screen, question, expectedSource, previousQuestions]] of cases.entries()) {
      const requestId = requestIds[index];
      if (done.has(requestId)) continue;
      const token = screen === "reports" ? executive : staff;
      const catalog = aiHelpCatalogSchema.parse(await web("/help/catalog?screen=" + screen, token));
      if (!catalog.generationEnabled || !catalog.guides.some(guide => guide.id === expectedSource)) throw new Error("SUITE_CATALOG");
      const started = performance.now();
      const answer = aiHelpReplySchema.parse(await web("/help/questions", token, {
        screen, question, requestId, previousQuestions, contextVersion: catalog.contextVersion,
      }));
      results.push({ case: index + 1, status: answer.status, expectedSource,
        sourcePresent: answer.sources.some(source => source.id === expectedSource),
        latencyMs: Math.round(performance.now() - started),
        responseText: answer.text,
      });
      if (await hasUnreconciledAttempts()) {
        stopReason = "unreconciled_attempt";
        break;
      }
      if (["access_changed", "budget", "busy", "unavailable", "disabled", "upstream_auth", "upstream_quota", "timeout"].includes(answer.status)) {
        stopReason = answer.status;
        break;
      }
    }
  } finally {
    console.log(JSON.stringify({ results, remaining: cases.length - done.size - results.length, stopReason }));
    await status(pool);
  }
  if (stopReason) process.exitCode = 1;
}

async function status(pool) {
  const rows = await pool.query(`SELECT request_id, state, model, reasoning, reserved_nanos, charged_nanos,
    counted_input, input_tokens, output_tokens, reasoning_tokens, response_nanos, provider_http, provider_model,
    count_duration_ms, generation_duration_ms, request_reference, duration_ms, outcome
    FROM ai_help.attempts ORDER BY started_at`);
  console.log(JSON.stringify({ attempts: rows.rows }));
}

async function main() {
  const command = process.argv[2];
  assertEnvironment(command);
  const { Pool } = api("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2_000 });
  try {
    await ensureLab(pool);
    switch (command) {
      case "setup": await setup(pool); break;
      case "serve": await serve(); break;
      case "enable":
        if (process.env.AI_HELP_LOCAL_DEVTEST !== "true" || process.env.AI_HELP_PHASE3_LOCAL === "true") throw new Error("LAB_DISABLED");
        await pool.query("UPDATE ai_help.control SET enabled = true WHERE singleton AND model = 'gpt-6.2-sol' AND reasoning = 'high'");
        break;
      case "disable": await pool.query("UPDATE ai_help.control SET enabled = false WHERE singleton"); break;
      case "models": {
        const { WindowsHelpTransport } = api("./dist/ai-help/help-bridge.js");
        const { configuredHelpProfile, localAiHelpEligible } = api("./dist/ai-help/help-provider.js");
        const profile = configuredHelpProfile(process.env);
        if (!profile || !localAiHelpEligible(process.env) || profile.effort !== "high") throw new Error("LAB_DISABLED");
        const result = await new WindowsHelpTransport().models(profile);
        console.log(JSON.stringify({ http: result.http, visible: result.body?.visible === true, model: profile.model }));
        if (result.http !== 200 || result.body?.visible !== true) process.exitCode = 1;
        break;
      }
      case "evaluate":
        if (process.env.AI_HELP_PHASE3_LOCAL === "true") throw new Error("LAB_PHASE2_EVALUATION_ONLY");
        try { await evaluate(pool); }
        finally { await pool.query("UPDATE ai_help.control SET enabled = false WHERE singleton"); }
        break;
      case "status": await status(pool); break;
      default: throw new Error("LAB_COMMAND");
    }
  } finally { await pool.end(); }
}
main().catch(() => { console.error("AI_HELP_LAB_ACTION_FAILED"); process.exitCode = 1; });
