import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeIdentifier, escapeLiteral, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { HelpBudget } from "./help-budget";
import type { HostedHelpBinding } from "./hosted-help-config";
import { semanticReservation, semanticSteps } from "./operational-limits";
import { configuredHelpProfile } from "./help-provider";
import { AiHelpQuality } from "./help-quality";

const sourceConnectionString = process.env.BH103_AI_HELP_POSTGRES_URL;
const harness = new PostgresTestHarness({ prefixRoot: "bh103_ai", sourceConnectionString, allowRemote: false });
const profile = configuredHelpProfile({})!;
const staff = randomUUID();
const manager = randomUUID();
const outsider = randomUUID();
const binding = "devtest-hosted-normal-use-fixture";
const suffix = randomUUID().replaceAll("-", "");
const owner = "normal_owner_" + suffix;
const runtime = "normal_runtime_" + suffix;
const operator = "normal_operator_" + suffix;
const postgresRole = (role: string) => escapeIdentifier(role);
const utcMonth = "date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC')::date";

function migration(file: string, values: Record<string, string>) {
  return readFileSync(join(__dirname, file), "utf8").replace(/^\\set[^\n]*\n/gm, "")
    .replace(/:(["'])([a-z_]+)\1/g, (_match, quote: string, key: string) => {
      const value = values[key];
      if (value === undefined) throw new Error("Missing migration input " + key);
      return quote === "'" ? escapeLiteral(value) : escapeIdentifier(value);
    });
}

describe.skipIf(!sourceConnectionString)("hosted normal AI use on the disposable PostgreSQL primary", () => {
  let db: CreatedPostgresTestDatabase;
  let admin: Pool;
  let first: Pool;
  let second: Pool;
  let quality: AiHelpQuality;
  let qualityConfig: ConstructorParameters<typeof AiHelpQuality>[0];
  const qualityKey = "isolated-ai-quality-test-key";
  const rolesCreated: string[] = [];

  beforeAll(async () => {
    if (!sourceConnectionString || !harness.target.allowed) throw Error("Local synthetic PostgreSQL required");
    const source = new Pool({ connectionString: sourceConnectionString });
    try {
      expect((await source.query("SELECT current_setting('bh103.disposable_cluster', true) AS disposable")).rows[0])
        .toEqual({ disposable: "on" });
    } finally { await source.end(); }
    await harness.ensureDisposableClusterRoles();
    db = await harness.createDatabase("bh103_ai_normal");
    admin = new Pool({ connectionString: db.connectionString });
    for (const role of [owner, runtime, operator]) {
      await admin.query("CREATE ROLE " + postgresRole(role) + " NOLOGIN");
      rolesCreated.push(role);
    }
    await admin.query("GRANT CREATE ON DATABASE " + escapeIdentifier(db.databaseName) + " TO " + postgresRole(owner));
    // The existing migration checks only the metadata needed to recognize LEGACY v24.
    await admin.query("CREATE TABLE public.schema_migrations(version integer); INSERT INTO public.schema_migrations SELECT generate_series(1,24); " +
      "CREATE TABLE public.schema_initialization(origin text); INSERT INTO public.schema_initialization VALUES ('LEGACY')");
    const inputs = {
      target_db: db.databaseName, instance_binding: binding, migration_role: owner, runtime_role: runtime, operator_role: operator,
      staff_user: staff, manager_user: manager, staff_guide: "a".repeat(64), staff_operational: "b".repeat(64),
      manager_guide: "c".repeat(64), manager_operational: "d".repeat(64), baseline_month: "2026-01-01", baseline_nanos: "100",
    };
    await admin.query(migration("hosted-schema-v1.sql", inputs));
    // A prior qualification receipt must survive the additive migration.
    await admin.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos) " +
      "VALUES($1,$2,'settled','gpt-6.2-sol','high',100,99)", [randomUUID(), staff]);
    await admin.query(migration("hosted-normal-use-v1.sql", inputs));
    await admin.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos,budget_scope) " +
      "VALUES($1,$2,'settled','gpt-6.2-sol','high',100,87,'normal')", [randomUUID(), manager]);
    await admin.query(migration("hosted-active-accounts-v1.sql", inputs));
    expect((await admin.query("SELECT budget_scope, charged_nanos FROM ai_help.phase3_attempts ORDER BY budget_scope")).rows)
      .toEqual([{ budget_scope: "normal", charged_nanos: "87" }, { budget_scope: "qualification", charged_nanos: "99" }]);
    expect((await admin.query("SELECT enabled, normal_all_active, normal_user_ids, normal_context_versions, " +
      "normal_baseline_month::text, normal_baseline_nanos FROM ai_help.control WHERE singleton")).rows).toEqual([
      { enabled: false, normal_all_active: true, normal_user_ids: [], normal_context_versions: {},
        normal_baseline_month: inputs.baseline_month, normal_baseline_nanos: inputs.baseline_nanos },
    ]);
    const tablesBefore = (await admin.query("SELECT relname FROM pg_class WHERE relnamespace='ai_help'::regnamespace AND relkind='r' ORDER BY relname")).rows;
    await admin.query(migration("hosted-quality-v11.sql", inputs));
    expect((await admin.query("SELECT relname FROM pg_class WHERE relnamespace='ai_help'::regnamespace AND relkind='r' ORDER BY relname")).rows)
      .toEqual([...tablesBefore, { relname: "quality_turns" }].sort((a, b) => a.relname.localeCompare(b.relname)));
    expect((await admin.query("SELECT version FROM ai_help.schema_revision")).rows).toEqual([{ version: 1 }]);
    expect((await admin.query("SELECT budget_scope, charged_nanos FROM ai_help.phase3_attempts ORDER BY budget_scope")).rows)
      .toEqual([{ budget_scope: "normal", charged_nanos: "87" }, { budget_scope: "qualification", charged_nanos: "99" }]);
    expect((await admin.query("SELECT enabled, normal_all_active, normal_baseline_nanos FROM ai_help.control WHERE singleton")).rows)
      .toEqual([{ enabled: false, normal_all_active: true, normal_baseline_nanos: inputs.baseline_nanos }]);
    first = new Pool({ connectionString: db.connectionString, options: "-c role=" + runtime });
    second = new Pool({ connectionString: db.connectionString, options: "-c role=" + runtime });
    const runtimeUrl = new URL(db.connectionString);
    runtimeUrl.searchParams.set("options", "-c role=" + runtime);
    qualityConfig = { ledgerUrl: runtimeUrl.toString(), database: db.databaseName, instance: binding };
    quality = new AiHelpQuality(qualityConfig, qualityKey);
    expect(await quality.available()).toBe(true);
    expect((await first.query("SELECT current_user AS role")).rows).toEqual([{ role: runtime }]);
    expect(await ledger(first).enabled(profile)).toBe(false);
  }, 20_000);

  beforeEach(async () => {
    await admin.query("TRUNCATE ai_help.reconciliation, ai_help.phase3_attempts, ai_help.attempts, ai_help.quality_turns");
    await admin.query("UPDATE ai_help.control SET enabled=true, " +
      "normal_baseline_month=NULL, normal_baseline_nanos=0 WHERE singleton");
  });

  afterAll(async () => {
    if (!db || !sourceConnectionString) return;
    try {
      await harness.closeAndDrop(db, [quality, ...[first, second, admin].map(pool => pool &&
        ({ onApplicationShutdown: () => pool.end() }))]);
    } finally {
      const source = new Pool({ connectionString: sourceConnectionString });
      try { for (const role of rolesCreated.reverse()) await source.query("DROP ROLE " + postgresRole(role)); }
      finally { await source.end(); }
    }
  });

  function ledger(pool: Pool, bindingFlags: Partial<HostedHelpBinding> = {}) {
    return new HelpBudget({
      query: (text, args) => pool.query(text, args && [...args]),
      async transaction(work) {
        const connection = await pool.connect();
        try {
          await connection.query("BEGIN");
          const result = await work({ query: (text, args) => connection.query(text, args && [...args]) });
          await connection.query("COMMIT");
          return result;
        } catch (error) {
          await connection.query("ROLLBACK");
          throw error;
        } finally { connection.release(); }
      },
    }, 3, { database: db.databaseName, instance: binding, ...bindingFlags });
  }

  it("qualifies the Client Production migration, runtime privileges and shared 5/50 USD caps", async () => {
    const client = await harness.createDatabase("bh103_ai_client");
    const clientAdmin = new Pool({ connectionString: client.connectionString });
    const clientRuntime = "ai_help_runtime";
    const runtimeConnection = new Pool({ connectionString: client.connectionString, options: "-c role=" + clientRuntime });
    const instance = "client-hvpvodjhmmqklrgshwsw";
    const clientBudget = ledger(runtimeConnection, { database: client.databaseName, instance, clientProduction: true });
    const legacy = "CREATE TABLE public.schema_migrations(version integer); " +
      "INSERT INTO public.schema_migrations SELECT generate_series(1,24); " +
      "CREATE TABLE public.schema_initialization(origin text); INSERT INTO public.schema_initialization VALUES ('LEGACY')";
    const addCharge = "INSERT INTO ai_help.phase3_attempts " +
      "(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos,started_at,finished_at,budget_scope) " +
      "VALUES($1,$2,'settled','gpt-6.2-sol','high',$3,$3,$4,$4,'normal')";
    let createdRole = false;
    try {
      await clientAdmin.query("CREATE ROLE " + postgresRole(clientRuntime) + " NOLOGIN");
      createdRole = true;
      await clientAdmin.query("GRANT CREATE ON DATABASE " + escapeIdentifier(client.databaseName) + " TO " + postgresRole(owner));
      await clientAdmin.query(legacy);
      const inputs = { target_db: client.databaseName, instance_binding: instance,
        migration_role: owner, runtime_role: clientRuntime, operator_role: operator };
      await clientAdmin.query(migration("hosted-schema-v1.sql", inputs));
      await clientAdmin.query(migration("hosted-client-production-v1.sql", inputs));
      expect((await clientAdmin.query("SELECT enabled, normal_all_active, normal_baseline_nanos FROM ai_help.control")).rows)
        .toEqual([{ enabled: false, normal_all_active: true, normal_baseline_nanos: "0" }]);
      expect((await runtimeConnection.query("SELECT row_security_active('ai_help.phase3_attempts') AS rls, " +
        "has_column_privilege(current_user, 'ai_help.control', 'enabled', 'UPDATE') AS switch, " +
        "has_table_privilege(current_user, 'public.schema_migrations', 'SELECT') AS migrations")).rows)
        .toEqual([{ rls: true, switch: false, migrations: false }]);
      expect(await clientBudget.enabled(profile)).toBe(false);
      await clientAdmin.query("UPDATE ai_help.control SET enabled=true, normal_baseline_month=" + utcMonth +
        ", normal_baseline_nanos=21000000000 WHERE singleton");
      const laterAccount = randomUUID();
      const request = randomUUID();
      expect(await clientBudget.reserve(laterAccount, request, profile, true)).toBe("reserved");
      await clientBudget.settleOperational(request, "local_fixture", 1);
      const now = new Date();
      await clientAdmin.query(addCharge, [randomUUID(), staff, "5000000000", now]);
      expect(await clientBudget.reserve(laterAccount, randomUUID(), profile, true)).toBe("budget");
      await clientAdmin.query("UPDATE ai_help.phase3_attempts SET started_at=statement_timestamp()-interval '2 months', " +
        "finished_at=statement_timestamp()-interval '2 months' WHERE user_id=$1", [staff]);
      await clientAdmin.query("UPDATE ai_help.control SET normal_baseline_nanos=50000000000 WHERE singleton");
      expect(await clientBudget.reserve(laterAccount, randomUUID(), profile, true)).toBe("budget");
      await clientAdmin.query("UPDATE ai_help.control SET enabled=false WHERE singleton");
      expect(await clientBudget.reserve(laterAccount, randomUUID(), profile, true)).toBe("disabled");
    } finally {
      try {
        await harness.closeAndDrop(client, [clientAdmin, runtimeConnection].map(pool => ({
          onApplicationShutdown: () => pool.end(),
        })));
      } finally {
        if (createdRole) await admin.query("DROP ROLE " + postgresRole(clientRuntime));
      }
    }
  });

  it("stores only pseudonymous turn data and reconciles repeated or concurrent votes across connections", async () => {
    const input = { requestId: randomUUID(), screen: "tasks" as const, contextVersion: "a".repeat(64), question: "fixture question" };
    const reply = { requestId: input.requestId, status: "answered" as const, text: "fixture private text", sources: [] };
    const id = await quality.capture(input, staff, reply, false, 201, true);
    expect(id).toBeTruthy();
    expect(await quality.capture(input, staff, reply, false, 201, true)).toBeUndefined();
    const next = { ...input, requestId: randomUUID() };
    expect(await quality.capture(next, staff, { ...reply, requestId: next.requestId }, true, 202, true)).not.toBe(id);
    const persisted = await admin.query("SELECT * FROM ai_help.quality_turns ORDER BY duration_ms");
    expect(persisted.rowCount).toBe(2);
    expect(persisted.rows.map(row => row.output_route)).toEqual(["local", "gpt"]);
    expect(JSON.stringify(persisted.rows)).not.toContain(staff);
    expect(JSON.stringify(persisted.rows)).not.toContain(input.requestId);
    expect(JSON.stringify(persisted.rows)).not.toContain("fixture");
    expect((await first.query("SELECT id FROM ai_help.quality_turns")).rows).toEqual([]);
    await expect(first.query("SELECT category FROM ai_help.quality_turns")).rejects.toMatchObject({ code: "42501" });
    await expect(first.query("DELETE FROM ai_help.quality_turns")).rejects.toMatchObject({ code: "42501" });
    const unauthorized = await admin.query("SELECT has_any_column_privilege('authenticated','ai_help.quality_turns','SELECT') AS read, " +
      "has_function_privilege('anon','ai_help.quality_rollup(date,text)','EXECUTE') AS rollup");
    expect(unauthorized.rows).toEqual([{ read: false, rollup: false }]);
    await expect(quality.vote(outsider, id!, { vote: "positive", reason: null, revision: 0 })).rejects.toMatchObject({ status: 404 });

    const noReason = { vote: "negative", reason: null, revision: 0 } as const;
    expect(await quality.vote(staff, id!, noReason)).toEqual({ ...noReason, revision: 1, applied: true });
    const secondAPI = new AiHelpQuality(qualityConfig, qualityKey);
    try {
      expect(await secondAPI.vote(staff, id!, noReason)).toEqual({ ...noReason, revision: 1, applied: true });
      const outcomes = await Promise.all([
        quality.vote(staff, id!, { vote: "positive", reason: null, revision: 1 }),
        secondAPI.vote(staff, id!, { vote: "negative", reason: "slow", revision: 1 }),
      ]);
      expect(outcomes.map(outcome => outcome.applied).sort()).toEqual([false, true]);
      expect(outcomes.every(outcome => outcome.revision === 2)).toBe(true);
      expect(await quality.vote(staff, id!, { vote: null, reason: null, revision: 2 }))
        .toEqual({ vote: null, reason: null, revision: 3, applied: true });
    } finally { await secondAPI.onApplicationShutdown(); }

    await admin.query("UPDATE ai_help.quality_turns SET created_at=now()-INTERVAL '91 days' WHERE id=$1", [id]);
    await expect(quality.vote(staff, id!, noReason)).rejects.toMatchObject({ status: 404 });
    expect((await admin.query("DELETE FROM ai_help.quality_turns WHERE created_at<now()-INTERVAL '90 days'")).rowCount).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM ai_help.quality_turns")).rows).toEqual([{ n: 1 }]);
  });

  it("leaves an unavailable quality write bounded and accepts a later independent turn", async () => {
    const input = { requestId: randomUUID(), screen: "home" as const, contextVersion: "a".repeat(64), question: "fixture" };
    const reply = { requestId: input.requestId, status: "answered" as const, text: "fixture", sources: [] };
    const lock = await admin.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("LOCK TABLE ai_help.quality_turns IN ACCESS EXCLUSIVE MODE");
      const started = performance.now();
      expect(await quality.capture(input, staff, reply, false, 1, true)).toBeUndefined();
      expect(performance.now() - started).toBeLessThan(1_750);
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    const next = { ...input, requestId: randomUUID() };
    expect(await quality.capture(next, staff, { ...reply, requestId: next.requestId }, false, 1, true)).toBeTruthy();
    expect((await admin.query("SELECT count(*)::int AS n FROM ai_help.quality_turns")).rows).toEqual([{ n: 1 }]);
    expect((await admin.query("SELECT count(*)::int AS n FROM ai_help.phase3_attempts")).rows).toEqual([{ n: 0 }]);
  });

  it("releases qualifying samples and keeps settled cost separate from reservations on the same ledger", async () => {
    const input = { requestId: randomUUID(), screen: "home" as const, contextVersion: "a".repeat(64), question: "fixture" };
    await quality.capture(input, staff, undefined, false, 1, false);
    const tagged = await admin.query<{ identity_epoch: string }>("SELECT identity_epoch FROM ai_help.quality_turns");
    const epoch = tagged.rows[0]!.identity_epoch;
    await admin.query("TRUNCATE ai_help.quality_turns");
    await admin.query(`
      INSERT INTO ai_help.quality_turns(actor_tag,turn_tag,identity_epoch,created_at,category,outcome,output_route,duration_ms,feedback_offered,vote,reason)
      SELECT encode(sha256(('actor:'||n)::bytea),'hex'), encode(sha256(n::text::bytea),'hex'), $1, '2026-04-04T12:00:00Z',
        'tasks','complete','local',400,true,
        CASE WHEN n<=12 THEN 'positive' WHEN n<=24 THEN 'negative' END,
        CASE WHEN n>12 AND n<=24 THEN 'slow' END
      FROM generate_series(1,36) n
    `, [epoch]);
    await admin.query(`
      INSERT INTO ai_help.phase3_attempts(request_id,user_id,started_at,model,reasoning,state,reserved_nanos,
        charged_nanos,input_tokens,output_tokens,budget_scope)
      SELECT gen_random_uuid(),gen_random_uuid(),'2026-04-04T12:00:00Z','gpt-6.2-sol','high',
        CASE WHEN n<=12 THEN 'settled' ELSE 'unknown' END, 15000000,
        CASE WHEN n<=12 THEN 1200000 END, CASE WHEN n<=12 THEN 110 END, CASE WHEN n<=12 THEN 45 END, 'normal'
      FROM generate_series(1,24) n`);
    const value = await quality.analytics(7, true, ledger(first).limits, new Date("2026-04-05T05:30:00Z"));
    expect(value).toMatchObject({
      requests: 36, categories: { tasks: 36 }, routes: { local: 36 }, latency: { sample: 36, median: "250 ms–1 s" },
      consumption: { settledNanos: [10_000_000, 19_999_999], outstandingNanos: [180_000_000, 189_999_999],
        inputTokens: [1_000, 1_999], outputTokens: [0, 999] },
    });

    // Reconciliation after the publication cutoff cannot reveal a change in the closed interval.
    await admin.query(`
      UPDATE ai_help.phase3_attempts SET state='settled',charged_nanos=14000000,finished_at='2026-04-05T05:10:00Z'
      WHERE state='unknown'`);
    expect((await quality.analytics(7, true, ledger(first).limits, new Date("2026-04-05T10:00:00Z"))).consumption).toEqual(value.consumption);

    await admin.query(`
      INSERT INTO ai_help.quality_turns(actor_tag,turn_tag,identity_epoch,created_at,category,outcome,output_route,duration_ms,feedback_offered)
      VALUES (repeat('f',64),repeat('c',64),repeat('e',64),'2026-03-20T12:00:00Z','reports','complete','gpt',10,false)`);
    expect((await quality.analytics(30, true, ledger(first).limits, new Date("2026-04-05T10:00:00Z"))).requests).toBe(36);
    await admin.query(`
      INSERT INTO ai_help.quality_turns(actor_tag,turn_tag,identity_epoch,created_at,category,outcome,output_route,duration_ms,feedback_offered)
      VALUES (repeat('f',64),repeat('d',64),$1,'2026-03-20T12:00:00Z','reports','complete','gpt',10,false)`, [epoch]);
    for (const days of [7, 30] as const) {
      expect(await quality.analytics(days, true, ledger(first).limits, new Date("2026-04-05T05:30:00Z")))
        .toMatchObject({ requests: null, categories: null, routes: null, generationEnabled: true });
    }
  });

  it("adopts later authenticated principals on the same ledger and enforces the operator stop", async () => {
    const budget = ledger(first);
    // Canonical authentication supplies this principal to the ledger. It needs no ledger entry.
    const newPrincipal = randomUUID();
    const insert = "INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,budget_scope) " +
      "VALUES($1,$2,'counting','gpt-6.2-sol','high',100,$3)";
    await expect(first.query(insert, [randomUUID(), newPrincipal, "qualification"])).rejects.toMatchObject({ code: "42501" });
    await expect(first.query("UPDATE ai_help.control SET normal_all_active=false")).rejects.toMatchObject({ code: "42501" });
    const id = randomUUID();
    expect(await budget.enabled(profile)).toBe(true);
    expect(await budget.reserve(newPrincipal, id, profile)).toBe("reserved");
    expect(await ledger(second).reserve(manager, randomUUID(), profile, true)).toBe("reserved");
    expect((await admin.query("SELECT budget_scope FROM ai_help.phase3_attempts")).rows)
      .toEqual([{ budget_scope: "normal" }, { budget_scope: "normal" }]);
    expect(await budget.claimOperationalStep(id, profile, "guide_count")).toBe(true);
    expect(await budget.admitDispatch(id, newPrincipal, profile, "guide_count", async () => true)).toBe("admitted");
    await budget.recordOperationalStep(id, "guide_count", { http: 200, elapsedMs: 1, countedInput: 200 });
    expect(await budget.claimOperationalStep(id, profile, "guide")).toBe(true);
    await admin.query("UPDATE ai_help.control SET enabled=false WHERE singleton");
    expect(await budget.admitDispatch(id, newPrincipal, profile, "guide", async () => true)).toBe("disabled");
    expect(await budget.reserve(staff, randomUUID(), profile)).toBe("disabled");
    await expect(first.query(insert, [randomUUID(), staff, "normal"])).rejects.toMatchObject({ code: "42501" });
  });

  it.each([
    { target: "Development/Test", profileFlags: {}, month: 20e9 },
    { target: "Client Production", profileFlags: { clientProduction: true as const }, month: 50e9 },
  ])("enforces and displays the same monthly limit for $target", async ({ profileFlags, month }) => {
    const budget = ledger(first, profileFlags);
    expect(budget.limits).toEqual({ dayNanos: 5e9, monthNanos: month });
    await admin.query("UPDATE ai_help.control SET normal_baseline_month=" + utcMonth + ", normal_baseline_nanos=20000000000");
    const id = randomUUID();
    expect(await budget.reserve(staff, id, profile)).toBe(month > 20e9 ? "reserved" : "budget");
    if (month > 20e9) await budget.settleOperational(id, "disabled", 0);
    expect(await quality.analytics(7, true, budget.limits)).toMatchObject({ limits: budget.limits });
    expect(await quality.analytics(30, true, budget.limits)).toMatchObject({ limits: budget.limits });
    if (month > 20e9) {
      // The shared fixture uses the older baseline column. Model later monthly usage in the ledger.
      for (let entry = 0; entry < 6; entry++) {
        await admin.query(`INSERT INTO ai_help.phase3_attempts
          (request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos,started_at,finished_at,budget_scope)
          VALUES ($1,$2,'settled','gpt-6.2-sol','high',5000000000,5000000000,
            (${utcMonth}::timestamp AT TIME ZONE 'UTC'),(${utcMonth}::timestamp AT TIME ZONE 'UTC'),'normal')`,
        [randomUUID(), outsider]);
      }
    }
    expect(await budget.reserve(staff, randomUUID(), profile)).toBe("budget");
    expect(await budget.reserve(staff, randomUUID(), profile, "semantic")).toBe("disabled");
  });

  it.each([
    [{}, 20e9], [{ clientProduction: true }, 50e9],
  ] as const)("posts only billable usage under instance binding %j", async (bindingFlags, monthlyCap) => {
    const budget = ledger(first, bindingFlags);
    expect(budget.limits).toEqual({ dayNanos: 5e9, monthNanos: monthlyCap });
    const id = randomUUID();
    expect(await budget.reserve(staff, id, profile)).toBe("reserved");
    expect(await budget.claimOperationalStep(id, profile, "guide_count")).toBe(true);
    expect(await budget.admitDispatch(id, staff, profile, "guide_count", async () => true)).toBe("admitted");
    await budget.recordOperationalStep(id, "guide_count", { http: 200, elapsedMs: 1, countedInput: 340 });
    expect(await budget.claimOperationalStep(id, profile, "guide")).toBe(true);
    expect(await budget.admitDispatch(id, staff, profile, "guide", async () => true)).toBe("admitted");
    await budget.recordOperationalStep(id, "guide", { http: 200, elapsedMs: 2,
      usage: { input: 350, output: 100, reasoning: 30, estimatedNanos: 1_700_000 } });
    await budget.settleOperational(id, "answered", 4);
    expect((await admin.query("SELECT charged_nanos,counted_input,input_tokens,output_tokens,response_nanos FROM ai_help.phase3_attempts WHERE request_id=$1", [id])).rows[0])
      .toEqual({ charged_nanos: "1700000", counted_input: 340, input_tokens: 350, output_tokens: 100, response_nanos: "1700000" });
  });

  it("counts reservations across users before either can exceed the shared UTC day", async () => {
    const settled = "INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos,started_at,finished_at) " +
      "VALUES($1,$2,'settled','gpt-6.2-sol','high',4900000000,4900000000,statement_timestamp()-interval '1 day',statement_timestamp())";
    await admin.query(settled, [randomUUID(), outsider]);
    const results = await Promise.all([
      ledger(first).reserve(staff, randomUUID(), profile),
      ledger(second).reserve(manager, randomUUID(), profile),
    ]);
    expect(results.sort()).toEqual(["budget", "reserved"]);
    expect((await admin.query("SELECT count(*)::int AS qualification FROM ai_help.phase3_attempts WHERE budget_scope='qualification'")).rows[0])
      .toEqual({ qualification: 1 });
  });

  it("retains the open-month history and outstanding reservations across UTC periods", async () => {
    await admin.query("UPDATE ai_help.control SET normal_baseline_month=" + utcMonth + ", normal_baseline_nanos=19900000000");
    const id = randomUUID();
    expect(await ledger(first).reserve(staff, id, profile)).toBe("reserved");
    await admin.query("UPDATE ai_help.phase3_attempts SET started_at=statement_timestamp()-interval '2 months', state='unknown' WHERE request_id=$1", [id]);
    expect(await ledger(second).reserve(manager, randomUUID(), profile)).toBe("budget");
    await admin.query("UPDATE ai_help.phase3_attempts SET state='settled', charged_nanos=0 WHERE request_id=$1", [id]);
    expect(await ledger(second).reserve(manager, randomUUID(), profile)).toBe("reserved");
  });

  it("retains the qualification history and rejects a paid dispatch after the turn's UTC day", async () => {
    await admin.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,charged_nanos,started_at) " +
      "VALUES($1,$2,'settled','gpt-6.2-sol','high',5000000000,5000000000,statement_timestamp()-interval '2 months')",
    [randomUUID(), outsider]);
    const budget = ledger(first);
    const id = randomUUID();
    expect(await budget.reserve(staff, id, profile, true)).toBe("reserved");
    expect(await budget.claimOperationalStep(id, profile, "route_count")).toBe(true);
    await admin.query("UPDATE ai_help.phase3_attempts SET started_at=statement_timestamp()-interval '1 day' WHERE request_id=$1", [id]);
    expect(await budget.admitDispatch(id, staff, profile, "route_count", async () => true)).toBe("disabled");
    await budget.cancelUndispatched(id, "route_count", "disabled");
    await budget.settleOperational(id, "disabled", 1);
    expect((await admin.query("SELECT state, charged_nanos FROM ai_help.phase3_attempts WHERE request_id=$1", [id])).rows[0])
      .toEqual({ state: "settled", charged_nanos: "0" });
  });

  it("reconciles an uncertain sixth stage through the existing restricted operator procedure", async () => {
    const extension = readFileSync(join(__dirname, "hosted-semantic-ledger-v3.sql"), "utf8")
      .match(/ALTER TABLE ai_help\.phase3_attempts[\s\S]+?(?=\r?\nCOMMIT;)/)?.[0];
    if (!extension) throw new Error("Missing test journal constraint");
    // Install only the CHECK in this disposable hosted-policy fixture to exercise the shipped reconciliation procedure.
    await admin.query("UPDATE ai_help.control SET enabled=false WHERE singleton");
    await admin.query(extension);
    const id = randomUUID();
    const evidence = semanticSteps.map((step, index) => index < 5
      ? { step, started: "fixture", finished: "fixture", nanos: 1_000_000 } : { step, started: "fixture" });
    await admin.query("INSERT INTO ai_help.phase3_attempts(request_id,user_id,state,model,reasoning,reserved_nanos,steps,budget_scope) " +
      "VALUES($1,$2,'unknown','gpt-6.2-sol','high',$3,$4::jsonb,'normal')", [id, staff, semanticReservation, JSON.stringify(evidence)]);
    const operation = new Pool({ connectionString: db.connectionString, options: "-c role=" + operator });
    try {
      await expect(first.query("SELECT ai_help.reconcile_attempt($1,'provider_reconciled','audit_synthetic_v3',$2)", [id, 6_000_000]))
        .rejects.toMatchObject({ code: "42501" });
      await expect(operation.query("SELECT ai_help.reconcile_attempt($1,'not_sent','audit_synthetic_v3')", [id]))
        .rejects.toThrow("Insufficient evidence");
      await expect(operation.query("SELECT ai_help.reconcile_attempt($1,'provider_reconciled','audit_synthetic_v3',$2)", [id, 4_000_000]))
        .rejects.toThrow("Insufficient evidence");
      await expect(operation.query("SELECT ai_help.reconcile_attempt($1,'provider_reconciled','audit_synthetic_v3',$2)", [id, 6_000_000]))
        .resolves.toMatchObject({ rows: [{ reconcile_attempt: "6000000" }] });
      expect((await operation.query("SELECT state,charged_nanos,steps FROM ai_help.phase3_attempts WHERE request_id=$1", [id])).rows)
        .toEqual([{ state: "settled", charged_nanos: "6000000", steps: evidence }]);
    } finally { await operation.end(); }
  });

});
