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
