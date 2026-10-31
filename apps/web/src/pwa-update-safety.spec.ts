// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertPwaUpdateSafe, preparePwaUpdate, PwaOperationTracker, pwaOperations } from "./pwa-update-safety";
afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); });
describe("conservative local PWA safety gate", () => {
  it.each(['<form></form>', '<textarea>Draft</textarea>', '<input type="file">', '<select></select>', '<div contenteditable="true">Draft</div>', '<div aria-busy="true"></div>', '<section class="attachment-uploader"></section>'])
    ("does not activate with an editor or busy UI: %s", html => {
      document.body.innerHTML = html;
      expect(() => assertPwaUpdateSafe(document, true)).toThrow(/formularele/);
    });
  it("allows an idle read-only page, blocks offline, then allows reconnect", () => {
    document.body.innerHTML = '<h1>Acasă</h1><button>Deschide</button>';
    expect(() => assertPwaUpdateSafe(document, true)).not.toThrow();
    expect(() => assertPwaUpdateSafe(document, false)).toThrow(/conexiune/);
    expect(() => assertPwaUpdateSafe(document, true)).not.toThrow();
  });
  it("blocks active calls even without a form and unblocks after they settle", async () => {
    let finish!: () => void;
    const operation = pwaOperations.run("POST", () => new Promise<void>(resolve => { finish = resolve; }));
    expect(() => assertPwaUpdateSafe(document, true)).toThrow(/finalizarea/);
    finish(); await operation;
    expect(() => assertPwaUpdateSafe(document, true)).not.toThrow();
  });
  it("retains uncertain writes without retrying or clearing them on unrelated success", async () => {
    const tracker = new PwaOperationTracker();
    const send = vi.fn().mockRejectedValue(new TypeError("Synthetic network loss"));
    await expect(tracker.run("POST", send)).rejects.toThrow();
    await tracker.run("GET", async () => true);
    expect(tracker.active).toBe(0); expect(tracker.uncertainWrite).toBe(true); expect(send).toHaveBeenCalledTimes(1);
  });
  it("keeps read failures and definitive validation errors separate from uncertain writes", async () => {
    const tracker = new PwaOperationTracker();
    await expect(tracker.run("GET", async () => { throw Error("Offline"); })).rejects.toThrow();
    await expect(tracker.run("POST", async () => { throw {status:400}; })).rejects.toEqual({status:400});
    expect(tracker.uncertainWrite).toBe(false);
    await expect(tracker.run("POST", async () => { throw {status:503}; })).rejects.toEqual({status:503});
    expect(tracker.uncertainWrite).toBe(true);
    const conflict = new PwaOperationTracker();
    await expect(conflict.run("POST", async () => { throw {status:409}; })).rejects.toEqual({status:409});
    expect(conflict.uncertainWrite).toBe(true);
  });
});
function workerFixture() {
  const worker = Object.assign(new EventTarget(), {state:"installed"});
  return {worker, registration:{waiting:worker} as unknown as ServiceWorkerRegistration};
}
describe("confirmed activation without automatic reload", () => {
  it("waits beyond the message send until the waiting worker activates", async () => {
    const {worker,registration} = workerFixture(); const send=vi.fn(async()=>undefined);
    let done=false; const update=preparePwaUpdate(send,registration).then(()=>{done=true;});
    await Promise.resolve(); expect(done).toBe(false); expect(send).toHaveBeenCalledTimes(1);
    worker.state="activated"; worker.dispatchEvent(new Event("statechange")); await update;
    expect(done).toBe(true);
  });
  it("fails honestly for a missing/old worker", async () => {
    const send=vi.fn(); await expect(preparePwaUpdate(send,undefined)).rejects.toThrow(); expect(send).not.toHaveBeenCalled();
  });
  it("fails on redundant update and allows a new waiting update after failure", async () => {
    const {worker,registration}=workerFixture(); const update=preparePwaUpdate(async()=>undefined,registration);
    worker.state="redundant"; worker.dispatchEvent(new Event("statechange")); await expect(update).rejects.toThrow();
    worker.state="installed"; const next=preparePwaUpdate(async()=>undefined,registration);
    worker.state="activated"; worker.dispatchEvent(new Event("statechange")); await expect(next).resolves.toBeUndefined();
  });
  it("times out an old nonresponding worker and cleans its listener", async () => {
    vi.useFakeTimers(); const {worker,registration}=workerFixture(); const remove=vi.spyOn(worker,"removeEventListener");
    const update=preparePwaUpdate(async()=>undefined,registration); const result=expect(update).rejects.toThrow(/unconfirmed/);
    await vi.advanceTimersByTimeAsync(15_000); await result; expect(remove).toHaveBeenCalled();
  });
  it("reports send failure without a success state", async () => {
    const {registration}=workerFixture(); await expect(preparePwaUpdate(async()=>{throw Error("Offline");},registration)).rejects.toThrow("Offline");
  });
});
