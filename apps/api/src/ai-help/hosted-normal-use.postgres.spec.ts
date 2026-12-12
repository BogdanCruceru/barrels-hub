import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeIdentifier, escapeLiteral, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { HelpBudget } from "./help-budget";
import type { HostedHelpBinding } from "./hosted-help-config";
import { configuredHelpProfile } from "./help-provider";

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
  const rolesCreated: string[] = [];

  beforeAll(async () => {
    if (!sourceConnectionString || !harness.target.allowed) throw Error("Local synthetic PostgreSQL required");
    const source = new Pool({ connectionString: sourceConnectionString });
    try {
      expect((await source.query("SELECT current_setting('bh103.disposable_cluster', true) AS disposable")).rows[0])
        .toEqual({ disposable: "on" });
    } finally { await source.end(); }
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
    first = new Pool({ connectionString: db.connectionString, options: "-c role=" + runtime });
    second = new Pool({ connectionString: db.connectionString, options: "-c role=" + runtime });
    expect((await first.query("SELECT current_user AS role")).rows).toEqual([{ role: runtime }]);
    expect(await ledger(first).enabled(profile)).toBe(false);
  }, 20_000);

  beforeEach(async () => {
    await admin.query("TRUNCATE ai_help.reconciliation, ai_help.phase3_attempts, ai_help.attempts");
    await admin.query("UPDATE ai_help.control SET enabled=true, " +
      "normal_baseline_month=NULL, normal_baseline_nanos=0 WHERE singleton");
  });

  afterAll(async () => {
    if (!db || !sourceConnectionString) return;
    try {
      await harness.closeAndDrop(db, [first, second, admin].map(pool => pool &&
        ({ onApplicationShutdown: () => pool.end() })));
    } finally {
      const source = new Pool({ connectionString: sourceConnectionString });
      try { for (const role of rolesCreated.reverse()) await source.query("DROP ROLE " + postgresRole(role)); }
      finally { await source.end(); }
    }
  });

  function ledger(pool: Pool, scope: HostedHelpBinding = { database: db.databaseName, instance: binding }) {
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
    }, 3, scope);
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
});
