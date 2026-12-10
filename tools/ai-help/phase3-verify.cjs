"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { isAbsolute, join } = require("node:path");
const { api, assertLab, baseTime, id, users, requestCode, taskCode, verifyEnvironment } = require("./phase3-fixture.cjs");

const stage = process.env.AI_HELP_PHASE3_STAGE;
const load = name => stage ? require(join(stage, name)) : api("./dist/" + name);
const input = (extra = {}) => ({ view: "tasks", state: null, withinState: null, period: null, from: null, to: null,
  location: null, division: null, assignee: null, requestKind: null, subject: null, group: null, compare: null,
  reportDomain: null, compareWith: null, reset: false, ...extra });
const principals = new Map(users.map(user => [user.key, {
  userId: user.userId, displayName: user.displayName, roles: [user.role], locationIds: user.locationIds,
}]));
const codes = (read, index = 0) => read.result.tables[index].rows.map(row => row.cells[0]).sort();
const facts = read => Object.fromEntries(read.result.facts.map(item => [item.id, item.value]));
const asOf = new Date(baseTime);
const proof = [];

async function test(name, execute) {
  await execute();
  proof.push(name);
}

async function verifyReads(app) {
  const { OperationalData } = load("ai-help/operational-data.js");
  const { OperationalReporting } = load("ai-help/operational-reporting.js");
  const { ReportingService } = load("reporting/reporting.service.js");
  const { RequestReportingService } = load("reporting/request-reporting.service.js");
  const { WorkRequestsService } = load("work-requests/work-requests.service.js");
  const { TaskAttentionService } = load("work-requests/task-attention.service.js");
  const { AttentionOverviewService } = load("work-requests/attention-overview.service.js");
  const { DatabaseService } = load("database/database.service.js");
  const data = app.get(OperationalData);
  const reports = app.get(OperationalReporting);
  const taskReports = app.get(ReportingService);
  const requestReports = app.get(RequestReportingService);
  const requests = app.get(WorkRequestsService);
  const attention = app.get(TaskAttentionService);
  const inbox = app.get(AttentionOverviewService);
  const db = app.get(DatabaseService);
  const report = input({ view: "report", period: "this_month", compare: true, group: "location" });
  const a = principals.get("a");
  const exec = principals.get("exns");

  for (const [actor, expected] of [["a",[1,2,3,7]],["b",[4,5]],["c",[3,8]],["x",[6]],["ln",[1,2,3,7,8]],
    ["dno",[1,2,7]],["exns",[1,2,3,4,5,7,8]],["ex0",[]]]) {
    await test("task_scope_" + actor, async () => {
      const read = await data.read(principals.get(actor), input(), asOf);
      assert.deepEqual(codes(read), expected.map(taskCode));
      assert.equal(facts(read).total, expected.length);
    });
  }
  await test("my_tasks_and_combined_filters", async () => {
    const own = await data.read(a, input({ assignee: "me", state: "outstanding" }), asOf);
    assert.deepEqual(codes(own), [taskCode(1),taskCode(2)]);
    assert.deepEqual([facts(own).total,facts(own).overdue,facts(own).blocked,facts(own).unacknowledged],[2,1,1,1]);
    const narrower = await data.read(a, input({ assignee: "me", state: "overdue", withinState: "blocked" }), asOf);
    assert.equal(facts(narrower).total,0);
  });
  await test("denials_and_indistinguishable_requests", async () => {
    const unavailable = error => error.reason === "unavailable";
    await assert.rejects(() => data.read(a, input({ location: "Sud" }), asOf), unavailable);
    await assert.rejects(() => data.read(a, input({ division: "TECH" }), asOf), unavailable);
    await assert.rejects(() => data.read(a, input({ assignee: "X" }), asOf), unavailable);
    for (const subject of [requestCode(8),id(7,8),id(7,99)]) {
      await assert.rejects(() => data.read(a, input({view:"request",subject}), asOf), unavailable);
    }
    await assert.rejects(() => reports.read(a, report, asOf), error => error.getStatus()===403);
    await assert.rejects(() => reports.read(exec, { ...report, location:"Nord", compareWith:"Izolat" }, asOf), unavailable);
    const noLocations = await reports.read(principals.get("ex0"), report, asOf);
    assert.deepEqual(noLocations.result.facts,[]);
  });
  await test("detail_authorized_and_canonical", async () => {
    const read = await data.read(a,input({view:"request",subject:requestCode(4)}),asOf);
    const canonical = await requests.get(id(7,4),a);
    assert.equal(read.result.tables[0].rows[0].cells[2],canonical.status);
    assert.equal(read.result.tables[0].rows[0].destination.id,canonical.id);
  });
  await test("inbox_has_no_read_mutations", async () => {
    const journal = () => db.query("SELECT md5(coalesce(jsonb_agg(payload ORDER BY id)::text,'[]')) sha FROM manager_notifications");
    const start = (await journal()).rows[0].sha;
    const canonical = await inbox.overview(a);
    const read = await data.read(a,input({view:"inbox",assignee:"me",state:"outstanding"}),asOf);
    assert.deepEqual([facts(read).inbox_actions,facts(read).inbox_unread],[canonical.actionCount,canonical.unreadInformationCount]);
    assert.equal((await journal()).rows[0].sha,start);
    await assert.rejects(() => data.read(a,input({view:"inbox",assignee:"X"}),asOf), error => error.reason==="unsupported");
  });
  await test("workload_deduplicates_managerial_eligibility", async () => {
    const actor = principals.get("dno");
    const read = await data.read(actor, input({view:"workload"}),asOf);
    const canonical = await attention.workload(actor,{maxVisible:1000,time:asOf.getTime()});
    const distinct = new Set(canonical.map(item => item.task.code));
    assert.deepEqual(codes(read),[...distinct].sort());
    assert.equal(facts(read).total,distinct.size);
    const unack = canonical.find(item => item.task.code===taskCode(1));
    assert.ok(unack.reasons.includes("overdue") && unack.reasons.includes("unacknowledged"));
  });
  await test("pending_decisions_follow_canonical_authority", async () => {
    const filtered = await data.read(exec,input({view:"decisions",assignee:"me",state:"unresolved"}),asOf);
    assert.deepEqual(codes(filtered),[requestCode(3),requestCode(5)]);
    const personal = await data.read(a,input({view:"decisions"}),asOf);
    assert.deepEqual(codes(personal),[]);
  });
  await test("executive_totals_compare_canonical_paged_and_full_set", async () => {
    const read = await reports.read(exec,report,asOf);
    const value = facts(read);
    assert.deepEqual([value.current_tasks,value.previous_tasks,value.current_requests,value.previous_requests,
      value.current_problems,value.current_approvals,value.current_suggestions,value.current_overdue,value.current_blocked,
      value.current_resolution_hours,value.previous_resolution_hours,value.current_missing_due,value.previous_missing_resolution,
      value.delta_tasks,value.percent_tasks],[5,2,10,2,6,3,1,1,1,72,24,1,1,3,150]);
    assert.equal(read.result.facts.find(item => item.id==="current_resolution_hours").sample,1);
    assert.equal(read.directions.delta_resolution,"insufficient");
    assert.deepEqual(read.result.tables.find(table => table.title==="Taskuri pe grupuri").rows.map(row => row.cells),
      [["Locație","Nord","3","2"],["Locație","Sud","2","0"]]);
    const result = await taskReports.preview({ from:"2026-12-01",to:"2026-12-09",pageSize:"1" },exec);
    const requestResult = await requestReports.preview({createdFrom:"2026-12-01",createdTo:"2026-12-09",pageSize:"1"},exec);
    assert.equal(result.items.length,1);
    assert.equal(requestResult.items.length,1);
    assert.equal(result.total,value.current_tasks);
    assert.equal(requestResult.total,value.current_requests);
    for (const [table, relevant] of [[read.result.tables[0],value.current_tasks],[read.result.tables[1],value.current_requests]]) {
      assert.equal(table.rows.reduce((sum,row) => sum + Number(row.cells[1]),0),relevant);
    }
  });
  await test("division_dimensions_and_zero_denominator", async () => {
    const grouped = await reports.read(exec,{...report,group:"division",division:"OPS",compareWith:"TECH"},asOf);
    assert.equal(facts(grouped).current_tasks,5);
    assert.ok(grouped.result.tables.some(table => table.rows.some(row => row.cells[0]==="Divizie responsabilă")));
    const zero = await reports.read(exec,{...report,reportDomain:"tasks",location:"Sud",group:null},asOf);
    assert.equal(facts(zero).previous_tasks,0);
    assert.equal(facts(zero).percent_tasks,null);
    const noRows = await reports.read(exec,{...report,reportDomain:"tasks",period:"custom",from:"2026-09-10",to:"2026-09-11",compare:false},asOf);
    assert.equal(facts(noRows).current_tasks,0);
    assert.equal(facts(noRows).current_resolution_hours,null);
  });
}

