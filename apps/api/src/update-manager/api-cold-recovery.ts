import { readFile, lstat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { ApiOperation } from './api-release-journal';
import { COMMERCIAL_API_BEGIN as profile, apiDigest, apiUuid, type ApiBaseline } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { apiConfigurationHash, apiEnvironmentStable, apiOldIdentity, apiWebUnchanged, inspectNativePilotConfiguration,
  readApiRailway, apiRailwayRequest, inspectApiDrain } from './api-railway-observation';

export const COLD_RECOVERY_OPERATION='f63ec923-6ac8-4047-b802-e3a8341ab87b';
const oldDeployment='7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8',oldInstance='577f833c-65c7-4f18-9019-3d8f7a451985';
const target=approvedWebOnlyTarget('commercial')!;
export type ApiColdStopProof=Readonly<{kind:'RAILWAY_COLD_STOP_COMPOSITE_V1';operationId:string;oldDeploymentId:string;oldInstanceId:string;
  firstObservedAt:number;observedAt:number;stopAcknowledgedAt:number;replacementDeploymentId:string|null;
  runningReplicas:0;graceful:false;processExitVerified:false;evidenceHash:string}>;
const proofs=new WeakSet<object>();
export const isTrustedColdStop=(p:unknown):p is ApiColdStopProof=>!!p&&typeof p==='object'&&proofs.has(p);
/** Durable audit shape; this is deliberately NOT oldExited=true or drain COMPLETE. */
export function validColdStopProof(p:unknown,operation:ApiOperation,replacement:ApiBaseline,at:number):p is ApiColdStopProof{
  if(!p||typeof p!=='object')return false;const v=p as ApiColdStopProof;
  return v.kind==='RAILWAY_COLD_STOP_COMPOSITE_V1'&&v.operationId===operation.id&&v.oldDeploymentId===operation.baseline.deploymentId&&
    v.oldInstanceId===operation.baseline.instanceId&&v.replacementDeploymentId===replacement.deploymentId&&
    v.oldDeploymentId!==replacement.deploymentId&&v.oldInstanceId!==replacement.instanceId&&v.runningReplicas===0&&v.graceful===false&&v.processExitVerified===false&&
    apiDigest(v.evidenceHash)&&[v.firstObservedAt,v.observedAt,v.stopAcknowledgedAt,at].every(Number.isSafeInteger)&&
    v.stopAcknowledgedAt>=operation.steps[0]!.recordedAt&&v.firstObservedAt>=v.stopAcknowledgedAt+30000&&
    v.observedAt>=v.firstObservedAt+1000&&v.observedAt-v.firstObservedAt<=30000&&at>=v.observedAt&&at<v.observedAt+30000;
}
const stoppedInstance=(s:string)=>['STOPPED','EXITED','REMOVED'].includes(s);
/** Pure cold-only check. SUCCESS alone, absent instances and arbitrary active entries never qualify. */
export function inspectColdStopSnapshot(data:any,operation:ApiOperation):{replacement:string|null;hash:string}|null{
  const old=data?.old,active=data?.api?.activeDeployments;
  if(operation.id!==COLD_RECOVERY_OPERATION||operation.baseline.deploymentId!==oldDeployment||operation.baseline.instanceId!==oldInstance||
    !apiOldIdentity(old,operation.baseline)||old.deploymentStopped!==true||!['SUCCESS','REMOVED'].includes(old.status)||
    !stoppedInstance(old.instances[0].status)||!apiEnvironmentStable(data)||!apiWebUnchanged(data,operation.baseline)||
    inspectNativePilotConfiguration(data)!==operation.baseline.configurationHash||!Array.isArray(active)||active.length>2)return null;
  let replacement:string|null=null;
  for(const d of active){
    if(d.id===oldDeployment){if(!apiOldIdentity(d,operation.baseline)||d.deploymentStopped!==true||!['SUCCESS','REMOVED'].includes(d.status)||!stoppedInstance(d.instances[0].status))return null;}
    else{
      if(replacement||!apiUuid(d.id)||d.projectId!==target.projectId||d.environmentId!==target.environmentId||d.serviceId!==target.apiServiceId||
        d.meta?.commitHash!==profile.baseline||d.status!=='SUCCESS'||d.deploymentStopped===true||
        d.instances?.length!==1||!apiUuid(d.instances[0].id)||d.instances[0].id===oldInstance||d.instances[0].status!=='RUNNING')return null;
      replacement=d.id;
    }
  }
  return{replacement,hash:apiConfigurationHash({old:{id:old.id,status:old.status,stopped:old.deploymentStopped,instances:old.instances},
    active:active.map((d:any)=>({id:d.id,status:d.status,stopped:d.deploymentStopped,instances:d.instances})),configuration:operation.baseline.configurationHash})};
}

/** Reuses the already executed Stop's protected receipts. No network mutation or journal write. */
async function acknowledgedStop(operation:ApiOperation):Promise<number|null>{
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)return null;
  const base=resolve(process.env.LOCALAPPDATA),root=join(base,'BarrelHub','UpdateManager','CommercialApi-70ec476','Recovery-20261117-e24-cold');
  if(!root.startsWith(base+sep))return null;
  // Do not follow substituted directory junctions or receipt symlinks.
  for(const dir of ['BarrelHub','BarrelHub/UpdateManager','BarrelHub/UpdateManager/CommercialApi-70ec476',
    'BarrelHub/UpdateManager/CommercialApi-70ec476/Recovery-20261117-e24-cold']){
    const s=await lstat(join(base,dir));if(!s.isDirectory()||s.isSymbolicLink())return null;
  }
  const read=async(name:string)=>{const f=join(root,name),s=await lstat(f);if(!s.isFile()||s.isSymbolicLink()||s.size>8192)throw Error('COLD_RECEIPT_UNVERIFIED');return JSON.parse(await readFile(f,'utf8'))};
  const claim=await read('STOP-CLAIM.json'),ack=await read('STOP-RESPONSE.json');
  const when=Date.parse(ack.at);
  return claim.action==='INTENTIONAL_COLD_BASELINE_STOP'&&claim.originalOperation===operation.id&&claim.originalSignalReused===false&&
    claim.query==='deploymentStop'&&claim.old?.id===oldDeployment&&claim.old?.replica===oldInstance&&claim.old?.sha===profile.baseline&&
    ack.outcome==='ACKNOWLEDGED'&&ack.calls===1&&ack.oldDeployment===oldDeployment&&Number.isSafeInteger(when)&&
    when>=Date.parse(claim.at)&&when>=operation.steps[0]!.recordedAt&&when+30000<=Date.now()?when:null;
}

