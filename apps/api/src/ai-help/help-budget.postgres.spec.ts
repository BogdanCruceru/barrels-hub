import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseTransaction } from "../database/database.service";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { HelpBudget } from "./help-budget";
import { configuredHelpProfile, helpReservation, nanoUsd } from "./help-provider";

const sourceConnectionString = process.env.BH103_AI_HELP_POSTGRES_URL;
const harness = new PostgresTestHarness({ prefixRoot: "bh103_ai", sourceConnectionString, allowRemote: false });
const profile = configuredHelpProfile({})!;
const marker = "SELECT current_setting('bh103.disposable_cluster', true) AS disposable";
let fixture: CreatedPostgresTestDatabase;
let first: Pool;
let second: Pool;

function ledger(pool: Pool): HelpBudget {
  const query: DatabaseTransaction["query"] = (text, values) => pool.query(text, values ? [...values] : undefined);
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
  });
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
    const row = (await second.query("SELECT state, charged_nanos, reasoning_tokens FROM ai_help.attempts WHERE request_id = $1", [id])).rows[0];
    expect(row).toEqual({ state: "settled", charged_nanos: "3100000", reasoning_tokens: 70 });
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
