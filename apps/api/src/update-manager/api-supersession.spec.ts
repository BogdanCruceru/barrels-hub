import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {DevtestApprovalStore} from './devtest-approval-store';
import {ApiExecutionCoordinator} from './api-execution-coordinator';
import {createApiRuntimeSimulation,type ApiSupersessionProof} from './api-maintenance-runtime';
import {COMMERCIAL_API_BEGIN as p,type ApiBaseline} from './api-release-profile';
import {readApiReleaseOperations,isCompletedApiOperation} from './api-release-journal';
import {ApiReleaseController} from './api-release-controller';

const roots:string[]=[],stores:DevtestApprovalStore[]=[];
afterEach(()=>{vi.useRealTimers();for(const s of stores.splice(0))try{s.close()}catch{};for(const d of roots.splice(0)){
 if(!resolve(d).startsWith(resolve(tmpdir())+sep+'um-api-supersession-'))throw Error('cleanup target');rmSync(d,{recursive:true,force:true});}});
const baseline=():ApiBaseline=>({deploymentId:'11111111-1111-4111-8111-111111111111',instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,
 webDeploymentId:'33333333-3333-4333-8333-333333333333',webSha:p.web,configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),storageObjects:0,
 process:{kind:'OPERATOR_CONSOLE_V1',instanceId:'22222222-2222-4222-8222-222222222222'}});
function setup(downstream=false){
 const root=mkdtempSync(join(tmpdir(),'um-api-supersession-'));roots.push(root);const file=join(root,'temporary.sqlite');
 const store=new DevtestApprovalStore(file,{newVersion:5});stores.push(store);const journal=store.apiOnly();journal.enable('ENABLE_API_JOURNAL_V1');
 const past=Date.now()-20*60000,old=journal.prepare(baseline(),'a'.repeat(64),'b'.repeat(64),past+90*60000,past);
 journal.claim(old.id,'SIGNAL',past+1000);if(downstream){journal.confirm(old.id,'SIGNAL');journal.claim(old.id,'REMOVE',past+2000)}journal.stop(old.id);
 const next:ApiBaseline={...baseline(),deploymentId:'44444444-4444-4444-8444-444444444444',instanceId:'55555555-5555-4555-8555-555555555555',
  process:{kind:'RAILWAY_NATIVE_V1',instanceId:'55555555-5555-4555-8555-555555555555'}};
 const simulation=createApiRuntimeSimulation(next,{supersession:true}),coordinator=new ApiExecutionCoordinator(journal,simulation.runtime);
 const original=()=>{const db=new DatabaseSync(file,{readOnly:true});try{return JSON.stringify({operation:db.prepare('SELECT * FROM api_release_operations WHERE attempt_id=?').get(old.id),
  attempt:db.prepare('SELECT * FROM attempts WHERE id=?').get(old.id),steps:db.prepare('SELECT * FROM api_release_steps WHERE attempt_id=?').all(old.id),
  approval:db.prepare('SELECT * FROM approvals WHERE id=?').get(old.approvalId)})}finally{db.close()}};
 const proof=():ApiSupersessionProof=>({previousId:old.id,previousEvidenceHash:old.evidenceHash,observedAt:Date.now(),nextBaseline:next,evidenceHash:'e'.repeat(64),
  checkpointHash:'c'.repeat(64),unusedBusiness:true,oldExited:true});
 return{file,store,journal,old,next,simulation,coordinator,original,proof};
}
async function accept(h:ReturnType<typeof setup>){const review:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);
 expect(review.state).toBe('RECOVERY_REVIEW_REQUIRED');return h.coordinator.confirmSupersession(review.challenge,'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE',()=>true)}
