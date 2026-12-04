import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevtestApprovalStore, readDevtestPendingOperations } from './devtest-approval-store';
import { ApiExecutionCoordinator, API_REQUIRED_CHECKS } from './api-execution-coordinator';
import { COMMERCIAL_API_BEGIN as p, type ApiBaseline } from './api-release-profile';
import { createApiRuntimeSimulation } from './api-maintenance-runtime';
import { createOperationalReleaseCatalog } from './operational-release-catalog';
import { catalogApiRelease } from './catalog-api-release';
import { consumeApiMutationPermit } from './api-release-journal';
import type { ReleaseManifest } from './release-manifest';

export const syntheticApiBaseline = (): ApiBaseline => ({
  deploymentId:'11111111-1111-4111-8111-111111111111',instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,
  webDeploymentId:'33333333-3333-4333-8333-333333333333',webSha:p.web,configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),
  process:{pid:9,startTicks:'123',executable:'/opt/node/22/bin/node',cwd:'/app/apps/api',argv:['node','dist/main.js']},
});
const roots:string[]=[], stores:DevtestApprovalStore[]=[];
afterEach(()=>{vi.useRealTimers();for(const s of stores.splice(0))try{s.close()}catch{};for(const d of roots.splice(0)){
  const allowed = ['um-api-', 'barrels-catalog-lab-'].some(prefix => resolve(d).startsWith(resolve(tmpdir()) + sep + prefix));
  if (!allowed) throw Error('cleanup target');rmSync(d,{recursive:true,force:true});}});
function setup(options:Parameters<typeof createApiRuntimeSimulation>[1]={}){
 const root=mkdtempSync(join(tmpdir(),'um-api-'));roots.push(root);const file=join(root,'temporary.sqlite');
 const store=new DevtestApprovalStore(file,{newVersion:5});stores.push(store);store.apiOnly().enable('ENABLE_API_JOURNAL_V1');
 const simulation=createApiRuntimeSimulation(syntheticApiBaseline(),options);
 const coordinator=new ApiExecutionCoordinator(store.apiOnly(),simulation.runtime);
 return {file,store,simulation,coordinator};
}
async function approved(s:ReturnType<typeof setup>){
 const review:any=await s.coordinator.prepare(()=>true);expect(review.state).toBe('REVIEW_REQUIRED');
 return s.coordinator.confirm(review.challenge,'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED',()=>true);
}
const manifestFor = (targetId: string): ReleaseManifest => {
  const baseline = { apiSha: "1".repeat(40), webSha: "2".repeat(40), schema: { origin: "LEGACY" as const, version: 23 } };
  const ref = `refs/heads/candidate/api/${targetId}/lab`;
  return {
    version: 2, targetId, releaseId: "catalog-api-lab", title: "Synthetic API update", description: "Test exact API binding",
    repository: "BogdanCruceru/barrels-hub", ref, sourceSha: "3".repeat(40),
    baseline, candidate: { ...baseline, apiSha: "3".repeat(40) }, rollback: baseline,
    migration: null, updateClass: "API_ONLY", affectedServices: ["API"], compatibilityProfile: "API_REVIEW_V1",
    evidenceRefs: { compatibility: "comparison", recovery: "checkpoint" }, recoveryProfile: "CODE_ROLLBACK_V1", postChecks: ["API_READY"],
  };
};
it('does not allow a laboratory journal permit to cross into an operational API transport', () => {
  const store = DevtestApprovalStore.openCatalogLaboratory();
  stores.push(store);
  const journal = store.apiOnly(); journal.enable('ENABLE_API_JOURNAL_V1');
  const offer = catalogApiRelease(manifestFor('development-test'))!;
  const baseline = syntheticApiBaseline();
  const operation = journal.prepare({ ...baseline, apiSha: offer.baseline, webSha: offer.web, storageObjects: 4,
    process: { kind: 'RAILWAY_NATIVE_V1', instanceId: baseline.instanceId } }, 'e'.repeat(64), 'c'.repeat(64), 0, Date.now(), offer);
  const permit = journal.claim(operation.id, 'REMOVE');
  const exact = journal.inspect(operation.id)!;
  expect(consumeApiMutationPermit(permit, exact, 'REMOVE', true)).toBe(false);
  expect(consumeApiMutationPermit(permit, exact, 'REMOVE')).toBe(true);
});

