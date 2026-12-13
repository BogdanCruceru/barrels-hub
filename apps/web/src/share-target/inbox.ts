const database = "barrels-share-target";
const imports = "imports";
const session = "session";
const current = "current";
const expiry = 15 * 60_000;
const limit = 4;

export interface ShareOwner {
  userId: string | null;
  epoch: string;
}

export interface SharedBatch {
  id: string;
  owner: ShareOwner;
  expiresAt: number;
  files: File[];
  rejected: number;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  run: (owner: IDBObjectStore, batches: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const opening = indexedDB.open(database, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore(session);
    opening.result.createObjectStore(imports, { keyPath: "id" }).createIndex("expiresAt", "expiresAt");
  };
  const db = await result(opening);
  try {
    const tx = db.transaction([session, imports], mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const [value] = await Promise.all([run(tx.objectStore(session), tx.objectStore(imports)), done]);
    return value;
  } finally {
    db.close();
  }
}

function prune(batches: IDBObjectStore) {
  return result(batches.index("expiresAt").getAllKeys(IDBKeyRange.upperBound(Date.now())))
    .then(keys => Promise.all(keys.map(key => result(batches.delete(key)))));
}

export function readShareOwner(): Promise<ShareOwner | undefined> {
  return transact("readonly", owner => result(owner.get(current)));
}

// An explicit sign-in rotates the epoch. A restore may only reconcile the
// owner it observed before verification, so a stale tab cannot undo a switch.
export function updateShareOwner(userId: string | null, expected?: ShareOwner | null) {
  return transact("readwrite", async (owner, batches) => {
    const prior: ShareOwner | undefined = await result(owner.get(current));
    if (expected !== undefined && prior?.epoch !== expected?.epoch) return { changed: false };
    if (expected !== undefined && prior?.userId === userId) {
      await prune(batches);
      return { changed: false, owner: prior };
    }
    if (!prior && userId === null) return { changed: false };
    await result(batches.clear());
    const next = { userId, epoch: crypto.randomUUID() } satisfies ShareOwner;
    await result(owner.put(next, current));
    return { changed: true, owner: next };
  });
}

export function storeSharedBatch(ownerAtReceipt: ShareOwner, files: File[], rejected: number) {
  return transact("readwrite", async (owner, batches) => {
    const active: ShareOwner | undefined = await result(owner.get(current));
    if (!active?.userId || active.epoch !== ownerAtReceipt.epoch) return { error: "session" } as const;
    await prune(batches);
    if (await result(batches.count()) >= limit) return { error: "busy" } as const;
    const id = crypto.randomUUID();
    await result(batches.add({ id, owner: active, files, rejected, expiresAt: Date.now() + expiry } satisfies SharedBatch));
    return { id };
  });
}

export function accessSharedBatch(id: string, userId: string, consume = false) {
  return transact("readwrite", async (owner, batches) => {
    const active: ShareOwner | undefined = await result(owner.get(current));
    if (active?.userId !== userId) return undefined;
    await prune(batches);
    const batch: SharedBatch | undefined = await result(batches.get(id));
    if (batch?.owner.epoch !== active.epoch) return undefined;
    if (consume) await result(batches.delete(id));
    return batch;
  });
}
