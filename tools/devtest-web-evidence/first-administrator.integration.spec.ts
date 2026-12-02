import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { type AuthPrincipal } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AdminOrganizationService } from "../admin-organization/admin-organization.service";
import { AdminUsersService } from "../admin-users/admin-users.service";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { APPLICATION_TABLES } from "../database/database-initialization";
import type { CleanTargetBinding } from "../database/clean-target";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import {
  FirstAdministratorService,
  FIRST_ADMINISTRATOR_ACTION,
  FIRST_ADMINISTRATOR_ACTOR,
} from "./first-administrator.service";
import { IdentityService } from "./identity.service";
import { AuthService } from "./auth.service";
import { SessionRepository } from "./session.repository";
import { runFirstAdministrator } from "./bootstrap-first-administrator";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_firstadmin",
  sourceConnectionString: process.env.BH103_CLEAN_START_POSTGRES_URL,
});
type Engine = "postgres" | "pglite";
// The v16 clean baseline is covered by its receipt. Only v17–v23 actually run.
const cleanV23Migrations = [17, 18, 19, 20, 21, 22, 23] as const;
const unsupportedMigration = 24;
const account = () => ({
  displayName: "  Synthetic Administrator  ",
  employeeCode: "  SYNTHETIC.ADMIN  ",
  secret: Array.from({ length: 4 }, (_, i) => String(i + 3)).join(""),
});
const internal = (db: DatabaseService) =>
  db as unknown as {
    connect(): Promise<void>;
    bootstrapPhase(phase: string): Promise<void>;
    runLegacyMigrations(): Promise<void>;
    runSchemaMigrationV17(): Promise<void>;
  };
