import { setImmediate } from "node:timers/promises";
import { Client, type PoolConfig } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyPostgresTestTarget,
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "./postgres-test-harness";

const { poolConstructor } = vi.hoisted(() => ({ poolConstructor: vi.fn() }));

vi.mock("pg", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pg")>();
  return { ...actual, Pool: poolConstructor };
});

beforeEach(() => {
  poolConstructor.mockReset();
});

describe("PostgresTestHarness target safety", () => {
  it("refuses cluster role bootstrap on remote targets before connecting", async () => {
    const harness = new PostgresTestHarness({ allowRemote: true, prefixRoot: "bh103_roles",
      sourceConnectionString: "postgresql://remote.invalid/barrels_test" });
    await expect(harness.ensureDisposableClusterRoles()).rejects.toThrow("postgres_test_disposable_cluster_required");
    expect(poolConstructor).not.toHaveBeenCalled();
  });

  it.each([null, "off"])("refuses role writes on an unmarked local cluster (%s)", async (disposable) => {
    const query = vi.fn().mockResolvedValue({ rows: [{ disposable }] });
    const release = vi.fn();
    const end = vi.fn().mockResolvedValue(undefined);
    poolConstructor.mockImplementationOnce(function MockPool() {
      return { connect: async () => ({ query, release }), end };
    });
    const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
      sourceConnectionString: "postgresql://127.0.0.1/barrels_test" });
    await expect(harness.ensureDisposableClusterRoles()).rejects.toThrow("postgres_test_disposable_cluster_required");
    expect(query).toHaveBeenCalledExactlyOnceWith("SELECT current_setting('bh103.disposable_cluster', true) AS disposable");
    expect(release).toHaveBeenCalledOnce();
    expect(end).toHaveBeenCalledOnce();
  });

  it.each([false, true])("uses a transaction and releases resources on failure=%s", async (fail) => {
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith("DO") && fail) throw new Error("synthetic bootstrap failure");
      return { rows: [{ disposable: "on" }] };
    });
    const release = vi.fn();
    const end = vi.fn().mockResolvedValue(undefined);
    poolConstructor.mockImplementationOnce(function MockPool() {
      return { connect: async () => ({ query, release }), end };
    });
    const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
      sourceConnectionString: "postgresql://127.0.0.1/barrels_test" });
    if (fail) await expect(harness.ensureDisposableClusterRoles()).rejects.toThrow("synthetic bootstrap failure");
    else await harness.ensureDisposableClusterRoles();
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      "SELECT current_setting('bh103.disposable_cluster', true) AS disposable",
      "BEGIN", "SELECT pg_advisory_xact_lock(103, 1600)",
      expect.stringContaining("IF NOT EXISTS"), fail ? "ROLLBACK" : "COMMIT",
    ]);
    expect(release).toHaveBeenCalledOnce();
    expect(end).toHaveBeenCalledOnce();
  });

  it.each(["v15_test", "v16_test"])("coordinates %s in postgres without changing connection identity", async (root) => {
    const query = vi.fn().mockResolvedValue({ rows: [{ disposable: "on" }] });
    poolConstructor.mockImplementationOnce(function MockPool() {
      return { connect: async () => ({ query, release: vi.fn() }), end: vi.fn() };
    });
    const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
      sourceConnectionString: `postgresql://test_actor:synthetic-only@127.0.0.1:55432/${root}` });
    await harness.ensureDisposableClusterRoles();
    expect(poolConstructor).toHaveBeenCalledExactlyOnceWith({
      connectionString: "postgresql://test_actor:synthetic-only@127.0.0.1:55432/postgres",
    });
  });

  it("fails closed without falling back when the coordination database is inaccessible", async () => {
    const end = vi.fn().mockResolvedValue(undefined);
    poolConstructor.mockImplementationOnce(function MockPool() {
      return { connect: vi.fn().mockRejectedValue(new Error("maintenance connection denied")), end };
    });
    const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
      sourceConnectionString: "postgresql://127.0.0.1/barrels_test" });
    await expect(harness.ensureDisposableClusterRoles()).rejects.toThrow("maintenance connection denied");
    expect(poolConstructor).toHaveBeenCalledExactlyOnceWith({ connectionString: "postgresql://127.0.0.1/postgres" });
    expect(end).toHaveBeenCalledOnce();
  });

  it("accepts only clearly test-named local targets without remote opt-in", () => {
    expect(classifyPostgresTestTarget(undefined, false)).toMatchObject({ allowed: false });
    expect(classifyPostgresTestTarget("not-a-url", false)).toMatchObject({ allowed: false });
    expect(
      classifyPostgresTestTarget("postgresql://local.invalid/barrels_test", false),
    ).toMatchObject({ allowed: false, reason: "remote_opt_in_required" });
    expect(classifyPostgresTestTarget("postgresql://127.0.0.1/barrels", false)).toMatchObject({
      allowed: false,
      reason: "source_not_test_only",
    });
    expect(
      classifyPostgresTestTarget("postgresql://127.0.0.1/barrels_prod_test", false),
    ).toMatchObject({ allowed: false, reason: "source_not_test_only" });
    expect(classifyPostgresTestTarget("postgresql://127.0.0.1/barrels_test", false)).toEqual({
      allowed: true,
      reason: "allowed_local",
    });
  });

  it.each([
    "?host=remote.invalid",
    "?port=6543",
    "?hostaddr=remote.invalid",
    "?target_session_attrs=read-write",
    "?service=remote-service",
    "?host=127.0.0.1,remote.invalid",
    "?unknown_parameter=value",
    "#routing-fragment",
  ])("rejects connection-routing and unknown URL suffix %s", (suffix) => {
    expect(
      classifyPostgresTestTarget(`postgresql://127.0.0.1/barrels_test${suffix}`, false),
    ).toEqual({ allowed: false, reason: "connection_parameters_not_allowed" });
  });

  it("rejects a local-looking remote host override before Pool construction", async () => {
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: "postgresql://127.0.0.1/barrels_test?host=remote.invalid",
    });

    await expect(harness.createDatabase("bh103_clean_start_baseline")).rejects.toThrow(
      "postgres_test_target_required",
    );
    expect(poolConstructor).not.toHaveBeenCalled();
  });

  it("generates child names under the configured test-only prefix", () => {
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: undefined,
    });
    const generated = harness.createDatabaseName("bh103_clean_start_base", "barrels_test");
    expect(generated).toMatch(/^bh103_clean_start_base_test_[a-f0-9]{32}$/u);
    expect(Buffer.byteLength(generated, "utf8")).toBeLessThanOrEqual(63);
    expect(generated).not.toBe("barrels_test");
  });

  it("bounds an overly long descriptive prefix without reducing UUID entropy", () => {
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: undefined,
    });
    const formerName = `bh103_clean_start_baseline_test_${"0".repeat(32)}`;

    expect(Buffer.byteLength(formerName, "utf8")).toBe(64);
    const generated = harness.createDatabaseName("bh103_clean_start_baseline", "barrels_test");
    expect(generated).toMatch(/^bh103_clean_start_baselin_test_[a-f0-9]{32}$/u);
    expect(Buffer.byteLength(generated, "utf8")).toBe(63);
    expect(poolConstructor).not.toHaveBeenCalled();
  });

  it("accepts the exact maximum prefix and produces unique names even after truncation", () => {
    const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_b34",
      sourceConnectionString: undefined });
    const prefix = "bh103_b34_" + "x".repeat(15);
    expect(Buffer.byteLength(prefix, "utf8")).toBe(25);
    const names = Array.from({ length: 100 }, (_, index) =>
      harness.createDatabaseName(prefix + index, "barrels_test"));
    names.push(harness.createDatabaseName(prefix, "barrels_test"));
    expect(new Set(names).size).toBe(101);
    for (const name of names) {
      expect(Buffer.byteLength(name, "utf8")).toBe(63);
      expect(name).toMatch(/^bh103_b34_x{15}_test_[a-f0-9]{32}$/u);
    }
    expect(() => harness.createDatabaseName("bh103_b34_é", "barrels_test"))
      .toThrow("postgres_test_prefix_invalid");
    expect(() => new PostgresTestHarness({ allowRemote: false,
      prefixRoot: "bh103_" + "x".repeat(18), sourceConnectionString: undefined }))
      .toThrow("postgres_test_prefix_invalid");
  });

  it("propagates the corrected generated name as the exact pg child database target", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const end = vi.fn().mockResolvedValue(undefined);
    poolConstructor.mockImplementationOnce(function MockPool() {
      return { end, query };
    });
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: "postgresql://127.0.0.1:55432/barrels_test",
    });

    const created = await harness.createDatabase("bh103_clean_start_base");
    const childUrl = new URL(created.connectionString);
    const client = new Client({ connectionString: created.connectionString });
    const effectiveDatabase = (client as unknown as { database: string }).database;

    expect(Buffer.byteLength(created.databaseName, "utf8")).toBeLessThanOrEqual(63);
    expect(decodeURIComponent(childUrl.pathname.replace(/^\//u, ""))).toBe(created.databaseName);
    expect(effectiveDatabase).toBe(created.databaseName);
    expect(childUrl.hostname).toBe("127.0.0.1");
    expect(childUrl.port).toBe("55432");
    expect(query).toHaveBeenCalledOnce();
    expect(end).toHaveBeenCalledOnce();
  });

  it("rejects child prefixes outside the configured namespace", () => {
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: undefined,
    });
    expect(() => harness.createDatabaseName("bh103_other_baseline", "barrels_test")).toThrow(
      "postgres_test_prefix_invalid",
    );
  });
});

