"use strict";

const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { readFileSync, openSync, closeSync, appendFileSync } = require("node:fs");
const { join } = require("node:path");
const { api, assertLab, verifyEnvironment, users } = require("./phase3-fixture.cjs");
const { redactedEvidence } = require("./phase3-evaluate.cjs");
const { configuredHelpProfile } = api("./dist/ai-help/help-provider.js");
const { operationalReservation } = api("./dist/ai-help/operational-limits.js");
const { WindowsHelpTransport, operationalCountBody } = api("./dist/ai-help/help-bridge.js");
const { HelpBudget } = api("./dist/ai-help/help-budget.js");
const { OperationalQuestions } = api("./dist/ai-help/operational-questions.js");
const { OperationalReadError, finishOperationalRead, metric } = api("./dist/ai-help/operational-data.js");
const { operationalPeriods, equivalentOperationalPeriods, operationalTimezone } = api("./dist/ai-help/operational-periods.js");
const { operationalIntent } = api("./dist/ai-help/operational-intent.js");
const { presentOperational } = api("./dist/ai-help/operational-presentation.js");
const { ReportingRepository } = api("./dist/reporting/reporting.repository.js");

const questions = [
  "Compară activitatea locațiilor pentru taskuri din ultimele 30 de zile față de cele 30 de zile anterioare.",
  "Ce îmi recomanzi să prioritizez și pe ce date te bazezi?",
];
const selected = { view: "report", period: "last_30_days", group: "location", compare: true, reportDomain: "tasks",
  state: null, withinState: null, location: null, division: null, from: null, to: null, assignee: null,
  subject: null, requestKind: null, compareWith: null, reset: false };
const none = { location: null, division: null, secondLocation: null, secondDivision: null, subject: null,
  from: null, to: null, needsClarification: false };
const limit = 500_000_000;
const budgetForRun = questions.length * operationalReservation;
const dayMs = 86_400_000;
const hourMs = 3_600_000;
const iso = value => new Date(value).toISOString();
const hash = value => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");

async function createSyntheticSource(database, anchor) {
  const periods = operationalPeriods(selected, anchor);
  assert.ok(periods.length === 2 && equivalentOperationalPeriods(...periods));
  const locations = [
    { id: randomUUID(), label: "Nord QA SYNTHETIC" },
    { id: randomUUID(), label: "Sud QA SYNTHETIC" },
  ];
  await database.exec("CREATE TABLE tasks(id uuid PRIMARY KEY, location_id uuid NOT NULL," +
    "responsible_division_id uuid, due_at timestamptz, created_at timestamptz NOT NULL, payload jsonb NOT NULL)");
  // All source rows are generated here. The budget database is never a source of operational evidence.
  const layout = [[[25, 2, 1, 5], [7, 5, 3, 10]], [[27, 4, 1, 8], [6, 2, 1, 8]]];
  await database.transaction(async tx => {
    for (const [cohort, columns] of layout.entries()) {
      const starts = Date.parse(periods[cohort].from);
      for (const [index, [resolved, overdue, blocked, hours]] of columns.entries()) {
        for (const [status, count, due] of [["RESOLVED", resolved, null], ["IN_PROGRESS", overdue, iso(starts + 3 * dayMs)],
          ["BLOCKED", blocked, iso(starts + 3 * dayMs)]]) {
          for (let item = 0; item < count; item++) {
            const created = starts + dayMs + item * 60_000;
            const payload = { status, resolvedAt: status === "RESOLVED" ? iso(created + hours * hourMs) : null };
            await tx.query("INSERT INTO tasks VALUES ($1,$2,NULL,$3,$4,$5::jsonb)",
              [randomUUID(), locations[index].id, due, iso(created), JSON.stringify(payload)]);
          }
        }
      }
    }
  });
  const expectedRows = layout.flat(1).reduce((sum, [a, b, c]) => sum + a + b + c, 0);
  assert.equal((await database.query("SELECT count(*)::int AS total FROM tasks")).rows[0].total, expectedRows);
  return { locations, anchor, periods, expectedRows, layout: hash(layout) };
}

