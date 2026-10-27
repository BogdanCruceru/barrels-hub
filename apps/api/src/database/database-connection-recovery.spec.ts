import { EventEmitter } from 'node:events';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database.service';
import { ReleaseState } from '../release/release-state';
import { HealthController } from '../health.controller';

const fault=(code:string)=>Object.assign(new Error('synthetic connection fault'),{code});
function fixture() {
  const client=Object.assign(new EventEmitter(),{query:vi.fn().mockResolvedValue({rows:[{ok:1}]}),release:vi.fn()});
  const pool={connect:vi.fn().mockResolvedValue(client)};
  const db=new DatabaseService(new ConfigService({DATA_STORE:'postgres'}));
  Object.assign(db,{pool});
  const state=new ReleaseState();state.serve();db.attachRelease(state);
  return {db,state,client,pool};
}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});

describe('pre-SQL PostgreSQL recovery',()=>{
  it('retries acquisition only and executes SQL exactly once after recovery',async()=>{
    vi.useFakeTimers();const h=fixture();h.pool.connect.mockRejectedValueOnce(fault('08P01'));
    const query=h.db.query("SELECT nextval('synthetic')");
    await vi.runAllTimersAsync();await query;
    expect(h.pool.connect).toHaveBeenCalledTimes(2);expect(h.client.query).toHaveBeenCalledTimes(1);
    expect(h.client.release).toHaveBeenCalledExactlyOnceWith(false);expect(h.state.ready).toBe(true);
  });
  it('bounds persistent acquisition failure without marking an unknown statement',async()=>{
    vi.useFakeTimers();const started=Date.now();const h=fixture();h.pool.connect.mockRejectedValue(fault('08006'));
    const rejected=expect(h.db.query('INSERT synthetic')).rejects.toMatchObject({code:'08006'});
    await vi.runAllTimersAsync();await rejected;
    expect(Date.now()-started).toBe(350);expect(h.pool.connect).toHaveBeenCalledTimes(3);expect(h.client.query).not.toHaveBeenCalled();
    expect(h.client.release).not.toHaveBeenCalled();expect(h.state.ready).toBe(true);
  });
  it.each(['28P01','28000','08004','08007','UNKNOWN'])('does not retry non-transient or unclassified %s',async code=>{
    const h=fixture();h.pool.connect.mockRejectedValue(fault(code));
    await expect(h.db.query('SELECT 1')).rejects.toMatchObject({code});
    expect(h.pool.connect).toHaveBeenCalledTimes(1);expect(h.state.ready).toBe(true);
  });
  it('returns unavailable then ready after checkout recovers, without resetting ReleaseState',async()=>{
    const h=fixture();vi.spyOn(h.db,'schemaState').mockResolvedValue({version:20} as never);
    const health=new HealthController(h.db);h.pool.connect.mockRejectedValue(fault('28P01'));
    await expect(health.ready()).rejects.toMatchObject({status:503});expect(h.state.ready).toBe(true);
    h.pool.connect.mockResolvedValue(h.client);await expect(health.ready()).resolves.toMatchObject({status:'ready'});
    h.state.markUnresolved('existing_unknown');h.pool.connect.mockClear();
    await expect(health.ready()).rejects.toMatchObject({status:503});expect(h.pool.connect).not.toHaveBeenCalled();
  });
  it('stops retries if controlled shutdown starts during backoff',async()=>{
    vi.useFakeTimers();const h=fixture();h.pool.connect.mockRejectedValue(fault('08P01'));
    const rejected=expect(h.db.query('SELECT 1')).rejects.toMatchObject({code:'08P01'});
    await vi.advanceTimersByTimeAsync(1);h.state.beginDrain();await vi.runAllTimersAsync();await rejected;
    expect(h.pool.connect).toHaveBeenCalledTimes(1);expect(h.client.query).not.toHaveBeenCalled();
    expect(h.state.ready).toBe(false);
  });
  it('rejects new work in DRAINING without opening a connection',async()=>{
    const h=fixture();h.state.beginDrain();await expect(h.db.query('SELECT 1')).rejects.toMatchObject({status:503});
    expect(h.pool.connect).not.toHaveBeenCalled();
  });
  it('never retries SQL after submission and preserves the uncertain result gate',async()=>{
    const h=fixture();h.client.query.mockRejectedValue(fault('08P01'));
    await expect(h.db.query("SELECT nextval('synthetic')")).rejects.toMatchObject({code:'08P01'});
    expect(h.client.query).toHaveBeenCalledTimes(1);expect(h.pool.connect).toHaveBeenCalledTimes(1);
    expect(h.client.release).toHaveBeenCalledExactlyOnceWith(true);expect(h.state.draining).toBe(true);
    expect(await h.state.drain(1)).toMatchObject({status:'INCOMPLETE',unresolved:1});
  });
  it('discards an errored checked-out client once, even on an asynchronous error event',async()=>{
    const h=fixture();h.client.query.mockImplementation(async()=>{h.client.emit('error',fault('08006'));throw fault('08006');});
    await expect(h.db.query('SELECT 1')).rejects.toBeDefined();
    expect(h.client.release).toHaveBeenCalledExactlyOnceWith(true);expect(h.client.listenerCount('error')).toBe(0);
  });
  it('does not replay a transaction when COMMIT acknowledgement is lost',async()=>{
    const h=fixture();const work=vi.fn().mockResolvedValue('done');
    h.client.query.mockImplementation(async(sql:string)=>{if(sql==='COMMIT')throw fault('08006');return {rows:[]};});
    await expect(h.db.transaction(work)).rejects.toMatchObject({code:'08006'});
    expect(work).toHaveBeenCalledTimes(1);expect(h.client.query.mock.calls.map(c=>c[0])).toEqual(['BEGIN','COMMIT','ROLLBACK']);
    expect(h.client.release).toHaveBeenCalledExactlyOnceWith(true);expect(h.state.draining).toBe(true);
    expect(await h.state.drain(1)).toMatchObject({status:'INCOMPLETE',unresolved:1});
  });
  it('preserves protection when rollback fails and never replays the callback',async()=>{
    const h=fixture();const work=vi.fn().mockRejectedValue(fault('08006'));
    h.client.query.mockImplementation(async(sql:string)=>{if(sql==='ROLLBACK')throw fault('08006');return {rows:[]};});
    await expect(h.db.transaction(work)).rejects.toMatchObject({code:'08006'});
    expect(work).toHaveBeenCalledTimes(1);expect(h.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(await h.state.drain(1)).toMatchObject({status:'INCOMPLETE',unresolved:1});
  });
  it('retries checkout before BEGIN without replaying the transaction callback',async()=>{
    vi.useFakeTimers();const h=fixture();h.pool.connect.mockRejectedValueOnce(fault('ECONNRESET'));
    const work=vi.fn().mockResolvedValue('done');const result=h.db.transaction(work);
    await vi.runAllTimersAsync();expect(await result).toBe('done');expect(work).toHaveBeenCalledTimes(1);
    expect(h.client.query.mock.calls.map(c=>c[0])).toEqual(['BEGIN','COMMIT']);
    expect(h.client.release).toHaveBeenCalledExactlyOnceWith(false);
  });
});
