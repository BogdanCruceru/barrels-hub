// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaUpdateNotice, ReleaseSafetyNotice } from "./pwa";
import { mountReact, flushReact, dispatchClick, enableReactActEnvironment, type MountedReact } from "./test/mounted-react";
import { checkReleaseCompatibility, startReleaseChecks } from "./api";
let mounted:MountedReact|undefined, restore:()=>void;
beforeEach(()=>{restore=enableReactActEnvironment();});
afterEach(async()=>{await mounted?.unmount();mounted=undefined;restore();vi.unstubAllGlobals();vi.useRealTimers();});
it("does not prompt a user on initial installation", async () => {
  mounted=await mountReact(<PwaUpdateNotice/>);
  expect(mounted.container.textContent).toBe("");
});
const ready={status:"ready",protocols:{reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"}};
describe("availability warning lifecycle",()=>{
  it("does not claim uncertain operations from an outage and clears only after confirmed recovery",async()=>{
    const fetch=vi.fn().mockRejectedValueOnce(Error("Synthetic outage"));vi.stubGlobal("fetch",fetch);
    await checkReleaseCompatibility();mounted=await mountReact(<ReleaseSafetyNotice/>);
    expect(mounted.container.textContent).toContain("Conexiunea nu este disponibilă.");expect(mounted.container.textContent).not.toContain("neconfirmate");
    let finish!:(r:Response)=>void;fetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const checking=checkReleaseCompatibility();await flushReact();expect(mounted.container.textContent).toContain("Conexiunea");
    finish(new Response(JSON.stringify(ready)));await checking;await flushReact();expect(mounted.container.textContent).toBe("");
  });
  it("rechecks an unavailable visible page without a focus change and stops checking after recovery",async()=>{
    vi.useFakeTimers();Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});
    const fetch=vi.fn().mockResolvedValueOnce(new Response("{}",{status:503})).mockImplementation(async()=>new Response(JSON.stringify(ready)));vi.stubGlobal("fetch",fetch);
    const stop=startReleaseChecks();await vi.advanceTimersByTimeAsync(0);mounted=await mountReact(<ReleaseSafetyNotice/>);
    expect(mounted.container.textContent).toContain("temporar indisponibil");
    await vi.advanceTimersByTimeAsync(30_000);await flushReact();expect(mounted.container.textContent).toBe("");
    await vi.advanceTimersByTimeAsync(30_000);expect(fetch).toHaveBeenCalledTimes(2);stop();
  });
});
