/** Durable, origin-local intent fencing. Never persist credentials or Task text. */
export interface RecoveryContext { instance: string; actorId: string }
export interface RecoveryOperation {
  operationId: string; taskId: string; assigneeId: string; dueAt: string;
  state: "UNKNOWN" | "COMPLETED" | "ABORTED";
  context: string; instance: string; createdAt: number; released: boolean;
  terminalAt?: number;
}
export const recoveryChanged = "barrels:reassignment-recovery-changed";
const dbName = "barrels-reassignment-recovery-v1";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const contextKey = (c: RecoveryContext) => JSON.stringify([c.instance, c.actorId]);
const reservationKey = (instance: string, taskId: string) => JSON.stringify([instance, taskId]);
const operationKey = (context: string, operationId: string) => JSON.stringify([context, operationId]);
// Technical activation gate only: a closed/crashed tab must not freeze the
// browser forever. Expiry never releases an operation/Task reservation. Updates
// must remain activation-only; this lease cannot authorize a forced reload.
async function updatePending(store: IDBObjectStore): Promise<boolean> {
  const gate=await read<{owner:string;expiresAt:number}|undefined>(store.get("update"));
  return Boolean(gate && gate.expiresAt>Date.now());
}
let channel: BroadcastChannel | undefined;
function changed(): void {
  window.dispatchEvent(new Event(recoveryChanged));
  try {
    channel ??= new BroadcastChannel(dbName);
    channel.postMessage("changed");
  } catch { /* Messages are hints only. Transactions enforce every fence. */ }
}
export function watchRecovery(listener: () => void): () => void {
  window.addEventListener(recoveryChanged, listener);
  let peer: BroadcastChannel | undefined;
  try { peer = new BroadcastChannel(dbName); peer.onmessage = listener; } catch { /* Resume/focus also rescan. */ }
  return () => { window.removeEventListener(recoveryChanged, listener); peer?.close(); };
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked=false;
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("operations");
      db.createObjectStore("reservations");
      db.createObjectStore("control");
    };
    request.onerror = () => reject(new Error("Recovery storage unavailable"));
    request.onblocked = () => { blocked=true;reject(new Error("Recovery storage blocked")); };
    request.onsuccess = () => { if(blocked){request.result.close();return;}request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  });
}
function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
async function transaction<T>(work: (tx: IDBTransaction) => Promise<T>, write = false): Promise<T> {
  const db = await open();
  try {
    const tx = write
      ? db.transaction(["operations", "reservations", "control"], "readwrite", {durability:"strict"})
      : db.transaction(["operations", "reservations", "control"], "readonly");
    const done = new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(new Error("Recovery transaction failed")); tx.onerror = () => {}; });
    // Attach rejection before awaiting work, including quota/abort paths.
    void done.catch(() => {});
    let value: T;
    try { value = await work(tx); } catch (error) { try { tx.abort(); } catch {} await done.catch(() => {}); throw error; }
    await done;
    if (write) changed();
    return value;
  } finally { db.close(); }
}
function validate(c: RecoveryContext, taskId: string, input: {operationId:string;assigneeId:string;dueAt:string}): void {
  if (!c.instance || !uuid.test(c.actorId) || !uuid.test(taskId) || !uuid.test(input.operationId) || !uuid.test(input.assigneeId) || !Number.isFinite(Date.parse(input.dueAt)))
    throw new Error("Invalid recovery identity");
}
export async function listRecovery(c: RecoveryContext): Promise<RecoveryOperation[]> {
  return transaction(async tx => (await read<RecoveryOperation[]>(tx.objectStore("operations").getAll()))
    .filter(op => op.context === contextKey(c) && !op.released));
}
export async function reserveRecovery(c: RecoveryContext, taskId: string, input: {operationId:string;assigneeId:string;dueAt:string}): Promise<RecoveryOperation> {
  validate(c, taskId, input);
  return transaction(async tx => {
    if (await updatePending(tx.objectStore("control"))) throw new Error("Update in progress");
    const reservations = tx.objectStore("reservations"), key = reservationKey(c.instance, taskId);
    if (await read(reservations.get(key))) throw new Error("Task has pending recovery");
    const op: RecoveryOperation = { operationId:input.operationId,assigneeId:input.assigneeId,dueAt:input.dueAt,
      taskId, context:contextKey(c), instance:c.instance, state:"UNKNOWN", createdAt:Date.now(), released:false };
    const operations = tx.objectStore("operations");
    if (await read(operations.get(operationKey(op.context, op.operationId)))) throw new Error("Operation ID reused");
    await read(operations.add(op, operationKey(op.context, op.operationId)));
    await read(reservations.add(true, key));
    return op;
  }, true);
}
export async function terminalRecovery(c: RecoveryContext, op: RecoveryOperation, state: "COMPLETED" | "ABORTED"): Promise<void> {
  await transaction(async tx => {
    const store = tx.objectStore("operations"), key = operationKey(contextKey(c), op.operationId);
    const current = await read<RecoveryOperation | undefined>(store.get(key));
    if (!current || current.released || current.taskId !== op.taskId || current.assigneeId !== op.assigneeId || current.dueAt !== op.dueAt)
      throw new Error("Recovery identity changed");
    if (current.state !== "UNKNOWN" && current.state !== state) throw new Error("Conflicting terminal receipt");
    await read(store.put({...current, state, terminalAt:current.terminalAt ?? Date.now()}, key));
  }, true);
}
export async function releaseRecovery(c: RecoveryContext, op: RecoveryOperation): Promise<void> {
  await transaction(async tx => {
    const store = tx.objectStore("operations"), key = operationKey(contextKey(c), op.operationId);
    const current = await read<RecoveryOperation | undefined>(store.get(key));
    if (!current || current.released || current.state === "UNKNOWN") return;
    if(current.taskId!==op.taskId || current.assigneeId!==op.assigneeId || current.dueAt!==op.dueAt) throw new Error("Recovery identity changed");
    await read(store.put({...current, released:true}, key));
    const others = (await read<RecoveryOperation[]>(store.getAll())).some(candidate => candidate.instance === c.instance && candidate.taskId === op.taskId && !candidate.released);
    if (!others) await read(tx.objectStore("reservations").delete(reservationKey(c.instance, op.taskId)));
    // Bound automatic cleanup: only released terminal records older than 30 days,
    // at most 100 per successful canonical refresh. UNKNOWN is never removed.
    let removed = 0;
    for (const old of await read<RecoveryOperation[]>(store.getAll())) {
      if (removed < 100 && old.released && old.state !== "UNKNOWN" && old.terminalAt && old.terminalAt < Date.now() - 30*86400000) {
        await read(store.delete(operationKey(old.context, old.operationId))); removed++;
      }
    }
  }, true);
}
export async function importLegacyRecovery(c: RecoveryContext, storage: Storage = sessionStorage): Promise<void> {
  const prefix = `barrels:reassignment:${c.actorId}:`;
  const entries: Array<{key:string;text:string;op:RecoveryOperation}> = [];
  for (let i=0; i<storage.length; i++) {
    const key=storage.key(i); if (!key?.startsWith(prefix)) continue;
    const text=storage.getItem(key); if (!text) continue;
    const input=JSON.parse(text), taskId=key.slice(prefix.length);
    validate(c,taskId,input);
    if(input.state !== undefined && !["COMPLETED","ABORTED"].includes(input.state)) throw new Error("Invalid legacy recovery");
    entries.push({key,text,op:{operationId:input.operationId,assigneeId:input.assigneeId,dueAt:input.dueAt,taskId,
      context:contextKey(c),instance:c.instance,state:input.state??"UNKNOWN",createdAt:Date.now(),released:false}});
  }
  if (!entries.length) return;
  await transaction(async tx => {
    for (const {op} of entries) {
      const store=tx.objectStore("operations"), key=operationKey(op.context,op.operationId);
      const prior=await read<RecoveryOperation|undefined>(store.get(key));
      if (prior && (prior.taskId!==op.taskId || prior.assigneeId!==op.assigneeId || prior.dueAt!==op.dueAt)) throw new Error("Legacy identity conflict; original retained");
      if (!prior) await read(store.add(op,key));
      // Different UUIDs for one Task are all retained and fence new intentions.
      if (!prior?.released) await read(tx.objectStore("reservations").put(true,reservationKey(c.instance,op.taskId)));
    }
  },true);
  // Delete only a byte-identical legacy copy after the shared transaction commits.
  for (const entry of entries) if (storage.getItem(entry.key)===entry.text) storage.removeItem(entry.key);
}
export async function withSafePwaUpdate(update: () => Promise<void>): Promise<void> {
  // A legacy record in this tab must be imported/reconciled before update.
  for(let i=0;i<sessionStorage.length;i++) if(sessionStorage.key(i)?.startsWith("barrels:reassignment:")) throw new Error("Pending legacy recovery");
  const owner=crypto.randomUUID();
  await transaction(async tx => {
    if ((await read<RecoveryOperation[]>(tx.objectStore("operations").getAll())).some(op=>!op.released) || await updatePending(tx.objectStore("control"))) throw new Error("Pending recovery");
    await read(tx.objectStore("control").put({owner,expiresAt:Date.now()+60_000},"update"));
  },true);
  try { await update(); } finally {
    await transaction(async tx => { const store=tx.objectStore("control"); if((await read<{owner:string}|undefined>(store.get("update")))?.owner===owner) await read(store.delete("update")); },true);
  }
}

/** One non-sensitive receipt per executed Web build, shared atomically by all tabs. */
export async function recordRunningBuild(build: string, resumed: boolean): Promise<boolean> {
  return transaction(async tx => {
    const store = tx.objectStore("control");
    const previous = await read<string | undefined>(store.get("running-build"));
    const seen = await read<boolean | undefined>(store.get("seen-build:" + build));
    await read(store.put(build, "running-build"));
    await read(store.put(true, "seen-build:" + build));
    return !seen && (resumed || (previous !== undefined && previous !== build));
  }, true);
}