// This regression requires its OWN fresh local disposable cluster (not the one
// used by migration suites): BH103_ROLE_BOOTSTRAP_POSTGRES_URL. Provision with
// postgres -c bh103.disposable_cluster=on, and destroy the container afterward.
// Missing/unsafe setup fails explicitly: no skip, role reset, or test retry.
describe("PostgresTestHarness real cross-root role coordination", () => {
  it("blocks concurrent same-root and distinct-root bootstraps in one database namespace", async () => {
    const source = process.env.BH103_ROLE_BOOTSTRAP_POSTGRES_URL;
    if (!source || classifyPostgresTestTarget(source, false).reason !== "allowed_local") {
      throw new Error("BH103_ROLE_BOOTSTRAP_POSTGRES_URL must identify a fresh local disposable cluster");
    }
    const actual = await vi.importActual<typeof import("pg")>("pg");
    // The harness still executes its actual SQL over independent real pools.
    poolConstructor.mockImplementation(function RealPool(options: PoolConfig) {
      return new actual.Pool(options);
    });
    const rootPool = new actual.Pool({ connectionString: source });
    const coordinationUrl = new URL(source);
    coordinationUrl.pathname = "/postgres";
    const coordinator = new actual.Client({ connectionString: coordinationUrl.toString() });
    const owner = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roleproof",
      sourceConnectionString: source });
    const children: CreatedPostgresTestDatabase[] = [];
    let outcomes: Promise<PromiseSettledResult<void>[]> | undefined;
    let connected = false;
    let barrierHeld = false;
    try {
      const marker = await rootPool.query("SELECT current_setting('bh103.disposable_cluster', true) AS disposable");
      expect(marker.rows).toEqual([{ disposable: "on" }]);
      const before = await rootPool.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')");
      expect(before.rows).toEqual([]);
      const rootA = await owner.createDatabase("bh103_roleproof_a");
      children.push(rootA);
      const rootB = await owner.createDatabase("bh103_roleproof_b");
      children.push(rootB);
      expect(rootA.databaseName).not.toBe(rootB.databaseName);
      const first = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
        sourceConnectionString: rootA.connectionString });
      const second = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_roles",
        sourceConnectionString: rootB.connectionString });
      await coordinator.connect();
      connected = true;
      expect((await coordinator.query("SELECT current_database() AS name")).rows).toEqual([{ name: "postgres" }]);
      await coordinator.query("BEGIN");
      barrierHeld = true;
      await coordinator.query("SELECT pg_advisory_xact_lock(103, 1600)");
      let finished = false;
      outcomes = Promise.allSettled([
        first.ensureDisposableClusterRoles(),
        first.ensureDisposableClusterRoles(),
        second.ensureDisposableClusterRoles(),
      ]).then((results) => { finished = true; return results; });
      const deadline = Date.now() + 10_000;
      let waiters = 0;
      do {
        const locks = await coordinator.query<{ count: number }>(`SELECT count(*)::int AS count
          FROM pg_locks WHERE locktype = 'advisory' AND classid = 103 AND objid = 1600
            AND objsubid = 2 AND NOT granted AND mode = 'ExclusiveLock'
            AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
        waiters = locks.rows[0]!.count;
        if (waiters === 3 || finished) break;
        await setImmediate();
      } while (Date.now() < deadline);
      // Old per-root locking cannot produce these three waiters in postgres.
      // Poll the actual lock state, not elapsed sleep time or eventual success.
      expect(waiters).toBe(3);
      expect(finished).toBe(false);
      expect((await rootPool.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')")).rows).toEqual([]);
      await coordinator.query("COMMIT");
      barrierHeld = false;
      expect(await outcomes).toEqual(Array.from({ length: 3 }, () => ({ status: "fulfilled", value: undefined })));
      const roles = await rootPool.query(`SELECT oid, rolname, rolcanlogin, rolsuper, rolcreatedb,
        rolcreaterole, rolreplication, rolbypassrls FROM pg_roles
        WHERE rolname IN ('anon', 'authenticated') ORDER BY rolname`);
      expect(roles.rows).toEqual(["anon", "authenticated"].map((rolname) => ({
        oid: expect.any(Number), rolname, rolcanlogin: false, rolsuper: false,
        rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false,
      })));
      await Promise.all([first.ensureDisposableClusterRoles(), second.ensureDisposableClusterRoles()]);
      expect((await rootPool.query(`SELECT oid, rolname, rolcanlogin, rolsuper, rolcreatedb,
        rolcreaterole, rolreplication, rolbypassrls FROM pg_roles
        WHERE rolname IN ('anon', 'authenticated') ORDER BY rolname`)).rows).toEqual(roles.rows);
      expect((await coordinator.query(`SELECT count(*)::int AS count FROM pg_locks
        WHERE locktype = 'advisory' AND classid = 103 AND objid = 1600 AND objsubid = 2
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`)).rows).toEqual([{ count: 0 }]);
    } finally {
      // Release the barrier before awaiting callers, including on assertion failure.
      try {
        if (barrierHeld) await coordinator.query("ROLLBACK");
      } finally {
        const connectionCleanup = await Promise.allSettled(connected ? [coordinator.end()] : []);
        await outcomes;
        const cleanup = await Promise.allSettled([
          ...children.map((child) => owner.closeAndDrop(child, [])), rootPool.end(),
        ]);
        if ([...connectionCleanup, ...cleanup].some((result) => result.status === "rejected")) {
          throw new Error("role_bootstrap_regression_cleanup_failed");
        }
      }
    }
  }, 60_000);
});
