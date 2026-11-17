import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const f=vi.hoisted(()=>({queries:[] as string[],connections:0,releases:[] as boolean[],ended:0,config:null as any,
  encrypted:true,authorized:true,connectFailure:false,queryFailure:false,schema:{origin:'LEGACY',version:20},contract:null as any,execAttempt:false,
  row:{read_only:'on',reassignments:0,push:0,attachments:0,storage:0,outbox:0,transactions:0,prepared:0} as any,unused:{users:1,business:0,outbox:0} as any}));
vi.mock('pg',()=>({Pool:class {
  constructor(config:any){f.config=config}
  async connect(){f.connections++;if(f.connectFailure)throw Object.assign(Error('synthetic-private-error'),{code:'28P01'});
    return {connection:{stream:{encrypted:f.encrypted,authorized:f.authorized}},query:async(s:string)=>{
      f.queries.push(s);if(f.queryFailure&&s.startsWith('SELECT'))throw Error('synthetic-private-error');
      return {rows:s.includes('AS business')?[f.unused]:s.startsWith('SELECT')?[f.row]:[]};},release:(destroy:boolean)=>f.releases.push(destroy)}}
  async end(){f.ended++}
}}));
vi.mock('../database/database-initialization',async importOriginal=>{
  const actual=await importOriginal<typeof import('../database/database-initialization')>();
  return {...actual,classifySchema:async(db:any)=>{if(f.execAttempt)await db.exec('UPDATE forbidden');return f.schema}};
});
vi.mock('../database/schema-contract',()=>({readSchemaContract:async()=>f.contract}));
import { inspectCommercialDatabase, isApiDatabaseInspection } from './api-commercial-inspection';
import { cleanBaselineContract } from '../database/database-initialization';
const initialTls=process.env.NODE_TLS_REJECT_UNAUTHORIZED;
const variables=()=>({DATABASE_URL:'postgresql://postgres.iejwixsxkesqyfrwscdr@aws-0-test.pooler.supabase.com:5432/postgres',DATA_STORE:'postgres',
  DATABASE_TLS_MODE:'verify-full',DATABASE_TLS_CA_PEM:rootCertificates.find(pem=>{const c=new X509Certificate(pem);return c.ca&&Date.parse(c.validFrom)<Date.now()&&Date.parse(c.validTo)>Date.now()})!,
  COMMERCIAL_STARTUP_MODE:'verify-legacy-v20'});
beforeEach(()=>{f.queries=[];f.connections=0;f.releases=[];f.ended=0;f.config=null;f.encrypted=f.authorized=true;
  f.connectFailure=f.queryFailure=f.execAttempt=false;f.schema={origin:'LEGACY',version:20};f.contract=JSON.parse(JSON.stringify(cleanBaselineContract('postgres')));
  f.row={read_only:'on',reassignments:0,push:0,attachments:0,storage:0,outbox:0,transactions:0,prepared:0};f.unused={users:1,business:0,outbox:0};});
afterEach(()=>{if(initialTls===undefined)delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;else process.env.NODE_TLS_REJECT_UNAUTHORIZED=initialTls});
describe('Commercial read-only inspection — synthetic PostgreSQL boundary, no hosted credentials',()=>{
  it('checks frozen business work while retaining passive configuration and auth history in the narrow pilot recovery',async()=>{
    expect(await inspectCommercialDatabase(variables(),true)).toMatchObject({unusedBusiness:true});
    const query=f.queries.find(q=>q.includes('AS business'))!;
    for(const table of ['tasks','task_operational_events','push_deliveries','manager_notifications','attachments','work_requests'])
      expect(query).toContain(`public."${table}"`);
    for(const table of ['locations','divisions','location_divisions','user_location_divisions','user_management_scopes','push_subscriptions'])
      expect(query).not.toContain(`public."${table}"`);
    expect(query).not.toContain('public."auth_refresh_tokens"');expect(f.queries.at(-1)).toBe('ROLLBACK');
  });
  it.each(['users','business','outbox'])('does not accept nonempty %s as an unused recovery profile',async field=>{
    f.unused[field]=2;expect(await inspectCommercialDatabase(variables(),true)).toMatchObject({unusedBusiness:false});
  });
  it('uses one verified TLS connection and a read-only transaction, then discards it without COMMIT',async()=>{
    const proof=await inspectCommercialDatabase(variables());expect(isApiDatabaseInspection(proof)).toBe(true);expect(isApiDatabaseInspection(JSON.parse(JSON.stringify(proof)))).toBe(false);
    expect(proof).toMatchObject({tls:true,schema:true,readOnly:true,uncertainWork:0,outboxWork:0,storageObjects:0});
    expect(f.connections).toBe(1);expect(f.config.ssl.rejectUnauthorized).toBe(true);expect(f.config.max).toBe(1);
    expect(f.queries[0]).toBe('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');expect(f.queries.at(-1)).toBe('ROLLBACK');
    expect(f.queries.every(q=>/^(BEGIN TRANSACTION .* READ ONLY|SET LOCAL |SELECT |ROLLBACK)/.test(q))).toBe(true);
    expect(f.queries.find(q=>q.startsWith('SELECT'))).toContain("backend_xid IS NOT NULL OR ((backend_type IS NULL OR backend_type='client backend') AND state IS NULL)");
    expect(f.queries.find(q=>q.startsWith('SELECT'))).not.toContain("state='active'");
    expect(f.queries.some(q=>/^(COMMIT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)/.test(q))).toBe(false);expect(f.releases).toEqual([true]);expect(f.ended).toBe(1);
  });
  it('reports pending Push/outbox/prepared work instead of replacing it with a zero count',async()=>{
    f.row.push=2;f.row.outbox=1;f.row.prepared=1;f.row.transactions=1;const proof=await inspectCommercialDatabase(variables());
    expect(proof).toMatchObject({uncertainWork:2,outboxWork:1,preparedTransactions:1,activeTransactions:1});
  });
  it.each(['tls','hostname','transaction','count','schema','contract','connect','query','exec'])('fails closed on %s with no retry or business write',async kind=>{
    const env=variables();
    if(kind==='tls')f.authorized=false;if(kind==='hostname')env.DATABASE_URL='postgresql://other@wrong.example.invalid/db';
    if(kind==='transaction')f.row.read_only='off';if(kind==='count')f.row.push=-1;if(kind==='schema')f.schema.version=19;
    if(kind==='contract')f.contract.columns=[];if(kind==='connect')f.connectFailure=true;if(kind==='query')f.queryFailure=true;if(kind==='exec')f.execAttempt=true;
    await expect(inspectCommercialDatabase(env)).rejects.toThrow();expect(f.connections).toBeLessThanOrEqual(1);
    expect(f.queries.filter(q=>q.startsWith('SELECT'))).toHaveLength(kind==='transaction'||kind==='count'||kind==='query'?1:0);
    expect(f.queries).not.toContain('UPDATE forbidden');
    if(f.connections&&!f.connectFailure)expect(f.releases).toEqual([true]);
  });
  it('rejects unsafe TLS configuration before opening a PostgreSQL connection',async()=>{
    process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';await expect(inspectCommercialDatabase(variables())).rejects.toThrow();expect(f.connections).toBe(0);
  });
});
