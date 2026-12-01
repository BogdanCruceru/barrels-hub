// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertPwaUpdateSafe, PwaOperationTracker, pwaOperations } from "./pwa-update-safety";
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
  it("releases only the exact confirmed operation after a lost response", async () => {
    const tracker = new PwaOperationTracker();
    const interrupted = () => Promise.reject(new TypeError("lost response"));
    await expect(tracker.run("POST", interrupted, "task-a/message-1")).rejects.toThrow();
    await expect(tracker.run("POST", interrupted, "task-b/message-2")).rejects.toThrow();
    await tracker.run("POST", async () => true, "task-a/message-1");
    tracker.confirm("unrelated");
    expect(tracker.uncertainWrite).toBe(true);
    tracker.confirm("task-b/message-2");
    expect(tracker.uncertainWrite).toBe(false);
  });
});

describe("live handoff fence", () => {
  it("rejects work before dispatch while a window holds its activation vote", async () => {
    const t = new PwaOperationTracker();
    const send = vi.fn(async () => "sent");
    t.held = true;
    await expect(t.run("POST", send)).rejects.toThrow("Actualizare");
    expect(send).not.toHaveBeenCalled();
    expect(t.uncertainWrite).toBe(false);
    t.held = false;
    await expect(t.run("POST", send)).resolves.toBe("sent");
  });
  it("checks retained drafts, photo receipts and login edits even with no active request", () => {
    document.body.innerHTML = '<section data-pwa-draft="true"></section>';
    expect(() => assertPwaUpdateSafe(document, true)).toThrow();
    document.body.innerHTML = '<form data-pwa-clean-login><input></form>';
    expect(() => assertPwaUpdateSafe(document, true)).not.toThrow();
    const input = document.querySelector("input")!;
    input.value = "synthetic";
    expect(() => assertPwaUpdateSafe(document, true)).toThrow();
    input.value = "";
    localStorage.setItem("barrels:photo-send:test", "synthetic");
    try { expect(() => assertPwaUpdateSafe(document, true)).toThrow(); }
    finally { localStorage.removeItem("barrels:photo-send:test"); }
  });
});

it("holds general drafts, pending upload, and a lost publication until the exact receipt is resolved",async()=>{
  const key="barrels:communication:local:test:operation";
  document.body.innerHTML='<section data-pwa-draft="true"><textarea></textarea></section>';
  expect(()=>assertPwaUpdateSafe(document,true)).toThrow();
  document.body.innerHTML='<section data-pwa-clean-communication="true"><textarea></textarea></section>';
  expect(()=>assertPwaUpdateSafe(document,true)).not.toThrow();
  let finish!:()=>void;
  const put=pwaOperations.run("PUT",()=>new Promise<void>(resolve=>{finish=resolve;}),key+":put");
  expect(()=>assertPwaUpdateSafe(document,true)).toThrow();finish();await put;
  localStorage.setItem(key,"{}");
  await expect(pwaOperations.run("POST",()=>Promise.reject(Error("lost")),key)).rejects.toThrow("lost");
  expect(()=>assertPwaUpdateSafe(document,true)).toThrow();
  pwaOperations.confirm(key);expect(()=>assertPwaUpdateSafe(document,true)).toThrow();
  localStorage.removeItem(key);expect(()=>assertPwaUpdateSafe(document,true)).not.toThrow();
});