function syntheticReader(database, fixture, identity, admission) {
  const repository = new ReportingRepository(database);
  const scope = fixture.locations.map(place => place.id);
  return async (actor, filters, asOf, periodAsOf) => {
    if (actor !== identity || !actor.roles.includes("EXECUTIVE_MANAGER") || actor.locationIds.join() !== scope.join() ||
        filters.view !== "report" || filters.group !== "location" || filters.compare !== true || filters.period !== selected.period ||
        filters.location || filters.division || filters.subject || filters.assignee || filters.requestKind && filters.requestKind !== "all" ||
        filters.state && filters.state !== "all" || filters.withinState || filters.compareWith || filters.from || filters.to ||
        periodAsOf.getTime() < fixture.anchor.getTime() || periodAsOf.getTime() - fixture.anchor.getTime() > 5 * 60_000) {
      throw new OperationalReadError("unavailable");
    }
    const [current, previous] = await repository.summarize({ effectiveLocationIds: scope, generatedAt: asOf.toISOString(),
      filters: { dateField: "createdAt", locationIds: scope, statuses: [], blocked: "ALL", overdue: "ALL",
        from: null, to: null, responsibleDivisionId: null, assigneeId: null, codePrefix: null },
    }, fixture.periods, ["location"], [], null, database);
    const groups = fixture.locations.map(({ id, label }) => ({ label, current: current.groups.find(group => group.key === id),
      previous: previous.groups.find(group => group.key === id) }));
    assert.equal(current.total + previous.total, fixture.expectedRows);
    const facts = ["tasks", "overdue", "blocked", "resolved_tasks"].flatMap((key, index) => {
      const field = ["total", "overdue", "blocked", "resolved"][index];
      return [metric("current_" + key, key, current[field]), metric("previous_" + key, key, previous[field])];
    });
    const delta = current.total - previous.total;
    facts.push(metric("delta_tasks", "Diferență de volum", delta));
    const read = finishOperationalRead({
      title: "Test sintetic de analiză operațională", asOf: asOf.toISOString(), timezone: operationalTimezone,
      filters, periods: fixture.periods, periodAsOf: fixture.anchor.toISOString(), locations: fixture.locations.map(item => item.label),
      sources: ["reports"], facts, tables: [], limits: [],
    }, [fixture.layout, current, previous], { delta_tasks: delta < 0 ? "decrease" : delta > 0 ? "increase" : "unchanged" },
    [{ subject: "tasks", dimension: "location", groups: groups.map(item => ({ label: item.label,
      count: item.current.total, prior: item.previous.total })), complete: true }], undefined, undefined, {
      risks: groups.map(({ label, current: group }) => ({ label, total: group.total, overdue: group.overdue, blocked: group.blocked })),
      resolution: groups.map(({ label, current: a, previous: b }) => ({ label, currentHours: a.resolutionHours, previousHours: b.resolutionHours,
        currentSample: a.measured, previousSample: b.measured, currentTotal: a.total, previousTotal: b.total })),
    });
    admission.add(read);
    return read;
  };
}

function guardedTransport(transport, privateValues, record) {
  let counted;
  function verify(payload, kind, synthesis) {
    const serialized = JSON.stringify(payload);
    assert.ok(!privateValues.some(value => serialized.includes(value)), "PHASE3_QUALITY_PROJECTION");
    const input = JSON.parse(payload.input);
    assert.equal(Object.hasOwn(input, "evidence"), synthesis);
    if (kind === "generation") assert.ok(payload.store === false && payload.service_tier === "default");
    if (synthesis) {
      if (kind === "count") counted = hash(operationalCountBody(payload));
      else assert.equal(hash(operationalCountBody(payload)), counted, "PHASE3_QUALITY_PROJECTION_CHANGED");
    }
    record({ event: "projection", kind, synthesis, hash: hash(payload), inputHash: hash(payload.input) });
  }
  return {
    countOperational(payload, synthesis, guard) {
      verify(operationalCountBody(payload), "count", synthesis);
      return transport.countOperational(payload, synthesis, guard);
    },
    operational(payload, synthesis, timeoutMs, guard) {
      verify(payload, "generation", synthesis);
      return transport.operational(payload, synthesis, timeoutMs, guard);
    },
  };
}

