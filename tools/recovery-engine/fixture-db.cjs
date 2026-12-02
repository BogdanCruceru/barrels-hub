"use strict";

const fs = require("node:fs");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const app = createRequire("/app/apps/api/package.json");

async function main() {
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const { database, version, password } = input;
  assert.ok([22, 23].includes(version) && database === "recovery_s_v" + version && /^[a-f0-9]{48}$/.test(password));
  const { Client } = app("pg");
  const { ConfigService } = app("@nestjs/config");
  const { DatabaseService } = app("./dist/database/database.service.js");
  const url = "postgresql://postgres:" + password + "@source-db:5432/" + database;
  const admin = new Client({ connectionString: url.replace(database, "postgres"), connectionTimeoutMillis: 5000 });
  await admin.connect();
  try {
    const { rows: [proof] } = await admin.query("SELECT current_setting('bh_recovery.isolated', true) AS isolated, current_setting('server_version_num') AS version");
    assert.ok(proof.isolated === "on" && proof.version === "170006");
    // Fixed fixture database names established by the host isolation gate.
    await admin.query('CREATE DATABASE "' + database + '"');
  } finally { await admin.end(); }
  const fixture = new DatabaseService(new ConfigService({
    DATA_STORE: "postgres", DATABASE_URL: url, API_SCHEMA_POLICY: "apply", DEMO_USERS_ENABLED: "false",
    ATTACHMENTS_ENABLED: false, PUSH_ENABLED: false,
  }));
  try {
    // Same setup as the accepted v22 rehearsal, without importing provider data.
    if (version === 22) fixture.runSchemaMigrationV23 = async () => {};
    await fixture.onModuleInit();
    const state = await fixture.schemaState();
    assert.ok(state.origin === "LEGACY" && state.version === version);
    console.log("SYNTHETIC_LEGACY_SCHEMA_READY");
  } finally { await fixture.onApplicationShutdown(); }
}
main().catch(() => { console.error("SYNTHETIC_SCHEMA_FAILED"); process.exitCode = 1; });
