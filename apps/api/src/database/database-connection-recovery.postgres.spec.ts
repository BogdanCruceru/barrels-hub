import { createServer } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from '../../test/postgres-test-harness';
import { DatabaseService, type DatabaseTransaction } from './database.service';
import { ReleaseState } from '../release/release-state';

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:'bh103_eauth',sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
describe.skipIf(!harness.target.allowed)('connection recovery on disposable local PostgreSQL',()=>{
  let created:CreatedPostgresTestDatabase|undefined;let db:DatabaseService|undefined;
  afterEach(async()=>{
    vi.restoreAllMocks();
    // A deliberately unresolved release must not prevent disposable test cleanup.
    if(db)Object.assign(db,{release:undefined});
    if(created)await harness.closeAndDrop(created,db?[db]:[]);
    db=undefined;created=undefined;
  });
  async function fixture(){
    await harness.ensureDisposableClusterRoles();created=await harness.createDatabase('bh103_eauth_recovery');
    db=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:'apply'}));
    await db.onModuleInit();const state=new ReleaseState();state.serve();db.attachRelease(state);
    const pool=(db as unknown as {pool:Pool}).pool;return {db,state,pool};
  }
  it('does not start business work or latch the release when a real connection is lost before BEGIN', async () => {
    const h = await fixture();
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client = await h.pool.connect();
    const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const query = client.query.bind(client);
    const observer = new Pool({ connectionString: created!.connectionString });
    const statements: string[] = [];
    vi.spyOn(h.pool, 'connect').mockImplementationOnce((async () => client) as never);
    const release = vi.spyOn(client, 'release');
    vi.spyOn(client, 'query').mockImplementation((async (sql: string, values?: unknown[]) => {
      statements.push(sql);
      if (sql === 'BEGIN') await observer.query('SELECT pg_terminate_backend($1)', [pid]);
      return query(sql, values);
    }) as never);
    const work = vi.fn(async (tx: DatabaseTransaction) => { await tx.query('INSERT INTO eauth_probe VALUES(1)'); });
    try {
      await expect(h.db.transaction(work)).rejects.toBeDefined();
      expect(work).not.toHaveBeenCalled();
      expect(statements).toEqual(['BEGIN']);
      expect(release).toHaveBeenCalledExactlyOnceWith(true);
      expect(h.state.ready).toBe(true);
      expect((await observer.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0].n).toBe(0);
      expect(await h.db.readiness()).toBe(true);
      expect(await h.state.drain(0)).toEqual({ status: 'COMPLETE', pending: 0, unresolved: 0 });
    } finally { await observer.end(); }
  });
  it('discards an actually begun empty transaction after lost BEGIN acknowledgement without replay', async () => {
    const h = await fixture();
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client = await h.pool.connect();
    const query = client.query.bind(client);
    const statements: string[] = [];
    vi.spyOn(h.pool, 'connect').mockImplementationOnce((async () => client) as never);
    const release = vi.spyOn(client, 'release');
    vi.spyOn(client, 'query').mockImplementation((async (sql: string, values?: unknown[]) => {
      statements.push(sql);
      const result = await query(sql, values);
      if (sql === 'BEGIN') throw Object.assign(new Error('synthetic lost BEGIN acknowledgement'), { code: '08006' });
      return result;
    }) as never);
    const work = vi.fn(async (tx: DatabaseTransaction) => { await tx.query('INSERT INTO eauth_probe VALUES(1)'); });
    await expect(h.db.transaction(work)).rejects.toMatchObject({ code: '08006' });
    expect(work).not.toHaveBeenCalled();
    expect(statements).toEqual(['BEGIN']);
    expect(release).toHaveBeenCalledExactlyOnceWith(true);
    expect(h.state.ready).toBe(true);
    expect((await h.db.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0]!.n).toBe(0);
    expect(await h.db.readiness()).toBe(true);
  });
  it('rolls back a real callback write once and remains ready after confirmed rollback', async () => {
    const h = await fixture();
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client = await h.pool.connect();
    vi.spyOn(h.pool, 'connect').mockImplementationOnce((async () => client) as never);
    const execution = vi.spyOn(client, 'query');
    const error = Object.assign(new Error('synthetic callback failure'), { code: '23505' });
    const work = vi.fn(async (tx: DatabaseTransaction) => { await tx.query('INSERT INTO eauth_probe VALUES(1)'); throw error; });
    await expect(h.db.transaction(work)).rejects.toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
    expect(execution.mock.calls.map(call => call[0])).toEqual(['BEGIN', 'INSERT INTO eauth_probe VALUES(1)', 'ROLLBACK']);
    expect((await h.db.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0]!.n).toBe(0);
    expect(h.state.ready).toBe(true);
    expect(await h.db.readiness()).toBe(true);
  });
  it('keeps a lost ROLLBACK acknowledgement protected after business work has started', async () => {
    const h = await fixture();
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client = await h.pool.connect();
    const query = client.query.bind(client);
    const statements: string[] = [];
    vi.spyOn(h.pool, 'connect').mockImplementationOnce((async () => client) as never);
    vi.spyOn(client, 'query').mockImplementation((async (sql: string, values?: unknown[]) => {
      statements.push(sql);
      const result = await query(sql, values);
      if (sql === 'ROLLBACK') throw Object.assign(new Error('synthetic lost ROLLBACK acknowledgement'), { code: '08006' });
      return result;
    }) as never);
    const error = Object.assign(new Error('synthetic callback failure'), { code: '23505' });
    const work = vi.fn(async (tx: DatabaseTransaction) => { await tx.query('INSERT INTO eauth_probe VALUES(1)'); throw error; });
    await expect(h.db.transaction(work)).rejects.toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
    expect(statements).toEqual(['BEGIN', 'INSERT INTO eauth_probe VALUES(1)', 'ROLLBACK']);
    expect(h.state.draining).toBe(true);
    expect(await h.db.readiness()).toBe(false);
    const observer = new Pool({ connectionString: created!.connectionString });
    try { expect((await observer.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0].n).toBe(0); }
    finally { await observer.end(); }
    expect(await h.state.drain(0)).toEqual({ status: 'INCOMPLETE', pending: 0, unresolved: 1 });
  });
  it('never repeats an autocommitted write after its acknowledgement is lost', async () => {
    const h = await fixture();
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client = await h.pool.connect();
    const query = client.query.bind(client);
    const statements: string[] = [];
    vi.spyOn(h.pool, 'connect').mockImplementationOnce((async () => client) as never);
    vi.spyOn(client, 'query').mockImplementation((async (sql: string, values?: unknown[]) => {
      statements.push(sql);
      const result = await query(sql, values);
      throw Object.assign(new Error('synthetic lost statement acknowledgement'), { code: '08006', result });
    }) as never);
    await expect(h.db.query('INSERT INTO eauth_probe VALUES(1)')).rejects.toMatchObject({ code: '08006' });
    expect(statements).toEqual(['INSERT INTO eauth_probe VALUES(1)']);
    expect(h.state.draining).toBe(true);
    const observer = new Pool({ connectionString: created!.connectionString });
    try { expect((await observer.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0].n).toBe(1); }
    finally { await observer.end(); }
    expect(await h.state.drain(0)).toEqual({ status: 'INCOMPLETE', pending: 0, unresolved: 1 });
  });
  it('recovers checkout without repeating a real insert, and readiness recovers without reset',async()=>{
    const h=await fixture();await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const connect=h.pool.connect.bind(h.pool);
    const checkout=vi.spyOn(h.pool,'connect');
    // Restore the real driver for all subsequent acquisitions.
    checkout.mockImplementation(connect as never).mockRejectedValueOnce(Object.assign(new Error('synthetic pre-SQL fault'),{code:'08P01'}));
    await h.db.query('INSERT INTO eauth_probe VALUES(1)');
    expect((await h.db.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0]!.n).toBe(1);
    checkout.mockRejectedValue(Object.assign(new Error('synthetic unavailable'),{code:'28P01'}));
    expect(await h.db.readiness()).toBe(false);expect(h.state.ready).toBe(true);
    checkout.mockImplementation(connect as never);expect(await h.db.readiness()).toBe(true);
  });
  it('recovers after actual refused TCP connections without reopening an unresolved release',async()=>{
    const h=await fixture();
    const listener=createServer();await new Promise<void>(resolve=>listener.listen(0,'127.0.0.1',resolve));
    const port=(listener.address() as {port:number}).port;
    await new Promise<void>(resolve=>listener.close(()=>resolve()));
    const unavailable=new Pool({host:'127.0.0.1',port,user:'postgres',database:'barrels_test',connectionTimeoutMillis:100});
    const checkout=vi.spyOn(unavailable,'connect');Object.assign(h.db,{pool:unavailable});
    try {
      expect(await h.db.readiness()).toBe(false);expect(checkout).toHaveBeenCalledTimes(3);
      expect(h.state.ready).toBe(true);
    } finally {await unavailable.end();Object.assign(h.db,{pool:h.pool});}
    expect(await h.db.readiness()).toBe(true);
    await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    await h.db.query('INSERT INTO eauth_probe VALUES(1)');
    expect((await h.db.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0]!.n).toBe(1);
    h.state.markUnresolved('synthetic_existing_unknown');
    expect(await h.db.readiness()).toBe(false);expect(h.state.draining).toBe(true);
  });
  it('keeps a real committed write protected when the COMMIT acknowledgement is lost',async()=>{
    const h=await fixture();await h.db.query('CREATE TABLE eauth_probe(id integer PRIMARY KEY)');
    const client=await h.pool.connect();const query=client.query.bind(client);
    vi.spyOn(h.pool,'connect').mockImplementationOnce((async()=>client) as never);
    vi.spyOn(client,'query').mockImplementation((async(sql:string,values?:unknown[])=>{
      const result=await query(sql,values);
      if(sql==='COMMIT')throw Object.assign(new Error('synthetic lost acknowledgement'),{code:'08006'});
      return result;
    }) as never);
    const work=vi.fn(async(tx:DatabaseTransaction)=>{await tx.query('INSERT INTO eauth_probe VALUES(1)');});
    await expect(h.db.transaction(work)).rejects.toMatchObject({code:'08006'});
    expect(work).toHaveBeenCalledTimes(1);expect(h.state.draining).toBe(true);expect(await h.db.readiness()).toBe(false);
    const observer=new Pool({connectionString:created!.connectionString});
    try{expect((await observer.query('SELECT count(*)::int AS n FROM eauth_probe')).rows[0].n).toBe(1);}finally{await observer.end();}
    expect(await h.state.drain(1)).toMatchObject({status:'INCOMPLETE',unresolved:1});
  });
});
