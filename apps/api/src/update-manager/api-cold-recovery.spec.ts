import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({data:null as any,reads:0,ack:true,receiptLink:false,logs:[] as any[],change:false}));
vi.mock('node:fs/promises',()=>({lstat:async(p:string)=>({isDirectory:()=>!p.endsWith('.json'),isFile:()=>p.endsWith('.json'),isSymbolicLink:()=>f.receiptLink,size:100}),
  readFile:async(p:string)=>JSON.stringify(p.endsWith('STOP-CLAIM.json')?{at:new Date(Date.now()-600000).toISOString(),action:'INTENTIONAL_COLD_BASELINE_STOP',originalOperation:'f63ec923-6ac8-4047-b802-e3a8341ab87b',originalSignalReused:false,query:'deploymentStop',old:{id:'7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8',replica:'577f833c-65c7-4f18-9019-3d8f7a451985',sha:'e24a1e8c81245eeaf079917c59baa5cb4422b29b'}}:
    {at:new Date(Date.now()-600000).toISOString(),outcome:f.ack?'ACKNOWLEDGED':'UNKNOWN',calls:1,oldDeployment:'7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8'})}));
vi.mock('./api-railway-observation',async original=>({...await original<typeof import('./api-railway-observation')>(),
  inspectNativePilotConfiguration:(d:any)=>d.configurationValid?'a'.repeat(64):null,apiEnvironmentStable:(d:any)=>d.stable===true,
  readApiRailway:async()=>{f.reads++;const d=structuredClone(f.data);if(f.change&&f.reads>1)d.old.instances[0].status='RUNNING';return d},
  apiRailwayRequest:async()=>({deploymentLogs:f.logs})}));
