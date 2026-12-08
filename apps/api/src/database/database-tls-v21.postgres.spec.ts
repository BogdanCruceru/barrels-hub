import { migrateLegacyDevTestSchema } from "./migrate-devtest-v19";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setDefaultResultOrder } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createConnection, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecureContext, TLSSocket } from "node:tls";
import { ConfigService } from "@nestjs/config";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Client, type Pool } from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AppModule } from "../app.module";
import { DatabaseService } from "./database.service";
import { commercialStartupVersion, verifyCommercialLegacy } from "./commercial-startup";
import { applySchemaMigrationV21 } from "./schema-v21";
import { applySchemaMigrationV24 } from "./schema-v24";
import { migrateCommercialSchema } from "./migrate-commercial-v20";
import { PushDeliveryService } from "../push/push-delivery.service";
import { WebPushSender } from "../push/web-push.sender";
import { ReleaseState } from "../release/release-state";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_tlsv20", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("Commercial v23 startup over synthetic TLS", () => {
  let created: CreatedPostgresTestDatabase | undefined, initial: DatabaseService | undefined, secured: DatabaseService | undefined;
  let proxy: Server | undefined, directory: string | undefined;
  let app: INestApplication | undefined;
  afterAll(async () => {
    if (app) { await app.close(); secured = undefined; }
    if (created) await harness.closeAndDrop(created, [secured, initial]);
    if (proxy) await new Promise<void>(resolve => proxy!.close(() => resolve()));
    if (directory) rmSync(directory, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  it("migrates to LEGACY v23, verifies TLS and preserves the ledger and administrator", async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_tlsv20_fixture");
    initial = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString, API_SCHEMA_POLICY: "apply" }));
    const initialization = initial as unknown as { connect(): Promise<void>; runLegacyMigrations(): Promise<void>; runSchemaMigrationV17(): Promise<void>; runSchemaMigrationV18(): Promise<void>; pool: Pool };
    await initialization.connect();
    await initialization.runLegacyMigrations();
    await initialization.runSchemaMigrationV17();
    await initialization.runSchemaMigrationV18();
    const id = randomUUID();
    await initial.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES($1::uuid,'Synthetic admin',$1::uuid::text,'synthetic-hash',true,'["EXECUTIVE_MANAGER"]'::jsonb,'[]'::jsonb,now(),now())`, [id]);
    const originalUsers = (await initial.query("SELECT * FROM users ORDER BY id")).rows;
    const originalLedger = (await initial.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    const migration = await initialization.pool.connect();
    try {
      const executor = {
        query: (sql: string, values?: readonly unknown[]) => migration.query(sql, values ? [...values] : undefined),
        exec: async (sql: string) => { await migration.query(sql); },
      };
      await migrateCommercialSchema(executor, created.databaseName);
      await expect(verifyCommercialLegacy(executor, 23)).rejects.toThrow("COMMERCIAL_LEGACY_V23_REQUIRED");
      await migration.query("BEGIN");
      await applySchemaMigrationV21(executor, true);
      await migration.query("COMMIT");
      await expect(verifyCommercialLegacy(executor, 23)).rejects.toThrow("COMMERCIAL_LEGACY_V23_REQUIRED");
      const { rows: [database] } = await migration.query<{ owner: string }>(
        "SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()",
      );
      await migrateLegacyDevTestSchema(executor, 22, created.databaseName, undefined, "commercial", database!.owner);
      await expect(verifyCommercialLegacy(executor, 23)).rejects.toThrow("COMMERCIAL_LEGACY_V23_REQUIRED");
      await migrateLegacyDevTestSchema(executor, 23, created.databaseName, undefined, "commercial", database!.owner);
    } finally { migration.release(); }
    const ledger = (await initial.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    const users = (await initial.query("SELECT * FROM users ORDER BY id")).rows;
    expect(ledger.slice(0, 18)).toEqual(originalLedger);
    expect(users).toEqual(originalUsers);
    expect(ledger.map(row => row.version)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    expect((await initial.schemaState())).toMatchObject({ origin: "LEGACY", version: 23 });

    directory = mkdtempSync(join(tmpdir(), "commercial-tls-v20-"));
    const keyPath = join(directory, "server.key"), caPath = join(directory, "ca.pem");
    execFileSync(process.env.BH_TLS_TEST_OPENSSL || "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
      "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-addext", "basicConstraints=critical,CA:TRUE",
      "-keyout", keyPath, "-out", caPath], { stdio: "ignore" });
    const ca = readFileSync(caPath, "utf8"), context = createSecureContext({ key: readFileSync(keyPath), cert: ca });
    setDefaultResultOrder("ipv4first");
    proxy = createServer(socket => {
      socket.on("error", () => {});
      socket.once("data", () => {
        socket.write("S");
        const tls = new TLSSocket(socket, { isServer: true, secureContext: context });
        const backend = createConnection({ host: "127.0.0.1", port: Number(new URL(created!.connectionString).port || "5432") });
        tls.on("error", () => {}); backend.on("error", () => {});
        tls.pipe(backend).pipe(tls);
      });
    });
    await new Promise<void>(resolve => proxy!.listen(0, "127.0.0.1", resolve));
    const target = new URL(created.connectionString);
    target.hostname = "localhost"; target.port = String((proxy.address() as { port: number }).port);
    for (const [name, value] of Object.entries({ NODE_ENV: "test", DATA_STORE: "postgres", DATABASE_URL: target.toString(),
      DATABASE_TLS_MODE: "verify-full", DATABASE_TLS_CA_PEM: ca, COMMERCIAL_STARTUP_MODE: "verify-legacy-v23", DEMO_USERS_ENABLED: "false", ATTACHMENTS_ENABLED: "false",
      WEB_PUSH_ENABLED: "false", WEB_PUSH_DELIVERY_ENABLED: "true", PUSH_SCAN_INTERVAL_SECONDS: "1" })) vi.stubEnv(name, value);
    let schemaValidated = false;
    const originalInit = DatabaseService.prototype.onModuleInit;
    const init = vi.spyOn(DatabaseService.prototype, "onModuleInit").mockImplementation(async function (this: DatabaseService) {
      await originalInit.call(this);
      schemaValidated = true;
    });
    const sender = vi.spyOn(WebPushSender.prototype, "assertConfigured").mockImplementation(() => {});
    const cycle = vi.spyOn(PushDeliveryService.prototype, "runOnce").mockImplementation(async () => {
      expect(schemaValidated).toBe(true);
    });
    const queries = vi.spyOn(Client.prototype, "query");
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    expect(schemaValidated).toBe(true);
    expect(cycle).not.toHaveBeenCalled();
    const startupQueries = queries.mock.calls.map(call => typeof call[0] === "string" ? call[0] : (call[0] as { text?: string }).text ?? "");
    expect(startupQueries.length).toBeGreaterThan(0);
    expect(startupQueries.every(sql => /^\s*(SELECT\b|BEGIN READ ONLY\s*$|ROLLBACK\s*$)/i.test(sql))).toBe(true);
    queries.mockRestore();
    app.get(PushDeliveryService).startAfterListen();
    await vi.waitFor(() => expect(cycle).toHaveBeenCalledTimes(1), { timeout: 4000, interval: 50 });
    await app.get(PushDeliveryService).onApplicationShutdown();
    const response = await fetch(`${await app.getUrl()}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", storage: "postgres", persistent: true });
    const securedDatabase = app.get(DatabaseService) as DatabaseService;
    secured = securedDatabase;
    const pool = (securedDatabase as unknown as { pool: Pool }).pool;
    const client = await pool.connect();
    try {
      const stream = (client as unknown as { connection: { stream: { encrypted: boolean; authorized: boolean } } }).connection.stream;
      expect(stream.encrypted).toBe(true); expect(stream.authorized).toBe(true);
    } finally { client.release(); }
    expect(await securedDatabase.schemaState()).toMatchObject({ origin: "LEGACY", version: 23 });
    expect((await securedDatabase.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger);
    expect((await securedDatabase.query("SELECT * FROM users ORDER BY id")).rows).toEqual(users);

    // Exercise the ported transaction boundary through the real verified TLS
    // connection, after the unchanged Commercial read-only startup contract.
    await initial.query("CREATE TABLE commercial_begin_probe(id integer PRIMARY KEY)");
    const scenarios = ["begin_failed", "begin_ack_lost", "callback_rollback", "commit_ack_lost", "rollback_ack_lost"] as const;
    for (const [index, scenario] of scenarios.entries()) {
      const guarded = new DatabaseService(new ConfigService({
        DATA_STORE: "postgres", DATABASE_URL: target.toString(), DATABASE_TLS_MODE: "verify-full",
        DATABASE_TLS_CA_PEM: ca, COMMERCIAL_STARTUP_MODE: "verify-legacy-v23",
        DEMO_USERS_ENABLED: "false", ATTACHMENTS_ENABLED: "false",
      }));
      await guarded.onModuleInit();
      const release = new ReleaseState(); release.serve(); guarded.attachRelease(release);
      try {
        const guardedPool = (guarded as unknown as { pool: Pool }).pool;
        const client = await guardedPool.connect();
        const query = client.query.bind(client);
        vi.spyOn(guardedPool, "connect").mockImplementationOnce((async () => client) as never);
        const dispose = vi.spyOn(client, "release");
        const statements: string[] = [];
        vi.spyOn(client, "query").mockImplementation((async (sql: string, values?: unknown[]) => {
          statements.push(sql);
          if (sql === "BEGIN" && scenario === "begin_failed")
            throw Object.assign(new Error("synthetic failure before BEGIN execution"), { code: "ECONNRESET" });
          const result = await query(sql, values);
          if ((sql === "BEGIN" && scenario === "begin_ack_lost") ||
              (sql === "COMMIT" && scenario === "commit_ack_lost") ||
              (sql === "ROLLBACK" && scenario === "rollback_ack_lost"))
            throw Object.assign(new Error("synthetic lost acknowledgement"), { code: "08006" });
          return result;
        }) as never);
        const callback = vi.fn(async (tx: { query(sql: string, values?: readonly unknown[]): Promise<unknown> }) => {
          await tx.query("INSERT INTO commercial_begin_probe VALUES($1)", [index]);
          if (scenario === "callback_rollback" || scenario === "rollback_ack_lost")
            throw Object.assign(new Error("synthetic callback failure"), { code: "23505" });
        });
        const beforeCallback = scenario === "begin_failed" || scenario === "begin_ack_lost";
        const uncertain = scenario === "commit_ack_lost" || scenario === "rollback_ack_lost";
        const code = scenario === "begin_failed" ? "ECONNRESET" :
          scenario === "callback_rollback" || scenario === "rollback_ack_lost" ? "23505" : "08006";
        await expect(guarded.transaction(callback)).rejects.toMatchObject({ code });
        expect(callback).toHaveBeenCalledTimes(beforeCallback ? 0 : 1);
        expect(statements).toEqual(beforeCallback ? ["BEGIN"] : scenario === "commit_ack_lost" ?
          ["BEGIN", "INSERT INTO commercial_begin_probe VALUES($1)", "COMMIT", "ROLLBACK"] :
          ["BEGIN", "INSERT INTO commercial_begin_probe VALUES($1)", "ROLLBACK"]);
        expect(dispose).toHaveBeenCalledExactlyOnceWith(true);
        expect(release.ready).toBe(!uncertain);
        expect(await guarded.readiness()).toBe(!uncertain);
        expect((await initial.query("SELECT count(*)::int AS n FROM commercial_begin_probe WHERE id=$1", [index])).rows[0]!.n)
          .toBe(scenario === "commit_ack_lost" ? 1 : 0);
        expect(await release.drain(0)).toEqual({
          status: uncertain ? "INCOMPLETE" : "COMPLETE", pending: 0, unresolved: uncertain ? 1 : 0,
        });
      } finally {
        // Only the synthetic fixture's cleanup bypasses its deliberately closed gate.
        Object.assign(guarded, { release: undefined });
        await guarded.onApplicationShutdown();
      }
    }
    // These mutations are confined to a rollback-only transaction on the disposable fixture.
    const fixture = await (initial as unknown as { pool: Pool }).pool.connect();
    const executor = { query: (sql: string, values?: readonly unknown[]) => fixture.query(sql, values ? [...values] : undefined),
      exec: async () => { throw new Error("unexpected write"); } };
    try {
      await fixture.query("BEGIN");
      await fixture.query("DELETE FROM schema_migrations WHERE version=23");
      await expect(verifyCommercialLegacy(executor, 23)).rejects.toThrow("COMMERCIAL_LEGACY_V23_REQUIRED");
      await fixture.query("ROLLBACK");
      await fixture.query("BEGIN");
      await fixture.query("DROP INDEX public.work_requests_v16_supersedes_unique");
      await expect(verifyCommercialLegacy(executor, 23)).rejects.toThrow("COMMERCIAL_V23_CONTRACT_INVALID:indexes");
      await fixture.query("ROLLBACK");
    } finally { fixture.release(); }
    expect((await initial.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger);
    init.mockRestore(); sender.mockRestore(); cycle.mockRestore();
    await app.close(); app = undefined; secured = undefined;
    const failValidation = vi.spyOn(DatabaseService.prototype, "onModuleInit").mockRejectedValue(new Error("synthetic_incompatible_schema"));
    const bootstrap = vi.spyOn(PushDeliveryService.prototype, "onApplicationBootstrap");
    const failedApp = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    await expect(failedApp.init()).rejects.toThrow("synthetic_incompatible_schema");
    expect(bootstrap).not.toHaveBeenCalled();
    await failedApp.close();
    failValidation.mockRestore(); bootstrap.mockRestore();

    const v24Config = new ConfigService({
      DATA_STORE: "postgres", DATABASE_URL: target.toString(), DATABASE_TLS_MODE: "verify-full",
      DATABASE_TLS_CA_PEM: ca, COMMERCIAL_STARTUP_MODE: "verify-legacy-v24", API_SCHEMA_POLICY: "verify",
    });
    secured = new DatabaseService(v24Config);
    await expect(secured.onModuleInit()).rejects.toThrow("COMMERCIAL_LEGACY_V24_REQUIRED");
    expect(secured.supportsAttachmentDocuments).toBe(false);
    await secured.onApplicationShutdown();
    const v24 = await (initial as unknown as { pool: Pool }).pool.connect();
    try {
      await v24.query("BEGIN");
      const schema = { query: (sql: string, values?: readonly unknown[]) => v24.query(sql, values ? [...values] : undefined),
        exec: async (sql: string) => { await v24.query(sql); } };
      await applySchemaMigrationV24(schema, true);
      await expect(verifyCommercialLegacy(schema, 23)).rejects.toThrow("COMMERCIAL_LEGACY_V23_REQUIRED");
      await v24.query("COMMIT");
    } catch (error) {
      await v24.query("ROLLBACK");
      throw error;
    } finally { v24.release(); }
    secured = new DatabaseService(v24Config);
    await secured.onModuleInit();
    expect(secured.supportsAttachmentDocuments).toBe(true);
    expect((await initial.query("SELECT * FROM schema_migrations ORDER BY version")).rows.slice(0, 23)).toEqual(ledger);
  }, 60_000);
});

