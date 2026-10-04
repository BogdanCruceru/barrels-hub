import { randomUUID } from "node:crypto";
import { PassThrough, Writable } from "node:stream";
import { ConfigService } from "@nestjs/config";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { HistoricalV16DatabaseService } from "../../test/historical-v16-database";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import {
  provisionFirstExecutive, readOperatorLine, runFirstExecutiveCommand, type OperatorTerminal,
} from "./create-first-executive";

const validInput = { employeeCode: " First.Admin ", displayName: " First Executive ", secret: "7942" };

function terminalFixture(answers?: Record<string, string>) {
  let text = "";
  const input = Object.assign(new PassThrough(), {
    isTTY: true, isRaw: false,
    setRawMode(value: boolean) { this.isRaw = value; return this; },
  });
  const output = Object.assign(new Writable({
    write(chunk, _encoding, done) {
      const value = String(chunk);
      text += value;
      done();
      if (answers && Object.hasOwn(answers, value)) {
        setImmediate(() => input.write(answers[value] + "\r"));
      }
    },
  }), { isTTY: true, columns: 100, rows: 30 });
  return {
    terminal: { input, output } as unknown as OperatorTerminal,
    input,
    text: () => text,
  };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("first-Executive operator input and output", () => {
  it.each([
    { ...validInput, employeeCode: "a" },
    { ...validInput, employeeCode: "invalid name" },
    { ...validInput, displayName: " x " },
    { ...validInput, secret: "123" },
    { ...validInput, secret: "abcd" },
    { ...validInput, roles: ["STAFF"] },
    { ...validInput, locationIds: [randomUUID()] },
    { ...validInput, active: false },
    { ...validInput, accessConfiguration: { memberships: [], managementScopes: [] } },
  ])("rejects invalid input or operator-selectable authority before database access %#", async (input) => {
    await expect(provisionFirstExecutive(input, {} as DatabaseService, {} as IdentityService, {} as AuditService))
      .rejects.toThrow("invalid_input");
  });

  it("does not echo PIN input or terminal editing; restores raw mode", async () => {
    vi.stubEnv("TERM", "xterm");
    const io = terminalFixture();
    const pending = readOperatorLine(io.terminal, "PIN (hidden): ", true);
    for (const key of "79\u007f942\r") io.input.write(key);
    await expect(pending).resolves.toBe(validInput.secret);
    expect(io.text()).toBe("PIN (hidden): \n");
    expect(io.input.isRaw).toBe(false);
  });

  it("cancels hidden input without echo or leaving the terminal raw", async () => {
    const io = terminalFixture();
    const pending = readOperatorLine(io.terminal, "PIN (hidden): ", true);
    io.input.write(validInput.secret + "\u0003");
    await expect(pending).rejects.toThrow("cancelled");
    expect(io.text()).toBe("PIN (hidden): \n");
    expect(io.input.isRaw).toBe(false);
  });

  it("rejects redirected credential input", async () => {
    const io = terminalFixture();
    io.input.isTTY = false;
    await expect(readOperatorLine(io.terminal, "PIN (hidden): ", true))
      .rejects.toThrow("interactive_terminal_required");
    expect(io.text()).toBe("");
  });

  it("prints help without opening a database or accepting credential arguments", async () => {
    const connect = vi.spyOn(DatabaseService.prototype, "connectExistingPostgres");
    const io = terminalFixture();
    expect(await runFirstExecutiveCommand(io.terminal, ["--help"])).toBe(0);
    expect(await runFirstExecutiveCommand(io.terminal, ["--pin", validInput.secret])).toBe(1);
    expect(io.text()).not.toContain(validInput.secret);
    expect(connect).not.toHaveBeenCalled();
  });

  it("refuses demo configuration before prompting or connecting", async () => {
    vi.stubEnv("DATA_STORE", "postgres");
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/unused_test");
    vi.stubEnv("DEMO_USERS_ENABLED", "true");
    const connect = vi.spyOn(DatabaseService.prototype, "connectExistingPostgres");
    const io = terminalFixture();
    expect(await runFirstExecutiveCommand(io.terminal, [])).toBe(1);
    expect(connect).not.toHaveBeenCalled();
    expect(io.text()).not.toContain("PIN (hidden)");
  });

  it("redacts credentials and raw database errors on command failure", async () => {
    vi.stubEnv("DATA_STORE", "postgres");
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/unused_test");
    vi.stubEnv("DEMO_USERS_ENABLED", "false");
    vi.spyOn(DatabaseService.prototype, "connectExistingPostgres")
      .mockRejectedValue(new Error(`private-connection-detail ${validInput.secret}`));
    const io = terminalFixture({
      "Username: ": validInput.employeeCode,
      "Display name: ": validInput.displayName,
      "PIN (hidden): ": validInput.secret,
    });
    const logs: unknown[][] = [];
    for (const method of ["log", "error", "warn", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...values) => { logs.push(values); });
    }
    expect(await runFirstExecutiveCommand(io.terminal, [])).toBe(1);
    expect(io.text()).toContain("Provisioning failed.");
    expect(io.text()).not.toContain(validInput.secret);
    expect(io.text()).not.toContain("private-connection-detail");
    expect(JSON.stringify(logs)).not.toContain(validInput.secret);
  });
});

