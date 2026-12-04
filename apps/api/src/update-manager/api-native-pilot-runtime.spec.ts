import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
const f=vi.hoisted(()=>({source:null as any,ready:null as any,recovery:null as any,database:null as any,data:null as any,
  cfg:true,stable:true,auth:true,logs:true,dbTrusted:true,sourceTrusted:true,previous:null as any,coldProof:null as any,readHook:null as null|(()=>void),
  drain:'WAIT',remove:'OK',dispatch:'OK',stopPending:false,candidatePending:false,mutations:[] as string[],databaseReads:0,candidateSnapshotDrift:false,candidateManifestDrift:false}));
vi.mock('./github-candidate',()=>({collectVerifiedApiSource:async()=>f.source,isTrustedApiSource:(v:any)=>f.sourceTrusted&&v===f.source}));
vi.mock('./api-recovery-profile',()=>({collectApiRecovery:async()=>f.recovery}));
vi.mock('./api-commercial-inspection',()=>({inspectCommercialDatabase:async()=>{f.databaseReads++;return f.database},isApiDatabaseInspection:(v:any)=>f.dbTrusted&&v===f.database}));
vi.mock('./api-cold-recovery',()=>({collectCommercialColdStop:async()=>f.coldProof,isTrustedColdStop:(p:any)=>!!p&&p===f.coldProof,
  projectColdRecoveryData:(d:any,op:any,p:any)=>p===f.coldProof&&p.replacementDeploymentId?{...d,api:{...d.api,activeDeployments:d.api.activeDeployments.filter((v:any)=>v.id!==op.baseline.deploymentId)}}:null}));
vi.mock('./https-health-collector',()=>({collectCommercialApiReadiness:async()=>f.ready,isTrustedApiReadiness:(v:any)=>v===f.ready,
  collectAuthenticatedWebSmoke:async()=>({status:f.auth?'AUTHENTICATED_SMOKE_OK':'UNKNOWN'}),isTrustedAuthenticatedWebSmoke:()=>true}));
