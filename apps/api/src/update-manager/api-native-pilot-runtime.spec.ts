import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const f=vi.hoisted(()=>({source:null as any,ready:null as any,recovery:null as any,database:null as any,data:null as any,
  cfg:true,stable:true,auth:true,logs:true,dbTrusted:true,sourceTrusted:true,readHook:null as null|(()=>void),
  drain:'WAIT',remove:'OK',dispatch:'OK',mutations:[] as string[],databaseReads:0,candidateSnapshotDrift:false,candidateManifestDrift:false}));
vi.mock('./github-candidate',()=>({collectVerifiedApiSource:async()=>f.source,isTrustedApiSource:(v:any)=>f.sourceTrusted&&v===f.source}));
vi.mock('./api-recovery-profile',()=>({collectApiRecovery:async()=>f.recovery}));
vi.mock('./api-commercial-inspection',()=>({inspectCommercialDatabase:async()=>{f.databaseReads++;return f.database},isApiDatabaseInspection:(v:any)=>f.dbTrusted&&v===f.database}));
vi.mock('./https-health-collector',()=>({collectCommercialApiReadiness:async()=>f.ready,isTrustedApiReadiness:(v:any)=>v===f.ready,
  collectAuthenticatedWebSmoke:async()=>({status:f.auth?'AUTHENTICATED_SMOKE_OK':'UNKNOWN'}),isTrustedAuthenticatedWebSmoke:()=>true}));
