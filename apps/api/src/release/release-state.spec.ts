import { describe,expect,it,vi } from "vitest";
import { ReleaseState,connectionTag,releaseMode,schemaPolicy } from "./release-state";

describe("process-local release state",()=>{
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
