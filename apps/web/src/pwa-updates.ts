import { ask, buildId, holdMs, protocol, request, windowLock, type UpdateRequest } from "./pwa-handoff";
import { assertPwaUpdateSafe, pwaOperations } from "./pwa-update-safety";
import { recordRunningBuild, withSafePwaUpdate } from "./reassignment-recovery-store";

let message = "";
const listeners = new Set<() => void>();
export const getUpdateMessage = () => message;
export function subscribeUpdateMessage(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify(text: string) {
  if (message === text) return;
  message = text;
  for (const listener of listeners) listener();
}

const handoffSlot = "barrels:pwa:reload";
const pendingMessage = "Actualizarea se va relua automat când lucrul în curs este în siguranță.";
const validBuild = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

export function startPwaUpdates(): void {
  if (!("serviceWorker" in navigator) || !validBuild(buildId)) return;
  const sw = navigator.serviceWorker;
  let registeredWindow = false;
  let suspended = false;
  const windowId = crypto.randomUUID();
  // Browser-owned lifetime: closes/crashes release this shared lock. A silent
  // live document cannot disappear from the vote merely by missing a timer.
  void navigator.locks?.request(windowLock + "/" + windowId, {mode:"shared"}, () => {
    registeredWindow = true;
    return new Promise<void>(() => {});
  }).catch(() => {});
  let registration: ServiceWorkerRegistration | undefined;
  let busy = false;
  let rerun = false;
  let failures = 0;
  let retry: number | undefined;
  let checkAt = 0;
  let checking = false;
  let checkedWorker: ServiceWorker | null = null;
  let hold: {attempt: string; until: number; timer: number; inert: boolean} | undefined;
  let navigating = false;
  let wakeTimer: number | undefined;
  function wakeIfWaiting() {
    if (!registration?.waiting || busy || hold || wakeTimer !== undefined) return;
    wakeTimer = window.setTimeout(() => { wakeTimer = undefined; run(); }, 300);
  }

  function safe() {
    if (!registeredWindow || suspended) return false;
    try { assertPwaUpdateSafe(); return true; }
    catch { return false; }
  }
  function release() {
    if (!hold) return;
    clearTimeout(hold.timer);
    document.documentElement.inert = hold.inert;
    pwaOperations.held = false;
    hold = undefined;
    navigating = false;
  }
  function acquire(attempt: string, until: number) {
    if (hold && Date.now() >= hold.until) release();
    if (!("inert" in document.documentElement) || !safe() || Date.now() >= until || until > Date.now() + holdMs) return false;
    if (hold) return hold.attempt === attempt;
    hold = {attempt, until, inert: document.documentElement.inert,
      timer: window.setTimeout(() => {
        if (!navigating) { release(); schedule(); }
      }, until - Date.now())};
    document.documentElement.inert = true;
    pwaOperations.held = true;
    return true;
  }
  sw.addEventListener("message", event => {
    const data = event.data as UpdateRequest | undefined;
    if (data?.protocol !== protocol) return;
    if (!data.attempt) return;
    if (!registration?.waiting || event.source !== registration.waiting) return;
    if (data.action === "release" && hold?.attempt === data.attempt && !navigating) release();
    if (data.action === "check") event.ports[0]?.postMessage(!hold && safe() ? windowId : false);
    if (data.action === "hold") event.ports[0]?.postMessage(acquire(data.attempt, data.until ?? 0) ? windowId : false);
  });

  function schedule() {
    clearTimeout(retry);
    failures++;
    if (failures >= 3) notify(pendingMessage);
    // Only while an update is outstanding. Retries exchange local worker messages.
    const delay = [2000, 5000, 15000, 30000, 60000][Math.min(failures - 1, 4)];
    retry = window.setTimeout(run, delay);
  }
  async function attempt() {
    if (!registration || navigating) return;
    const waiting = registration.waiting;
    if (waiting) {
      if (!safe()) { schedule(); return; }
      await withSafePwaUpdate(async () => {
        assertPwaUpdateSafe();
        if (await ask(waiting, request("attempt"), 6500) !== true) throw Error("Update deferred");
      });
      // The worker may still be activating; controllerchange also wakes us.
      schedule();
      return;
    }
    const currentWorker = () => sw.controller ?? registration?.active;
    const controller = currentWorker();
    if (!controller || checkedWorker === controller) return;
    const version = await ask(controller, request("version")) as {id?: unknown; upgrade?: boolean} | undefined;
    const target = version?.id;
    if (currentWorker() !== controller) { rerun = true; return; }
    if (!validBuild(target)) {
      // A legacy worker cannot negotiate. Its natural lifecycle remains authoritative.
      if (failures < 3 || sessionStorage.getItem(handoffSlot)) schedule();
      return;
    }
    const previous = sessionStorage.getItem(handoffSlot);
    if (target === buildId) {
      release();
      if (document.querySelector('meta[name="pwa-build"]')?.getAttribute("content") !== buildId ||
          document.visibilityState !== "visible") return;
      const changed = await recordRunningBuild(buildId, version?.upgrade === true || previous?.endsWith("/" + buildId) === true);
      checkedWorker = controller;
      failures = 0;
      clearTimeout(retry);
      sessionStorage.removeItem(handoffSlot);
      if (changed) {
        notify("Aplicația a fost actualizată.");
        window.setTimeout(() => { if (message === "Aplicația a fost actualizată.") notify(""); }, 5000);
      } else notify("");
      return;
    }
    const pair = buildId + "/" + target;
    if (previous === pair) { release(); notify(pendingMessage); return; }
    await withSafePwaUpdate(async () => {
      assertPwaUpdateSafe();
      if (registration?.waiting || currentWorker() !== controller) throw Error("Worker changed");
      if (!hold && !acquire(crypto.randomUUID(), Date.now() + holdMs)) throw Error("Window busy");
      if (!hold || Date.now() >= hold.until) throw Error("Window lease expired");
    });
    // Release the shared IndexedDB reservation before unloading its owning page.
    // The local input/request fence stays held through the final synchronous check.
    if (!safe() || !hold || Date.now() >= hold.until || registration.waiting || currentWorker() !== controller) throw Error("Handoff changed");
    sessionStorage.setItem(handoffSlot, pair);
    navigating = true;
    try { location.reload(); }
    catch (error) { release(); throw error; }
  }
  function run() {
    if (busy) { rerun = true; return; }
    clearTimeout(retry);
    busy = true;
    void attempt().catch(() => { if (!navigating) schedule(); }).finally(() => {
      busy = false;
      if (rerun) { rerun = false; run(); }
    });
  }
  function observe() {
    const active = registration?.active;
    if (active?.state === "activating") active.addEventListener("statechange", run, {once:true});
    const installing = registration?.installing;
    if (installing) installing.addEventListener("statechange", () => {
      if (installing.state === "installed" || installing.state === "activated") {
        networkRetries = 0;
        clearTimeout(networkTimer);
        networkTimer = undefined;
        run();
      }
      if (installing.state === "redundant") { notify(pendingMessage); scheduleNetworkCheck(); }
    });
    run();
  }
  let networkRetries = 0;
  let networkTimer: number | undefined;
  function scheduleNetworkCheck() {
    if (networkRetries >= 3 || networkTimer !== undefined) return;
    networkTimer = window.setTimeout(() => {
      networkTimer = undefined;
      void checkNetwork(true);
    }, [5000, 30000, 120000][networkRetries++]);
  }
  async function checkNetwork(force = false) {
    if (!navigator.onLine || checking) return;
    if (!force && Date.now() - checkAt < 60_000) { run(); return; }
    checkAt = Date.now();
    checking = true;
    try {
      if (!registration) {
        registration = await sw.register("/sw.js", {updateViaCache:"none"});
        registration.addEventListener("updatefound", observe);
        observe();
        if (sw.controller && !registration.installing && !registration.waiting) await registration.update();
      } else {
        await registration.update();
        run();
      }
    } catch { scheduleNetworkCheck(); }
    finally { checking = false; }
  }
  sw.addEventListener("controllerchange", () => { failures = 0; run(); });
  document.addEventListener("freeze", () => { suspended = true; });
  document.addEventListener("resume", () => { suspended = false; run(); });
  pwaOperations.onIdle = wakeIfWaiting;
  document.addEventListener("change", wakeIfWaiting);
  document.addEventListener("focusout", wakeIfWaiting);
  window.addEventListener("barrels:reassignment-recovery-changed", wakeIfWaiting);
  window.addEventListener("online", () => { networkRetries = 0; void checkNetwork(true); });
  (window as Window & {navigation?: EventTarget}).navigation?.addEventListener("navigateerror", () => {
    if (navigating) { release(); notify(pendingMessage); }
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && navigating) release();
    void checkNetwork();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkNetwork();
  });
  // A continuously open kiosk may never receive another foreground event.
  window.setInterval(() => {
    if (document.visibilityState === "visible") void checkNetwork();
  }, 4 * 60 * 60 * 1000);
  void checkNetwork();
}
