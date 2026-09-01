import { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyPostgresTestTarget, PostgresTestHarness } from "./postgres-test-harness";

const { poolConstructor } = vi.hoisted(() => ({ poolConstructor: vi.fn() }));

vi.mock("pg", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pg")>();
  return { ...actual, Pool: poolConstructor };
});

beforeEach(() => {
  poolConstructor.mockReset();
});

describe("PostgresTestHarness target safety", () => {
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

  it("rejects the former 64-byte generated database name before Pool construction", () => {
    const harness = new PostgresTestHarness({
      allowRemote: false,
      prefixRoot: "bh103_clean_start",
      sourceConnectionString: undefined,
    });
    const formerName = `bh103_clean_start_baseline_test_${"0".repeat(32)}`;

    expect(Buffer.byteLength(formerName, "utf8")).toBe(64);
    expect(() => harness.createDatabaseName("bh103_clean_start_baseline", "barrels_test")).toThrow(
      "postgres_test_prefix_invalid",
    );
    expect(poolConstructor).not.toHaveBeenCalled();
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