const sourceUrl = process.env.BH103_FIRST_EXECUTIVE_POSTGRES_URL;
const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_firstexec", sourceConnectionString: sourceUrl });

describe.skipIf(!harness.target.allowed)("first-Executive provisioning on disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let database: DatabaseService;
  let identity: IdentityService;
  let audit: AuditService;
  const handles: DatabaseService[] = [];

  function handle(): DatabaseService {
    const value = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    handles.push(value);
    return value;
  }
  const provision = (input: unknown = validInput) => provisionFirstExecutive(input, database, identity, audit);

  beforeAll(() => harness.ensureDisposableClusterRoles(), 30_000);
  beforeEach(async () => {
    created = await harness.createDatabase("bh103_firstexec_case");
    const initializer = new HistoricalV16DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    try { await initializer.onModuleInit(); } finally { await initializer.onApplicationShutdown(); }
    database = handle();
    await database.connectExistingPostgres();
    identity = new IdentityService(new ConfigService({ DEMO_USERS_ENABLED: "false" }), database);
    audit = new AuditService(database);
  }, 30_000);
  afterEach(async () => { await harness.closeAndDrop(created, handles.splice(0)); }, 30_000);

  async function counts() {
    const result = await database.query<{ users: number; audits: number }>(
      "SELECT (SELECT count(*)::integer FROM users) AS users, (SELECT count(*)::integer FROM audit_events) AS audits",
    );
    return result.rows[0];
  }

  it("keeps the existing v16-only operator fail-closed on an upgraded v18 database", async () => {
    const upgraded = handle();
    try { await upgraded.onModuleInit(); } finally { await upgraded.onApplicationShutdown(); }
    const before = await counts();
    const ledger = await database.query("SELECT * FROM schema_migrations ORDER BY version");
    await expect(provision()).rejects.toThrow("schema_v16_required");
    expect(await counts()).toEqual(before);
    expect(await database.query("SELECT * FROM schema_migrations ORDER BY version")).toEqual(ledger);
  });

  it("creates one normalized Executive with empty access, one technical audit and no other changes", async () => {
    const before = await database.query("SELECT * FROM locations ORDER BY id");
    const ledger = await database.query("SELECT * FROM schema_migrations ORDER BY version");
    const id = await provision();
    expect(await counts()).toEqual({ users: 1, audits: 1 });
    expect(await identity.findAdminUser(id)).toMatchObject({
      id, active: true, employeeCode: "first.admin", displayName: "First Executive",
      roles: ["EXECUTIVE_MANAGER"], locationIds: [],
    });
    expect(await identity.authenticate("FIRST.ADMIN", validInput.secret)).toMatchObject({ userId: id, locationIds: [] });
    const events = await audit.list();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "user.first_executive_provisioned", actorId: id, resourceId: id,
      metadata: { source: "operator-command", roles: ["EXECUTIVE_MANAGER"], locationIds: [] },
    });
    expect(JSON.stringify(events)).not.toContain(validInput.secret);
    for (const table of ["divisions", "location_divisions", "user_location_divisions", "user_management_scopes",
      "work_requests", "tasks", "manager_notifications", "attachments", "outbox_events",
      "push_subscriptions", "push_deliveries", "auth_session_families", "auth_refresh_tokens"]) {
      expect((await database.query(`SELECT count(*)::integer AS count FROM ${table}`)).rows[0]?.count).toBe(0);
    }
    expect((await database.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(before.rows);
    expect((await database.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger.rows);
  });

  it.each([true, false])("refuses an existing user, including active=%s", async (active) => {
    const existing = await identity.createUser({ ...validInput, active, roles: ["STAFF"], locationIds: [] });
    await expect(provision()).rejects.toThrow("installation_not_empty");
    expect(await counts()).toEqual({ users: 1, audits: 0 });
    expect((await identity.findAdminUser(existing.id))?.roles).toEqual(["STAFF"]);
  });

  it("rejects repeat provisioning without another user or audit", async () => {
    await provision();
    await expect(provision({ ...validInput, employeeCode: "another.admin" })).rejects.toThrow("installation_not_empty");
    expect(await counts()).toEqual({ users: 1, audits: 1 });
  });

  it("serializes concurrent independent connections across the empty-user check", async () => {
    let entered!: () => void;
    const atAudit = new Promise<void>((resolve) => { entered = resolve; });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const record = audit.record.bind(audit);
    vi.spyOn(audit, "record").mockImplementation(async (...args) => { entered(); await hold; return record(...args); });
    const first = provision();
    await atAudit;
    const secondDatabase = handle();
    await secondDatabase.connectExistingPostgres();
    let lockAttempted!: () => void;
    const atLock = new Promise<void>((resolve) => { lockAttempted = resolve; });
    const transaction = secondDatabase.transaction.bind(secondDatabase);
    vi.spyOn(secondDatabase, "transaction").mockImplementation((work) => transaction((tx) => work({
      query: ((sql: string, values?: readonly unknown[]) => {
        if (sql.startsWith("LOCK TABLE")) lockAttempted();
        return tx.query(sql, values);
      }) as DatabaseTransaction["query"],
    })));
    const second = provisionFirstExecutive({ ...validInput, employeeCode: "concurrent.admin" }, secondDatabase,
      new IdentityService(new ConfigService({ DEMO_USERS_ENABLED: "false" }), secondDatabase), new AuditService(secondDatabase));
    const results = Promise.allSettled([first, second]);
    await atLock;
    release();
    const settled = await results;
    expect(settled[0]?.status).toBe("fulfilled");
    expect(settled[1]?.status).toBe("rejected");
    expect(await counts()).toEqual({ users: 1, audits: 1 });
  });

  it.each([
    ["request", "INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at) VALUES ($1,$1,'synthetic-request','{}',now(),now())"],
    ["outbox", "INSERT INTO outbox_events (id,aggregate_id,event_type,payload,occurred_at) VALUES ($1,$1,'test','{}',now())"],
    ["division", "INSERT INTO divisions (id,code,name) VALUES ($1,'TEST','Unexpected division')"],
    ["audit history", "INSERT INTO audit_events (id,actor_id,action,resource_id,resource_type,occurred_at) VALUES ($1,$1,'test',$1,'test',now())"],
  ])("refuses unexpected %s data without cleaning it", async (_kind, sql) => {
    await database.query(sql, [randomUUID()]);
    const before = await counts();
    await expect(provision()).rejects.toThrow("installation_not_empty");
    expect(await counts()).toEqual(before);
  });

  it.each(["DELETE FROM schema_migrations WHERE version=16", "INSERT INTO schema_migrations(version) VALUES(17)"])
    ("refuses incomplete or newer ledgers without running migrations %#", async (sql) => {
      await database.query(sql);
      const before = await database.query("SELECT * FROM schema_migrations ORDER BY version");
      await expect(provision()).rejects.toThrow("schema_v16_required");
      expect((await database.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(before.rows);
      expect(await counts()).toEqual({ users: 0, audits: 0 });
    });

  it("refuses an unexpected Location catalog", async () => {
    await database.query("INSERT INTO locations(id,code,name) VALUES ($1,'NEW','Unexpected Location')", [randomUUID()]);
    await expect(provision()).rejects.toThrow("seed_catalog_unexpected");
    expect(await counts()).toEqual({ users: 0, audits: 0 });
  });

  it("rolls back both the user and an inserted audit when auditing fails", async () => {
    const record = audit.record.bind(audit);
    vi.spyOn(audit, "record").mockImplementation(async (...args) => { await record(...args); throw new Error("synthetic audit failure"); });
    await expect(provision()).rejects.toThrow("synthetic audit failure");
    expect(await counts()).toEqual({ users: 0, audits: 0 });
  });

  it("connection-only entry does not initialize an empty database", async () => {
    const blank = await harness.createDatabase("bh103_firstexec_blank");
    const connection = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: blank.connectionString }));
    try {
      await connection.connectExistingPostgres();
      await expect(provisionFirstExecutive(validInput, connection,
        new IdentityService(new ConfigService({ DEMO_USERS_ENABLED: "false" }), connection), new AuditService(connection))).rejects.toThrow();
      expect((await connection.query("SELECT to_regclass('public.schema_migrations') AS ledger")).rows[0]?.ledger).toBeNull();
    } finally { await harness.closeAndDrop(blank, [connection]); }
  });

  it("runs the interactive command without exposing its PIN", async () => {
    vi.stubEnv("DATA_STORE", "postgres");
    vi.stubEnv("DATABASE_URL", created.connectionString);
    vi.stubEnv("DEMO_USERS_ENABLED", "false");
    const io = terminalFixture({
      "Username: ": validInput.employeeCode, "Display name: ": validInput.displayName, "PIN (hidden): ": validInput.secret,
    });
    expect(await runFirstExecutiveCommand(io.terminal, [])).toBe(0);
    expect(await counts()).toEqual({ users: 1, audits: 1 });
    expect(io.text()).toContain("First Executive created");
    expect(io.text()).not.toContain(validInput.secret);
    expect(io.text()).not.toContain(created.connectionString);
  });
});
