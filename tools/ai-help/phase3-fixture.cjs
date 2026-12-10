"use strict";

const { randomBytes, scryptSync } = require("node:crypto");
const { createRequire } = require("node:module");
const { existsSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "../..");
const api = createRequire(join(root, "apps/api/package.json"));
const baseTime = "2026-12-09T22:00:00.000Z";
const id = (kind, number) => "a1f00300-0000-4000-8000-" + (kind * 10_000 + number).toString().padStart(12, "0");
const north = id(1, 1), south = id(1, 2), isolated = id(1, 3);
const ops = id(2, 1), tech = id(2, 2);
const locations = [[north, "P3_NORD", "Nord"], [south, "P3_SUD", "Sud"], [isolated, "P3_IZOLAT", "Izolat"]];
const divisions = [[ops, "P3_OPS", "OPS"], [tech, "P3_TECH", "TECH"]];
const mappings = [[north, ops], [north, tech], [south, ops], [south, tech], [isolated, ops]];
const users = [
  ["exns", "Executive Nord și Sud", "EXECUTIVE_MANAGER", [north, south]],
  ["ex0", "Executive fără locații", "EXECUTIVE_MANAGER", []],
  ["ln", "Manager Nord", "LOCATION_MANAGER", [north]],
  ["dno", "Manager OPS Nord", "DIVISION_MANAGER", [north, south]],
  ["a", "A", "STAFF", [north]], ["b", "B", "STAFF", [south]],
  ["c", "C", "STAFF", [north]], ["x", "X", "STAFF", [isolated]],
].map(([key, displayName, role, locationIds], index) => ({
  key, displayName, role, locationIds, userId: id(3, index + 1), username: "ai-p3-" + key,
}));
const lookup = new Map(users.map(user => [user.key, user]));
const userId = key => lookup.get(key).userId;
const local = (day, month = "12", time = "09:00") => new Date("2026-" + month + "-" + String(day).padStart(2, "0") + "T" + time + ":00+02:00").toISOString();
const taskSpecs = [
  [1, north, ops, "a", "ASSIGNED", local(2), local(9), null, 1],
  [2, north, ops, "a", "BLOCKED", local(3), local(8), null, 12],
  [3, north, tech, "c", "IN_PROGRESS", local(4), baseTime, null, 4],
  [4, south, ops, "b", "RESOLVED", local(2), local(7), local(5), 10],
  [5, south, tech, "b", "ACKNOWLEDGED", local(7), null, null, 11],
  [6, isolated, ops, "x", "ASSIGNED", local(3), local(8), null, 8],
  [7, north, ops, "a", "RESOLVED", local(2, "11"), local(5, "11"), local(3, "11"), 7],
  [8, north, tech, "c", "ADMIN_CLOSED", local(3, "11"), local(6, "11"), null, 13],
];
const requestSpecs = [
  [1, north, "a", "PROBLEM_REPORT", "ASSIGNED", local(2), 1, "MAINTENANCE"],
  [2, north, "a", "PROBLEM_REPORT", "AWAITING_TRIAGE", local(2), null, "MAINTENANCE"],
  [3, north, "a", "APPROVAL_REQUEST", "SUBMITTED", local(6), null, null],
  [4, north, "a", "PROBLEM_REPORT", "ASSIGNED", local(4), 3, null],
  [5, south, "b", "APPROVAL_REQUEST", "IN_REVIEW", local(8), null, null],
  [6, south, "b", "SUGGESTION", "SUBMITTED", local(4), null, null],
  [7, north, "a", "PROBLEM_REPORT", "CLOSED", local(2, "11"), 7, null],
  [8, isolated, "x", "PROBLEM_REPORT", "ASSIGNED", local(3), 6, null],
  [9, north, "a", "APPROVAL_REQUEST", "REJECTED", local(5), null, null],
  [10, south, "b", "PROBLEM_REPORT", "RESOLVED", local(2), 4, null],
  [11, south, "b", "PROBLEM_REPORT", "ASSIGNED", local(6), 5, null],
  [12, north, "a", "PROBLEM_REPORT", "ASSIGNED", local(3), 2, "SUPPLIES"],
  [13, north, "c", "PROBLEM_REPORT", "CLOSED", local(3, "11"), 8, null],
];

