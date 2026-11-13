// Trusted fixture, copied into the approved API checkout inside the sandbox.
// Never import the candidate's test/configuration code in this process.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { it } from 'vitest';
import { PostgresTestHarness } from './postgres-test-harness';
import { DatabaseService } from '../src/database/database.service';
import { FirstAdministratorService } from '../src/auth/first-administrator.service';
import { APPLICATION_TABLES } from '../src/database/database-initialization';
import { createHash } from 'node:crypto';

it('serves the approved real API and candidate Web against disposable PostgreSQL', async () => {
  const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: 'bh103_web_ci', sourceConnectionString: 'postgres://postgres:temporary@127.0.0.1:5432/compatibility_test' });
  await harness.ensureDisposableClusterRoles();
  const created = await harness.createDatabase('bh103_web_ci_case');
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
    app.useGlobalPipes(new ValidationPipe({ forbidNonWhitelisted: true, transform: true, whitelist: true }));
    app.enableCors({ origin: 'http://127.0.0.1:5173', credentials: true });
    await app.listen(3000, '0.0.0.0');
    const call = async (path: string, body: unknown, token?: string) => {
      const response = await fetch('http://127.0.0.1:3000/api/v1/' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
      if (!response.ok) throw Error('SYNTHETIC_FIXTURE_SETUP_FAILED_' + response.status);
      return response.json() as Promise<any>;
    };
    const admin = await call('auth/login', { username: 'ci.web', pin: '3456' });
    const location = await call('admin/locations', { code: 'CI_A', name: 'Synthetic location A' }, admin.accessToken);
    const other = await call('admin/locations', { code: 'CI_B', name: 'Synthetic location B' }, admin.accessToken);
    const reporter = await call('admin/users', { displayName: 'Synthetic Reporter', employeeCode: 'CI.REPORTER', secret: '3456', roles: ['STAFF'], locationIds: [location.id] }, admin.accessToken);
    const denied = await call('admin/users', { displayName: 'Synthetic Denied', employeeCode: 'CI.DENIED', secret: '3456', roles: ['STAFF'], locationIds: [other.id] }, admin.accessToken);
    const snapshot = async () => {
      const protectedRows: unknown[] = [];
      for (const table of [...APPLICATION_TABLES].sort()) {
        if (['work_requests', 'audit_events', 'outbox_events'].includes(table)) continue;
        const rows = (await pool.query(`SELECT to_jsonb(t) - 'updated_at' - 'failed_login_attempts' - 'locked_until' AS row FROM public.${table} t ORDER BY 1`)).rows;
        protectedRows.push([table, rows]);
      }
      const requests = (await pool.query('SELECT id,reporter_id,idempotency_key,payload FROM work_requests ORDER BY created_at,id')).rows;
      const audits = (await pool.query("SELECT resource_id,actor_id FROM audit_events WHERE action='request.created' ORDER BY resource_id")).rows;
      const events = (await pool.query("SELECT aggregate_id FROM outbox_events WHERE event_type='request.created' ORDER BY aggregate_id")).rows;
      return { protectedDigest: createHash('sha256').update(JSON.stringify(protectedRows)).digest('hex'), requests, audits, events };
    };
    const baseline = await snapshot();
    // Load Vite from the reviewed toolchain; never load candidate vite.config.
    const { createServer } = await import('../../web/node_modules/vite/dist/node/index.js');
    const { default: react } = await import('../../web/node_modules/@vitejs/plugin-react/dist/index.js');
    const { VitePWA } = await import('../../web/node_modules/vite-plugin-pwa/dist/index.js');
    web = await createServer({ root: '/work/apps/web', configFile: false, envDir: false, optimizeDeps: { include: ['@barrels/contracts'] }, plugins: [react(), VitePWA({ injectRegister: false, registerType: 'prompt', devOptions: { enabled: false } })], define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api/v1'), 'import.meta.env.VITE_BRAND_PROFILE': JSON.stringify('barrel-hub') }, server: { host: '0.0.0.0', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3000' } } });
    await (web as any).listen();
    // The trusted probe closes this fixture over an isolated local control port.
    const { createServer: httpServer } = await import('node:http');
    // Only the separate trusted probe knows this ephemeral control credential;
    // it is never injected into browser code, Vite defines or a source mount.
    const nonce = process.env.EVIDENCE_CONTROL_NONCE;
    if (!nonce || !/^[a-f0-9]{64}$/.test(nonce)) throw Error('CONTROL_BINDING_REQUIRED');
    await new Promise<void>((resolve, reject) => {
      const control = httpServer(async (req, res) => {
        if (req.headers['x-evidence-control'] !== nonce) { res.writeHead(403).end(); return; }
        try {
          if (req.method === 'GET' && req.url === '/fixture') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ locationId: location.id, reporterId: reporter.id, deniedId: denied.id })); return; }
          if (req.method === 'POST' && req.url === '/assert') {
            const state = await snapshot();
            const kinds = ['PROBLEM_REPORT', 'SUGGESTION', 'APPROVAL_REQUEST'];
            const valid = state.protectedDigest === baseline.protectedDigest && state.requests.length === 3 && state.audits.length === 3 && state.events.length === 3 &&
              kinds.every(kind => state.requests.filter((r: any) => r.reporter_id === reporter.id && r.payload.kind === kind && r.payload.title === 'CI ' + kind && r.payload.description === 'Synthetic description ' + kind && r.payload.locationId === location.id && !r.payload.assignedTask && !r.payload.assignmentProposal).length === 1) &&
              state.requests.every((r: any) => r.payload.status === (r.payload.kind === 'PROBLEM_REPORT' ? 'AWAITING_TRIAGE' : 'SUBMITTED') && (r.payload.kind !== 'PROBLEM_REPORT' || r.payload.reportedSeverity === 'NORMAL') && (r.payload.kind !== 'SUGGESTION' || r.payload.expectedBenefit === 'Synthetic benefit') && (r.payload.kind !== 'APPROVAL_REQUEST' || r.payload.requestedDecision === 'Synthetic decision')) &&
              new Set(state.requests.map((r: any) => r.idempotency_key)).size === 3 &&
              state.requests.every((r: any) => state.audits.filter((a: any) => a.resource_id === r.id && a.actor_id === reporter.id).length === 1 && state.events.filter((e: any) => e.aggregate_id === r.id).length === 1);
            if (!valid) throw Error('POSTGRES_DATA_EFFECTS_MISMATCH');
            res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ status: 'VERIFIED', requests: 3, audits: 3, outbox: 3, protectedTables: 'UNCHANGED' })); return;
          }
          if (req.method === 'POST' && req.url === '/done') { res.end(); control.close(); resolve(); return; }
          res.writeHead(404).end();
        } catch { res.writeHead(500).end('ISOLATED_DATA_ASSERTION_FAILED'); control.close(); reject(Error('ISOLATED_DATA_ASSERTION_FAILED')); }
      }); control.listen(5174, '0.0.0.0');
    });
  } finally {
    await web?.close(); await app?.close(); await pool.end(); await harness.closeAndDrop(created, [db]);
  }
}, 600_000);