vi.mock('./api-railway-observation',()=>({
  readApiRailway:async(_credentials:any,id?:string)=>{
    f.readHook?.();
    if(id==='77777777-7777-4777-8777-777777777777')return {...f.data,old:f.data.api.activeDeployments[0],snapshot:{variables:f.candidateSnapshotDrift?{CHANGED:'synthetic'}:f.data.snapshot.variables,variablesRedacted:false}};
    return f.data;
  },inspectNativePilotConfiguration:()=>f.cfg?'a'.repeat(64):null,
  apiOperatorEnvironment:()=>({hash:'b'.repeat(64),keys:['SYNTHETIC_CONFIG']}),
  apiConfigurationHash:(v:any)=>JSON.stringify(v),apiEnvironmentStable:()=>f.stable,
  apiOldIdentity:(old:any,baseline:any)=>old?.id===baseline.deploymentId&&old.instances?.length===1&&old.instances[0].id===baseline.instanceId,
  apiWebUnchanged:()=>true,
  readApiDrain:async(_credentials:any,op:any)=>{
    const complete=f.drain==='COMPLETE';
    if(complete){f.data.old.instances[0].status='EXITED';f.data.old.deploymentStopped=true}
    return{operationId:op.id,status:complete?'COMPLETE':'UNVERIFIED',pending:complete?0:1,unresolved:0,oldInstance:op.baseline.instanceId,
      processExit:complete?'EXITED':'UNVERIFIED',relaunch:f.drain==='RELAUNCH',contradictions:f.drain==='CONTRADICTION',signalMarkers:complete?1:0,
      appCloseEvidence:'COMPOSITE_ONLY',numericExitCodeVerified:false};
  },readApiStartupLogs:async()=>f.logs,
  apiRailwayRequest:async(_credentials:any,query:string)=>{
    if(query.includes('ApiRemove')){
      f.mutations.push('REMOVE');f.data.old.status='REMOVED';f.data.api.activeDeployments=[];
      if(f.remove==='RELAUNCH')f.drain='RELAUNCH';
      if(f.remove==='UNKNOWN')throw Error('uncertain');return{deploymentRemove:true};
    }
    f.mutations.push('DISPATCH');
    const old=f.data.old.meta.serviceManifest;
    const manifest={...old,deploy:{...old.deploy,startCommand:'node apps/api/dist/main.js',healthcheckPath:'/api/v1/health/ready',healthcheckTimeout:300,drainingSeconds:60,overlapSeconds:0}};
    if(f.candidateManifestDrift)manifest.deploy.startCommand='other';
    f.data.api.activeDeployments=[{id:'77777777-7777-4777-8777-777777777777',status:'SUCCESS',meta:{commitHash:'70ec476ccbc87f20f92b3692dec3d8181b0bf664',serviceManifest:manifest},
      instances:[{id:'88888888-8888-4888-8888-888888888888',status:'RUNNING'}]}];
    if(f.dispatch==='UNKNOWN')throw Error('uncertain');return{serviceInstanceDeployV2:'77777777-7777-4777-8777-777777777777'};
  },
}));
import { createNativeCommercialPilotRuntime } from './api-maintenance-runtime';
import { ApiExecutionCoordinator } from './api-execution-coordinator';
import { DevtestApprovalStore,readDevtestPendingOperations } from './devtest-approval-store';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { ApiReleaseController } from './api-release-controller';
import { readApiReleaseOperations } from './api-release-journal';
const roots:string[]=[],stores:DevtestApprovalStore[]=[];
beforeEach(()=>{
  f.source={observedAt:Date.now(),compatibilityHash:'c'.repeat(64)};f.ready={observedAt:Date.now(),direct:true,proxy:true};
  f.recovery={hash:'d'.repeat(64),summary:{checkpointAt:'synthetic'},expiresAt:Date.now()+90*60000};
  f.database={observedAt:Date.now(),tls:true,schema:true,readOnly:true,uncertainWork:0,outboxWork:0,storageObjects:0,activeTransactions:0,preparedTransactions:0};
  const old={id:'11111111-1111-4111-8111-111111111111',status:'SUCCESS',canRollback:true,canRedeploy:true,deploymentStopped:false,
    meta:{commitHash:p.baseline,serviceManifest:{build:{builder:'RAILPACK'},deploy:{startCommand:'pnpm --filter @barrels/api start',healthcheckPath:null,healthcheckTimeout:null,drainingSeconds:null,overlapSeconds:null}}},
    instances:[{id:'22222222-2222-4222-8222-222222222222',status:'RUNNING'}]};
  f.data={old,api:{activeDeployments:[old]},web:{activeDeployments:[{id:'33333333-3333-4333-8333-333333333333',meta:{commitHash:p.web}}]},
    snapshot:{variables:{SYNTHETIC_CONFIG:'private-fixture'},variablesRedacted:false},variables:{SYNTHETIC_CONFIG:'private-fixture'}};
  f.cfg=f.stable=f.auth=f.logs=f.dbTrusted=f.sourceTrusted=true;f.readHook=null;f.drain='WAIT';f.remove=f.dispatch='OK';f.mutations=[];f.databaseReads=0;
  f.candidateSnapshotDrift=f.candidateManifestDrift=false;
});
afterEach(()=>{vi.useRealTimers();for(const s of stores.splice(0))s.close();for(const root of roots.splice(0)){
  if(!resolve(root).startsWith(resolve(tmpdir())+sep+'um-api-pilot-'))throw Error('cleanup target');rmSync(root,{recursive:true,force:true});}});