/** Two fresh authenticated complete-instance observations, acknowledged intent and tagged log checks. */
export async function collectCommercialColdStop(credentials:()=>Promise<string>,operation:ApiOperation):Promise<ApiColdStopProof|null>{
  try{
    if(operation.id!==COLD_RECOVERY_OPERATION||operation.status!=='STOPPED'||operation.steps.length!==1||
      operation.steps[0]?.kind!=='SIGNAL'||operation.steps[0].outcome!=='UNKNOWN')return null;
    const stopAcknowledgedAt=await acknowledgedStop(operation);if(stopAcknowledgedAt===null)return null;
    const firstObservedAt=Date.now(),firstData=await readApiRailway(credentials,oldDeployment),first=inspectColdStopSnapshot(firstData,operation);
    if(!first)return null;await new Promise<void>(done=>setTimeout(done,1000));
    const data=await readApiRailway(credentials,oldDeployment),second=inspectColdStopSnapshot(data,operation);
    if(!second||first.hash!==second.hash||first.replacement!==second.replacement)return null;
    const logs=await apiRailwayRequest(credentials,`query ColdRecoveryHistory($id:String!,$start:DateTime!,$end:DateTime!){deploymentLogs(deploymentId:$id,startDate:$start,endDate:$end,limit:500){timestamp message attributes{key value} tags{projectId environmentId serviceId deploymentId deploymentInstanceId}}}`,
      {id:oldDeployment,start:new Date(operation.steps[0].recordedAt).toISOString(),end:new Date().toISOString()});
    const history=inspectApiDrain(logs.deploymentLogs,operation,data.old);
    if(history.contradictions||history.relaunch||Date.now()-firstObservedAt>30000)return null;
    const proof:ApiColdStopProof=Object.freeze({kind:'RAILWAY_COLD_STOP_COMPOSITE_V1',operationId:operation.id,oldDeploymentId:oldDeployment,
      oldInstanceId:oldInstance,firstObservedAt,observedAt:Date.now(),stopAcknowledgedAt,replacementDeploymentId:second.replacement,
      runningReplicas:0,graceful:false,processExitVerified:false,evidenceHash:apiConfigurationHash({first:first.hash,second:second.hash,stopAcknowledgedAt,history})});
    proofs.add(proof);return proof;
  }catch{return null;}
}

/** Only cold-recovery preflight may ignore this exact, revalidated stopped reference. */
export function projectColdRecoveryData(data:any,operation:ApiOperation,proof:ApiColdStopProof):any|null{
  if(!isTrustedColdStop(proof)||proof.operationId!==operation.id||proof.observedAt+30000<=Date.now())return null;
  let view=data;
  if(data?.old?.id!==oldDeployment){
    if(data?.old?.id!==proof.replacementDeploymentId||!apiEnvironmentStable(data)||!apiWebUnchanged(data,operation.baseline)||!Array.isArray(data.api?.activeDeployments))return null;
    const retained=data.api.activeDeployments.find((d:any)=>d.id===oldDeployment);
    if(retained)view={...data,old:retained};
    else return data.api.activeDeployments.length===1&&data.api.activeDeployments[0].id===proof.replacementDeploymentId?data:null;
  }
  const check=inspectColdStopSnapshot(view,operation);if(!check||!check.replacement||check.replacement!==proof.replacementDeploymentId)return null;
  return{...data,api:{...data.api,activeDeployments:data.api.activeDeployments.filter((d:any)=>d.id!==oldDeployment)}};
}