async function fixture(engine: Engine, initialize = true) {
  if (engine === "postgres") await harness.ensureDisposableClusterRoles();
  const created =
    engine === "postgres" ? await harness.createDatabase("bh103_firstadmin_cli") : undefined;
  const directory =
    engine === "pglite"
      ? realpathSync(mkdtempSync(join(tmpdir(), "bh-first-admin-test-")))
      : undefined;
  const settings = created
    ? {
        DATA_STORE: "postgres",
        DATABASE_URL: created.connectionString,
        DEMO_USERS_ENABLED: "false",
      }
    : { DATA_STORE: "pglite", PGLITE_DATA_DIR: directory, DEMO_USERS_ENABLED: "false" };
  const config = new ConfigService(settings);
  const handles: DatabaseService[] = [];
  const make = (extra: Record<string, unknown> = {}) => {
    const db = new DatabaseService(new ConfigService({ ...settings, ...extra }));
    handles.push(db);
    return db;
  };
  let binding: CleanTargetBinding;
  if (created) {
    const pool = new Pool({ connectionString: created.connectionString });
    try {
      const row = (
        await pool.query(
          "SELECT current_database() AS database,current_user AS user,host(inet_server_addr()) AS address,inet_server_port() AS port",
        )
      ).rows[0];
      binding = {
        engine,
        database: row.database,
        user: row.user,
        serverAddress: row.address,
        serverPort: row.port,
        initializationId: randomUUID(),
        exclusiveProvisioning: true,
      } as CleanTargetBinding;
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
  const initializer = make();
  if (initialize) await initializer.initializeClean(binding);
  await initializer.onApplicationShutdown();
  const db = make();
  const service = (target = db) => new FirstAdministratorService(target, config);
  return {
    db,
    binding,
    config,
    make,
    service,
    created,
    directory,
    cleanup: async () => {
      if (created) await harness.closeAndDrop(created, handles);
      else {
        for (const handle of handles) await handle.onApplicationShutdown();
        const exact = realpathSync(directory!);
        if (!exact.startsWith(realpathSync(tmpdir()) + sep + "bh-first-admin-test-"))
          throw new Error("unsafe_test_cleanup");
        rmSync(exact, { recursive: true });
      }
    },
  };
}
async function snapshot(db: DatabaseService) {
  const rows = [];
  for (const table of [...APPLICATION_TABLES, "schema_initialization"].sort()) {
    rows.push([table, (await db.query(`SELECT * FROM public.${table} ORDER BY 1`)).rows]);
  }
  for (const name of ["task_code_seq", "work_request_code_seq"])
    rows.push([name, (await db.query(`SELECT * FROM public.${name}`)).rows]);
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}
async function emptyAccountState(db: DatabaseService) {
  expect((await db.query("SELECT count(*)::int AS n FROM users")).rows[0]?.n).toBe(0);
  expect((await db.query("SELECT count(*)::int AS n FROM audit_events")).rows[0]?.n).toBe(0);
}

async function migrationVersions(db: DatabaseService) {
  const { rows } = await db.query("SELECT version FROM public.schema_migrations ORDER BY version");
  return rows.map(({ version }) => Number(version));
}

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !harness.target.allowed)(
    "first Administrator " + engine,
    () => {
      let f: Awaited<ReturnType<typeof fixture>> | undefined;
      afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await f?.cleanup();
        f = undefined;
      }, 60_000);
      async function start(initialize = true) {
        f = await fixture(engine, initialize);
        return f;
      }

      it("creates exactly the approved records without lifecycle/migrations, then restarts and onboards through existing services", async () => {
        const { db, binding, service, config, make } = await start();
        const startup = vi.spyOn(db, "onModuleInit");
        const initialize = vi.spyOn(db, "initializeClean");
        const legacy = vi.spyOn(internal(db), "runLegacyMigrations");
        const v17 = vi.spyOn(internal(db), "runSchemaMigrationV17");
        const demo = vi.spyOn(
          IdentityService.prototype as unknown as { seedUsers(): unknown },
          "seedUsers",
        );
        const observer = make();
        try {
          await internal(observer).connect();
          expect(await migrationVersions(observer)).toEqual(cleanV23Migrations);
        } finally {
          await observer.onApplicationShutdown();
        }
        const result = await service().bootstrap(binding, account());
        for (const spy of [startup, initialize, legacy, v17, demo])
          expect(spy).not.toHaveBeenCalled();
        for (const table of APPLICATION_TABLES) {
          const expected = table === "schema_migrations" ? cleanV23Migrations.length : ["users", "audit_events"].includes(table) ? 1 : 0;
          expect(
            (await db.query(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0]?.n,
            table,
          ).toBe(expected);
        }
        expect(await migrationVersions(db)).toEqual(cleanV23Migrations);
        const row = (await db.query("SELECT * FROM users")).rows[0]!;
        expect({
          ...row,
          secret_hash: "[redacted]",
          created_at: true,
          updated_at: true,
        }).toMatchObject({
          id: result.userId,
          display_name: "Synthetic Administrator",
          employee_code: "synthetic.admin",
          email: null,
          active: true,
          roles: ["EXECUTIVE_MANAGER"],
          location_ids: [],
          failed_login_attempts: 0,
          locked_until: null,
        });
        expect(/^[0-9a-f]{32}:[0-9a-f]{128}$/.test(row.secret_hash)).toBe(true);
        const audit = (await db.query("SELECT * FROM audit_events")).rows[0]!;
        expect(audit).toMatchObject({
          actor_id: FIRST_ADMINISTRATOR_ACTOR,
          action: FIRST_ADMINISTRATOR_ACTION,
          resource_id: result.userId,
          metadata: {
            subjectUserId: result.userId,
            initializationId: binding.initializationId,
            executionMode: "operator_cli",
          },
        });
        expect(audit.actor_id).not.toBe(result.userId);
        const beforeRestart = await snapshot(db);
        await db.onApplicationShutdown();
        const restarted = make();
        await restarted.onModuleInit();
        expect(await snapshot(restarted)).toBe(beforeRestart);
        const identity = new IdentityService(config, restarted);
        const jwt = new JwtService({ secret: randomBytes(32).toString("hex") });
        const loginService = new AuthService(
          new AuditService(restarted),
          identity,
          jwt,
          {} as never,
          {} as never,
          {} as never,
        );
        const login = await loginService.login({
          username: "SYNTHETIC.ADMIN",
          pin: account().secret,
        });
        const principal = login.principal;
        expect(jwt.verify(login.accessToken).userId).toBe(result.userId);
        const session = await new SessionRepository(restarted).createSessionFamily({
          userId: result.userId,
          familyId: randomUUID(),
          tokenId: randomUUID(),
          tokenHash: randomBytes(32),
          tokenHashKeyVersion: 1,
          absoluteTtlSeconds: 3600,
          idleTtlSeconds: 1800,
          maxActiveFamilies: 10,
        });
        expect(session.status).toBe("created"); // Login/session creation, never bootstrap, owns this later write.
        expect(principal).toMatchObject({
          userId: result.userId,
          roles: ["EXECUTIVE_MANAGER"],
          locationIds: [],
        });
        const authorization = new AuthorizationService();
        expect(() => authorization.assertCanAdministerUsers(principal)).not.toThrow();
        expect(authorization.getEffectiveReportLocationIds(principal)).toEqual([]);
        expect(() => authorization.assertCanCreateRequest(principal, randomUUID())).toThrow();
        const catalog = new AdminOrganizationRepository(restarted);
        const auditService = new AuditService(restarted);
        const organization = new AdminOrganizationService(auditService, authorization, catalog);
        const users = new AdminUsersService(
          auditService,
          authorization,
          identity,
          new OrganizationService(restarted, catalog),
          undefined,
          catalog,
        );
        const normal = {
          ...account(),
          active: true,
          roles: ["EXECUTIVE_MANAGER"],
          locationIds: [],
        };
        await expect(users.create(normal, principal)).rejects.toThrow();
        await expect(users.update(result.userId, normal, principal)).rejects.toThrow();
        const location = await organization.createLocation(
          { code: "S3", name: "Synthetic Location" },
          principal,
        );
        const division = await organization.createDivision(
          { code: "S3", name: "Synthetic Division" },
          principal,
        );
        await organization.createLocationDivision(
          { locationId: location.id, divisionId: division.id },
          principal,
        );
        const next = await users.create(
          { ...normal, employeeCode: "synthetic.second", locationIds: [location.id] },
          principal,
        );
        expect(next.roles).toEqual(["EXECUTIVE_MANAGER"]);
        const nextRow = (
          await restarted.query("SELECT secret_hash FROM users WHERE id=$1", [next.id])
        ).rows[0]!;
        expect(nextRow.secret_hash === row.secret_hash).toBe(false); // Same synthetic PIN, independent random salt.
        await expect(
          users.update(
            next.id,
            {
              ...normal,
              displayName: "Updated synthetic user",
              employeeCode: "synthetic.second",
              locationIds: [location.id],
            },
            principal,
          ),
        ).resolves.toMatchObject({ displayName: "Updated synthetic user" });
        const staff: AuthPrincipal = { ...principal, roles: ["STAFF"] };
        await expect(
          organization.createLocation({ code: "DENIED", name: "Denied" }, staff),
        ).rejects.toThrow();
        await expect(
          users.create({ ...normal, locationIds: [location.id] }, staff),
        ).rejects.toThrow();
        expect(authorization.getEffectiveReportLocationIds(principal)).toEqual([]);
        expect(() => authorization.assertCanCreateRequest(principal, location.id)).toThrow();
      }, 60_000);

      it("preserves five-failure ten-minute lockout, PIN login and inactive rejection", async () => {
        const { db, binding, service, config } = await start();
        const { userId } = await service().bootstrap(binding, account());
        const identity = new IdentityService(config, db);
        const wrong = account().secret.split("").reverse().join("");
        const now = Date.now();
        for (let i = 0; i < 5; i++)
          expect(await identity.authenticate("synthetic.admin", wrong)).toBeNull();
        const state = (
          await db.query("SELECT failed_login_attempts,locked_until FROM users WHERE id=$1", [
            userId,
          ])
        ).rows[0]!;
        expect(state.failed_login_attempts).toBe(5);
        expect(new Date(state.locked_until).getTime()).toBeGreaterThanOrEqual(now + 600_000);
        expect(new Date(state.locked_until).getTime()).toBeLessThan(Date.now() + 601_000);
        expect(await identity.authenticate("synthetic.admin", account().secret)).toBeNull();
        await db.query("UPDATE users SET locked_until=now()-interval '1 second' WHERE id=$1", [
          userId,
        ]);
        expect(await identity.authenticate("synthetic.admin", account().secret)).not.toBeNull();
        await db.query("UPDATE users SET active=false WHERE id=$1", [userId]);
        expect(await identity.authenticate("synthetic.admin", account().secret)).toBeNull();
      }, 60_000);

      it.each(engine === "postgres" ? ["default", "repeatable read"] : ["default"])(
        "serializes different-username attempts with %s isolation defaults",
        async (isolation) => {
          const { db, binding, service, make, created } = await start();
          if (isolation === "repeatable read") {
            const setup = new Pool({ connectionString: created!.connectionString });
            try {
              // Change only this generated disposable DB, before opening bootstrap connections.
              await setup.query(
                `ALTER DATABASE "${created!.databaseName}" SET default_transaction_isolation = 'repeatable read'`,
              );
            } finally {
              await setup.end();
            }
          }
          const other = engine === "postgres" ? make() : db;
          const outcomes = await Promise.allSettled([
            service().bootstrap(binding, account()),
            service(other).bootstrap(binding, { ...account(), employeeCode: "synthetic.other" }),
          ]);
          expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
          expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
          expect((await db.query("SELECT count(*)::int AS n FROM users")).rows[0]?.n).toBe(1);
          expect((await db.query("SELECT count(*)::int AS n FROM audit_events")).rows[0]?.n).toBe(
            1,
          );
          const before = await snapshot(db);
          await expect(service().bootstrap(binding, account())).rejects.toThrow(/^first_admin_/);
          expect(await snapshot(db)).toBe(before);
        },
        60_000,
      );

      it.each([
        "after-user",
        "audit-insert",
        "service-postconditions",
        "database-postconditions",
        "before-commit",
      ])(
        "rolls back both records at %s",
        async (failure) => {
          const { db, binding, service } = await start();
          await internal(db).connect();
          const before = await snapshot(db);
          const bootstrap = service();
          if (failure === "audit-insert")
            vi.spyOn(AuditService.prototype, "record").mockRejectedValue(
              new Error("synthetic_sensitive_database_error"),
            );
          else if (failure === "after-user" || failure === "service-postconditions") {
            vi.spyOn(
              bootstrap as unknown as { phase(phase: string): Promise<void> },
              "phase",
            ).mockImplementation(async (phase) => {
              if (phase === (failure === "after-user" ? "after-user" : "before-postconditions"))
                throw new Error("synthetic_sensitive_database_error");
            });
          } else
            vi.spyOn(internal(db), "bootstrapPhase").mockImplementation(async (phase) => {
              if (
                phase === (failure === "before-commit" ? "before-commit" : "before-postconditions")
              )
                throw new Error("synthetic_sensitive_database_error");
            });
          await expect(bootstrap.bootstrap(binding, account())).rejects.toMatchObject({
            code: "first_admin_failed",
          });
          await emptyAccountState(db);
          expect(await snapshot(db)).toBe(before);
        },
        60_000,
      );

      it("fails postcondition validation when the audit primitive does not actually insert", async () => {
        const { db, binding, service } = await start();
        vi.spyOn(AuditService.prototype, "record").mockImplementation(async (event) => ({
          ...event,
          id: randomUUID(),
          occurredAt: new Date().toISOString(),
        }));
        await expect(service().bootstrap(binding, account())).rejects.toMatchObject({
          code: "first_admin_postcondition_failed",
        });
        await emptyAccountState(db);
      }, 60_000);

      it("reports uncertain commit acknowledgement without retry or deleting the committed records", async () => {
        const { db, binding, service } = await start();
        const insert = vi.spyOn(IdentityService.prototype, "createUser");
        vi.spyOn(internal(db), "bootstrapPhase").mockImplementation(async (phase) => {
          if (phase === "after-commit") throw new Error("lost_ack");
        });
        await expect(service().bootstrap(binding, account())).rejects.toMatchObject({
          code: "first_admin_commit_outcome_unknown_verification_required",
        });
        expect(insert).toHaveBeenCalledTimes(1);
        expect((await db.query("SELECT count(*)::int AS n FROM users")).rows[0]?.n).toBe(1);
        expect((await db.query("SELECT count(*)::int AS n FROM audit_events")).rows[0]?.n).toBe(1);
        await expect(service().bootstrap(binding, account())).rejects.toThrow();
        expect(insert).toHaveBeenCalledTimes(1);
      }, 60_000);

      it.each(["receipt", "target"])(
        "rejects wrong %s without mutations",
        async (kind) => {
          const { db, binding, service } = await start();
          await internal(db).connect();
          const before = await snapshot(db);
          const wrong =
            kind === "receipt"
              ? { ...binding, initializationId: randomUUID() }
              : binding.engine === "postgres"
                ? { ...binding, database: "wrong_test" }
                : { ...binding, directory: binding.directory + "-wrong" };
          await expect(service().bootstrap(wrong, account())).rejects.toThrow(/^first_admin_/);
          expect(await snapshot(db)).toBe(before);
        },
        60_000,
      );

      it.each(["fresh", "legacy-v1", "legacy-v16", "legacy-v17"])(
        "rejects %s without running startup",
        async (kind) => {
          const { db, binding, service } = await start(false);
          // Fixture construction alone may initialize legacy schema; bootstrap itself must not.
          if (kind.startsWith("legacy")) {
            await internal(db).connect();
            await internal(db).runLegacyMigrations();
            if (kind === "legacy-v1")
              await db.query("DELETE FROM schema_migrations WHERE version>1");
            if (kind === "legacy-v17") await internal(db).runSchemaMigrationV17();
          } else await internal(db).connect();
          const before = await db.query(
            "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'",
          );
          const startup = vi.spyOn(db, "onModuleInit");
          const initialize = vi.spyOn(db, "initializeClean");
          await expect(service().bootstrap(binding, account())).rejects.toThrow(/^first_admin_/);
          expect(startup).not.toHaveBeenCalled();
          expect(initialize).not.toHaveBeenCalled();
          expect(
            (await db.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'"))
              .rows,
          ).toEqual(before.rows);
        },
        60_000,
      );

      it.each([
        "baseline",
        "checksum",
        "coverage",
        "missing-receipt",
        "unsupported",
        "ledger",
        "metadata",
        "extra-object",
      ])(
        "rejects malformed provenance: %s",
        async (kind) => {
          const { db, binding, service } = await start();
          await internal(db).connect();
          if (["baseline", "checksum", "coverage", "missing-receipt"].includes(kind)) {
            await db.query("ALTER TABLE schema_initialization DISABLE TRIGGER USER");
            // Intentionally invalid disposable fixture; remove checks only for tampering, then restore trigger state.
            const checks = (
              await db.query(
                "SELECT conname FROM pg_constraint WHERE conrelid='schema_initialization'::regclass AND contype='c'",
              )
            ).rows;
            for (const check of checks)
              await db.query(
                `ALTER TABLE schema_initialization DROP CONSTRAINT "${check.conname}"`,
              );
            if (kind === "missing-receipt") await db.query("DELETE FROM schema_initialization");
            else
              await db.query(
                `UPDATE schema_initialization SET ${kind === "baseline" ? "baseline_id='wrong'" : kind === "checksum" ? "baseline_checksum='wrong'" : "baseline_version=15"}`,
              );
            await db.query("ALTER TABLE schema_initialization ENABLE TRIGGER USER");
          } else if (kind === "unsupported") {
            expect(await migrationVersions(db)).toEqual(cleanV23Migrations);
            await db.query("INSERT INTO schema_migrations(version) VALUES($1)", [unsupportedMigration]);
            expect(await migrationVersions(db)).toEqual([...cleanV23Migrations, unsupportedMigration]);
          } else if (kind === "ledger")
            await db.query("INSERT INTO schema_migrations(version) VALUES(16)");
          else if (kind === "metadata")
            await db.query("ALTER TABLE schema_initialization ADD COLUMN unexpected text");
          else await db.query("CREATE TABLE unexpected(id integer)");
          await expect(service().bootstrap(binding, account())).rejects.toThrow(/^first_admin_/);
          await emptyAccountState(db);
        },
        60_000,
      );

      it.each([
        "active-staff",
        "inactive",
        "executive",
        "audit",
        "location",
        "division",
        "task-sequence",
        "request-sequence",
      ])(
        "rejects preexisting state: %s",
        async (kind) => {
          const { db, binding, service, config } = await start();
          await internal(db).connect();
          if (["active-staff", "inactive", "executive"].includes(kind))
            await new IdentityService(config, db).createUser({
              ...account(),
              active: kind !== "inactive",
              roles: kind === "executive" ? ["EXECUTIVE_MANAGER"] : ["STAFF"],
              locationIds: [],
            });
          else if (kind === "audit")
            await new AuditService(db).record({
              action: FIRST_ADMINISTRATOR_ACTION,
              actorId: FIRST_ADMINISTRATOR_ACTOR,
              resourceId: randomUUID(),
              resourceType: "user",
            });
          else if (kind === "location" || kind === "division")
            await db.query(
              `INSERT INTO ${kind === "location" ? "locations" : "divisions"}(id,code,name) VALUES($1,'S3','Synthetic')`,
              [randomUUID()],
            );
          else
            await db.query(
              `SELECT nextval('${kind === "task-sequence" ? "task_code_seq" : "work_request_code_seq"}')`,
            );
          const before = await snapshot(db);
          await expect(service().bootstrap(binding, account())).rejects.toMatchObject({
            code: "first_admin_precondition_failed",
          });
          expect(await snapshot(db)).toBe(before);
        },
        60_000,
      );

      if (engine === "postgres") {
        it("sanitizes checked-out connection loss after user insertion and leaves no partial records", async () => {
          const { db, binding, service, created } = await start();
          const observer = new Pool({ connectionString: created!.connectionString });
          const bootstrap = service();
          vi.spyOn(
            bootstrap as unknown as { phase(phase: string): Promise<void> },
            "phase",
          ).mockImplementation(async (phase) => {
            if (phase !== "after-user") return;
            const sessions = (
              await observer.query(
                "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND state='idle in transaction' AND pid<>pg_backend_pid()",
              )
            ).rows;
            expect(sessions).toHaveLength(1);
            await observer.query("SELECT pg_terminate_backend($1)", [sessions[0]!.pid]);
            await new Promise((resolve) => setTimeout(resolve, 50));
          });
          try {
            await expect(bootstrap.bootstrap(binding, account())).rejects.toMatchObject({
              code: "first_admin_failed",
            });
            await emptyAccountState(db);
          } finally {
            await observer.end();
          }
        }, 60_000);

        it("blocks an ordinary writer and rechecks emptiness after that writer commits", async () => {
          const { db, binding, service, created } = await start();
          const pool = new Pool({ connectionString: created!.connectionString });
          const writer = await pool.connect();
          try {
            await writer.query("BEGIN");
            await writer.query(
              "INSERT INTO locations(id,code,name) VALUES($1,'RACE','Synthetic competitor')",
              [randomUUID()],
            );
            let settled = false;
            const running = service()
              .bootstrap(binding, account())
              .finally(() => {
                settled = true;
              });
            const rejected = expect(running).rejects.toMatchObject({
              code: "first_admin_precondition_failed",
            });
            await new Promise((resolve) => setTimeout(resolve, 200));
            expect(settled).toBe(false);
            await writer.query("COMMIT");
            await rejected;
            await emptyAccountState(db);
          } finally {
            await writer.query("ROLLBACK");
            writer.release();
            await pool.end();
          }
        }, 60_000);
        it("times out on the dedicated advisory lock with no partial writes", async () => {
          const { db, binding, service, created } = await start();
          const pool = new Pool({ connectionString: created!.connectionString });
          const owner = await pool.connect();
          try {
            await owner.query("BEGIN");
            await owner.query("SELECT pg_advisory_xact_lock(103,1701)");
            await expect(service().bootstrap(binding, account())).rejects.toMatchObject({
              code: "first_admin_lock_unavailable",
            });
            await emptyAccountState(db);
          } finally {
            await owner.query("ROLLBACK");
            owner.release();
            await pool.end();
          }
        }, 30_000);
      } else {
        it.each(["success", "mismatch", "cancel", "invalid"])(
          "actual isolated CLI: %s, non-echoing input and no lifecycle calls",
          async (mode) => {
            const { db, binding, directory } = await start();
            const path = join(directory!, "approved-test-binding.json");
            writeFileSync(path, JSON.stringify(binding));
            const input = Object.assign(new PassThrough(), {
              isTTY: true,
              isRaw: false,
              setRawMode(mode: boolean) {
                this.isRaw = mode;
                return this;
              },
            });
            const output = Object.assign(new PassThrough(), { isTTY: true });
            const answers = [
              binding.initializationId,
              account().displayName,
              account().employeeCode,
              "",
              account().secret,
              account().secret,
            ];
            if (mode === "mismatch") answers[5] = account().secret.split("").reverse().join("");
            if (mode === "cancel") answers[4] = "\u0003";
            if (mode === "invalid") {
              answers[4] = "invalid";
              answers[5] = "invalid";
            }
            let printed = "";
            output.on("data", (chunk) => {
              const text = chunk.toString();
              printed += text;
              if (text.endsWith(": ")) queueMicrotask(() => input.write(answers.shift()! + "\r"));
            });
            vi.spyOn(process, "stdin", "get").mockReturnValue(input as never);
            vi.spyOn(process, "stdout", "get").mockReturnValue(output as never);
            vi.stubEnv("DATA_STORE", "pglite");
            vi.stubEnv("PGLITE_DATA_DIR", directory!);
            vi.stubEnv("DEMO_USERS_ENABLED", "false");
            const startup = vi.spyOn(DatabaseService.prototype, "onModuleInit");
            const initializer = vi.spyOn(DatabaseService.prototype, "initializeClean");
            if (mode === "success") await runFirstAdministrator(["--binding", path]);
            else
              await expect(runFirstAdministrator(["--binding", path])).rejects.toMatchObject({
                code:
                  mode === "mismatch"
                    ? "first_admin_pin_confirmation_mismatch"
                    : mode === "cancel"
                      ? "first_admin_cancelled"
                      : "first_admin_input_invalid",
              });
            expect(input.isRaw).toBe(false);
            expect(printed.includes("FIRST ADMINISTRATOR BOOTSTRAP: SUCCESS")).toBe(
              mode === "success",
            );
            expect(printed.includes(account().secret)).toBe(false);
            expect(startup).not.toHaveBeenCalled();
            expect(initializer).not.toHaveBeenCalled();
            vi.restoreAllMocks();
            await internal(db).connect();
            if (mode === "success") {
              const user = (await db.query("SELECT secret_hash FROM users")).rows[0]!;
              expect(printed.includes(user.secret_hash)).toBe(false);
            } else await emptyAccountState(db);
          },
          60_000,
        );

        it("rejects a second PGlite owner without stealing its directory lock", async () => {
          const { db, binding, service, make } = await start();
          await internal(db).connect();
          await expect(service(make()).bootstrap(binding, account())).rejects.toThrow(
            /^first_admin_/,
          );
          await emptyAccountState(db);
          await expect(service().bootstrap(binding, account())).resolves.toHaveProperty("userId");
        }, 60_000);
      }
    },
  );
}