vi.mock('./api-railway-observation',async(importOriginal)=>{
 const evidence=await importOriginal<typeof import('./api-railway-observation')>();
 return {
  apiProviderRetired:evidence.apiProviderRetired,
  readApiRailway:async(_credentials:any,id?:string)=>{
    f.readHook?.();
    if(id===f.previous?.id)return {...f.data,old:f.previous};
    if(id==='77777777-7777-4777-8777-777777777777')return {...f.data,old:f.data.api.activeDeployments[0],snapshot:{variables:f.candidateSnapshotDrift?{CHANGED:'synthetic'}:f.data.snapshot.variables,variablesRedacted:false}};
    return f.data;
  },inspectNativePilotConfiguration:()=>f.cfg?'a'.repeat(64):null,
  inspectAutomaticApiConfiguration:(data:any)=>f.cfg&&data.old?.meta?.serviceManifest?.deploy?.startCommand==='node apps/api/dist/main.js'&&data.old.meta.serviceManifest.deploy.drainingSeconds===60?'a'.repeat(64):null,
  apiOperatorEnvironment:()=>({hash:'b'.repeat(64),keys:['SYNTHETIC_CONFIG']}),
  apiConfigurationHash:(v:any)=>JSON.stringify(v),apiEnvironmentStable:()=>f.stable,
  apiOldIdentity:(old:any,baseline:any)=>old?.id===baseline.deploymentId&&old.instances?.length===1&&old.instances[0].id===baseline.instanceId,
  apiWebUnchanged:()=>true,
  readApiDrain:async(_credentials:any,op:any)=>{
    if(f.drain==='PROVIDER_RETIREMENT'){
      const t=f.data.old,recordedAt=op.steps[0].recordedAt;
      return evidence.inspectApiDrain([{timestamp:new Date(recordedAt+1).toISOString(),
        message:JSON.stringify({event:'release_drain',status:'COMPLETE',pending:0,unresolved:0}),
        tags:{projectId:t.projectId,environmentId:t.environmentId,serviceId:t.serviceId,
          deploymentId:op.baseline.deploymentId,deploymentInstanceId:op.baseline.instanceId}}],op,t);
    }
    const complete=f.drain==='COMPLETE';
    if(complete){f.data.old.instances[0].status='EXITED';f.data.old.deploymentStopped=true}
    return{operationId:op.id,status:complete?'COMPLETE':'UNVERIFIED',pending:complete||f.drain==='LOG_ONLY'?0:1,unresolved:0,oldInstance:op.baseline.instanceId,
      processExit:complete?'EXITED':'UNVERIFIED',relaunch:f.drain==='RELAUNCH',contradictions:f.drain==='CONTRADICTION',signalMarkers:complete&&op.baseline.process.kind!=='RAILWAY_NATIVE_V1'?1:0,
      appCloseEvidence:'COMPOSITE_ONLY',numericExitCodeVerified:false,oldProcess:f.data.old.instances[0].status};
  },readApiStartupLogs:async()=>f.logs,
  apiRailwayRequest:async(_credentials:any,query:string)=>{
    if(query.includes('ApiNativeStop')){
      f.mutations.push('STOP');f.data.old.deploymentStopped=!f.stopPending;f.data.old.instances[0].status=f.stopPending?'STOPPING':'EXITED';
      if(!f.stopPending)f.data.api.activeDeployments=[];
      if(f.remove==='RELAUNCH')f.drain='RELAUNCH';
      if(f.remove==='UNKNOWN')throw Error('uncertain');return{deploymentStop:true};
    }
    if(query.includes('ApiRemove')){
      f.mutations.push('REMOVE');f.data.old.status='REMOVED';f.data.api.activeDeployments=[];
      if(f.remove==='RELAUNCH')f.drain='RELAUNCH';
      if(f.remove==='UNKNOWN')throw Error('uncertain');return{deploymentRemove:true};
    }
    f.mutations.push('DISPATCH');
    const old=f.data.old.meta.serviceManifest;
    const manifest={...old,deploy:{...old.deploy,startCommand:'node apps/api/dist/main.js',healthcheckPath:'/api/v1/health/ready',healthcheckTimeout:300,drainingSeconds:60,overlapSeconds:0}};
    if(f.candidateManifestDrift)manifest.deploy.startCommand='other';
    f.data.api.activeDeployments=[{id:'77777777-7777-4777-8777-777777777777',status:f.candidatePending?'DEPLOYING':'SUCCESS',meta:{commitHash:'70ec476ccbc87f20f92b3692dec3d8181b0bf664',serviceManifest:manifest},
      instances:[{id:'88888888-8888-4888-8888-888888888888',status:'RUNNING'}]}];
    if(f.dispatch==='UNKNOWN')throw Error('uncertain');return{serviceInstanceDeployV2:'77777777-7777-4777-8777-777777777777'};
  },
 };
});
import { createNativeCommercialPilotRuntime,createAutomaticCommercialRuntime } from './api-maintenance-runtime';
import { ApiExecutionCoordinator } from './api-execution-coordinator';
import { DevtestApprovalStore,readDevtestPendingOperations } from './devtest-approval-store';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { COMMERCIAL_API_BEGIN as p, COMMERCIAL_PENDING_RETIREMENT as pinned } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { ApiReleaseController } from './api-release-controller';
import { readApiReleaseOperations } from './api-release-journal';
const roots:string[]=[],stores:DevtestApprovalStore[]=[];
beforeEach(()=>{
  f.stopPending=false;f.candidatePending=false;
  f.source={observedAt:Date.now(),compatibilityHash:'c'.repeat(64)};f.ready={observedAt:Date.now(),direct:true,proxy:true};
  f.recovery={hash:'d'.repeat(64),summary:{checkpointAt:'synthetic'},expiresAt:Date.now()+90*60000};
  f.database={observedAt:Date.now(),tls:true,schema:true,readOnly:true,uncertainWork:0,outboxWork:0,storageObjects:0,activeTransactions:0,preparedTransactions:0};
  const old={id:'11111111-1111-4111-8111-111111111111',status:'SUCCESS',canRollback:true,canRedeploy:true,deploymentStopped:false,
    meta:{commitHash:p.baseline,serviceManifest:{build:{builder:'RAILPACK'},deploy:{startCommand:'pnpm --filter @barrels/api start',healthcheckPath:null,healthcheckTimeout:null,drainingSeconds:null,overlapSeconds:null}}},
    instances:[{id:'22222222-2222-4222-8222-222222222222',status:'RUNNING'}]};
  f.data={old,api:{activeDeployments:[old]},web:{activeDeployments:[{id:'33333333-3333-4333-8333-333333333333',meta:{commitHash:p.web}}]},
    snapshot:{variables:{SYNTHETIC_CONFIG:'private-fixture'},variablesRedacted:false},variables:{SYNTHETIC_CONFIG:'private-fixture'}};
  f.cfg=f.stable=f.auth=f.logs=f.dbTrusted=f.sourceTrusted=true;f.previous=f.coldProof=null;f.readHook=null;f.drain='WAIT';f.remove=f.dispatch='OK';f.mutations=[];f.databaseReads=0;
  f.candidateSnapshotDrift=f.candidateManifestDrift=false;
});
afterEach(()=>{vi.useRealTimers();for(const s of stores.splice(0))s.close();for(const root of roots.splice(0)){
  if(!resolve(root).startsWith(resolve(tmpdir())+sep+'um-api-pilot-'))throw Error('cleanup target');rmSync(root,{recursive:true,force:true});}});
