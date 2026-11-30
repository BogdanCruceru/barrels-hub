// Shared by the window and the service worker. The receipt contains only an opaque
// event ID and its expiry. A single IndexedDB transaction elects one local presenter.
export async function claimCommunicationSignal(
  id: string,
  allowed = () => true,
): Promise<"first" | "duplicate" | "unavailable"> {
  try {
    if (!globalThis.indexedDB) return "unavailable";
    return await new Promise((resolve) => {
      const open = indexedDB.open("barrels-communication-signals", 1);
      open.onupgradeneeded = () =>
        open.result.createObjectStore("seen").createIndex("expires", "expires");
      open.onerror = open.onblocked = () => resolve("unavailable");
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("seen", "readwrite"),
          store = tx.objectStore("seen");
        let result: "first" | "duplicate" | "unavailable" = "unavailable";
        const now = Date.now();
        const old = store.index("expires").openCursor(IDBKeyRange.upperBound(now));
        old.onsuccess = () => {
          const entry = old.result;
          if (entry) {
            entry.delete();
            entry.continue();
          }
        };
        const get = store.get(id);
        get.onsuccess = () => {
          if (!allowed()) return;
          if (get.result?.expires > now) result = "duplicate";
          else {
            store.put({ expires: now + 7 * 86400000 }, id);
            result = "first";
          }
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          resolve("unavailable");
        };
      };
    });
  } catch {
    return "unavailable";
  }
}
