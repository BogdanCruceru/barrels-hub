// Single-tab mounted-UI adapter only. Real IDB/cross-tab proof lives in the browser suite.
import type { RecoveryContext, RecoveryOperation } from "./reassignment-recovery-store";
const event="barrels:mounted-recovery";
const key=(c:RecoveryContext,id:string)=>`barrels:reassignment:${c.actorId}:${id}`;
const emit=()=>window.dispatchEvent(new Event(event));
export async function importLegacyRecovery():Promise<void> {}
export async function listRecovery(c:RecoveryContext):Promise<RecoveryOperation[]> {
  const values:RecoveryOperation[]=[];
  for(let i=0;i<sessionStorage.length;i++) {
    const k=sessionStorage.key(i)!;if(!k.startsWith(`barrels:reassignment:${c.actorId}:`))continue;
    const value=JSON.parse(sessionStorage.getItem(k)!);
    values.push({...value,taskId:k.split(":").at(-1)!,state:value.state??"UNKNOWN",context:JSON.stringify([c.instance,c.actorId]),instance:c.instance,createdAt:0,released:false});
  }
  return values;
}
export async function reserveRecovery(c:RecoveryContext,taskId:string,input:{operationId:string;assigneeId:string;dueAt:string}):Promise<RecoveryOperation> {
  if(sessionStorage.getItem(key(c,taskId)))throw new Error("Reserved");
  sessionStorage.setItem(key(c,taskId),JSON.stringify(input));emit();
  return (await listRecovery(c)).find(op=>op.taskId===taskId)!;
}
export async function terminalRecovery(c:RecoveryContext,op:RecoveryOperation,state:"COMPLETED"|"ABORTED"):Promise<void> {
  const k=key(c,op.taskId),current=JSON.parse(sessionStorage.getItem(k)??"null");
  if(current?.operationId!==op.operationId)throw new Error("Changed identity");
  sessionStorage.setItem(k,JSON.stringify({...current,state}));emit();
}
export async function releaseRecovery(c:RecoveryContext,op:RecoveryOperation):Promise<void> {
  const k=key(c,op.taskId),current=JSON.parse(sessionStorage.getItem(k)??"null");
  if(current?.operationId===op.operationId&&current.state)sessionStorage.removeItem(k);
  emit();
}
export function watchRecovery(listener:()=>void):()=>void {window.addEventListener(event,listener);return()=>window.removeEventListener(event,listener);}