async function live(pool, run) {
  const utc = new Date();
  const day = utc.toISOString().slice(0, 10);
  const [stamp, hostedDay, hostedMonth] = process.argv.slice(3);
  const snapshot = Date.parse(stamp);
  assert.ok(Number.isFinite(snapshot) && stamp.slice(0, 10) === day && utc.getTime() >= snapshot &&
    utc.getTime() - snapshot <= 5 * 60_000, "PHASE3_QUALITY_HOSTED_SNAPSHOT");
  assert.ok([hostedDay, hostedMonth].every(value => /^\d{1,11}$/.test(value ?? "")), "PHASE3_QUALITY_HOSTED_SNAPSHOT");
  const ledger = {
    query: (...args) => pool.query(...args),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
  };
  let enabling = false;
  try {
    await ledger.transaction(async tx => {
      await assertLab(tx, true);
      const { rows: [totals] } = await tx.query(
        "WITH history AS (SELECT started_at,state,reserved_nanos,charged_nanos,false phase3 FROM ai_help.attempts" +
        " UNION ALL SELECT started_at,state,reserved_nanos,charged_nanos,true FROM ai_help.phase3_attempts)" +
        " SELECT count(*) FILTER(WHERE state <> 'settled')::int AS holds," +
        " coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE phase3),0)::text AS total," +
        " coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE started_at >= $1::date::timestamp AT TIME ZONE 'UTC'),0)::text AS day," +
        " coalesce(sum(coalesce(charged_nanos,reserved_nanos)) FILTER(WHERE started_at >= $2::date::timestamp AT TIME ZONE 'UTC'),0)::text AS month" +
        " FROM history", [day, day.slice(0, 7) + "-01"]);
      assert.ok(totals.holds === 0 && budgetForRun <= limit && Number(totals.total) + budgetForRun <= 5_000_000_000 &&
        Number(totals.day) + Number(hostedDay) + budgetForRun <= 5_000_000_000 &&
        Number(totals.month) + Number(hostedMonth) + budgetForRun <= 20_000_000_000, "PHASE3_QUALITY_BUDGET");
      enabling = true;
      await tx.query("UPDATE ai_help.control SET enabled = true WHERE singleton");
    });
    await run(ledger, day);
  } finally {
    if (enabling) {
      await pool.query("UPDATE ai_help.control SET enabled = false WHERE singleton");
      assert.equal((await assertLab(pool)).enabled, false);
    }
  }
}

