// Trusted fixture, copied into the approved API checkout inside the sandbox.
// Never import the candidate's test/configuration code in this process.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { it } from 'vitest';
import { PostgresTestHarness } from './postgres-test-harness';
import { DatabaseService } from '../src/database/database.service';
import { FirstAdministratorService } from '../src/auth/first-administrator.service';

it('serves the approved real API and candidate Web against disposable PostgreSQL', async () => {
  const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: 'bh103_web_ci', sourceConnectionString: 'postgres://postgres:temporary@127.0.0.1:5432/compatibility_test' });
  await harness.ensureDisposableClusterRoles();
  const created = await harness.createDatabase('bh103_web_ci');
  const env = { DATA_STORE: 'postgres', DATABASE_URL: created.connectionString, DEMO_USERS_ENABLED: 'false', API_SCHEMA_POLICY: 'verify', NODE_ENV: 'test', PUSH_DELIVERY_ENABLED: 'false', ATTACHMENTS_ENABLED: 'false', ATTACHMENT_PROCESSING_ENABLED: 'false', ATTACHMENT_STAGING_CLEANUP_ENABLED: 'false', WEB_ORIGIN: 'http://127.0.0.1:5173' };
  Object.assign(process.env, env);
  const db = new DatabaseService(new ConfigService(env));
  const pool = new Pool({ connectionString: created.connectionString });
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
  let web: { close(): Promise<void> } | undefined;
  try {
    const row = (await pool.query('SELECT current_database() AS database,current_user AS user,host(inet_server_addr()) AS address,inet_server_port() AS port')).rows[0];
    const binding = { engine: 'postgres' as const, database: row.database, user: row.user, serverAddress: row.address, serverPort: row.port, initializationId: randomUUID(), exclusiveProvisioning: true as const };
    await db.initializeClean(binding);
    await new FirstAdministratorService(db, new ConfigService(env)).bootstrap(binding, { displayName: 'Isolated CI', employeeCode: 'CI.WEB', secret: '3456' });
    await db.onApplicationShutdown();
    const builtModule = '../dist/app.module.js';
    const { AppModule } = await import(builtModule);
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    app.enableCors({ origin: 'http://127.0.0.1:5173', credentials: true });
    await app.listen(3000, '0.0.0.0');
    // Load Vite from the reviewed toolchain; never load candidate vite.config.
    const { createServer } = await import('../../web/node_modules/vite/dist/node/index.js');
    web = await createServer({ root: '/work/apps/web', configFile: false, envFile: false, esbuild: { jsx: 'automatic' }, define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api/v1'), 'import.meta.env.VITE_BRAND_PROFILE': JSON.stringify('barrel-hub') }, server: { host: '0.0.0.0', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3000' } } });
    await (web as any).listen();
    // The trusted probe closes this fixture over an isolated local control port.
    const { createServer: httpServer } = await import('node:http');
    await new Promise<void>(resolve => { const control = httpServer((req, res) => { if (req.method !== 'POST' || req.url !== '/done') { res.writeHead(404).end(); return; } res.end(); control.close(); resolve(); }); control.listen(5174, '0.0.0.0'); });
  } finally {
    await web?.close(); await app?.close(); await pool.end(); await harness.closeAndDrop(created, [db]);
  }
}, 600_000);