describe('One narrow supersession — simulated generation proof; temporary SQLite only',()=>{
 it('confirms the native installation after the initial provider proof expires, preserving the prior recovery',async()=>{
  vi.useFakeTimers();const h=setup(),before=h.original();await accept(h);
  const sessionExpiresAt=Date.now()+25*60000;
  const review:any=await h.coordinator.prepare(()=>true,sessionExpiresAt);expect(review.state).toBe('REVIEW_REQUIRED');
  await vi.advanceTimersByTimeAsync(31000);
  const operation=await h.coordinator.confirm(review.challenge,'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED',()=>true,Date.now(),sessionExpiresAt);
  expect(operation.steps).toEqual([]);expect(h.original()).toBe(before);
  expect(h.simulation.calls()).toEqual(['SUPERSESSION_READ','PREFLIGHT','PREFLIGHT']);
 });
 it.each(['identity drift','session loss','insufficient time','expired intent'])('blocks native confirmation with %s before journaling',async(issue)=>{
  vi.useFakeTimers();
  const h=setup(),before=h.original();await accept(h);
  const expiration=Date.now()+25*60000;
  const review=await h.coordinator.prepare(()=>true,expiration);
  if(!('challenge' in review))throw Error('Expected a native confirmation review');
  expect(review.state).toBe('REVIEW_REQUIRED');
  if(issue==='identity drift')Object.assign(h.next,{configurationHash:'f'.repeat(64)});
  if(issue==='insufficient time')await vi.advanceTimersByTimeAsync(3*60000+1);
  if(issue==='expired intent')await vi.advanceTimersByTimeAsync(5*60000);
  const active=()=>issue!=='session loss'||h.simulation.calls().filter(c=>c==='PREFLIGHT').length<2;
  const reason={
   'identity drift':'API_CONFIRMATION_EVIDENCE_CHANGED',
   'session loss':'API_LOCAL_SESSION_REQUIRED',
   'insufficient time':'API_NATIVE_SESSION_TOO_SHORT',
   'expired intent':'API_CONFIRMATION_EXPIRED',
  }[issue];
  await expect(h.coordinator.confirm(review.challenge,'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED',active,Date.now(),expiration)).rejects.toThrow(reason);
  expect(h.original()).toBe(before);expect(h.journal.list()).toHaveLength(1);
  expect(h.simulation.calls()).not.toContain('REMOVE');expect(h.simulation.calls()).not.toContain('DISPATCH');
 });
 it('binds a renewed review to the same generation and recovery checkpoint, excluding volatile observation time',async()=>{
  vi.useFakeTimers();const h=setup(),first:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);
  await vi.advanceTimersByTimeAsync(31000);const fresh:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);
  expect(fresh.reviewBinding).toMatch(/^[a-f0-9]{64}$/);expect(fresh.reviewBinding).toBe(first.reviewBinding);expect(fresh.challenge).not.toBe(first.challenge);
  const changed={...h.next,configurationHash:'f'.repeat(64)};
  const other=new ApiExecutionCoordinator(h.journal,createApiRuntimeSimulation(changed,{supersession:true}).runtime);
  const drift:any=await other.reviewSupersession(h.old.id,()=>true);expect(drift.reviewBinding).not.toBe(first.reviewBinding);
  expect(h.journal.list()[0]?.administrativeDisposition).toBeUndefined();expect(h.simulation.calls()).toEqual(['SUPERSESSION_READ','SUPERSESSION_READ']);
 });
 it('returns the exact expired-proof code and permits only a newly reviewed one-use append, with the original rows unchanged',async()=>{
  vi.useFakeTimers();const h=setup(),before=h.original();
  const controller=new ApiReleaseController({runtime:h.simulation.runtime,store:()=>h.store,read:()=>readApiReleaseOperations(h.file)});
  const context={owner:{},valid:()=>true},consent={'x-update-manager-api-consent':'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE'};
  const first:any=await controller.handle('/api-release/supersede-review?id='+h.old.id,'GET',{},context);
  await vi.advanceTimersByTimeAsync(30000);
  const expired:any=await controller.handle('/api-release/supersede','POST',{...consent,'x-update-manager-review':first.body.challenge},context);
  expect(expired.status).toBe(409);expect(expired.body.reason).toBe('API_SUPERSESSION_REVIEW_EXPIRED');expect(h.original()).toBe(before);
  const fresh:any=await controller.handle('/api-release/supersede-review?id='+h.old.id,'GET',{},context);
  expect(fresh.body.reviewBinding).toBe(first.body.reviewBinding);
  const ok:any=await controller.handle('/api-release/supersede','POST',{...consent,'x-update-manager-review':fresh.body.challenge},context);
  expect(ok.body.state).toBe('UNKNOWN_SUPERSEDED');expect(ok.body.installation).toBe('NOT_STARTED');expect(h.original()).toBe(before);
  const replay:any=await controller.handle('/api-release/supersede','POST',{...consent,'x-update-manager-review':fresh.body.challenge},context);
  expect(replay.status).toBe(409);expect(replay.body.reason).toBe('API_SUPERSESSION_REVIEW_INVALID');
  expect(h.simulation.calls()).toEqual(['SUPERSESSION_READ','SUPERSESSION_READ']);
 });
 it('distinguishes owner/session and journal rejection without leaking errors or changing history',async()=>{
  const h=setup(true),before=h.original(),context={owner:{},valid:()=>true};
  const controller=new ApiReleaseController({runtime:h.simulation.runtime,store:()=>h.store,read:()=>readApiReleaseOperations(h.file)});
  const review:any=await controller.handle('/api-release/supersede-review?id='+h.old.id,'GET',{},context);
  const headers={'x-update-manager-review':review.body.challenge,'x-update-manager-api-consent':'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE'};
  const owner:any=await controller.handle('/api-release/supersede','POST',headers,{owner:{},valid:()=>true});expect(owner.body.reason).toBe('API_RECOVERY_CONFIRMATION_REQUIRED');
  const session:any=await controller.handle('/api-release/supersede','POST',headers,{...context,valid:()=>false});expect(session.body.reason).toBe('API_LOCAL_SESSION_REQUIRED');
  const blocked:any=await controller.handle('/api-release/supersede','POST',headers,context);expect(blocked.body.reason).toBe('API_SUPERSESSION_JOURNAL_BLOCKED');
  expect(h.original()).toBe(before);expect(h.journal.list()[0]?.administrativeDisposition).toBeUndefined();
 });
 it('appends UNKNOWN_SUPERSEDED without altering original status, uncertainty, claim, approval or scope',async()=>{
  const h=setup(),before=h.original();expect(await accept(h)).toMatchObject({state:'UNKNOWN_SUPERSEDED',installation:'NOT_STARTED'});
  expect(h.original()).toBe(before);expect(h.journal.inspect(h.old.id)).toMatchObject({status:'STOPPED',steps:[{kind:'SIGNAL',outcome:'UNKNOWN'}]});
  expect(h.journal.list()[0]).toMatchObject({administrativeDisposition:'UNKNOWN_SUPERSEDED',supersededBy:h.next});
  const db=new DatabaseSync(h.file,{readOnly:true});try{expect(isCompletedApiOperation(db,h.old.id)).toBe(false);expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(5);
   expect(db.prepare('PRAGMA quick_check').get()?.quick_check).toBe('ok');expect(db.prepare('SELECT count(*) n FROM api_release_supersessions').get()?.n).toBe(1)}finally{db.close()}
  expect(h.simulation.calls()).toEqual(['SUPERSESSION_READ']);
 });
 it('allows one new generation-bound native operation, keeps the original fence and never signals either generation',async()=>{
  const h=setup();await accept(h);const sessionExpiresAt=Date.now()+25*60000;
  const review:any=await h.coordinator.prepare(()=>true,sessionExpiresAt);expect(review.state).toBe('REVIEW_REQUIRED');
  const op=await h.coordinator.confirm(review.challenge,'API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED',()=>true,Date.now(),sessionExpiresAt);
  expect(()=>h.journal.prepare(h.next,'f'.repeat(64),'c'.repeat(64),Date.now()+60000)).toThrow('API_OPERATION_BLOCKED');
  expect((await h.coordinator.execute(op.id,()=>true,sessionExpiresAt)).state).toBe('VERIFIED_SUCCESS');
  expect(h.simulation.calls().filter(c=>c==='REMOVE')).toHaveLength(1);expect(h.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);expect(h.simulation.calls()).not.toContain('SIGNAL');
  expect(h.journal.list()).toHaveLength(2);expect(h.journal.inspect(h.old.id)?.status).toBe('STOPPED');
 });
 it('retains recovery across restart and blocks a changed successor replica',async()=>{
  const h=setup();await accept(h);h.store.close();const reopened=new DevtestApprovalStore(h.file);stores.push(reopened);
  const same=new ApiExecutionCoordinator(reopened.apiOnly(),h.simulation.runtime);expect((await same.prepare(()=>true,Date.now()+25*60000)).state).toBe('REVIEW_REQUIRED');
  const changed={...h.next,instanceId:'66666666-6666-4666-8666-666666666666',process:{kind:'RAILWAY_NATIVE_V1' as const,instanceId:'66666666-6666-4666-8666-666666666666'}};
  const other=new ApiExecutionCoordinator(reopened.apiOnly(),createApiRuntimeSimulation(changed).runtime);
  expect((await other.prepare(()=>true)).state).toBe('BLOCKED');expect(readApiReleaseOperations(h.file).operations[0]?.administrativeDisposition).toBe('UNKNOWN_SUPERSEDED');
 });
 it('requires a fresh review, exact consent and a valid session, with no automatic continuation',async()=>{
  vi.useFakeTimers();const h=setup(),before=h.original(),r:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);
  expect(()=>h.coordinator.confirmSupersession(r.challenge,'yes',()=>true)).toThrow();expect(h.original()).toBe(before);
  const stale:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);await vi.advanceTimersByTimeAsync(31000);
  expect(()=>h.coordinator.confirmSupersession(stale.challenge,'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE',()=>true)).toThrow();
  const invalid:any=await h.coordinator.reviewSupersession(h.old.id,()=>true);
  expect(()=>h.coordinator.confirmSupersession(invalid.challenge,'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE',()=>false)).toThrow();expect(h.original()).toBe(before);
 });
 it('does not accept absent generation proof or replay an administrative confirmation',async()=>{
  const h=setup(),none=new ApiExecutionCoordinator(h.journal,createApiRuntimeSimulation(h.next).runtime);
  expect((await none.reviewSupersession(h.old.id,()=>true)).state).toBe('BLOCKED');
  await accept(h);expect((await h.coordinator.reviewSupersession(h.old.id,()=>true)).state).toBe('BLOCKED');
  expect(()=>h.journal.supersedeUnknown(h.proof(),'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE')).toThrow();
 });
 it.each(['same_deployment','same_replica','business','old_exit','evidence','storage','protocol','too_early'])('refuses %s and leaves every original row unchanged',issue=>{
  const h=setup(),proof:any=h.proof(),before=h.original();
  if(issue==='same_deployment')proof.nextBaseline={...proof.nextBaseline,deploymentId:h.old.baseline.deploymentId};
  if(issue==='same_replica')proof.nextBaseline={...proof.nextBaseline,instanceId:h.old.baseline.instanceId,process:{kind:'RAILWAY_NATIVE_V1',instanceId:h.old.baseline.instanceId}};
  if(issue==='business')proof.unusedBusiness=false;if(issue==='old_exit')proof.oldExited=false;if(issue==='evidence')proof.previousEvidenceHash='f'.repeat(64);
  if(issue==='storage')proof.nextBaseline={...proof.nextBaseline,storageObjects:1};if(issue==='protocol')proof.nextBaseline=h.old.baseline;
  if(issue==='too_early')proof.observedAt=h.old.startBy+1000;
  expect(()=>h.journal.supersedeUnknown(proof,'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE')).toThrow();expect(h.original()).toBe(before);
  const db=new DatabaseSync(h.file,{readOnly:true});try{expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='api_release_supersessions'").get()?.n).toBe(0)}finally{db.close()}
 });
 it('refuses any downstream stage and never turns a historical operation into VERIFIED_SUCCESS',()=>{
  const h=setup(true),before=h.original();expect(()=>h.journal.supersedeUnknown(h.proof(),'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE')).toThrow();expect(h.original()).toBe(before);
 });
 it('records cold-stop evidence explicitly without inventing oldExited=true or changing original rows',()=>{
  const h=setup(),before=h.original(),at=Date.now(),proof:any=h.proof();delete proof.oldExited;
  proof.oldColdStop={kind:'RAILWAY_COLD_STOP_COMPOSITE_V1',operationId:h.old.id,oldDeploymentId:h.old.baseline.deploymentId,oldInstanceId:h.old.baseline.instanceId,
   firstObservedAt:at-2000,observedAt:at-1000,stopAcknowledgedAt:at-60000,replacementDeploymentId:h.next.deploymentId,runningReplicas:0,graceful:false,processExitVerified:false,evidenceHash:'a'.repeat(64)};
  h.journal.supersedeUnknown(proof,'SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE');expect(h.original()).toBe(before);
  expect(h.journal.list()[0]?.administrativeDisposition).toBe('UNKNOWN_SUPERSEDED');
  const db=new DatabaseSync(h.file,{readOnly:true});try{const stored=JSON.parse(String(db.prepare('SELECT proof_json FROM api_release_supersessions').get()?.proof_json));
   expect(stored.oldExited).toBeUndefined();expect(stored.oldColdStop).toMatchObject({graceful:false,processExitVerified:false});}finally{db.close()}
 });
});
