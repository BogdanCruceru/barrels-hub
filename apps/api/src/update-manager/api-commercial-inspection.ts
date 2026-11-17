import { Pool, type PoolClient } from 'pg';
import { ConfigService } from '@nestjs/config';
import { postgresTlsOptions } from '../database/database-tls';
import { classifySchema, APPLICATION_TABLES, CLEAN_BASELINE_APPLICATION_TABLES, cleanBaselineContract, verifyBaselineArtifact } from '../database/database-initialization';
import { readSchemaContract } from '../database/schema-contract';
import { COMMERCIAL_API_BEGIN as profile } from './api-release-profile';

export type ApiDatabaseInspection = Readonly<{ observedAt: number; tls: true; schema: true; readOnly: true;
  uncertainWork: number; storageObjects: number; outboxWork: number; activeTransactions: number; preparedTransactions: number;unusedBusiness?:boolean }>;
const proofs = new WeakSet<object>();
export const isApiDatabaseInspection = (v: unknown): v is ApiDatabaseInspection => !!v && typeof v === 'object' && proofs.has(v);

/** No AppModule, worker, migration, credential prompt or real journal is constructed. */
export async function inspectCommercialDatabase(variables: Record<string, string>, recoveryInspection=false): Promise<ApiDatabaseInspection> {
  const url = new URL(variables.DATABASE_URL!);
  if (!(url.hostname === `db.${profile.databaseProjectRef}.supabase.co` ||
      /^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(url.hostname) && decodeURIComponent(url.username) === `postgres.${profile.databaseProjectRef}`) ||
      variables.DATA_STORE !== 'postgres' || variables.DATABASE_TLS_MODE !== 'verify-full' ||
      variables.COMMERCIAL_STARTUP_MODE !== 'verify-legacy-v20' || ![undefined, 'verify'].includes(variables.API_SCHEMA_POLICY))
    throw Error('API_DATABASE_INSPECTION_UNVERIFIED');
  const pool = new Pool({ connectionString: variables.DATABASE_URL, ...postgresTlsOptions(new ConfigService(variables), variables.DATABASE_URL!),
    max: 1, connectionTimeoutMillis: 5000, query_timeout: 5000, application_name: 'barrels-update-manager-readonly' });
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    const stream = (client as unknown as { connection: { stream: { encrypted?: boolean; authorized?: boolean } } }).connection.stream;
    if (stream.encrypted !== true || stream.authorized !== true) throw Error('API_DATABASE_TLS_UNVERIFIED');
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout='5s'");
    await client.query("SET LOCAL lock_timeout='1s'");
    const executor = { query: (s: string, v?: readonly unknown[]) => client!.query(s, v ? [...v] : undefined),
      exec: async () => { throw Error('API_READ_ONLY_REQUIRED'); } };
    const schema = await classifySchema(executor, 'postgres');
    if (schema.origin !== 'LEGACY' || schema.version !== 20) throw Error('API_SCHEMA_UNVERIFIED');
    verifyBaselineArtifact();
    const expected = cleanBaselineContract('postgres'), actual = await readSchemaContract(executor, CLEAN_BASELINE_APPLICATION_TABLES);
    const fields: Record<string, string[]> = {
      tables: ['name', 'relkind', 'relpersistence', 'relrowsecurity', 'relforcerowsecurity'],
      columns: ['table_name', 'name', 'type', 'attnotnull', 'attidentity', 'attgenerated', 'default_value'],
      constraints: ['table_name', 'name', 'contype', 'convalidated', 'condeferrable', 'condeferred', 'definition'],
      indexes: ['table_name', 'name', 'indisvalid', 'indisready', 'indisunique', 'indisprimary', 'definition'],
      sequences: ['name', 'seqstart', 'seqincrement', 'seqmax', 'seqmin', 'seqcache', 'seqcycle'],
    };
    for (const [section, keys] of Object.entries(fields)) {
      const reference = expected[section as keyof typeof expected] as Array<Record<string, unknown>>;
      const observed = actual[section] as Array<Record<string, unknown>>;
      for (const row of reference) {
        const found = observed.some(item => keys.every(key => item[key] === row[key]));
        if (!found) throw Error('API_SCHEMA_UNVERIFIED');
      }
    }
    const result = await client.query(`SELECT current_setting('transaction_read_only') AS read_only,
      (SELECT count(*)::int FROM task_reassignment_operations WHERE state='PENDING') AS reassignments,
      (SELECT count(*)::int FROM push_deliveries WHERE status IN ('PENDING','PROCESSING')) AS push,
      (SELECT count(*)::int FROM attachments WHERE status IN ('PROCESSING','UPLOADED')) AS attachments,
      (SELECT count(*)::int FROM storage.objects) AS storage,
      (SELECT count(*)::int FROM outbox_events WHERE published_at IS NULL AND event_type<>'push.cutover') AS outbox,
      (SELECT count(*)::int FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()
        AND (backend_xid IS NOT NULL OR ((backend_type IS NULL OR backend_type='client backend') AND state IS NULL))) AS transactions,
      (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts WHERE database=current_database()) AS prepared`);
    const row = result.rows[0];
    if (result.rows.length !== 1 || row.read_only !== 'on' || !['reassignments', 'push', 'attachments', 'storage', 'outbox', 'transactions', 'prepared']
      .every(k => Number.isSafeInteger(row[k]) && row[k] >= 0)) throw Error('API_WORK_UNVERIFIED');
    let unusedBusiness:boolean|undefined;
    if(recoveryInspection){
      // Explicit passive configuration/control tables may exist in an unused pilot.
      // Subscriptions do not prove a send: every delivery, notification, task and
      // non-cutover outbox row must still be absent. Unknown inventory additions
      // are counted as business work, never implicitly ignored.
      const passive=['users','schema_migrations','audit_events','outbox_events','auth_refresh_tokens','auth_session_families',
        'locations','divisions','location_divisions','user_location_divisions','user_management_scopes','push_subscriptions'];
      const business=APPLICATION_TABLES.filter(t=>!passive.includes(t));
      if(!business.length||business.some(t=>!/^\w+$/.test(t)))throw Error('API_WORK_UNVERIFIED');
      const counts=await client.query(`SELECT (SELECT count(*)::int FROM users) AS users,
        (${business.map(t=>`(SELECT count(*) FROM public."${t}")`).join('+')})::int AS business,
        (SELECT count(*)::int FROM outbox_events WHERE event_type<>'push.cutover') AS outbox`);
      const c=counts.rows[0];
      if(!c||!['users','business','outbox'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0))throw Error('API_WORK_UNVERIFIED');
      unusedBusiness=c.users===1&&c.business===0&&c.outbox===0&&row.storage===0;
    }
    await client.query('ROLLBACK');
    const proof: ApiDatabaseInspection = Object.freeze({ observedAt: Date.now(), tls: true, schema: true, readOnly: true,
      uncertainWork: row.reassignments + row.push + row.attachments, storageObjects: row.storage, outboxWork: row.outbox,
      activeTransactions: row.transactions, preparedTransactions: row.prepared,...(recoveryInspection?{unusedBusiness}:{} ) });
    proofs.add(proof); return proof;
  } catch { throw Error('API_DATABASE_INSPECTION_UNVERIFIED'); }
  finally { if (client) client.release(true); await pool.end(); }
}
