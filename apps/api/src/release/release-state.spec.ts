import { afterEach,describe,expect,it,vi } from "vitest";
import { Logger } from "@nestjs/common";
import { ReleaseState,connectionTag,releaseMode,safeReleaseErrorCode,schemaPolicy } from "./release-state";

afterEach(() => vi.restoreAllMocks());

describe("process-local release state",()=>{
  it('logs each category once and identifies the first cause before the secondary drain marker', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const state = new ReleaseState(); state.serve();
    state.markUnresolved('database_rollback_unknown');
    state.markUnresolved('attachment_cycle_failed_during_drain');
    state.markUnresolved('database_rollback_unknown');
    expect(log.mock.calls.map(call => call[0])).toEqual([
      { event: 'release_unresolved', category: 'database_rollback_unknown', first: true, phase: 'SERVING', unresolved: 1 },
      { event: 'release_unresolved', category: 'attachment_cycle_failed_during_drain', first: false, phase: 'DRAINING', unresolved: 2 },
    ]);
    state.serve();
    expect(state.ready).toBe(false);
    expect(await state.drain(0)).toEqual({ status: 'INCOMPLETE', pending: 0, unresolved: 2 });
  });
  it('redacts unknown categories and stays closed even if the logger throws', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const state = new ReleaseState(); state.serve();
    state.markUnresolved('private user or credential payload');
    expect(log).toHaveBeenCalledWith({ event: 'release_unresolved', category: 'unclassified', first: true, phase: 'SERVING', unresolved: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private user or credential payload');
    log.mockImplementation(() => { throw new Error('logger unavailable'); });
    expect(() => state.markUnresolved('database_commit_unknown')).not.toThrow();
    expect(await state.drain(0)).toEqual({ status: 'INCOMPLETE', pending: 0, unresolved: 2 });
  });
  it('retains the original first cause when stopping a participant fails', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const state = new ReleaseState(); state.serve();
    state.onStop(() => { throw new Error('private stop failure'); });
    state.markUnresolved('database_commit_unknown');
    expect(log.mock.calls.map(call => call[0])).toContainEqual({
      event: 'release_unresolved', category: 'database_commit_unknown', first: true, phase: 'SERVING', unresolved: 2,
    });
    expect(log.mock.calls.map(call => call[0])).toContainEqual({
      event: 'release_unresolved', category: 'worker_stop_failed', first: false, phase: 'DRAINING', unresolved: 2,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private stop failure');
    expect(state.draining).toBe(true);
  });
  it.each(['08006', '08P01', '23505', '40001', 'XX000', 'ECONNRESET', 'ETIMEDOUT'])('logs only a safe error code %s', code => {
    expect(safeReleaseErrorCode({ code, message: 'private SQL, values and credentials', name: 'private name' })).toBe(code);
  });
  it.each([undefined, null, 12345, 'ALICE', '12345', 'postgres://private', '08006\nprivate', 'a'.repeat(1000)])('redacts non-code diagnostic data (%s)', code => {
    expect(safeReleaseErrorCode({ code })).toBe('unclassified');
  });
  it('does not evaluate a failing error-code accessor into a new failure', () => {
    const error = Object.defineProperty({}, 'code', { get() { throw new Error('private accessor'); } });
    expect(safeReleaseErrorCode(error)).toBe('unclassified');
  });
  it("uses normal boot and verify-only schema defaults, rejecting unknown choices",()=>{
    expect(releaseMode(undefined)).toBe('normal');expect(schemaPolicy(undefined)).toBe('verify');
    for(const value of ['',null,'NORMAL','unexpected'])expect(()=>releaseMode(value)).toThrow();
    for(const value of ['',null,'auto'])expect(()=>schemaPolicy(value)).toThrow();
    expect(connectionTag('release-d743d13')).toBe('barrels-api:release-d743d13');
    expect(connectionTag(undefined)).toBe('barrels-api:unidentified');
    expect(()=>connectionTag('postgres://user:secret@host')).toThrow();
  });
  it("stops participants before waiting, preserves accepted continuations and reports timeout",async()=>{
    const state=new ReleaseState(),stop=vi.fn();state.onStop(stop);state.serve();
    let finish!:()=>void;const gate=new Promise<void>(resolve=>{finish=resolve;});
    const work=state.work(async()=>{await gate;return state.database(async()=>42);});
    expect(await state.drain(1)).toMatchObject({status:'INCOMPLETE',pending:1});
    expect(stop).toHaveBeenCalled();expect(state.ready).toBe(false);
    await expect(state.work(async()=>0)).rejects.toThrow();
    await expect(state.database(async()=>0)).rejects.toThrow();
    finish();expect(await work).toBe(42);expect(await state.drain()).toMatchObject({status:'COMPLETE',pending:0});
  });
  it("keeps ambiguous outcomes closed even when no promises remain",async()=>{
    const state=new ReleaseState();state.serve();state.markUnresolved('external_receipt_unknown');
    expect(await state.drain()).toEqual({status:'INCOMPLETE',pending:0,unresolved:1});
  });
});