async function verifyFindings(app) {
  const data = app.get(load("ai-help/operational-data.js").OperationalData);
  const reports = app.get(load("ai-help/operational-reporting.js").OperationalReporting);
  const attention = app.get(load("work-requests/task-attention.service.js").TaskAttentionService);
  const inbox = app.get(load("work-requests/attention-overview.service.js").AttentionOverviewService);
  const { presentOperational } = load("ai-help/operational-presentation.js");
  const { operationalIntent } = load("ai-help/operational-intent.js");
  const exec = principals.get("exns");
  const observation = new Date("2026-12-10T15:00:00.000Z");
  const intent = question => operationalIntent({ question });

  await test("rank_unresolved_problems_from_canonical_report", async () => {
    const criteria = input({ view: "report", period: "last_30_days", reportDomain: "requests",
      state: "unresolved", requestKind: "PROBLEM_REPORT", group: "location" });
    const read = await reports.read(exec, criteria, observation);
    assert.deepEqual(read.breakdowns[0].groups, [{ label:"Nord", count:4 },{ label:"Sud", count:1 }]);
    assert.equal(facts(read).current_requests,5);
    assert.match(presentOperational(read,intent("Care dintre locațiile mele are cele mai multe probleme nerezolvate?")).text,
      /^Nord are cele mai multe sesizări nerezolvate, cu 4 din 5\.$/);
    const compared = await reports.read(exec, { ...criteria, compare:true }, new Date(observation.getTime()+86_400_000), observation);
    assert.deepEqual(compared.result.periods[0],read.result.periods[0]);
    assert.equal(compared.result.periods[1].from,"2026-10-11T21:00:00.000Z");
    assert.equal(compared.result.periods[1].observedUntil,"2026-11-10T15:00:00.000Z");
    assert.equal(facts(compared).current_requests,5);
  });
  await test("attention_uses_canonical_workload_and_inbox_with_verified_references", async () => {
    const criteria = input({ view:"attention", period:"today" });
    for (const key of ["exns","dno","a","ex0"]) {
      const actor = principals.get(key);
      const read = await data.read(actor,criteria,asOf);
      const totals = facts(read);
      if (key === "ex0") { assert.deepEqual(read.result.locations,[]); assert.deepEqual(totals,{}); continue; }
      const overview = await inbox.overview(actor, false, false, false, false, 1000);
      assert.equal(totals.inbox_actions,overview.actionCount);
      assert.ok(totals.overdue > 0 && totals.blocked > 0);
      if (key === "a") assert.equal(totals.workload_actions,undefined);
      else {
        const workload = await attention.workload(actor,{maxVisible:1000,time:asOf.getTime()});
        assert.equal(totals.workload_actions,new Set(workload.filter(item => actor.locationIds.includes(item.task.locationId)).map(item => item.task.id)).size);
      }
      const referenced = read.references.overdue.destination.id;
      const taskRead = await data.read(actor,input(),asOf);
      assert.ok(taskRead.result.tables[0].rows.some(row => row.destination.id===referenced));
      assert.ok(presentOperational(read,intent("Ce necesită atenția mea astăzi?")).presentation.recommendations
        .some(item => item.reference?.destination.id===referenced));
    }
  });
}

