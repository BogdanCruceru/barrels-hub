"use strict";
const { createRequire } = require("node:module");
const api = createRequire(require("node:path").resolve(__dirname, "../../apps/api/package.json"));
const { randomUUID, randomBytes, scryptSync } = require("node:crypto");
async function main() {
  const { Pool } = api("pg");
  const db = new Pool({
    user: "postgres",
    password: process.env.BH_LAB_PG,
    host: "127.0.0.1",
    port: 59114,
    database: process.argv.includes("--baseline-a") ? "release_a_compat_test" : "release_b_test",
  });
  try {
    const marker = (
      await db.query("SELECT current_setting('bh103.disposable_cluster',true) marker")
    ).rows[0];
    if (marker.marker !== "on" || !/^\d{4}$/.test(process.env.BH_LAB_PIN))
      throw Error("LAB_TARGET");
    for (const [code, role] of [
      ["lab-staff", "STAFF"],
      ["lab-exec", "EXECUTIVE_MANAGER"],
      ["lab-dept", "DEPARTMENT_MANAGER"],
    ]) {
      const salt = randomBytes(16).toString("hex"),
        digest = scryptSync(process.env.BH_LAB_PIN, salt, 64).toString("hex");
      await db.query(
        `INSERT INTO users(id,employee_code,display_name,active,roles,location_ids,secret_hash,created_at,updated_at)
        SELECT $1,$2,$2,true,$3::jsonb,'[]'::jsonb,$4,now(),now() WHERE NOT EXISTS(SELECT FROM users WHERE employee_code=$2)`,
        [randomUUID(), code, JSON.stringify([role]), salt + ":" + digest],
      );
    }
    if (!process.argv.includes("--baseline-a")) {
      await db.query(
        "INSERT INTO locations(id,code,name) VALUES($1,'RELEASE_B_LAB','Locație de laborator') ON CONFLICT(code) DO NOTHING",
        [randomUUID()],
      );
      await db.query(
        "UPDATE users u SET location_ids=jsonb_build_array(l.id) FROM locations l WHERE u.employee_code='lab-dept' AND l.code='RELEASE_B_LAB' AND u.location_ids='[]'::jsonb",
      );
    }
  } finally {
    await db.end();
  }
}
main().catch(() => {
  console.error("LAB_SEED_FAILED");
  process.exitCode = 1;
});
