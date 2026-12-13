import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseTransaction } from "../database/database.service";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { HelpBudget, type JournalStep } from "./help-budget";
import { configuredHelpProfile, helpReservation, nanoUsd } from "./help-provider";
import { operationalSteps, semanticLabBudget, semanticReservation, semanticSteps } from "./operational-limits";

const sourceConnectionString = process.env.BH103_AI_HELP_POSTGRES_URL;
const harness = new PostgresTestHarness({ prefixRoot: "bh103_ai", sourceConnectionString, allowRemote: false });
const profile = configuredHelpProfile({})!;
const marker = "SELECT current_setting('bh103.disposable_cluster', true) AS disposable";
let fixture: CreatedPostgresTestDatabase;
let first: Pool;
let second: Pool;

function ledger(pool: Pool, phase: 2 | 3 = 2, beforeQuery?: (sql: string) => Promise<void>): HelpBudget {
  const query: DatabaseTransaction["query"] = async (text, values) => {
    await beforeQuery?.(text);
    return pool.query(text, values ? [...values] : undefined);
  };
  return new HelpBudget({
    query,
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work({ query: (text, values) => client.query(text, values ? [...values] : undefined) });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
  }, phase);
}

describe.skipIf(!sourceConnectionString)("AI help reservations on disposable PostgreSQL", () => {
  beforeAll(async () => {
    if (!harness.target.allowed) throw new Error("Local test PostgreSQL required");
    const source = new Pool({ connectionString: sourceConnectionString });
    try { expect((await source.query(marker)).rows[0]).toEqual({ disposable: "on" }); }
    finally { await source.end(); }
    fixture = await harness.createDatabase("bh103_ai_budget");
    first = new Pool({ connectionString: fixture.connectionString });
    second = new Pool({ connectionString: fixture.connectionString });
    await first.query(readFileSync(join(__dirname, "local-schema.sql"), "utf8"));
    await first.query(readFileSync(join(__dirname, "local-schema.sql"), "utf8"));
    expect(await ledger(first).enabled(profile)).toBe(false);
  }, 20_000);

  beforeEach(async () => {
    await first.query("TRUNCATE ai_help.attempts");
    await first.query("UPDATE ai_help.control SET enabled = true");
  });

  afterAll(async () => {
    if (fixture) await harness.closeAndDrop(fixture, [first, second].map(pool => pool &&
      ({ onApplicationShutdown: () => pool.end() })));
  });

  it("serializes the same id and concurrent requests for one account across independent pools", async () => {
    const user = randomUUID();
    const id = randomUUID();
    const one = ledger(first);
    const two = ledger(second);
    expect((await Promise.all([one.reserve(user, id, profile), two.reserve(user, id, profile)])).sort())
      .toEqual(["duplicate", "reserved"]);
    expect(await two.reserve(user, randomUUID(), profile)).toBe("busy");
    expect((await Promise.all([one.claimGeneration(id, profile, 300), two.claimGeneration(id, profile, 300)])).sort())
      .toEqual([false, true]);
    await one.settle(id, { outcome: "answered", count: 300, durationMs: 200, usage: {
      input: 300, output: 100, reasoning: 70, estimatedNanos: 1_600_000,
    } });
    const row = (await second.query("SELECT state, charged_nanos, counted_input, input_tokens, reasoning_tokens FROM ai_help.attempts WHERE request_id = $1", [id])).rows[0];
    expect(row).toEqual({ state: "settled", charged_nanos: "1600000", counted_input: 300, input_tokens: 300, reasoning_tokens: 70 });
    expect(await two.reserve(user, id, profile)).toBe("duplicate");
    expect(await two.reserve(user, randomUUID(), profile)).toBe("reserved");
  });

  it("retains uncertain consumption and user slot after a fresh process connection", async () => {
    const user = randomUUID(), id = randomUUID();
    const writer = ledger(first);
    expect(await writer.reserve(user, id, profile)).toBe("reserved");
    expect(await writer.claimGeneration(id, profile, 300)).toBe(true);
    await writer.settle(id, { outcome: "timeout", count: 300, durationMs: 60_000 }, true);
    const restart = new Pool({ connectionString: fixture.connectionString });
    try {
      expect(await ledger(restart).reserve(user, randomUUID(), profile)).toBe("busy");
      expect((await restart.query("SELECT reserved_nanos, charged_nanos, state FROM ai_help.attempts WHERE request_id = $1", [id])).rows[0])
        .toEqual({ reserved_nanos: String(helpReservation), charged_nanos: null, state: "unknown" });
    } finally { await restart.end(); }
  });

  it("enforces cumulative budget atomically and prevents new claims after the independent stop", async () => {
    const { rows } = await first.query("SELECT enabled FROM ai_help.control");
    expect(rows[0]?.enabled).toBe(true);
    const responses = await Promise.all(Array.from({ length: 18 }, (_, index) =>
      ledger(index % 2 ? first : second).reserve(randomUUID(), randomUUID(), profile)));
    expect(responses.filter(value => value === "reserved")).toHaveLength(Math.floor(nanoUsd / helpReservation));
    expect(responses.filter(value => value === "budget")).toHaveLength(3);
    const id = (await first.query<{ request_id: string }>("SELECT request_id FROM ai_help.attempts LIMIT 1")).rows[0]!.request_id;
    await second.query("UPDATE ai_help.control SET enabled = false");
    expect(await ledger(first).claimGeneration(id, profile, 300)).toBe(false);
    expect(await ledger(first).reserve(randomUUID(), randomUUID(), profile)).toBe("disabled");
  });


  it("binds the legacy guide dispatch to the claimed actor and phase reservation", async () => {
    const journal = ledger(first);
    const actor = randomUUID(), id = randomUUID();
    expect(await journal.reserve(actor, id, profile)).toBe("reserved");
    expect(await journal.claimLegacyGuideCount(id, profile)).toBe(true);
    expect(await journal.admitDispatch(id, actor, profile, "guide_count", async () => true)).toBe("admitted");
    expect(await ledger(second).admitDispatch(id, actor, profile, "guide_count", async () => true)).toBe("disabled");
    expect(await journal.claimGeneration(id, profile, 300)).toBe(true);
    expect(await journal.admitDispatch(id, randomUUID(), profile, "guide", async () => true)).toBe("disabled");
    await journal.settle(id, { outcome: "disabled", count: 300, durationMs: 1 });
  });

  it("enforces twenty attempts per user per UTC day and preserves the Phase 2 cap across periods", async () => {
    const user = randomUUID(), journal = ledger(first);
    for (let attempt = 0; attempt < 20; attempt++) {
      const id = randomUUID();
      expect(await journal.reserve(user, id, profile)).toBe("reserved");
      await journal.settle(id, { outcome: "invalid", count: null, durationMs: 10 });
    }
    expect(await journal.reserve(user, randomUUID(), profile)).toBe("budget");
    await first.query("UPDATE ai_help.attempts SET started_at = started_at - interval '24 hours'");
    expect(await ledger(second).reserve(user, randomUUID(), profile)).toBe("reserved");
    await first.query("UPDATE ai_help.attempts SET started_at = started_at - interval '2 months', charged_nanos = reserved_nanos WHERE state = 'settled'");
    expect(await ledger(second).reserve(randomUUID(), randomUUID(), profile)).toBe("budget");
  });
});

