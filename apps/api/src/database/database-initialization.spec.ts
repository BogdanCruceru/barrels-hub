import { withoutV23UserTrigger } from "./schema-v23";
import { withoutV22AttachmentDelta } from "./schema-v22";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { AttachmentsRepository } from "../attachments/attachments.repository";
import { IdentityService } from "../auth/identity.service";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { OrganizationService } from "../organization/organization.service";
import { DatabaseService } from "./database.service";
import {
  APPLICATION_TABLES,
  CLEAN_BASELINE_APPLICATION_TABLES,
  CLEAN_BASELINE_CHECKSUM,
  CLEAN_BASELINE_ID,
  assertFreshTarget,
  assertZeroOperationalRows,
  cleanBaselineContract,
  createCleanBaseline,
  readMetadataContract,
  verifyBaselineArtifact,
} from "./database-initialization";
import type { CleanTargetBinding } from "./clean-target";
import { readSchemaContract, type SchemaExecutor } from "./schema-contract";
import baseline from "./clean-baseline-v16.json";
import metadataContracts from "./initialization-v17.contracts.json";
import { runCleanInitializer } from "./initialize-clean";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_clean",
  sourceConnectionString: process.env.BH103_CLEAN_START_POSTGRES_URL,
});
type Engine = "postgres" | "pglite";
const executor = (db: DatabaseService): SchemaExecutor => internals(db).schemaExecutor();
const internals = (db: DatabaseService) =>
  db as unknown as {
    connect(): Promise<void>;
    schemaExecutor(): SchemaExecutor;
    runSchemaMigrationV17(): Promise<void>;
    runSchemaMigrationV18(): Promise<void>;
    runSchemaMigrationV19(): Promise<void>;
    runSchemaMigrationV20(): Promise<void>;
    runSchemaMigrationV21(): Promise<void>;
    runSchemaMigrationV22(): Promise<void>;
    runSchemaMigrationV23(): Promise<void>;
    initializationPhase(phase: string): Promise<void>;
  };
async function fixture(engine: Engine) {
  if (engine === "postgres") await harness.ensureDisposableClusterRoles();
  const created =
    engine === "postgres" ? await harness.createDatabase("bh103_clean_slice2") : undefined;
  const directory =
    engine === "pglite" ? realpathSync(mkdtempSync(join(tmpdir(), "bh-slice2-test-"))) : undefined;
  const settings = created
    ? { DATA_STORE: "postgres", DATABASE_URL: created.connectionString }
    : { DATA_STORE: "pglite", PGLITE_DATA_DIR: directory };
  const handles: DatabaseService[] = [];
  const make = (extra: Record<string, unknown> = {}) => {
    const db = new DatabaseService(new ConfigService({ ...settings, API_SCHEMA_POLICY: "apply", ...extra }));
    handles.push(db);
    return db;
  };
  let binding: CleanTargetBinding;
  if (created) {
    const pool = new Pool({ connectionString: created.connectionString });
    try {
      const identity = (
        await pool.query(
          "SELECT current_database() AS database,current_user AS user,host(inet_server_addr()) AS address,inet_server_port() AS port",
        )
      ).rows[0];
      binding = {
        engine: "postgres",
        database: created.databaseName,
        user: identity.user,
        serverAddress: identity.address,
        serverPort: identity.port,
        initializationId: randomUUID(),
        exclusiveProvisioning: true,
      };
    } finally {
      await pool.end();
    }
  } else
    binding = {
      engine: "pglite",
      directory: directory!,
      initializationId: randomUUID(),
      exclusiveProvisioning: true,
    };
  const db = make();
  const cleanup = async () => {
    if (created) await harness.closeAndDrop(created, handles);
    else {
      await Promise.all(handles.map((h) => h.onApplicationShutdown()));
      const exact = realpathSync(directory!);
      if (!exact.startsWith(realpathSync(tmpdir()) + sep + "bh-slice2-test-"))
        throw new Error("unsafe_test_cleanup");
      rmSync(exact, { recursive: true });
    }
  };
  return { db, binding, make, cleanup };
}

