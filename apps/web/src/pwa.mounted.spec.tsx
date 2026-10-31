// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaUpdateNotice, ReleaseSafetyNotice, setPwaUpdateAvailable, clearPwaUpdateAvailable } from "./pwa";
import { mountReact, flushReact, dispatchClick, enableReactActEnvironment, type MountedReact } from "./test/mounted-react";
import { checkReleaseCompatibility, startReleaseChecks } from "./api";
const fence=vi.hoisted(()=>vi.fn(async (update:()=>Promise<void>)=>update()));
vi.mock("./reassignment-recovery-store",()=>({withSafePwaUpdate:fence}));
let mounted:MountedReact|undefined, restore:()=>void;
beforeEach(()=>{restore=enableReactActEnvironment(); fence.mockClear();});
afterEach(async()=>{await mounted?.unmount();mounted=undefined;clearPwaUpdateAvailable();restore();vi.unstubAllGlobals();vi.useRealTimers();});
const button=(name:string)=>Array.from(mounted!.container.querySelectorAll('button')).find(b=>b.textContent===name)!;
describe("PWA update interaction",()=>{
  it("shows progress, confirms activation, removes the repeat action and preserves safe redopening instructions",async()=>{
    let finish!:()=>void; const send=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;})); setPwaUpdateAvailable(send);
    mounted=await mountReact(<PwaUpdateNotice/>); await dispatchClick(button("Actualizează"));
    expect(mounted.container.textContent).toContain("Se pregătește…"); expect(send).toHaveBeenCalledTimes(1);
    finish();await flushReact();expect(mounted.container.textContent).toContain("Actualizarea este pregătită.");
    expect(mounted.container.textContent).toContain("toate ferestrele");expect(button("Actualizează")).toBeUndefined();
    await dispatchClick(button("Închide mesajul"));expect(mounted.container.textContent).toBe("");
  });
  it("does not reuse the prepared state for a later available update",async()=>{
    setPwaUpdateAvailable(async()=>undefined);mounted=await mountReact(<PwaUpdateNotice/>);
    await dispatchClick(button("Actualizează"));await flushReact();expect(button("Actualizează")).toBeUndefined();
    const next=vi.fn(async()=>undefined);setPwaUpdateAvailable(next);await flushReact();
    expect(button("Actualizează")).toBeDefined();expect(next).not.toHaveBeenCalled();
  });
  it("preserves an unsaved form without activating",async()=>{
    const send=vi.fn(async()=>undefined);setPwaUpdateAvailable(send);
    mounted=await mountReact(<><PwaUpdateNotice/><form><textarea defaultValue="Draft"/></form></>);
    await dispatchClick(button("Actualizează"));expect(send).not.toHaveBeenCalled();expect(fence).not.toHaveBeenCalled();
    expect(mounted.container.querySelector("textarea")?.value).toBe("Draft");expect(mounted.container.textContent).toContain("după salvare");
  });
  it("retains the available update after failure and retries only on explicit click",async()=>{
    const send=vi.fn().mockRejectedValueOnce(Error("Synthetic activation failure")).mockResolvedValueOnce(undefined);setPwaUpdateAvailable(send);
    mounted=await mountReact(<PwaUpdateNotice/>);await dispatchClick(button("Actualizează"));await flushReact();
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toContain("nu este confirmată");
    expect(send).toHaveBeenCalledTimes(1);await dispatchClick(button("Actualizează"));await flushReact();
    expect(send).toHaveBeenCalledTimes(2);expect(mounted.container.querySelector('[role="alert"]')).toBeNull();
  });
  it("retains recovery fences and never activates an update rejected by the shared store",async()=>{
    fence.mockRejectedValueOnce(Error("Pending recovery"));const send=vi.fn(async()=>undefined);setPwaUpdateAvailable(send);
    mounted=await mountReact(<PwaUpdateNotice/>);await dispatchClick(button("Actualizează"));await flushReact();
    expect(send).not.toHaveBeenCalled();expect(mounted.container.textContent).toContain("operațiunile neconfirmate");
  });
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