async function verifyBudget(db) {
  const { HelpBudget } = load("ai-help/help-budget.js");
  const { configuredHelpProfile } = load("ai-help/help-provider.js");
  const { operationalReservation } = load("ai-help/operational-limits.js");
  const profile = configuredHelpProfile(process.env);
  const actor = principals.get("a").userId;
  await test("phase3_atomic_claims_terminal_and_unknown_preserve_history", async () => {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    try {
      await assertLab(db,true);
      await db.query("SET LOCAL bh103.ai_help_phase3_cap_nanos='5000000000'");
      // The control change is invisible to other sessions and always rolled back.
      await db.query("UPDATE ai_help.control SET enabled=true WHERE singleton");
      const adapter = { query:(...args)=>db.query(...args), transaction:work=>work(adapter) };
      const budget=new HelpBudget(adapter,3);
      const turn=randomUUID(), unknown=randomUUID();
      assert.equal(await budget.reserve(actor,turn,profile,true),"reserved");
      assert.equal(await budget.reserve(actor,turn,profile,true),"duplicate");
      assert.equal(await budget.reserve(actor,unknown,profile,true),"busy");
      assert.equal(await budget.claimOperationalStep(turn,profile,"route"),false);
      assert.equal(await budget.claimOperationalStep(turn,profile,"route_count"),true);
      assert.equal(await budget.claimOperationalStep(turn,profile,"route_count"),false);
      await budget.recordOperationalStep(turn,"route_count",{http:200,elapsedMs:10,countedInput:230});
      assert.equal(await budget.claimOperationalStep(turn,profile,"route"),true);
      await budget.recordOperationalStep(turn,"route",{http:200,elapsedMs:15,usage:{input:230,output:110,reasoning:30,estimatedNanos:1_560_000}});
      await budget.settleOperational(turn,"answered",25);
      const row=(await db.query("SELECT state,charged_nanos,steps FROM ai_help.phase3_attempts WHERE request_id=$1",[turn])).rows[0];
      assert.deepEqual([row.state,Number(row.charged_nanos),row.steps.length],["settled",2_710_000,2]);
      assert.equal(await new HelpBudget(adapter,3).reserve(actor,unknown,profile,true),"reserved");
      assert.equal(await budget.claimOperationalStep(unknown,profile,"route_count"),true);
      await budget.settleOperational(unknown,"timeout",20,true);
      const held=(await db.query("SELECT state,charged_nanos,reserved_nanos FROM ai_help.phase3_attempts WHERE request_id=$1",[unknown])).rows[0];
      assert.deepEqual([held.state,held.charged_nanos,Number(held.reserved_nanos)],["unknown",null,operationalReservation]);
      assert.equal(await new HelpBudget(adapter,3).reserve(actor,randomUUID(),profile,true),"busy");
      await db.query("UPDATE ai_help.control SET enabled=false WHERE singleton");
      assert.equal(await budget.claimOperationalStep(unknown,profile,"route"),false);
    } finally { await db.query("ROLLBACK"); }
  });
}