function setup(enabled=true,automatic=false){
  const root=mkdtempSync(join(tmpdir(),'um-api-pilot-'));roots.push(root);
  const file=join(root,'temporary.sqlite'),store=new DevtestApprovalStore(file,{newVersion:5});stores.push(store);store.apiOnly().enable('ENABLE_API_JOURNAL_V1');
  if(automatic)Object.assign(f.data.old.meta.serviceManifest.deploy,{startCommand:'node apps/api/dist/main.js',healthcheckPath:'/api/v1/health/ready',healthcheckTimeout:300,drainingSeconds:60,overlapSeconds:0});
  const runtime=(automatic?createAutomaticCommercialRuntime:createNativeCommercialPilotRuntime)({credentials:async()=> 'synthetic-project-token',appSession:async()=>({token:'synthetic-session',userId:'synthetic'}),executionEnabled:enabled});
  return{file,store,runtime,automatic,coordinator:new ApiExecutionCoordinator(store.apiOnly(),runtime)};
}
async function approve(h:ReturnType<typeof setup>){
  const sessionExpiresAt=Date.now()+25*60000;
  const review:any=await h.coordinator.prepare(()=>true,sessionExpiresAt);expect(review).toMatchObject({state:'REVIEW_REQUIRED',assisted:!h.automatic});
  expect(review.checks.ssh).toBe('UNKNOWN');expect(review.checks.operator).toBe('PASS');
  return h.coordinator.confirm(review.challenge,h.automatic?'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED':'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED',()=>true,Date.now(),sessionExpiresAt);
}
async function begin(h:ReturnType<typeof setup>){
  const op=await approve(h),work=h.coordinator.execute(op.id,()=>true,Date.now()+15*60000);
  await vi.waitFor(()=>expect(h.runtime.operatorStep?.(op.id)).not.toBeNull());return{op,work};
}
describe('Automatic Commercial API — native provider mocked, temporary existing journal',()=>{
  function recoveredFixture(){
    const h=setup(true,true),current=f.data.old,at=Date.now()-20*60000;
    f.previous={...current,id:'66666666-6666-4666-8666-666666666666',deploymentStopped:true,instances:[{id:'99999999-9999-4999-8999-999999999999',status:'EXITED'}]};
    f.database.unusedBusiness=true;
    const old:any={id:'f63ec923-6ac8-4047-b802-e3a8341ab87b',candidate:p.candidate,profileId:p.id,approvalId:'88888888-8888-4888-8888-888888888888',
      evidenceHash:'e'.repeat(64),checkpointHash:'d'.repeat(64),approvedAt:at,startBy:at+120000,windowEnds:at+90*60000,status:'STOPPED',
      baseline:{deploymentId:f.previous.id,instanceId:f.previous.instances[0].id,configurationHash:'a'.repeat(64),webDeploymentId:f.data.web.activeDeployments[0].id},
      steps:[{kind:'SIGNAL',outcome:'UNKNOWN',recordedAt:at+1000,deploymentId:null}]};
    return{h,old};
  }
  it('issues a trusted supersession proof only for the exact expired legacy attempt and a distinct verified native generation',async()=>{
    const {h,old}=recoveredFixture(),proof=await h.runtime.supersession!(old);
    expect(proof).toMatchObject({previousId:old.id,oldExited:true,unusedBusiness:true,nextBaseline:{deploymentId:f.data.old.id}});
    expect(h.runtime.trusted(proof)).toBe(true);expect(f.mutations).toEqual([]);
  });
  it('uses a sealed cold proof for recovery only, retaining ordinary preflight and drain requirements',async()=>{
    const {h,old}=recoveredFixture();f.previous.instances[0].status='STOPPED';f.data.api.activeDeployments.push(f.previous);
    expect((await h.coordinator.prepare(()=>true)).state).toBe('BLOCKED');
    f.coldProof={kind:'RAILWAY_COLD_STOP_COMPOSITE_V1',operationId:old.id,oldDeploymentId:old.baseline.deploymentId,oldInstanceId:old.baseline.instanceId,
      firstObservedAt:Date.now()-2000,observedAt:Date.now(),stopAcknowledgedAt:Date.now()-600000,replacementDeploymentId:f.data.old.id,
      runningReplicas:0,graceful:false,processExitVerified:false,evidenceHash:'f'.repeat(64)};
    const proof=await h.runtime.supersession!(old);expect(proof).toMatchObject({oldColdStop:f.coldProof,unusedBusiness:true});
    expect(proof?.oldExited).toBeUndefined();expect(h.runtime.trusted(proof)).toBe(true);expect(f.mutations).toEqual([]);
  });
  it('refuses a STOPPED reference without the cold proof, and an extra replacement despite a cold proof',async()=>{
    const {h,old}=recoveredFixture();f.previous.instances[0].status='STOPPED';expect(await h.runtime.supersession!(old)).toBeNull();
    f.coldProof={replacementDeploymentId:f.data.old.id,observedAt:Date.now()};
    f.data.api.activeDeployments.push({...f.data.old,id:'55555555-5555-4555-8555-555555555555'});
    expect(await h.runtime.supersession!(old)).toBeNull();expect(f.mutations).toEqual([]);
  });
  it.each(['old_running','same_generation','business','sql_work','history','wrong_operation'])('blocks supersession on %s',async issue=>{
    const {h,old}=recoveredFixture();if(issue==='old_running')f.previous.instances[0].status='RUNNING';
    if(issue==='same_generation')old.baseline.deploymentId=f.data.old.id;if(issue==='business')f.database.unusedBusiness=false;
    if(issue==='sql_work')f.database.preparedTransactions=1;if(issue==='history')f.drain='CONTRADICTION';if(issue==='wrong_operation')old.id='11111111-1111-4111-8111-111111111111';
    expect(await h.runtime.supersession!(old)).toBeNull();expect(f.mutations).toEqual([]);
  });
  it('does not send a stop when a valid receipt is paired with an altered candidate', async () => {
    const h = setup(true, true), approved = await approve(h);
    const journal = h.store.apiOnly(), permit = journal.claim(approved.id, 'REMOVE');
    const exact = journal.inspect(approved.id)!;
    expect(await h.runtime.remove({ ...exact, candidate: 'e'.repeat(40) }, permit)).toBe('UNKNOWN');
    expect(f.mutations).toEqual([]);
    expect(await h.runtime.remove(exact, permit)).toBe('ACKNOWLEDGED');
    expect(await h.runtime.remove(exact, permit)).toBe('UNKNOWN');
    expect(f.mutations).toEqual(['STOP']);
  });
  it('stops once, verifies COMPLETE/0/0 and EXITED before one dispatch, without an assisted command',async()=>{
    const h=setup(true,true),op=await approve(h);f.drain='COMPLETE';
    expect(h.runtime.assistedCommandMs).toBeUndefined();
    expect((await h.coordinator.execute(op.id,()=>true,Date.now()+25*60000)).state).toBe('VERIFIED_SUCCESS');
    expect(f.mutations).toEqual(['STOP','DISPATCH']);expect(h.runtime.operatorStep!(op.id)).toBeNull();
    expect(h.store.apiOnly().inspect(op.id)?.steps.map(s=>[s.kind,s.outcome])).toEqual([['REMOVE','CONFIRMED'],['DISPATCH','CONFIRMED']]);
    expect(readDevtestPendingOperations(h.file)).toMatchObject({status:'AVAILABLE',operations:[]});
    expect((await h.coordinator.execute(op.id,()=>true)).state).toBe('BLOCKED');expect(f.mutations).toEqual(['STOP','DISPATCH']);
  });
  it('blocks the real legacy pnpm shape even when the next-deployment settings have been saved',async()=>{
    const h=setup(true,true);f.data.old.meta.serviceManifest.deploy.startCommand='pnpm --filter @barrels/api start';
    expect(await h.coordinator.prepare(()=>true)).toMatchObject({state:'BLOCKED',automatic:true,stops:expect.arrayContaining(['API_NATIVE_BASELINE_REQUIRED'])});
    expect(h.store.apiOnly().list()).toEqual([]);expect(f.mutations).toEqual([]);
  });
  it('retains a prior UNKNOWN SIGNAL unchanged and refuses to supersede it merely because another generation is ready',async()=>{
    const h=setup(true,true),old=h.store.apiOnly().prepare({...((await h.runtime.preflight()).baseline),process:{kind:'OPERATOR_CONSOLE_V1',instanceId:f.data.old.instances[0].id}},'c'.repeat(64),'d'.repeat(64),Date.now()+60000);
    h.store.apiOnly().claim(old.id,'SIGNAL');h.store.apiOnly().stop(old.id);
    expect(await h.coordinator.prepare(()=>true)).toMatchObject({state:'BLOCKED',stops:expect.arrayContaining(['API_RECONCILIATION_REQUIRED'])});
    expect(h.store.apiOnly().inspect(old.id)).toMatchObject({status:'STOPPED',steps:[{kind:'SIGNAL',outcome:'UNKNOWN'}]});expect(f.mutations).toEqual([]);
  });
  it.each(['UNKNOWN','RELAUNCH'])('does not retry native stop after %s, restart or read-only reconciliation',async outcome=>{
    const h=setup(true,true),op=await approve(h);f.remove=outcome;f.drain='COMPLETE';
    expect((await h.coordinator.execute(op.id,()=>true,Date.now()+25*60000)).state).toBe('RECONCILIATION_REQUIRED');
    const restarted=new ApiExecutionCoordinator(h.store.apiOnly(),createAutomaticCommercialRuntime({credentials:async()=>'',appSession:async()=>{throw Error('NO_LOGIN')},executionEnabled:true}));
    expect((await restarted.execute(op.id,()=>true)).state).toBe('BLOCKED');await restarted.reconcile(op.id,()=>true);
    expect(f.mutations).toEqual(['STOP']);expect(h.store.apiOnly().inspect(op.id)?.steps).toHaveLength(1);
  });
  it('never dispatches when native stop exits without a complete application drain',async()=>{
    const h=setup(true,true),op=await approve(h);
    expect((await h.coordinator.execute(op.id,()=>true)).state).toBe('RECONCILIATION_REQUIRED');
    expect(f.mutations).toEqual(['STOP']);
    expect((await h.coordinator.continueNativeDispatch(op.id,()=>true,Date.now()+60000,()=>true)).reason).toBe('API_DRAIN_OR_EXIT_UNCONFIRMED');
    expect(f.mutations).toEqual(['STOP']);
  });
  it('observes past the old drain and deployment timeouts, retaining the receipt across session expiry and restart',async()=>{
    vi.useFakeTimers();
    const h=setup(true,true),op=await approve(h);
    let session=true;
    f.stopPending=true;f.candidatePending=true;
    const work=h.coordinator.execute(op.id,()=>session);
    await vi.waitFor(()=>expect(f.mutations).toEqual(['STOP']));
    session=false;
    await vi.advanceTimersByTimeAsync(91000);
    expect(h.store.apiOnly().inspect(op.id)?.steps).toMatchObject([{kind:'REMOVE',outcome:'RECORDED'}]);
    f.source.observedAt=Date.now();f.drain='COMPLETE';f.data.api.activeDeployments=[];
    await vi.advanceTimersByTimeAsync(1500);
    expect(f.mutations).toEqual(['STOP','DISPATCH']);
    await vi.advanceTimersByTimeAsync(11*60000);
    expect(h.store.apiOnly().inspect(op.id)?.steps).toMatchObject([{kind:'REMOVE',outcome:'CONFIRMED'},{kind:'DISPATCH',outcome:'CONFIRMED'}]);
    f.data.api.activeDeployments[0].status='SUCCESS';
    await vi.advanceTimersByTimeAsync(1500);
    expect((await work).state).toBe('AWAITING_AUTHENTICATION');
    stores.splice(stores.indexOf(h.store),1);h.store.close();
    const reopened=new DevtestApprovalStore(h.file);stores.push(reopened);
    const restarted=new ApiExecutionCoordinator(reopened.apiOnly(),h.runtime);
    f.ready.observedAt=Date.now();
    expect((await restarted.reconcile(op.id,()=>true)).state).toBe('VERIFIED_SUCCESS');
    expect((await restarted.execute(op.id,()=>true)).state).toBe('BLOCKED');
    expect(f.mutations).toEqual(['STOP','DISPATCH']);
  });
  it('continues only dispatch after process restart and a fresh consent, even after the original authorization expires',async()=>{
    vi.useFakeTimers();
    const h=setup(true,true),baseline=(await h.runtime.preflight()).baseline;
    const journal=h.store.apiOnly();
    const op=journal.prepare(baseline,'c'.repeat(64),'d'.repeat(64),Date.now()+2000);
    journal.claim(op.id,'REMOVE');
    journal.stop(op.id);
    f.data.old.deploymentStopped=true;f.data.old.instances[0].status='EXITED';f.data.api.activeDeployments=[];
    f.drain='COMPLETE';
    await vi.advanceTimersByTimeAsync(2500);
    stores.splice(stores.indexOf(h.store),1);h.store.close();
    const reopened=new DevtestApprovalStore(h.file);stores.push(reopened);
    const restarted=new ApiExecutionCoordinator(reopened.apiOnly(),h.runtime);
    expect((await restarted.reconcile(op.id,()=>true)).state).toBe('AWAITING_DISPATCH_CONFIRMATION');
    expect(f.mutations).toEqual([]);
    expect((await restarted.continueNativeDispatch(op.id,()=>true,Date.now()-1,()=>true)).state).toBe('AWAITING_DISPATCH_CONFIRMATION');
    expect(f.mutations).toEqual([]);
    expect((await restarted.continueNativeDispatch(op.id,()=>true,Date.now()+60000,()=>true)).state).toBe('VERIFIED_SUCCESS');
    expect((await restarted.continueNativeDispatch(op.id,()=>true,Date.now()+60000,()=>true)).state).toBe('BLOCKED');
    expect(f.mutations).toEqual(['DISPATCH']);
  });
  it('keeps STOPPED with a retained reference blocked even when the drain log reports zero work',async()=>{
    const h=setup(true,true),op=await approve(h),journal=h.store.apiOnly();
    journal.claim(op.id,'REMOVE');journal.stop(op.id);
    f.data.old.deploymentStopped=true;f.data.old.instances[0].status='STOPPED';
    f.data.api.activeDeployments=[f.data.old];f.drain='LOG_ONLY';
    const result=await h.coordinator.reconcile(op.id,()=>true);
    expect(result).toMatchObject({state:'RECONCILIATION_REQUIRED',diagnostic:{oldProcess:'STOPPED',processExit:'UNVERIFIED'}});
    expect((await h.coordinator.continueNativeDispatch(op.id,()=>true,Date.now()+60000,()=>true)).state).toBe('RECONCILIATION_REQUIRED');
    expect(journal.inspect(op.id)?.steps).toMatchObject([{kind:'REMOVE',outcome:'UNKNOWN'}]);
    expect(f.mutations).toEqual([]);
  });
  it('continues the exact attempt once after verified provider retirement and keeps the former Stop outcome in its audit',async()=>{
    const h=setup(true,true), t=approvedWebOnlyTarget('commercial')!, old=f.data.old;
    Object.assign(old,{id:pinned.deploymentId,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId});
    old.instances[0].id=pinned.instanceId;
    const seed=await approve(h);
    // Fixture database only: bind the randomly generated attempt to the single production-shaped policy ID.
    const db=new DatabaseSync(h.file);
    try {
      db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
      db.prepare('UPDATE attempts SET id=? WHERE id=?').run(pinned.attemptId,seed.id);
      db.prepare('UPDATE api_release_operations SET attempt_id=? WHERE attempt_id=?').run(pinned.attemptId,seed.id);
      db.exec('COMMIT; PRAGMA foreign_keys=ON');
    } finally { db.close(); }
    const journal=h.store.apiOnly(), id=pinned.attemptId;
    journal.claim(id,'REMOVE');journal.stop(id);
    old.deploymentStopped=true;old.instances[0].status='STOPPED';f.drain='PROVIDER_RETIREMENT';
    const continueDispatch=()=>h.coordinator.continueNativeDispatch(id,()=>true,Date.now()+60000,()=>true);
    expect((await continueDispatch()).state).toBe('RECONCILIATION_REQUIRED');
    old.status='REMOVED';old.instances[0].status='REMOVED';
    expect((await continueDispatch()).state).toBe('RECONCILIATION_REQUIRED'); // The active reference still exists.
    expect(f.mutations).toEqual([]);
    f.data.api.activeDeployments=[];
    expect((await h.coordinator.reconcile(id,()=>true)).state).toBe('AWAITING_DISPATCH_CONFIRMATION');
    expect((await continueDispatch()).state).toBe('VERIFIED_SUCCESS');
    expect((await continueDispatch()).state).toBe('BLOCKED');
    expect(f.mutations).toEqual(['DISPATCH']);
    const audit=new DatabaseSync(h.file,{readOnly:true});
    try {
      const action=`API_NATIVE_DISPATCH_CONTINUATION:${id}:UNKNOWN:PROVIDER_REMOVED`;
      expect(audit.prepare('SELECT action FROM approvals WHERE action=?').get(action)?.action).toBe(action);
    } finally { audit.close(); }
  });
  it('blocks a duplicate direct SIGNAL permit for the native protocol',async()=>{
    const h=setup(true,true),op=await approve(h);expect(()=>h.store.apiOnly().claim(op.id,'SIGNAL')).toThrow('API_STEP_BLOCKED');
    expect(h.store.apiOnly().inspect(op.id)?.steps).toEqual([]);expect(f.mutations).toEqual([]);
  });
  it.each(['authentication','workers','snapshot','manifest'])('does not accept successful health alone when %s fails',async issue=>{
    const h=setup(true,true),op=await approve(h);f.drain='COMPLETE';
    if(issue==='authentication')f.auth=false;if(issue==='workers')f.logs=false;if(issue==='snapshot')f.candidateSnapshotDrift=true;if(issue==='manifest')f.candidateManifestDrift=true;
    expect((await h.coordinator.execute(op.id,()=>true,Date.now()+25*60000)).state).toBe('RECONCILIATION_REQUIRED');expect(f.mutations).toEqual(['STOP','DISPATCH']);
  });
});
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