function setup(enabled=true){
  const root=mkdtempSync(join(tmpdir(),'um-api-pilot-'));roots.push(root);
  const file=join(root,'temporary.sqlite'),store=new DevtestApprovalStore(file,{newVersion:5});stores.push(store);store.apiOnly().enable('ENABLE_API_JOURNAL_V1');
  const runtime=createNativeCommercialPilotRuntime({credentials:async()=> 'synthetic-project-token',appSession:async()=>({token:'synthetic-session',userId:'synthetic'}),executionEnabled:enabled});
  return{file,store,runtime,coordinator:new ApiExecutionCoordinator(store.apiOnly(),runtime)};
}
async function approve(h:ReturnType<typeof setup>){
  const review:any=await h.coordinator.prepare(()=>true);expect(review).toMatchObject({state:'REVIEW_REQUIRED',assisted:true});
  expect(review.checks.ssh).toBe('UNKNOWN');expect(review.checks.operator).toBe('PASS');
  return h.coordinator.confirm(review.challenge,'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED',()=>true);
}
async function begin(h:ReturnType<typeof setup>){
  const op=await approve(h),work=h.coordinator.execute(op.id,()=>true,Date.now()+15*60000);
  await vi.waitFor(()=>expect(h.runtime.operatorStep?.(op.id)).not.toBeNull());return{op,work};
}
describe('Commercial native pilot — provider/SQL mocked, same temporary durable journal',()=>{
  it('provides a full ten-minute assisted command independently of the two-minute start authorization',async()=>{
    vi.useFakeTimers();const h=setup(),{op,work}=await begin(h),packet=h.runtime.operatorStep!(op.id)!;
    expect(packet.expiresAt-Date.now()).toBeGreaterThan(590000);
    expect(packet.expiresAt-packet.issuedAt).toBe(600000);
    expect(packet.expiresAt).toBeGreaterThan(op.startBy);
    await vi.advanceTimersByTimeAsync(9*60000);
    expect(h.runtime.operatorStep!(op.id)).not.toBeNull();expect(f.mutations).toEqual([]);
    await vi.advanceTimersByTimeAsync(61000);
    expect((await work).state).toBe('RECONCILIATION_REQUIRED');expect(f.mutations).toEqual([]);
  });
  it.each([undefined,0,11*60000])('blocks an insufficient session budget %s before creating a release attempt',async remaining=>{
    const h=setup(),context={owner:{},valid:()=>true,expiresAt:remaining===undefined?undefined:Date.now()+remaining};
    const controller=new ApiReleaseController({runtime:h.runtime,store:()=>h.store,read:()=>readApiReleaseOperations(h.file)});
    expect((await controller.handle('/api-release/prepare','GET',{},context)).body).toMatchObject({state:'BLOCKED',reason:'API_ASSISTED_SESSION_TOO_SHORT'});
    expect(h.store.apiOnly().list()).toEqual([]);expect(f.mutations).toEqual([]);
  });
  it('checks the session again at confirmation without renewing it or recording an approval',async()=>{
    const h=setup(),context={owner:{},valid:()=>true,expiresAt:Date.now()+15*60000};
    const controller=new ApiReleaseController({runtime:h.runtime,store:()=>h.store,read:()=>readApiReleaseOperations(h.file)});
    const review:any=(await controller.handle('/api-release/prepare','GET',{},context)).body;
    expect(review.state).toBe('REVIEW_REQUIRED');context.expiresAt=Date.now()+11*60000;
    const result=await controller.handle('/api-release/confirm','POST',{'x-update-manager-review':review.challenge,'x-update-manager-api-consent':'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED'},context);
    expect(result.body).toMatchObject({state:'BLOCKED',reason:'API_ASSISTED_SESSION_TOO_SHORT'});expect(h.store.apiOnly().list()).toEqual([]);
  });
  it('refuses an insufficient operation or recovery window instead of issuing a shortened command',async()=>{
    const h=setup();f.recovery.expiresAt=Date.now()+11*60000;
    expect(await h.coordinator.prepare(()=>true)).toMatchObject({state:'BLOCKED',stops:expect.arrayContaining(['API_ASSISTED_RECOVERY_TIME_REQUIRED'])});
    expect(h.store.apiOnly().list()).toEqual([]);expect(h.runtime.operatorStep!('11111111-1111-4111-8111-111111111111')).toBeNull();
  });
  it('checks the remaining session before claiming SIGNAL even when called without the controller',async()=>{
    const h=setup(),op=await approve(h);
    expect(await h.coordinator.execute(op.id,()=>true,Date.now()+11*60000)).toMatchObject({state:'RECONCILIATION_REQUIRED',reason:'API_ASSISTED_TIME_REQUIRED'});
    expect(h.store.apiOnly().inspect(op.id)?.steps).toEqual([]);expect(f.mutations).toEqual([]);
  });
  it('withdraws a ten-minute command on disconnect and does not reissue after reconciliation',async()=>{
    vi.useFakeTimers();const h=setup(),op=await approve(h);let valid=true;
    const work=h.coordinator.execute(op.id,()=>valid,Date.now()+15*60000);
    await vi.waitFor(()=>expect(h.runtime.operatorStep!(op.id)).not.toBeNull());
    await vi.advanceTimersByTimeAsync(8*60000);valid=false;await vi.advanceTimersByTimeAsync(1000);
    expect((await work).state).toBe('RECONCILIATION_REQUIRED');expect(h.runtime.operatorStep!(op.id)).toBeNull();
    await h.coordinator.reconcile(op.id,()=>true);expect(f.mutations).toEqual([]);
    expect(await h.coordinator.execute(op.id,()=>true,Date.now()+15*60000)).toMatchObject({state:'BLOCKED'});
  });
  it('keeps Web journal readers compatible and same-target Web admission blocked until durable API success',async()=>{
    const h=setup(),{op,work}=await begin(h);
    const webBaseline={apiSha:COMMERCIAL_IPHONE.baseline,webSha:COMMERCIAL_IPHONE.baseline,
      apiDeploymentId:op.baseline.deploymentId,webDeploymentId:op.baseline.webDeploymentId};
    const record=()=>h.store.recordWebOnlyOperation('commercial',COMMERCIAL_IPHONE.candidate,Date.now()+30000,'f'.repeat(64),webBaseline);
    expect(readDevtestPendingOperations(h.file)).toMatchObject({status:'AVAILABLE',operations:[]});
    expect(record).toThrow('INTENT_BLOCKED');
    f.drain='COMPLETE';expect((await work).state).toBe('VERIFIED_SUCCESS');
    expect(record()).toMatchObject({state:'PREPARED_NOT_EXECUTED',scope:'WEB_ONLY'});
    expect(readDevtestPendingOperations(h.file)).toMatchObject({status:'AVAILABLE',operations:[{targetId:'commercial',state:'PREPARED_NOT_EXECUTED'}]});
    const serialized=JSON.stringify(h.store.apiOnly().list());
    expect(serialized).not.toContain('node -e');expect(serialized).not.toContain('private-fixture');
  });
  it('records the single signal before issuing a packet, then drains/exits before native Remove and one dispatch',async()=>{
    const h=setup(),{op,work}=await begin(h),packet=h.runtime.operatorStep!(op.id)!;
    expect(()=>h.store.apiOnly().prepare({...op.baseline,storageObjects:undefined},op.evidenceHash,op.checkpointHash,op.windowEnds)).toThrow('API_APPROVAL_INVALID');
    expect(packet.command).toMatch(/^node -e /);expect(packet.command).not.toContain('private-fixture');
    expect(h.store.apiOnly().inspect(op.id)?.steps).toEqual([{kind:'SIGNAL',outcome:'RECORDED',recordedAt:expect.any(Number),deploymentId:null}]);
    expect(f.mutations).toEqual([]);f.drain='COMPLETE';expect(await work).toMatchObject({state:'VERIFIED_SUCCESS'});
    expect(f.mutations).toEqual(['REMOVE','DISPATCH']);expect(h.runtime.operatorStep!(op.id)).toBeNull();
    expect(h.store.apiOnly().inspect(op.id)?.steps.every(s=>s.outcome==='CONFIRMED')).toBe(true);
    expect((await h.coordinator.execute(op.id,()=>true)).state).toBe('BLOCKED');expect(f.mutations).toEqual(['REMOVE','DISPATCH']);
  });
  it.each(['configuration','source','recovery','readiness','database','pending','outbox','active_transactions','prepared_transactions'])('blocks missing %s before a packet or release record',async missing=>{
    const h=setup();if(missing==='configuration')f.cfg=false;if(missing==='source')f.sourceTrusted=false;if(missing==='recovery')f.recovery=null;
    if(missing==='readiness')f.ready.direct=false;if(missing==='database')f.dbTrusted=false;if(missing==='pending')f.database.uncertainWork=1;
    if(missing==='outbox')f.database.outboxWork=1;if(missing==='active_transactions')f.database.activeTransactions=1;if(missing==='prepared_transactions')f.database.preparedTransactions=1;
    expect((await h.coordinator.prepare(()=>true)).state).toBe('BLOCKED');expect(h.store.apiOnly().list()).toEqual([]);expect(f.mutations).toEqual([]);
  });
  it('keeps the installed execution opt-in mandatory and does not even inspect PostgreSQL when disabled',async()=>{
    const h=setup(false);expect((await h.coordinator.prepare(()=>true)).state).toBe('BLOCKED');expect(f.databaseReads).toBe(0);expect(f.mutations).toEqual([]);
  });
  it.each(['RELAUNCH','CONTRADICTION'])('retains %s as unresolved without Remove or a second packet',async state=>{
    const h=setup(),{op,work}=await begin(h);f.drain=state;expect((await work).state).toBe('RECONCILIATION_REQUIRED');
    expect(f.mutations).toEqual([]);expect(h.runtime.operatorStep!(op.id)).toBeNull();expect((await h.coordinator.execute(op.id,()=>true)).state).toBe('BLOCKED');
  });
  it('blocks dispatch when a late old startup is observed after removal even if provider state still says EXITED',async()=>{
    const h=setup(),{op,work}=await begin(h);f.drain='COMPLETE';f.remove='RELAUNCH';
    expect((await work).state).toBe('RECONCILIATION_REQUIRED');expect(f.mutations).toEqual(['REMOVE']);
    expect((await h.coordinator.execute(op.id,()=>true)).state).toBe('BLOCKED');expect(f.mutations).toEqual(['REMOVE']);
  });
  it('expires a handed-off command, keeps the durable fence after manager restart and never reissues it',async()=>{
    vi.useFakeTimers();const h=setup(),op=await approve(h),work=h.coordinator.execute(op.id,()=>true,Date.now()+15*60000);
    await vi.waitFor(()=>expect(h.runtime.operatorStep?.(op.id)).not.toBeNull());
    const restarted=setup().runtime,other=new ApiExecutionCoordinator(h.store.apiOnly(),restarted);
    expect(restarted.operatorStep!(op.id)).toBeNull();expect((await other.execute(op.id,()=>true)).state).toBe('BLOCKED');
    await vi.advanceTimersByTimeAsync(601000);expect((await work).state).toBe('RECONCILIATION_REQUIRED');
    expect(f.mutations).toEqual([]);expect(h.store.apiOnly().inspect(op.id)?.steps[0]?.outcome).toBe('UNKNOWN');
    const result=await other.reconcile(op.id,()=>true);
    expect(result.state).toBe('RECONCILIATION_REQUIRED');expect(f.mutations).toEqual([]);
    expect(result).toMatchObject({reason:'API_NO_CONFIRMED_DISPATCH_RECEIPT',diagnostic:{readOnly:true,status:'SIGNAL_UNCONFIRMED',oldProcess:'RUNNING',signalMarkers:0}});
  });
  it.each(['remove','dispatch'] as const)('does not retry an uncertain %s after restart or reconciliation',async stage=>{
    const h=setup(),{op,work}=await begin(h);f[stage]='UNKNOWN';f.drain='COMPLETE';expect((await work).state).toBe('RECONCILIATION_REQUIRED');
    const before=[...f.mutations],restarted=new ApiExecutionCoordinator(h.store.apiOnly(),setup().runtime);
    expect((await restarted.execute(op.id,()=>true)).state).toBe('BLOCKED');await restarted.reconcile(op.id,()=>true);expect(f.mutations).toEqual(before);
    expect(f.mutations.filter(s=>s===stage.toUpperCase())).toHaveLength(1);
  });
  it.each([false,true])('reconciles only a confirmed dispatch after restart, with durable Storage binding; drift=%s',async drift=>{
    const h=setup(),{op,work}=await begin(h);f.drain='COMPLETE';f.auth=false;
    expect((await work).state).toBe('RECONCILIATION_REQUIRED');
    expect(h.store.apiOnly().inspect(op.id)?.baseline.storageObjects).toBe(0);
    const before=[...f.mutations],restarted=new ApiExecutionCoordinator(h.store.apiOnly(),setup(false).runtime);
    f.auth=true;if(drift)f.database.storageObjects=1;
    expect((await restarted.reconcile(op.id,()=>true)).state).toBe(drift?'RECONCILIATION_REQUIRED':'VERIFIED_SUCCESS');
    expect(f.mutations).toEqual(before);
    expect((await restarted.execute(op.id,()=>true)).state).toBe('BLOCKED');expect(f.mutations).toEqual(before);
  });
  it.each(['authentication','workers','candidate_snapshot','candidate_manifest'])('does not accept readiness alone when %s fails',async problem=>{
    const h=setup(),{op,work}=await begin(h);f.drain='COMPLETE';
    if(problem==='authentication')f.auth=false;if(problem==='workers')f.logs=false;if(problem==='candidate_snapshot')f.candidateSnapshotDrift=true;if(problem==='candidate_manifest')f.candidateManifestDrift=true;
    expect((await work).state).toBe('RECONCILIATION_REQUIRED');expect(f.mutations).toEqual(['REMOVE','DISPATCH']);
  });
  it('revalidates the operator session after awaited metadata before exposing any command',async()=>{
    const h=setup(),op=await approve(h);let valid=true;f.readHook=()=>{valid=false};
    expect((await h.coordinator.execute(op.id,()=>valid,Date.now()+15*60000)).state).toBe('RECONCILIATION_REQUIRED');expect(h.runtime.operatorStep!(op.id)).toBeNull();expect(f.mutations).toEqual([]);
  });
  it('exposes the held packet only to the approving local owner and withdraws it on session invalidation',async()=>{
    vi.useFakeTimers();const h=setup(),owner={},context={owner,valid:()=>true,expiresAt:Date.now()+15*60000};
    const controller=new ApiReleaseController({runtime:h.runtime,store:()=>h.store,read:()=>readApiReleaseOperations(h.file)});
    const review:any=(await controller.handle('/api-release/prepare','GET',{},context)).body;
    const approved:any=(await controller.handle('/api-release/confirm','POST',{'x-update-manager-review':review.challenge,
      'x-update-manager-api-consent':'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED'},context)).body;
    await controller.handle('/api-release/install?id='+approved.id,'POST',{},context);
    await vi.waitFor(()=>expect(h.runtime.operatorStep?.(approved.id)).not.toBeNull());
    const own:any=(await controller.handle('/api-release/result?id='+approved.id,'GET',{},context)).body;
    expect(own.operatorStep).toMatchObject({operationId:approved.id,kind:'OPERATOR_CONSOLE_V1'});
    const other:any=(await controller.handle('/api-release/result?id='+approved.id,'GET',{}, {owner:{},valid:()=>true})).body;
    expect(other.operatorStep).toBeUndefined();controller.invalidate();
    const expired:any=(await controller.handle('/api-release/result?id='+approved.id,'GET',{},context)).body;expect(expired.operatorStep).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1500);expect(controller.busy()).toBe(false);expect(f.mutations).toEqual([]);
    expect(h.store.apiOnly().inspect(approved.id)?.status).toBe('STOPPED');
  });
});
