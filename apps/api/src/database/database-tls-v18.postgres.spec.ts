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
import type { Pool } from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AppModule } from "../app.module";
import { DatabaseService } from "./database.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_tlsv18", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL });
describe.skipIf(!harness.target.allowed)("Commercial v18 startup over synthetic TLS", () => {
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
  it("starts against LEGACY v18 using verified TLS and preserves ledger and administrator", async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_tlsv18_fixture");
    initial = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await initial.onModuleInit();
    const id = randomUUID();
    await initial.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      VALUES($1::uuid,'Synthetic admin',$1::uuid::text,'synthetic-hash',true,'["EXECUTIVE_MANAGER"]'::jsonb,'[]'::jsonb,now(),now())`, [id]);
    const ledger = (await initial.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    const users = (await initial.query("SELECT * FROM users ORDER BY id")).rows;
    expect(ledger.map(row => row.version)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect((await initial.schemaState())).toMatchObject({ origin: "LEGACY", version: 18 });

    directory = mkdtempSync(join(tmpdir(), "commercial-tls-v18-"));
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
      DATABASE_TLS_MODE: "verify-full", DATABASE_TLS_CA_PEM: ca, DEMO_USERS_ENABLED: "false", ATTACHMENTS_ENABLED: "false",
      WEB_PUSH_ENABLED: "false", WEB_PUSH_DELIVERY_ENABLED: "false" })) vi.stubEnv(name, value);
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(0, "127.0.0.1");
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
    expect(await securedDatabase.schemaState()).toMatchObject({ origin: "LEGACY", version: 18 });
    expect((await securedDatabase.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(ledger);
    expect((await securedDatabase.query("SELECT * FROM users ORDER BY id")).rows).toEqual(users);
  }, 60_000);
});