describe("immutable clean baseline artifact", () => {
  it("has a pinned reproducible checksum and no business DML", () => {
    expect(() => verifyBaselineArtifact()).not.toThrow();
    expect(createHash("sha256").update(JSON.stringify(baseline)).digest("hex")).toBe(
      CLEAN_BASELINE_CHECKSUM,
    );
    expect(baseline.sql).not.toMatch(/(?:^|;)\s*(?:INSERT|UPDATE|DELETE|TRUNCATE|COPY)\b/im);
  });
});

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !harness.target.allowed)(
    "Slice 2 initialization " + engine,
    () => {
      let f: Awaited<ReturnType<typeof fixture>> | undefined;
      afterEach(async () => {
        await f?.cleanup();
        f = undefined;
      }, 60_000);
      const start = async () => {
        f = await fixture(engine);
        return f;
      };

      if (engine === "postgres") {
        it.each(["table", "function", "both"])(
          "removes Supabase service_role default grants on new v17 metadata (%s) without changing existing objects or defaults",
          async (kind) => {
            const { db } = await start();
            const skip = vi.spyOn(internals(db), "runSchemaMigrationV17").mockResolvedValue(undefined);
            const skipV18 = vi.spyOn(internals(db), "runSchemaMigrationV18").mockResolvedValue(undefined);
            const skipV20 = vi.spyOn(internals(db), "runSchemaMigrationV20").mockResolvedValue(undefined);
            const skipV21 = vi.spyOn(internals(db), "runSchemaMigrationV21").mockResolvedValue(undefined);
            const skipV22 = vi.spyOn(internals(db), "runSchemaMigrationV22").mockResolvedValue(undefined);
            const skipV23 = vi.spyOn(internals(db), "runSchemaMigrationV23").mockResolvedValue(undefined);
            const skipV19 = vi.spyOn(internals(db), "runSchemaMigrationV19").mockResolvedValue(undefined);
            await db.onModuleInit();
            skip.mockRestore();
            // v17-only fixture retains the v18–v22 stubs.

            await executor(db).exec(`DO $$ BEGIN
              IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
                CREATE ROLE service_role NOLOGIN;
              END IF;
            END $$`);
            if (kind !== "function") await db.query(
              "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role",
            );
            if (kind !== "table") await db.query(
              "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role",
            );
            const before = await readSchemaContract(executor(db), CLEAN_BASELINE_APPLICATION_TABLES);
            const locations = (await db.query("SELECT * FROM locations ORDER BY id")).rows;
            const ledger = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
            await db.onModuleInit();
            expect(await readMetadataContract(executor(db))).toEqual(metadataContracts.postgres);
            expect(await readSchemaContract(executor(db), CLEAN_BASELINE_APPLICATION_TABLES)).toEqual(before);
            expect((await db.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(locations);
            expect((await db.query("SELECT * FROM schema_migrations WHERE version<=16 ORDER BY version")).rows).toEqual(ledger);
            expect((await db.query("SELECT count(*)::int AS count FROM schema_migrations WHERE version=17")).rows[0]?.count).toBe(1);
            expect(await db.hasSchemaCapability(9)).toBe(true);
            await db.onModuleInit();
            expect(await readSchemaContract(executor(db), CLEAN_BASELINE_APPLICATION_TABLES)).toEqual(before);
            skipV18.mockRestore();
            await db.onModuleInit();
            expect(await db.schemaState()).toMatchObject({ origin: "LEGACY", version: 18 });
            expect(await readMetadataContract(executor(db))).toEqual(metadataContracts.postgres);
            expect((await db.query("SELECT * FROM schema_migrations WHERE version<=16 ORDER BY version")).rows).toEqual(ledger);
            expect((await db.query("SELECT version FROM schema_migrations WHERE version>=17 ORDER BY version")).rows)
              .toEqual([{ version: 17 }, { version: 18 }]);
            expect((await db.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(locations);
            skipV19.mockRestore(); skipV20.mockRestore(); skipV21.mockRestore(); skipV22.mockRestore(); skipV23.mockRestore();
          },
          60_000,
        );

        it("refuses unreviewed metadata default grantees and rolls back v17 atomically", async () => {
          const { db } = await start();
          const skip = vi.spyOn(internals(db), "runSchemaMigrationV17").mockResolvedValue(undefined);
          const skipV18 = vi.spyOn(internals(db), "runSchemaMigrationV18").mockResolvedValue(undefined);
          const skipV20 = vi.spyOn(internals(db), "runSchemaMigrationV20").mockResolvedValue(undefined);
          const skipV21 = vi.spyOn(internals(db), "runSchemaMigrationV21").mockResolvedValue(undefined);
          const skipV22 = vi.spyOn(internals(db), "runSchemaMigrationV22").mockResolvedValue(undefined);
          const skipV23 = vi.spyOn(internals(db), "runSchemaMigrationV23").mockResolvedValue(undefined);
          const skipV19 = vi.spyOn(internals(db), "runSchemaMigrationV19").mockResolvedValue(undefined);
          await db.onModuleInit();
          skip.mockRestore();
          skipV18.mockRestore();
          skipV19.mockRestore(); skipV20.mockRestore(); skipV21.mockRestore(); skipV22.mockRestore(); skipV23.mockRestore();
          await executor(db).exec(`DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bh103_unreviewed_metadata') THEN
              CREATE ROLE bh103_unreviewed_metadata NOLOGIN;
            END IF;
          END $$`);
          await db.query("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO bh103_unreviewed_metadata");
          const ledger = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
          await expect(db.onModuleInit()).rejects.toMatchObject({
            code: "initialization_metadata_schema_invalid", invariants: ["schema.grants"],
          });
          expect((await db.query("SELECT to_regclass('public.schema_initialization') AS metadata")).rows[0]?.metadata).toBeNull();
          expect((await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger);
        }, 60_000);

        it.each([
          ["GRANT SELECT ON schema_initialization TO service_role", "schema.grants"],
          ["GRANT EXECUTE ON FUNCTION schema_initialization_immutable() TO service_role", "functions.nonowner_privileges"],
        ])("rejects access reintroduced after initialization: %s", async (sql, invariant) => {
          const { db, binding } = await start();
          await db.initializeClean(binding);
          await executor(db).exec(`DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
              CREATE ROLE service_role NOLOGIN;
            END IF;
          END $$`);
          await db.query(sql);
          await expect(db.onModuleInit()).rejects.toMatchObject({
            code: "initialization_metadata_schema_invalid", invariants: [invariant],
          });
        }, 60_000);
      }

      it.each([
        ["ALTER FUNCTION schema_initialization_immutable() SECURITY DEFINER", "functions.prosecdef"],
        ["DROP TRIGGER schema_initialization_immutable_rows ON schema_initialization", "schema.triggers"],
        ["CREATE OR REPLACE FUNCTION schema_initialization_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture_body_must_not_be_logged'; END $$", "functions.prosrc"],
      ])("reports safe metadata invariant names for tampering: %s", async (sql, invariant) => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query(sql);
        const failure = await db.onModuleInit().then(() => undefined, (error: unknown) => error);
        expect(failure).toMatchObject({ code: "initialization_metadata_schema_invalid", invariants: [invariant] });
        expect((failure as Error).message).not.toContain("fixture_body_must_not_be_logged");
      }, 60_000);

      it("initializes empty current schema with truthful history, parity, capabilities and safe repeat", async () => {
        const { db, binding, make } = await start();
        await expect(
          db.initializeClean({
            ...binding,
            initializationId: binding.initializationId.toUpperCase(),
          }),
        ).resolves.toEqual({ status: "INITIALIZED" });
        expect(
          (await db.query("SELECT version FROM schema_migrations ORDER BY version")).rows,
        ).toEqual([{ version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 }]);
        expect(await db.schemaState()).toMatchObject({
          origin: "CLEAN_BASELINE",
          version: 23,
          receipt: {
            baseline_id: CLEAN_BASELINE_ID,
            baseline_checksum: CLEAN_BASELINE_CHECKSUM,
            baseline_version: 16,
          },
        });
        await assertZeroOperationalRows(executor(db));
        const unchanged = CLEAN_BASELINE_APPLICATION_TABLES.filter((table) => table !== "tasks");
        const expected = Object.fromEntries(Object.entries(cleanBaselineContract(engine)).map(([key, rows]) => [
          key,
          (rows as Array<{ table_name?: string; name?: string }>).filter((row) =>
            row.table_name !== "tasks" && row.name !== "tasks"),
        ]));
        expect(withoutV22AttachmentDelta(withoutV23UserTrigger(await readSchemaContract(executor(db), unchanged)))).toEqual(expected);
        await expect(new AttachmentsRepository(db).assertSchemaVersion9()).resolves.toBeUndefined();
        expect(
          await new OrganizationService(db, new AdminOrganizationRepository(db)).listLocations(),
        ).toEqual([]);
        await expect(db.initializeClean(binding)).resolves.toEqual({
          status: "ALREADY_INITIALIZED",
        });
        await db.onApplicationShutdown();
        const restarted = make();
        await restarted.onModuleInit();
        await assertZeroOperationalRows(executor(restarted));
        expect(await restarted.hasSchemaCapability(16)).toBe(true);
        expect(await restarted.hasSchemaCapability(18)).toBe(true);
        expect((await restarted.query("SELECT version FROM schema_migrations")).rows).toEqual([
          { version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 },
        ]);
      }, 60_000);

      it("preserves populated legacy v16, original ledger timestamps, edits and added Locations on v17 upgrade", async () => {
        const { db, make, binding } = await start();
        const skip = vi.spyOn(internals(db), "runSchemaMigrationV17").mockResolvedValue(undefined);
        const skipV18 = vi.spyOn(internals(db), "runSchemaMigrationV18").mockResolvedValue(undefined);
        const skipV20 = vi.spyOn(internals(db), "runSchemaMigrationV20").mockResolvedValue(undefined);
        const skipV21 = vi.spyOn(internals(db), "runSchemaMigrationV21").mockResolvedValue(undefined);
        const skipV22 = vi.spyOn(internals(db), "runSchemaMigrationV22").mockResolvedValue(undefined);
        const skipV23 = vi.spyOn(internals(db), "runSchemaMigrationV23").mockResolvedValue(undefined);
        const skipV19 = vi.spyOn(internals(db), "runSchemaMigrationV19").mockResolvedValue(undefined);
        await db.onModuleInit();
        skip.mockRestore();
        skipV18.mockRestore();
        skipV19.mockRestore(); skipV20.mockRestore(); skipV21.mockRestore(); skipV22.mockRestore(); skipV23.mockRestore();
        const beforeLedger = (await db.query("SELECT * FROM schema_migrations ORDER BY version"))
          .rows;
        expect(beforeLedger.map((r) => r.version)).toEqual(
          Array.from({ length: 16 }, (_, i) => i + 1),
        );
        await db.query("UPDATE locations SET name='Renamed legacy',active=false WHERE code='BP'");
        await db.query(
          "INSERT INTO locations(id,code,name) VALUES ($1,'TS2','Additional Location')",
          [randomUUID()],
        );
        await db.query(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,resource_type,occurred_at) VALUES ($1,$2,'fixture',$3,'fixture',now())",
          [randomUUID(), randomUUID(), randomUUID()],
        );
        const before = (await db.query("SELECT * FROM locations ORDER BY id")).rows;
        const audit = (await db.query("SELECT * FROM audit_events")).rows;
        await db.onModuleInit();
        expect(
          (await db.query("SELECT * FROM schema_migrations WHERE version<=16 ORDER BY version"))
            .rows,
        ).toEqual(beforeLedger);
        expect((await db.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(before);
        expect((await db.query("SELECT * FROM audit_events")).rows).toEqual(audit);
        expect((await db.schemaState()).origin).toBe("LEGACY");
        await expect(db.initializeClean(binding)).rejects.toThrow(
          "clean_initialization_identity_conflict",
        );
        await db.onApplicationShutdown();
        const restarted = make();
        await restarted.onModuleInit();
        expect((await restarted.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(before);
        expect(
          (
            await restarted.query(
              "SELECT count(*)::int AS count FROM schema_migrations WHERE version=17",
            )
          ).rows[0]?.count,
        ).toBe(1);
      }, 60_000);

      it("compares the frozen baseline with an independently executed historical migration chain", async () => {
        const { db } = await start();
        vi.spyOn(internals(db), "runSchemaMigrationV17").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV18").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV19").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV20").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV21").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV22").mockResolvedValue(undefined);
        vi.spyOn(internals(db), "runSchemaMigrationV23").mockResolvedValue(undefined);
        await db.onModuleInit();
        expect(await readSchemaContract(executor(db), CLEAN_BASELINE_APPLICATION_TABLES)).toEqual(
          cleanBaselineContract(engine),
        );
      }, 60_000);

      it("restarts after legitimate onboarding without requiring permanent zero counts", async () => {
        const { db, binding, make } = await start();
        await db.initializeClean(binding);
        const id = randomUUID();
        await db.query("INSERT INTO locations(id,code,name) VALUES ($1,'TS2','Onboarded')", [id]);
        await expect(db.initializeClean(binding)).rejects.toThrow(
          "clean_initialization_nonzero_rows",
        );
        await db.onApplicationShutdown();
        const restarted = make();
        await restarted.onModuleInit();
        expect((await restarted.query("SELECT id,code FROM locations")).rows).toEqual([
          { id, code: "TS2" },
        ]);
        expect((await restarted.schemaState()).origin).toBe("CLEAN_BASELINE");
      }, 60_000);

      it.each(["after-binding", "before-baseline", "after-baseline", "after-v17", "after-v18", "after-v20", "before-commit"])(
        "rolls back the entire initialization after %s failure",
        async (phase) => {
          const { db, binding } = await start();
          const fault = vi
            .spyOn(internals(db), "initializationPhase")
            .mockImplementation(async (p) => {
              if (p === phase) throw new Error("injected_failure");
            });
          await expect(db.initializeClean(binding)).rejects.toThrow("injected_failure");
          expect(
            (
              await db.query(
                "SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public'",
              )
            ).rows[0]?.count,
          ).toBe(0);
          await expect(assertFreshTarget(executor(db))).resolves.toBeUndefined();
          expect(
            (await readSchemaContract(executor(db), APPLICATION_TABLES)).defaultPrivileges,
          ).toEqual([]);
          fault.mockRestore();
          await expect(db.initializeClean(binding)).resolves.toEqual({ status: "INITIALIZED" });
        },
        60_000,
      );

      it("handles uncertain committed acknowledgement only by verifying the identical receipt", async () => {
        const { db, binding } = await start();
        const fault = vi
          .spyOn(internals(db), "initializationPhase")
          .mockImplementation(async (p) => {
            if (p === "after-commit") throw new Error("lost_acknowledgement");
          });
        await expect(db.initializeClean(binding)).rejects.toThrow(
          "clean_initialization_commit_outcome_unknown",
        );
        fault.mockRestore();
        await expect(db.initializeClean(binding)).resolves.toEqual({
          status: "ALREADY_INITIALIZED",
        });
        await expect(
          db.initializeClean({ ...binding, initializationId: randomUUID() }),
        ).rejects.toThrow("clean_initialization_identity_conflict");
      }, 60_000);

      it("serializes concurrent identical initializers and competing normal startup", async () => {
        const { db, binding, make } = await start();
        const [a, b] = await Promise.all([
          db.initializeClean(binding),
          db.initializeClean(binding),
        ]);
        expect([a.status, b.status].sort()).toEqual(["ALREADY_INITIALIZED", "INITIALIZED"]);
        if (engine === "postgres") {
          const other = make();
          await Promise.all([db.initializeClean(binding), other.onModuleInit()]);
        } else await Promise.all([db.initializeClean(binding), db.onModuleInit()]);
        await assertZeroOperationalRows(executor(db));
      }, 60_000);

      it("arbitrates two independent initializers before the fresh target is committed", async () => {
        const { db, binding, make } = await start();
        const other = make();
        let entered!: () => void;
        const ready = new Promise<void>((r) => {
          entered = r;
        });
        let release!: () => void;
        const gate = new Promise<void>((r) => {
          release = r;
        });
        vi.spyOn(internals(db), "initializationPhase").mockImplementation(async (p) => {
          if (p === "before-baseline") {
            entered();
            await gate;
          }
        });
        const first = db.initializeClean(binding);
        await ready;
        const second = other.initializeClean(binding).then(
          (value) => ({ value }),
          (error) => ({ error: error as Error }),
        );
        release();
        await expect(first).resolves.toEqual({ status: "INITIALIZED" });
        const result = await second;
        if (engine === "postgres")
          expect(result).toEqual({ value: { status: "ALREADY_INITIALIZED" } });
        else
          expect("error" in result && result.error.message).toBe(
            "pglite_database_in_use_or_lock_unavailable",
          );
        await assertZeroOperationalRows(executor(db));
        expect(
          (await db.query("SELECT count(*)::int AS count FROM schema_initialization")).rows[0]
            ?.count,
        ).toBe(1);
      }, 60_000);

      it("makes competing fresh startup wait or fail without replaying seeds", async () => {
        const { db, binding, make } = await start();
        const other = make();
        let entered!: () => void;
        const ready = new Promise<void>((r) => {
          entered = r;
        });
        let release!: () => void;
        const gate = new Promise<void>((r) => {
          release = r;
        });
        vi.spyOn(internals(db), "initializationPhase").mockImplementation(async (p) => {
          if (p === "after-baseline") {
            entered();
            await gate;
          }
        });
        const initialization = db.initializeClean(binding);
        await ready;
        const startup = other.onModuleInit().then(
          () => "started",
          (error) => (error as Error).message,
        );
        release();
        await initialization;
        expect(await startup).toBe(
          engine === "postgres" ? "started" : "pglite_database_in_use_or_lock_unavailable",
        );
        await assertZeroOperationalRows(executor(db));
        expect((await db.query("SELECT version FROM schema_migrations")).rows).toEqual([
          { version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 },
        ]);
      }, 60_000);

      it("rejects clean initialization after normal startup wins ownership", async () => {
        const { db, binding, make } = await start();
        await db.onModuleInit();
        const before = (await db.query("SELECT * FROM locations ORDER BY id")).rows;
        const other = engine === "postgres" ? make() : db;
        await expect(other.initializeClean(binding)).rejects.toThrow(
          "clean_initialization_identity_conflict",
        );
        expect((await db.query("SELECT * FROM locations ORDER BY id")).rows).toEqual(before);
        expect(before).toHaveLength(3);
      }, 60_000);

      it.each([
        "CREATE TABLE public.locations(id uuid)",
        "CREATE TABLE public.unexplained(id integer)",
        "CREATE SCHEMA unexpected",
      ])(
        "rejects pre-existing objects without adoption: %s",
        async (sql) => {
          const { db, binding } = await start();
          await internals(db).connect();
          await db.query(sql);
          await expect(db.initializeClean(binding)).rejects.toThrow("clean_target_not_pristine");
          expect(
            (await db.query("SELECT to_regclass('public.schema_migrations') AS ledger")).rows[0]
              ?.ledger,
          ).toBe(null);
        },
        60_000,
      );

      it("rejects an already-created empty application schema without provenance", async () => {
        const { db, binding } = await start();
        await internals(db).connect();
        await createCleanBaseline(executor(db), engine);
        // This deliberately incomplete v16 fixture has no v18/v19 tables yet.
        for (const table of CLEAN_BASELINE_APPLICATION_TABLES.filter(t=>t!=="schema_migrations")) {
          expect((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]?.n).toBe(0);
        }
        await expect(db.initializeClean(binding)).rejects.toThrow("clean_target_not_pristine");
        await expect(db.onModuleInit()).rejects.toThrow("initialization_unmarked_history_invalid");
        expect((await db.query("SELECT version FROM schema_migrations")).rows).toEqual([]);
      }, 60_000);

      it("rejects a populated partial target without changing its rows", async () => {
        const { db, binding } = await start();
        await internals(db).connect();
        await db.query("CREATE TABLE public.locations(id integer PRIMARY KEY)");
        await db.query("INSERT INTO public.locations VALUES (42)");
        await expect(db.initializeClean(binding)).rejects.toThrow("clean_target_not_pristine");
        await expect(db.onModuleInit()).rejects.toThrow("clean_target_not_pristine");
        expect((await db.query("SELECT * FROM locations")).rows).toEqual([{ id: 42 }]);
      }, 60_000);

      it("rejects a legacy ledger gap before any historical SQL writes", async () => {
        const { db } = await start();
        await internals(db).connect();
        await db.query(
          "CREATE TABLE schema_migrations(version integer PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())",
        );
        await db.query("INSERT INTO schema_migrations(version) VALUES (1),(2),(4)");
        const before = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
        await expect(db.onModuleInit()).rejects.toThrow("initialization_unmarked_history_invalid");
        expect((await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(
          before,
        );
        expect((await db.query("SELECT to_regclass('public.users') AS users")).rows[0]?.users).toBe(
          null,
        );
      }, 60_000);

      it("rejects clean history missing the actually executed v17", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query("UPDATE schema_migrations SET version=16 WHERE version=17");
        await expect(db.onModuleInit()).rejects.toThrow("initialization_clean_history_invalid");
        expect((await db.query("SELECT version FROM schema_migrations ORDER BY version")).rows).toEqual([
          { version: 16 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 },
        ]);
      }, 60_000);

      it.each(["UNKNOWN", "LEGACY"])(
        "rejects forged %s provenance after metadata protections are tampered with",
        async (origin) => {
          const { db, binding } = await start();
          await db.initializeClean(binding);
          await db.query("ALTER TABLE schema_initialization DISABLE TRIGGER USER");
          await db.query(
            "ALTER TABLE schema_initialization DROP CONSTRAINT schema_initialization_origin",
          );
          await db.query(
            "ALTER TABLE schema_initialization DROP CONSTRAINT schema_initialization_baseline",
          );
          await db.query("UPDATE schema_initialization SET origin=$1", [origin]);
          await expect(db.onModuleInit()).rejects.toThrow("initialization_metadata_schema_invalid");
          await assertZeroOperationalRows(executor(db));
        },
        60_000,
      );

      it("rejects disabled provenance protection even with an otherwise unchanged receipt", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query(
          "ALTER TABLE schema_initialization DISABLE TRIGGER schema_initialization_immutable_rows",
        );
        await expect(db.onModuleInit()).rejects.toThrow("initialization_metadata_schema_invalid");
      }, 60_000);

      it("rejects wrong target binding before baseline DDL", async () => {
        const { db, binding } = await start();
        const wrong =
          binding.engine === "postgres"
            ? { ...binding, database: binding.database + "_wrong" }
            : { ...binding, directory: binding.directory + "_wrong" };
        await expect(db.initializeClean(wrong)).rejects.toThrow("clean_target_identity_mismatch");
      }, 60_000);

      it("rejects demo mode in initializer, ordinary restart and IdentityService", async () => {
        const { db, binding, make } = await start();
        await db.initializeClean(binding);
        const identity = new IdentityService(
          new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }),
          db,
        );
        await expect(identity.onModuleInit()).rejects.toThrow(
          "clean_origin_demo_seeding_forbidden",
        );
        expect((await db.query("SELECT count(*)::int AS count FROM users")).rows[0]?.count).toBe(0);
        await db.onApplicationShutdown();
        const demo = make({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" });
        await expect(demo.onModuleInit()).rejects.toThrow("clean_origin_demo_seeding_forbidden");
        await expect(demo.initializeClean(binding)).rejects.toThrow(
          "clean_origin_demo_seeding_forbidden",
        );
      }, 60_000);

      it("rejects fabricated old ledger rows and keeps attachment readiness fail closed", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query("INSERT INTO schema_migrations(version) VALUES (9)");
        await expect(db.onModuleInit()).rejects.toThrow("initialization_clean_history_invalid");
        await expect(new AttachmentsRepository(db).assertSchemaVersion9()).rejects.toThrow(
          "Attachment schema v9 is not ready",
        );
      }, 60_000);

      it("rejects missing provenance before historical migrations can write", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query("ALTER TABLE schema_initialization RENAME TO missing_receipt");
        await expect(db.onModuleInit()).rejects.toThrow("initialization_unmarked_history_invalid");
        expect((await db.query("SELECT version FROM schema_migrations")).rows).toEqual([
          { version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 },
        ]);
        expect(
          (await db.query("SELECT count(*)::int AS count FROM locations")).rows[0]?.count,
        ).toBe(0);
      }, 60_000);

      it("rejects changed default privileges for future objects", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await db.query(
          engine === "postgres"
            ? "ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC"
            : "ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC",
        );
        await expect(db.onModuleInit()).rejects.toThrow("clean_baseline_schema_mismatch");
      }, 60_000);

      it("protects immutable metadata and rejects schema drift", async () => {
        const { db, binding } = await start();
        await db.initializeClean(binding);
        await expect(
          db.query("UPDATE schema_initialization SET initialization_id=$1", [randomUUID()]),
        ).rejects.toThrow("initialization_provenance_immutable");
        await db.query("ALTER TABLE locations DROP CONSTRAINT locations_name_check");
        await expect(db.onModuleInit()).rejects.toThrow("clean_baseline_schema_mismatch");
        expect(await readMetadataContract(executor(db))).toBeDefined();
      }, 60_000);
    },
  );
}

describe("clean initializer engine gate", () => {
  it.each(["memory", "typo", undefined])(
    "rejects %s without creating any database",
    async (store) => {
      const db = new DatabaseService(new ConfigService({ DATA_STORE: store }));
      await expect(
        db.initializeClean({
          engine: "pglite",
          directory: join(tmpdir(), "unopened-clean"),
          initializationId: randomUUID(),
          exclusiveProvisioning: true,
        }),
      ).rejects.toThrow("clean_target_binding_invalid");
      await db.onApplicationShutdown();
    },
  );
});

describe("one-shot operator entrypoint", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  it("prints help without requiring database settings and rejects implicit/default activation", async () => {
    const output = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    await expect(runCleanInitializer(["--help"])).resolves.toBeUndefined();
    expect(output.mock.calls.map((c) => c[0]).join("")).toContain("exclusive provisioning");
    await expect(runCleanInitializer([])).rejects.toThrow("clean_initializer_arguments_invalid");
  });
  it("initializes and closes an owned PGlite database through the dedicated entrypoint", async () => {
    const f = await fixture("pglite");
    if (f.binding.engine !== "pglite") throw new Error("test_fixture_engine");
    const file = join(tmpdir(), "bh-slice2-binding-" + randomUUID() + ".json");
    try {
      writeFileSync(file, JSON.stringify(f.binding), { flag: "wx" });
      vi.stubEnv("DATA_STORE", "pglite");
      vi.stubEnv("PGLITE_DATA_DIR", f.binding.directory);
      vi.stubEnv("DEMO_USERS_ENABLED", "false");
      const output = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      await runCleanInitializer(["--binding", file]);
      expect(output.mock.calls.map((c) => c[0]).join("")).toContain('"status":"INITIALIZED"');
      expect(output.mock.calls.map((c) => c[0]).join("")).not.toContain(f.binding.directory);
      await f.db.onModuleInit();
      await assertZeroOperationalRows(executor(f.db));
    } finally {
      rmSync(file, { force: true });
      await f.cleanup();
    }
  }, 60_000);
});
