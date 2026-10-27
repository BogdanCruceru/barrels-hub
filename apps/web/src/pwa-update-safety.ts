/** Local update gate only. Never stores request data or changes request semantics. */
export class PwaOperationTracker {
  active = 0;
  uncertainWrite = false;
  async run<T>(method: string, operation: () => Promise<T>): Promise<T> {
    this.active++;
    try { return await operation(); }
    catch (error) {
      const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
      if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) &&
          !(typeof status === "number" && [400, 401, 403, 404, 405, 422].includes(status))) this.uncertainWrite = true;
      throw error;
    } finally { this.active--; }
  }
}
export const pwaOperations = new PwaOperationTracker();
export class PwaUpdateBlocked extends Error {}
export function assertPwaUpdateSafe(doc: Document = document, online = navigator.onLine): void {
  if (!online) throw new PwaUpdateBlocked("Nu ai conexiune. Reconectează-te înainte de actualizare.");
  if (pwaOperations.uncertainWrite) throw new PwaUpdateBlocked("Verifică rezultatul ultimei operațiuni înainte de a închide aplicația pentru actualizare.");
  if (pwaOperations.active) throw new PwaUpdateBlocked("Așteaptă finalizarea operațiunilor, apoi actualizează.");
  // Fail closed: even an apparently clean editor may contain controlled defaults,
  // selected files or an async save. Do not attempt to infer React form ownership.
  if (doc.querySelector('form, input, textarea, select, [contenteditable]:not([contenteditable="false"]), .attachment-uploader, [aria-busy="true"]'))
    throw new PwaUpdateBlocked("Închide formularele după salvare și revino la Acasă pentru actualizare.");
}

/** Wait for activation, not just for posting SKIP_WAITING. No reload listener. */
export async function preparePwaUpdate(send: () => Promise<void>, registration: ServiceWorkerRegistration | undefined,
  timeoutMs = 15_000): Promise<void> {
  const waiting = registration?.waiting;
  if (!waiting || waiting.state !== "installed") throw new Error("No waiting update");
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      waiting.removeEventListener("statechange", changed);
      error ? reject(error) : resolve();
    };
    const changed = () => {
      if (waiting.state === "activated") finish();
      else if (waiting.state === "redundant") finish(new Error("Update discarded"));
    };
    const timer = setTimeout(() => finish(new Error("Activation unconfirmed")), timeoutMs);
    waiting.addEventListener("statechange", changed);
    void Promise.resolve().then(send).catch(finish);
  });
}
