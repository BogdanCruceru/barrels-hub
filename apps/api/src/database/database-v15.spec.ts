import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  scopeBusinessSnapshot,
  scopeIds as ids,
  scopePostgresHarness,
  scopeTestDatabase,
  seedScopeFixture,
  v15Internals,
} from "../../test/management-scopes.fixture";
import {
  POSTGRES_SCHEMA_V15_LOCK_SQL,
  POSTGRES_SCHEMA_V15_SECURITY_SQL,
  SCHEMA_MIGRATION_V15_SQL,
  type DatabaseService,
} from "./database.service";

const expectedLedger = Array.from({ length: 15 }, (_, index) => index + 1);
const ledger = async (db: DatabaseService) =>
  (
    await db.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version")
  ).rows.map((row) => row.version);
const scopes = async (db: DatabaseService) =>
  (await db.query("SELECT * FROM user_management_scopes ORDER BY id")).rows;

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !scopePostgresHarness.target.allowed)(
    `v15 Management Scopes migration ${engine}`,
    () => {
      let fixture: Awaited<ReturnType<typeof scopeTestDatabase>> | undefined;
      afterEach(async () => {
        await fixture?.cleanup();
        fixture = undefined;
      }, 60_000);
      const start = async (version: 14 | 15 = 15) => {
        fixture = await scopeTestDatabase(engine, version);
        return fixture.database;
      };

      it("clean-starts through v15 with exact structure, correct ledger and zero scopes", async () => {
        const db = await start();
        expect(await ledger(db)).toEqual(expectedLedger);
        expect(await scopes(db)).toEqual([]);
        const columns = await db.query(
          "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_management_scopes' ORDER BY ordinal_position",
        );
        expect(columns.rows).toEqual([
          { column_name: "id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "user_id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "location_id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "division_id", data_type: "uuid", is_nullable: "YES" },
          { column_name: "active", data_type: "boolean", is_nullable: "NO" },
          { column_name: "created_at", data_type: "timestamp with time zone", is_nullable: "NO" },
          { column_name: "updated_at", data_type: "timestamp with time zone", is_nullable: "NO" },
        ]);
        const constraints = await db.query(
          "SELECT contype, confdeltype, confmatchtype FROM pg_constraint WHERE conrelid = 'user_management_scopes'::regclass AND contype = 'f'",
        );
        expect(constraints.rows).toHaveLength(4);
        expect(
          constraints.rows.every((row) => row.confdeltype === "r" && row.confmatchtype === "s"),
        ).toBe(true);
      }, 60_000);

      it("upgrades v14 without backfill or existing business data changes, then restarts idempotently", async () => {
        const db = await start(14);
        await seedScopeFixture(db);
        const before = await scopeBusinessSnapshot(db);
        expect(await ledger(db)).toEqual(expectedLedger.slice(0, 14));
        await v15Internals(db).runSchemaMigrationV15();
        expect(await ledger(db)).toEqual(expectedLedger);
        expect(await scopes(db)).toEqual([]);
        expect(await scopeBusinessSnapshot(db)).toEqual(before);
        const scopeId = randomUUID();
        await db.query(
          "INSERT INTO user_management_scopes (id, user_id, location_id, division_id) VALUES ($1,$2,$3,NULL)",
          [scopeId, ids.lm, ids.location],
        );
        const stored = await scopes(db);
        const marker = (await db.query("SELECT * FROM schema_migrations WHERE version = 15")).rows;
        await db.onApplicationShutdown();
        const restarted = fixture!.make();
        await restarted.onModuleInit();
        expect(await scopes(restarted)).toEqual(stored);
        expect(
          (await restarted.query("SELECT * FROM schema_migrations WHERE version = 15")).rows,
        ).toEqual(marker);
        expect(await scopeBusinessSnapshot(restarted)).toEqual(before);
      }, 60_000);

      it("enforces single and composite FKs, NULL scopes, full-history uniqueness and RESTRICT", async () => {
        const db = await start();
        await seedScopeFixture(db);
        const insert = (
          userId: string,
          locationId: string,
          divisionId: string | null,
          active = true,
        ) =>
          db.query(
            "INSERT INTO user_management_scopes (id,user_id,location_id,division_id,active) VALUES ($1,$2,$3,$4,$5)",
            [randomUUID(), userId, locationId, divisionId, active],
          );
        await insert(ids.dm, ids.location, ids.division, false);
        await insert(ids.lm, ids.location, null, false);
        await expect(insert(ids.dm, ids.location, ids.division)).rejects.toMatchObject({
          code: "23505",
          constraint: "user_management_scopes_specific_unique",
        });
        await expect(insert(ids.lm, ids.location, null)).rejects.toMatchObject({
          code: "23505",
          constraint: "user_management_scopes_location_wide_unique",
        });
        await expect(insert(randomUUID(), ids.location, null)).rejects.toMatchObject({
          code: "23503",
        });
        await expect(insert(ids.dm, randomUUID(), null)).rejects.toMatchObject({ code: "23503" });
        await expect(insert(ids.dm, ids.location, randomUUID())).rejects.toMatchObject({
          code: "23503",
        });
        await expect(insert(ids.dm, ids.otherLocation, ids.division)).rejects.toMatchObject({
          code: "23503",
          constraint: "user_management_scopes_location_division_fkey",
        });
        await expect(insert(ids.dm, ids.location, ids.otherDivision)).rejects.toMatchObject({
          code: "23503",
        });
        // Location-wide scope may coexist with a specific scope, but no duplicate identity.
        await insert(ids.dm, ids.location, null);
        await expect(db.query("DELETE FROM users WHERE id = $1", [ids.lm])).rejects.toMatchObject({
          code: expect.stringMatching(/^(23001|23503)$/),
        });
        await expect(
          db.query("DELETE FROM location_divisions WHERE id = $1", [ids.mapping]),
        ).rejects.toMatchObject({ code: expect.stringMatching(/^(23001|23503)$/) });
      }, 60_000);

      it("rolls back DDL, security and ledger together after a controlled migration failure", async () => {
        const db = await start(14);
        const internal = v15Internals(db);
        const original = internal.applySchemaMigrationV15.bind(db);
        internal.applySchemaMigrationV15 = async (...args) => {
          await original(...args);
          throw new Error("controlled v15 failure");
        };
        await expect(internal.runSchemaMigrationV15()).rejects.toThrow("controlled v15 failure");
        expect(
          (await db.query("SELECT to_regclass('public.user_management_scopes') AS relation"))
            .rows[0]?.relation,
        ).toBeNull();
        expect(await ledger(db)).toEqual(expectedLedger.slice(0, 14));
        internal.applySchemaMigrationV15 = original;
        await internal.runSchemaMigrationV15();
        expect(await ledger(db)).toEqual(expectedLedger);
      }, 60_000);

      it("rejects partial table state without stamping v15", async () => {
        const db = await start(14);
        await db.query("CREATE TABLE user_management_scopes (id uuid)");
        await expect(v15Internals(db).runSchemaMigrationV15()).rejects.toThrow(
          "v15 partial state detected",
        );
        expect(await ledger(db)).toEqual(expectedLedger.slice(0, 14));
      }, 60_000);

      it("rejects a missing predecessor or a later ledger marker", async () => {
        const db = await start(14);
        await db.query("DELETE FROM schema_migrations WHERE version = 14");
        await expect(v15Internals(db).runSchemaMigrationV15()).rejects.toThrow(
          "v15 ledger invariant",
        );
        await db.query("INSERT INTO schema_migrations (version) VALUES (14), (16)");
        await expect(v15Internals(db).runSchemaMigrationV15()).rejects.toThrow(
          "v15 ledger invariant",
        );
        expect(
          (await db.query("SELECT to_regclass('public.user_management_scopes') AS relation"))
            .rows[0]?.relation,
        ).toBeNull();
      }, 60_000);

      it.each([
        [
          "nullable division",
          "ALTER TABLE user_management_scopes ALTER COLUMN division_id SET NOT NULL",
        ],
        ["default", "ALTER TABLE user_management_scopes ALTER COLUMN active SET DEFAULT false"],
        [
          "mapping FK",
          "ALTER TABLE user_management_scopes DROP CONSTRAINT user_management_scopes_location_division_fkey",
        ],
        [
          "wide unique predicate",
          "DROP INDEX user_management_scopes_location_wide_unique; CREATE UNIQUE INDEX user_management_scopes_location_wide_unique ON user_management_scopes(user_id,location_id) WHERE division_id IS NULL AND active",
        ],
        [
          "specific unique predicate",
          "DROP INDEX user_management_scopes_specific_unique; CREATE UNIQUE INDEX user_management_scopes_specific_unique ON user_management_scopes(user_id,location_id,division_id) WHERE division_id IS NOT NULL AND active",
        ],
        [
          "nonunique index",
          "DROP INDEX user_management_scopes_specific_unique; CREATE INDEX user_management_scopes_specific_unique ON user_management_scopes(user_id,location_id,division_id) WHERE division_id IS NOT NULL",
        ],
      ])(
        "fails closed on %s drift without silent repair",
        async (_name, sql) => {
          const db = await start();
          for (const statement of sql
            .split(";")
            .map((part) => part.trim())
            .filter(Boolean))
            await db.query(statement);
          await expect(v15Internals(db).runSchemaMigrationV15()).rejects.toThrow(
            "v15 invariant verification failed",
          );
          expect(await ledger(db)).toEqual(expectedLedger);
        },
        60_000,
      );

      if (engine === "postgres") {
        it("serializes simultaneous v14-to-v15 startups with exactly one marker", async () => {
          const db = await start(14);
          await seedScopeFixture(db);
          const before = await scopeBusinessSnapshot(db);
          const first = fixture!.make();
          const second = fixture!.make();
          await Promise.all([first.onModuleInit(), second.onModuleInit()]);
          expect(await ledger(first)).toEqual(expectedLedger);
          expect(await scopes(first)).toEqual([]);
          expect(await scopeBusinessSnapshot(first)).toEqual(before);
        }, 120_000);

        it("enables RLS, removes inherited default PUBLIC/anon/authenticated table and column grants, with no policies", async () => {
          const db = await start(14);
          // Roles exist only in our local disposable PostgreSQL container.
          await db.query(
            "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END $$",
          );
          await db.query(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO PUBLIC, anon, authenticated",
          );
          await v15Internals(db).runSchemaMigrationV15();
          const security = await db.query(`SELECT relrowsecurity, relforcerowsecurity,
          (SELECT count(*)::int FROM pg_policy WHERE polrelid = c.oid) AS policies,
          (SELECT count(*)::int FROM aclexplode(c.relacl) acl WHERE acl.grantee = 0 OR acl.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon','authenticated'))) AS unsafe_acl
          FROM pg_class c WHERE c.oid = 'public.user_management_scopes'::regclass`);
          expect(security.rows).toEqual([
            { relrowsecurity: true, relforcerowsecurity: false, policies: 0, unsafe_acl: 0 },
          ]);
          for (const role of ["anon", "authenticated"]) {
            for (const privilege of [
              "SELECT",
              "INSERT",
              "UPDATE",
              "DELETE",
              "TRUNCATE",
              "REFERENCES",
              "TRIGGER",
            ]) {
              expect(
                (
                  await db.query(
                    "SELECT has_table_privilege($1, 'public.user_management_scopes', $2) AS allowed",
                    [role, privilege],
                  )
                ).rows[0]?.allowed,
              ).toBe(false);
            }
            await expect(
              db.transaction(async (transaction) => {
                await transaction.query(`SET LOCAL ROLE ${role}`);
                await transaction.query("SELECT * FROM user_management_scopes");
              }),
            ).rejects.toMatchObject({ code: "42501" });
          }
        }, 60_000);

        it.each([
          "ALTER TABLE user_management_scopes DISABLE ROW LEVEL SECURITY",
          "CREATE POLICY unsafe_scope_policy ON user_management_scopes USING (true)",
          "GRANT SELECT ON user_management_scopes TO PUBLIC",
          "GRANT SELECT (id) ON user_management_scopes TO PUBLIC",
        ])(
          "rejects security drift: %s",
          async (sql) => {
            const db = await start();
            await db.query(sql);
            await expect(v15Internals(db).runSchemaMigrationV15()).rejects.toThrow(
              "v15 invariant verification failed",
            );
          },
          60_000,
        );
      }
    },
  );
}

describe("v15 declaration", () => {
  it("uses its own lock, no backfill and only the new configuration table", () => {
    expect(POSTGRES_SCHEMA_V15_LOCK_SQL).toBe(
      "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v15'))",
    );
    expect(SCHEMA_MIGRATION_V15_SQL).not.toMatch(
      /\b(INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|ALTER TABLE)\b/i,
    );
    expect(POSTGRES_SCHEMA_V15_SECURITY_SQL).toContain("ENABLE ROW LEVEL SECURITY");
    expect(POSTGRES_SCHEMA_V15_SECURITY_SQL).not.toContain("CREATE POLICY");
  });
});