async function main() {
  const mode = process.argv[2];
  assert.ok(mode === "inspect" || mode === "execute", "PHASE3_QUALITY_ACTION");
  const { PGlite } = api("@electric-sql/pglite");
  const database = new PGlite();
  try {
    const fixture = await createSyntheticSource(database, new Date());
    const identity = { userId: users.find(user => user.username === "ai-p3-exns").userId, displayName: "Operator sintetic",
      roles: ["EXECUTIVE_MANAGER"], locationIds: fixture.locations.map(item => item.id) };
    const admission = new WeakSet();
    const read = syntheticReader(database, fixture, identity, admission);
    const proof = await read(identity, selected, fixture.anchor, fixture.anchor);
    const version = hash("response-quality-synthetic");
    const context = { version, userId: identity.userId, reports: true, current: async () => identity };
    const input = question => ({ requestId: randomUUID(), contextVersion: version, question, screen: "reports", operational: true });
    if (mode === "inspect") {
      console.log(JSON.stringify({ records: fixture.expectedRows, fixture: fixture.layout,
        approvals: admission.has(proof), reservedMaximumNanos: budgetForRun,
        local: questions.map((question, index) => presentOperational(proof, operationalIntent({
          ...input(question), operationalContext: index ? selected : undefined, operationalPreviousQuestion: index ? questions[index - 1] : undefined,
        })).text) }));
      return;
    }
    verifyEnvironment();
    const profile = configuredHelpProfile(process.env);
    assert.ok(profile?.model === "gpt-6.2-sol" && profile.effort === "high", "PHASE3_QUALITY_PROFILE");
    const runId = process.env.AI_HELP_QUALITY_RUN_ID;
    assert.ok(/^[a-f0-9]{12}$/.test(runId ?? ""), "PHASE3_QUALITY_RUN_ID");
    const receipt = join(process.env.LOCALAPPDATA, "ReportTrackAI-DevTest-Phase2-Lab", "phase3", "response-quality-" + runId + ".jsonl");
    const password = readFileSync(0, "utf8").trim();
    assert.ok(/^[a-f0-9]{48}$/.test(password), "PHASE3_QUALITY_CUSTODY");
    closeSync(openSync(receipt, "wx"));
    const record = data => appendFileSync(receipt, JSON.stringify({ at: iso(Date.now()), ...data }) + "\n", { flush: true });
    const { Pool } = api("pg");
    const pool = new Pool({ host: "127.0.0.1", port: 55320, database: "barrels_ai_help_devtest", user: "aih_lab",
      password, max: 2, connectionTimeoutMillis: 2500 });
    try {
      record({ event: "begin", rows: fixture.expectedRows, fixture: fixture.layout, maximumNanos: budgetForRun });
      await live(pool, async (ledger, day) => {
        const transport = guardedTransport(new WindowsHelpTransport(), [...identity.locationIds, identity.userId,
          ...fixture.locations.map(item => item.label), ...questions, ...fixture.periods.map(item => item.from)], record);
        const engine = new OperationalQuestions(new HelpBudget(ledger, 3), transport, { selectLocal: async () => none }, { read }, admission);
        let prior;
        for (const [index, question] of questions.entries()) {
          assert.equal(iso(Date.now()).slice(0, 10), day, "PHASE3_QUALITY_DAY_BOUNDARY");
          const request = { ...input(question), ...(prior ? { operationalContext: prior.result.filters,
            operationalPreviousQuestion: questions[index - 1], operationalPeriodAsOf: prior.result.periodAsOf } : {}) };
          record({ event: "request", index, id: request.requestId });
          const began = performance.now();
          const reply = await engine.ask(request, context, profile);
          const elapsedMs = Math.round(performance.now() - began);
          const { rows: [row] } = await pool.query("SELECT * FROM ai_help.phase3_attempts WHERE request_id=$1", [request.requestId]);
          const evidence = redactedEvidence(row);
          const accepted = reply.status === "answered" && !!reply.result?.narrative &&
            evidence?.state === "settled" && evidence.steps?.length === 4 &&
            evidence.steps.every(step => step.http === 200) && evidence.steps.at(-1).narrativeValidation === "accepted";
          const beganLocal = performance.now();
          const local = presentOperational(await read(identity, selected, fixture.anchor, fixture.anchor), operationalIntent(request));
          const localMs = Math.round(performance.now() - beganLocal);
          const entry = { event: "result", index, elapsedMs, localMs, accepted, status: reply.status, proof: hash(proof.proof), evidence,
            ...(accepted ? { text: reply.text, localConclusions: local.presentation.conclusions,
              conclusions: reply.result.presentation.conclusions, recommendations: reply.result.presentation.recommendations,
              narrative: reply.result.narrative } : {}) };
          record(entry);
          console.log(JSON.stringify(entry));
          if (!accepted) throw new Error("PHASE3_QUALITY_STOP");
          prior = reply;
        }
      });
      record({ event: "finish", enabled: false });
    } finally { await pool.end(); }
  } finally { await database.close(); }
}

main().catch(error => {
  const code = error.code ?? error.message;
  console.error(typeof code === "string" && /^(?:PHASE3_[A-Z_]+|[0-9A-Z]{5})$/.test(code) ? code : "PHASE3_QUALITY_UNVERIFIED");
  process.exitCode = 1;
});
