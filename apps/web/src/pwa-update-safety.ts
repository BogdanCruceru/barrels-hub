/** Local update gate only. Never stores request data or changes request semantics. */
export class PwaOperationTracker {
  active = 0;
  // Acknowledged windows hold this fence through controller handoff and navigation.
  held = false;
  private unknownWrite = false;
  private readonly uncertainReceipts = new Set<string>();
  onIdle?: () => void;
  get uncertainWrite() { return this.unknownWrite || this.uncertainReceipts.size > 0; }
  confirm(receipt: string) { this.uncertainReceipts.delete(receipt); }
  async run<T>(method: string, operation: () => Promise<T>, receipt?: string): Promise<T> {
    if (this.held) throw new PwaUpdateBlocked("Actualizare în curs.");
    this.active++;
    try {
      const value = await operation();
      if (receipt) this.confirm(receipt);
      return value;
    }
    catch (error) {
      const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
      if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) &&
          !(typeof status === "number" && [400, 401, 403, 404, 405, 422].includes(status))) {
        if (receipt) this.uncertainReceipts.add(receipt);
        else this.unknownWrite = true;
      }
      throw error;
    } finally {
      if (--this.active === 0) this.onIdle?.();
    }
  }
}
export const pwaOperations = new PwaOperationTracker();
export class PwaUpdateBlocked extends Error {}
export function assertPwaUpdateSafe(doc: Document = document, online = navigator.onLine): void {
  if (!online) throw new PwaUpdateBlocked("Nu ai conexiune. Reconectează-te înainte de actualizare.");
  if (pwaOperations.uncertainWrite) throw new PwaUpdateBlocked("Verifică rezultatul ultimei operațiuni înainte de a închide aplicația pentru actualizare.");
  if (pwaOperations.active) throw new PwaUpdateBlocked("Așteaptă finalizarea operațiunilor, apoi actualizează.");
  for (const [store, prefix] of [[sessionStorage, "barrels:reassignment:"], [localStorage, "barrels:photo-send:"]] as const) {
    for (let i = 0; i < store.length; i++) {
      if (store.key(i)?.startsWith(prefix) || (store===localStorage && store.key(i)?.startsWith("barrels:communication:"))) throw new PwaUpdateBlocked("Se verifică rezultatul unei operațiuni.");
    }
  }
  // Fail closed: even an apparently clean editor may contain controlled defaults,
  // selected files or an async save. Do not attempt to infer React form ownership.
  if (doc.querySelector('[data-pwa-draft="true"], .attachment-uploader, [aria-busy="true"], [contenteditable]:not([contenteditable="false"])') ||
      Array.from(doc.querySelectorAll("form,input,textarea,select")).some(control =>
        !control.closest('[data-pwa-clean-login],[data-pwa-clean-communication="true"]') ||
        (control instanceof HTMLInputElement && !!control.value)))
    throw new PwaUpdateBlocked("Închide formularele după salvare și revino la Acasă pentru actualizare.");
}