function verifyEnvironment() {
  const url = new URL(process.env.DATABASE_URL);
  if (process.platform !== "win32" || process.env.NODE_ENV !== "development" || process.env.DATA_STORE !== "postgres" ||
      !["postgresql:", "postgres:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      url.port !== "55320" || url.pathname !== "/barrels_ai_help_devtest" || url.search || url.hash ||
      Object.keys(process.env).some(key => /^(RAILWAY_|SUPABASE_|PGOPTIONS$|OPENAI_API_KEY$)/i.test(key)) ||
      [root, join(root, "apps/api"), process.cwd()].some(dir => existsSync(join(dir, ".env")))) {
    throw new Error("PHASE3_LAB_TARGET");
  }
}

async function assertLab(db, pause = false) {
  const result = await db.query("SELECT current_database() db, current_setting('bh103.disposable_cluster', true) marker, current_setting('bh103.ai_help_phase3_cap_nanos', true) cap, inet_server_port() port");
  const config = result.rows[0];
  if (config.db !== "barrels_ai_help_devtest" || config.marker !== "on" || config.cap !== "5000000000" || config.port !== 5432) {
    throw new Error("PHASE3_LAB_MARKER");
  }
  const control = await db.query("SELECT enabled, model, reasoning FROM ai_help.control WHERE singleton" + (pause ? " FOR UPDATE" : ""));
  if (control.rows[0]?.model !== "gpt-6.2-sol" || control.rows[0]?.reasoning !== "high" ||
      pause && control.rows[0].enabled !== false) throw new Error("PHASE3_LAB_CONTROL");
  const allowed = await db.query("SELECT id,employee_code FROM users ORDER BY employee_code");
  if (allowed.rows.some(row => !["aihelp-staff", "aihelp-exec"].includes(row.employee_code) &&
      !users.some(user => user.username === row.employee_code && user.userId === row.id))) throw new Error("PHASE3_LAB_USERS");
  return { enabled: control.rows[0].enabled, users: allowed.rows.length };
}

const secretHash = pin => {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(pin, salt, 64).toString("hex");
};
const stringify = value => JSON.stringify(value);
const requestCode = number => "P3-R" + String(number).padStart(2, "0");
const taskCode = number => "P3-T" + String(number).padStart(2, "0");

async function seed(db, pin) {
  if (!/^\d{4}$/.test(pin ?? "")) throw new Error("PHASE3_SYNTHETIC_PIN");
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
  try {
    await db.query("SET LOCAL lock_timeout='3s'");
    const environment = await assertLab(db, true);
    const existing = (await db.query("SELECT count(*)::int found FROM locations WHERE id=ANY($1::uuid[]) OR left(code,3)='P3_'",
      [locations.map(row => row[0])])).rows[0].found;
    if (existing || environment.users !== 2) throw new Error("PHASE3_FIXTURE_ALREADY_PRESENT");
    for (const [locationId, code, name] of locations) await db.query("INSERT INTO locations(id, code, name, created_at, updated_at) VALUES($1,$2,$3,$4,$4)", [locationId, code, name, baseTime]);
    for (const [divisionId, code, name] of divisions) await db.query("INSERT INTO divisions(id, code, name, created_at, updated_at) VALUES($1,$2,$3,$4,$4)", [divisionId, code, name, baseTime]);
    for (const [index, [location, division]] of mappings.entries()) {
      await db.query("INSERT INTO location_divisions(id,location_id,division_id,active,created_at,updated_at) VALUES($1,$2,$3,true,$4,$4)",
        [id(4, index + 1), location, division, baseTime]);
    }
    for (const user of users) {
      await db.query("INSERT INTO users(id,employee_code,display_name,secret_hash,active,roles,location_ids,created_at,updated_at) VALUES($1,$2,$3,$4,true,$5::jsonb,$6::jsonb,$7,$7)",
        [user.userId, user.username, user.displayName, secretHash(pin), stringify([user.role]), stringify(user.locationIds), baseTime]);
    }
    const memberships = [["dno", south, ops], ["a", north, ops], ["b", south, ops], ["b", south, tech], ["c", north, tech], ["x", isolated, ops]];
    for (const [index, [actor, location, division]] of memberships.entries()) {
      await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id,active,created_at,updated_at) VALUES($1,$2,$3,$4,true,$5,$5)",
        [id(5, index + 1), userId(actor), location, division, baseTime]);
    }
    for (const [index, [actor, location, division]] of [["ln", north, null], ["dno", north, ops]].entries()) {
      await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id,active,created_at,updated_at) VALUES($1,$2,$3,$4,true,$5,$5)",
        [id(6, index + 1), userId(actor), location, division, baseTime]);
    }
    const payload = ([number, locationId, owner, kind, status, createdAt, task, categoryCode]) => ({
      id: id(7, number), code: requestCode(number), locationId, reporterId: userId(owner), kind, status, createdAt,
      updatedAt: createdAt, title: "Cerere sintetică " + number, description: "Descriere sintetică exclusă din pachetul AI",
      ...(task ? { assignedTaskId: id(8, task) } : {}), ...(categoryCode ? { categoryCode } : {}),
      ...(kind === "APPROVAL_REQUEST" ? { requestedDecision: "Decizie sintetică de verificare" } : {}),
    });
    for (const request of requestSpecs.filter(row => row[0] !== 5)) {
      const row = payload(request);
      await db.query("INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,$5)",
        [row.id, row.reporterId, "phase3-" + row.code, stringify(row), row.createdAt]);
    }
    const cycles = new Map();
    for (const [number, location, division, owner, status, created, due, resolved, source] of taskSpecs) {
      const taskId = id(8, number);

      const close = number === 8 ? local(5, "11") : null;
      const task = {
        id: taskId, code: taskCode(number), sourceRequestId: id(7, source), sourceRequestCode: requestCode(source), assigneeId: userId(owner),
        assigneeName: lookup.get(owner).displayName, locationId: location, responsibleDivisionId: division, status, createdAt: created,
        updatedAt: resolved ?? close ?? created, title: "Task sintetic " + number, description: "Marcaj local sintetic, 777.",
        ...(resolved ? { resolvedAt: resolved } : {}), ...(close ? { closedAt: close, closureReason: "Fixture sintetic" } : {}),
        ...(number === 7 ? { verifiedAt: resolved, verifiedById: userId("exns"), managerDecision: "CLOSED" } : {}),
        ...(number === 2 ? { blockedAt: local(4), blockReason: "Blocaj sintetic" } : {}),
        ...(!["ASSIGNED", "ADMIN_CLOSED"].includes(status) ? { acknowledgedAt: created } : {}),
      };
      await db.query("SELECT set_config('barrels.assignment_task',$1,true),set_config('barrels.assignment_actor',$2,true)", [taskId, userId("exns")]);
      const inserted = await db.query("INSERT INTO tasks(id,source_request_id,assignee_id,location_id,payload,created_at,updated_at,due_at,responsible_division_id) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9) RETURNING current_assignment_cycle_id",
        [taskId, task.sourceRequestId, task.assigneeId, location, stringify(task), created, task.updatedAt, due, division]);
      const cycle = inserted.rows[0].current_assignment_cycle_id;
      const dated = await db.query("UPDATE task_assignment_cycles SET assigned_at=$3,observed_at=$3,updated_at=$4 WHERE id=$1 AND task_id=$2 AND provenance='NATIVE' AND ended_at IS NULL",
        [cycle, taskId, created, task.updatedAt]);
      if (dated.rowCount !== 1) throw new Error("PHASE3_FIXTURE_CYCLE");
      cycles.set(number, cycle);
    }
    const linked = payload(requestSpecs.find(row => row[0] === 5));
    linked.sourceTaskId = id(8, 5);
    linked.linkedApprovalWorkflow = "EXECUTIVE_FIRST";
    await db.query("INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at,source_task_id,approval_location_id,approval_authority_type) VALUES($1,$2,$3,$4::jsonb,$5,$5,$6,$7,'EXECUTIVE')",
      [linked.id, linked.reporterId, "phase3-" + linked.code, stringify(linked), linked.createdAt, linked.sourceTaskId, south]);
    const justificationId = id(10, 1);
    await db.query("INSERT INTO task_justification_requests(id,assignment_cycle_id,recipient_user_id,kind,state,created_at,respond_by) VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT','PENDING',$4,$5)",
      [justificationId, cycles.get(1), userId("a"), local(7), local(11)]);
    const justification = { id: justificationId, taskId: id(8, 1), locationId: north, type: "JUSTIFICATION_REQUESTED",
      justificationRequestId: justificationId, assignmentCycleId: cycles.get(1), recipientUserId: userId("a"), requestingManagerId: userId("ln") };
    const block = { id: id(10, 2), taskId: id(8, 2), locationId: north, type: "TASK_BLOCKED",
      readAtByUserId: {}, createdAt: local(4), assigneeId: userId("a"), assigneeName: "A", taskCode: taskCode(2),
      requestCode: requestCode(12), requestId: id(7, 12), title: "Blocaj sintetic", message: "Semnal sintetic de blocaj." };
    for (const [record, createdAt] of [[justification, local(7)], [block, local(4)]]) {
      await db.query("INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at) VALUES($1,$2,$3,$4,$5::jsonb,$6)",
        [record.id, record.taskId, record.locationId, record.type, stringify(record), createdAt]);
    }
    await db.query("COMMIT");
    return { users: users.length, locations: locations.length, divisions: divisions.length, tasks: taskSpecs.length, requests: requestSpecs.length };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  verifyEnvironment();
  if (process.argv[2] !== "seed") throw new Error("PHASE3_FIXTURE_COMMAND");
  const { Client } = api("pg");
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2500 });
  await db.connect();
  try { console.log(JSON.stringify(await seed(db, process.env.AI_HELP_LAB_PIN))); }
  finally { await db.end(); }
}
if (require.main === module) main().catch(error => {
  const info = error.code ?? error.message;
  const constraint = typeof error.constraint === "string" && /^[a-z0-9_]{1,63}$/.test(error.constraint) ? error.constraint : "";
  console.error(typeof info === "string" && /^(?:PHASE3_[A-Z_]+|[0-9A-Z]{5})$/.test(info) ? info : "PHASE3_FIXTURE_FAILED", constraint);
  process.exitCode = 1;
});
module.exports = { assertLab, verifyEnvironment, api, baseTime, id, locations, divisions, users, requestCode, taskCode };