describe("Commercial startup side-effect guard", () => {
  const base = { COMMERCIAL_STARTUP_MODE: "verify-legacy-v23", DATA_STORE: "postgres", DATABASE_TLS_MODE: "verify-full" };
  it.each(["DEMO_USERS_ENABLED"])("rejects %s before connecting", async name => {
    const db = new DatabaseService(new ConfigService({ ...base, [name]: "true" }));
    const connection = vi.spyOn(db as unknown as { connect: () => Promise<void> }, "connect");
    await expect(db.onModuleInit()).rejects.toThrow(`COMMERCIAL_STARTUP_SIDE_EFFECT_BLOCKED:${name}`);
    expect(connection).not.toHaveBeenCalled();
  });
  it("requires the explicit verified TLS mode and leaves the default startup unchanged", () => {
    expect(commercialStartupVersion(new ConfigService({}))).toBeUndefined();
    expect(() => commercialStartupVersion(new ConfigService({ ...base, DATABASE_TLS_MODE: "" }))).toThrow("COMMERCIAL_STARTUP_REQUIRES_VERIFIED_POSTGRES_TLS");
    expect(() => commercialStartupVersion(new ConfigService({ ...base, API_SCHEMA_POLICY: "apply" }))).toThrow("COMMERCIAL_STARTUP_REQUIRES_VERIFIED_POSTGRES_TLS");
    expect(() => commercialStartupVersion(new ConfigService({ ...base, COMMERCIAL_STARTUP_MODE: "verify-legacy-v22" }))).toThrow("COMMERCIAL_STARTUP_MODE_INVALID");
  });
});