const finalLaboratory = process.env.BH_BLOCK1_FINAL_POSTGRES_URL;
const steps: readonly JournalStep[][] = [["guide_count", "guide"], ["route_count", "route", "synthesis_count", "synthesis"]];

function barrier() {
  let entered!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  return { waiting, release, pause: () => { entered(); return held; } };
}

describe.skipIf(!finalLaboratory)("final admission on the isolated Phase 3 PostgreSQL primary", () => {
  let journal: Pool;
  let authority: Pool;

  beforeAll(async () => {
    const target = new URL(finalLaboratory!);
    if (!["postgresql:", "postgres:"].includes(target.protocol) || target.hostname !== "127.0.0.1" ||
        target.port !== "55324" || target.pathname !== "/barrels_ai_help_devtest" || target.search || target.hash) {
      throw new Error("Dedicated Phase 3 qualification database required");
    }
    vi.stubEnv("AI_HELP_EXPECTED_PHASE3_CAP_NANOS", "5000000000");
    journal = new Pool({ connectionString: finalLaboratory });
    authority = new Pool({ connectionString: finalLaboratory });
    expect((await journal.query(`SELECT current_setting('bh103.disposable_cluster', true) AS disposable,
      current_setting('bh103.block1_final_fixture', true) AS fixture, pg_is_in_recovery() AS replica`)).rows)
      .toEqual([{ disposable: "on", fixture: "on", replica: false }]);
    await journal.query(readFileSync(join(__dirname, "local-schema.sql"), "utf8"));
    await journal.query(readFileSync(join(__dirname, "local-phase3-schema.sql"), "utf8"));
    await journal.query("CREATE TABLE block1_final_scope (actor uuid PRIMARY KEY, active boolean NOT NULL, route text NOT NULL)");
  }, 15_000);

  afterAll(async () => {
    await Promise.all([journal?.end(), authority?.end()]);
    vi.unstubAllEnvs();
  });

  async function prepare(list: readonly JournalStep[], affected: JournalStep, beforeQuery?: (sql: string) => Promise<void>) {
    const actor = randomUUID(), id = randomUUID();
    await authority.query("INSERT INTO block1_final_scope VALUES ($1, true, 'initial')", [actor]);
    await authority.query("UPDATE ai_help.control SET enabled=true");
    const budget = ledger(journal, 3);
    const allowed = async () => (await authority.query("SELECT active, route FROM block1_final_scope WHERE actor=$1", [actor])).rows
      .some(row => row.active && row.route === "initial");
    expect(await budget.reserve(actor, id, profile, list.length === 4)).toBe("reserved");
    for (const step of list) {
      expect(await budget.claimOperationalStep(id, profile, step)).toBe(true);
      if (step === affected) break;
      expect(await budget.admitDispatch(id, actor, profile, step, allowed)).toBe("admitted");
      await budget.recordOperationalStep(id, step, { http: 200, elapsedMs: 1,
        ...(step.includes("count") ? { countedInput: 300 } : { usage: { input: 300, output: 100, reasoning: 70, estimatedNanos: 1_600_000 } }),
      });
    }
    return { actor, id, budget: ledger(journal, 3, beforeQuery), allowed };
  }

  for (const list of steps) for (const step of list) {
    it.each(["revoked", "off"] as const)("%s before final admission of " + step, async change => {
      const hold = barrier();
      const f = await prepare(list, step, sql => change === "revoked" && sql.includes("AS dispatch_match") ? hold.pause() : Promise.resolve());
      const authorize = async () => {
        if (change === "off") await hold.pause();
        return f.allowed();
      };
      const writes: JournalStep[] = [];
      const pending = f.budget.admitDispatch(f.id, f.actor, profile, step, authorize).then(status => {
        if (status === "admitted") writes.push(step);
        return status;
      });
      try {
        await Promise.race([hold.waiting, pending.then(() => { throw new Error("Admission completed before its barrier"); })]);
        if (change === "revoked") await authority.query("UPDATE block1_final_scope SET active=false WHERE actor=$1", [f.actor]);
        else await authority.query("UPDATE ai_help.control SET enabled=false");
      } finally { hold.release(); }
      const reason = await pending;
      expect(reason).toBe(change === "revoked" ? "access_changed" : "disabled");
      expect(writes).toEqual([]);
      await f.budget.cancelUndispatched(f.id, step, reason);
      const next = list[list.indexOf(step) + 1];
      if (next) expect(await f.budget.claimOperationalStep(f.id, profile, next)).toBe(false);
      await f.budget.settleOperational(f.id, reason, 1, false);
      const [row] = (await authority.query("SELECT state,charged_nanos,steps FROM ai_help.phase3_attempts WHERE request_id=$1", [f.id])).rows;
      expect(row).toMatchObject({ state: "settled" });
      expect(row.steps.at(-1)).toMatchObject({ step, dispatch: "not_sent", nanos: 0 });
      expect(Number(row.charged_nanos)).toBe(row.steps.slice(0, -1).reduce((sum: number, entry: { nanos: number }) => sum + entry.nanos, 0));
    }, 10_000);
  }

  it("observes a committed redirection from a separate Node process before synthesis", async () => {
    const hold = barrier();
    const f = await prepare(steps[1]!, "synthesis", sql => sql.includes("AS dispatch_match") ? hold.pause() : Promise.resolve());
    const pending = f.budget.admitDispatch(f.id, f.actor, profile, "synthesis", f.allowed);
    try {
      await Promise.race([hold.waiting, pending.then(() => { throw new Error("Admission completed before its barrier"); })]);
      const program = `const {Pool}=require("pg");
      const db=new Pool({connectionString:process.env.BH_BLOCK1_FINAL_POSTGRES_URL});
      db.query("UPDATE block1_final_scope SET route='redirected' WHERE actor=$1",[process.argv[1]])
        .then(result=>{if(result.rowCount!==1)process.exitCode=1;},()=>{process.exitCode=1;})
        .finally(()=>db.end());`;
      await promisify(execFile)(process.execPath, ["-e", program, f.actor], { timeout: 5000, windowsHide: true });
    } finally { hold.release(); }
    expect(await pending).toBe("access_changed");
    await f.budget.cancelUndispatched(f.id, "synthesis", "access_changed");
    await f.budget.settleOperational(f.id, "access_changed", 1, false);
  }, 10_000);

  it("rejects an active session that expires before the transport write", async () => {
    const f = await prepare(steps[0]!, "guide_count");
    expect(await f.budget.admitDispatch(f.id, f.actor, profile, "guide_count", f.allowed, async () => Date.now() - 1))
      .toBe("access_changed");
    await f.budget.cancelUndispatched(f.id, "guide_count", "access_changed");
    await f.budget.settleOperational(f.id, "access_changed", 1, false);
  });
});

