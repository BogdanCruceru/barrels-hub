// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallAppButton, listenForAppInstallation, PwaUpdateNotice, ReleaseSafetyNotice } from "./pwa";
import { mountReact, flushReact, dispatchClick, dispatchEventInAct, enableReactActEnvironment, type MountedReact } from "./test/mounted-react";
import { checkReleaseCompatibility, startReleaseChecks } from "./api";
let mounted:MountedReact|undefined, restore:()=>void;
beforeEach(()=>{restore=enableReactActEnvironment();});
afterEach(async()=>{await mounted?.unmount();mounted=undefined;restore();vi.unstubAllGlobals();vi.useRealTimers();});
it("does not prompt a user on initial installation", async () => {
  mounted=await mountReact(<PwaUpdateNotice/>);
  expect(mounted.container.textContent).toBe("");
});
const ready={status:"ready",protocols:{reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"}};
describe("installation on Home", () => {
  let stop: () => void;
  let displayMode: EventTarget & { matches: boolean };

  beforeEach(() => {
    displayMode = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => displayMode);
    stop = listenForAppInstallation();
  });
  afterEach(stopListening);
  async function stopListening() {
    await mounted?.unmount();
    stop();
  }
  function button(): HTMLButtonElement {
    const el = mounted?.container.querySelector("button");
    if (!el) throw Error("Install button missing");
    return el;
  }

  it("opens and closes instructions without a native prompt", async () => {
    mounted = await mountReact(<InstallAppButton />);
    await dispatchClick(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(mounted.container.querySelector("p")?.textContent).toContain("Barrels Hub");
    await dispatchClick(button());
    expect(mounted.container.querySelector("p")).toBeNull();
  });

  it.each(["dismissed", "accepted", "error"])("consumes an early native prompt once (%s)", async outcome => {
    const prompt = vi.fn(async () => { if (outcome === "error") throw Error("Prompt expired"); });
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome }),
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    mounted = await mountReact(<InstallAppButton />);
    await dispatchClick(button());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(Boolean(mounted.container.querySelector("p"))).toBe(outcome === "error");
    await dispatchClick(button());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(button().getAttribute("aria-expanded")).toBe(String(outcome !== "error"));
    await dispatchEventInAct(window, new Event("appinstalled"));
    expect(mounted.container.textContent).toBe("");
  });

  it("hides on standalone launch and follows mode changes", async () => {
    displayMode.matches = true;
    mounted = await mountReact(<InstallAppButton />);
    expect(mounted.container.textContent).toBe("");
    displayMode.matches = false;
    await dispatchEventInAct(displayMode, new Event("change"));
    expect(button().textContent).toBe("Instalează aplicația");
    displayMode.matches = true;
    await dispatchEventInAct(displayMode, new Event("change"));
    expect(mounted.container.textContent).toBe("");
  });
});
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