import {inspectColdStopSnapshot,collectCommercialColdStop,isTrustedColdStop,projectColdRecoveryData,validColdStopProof} from './api-cold-recovery';
import {inspectApiDrain} from './api-railway-observation';
import {COMMERCIAL_API_BEGIN as p,type ApiBaseline} from './api-release-profile';
import {approvedWebOnlyTarget} from './approved-read-only-targets';
const t=approvedWebOnlyTarget('commercial')!,oid='7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8',iid='577f833c-65c7-4f18-9019-3d8f7a451985';
function fixture(){
 const now=Date.now(),old={id:oid,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,status:'SUCCESS',deploymentStopped:true,
   meta:{commitHash:p.baseline},instances:[{id:iid,status:'STOPPED'}]};
 const op:any={id:'f63ec923-6ac8-4047-b802-e3a8341ab87b',status:'STOPPED',baseline:{deploymentId:oid,instanceId:iid,configurationHash:'a'.repeat(64),webDeploymentId:'33333333-3333-4333-8333-333333333333'},steps:[{kind:'SIGNAL',outcome:'UNKNOWN',recordedAt:now-1200000}]};
 const data:any={old,api:{activeDeployments:[structuredClone(old)]},web:{activeDeployments:[{id:op.baseline.webDeploymentId,status:'SUCCESS',meta:{commitHash:p.web}}]},configurationValid:true,stable:true};
 return{op,data};
}
beforeEach(()=>{vi.useFakeTimers();vi.stubEnv('LOCALAPPDATA','C:\\SyntheticLocal');f.data=fixture().data;f.reads=0;f.ack=true;f.receiptLink=f.change=false;f.logs=[]});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
async function collect(op=fixture().op){const promise=collectCommercialColdStop(async()=>{throw Error('NO_REAL_CREDENTIAL')},op);await vi.advanceTimersByTimeAsync(1100);return promise}
describe('Cold stop only — synthetic receipts/provider; no mutation or real SQLite',()=>{
 it.each(['STOPPED','EXITED','REMOVED'])('accepts bounded %s evidence without renaming it to EXITED or COMPLETE',async status=>{
   const h=fixture();h.data.old.instances[0].status=status;h.data.api.activeDeployments[0]=structuredClone(h.data.old);if(status==='REMOVED')h.data.old.status=h.data.api.activeDeployments[0].status='REMOVED';f.data=h.data;
   expect(inspectColdStopSnapshot(h.data,h.op)).not.toBeNull();const proof=await collect(h.op);expect(proof).toMatchObject({kind:'RAILWAY_COLD_STOP_COMPOSITE_V1',runningReplicas:0,graceful:false,processExitVerified:false,replacementDeploymentId:null});
   expect(isTrustedColdStop(proof)).toBe(true);expect(isTrustedColdStop(JSON.parse(JSON.stringify(proof)))).toBe(false);expect(f.reads).toBe(2);
   expect(inspectApiDrain([],h.op,h.data.old)).toMatchObject({status:'UNVERIFIED'});
 });
 it.each(['RUNNING','RESTARTING','INITIALIZING','CREATED','CRASHED','REMOVING','UNKNOWN'])('rejects replica %s despite a stopped flag',status=>{
   const h=fixture();h.data.old.instances[0].status=status;expect(inspectColdStopSnapshot(h.data,h.op)).toBeNull();
 });
 it.each(['flag','missing','extra_replica','foreign_id','foreign_sha','queue','config','web','active_running','wrong_operation'])('fails closed on %s',issue=>{
   const h=fixture();if(issue==='flag')h.data.old.deploymentStopped=false;if(issue==='missing')h.data.old.instances=[];
   if(issue==='extra_replica')h.data.old.instances.push({id:'55555555-5555-4555-8555-555555555555',status:'STOPPED'});
   if(issue==='foreign_id')h.data.old.projectId='55555555-5555-4555-8555-555555555555';if(issue==='foreign_sha')h.data.old.meta.commitHash=p.candidate;
   if(issue==='queue')h.data.stable=false;if(issue==='config')h.data.configurationValid=false;if(issue==='web')h.data.web.activeDeployments[0]!.meta.commitHash=p.baseline;
   if(issue==='active_running')h.data.api.activeDeployments[0]!.instances[0]!.status='RUNNING';if(issue==='wrong_operation')h.op.id='55555555-5555-4555-8555-555555555555';
   expect(inspectColdStopSnapshot(h.data,h.op)).toBeNull();
 });
 it.each(['unknown_ack','linked_receipt','relaunch','downstream'])('does not seal %s as safe recovery',async issue=>{
   const h=fixture();if(issue==='unknown_ack')f.ack=false;if(issue==='linked_receipt')f.receiptLink=true;if(issue==='relaunch')f.change=true;
   if(issue==='downstream')h.op.steps.push({kind:'REMOVE',outcome:'UNKNOWN'});expect(await collect(h.op)).toBeNull();
 });
 it('allows only the bound e24 replacement and retains every other active-entry check',async()=>{
   const h=fixture(),replacement:any={id:'44444444-4444-4444-8444-444444444444',projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,status:'SUCCESS',deploymentStopped:false,meta:{commitHash:p.baseline},instances:[{id:'55555555-5555-4555-8555-555555555555',status:'RUNNING'}]};
   h.data.api.activeDeployments.push(replacement);f.data=h.data;const proof=(await collect(h.op))!;expect(proof.replacementDeploymentId).toBe(replacement.id);
   const projected=projectColdRecoveryData(h.data,h.op,proof);expect(projected.api.activeDeployments).toEqual([replacement]);expect(h.data.api.activeDeployments).toHaveLength(2);
   const baseline={deploymentId:replacement.id,instanceId:replacement.instances[0].id} as ApiBaseline;
   expect(validColdStopProof(proof,h.op,baseline,Date.now())).toBe(true);expect(validColdStopProof({...proof,processExitVerified:true},h.op,baseline,Date.now())).toBe(false);
   expect(validColdStopProof(proof,h.op,baseline,Date.now()+31000)).toBe(false);
   h.data.api.activeDeployments.push({...replacement,id:'66666666-6666-4666-8666-666666666666'});expect(projectColdRecoveryData(h.data,h.op,proof)).toBeNull();
   h.data.api.activeDeployments.pop();replacement.meta.commitHash=p.candidate;expect(inspectColdStopSnapshot(h.data,h.op)).toBeNull();
 });
 it('never accepts SUCCESS without the acknowledged compound proof or projects a forged proof',()=>{
   const h=fixture();h.data.old.deploymentStopped=false;expect(inspectColdStopSnapshot(h.data,h.op)).toBeNull();
   expect(projectColdRecoveryData(h.data,h.op,{} as any)).toBeNull();
 });
 it.each(['error','restart','truncated'])('blocks contradictory %s history without any mutation',async kind=>{
   const h=fixture(),row={timestamp:new Date(h.op.steps[0].recordedAt+1000).toISOString(),message:kind==='restart'?'Starting Nest application':JSON.stringify({level:'error'}),attributes:[],
     tags:{projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,deploymentId:oid,deploymentInstanceId:iid}};
   f.logs=kind==='truncated'?Array(500).fill(row):[row];expect(await collect(h.op)).toBeNull();
 });
});