const semanticLab = process.env.BH_AI_V3_JOURNAL_POSTGRES_URL;
describe.skipIf(!semanticLab)("AI v3 six-stage journal on dedicated disposable PostgreSQL", () => {
  let first: Pool;
  let second: Pool;

  beforeAll(async () => {
    const target = new URL(semanticLab!);
    if (!["postgresql:", "postgres:"].includes(target.protocol) || target.hostname !== "127.0.0.1" ||
        target.pathname !== "/barrels_ai_help_devtest" || target.search || target.hash) throw new Error("Dedicated journal lab required");
    first = new Pool({ connectionString: semanticLab });
    second = new Pool({ connectionString: semanticLab });
    expect((await first.query(
      "SELECT current_setting('bh103.ai_help_v3_journal_test',true) AS lab, pg_is_in_recovery() AS replica",
    )).rows).toEqual([{lab: "on", replica: false}]);
    vi.stubEnv("AI_HELP_EXPECTED_PHASE3_CAP_NANOS", "5000000000");
    await first.query(readFileSync(join(__dirname, "local-schema.sql"), "utf8"));
    if (!await ledger(first, 3).semanticReady()) {
      await first.query(readFileSync(join(__dirname, "local-phase3-schema.sql"), "utf8"));
      const previousTurn = randomUUID();
      await first.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos) " +
        "VALUES($1,$2,'settled','gpt-6.2-sol','high',100,99)", [previousTurn, randomUUID()]);
      await first.query(readFileSync(join(__dirname, "local-semantic-ledger-v3.sql"), "utf8"));
      expect((await first.query("SELECT charged_nanos::int AS nanos FROM ai_help.phase3_attempts WHERE request_id=$1", [previousTurn])).rows)
        .toEqual([{ nanos: 99 }]);
    }
    await first.query("CREATE TABLE IF NOT EXISTS semantic_scope (actor uuid PRIMARY KEY, eligible boolean NOT NULL)");
    expect(await ledger(first, 3).semanticReady()).toBe(true);
  }, 15_000);

  beforeEach(async () => {
    await first.query("TRUNCATE ai_help.phase3_attempts,semantic_scope");
    await first.query("UPDATE ai_help.control SET enabled=true");
  });

  afterAll(async () => {
    await Promise.all([first?.end(), second?.end()]);
    vi.unstubAllEnvs();
  });

  const count = 600;
  const usage = { input: count, output: 250, reasoning: 90, estimatedNanos: 3_700_000 };
  const accounted = (step: JournalStep) => step.includes("count") ? { countedInput: count } : { usage };
  async function complete(journal: HelpBudget, actor: string, id: string, step: JournalStep) {
    expect(await journal.claimOperationalStep(id, profile, step)).toBe(true);
    expect(await journal.admitDispatch(id, actor, profile, step, async () => true)).toBe("admitted");
    await journal.recordOperationalStep(id, step, { http: 200, elapsedMs: 1, ...accounted(step) });
  }

  it("reconciles all six steps with an idempotency fence, then admits the unchanged four-step fallback", async () => {
    const actor = randomUUID(), id = randomUUID(), fallback = randomUUID();
    const left = ledger(first, 3), right = ledger(second, 3);
    expect((await Promise.all([left.reserve(actor, id, profile, "semantic"), right.reserve(actor, id, profile, "semantic")])).sort())
      .toEqual(["duplicate", "reserved"]);
    expect(await right.reserve(actor, randomUUID(), profile, true)).toBe("busy");
    expect(await right.claimOperationalStep(id, profile, "semantic_1")).toBe(false);
    expect(await left.claimOperationalStep(id, profile, "semantic_count_1")).toBe(true);
    expect((await Promise.all([left.beginDispatch(id, profile, "semantic_count_1"),
      right.beginDispatch(id, profile, "semantic_count_1")])).sort()).toEqual([false, true]);
    await left.recordOperationalStep(id, "semantic_count_1", { http: 200, elapsedMs: 1, countedInput: count });
    for (const step of semanticSteps.slice(1)) await complete(left, actor, id, step);
    await left.settleOperational(id, "answered", 123);
    const { rows: [row] } = await rightResult(id);
    expect(row).toMatchObject({ state: "settled", charged_nanos: "11100000", counted_input: 1800, input_tokens: 1800, output_tokens: 750 });
    expect(row.steps.map((item: { step: string; nanos: number }) => [item.step, item.nanos]))
      .toEqual(semanticSteps.map(step => [step, step.includes("count") ? 0 : usage.estimatedNanos]));
    expect(await right.reserve(actor, id, profile, "semantic")).toBe("duplicate");
    expect(await right.reserve(actor, fallback, profile, true)).toBe("reserved");
    for (const step of operationalSteps) await complete(right, actor, fallback, step);
    await expect(second.query(
      "UPDATE ai_help.phase3_attempts SET steps=steps || '[{}]'::jsonb WHERE request_id=$1", [fallback],
    )).rejects.toMatchObject({ code: "23514" });
    await right.settleOperational(fallback, "answered", 20);
    expect((await rightResult(fallback)).rows[0]).toMatchObject({ state: "settled", charged_nanos: "7400000" });
  });

  it.each([undefined, 2501])("cannot generate without an in-bounds measurement (%s)", async countedInput => {
    const actor = randomUUID(), id = randomUUID(), budget = ledger(first, 3);
    expect(await budget.reserve(actor, id, profile, "semantic")).toBe("reserved");
    expect(await budget.claimOperationalStep(id, profile, "semantic_count_1")).toBe(true);
    expect(await budget.admitDispatch(id, actor, profile, "semantic_count_1", async () => true)).toBe("admitted");
    await budget.recordOperationalStep(id, "semantic_count_1", { http: 200, elapsedMs: 1, countedInput });
    expect(await budget.claimOperationalStep(id, profile, "semantic_1")).toBe(false);
    await budget.settleOperational(id, "incomplete", 2);
    expect((await rightResult(id)).rows[0]).toMatchObject({ state: "settled", charged_nanos: "0", counted_input: countedInput ?? null });
    expect(await budget.reserve(actor, id, profile, "semantic")).toBe("duplicate");
    expect(await budget.reserve(actor, randomUUID(), profile, "semantic")).toBe("reserved");
  });

  it.each([4360, 5870, 5871])("applies the cumulative journal guard to a final count of %s", async finalCount => {
    const id = randomUUID(), actor = randomUUID(), budget = ledger(first, 3);
    expect(await budget.reserve(actor, id, profile, "semantic")).toBe("reserved");
    const counts = [1433, 2697, finalCount];
    for (const [index, step] of semanticSteps.slice(0, 5).entries()) {
      expect(await budget.claimOperationalStep(id, profile, step)).toBe(true);
      expect(await budget.admitDispatch(id, actor, profile, step, async () => true)).toBe("admitted");
      const input = counts[Math.floor(index / 2)]!;
      await budget.recordOperationalStep(id, step, { http: 200, elapsedMs: 1,
        ...(index % 2 ? { usage: { ...usage, input } } : { countedInput: input }) });
    }
    const permitted = finalCount <= 5870;
    expect(await budget.claimOperationalStep(id, profile, "semantic_3")).toBe(permitted);
    if (permitted) {
      expect(await budget.admitDispatch(id, actor, profile, "semantic_3", async () => true)).toBe("admitted");
      await budget.recordOperationalStep(id, "semantic_3", { http: 200, elapsedMs: 1,
        usage: { ...usage, input: finalCount } });
    }
    await budget.settleOperational(id, permitted ? "answered" : "incomplete", 20);
    const { rows: [row] } = await rightResult(id);
    expect(row).toMatchObject({ state: "settled", reserved_nanos: String(semanticReservation),
      input_tokens: 4130 + (permitted ? finalCount : 0), charged_nanos: permitted ? "11100000" : "7400000" });
    expect(row.steps.filter((step: { step: string }) => step.step.startsWith("semantic_count_"))
      .every((step: { nanos: number }) => step.nanos === 0)).toBe(true);
  });

  it.each(["semantic_count_2", "semantic_3"] as const)("rechecks authorization before sending %s", async affected => {
    const actor = randomUUID(), id = randomUUID();
    const authority = ledger(first, 3), gate = barrier();
    const secondProcess = ledger(second, 3, sql => sql.includes("AS dispatch_match") ? gate.pause() : Promise.resolve());
    await first.query("INSERT INTO semantic_scope VALUES ($1,true)", [actor]);
    expect(await authority.reserve(actor, id, profile, "semantic")).toBe("reserved");
    for (const step of semanticSteps.slice(0, semanticSteps.indexOf(affected))) await complete(authority, actor, id, step);
    expect(await secondProcess.claimOperationalStep(id, profile, affected)).toBe(true);
    const pending = secondProcess.admitDispatch(id, actor, profile, affected, async () =>
      !!(await first.query("SELECT 1 FROM semantic_scope WHERE actor=$1 AND eligible", [actor])).rowCount);
    try {
      await Promise.race([gate.waiting, pending.then(() => { throw new Error("No admission barrier"); })]);
      await first.query("UPDATE semantic_scope SET eligible=false WHERE actor=$1", [actor]);
    } finally { gate.release(); }
    expect(await pending).toBe("access_changed");
    await secondProcess.cancelUndispatched(id, affected, "access_changed");
    await secondProcess.settleOperational(id, "access_changed", 10);
    expect((await rightResult(id)).rows[0].steps.at(-1)).toMatchObject({ dispatch: "not_sent", nanos: 0 });
  });

  it("blocks dispatching a claimed stage on a connection without the synthetic marker", async () => {
    const actor = randomUUID(), id = randomUUID();
    const wrongScope = new Pool({ connectionString: semanticLab, options: "-c bh103.ai_help_v3_synthetic=off" });
    try {
      expect(await ledger(first, 3).reserve(actor, id, profile, "semantic")).toBe("reserved");
      const scoped = ledger(wrongScope, 3);
      expect(await scoped.semanticReady()).toBe(false);
      expect(await scoped.claimOperationalStep(id, profile, "semantic_count_1")).toBe(true);
      expect(await scoped.admitDispatch(id, actor, profile, "semantic_count_1", async () => true)).toBe("disabled");
      await scoped.cancelUndispatched(id, "semantic_count_1", "disabled");
      await scoped.settleOperational(id, "disabled", 1);
      expect((await rightResult(id)).rows[0]).toMatchObject({ state: "settled", charged_nanos: "0" });
    } finally { await wrongScope.end(); }
  });

  it("holds uncertain usage on restart and stops further turns when the shared lab envelope is exhausted", async () => {
    const firstActor = randomUUID();
    const left = ledger(first, 3), right = ledger(second, 3);
    const requests = Array.from({ length: 7 }, (_, i) => ({ actor: i ? randomUUID() : firstActor, id: randomUUID() }));
    const outcomes = await Promise.all(requests.map(({ actor, id }, i) => (i % 2 ? left : right).reserve(actor, id, profile, "semantic")));
    expect(outcomes.filter(item => item === "reserved")).toHaveLength(Math.floor(semanticLabBudget / semanticReservation));
    const { actor, id } = requests[outcomes.indexOf("reserved")]!;
    await complete(left, actor, id, "semantic_count_1");
    expect(await left.claimOperationalStep(id, profile, "semantic_1")).toBe(true);
    expect(await left.admitDispatch(id, actor, profile, "semantic_1", async () => true)).toBe("admitted");
    await left.settleOperational(id, "timeout", 35_000, true);
    expect((await rightResult(id)).rows[0]).toMatchObject({
      state: "unknown", charged_nanos: null, reserved_nanos: String(semanticReservation),
    });
    const restart = new Pool({ connectionString: semanticLab });
    try {
      expect(await ledger(restart, 3).reserve(actor, randomUUID(), profile, "semantic")).toBe("busy");
      expect(await ledger(restart, 3).reserve(randomUUID(), randomUUID(), profile, "semantic")).toBe("budget");
    } finally { await restart.end(); }
  });

  function rightResult(id: string) {
    return second.query("SELECT * FROM ai_help.phase3_attempts WHERE request_id=$1", [id]);
  }
});