async function main() {
  verifyEnvironment();
  if (stage && !isAbsolute(stage)) throw new Error("PHASE3_STAGE");
  const { Client } = api("pg");
  const db = new Client({ connectionString:process.env.DATABASE_URL, connectionTimeoutMillis:2500 });
  await db.connect();
  let app;
  try {
    assert.equal((await assertLab(db)).enabled,false);
    const baseline=(await db.query("SELECT count(*)::int attempts FROM ai_help.phase3_attempts")).rows[0].attempts;
    api("reflect-metadata");
    app=await api("@nestjs/core").NestFactory.createApplicationContext(load("app.module.js").AppModule,{logger:false,abortOnError:false});
    if (process.argv[2] === "--findings") await verifyFindings(app);
    else {
      await verifyReads(app);
      await verifyBudget(db);
    }
    assert.equal((await assertLab(db)).enabled,false);
    assert.equal((await db.query("SELECT count(*)::int attempts FROM ai_help.phase3_attempts")).rows[0].attempts,baseline);
    console.log(JSON.stringify({ cases:proof, count:proof.length, networkRequests:0, verifiedDb:"barrels_ai_help_devtest" }));
  } finally { if (app) await app.close(); await db.end(); }
}
main().catch(error => {
  const issue=error.code ?? error.reason ?? error.name;
  console.error(JSON.stringify({failedAfter:proof,error:typeof issue==="string"&&/^[a-zA-Z0-9_]+$/.test(issue)?issue:"PHASE3_CHECK", step:proof.length+1,
    assertion: error.code==="ERR_ASSERTION" ? String(error.message).slice(0,800) : undefined,
    source: error.name==="TypeError" ? String(error.stack).split("\n").slice(1,3).map(line=>line.slice(0,280)) : undefined }));
  process.exitCode=1;
});