async function catalogSetup(targetId: string, options: Parameters<typeof createApiRuntimeSimulation>[1] = {}) {
  const manifest = manifestFor(targetId);
  const catalog = createOperationalReleaseCatalog(async location => ({
    ...location, revision: "a".repeat(40), contents: JSON.stringify({ version: 1, offers: [{ id: manifest.releaseId, manifest }] }),
  }));
  const preparation = await catalog.prepareApi(targetId, manifest.releaseId);
  expect(preparation?.authorizedToDeploy).toBe(false);
  const offer = preparation!.offer;
  const baseline = { ...syntheticApiBaseline(), apiSha: offer.baseline, webSha: offer.web, storageObjects: 4 };
  const observed: ApiBaseline = { ...baseline, process: { kind: "RAILWAY_NATIVE_V1", instanceId: baseline.instanceId } };
  const root = mkdtempSync(join(tmpdir(), 'barrels-catalog-lab-'));
  roots.push(root);
  const file = join(root, "catalog-lab.sqlite");
  const store = DevtestApprovalStore.openCatalogLaboratory(file);
  stores.push(store);
  store.apiOnly().enable("ENABLE_API_JOURNAL_V1");
  const simulation = createApiRuntimeSimulation(observed, { ...options, catalog: offer });
  return { file, store, offer, observed, simulation, coordinator: new ApiExecutionCoordinator(store.apiOnly(), simulation.runtime, offer) };
}
describe("manifest-bound API catalog in the existing journal laboratory", () => {
  it.each(["development-test", "commercial", "client-production"])("keeps one exact confirmation and reconciles %s after reopening", async target => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = await catalogSetup(target, { postcheck: "FAILED" });
    const yes = () => true;
    const review = await s.coordinator.prepare(yes);
    expect(review).toMatchObject({ state: "REVIEW_REQUIRED", targetId: target, expiresAt: null, manifestDigest: s.offer.manifestDigest });
    if (!("challenge" in review)) throw Error("No simulated API approval");
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    const operation = await s.coordinator.confirm(review.challenge, "API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED", yes);
    expect(operation).toMatchObject({ windowEnds: 0, targetId: target, manifestDigest: s.offer.manifestDigest, candidate: s.offer.candidate });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    expect(await s.coordinator.execute(operation.id, yes)).toMatchObject({ state: "RECONCILIATION_REQUIRED" });
    expect(s.simulation.calls().filter(call => call === "DISPATCH")).toEqual(["DISPATCH"]);
    s.store.close();
    const reopened = DevtestApprovalStore.openCatalogLaboratory(s.file);
    stores.push(reopened);
    const runtime = createApiRuntimeSimulation(s.observed, { catalog: s.offer });
    const coordinator = new ApiExecutionCoordinator(reopened.apiOnly(), runtime.runtime, s.offer);
    const changed = catalogApiRelease({ ...s.offer.manifest, title: "Changed after approval" })!;
    const changedCoordinator = new ApiExecutionCoordinator(reopened.apiOnly(), runtime.runtime, changed);
    expect(await changedCoordinator.reconcile(operation.id, yes)).toMatchObject({ state: "BLOCKED" });
    expect(await coordinator.execute(operation.id, yes)).toMatchObject({ state: "BLOCKED" });
    expect(await coordinator.reconcile(operation.id, yes)).toMatchObject({ state: "VERIFIED_SUCCESS", mode: "SIMULATED", authorizedToDeploy: false });
    expect(runtime.calls()).toEqual(["POSTCHECK"]);
  });
  it("binds the paired order and rejects migrations and cross-instance refs", () => {
    const manifest = manifestFor("client-production");
    const paired: ReleaseManifest = {
      ...manifest, candidate: { ...manifest.candidate, webSha: "4".repeat(40) },
      affectedServices: ["API", "WEB"], updateClass: "API_AND_WEB", compatibilityProfile: "API_WEB_REVIEW_V1",
      serviceRefs: { API: manifest.ref, WEB: "refs/heads/candidate/web/client-production/lab" },
    };
    expect(catalogApiRelease(paired)).toMatchObject({
      installOrder: ["API", "WEB"], rollbackOrder: ["WEB", "API"],
      compatibilityPairs: [
        { apiSha: paired.candidate.apiSha, webSha: paired.baseline.webSha },
        { apiSha: paired.candidate.apiSha, webSha: paired.candidate.webSha },
      ],
    });
    expect(catalogApiRelease({ ...paired, migration: { versions: [24] } })).toBeNull();
    expect(catalogApiRelease({ ...paired, serviceRefs: { WEB: "refs/heads/candidate/web/commercial/lab" } })).toBeNull();
  });
  it("reports pre-dispatch blocking and keeps uncertain dispatch fenced", async () => {
    const s = await catalogSetup("development-test", { boundary: "REMOVE" });
    const yes = () => true;
    const review = await s.coordinator.prepare(yes);
    if (!("challenge" in review)) throw Error("No simulated API approval");
    const operation = await s.coordinator.confirm(review.challenge, "API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED", yes);
    expect(await s.coordinator.execute(operation.id, yes)).toMatchObject({ state: "NOT_SENT" });
    expect(s.store.apiOnly().inspect(operation.id)?.steps).toEqual([]);
    const uncertain = createApiRuntimeSimulation(s.observed, { catalog: s.offer, dispatch: "UNKNOWN" });
    const coordinator = new ApiExecutionCoordinator(s.store.apiOnly(), uncertain.runtime, s.offer);
    expect(await coordinator.execute(operation.id, yes)).toMatchObject({ state: "RECONCILIATION_REQUIRED" });
    expect(await coordinator.reconcile(operation.id, yes)).toMatchObject({ state: "RECONCILIATION_REQUIRED" });
    expect(uncertain.calls().filter(call => call === "DISPATCH")).toEqual(["DISPATCH"]);
    const nonLab = setup().store;
    expect(() => new ApiExecutionCoordinator(nonLab.apiOnly(), uncertain.runtime, s.offer)).toThrow("API_CATALOG_LAB_REQUIRED");
  });
});
describe('API coordinator — sealed simulations and temporary SAME SQLite journal',()=>{
 it('orders one signal, COMPLETE/0/0 and EXITED, removal, then one exact API dispatch',async()=>{
  const s=setup(),op=await approved(s);const result=await s.coordinator.execute(op.id,()=>true);
  expect(result).toMatchObject({state:'VERIFIED_SUCCESS',mode:'SIMULATED',reason:'SIMULATED_RESULT_ONLY',authorizedToDeploy:false});
  expect(s.simulation.calls()).toEqual(['PREFLIGHT','PREFLIGHT','SIGNAL','DRAIN','BOUNDARY_REMOVE','REMOVE','REMOVED','BOUNDARY_DISPATCH','DISPATCH','POSTCHECK']);
  expect(s.store.apiOnly().inspect(op.id)).toMatchObject({status:'VERIFIED_SUCCESS',candidate:p.candidate});
  const db=new DatabaseSync(s.file,{readOnly:true});try{
   expect(db.prepare('SELECT count(*) AS n FROM approvals').get()?.n).toBe(1);
   expect(db.prepare('SELECT count(*) AS n FROM attempts').get()?.n).toBe(1);
   expect(db.prepare('SELECT count(*) AS n FROM api_release_steps').get()?.n).toBe(3);
   expect(db.prepare('SELECT count(*) AS n FROM api_release_events').get()?.n).toBe(1);
  }finally{db.close()}
  expect(readDevtestPendingOperations(s.file).status).toBe('AVAILABLE');
 });
 it.each(API_REQUIRED_CHECKS)('blocks missing %s evidence before approval or any effect',async missing=>{
  const s=setup({missing});expect(await s.coordinator.prepare(()=>true)).toMatchObject({state:'BLOCKED'});
  expect(s.store.apiOnly().list()).toHaveLength(0);expect(s.simulation.calls()).toEqual(['PREFLIGHT']);
 });
 it('does not accept JSON as a runtime or an unconfirmed/expired maintenance window',async()=>{
  const s=setup();expect(()=>new ApiExecutionCoordinator(s.store.apiOnly(),{mode:'LIVE',trusted:()=>true} as any)).toThrow('API_RUNTIME_UNTRUSTED');
  const review:any=await s.coordinator.prepare(()=>true);
  await expect(s.coordinator.confirm(review.challenge,'yes',()=>true)).rejects.toThrow('API_CONFIRMATION_BLOCKED');
  const next:any=await s.coordinator.prepare(()=>true);
  await expect(s.coordinator.confirm(next.challenge,'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED',()=>false)).rejects.toThrow('API_LOCAL_SESSION_REQUIRED');
  const last:any=await s.coordinator.prepare(()=>true);
  await expect(s.coordinator.confirm(last.challenge,'MAINTENANCE_WINDOW_OPEN_AND_RECOVERY_LIMITS_ACCEPTED',()=>true,Date.now()+31000)).rejects.toThrow('API_CONFIRMATION_EXPIRED');
 });
 it.each(['UNKNOWN','THROW'] as const)('stops on SIGTERM %s without Remove or deployment',async signal=>{
  const s=setup({signal}),op=await approved(s);expect(await s.coordinator.execute(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});
  expect(s.simulation.calls().filter(c=>['SIGNAL','REMOVE','DISPATCH'].includes(c))).toEqual(['SIGNAL']);
  expect(s.store.apiOnly().inspect(op.id)?.steps[0]).toMatchObject({kind:'SIGNAL',outcome:'UNKNOWN'});
 });
 it.each(['INCOMPLETE','RELAUNCH','THROW'] as const)('stops on drain/exit %s before replacement workers can start',async drain=>{
  const s=setup({drain}),op=await approved(s);expect(await s.coordinator.execute(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});
  expect(s.simulation.calls()).not.toContain('REMOVE');expect(s.simulation.calls()).not.toContain('DISPATCH');
 });
 it.each(['REMOVE','DISPATCH'] as const)('revalidates identity/configuration/old generations before %s',async boundary=>{
  const s=setup({boundary}),op=await approved(s);expect(await s.coordinator.execute(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});
  expect(s.simulation.calls()).not.toContain(boundary);
 });
 it('never retries an uncertain Remove',async()=>{
  const s=setup({remove:'UNKNOWN'}),op=await approved(s);await s.coordinator.execute(op.id,()=>true);await s.coordinator.execute(op.id,()=>true);
  expect(s.simulation.calls().filter(c=>c==='REMOVE')).toHaveLength(1);expect(s.simulation.calls()).not.toContain('DISPATCH');
 });
 it.each(['UNKNOWN','THROW'] as const)('persists dispatch %s and reconciles with reads only, without a second dispatch',async dispatch=>{
  const s=setup({dispatch}),op=await approved(s);await s.coordinator.execute(op.id,()=>true);s.store.close();
  const reopened=new DevtestApprovalStore(s.file);stores.push(reopened);const fresh=createApiRuntimeSimulation(syntheticApiBaseline());
  const manager=new ApiExecutionCoordinator(reopened.apiOnly(),fresh.runtime);
  expect(await manager.execute(op.id,()=>true)).toMatchObject({state:'BLOCKED'});
  expect(await manager.reconcile(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});
  expect(fresh.calls()).toEqual(['DIAGNOSE']);
  expect(s.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);
  expect(reopened.apiOnly().inspect(op.id)?.steps.find(s=>s.kind==='DISPATCH')?.outcome).toBe('UNKNOWN');
 });
 it.each(['SIGNAL','REMOVE','DISPATCH'] as const)('survives a crash after the durable %s claim and never replays it',async step=>{
  const s=setup(),op=await approved(s);const journal=s.store.apiOnly();journal.claim(op.id,'SIGNAL');
  if(step!=='SIGNAL'){journal.confirm(op.id,'SIGNAL');journal.claim(op.id,'REMOVE')}
  if(step==='DISPATCH'){journal.confirm(op.id,'REMOVE');journal.claim(op.id,'DISPATCH')}
  s.store.close();const reopened=new DevtestApprovalStore(s.file);stores.push(reopened);
  const fresh=createApiRuntimeSimulation(syntheticApiBaseline()),manager=new ApiExecutionCoordinator(reopened.apiOnly(),fresh.runtime);
  expect(await manager.execute(op.id,()=>true)).toMatchObject({state:'BLOCKED'});await manager.reconcile(op.id,()=>true);
  expect(fresh.calls()).toEqual(['DIAGNOSE']);expect(reopened.apiOnly().inspect(op.id)?.steps.find(s=>s.kind===step)?.outcome).toBe('RECORDED');
 });
 it('reconciles a known receipt after restart and window expiry, without deployment or duplicate success history',async()=>{
  const s=setup({postcheck:'FAILED'}),op=await approved(s);expect(await s.coordinator.execute(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});s.store.close();
  vi.useFakeTimers();vi.setSystemTime(op.windowEnds+60000);
  const reopened=new DevtestApprovalStore(s.file);stores.push(reopened);const fresh=createApiRuntimeSimulation(syntheticApiBaseline()),manager=new ApiExecutionCoordinator(reopened.apiOnly(),fresh.runtime);
  expect(await manager.reconcile(op.id,()=>true)).toMatchObject({state:'VERIFIED_SUCCESS',mode:'SIMULATED'});
  expect(await manager.reconcile(op.id,()=>true)).toMatchObject({state:'VERIFIED_SUCCESS'});expect(fresh.calls()).toEqual(['POSTCHECK','POSTCHECK']);
  const db=new DatabaseSync(s.file,{readOnly:true});try{expect(db.prepare('SELECT count(*) AS n FROM api_release_events').get()?.n).toBe(1)}finally{db.close()}
 });
 it('rejects concurrent execution and preserves a single signal/dispatch',async()=>{
  const s=setup(),op=await approved(s);const results=await Promise.all([s.coordinator.execute(op.id,()=>true),s.coordinator.execute(op.id,()=>true)]);
  expect(results.map(r=>r.state).sort()).toEqual(['BLOCKED','VERIFIED_SUCCESS']);
  expect(s.simulation.calls().filter(c=>c==='SIGNAL')).toHaveLength(1);expect(s.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);
 });
 it.each(['authenticated','workers','configuration','webUnchanged','oldRemoved','singleGeneration'] as const)('does not certify a release with unconfirmed %s',async postFailure=>{
  const s=setup({postFailure}),op=await approved(s);expect(await s.coordinator.execute(op.id,()=>true)).toMatchObject({state:'RECONCILIATION_REQUIRED'});
  expect(s.store.apiOnly().inspect(op.id)?.status).toBe('STOPPED');expect(s.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);
 });
 it.each(['apiSha','webSha'] as const)('rejects a different %s baseline rather than inheriting Client assumptions',async field=>{
  const s=setup(),baseline={...syntheticApiBaseline(),[field]:'f'.repeat(40)},sim=createApiRuntimeSimulation(baseline);
  const manager=new ApiExecutionCoordinator(s.store.apiOnly(),sim.runtime);expect(await manager.prepare(()=>true)).toMatchObject({state:'BLOCKED'});expect(sim.calls()).toEqual(['PREFLIGHT']);
 });
 it('does not upgrade existing journals implicitly and requires explicit extension consent',()=>{
  const root=mkdtempSync(join(tmpdir(),'um-api-'));roots.push(root);const file=join(root,'old.sqlite');const store=new DevtestApprovalStore(file,{newVersion:5});stores.push(store);
  const before=readFileSync(file);expect(store.apiOnly().available()).toBe(false);expect(store.apiOnly().list()).toEqual([]);
  expect(readFileSync(file)).toEqual(before);expect(()=>store.apiOnly().enable('yes')).toThrow();
  store.apiOnly().enable('ENABLE_API_JOURNAL_V1');expect(store.apiOnly().available()).toBe(true);
 });
 it('shares Commercial locks with Web, while leaving another instance isolated',async()=>{
  const s=setup(),op=await approved(s);
  const baseline={apiSha:p.baseline,apiDeploymentId:syntheticApiBaseline().deploymentId,webSha:p.baseline,webDeploymentId:syntheticApiBaseline().webDeploymentId};
  expect(()=>s.store.recordWebOnlyOperation('commercial',p.web,Date.now()+60000,'e'.repeat(64),baseline)).toThrow('INTENT_BLOCKED');
  expect(()=>s.store.recordWebOnlyOperation('development-test','f'.repeat(40),Date.now()+60000,'e'.repeat(64),baseline)).not.toThrow();
  await s.coordinator.execute(op.id,()=>true);
  expect(()=>s.store.recordWebOnlyOperation('commercial',p.web,Date.now()+60000,'e'.repeat(64),baseline)).not.toThrow();
 });
});
