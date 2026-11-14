import { randomBytes } from 'node:crypto';
import { commercialBaseline, commercialConfigurationDigest as digest, commercialTarget as t, inspectCommercialConfigurationSettings } from './commercial-iphone-policy';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { inspectReadonlyStagedChanges, MigrationFailure, type MigrationProvider, type MigrationReview, type MigrationSaved, type DevtestConfigMigration } from './devtest-web-config-migration';

// One approved configuration change. No caller-supplied target, patch or release.
export const COMMERCIAL_CONFIG_SETTINGS = Object.freeze({rootDirectory:'/', startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile', healthcheckPath:'/', healthcheckTimeout:60, restartPolicyMaxRetries:3});
export const COMMERCIAL_CONFIG_PATCH = Object.freeze({services:Object.freeze({[t.webServiceId]:Object.freeze({source:Object.freeze({rootDirectory:'/'}),deploy:Object.freeze({startCommand:COMMERCIAL_CONFIG_SETTINGS.startCommand,healthcheckPath:'/',healthcheckTimeout:60,restartPolicyMaxRetries:3})})})});
const webId='05f2bac2-e1fc-4941-86e8-41f5719069dd', apiId='7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8';
const object=(v:any):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const same=(a:unknown,b:unknown)=>digest(a)===digest(b);
const fail=(code:ConstructorParameters<typeof MigrationFailure>[0]):never=>{throw new MigrationFailure(code);};
type Snapshot={config:Record<string,any>;web:Record<string,any>;api:Record<string,any>;patch:Record<string,any>;patchId:string|null;deployments:unknown[]};
const changedFields=new Set(['ROOT_DIRECTORY','START_COMMAND','HEALTHCHECK_PATH','HEALTHCHECK_TIMEOUT','RESTART_RETRIES']);

function snapshot(raw:any,applying=false):Snapshot {
  const baseline=commercialBaseline(raw),d=raw?.data;
  if(!baseline||baseline.web.id!==webId||baseline.api.id!==apiId)fail('WRONG_TARGET');
  const config=d.environment.config,w=config?.services?.[t.webServiceId];
  if(!object(config)||!object(config.services)||!object(w)||!object(config.services[t.apiServiceId])||!object(w.source)||!object(w.build)||!object(w.deploy))fail('INVALID_RESPONSE');
  if(w.source.repo!=='BogdanCruceru/barrels-hub'||w.source.branch!=='commercial/v20-tls-release-20261105'||Object.hasOwn(w.source,'commitSha')&&w.source.commitSha!==COMMERCIAL_IPHONE.baseline)fail('WRONG_TARGET');
  const check=inspectCommercialConfigurationSettings(w,d.web,baseline!.web,new Date().toISOString());
  if(check.checks.length!==11||check.checks.some(c=>!changedFields.has(c.field)&&c.status!=='PASS'))fail('UNAUTHORIZED_CHANGESET');
  let staged=d.environmentStagedChanges;
  if(applying&&object(staged)&&staged.status==='APPLYING')staged={...staged,status:'STAGED'};
  const state=inspectReadonlyStagedChanges({...d,environmentStagedChanges:staged},t.environmentId);
  const patch=state==='EMPTY'?{}:copy(staged.patch);
  // Reuse the same known-empty map normalization as the staged interpreter.
  for(const key of ['services','sharedVariables','volumes','buckets','groups'])if(object(patch[key])&&!Object.keys(patch[key]).length)delete patch[key];
  const edges=d.deployments?.edges;
  if(!Array.isArray(edges)||!edges.length||edges.length>50)fail('INVALID_RESPONSE');
  let previous=Infinity;
  const deployments=edges.map((e:any)=>{
    const n=e?.node,time=typeof n?.createdAt==='string'?Date.parse(n.createdAt):NaN;
    if(!object(n)||typeof n.id!=='string'||!(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/).test(n.id)||n.environmentId!==t.environmentId||![t.webServiceId,t.apiServiceId].includes(n.serviceId)||!Number.isFinite(time)||time>previous||!['SUCCESS','REMOVED','FAILED','CRASHED','SKIPPED','SLEEPING'].includes(n.status))fail('DEPLOYMENT_CHANGED');
    previous=time;return copy(n);
  });
  const ids=deployments.map((n:any)=>n.id);
  if(new Set(ids).size!==ids.length||!ids.includes(webId)||!ids.includes(apiId))fail('INVALID_RESPONSE');
  return {config:copy(config),web:copy(d.web),api:copy(d.api),patch,patchId:state==='EMPTY'?null:staged.id,deployments};
}
function initial(s:Snapshot){
  const w=s.config.services[t.webServiceId];
  if(Object.hasOwn(w.source,'rootDirectory')||['startCommand','healthcheckPath','healthcheckTimeout','restartPolicyMaxRetries'].some(k=>Object.hasOwn(w.deploy,k)))fail('CHANGESET_CHANGED');
  if(['rootDirectory','startCommand','healthcheckPath','healthcheckTimeout'].some(k=>s.web[k]!==null)||s.web.restartPolicyMaxRetries!==10)fail('CHANGESET_CHANGED');
  const checks=inspectCommercialConfigurationSettings(w,s.web,s.web.activeDeployments[0],new Date().toISOString()).checks;
  if(checks.some(c=>changedFields.has(c.field)&&c.status!==(c.field==='RESTART_RETRIES'?'MISMATCH':'MISSING_EVIDENCE')))fail('CHANGESET_CHANGED');
}
function merged(s:Snapshot){
  const c=copy(s.config),w=c.services[t.webServiceId];
  w.source.rootDirectory='/';Object.assign(w.deploy,COMMERCIAL_CONFIG_PATCH.services[t.webServiceId]!.deploy);return c;
}
function unchanged(a:Snapshot,b:Snapshot){
  if(!same(a.config,b.config)||!same(a.web,b.web)||!same(a.api,b.api)||!same(a.deployments,b.deployments))fail('CHANGESET_CHANGED');
}

/** Same bounded review/stage/save protocol as DevTest, with a separate fixed
 * target, baseline and five-field policy. All state is transient; no SQLite. */
export function createCommercialConfigMigration(provider:MigrationProvider,valid:()=>boolean,clock=Date.now):DevtestConfigMigration {
  let busy=false,uncertain=false,finished=false;
  let review:{id:string;expires:number;action:'STAGE'|'SAVE';hash:string}|undefined;
  const check=()=>{if(!valid())fail('SESSION_REQUIRED');if(finished)fail('ALREADY_SAVED');if(uncertain)fail('RESULT_UNCERTAIN');};
  const read=async()=>{check();const s=snapshot(await provider.read());check();return s;};
  const issue=(s:Snapshot,action:'STAGE'|'SAVE'):MigrationReview=>{
    review={id:randomBytes(32).toString('hex'),expires:clock()+60000,action,hash:digest(s)};
    return Object.freeze({state:'REVIEWED',action,reviewId:review.id,expiresAt:review.expires,patchId:s.patchId??'',settings:Object.freeze({...COMMERCIAL_CONFIG_SETTINGS,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,baseline:COMMERCIAL_IPHONE.baseline,candidate:COMMERCIAL_IPHONE.candidate}),authorizedToDeploy:false});
  };
  const consume=(id:string,action:'STAGE'|'SAVE')=>{const r=review;review=undefined;if(!r||r.id!==id||r.action!==action||clock()>=r.expires)fail('REVIEW_EXPIRED');return r!;};
  const exclusive=async<T>(work:()=>Promise<T>)=>{
    if(busy)fail('BUSY');busy=true;
    try{check();return await work();}catch(e){review=undefined;if(uncertain&&!(e instanceof MigrationFailure&&['CHANGESET_CHANGED','DEPLOYMENT_CHANGED','UNAUTHORIZED_CHANGESET'].includes(e.code)))fail('RESULT_UNCERTAIN');if(e instanceof MigrationFailure)throw e;return fail('PROVIDER_UNAVAILABLE');}finally{busy=false;}
  };
  return Object.freeze({
    inspect:()=>exclusive(async()=>{
      review=undefined;const s=await read();initial(s);
      if(!s.patchId)return issue(s,'STAGE');
      if(!same(s.patch,COMMERCIAL_CONFIG_PATCH))fail('UNAUTHORIZED_CHANGESET');
      return issue(s,'SAVE');
    }),
    stage:(id:string)=>exclusive(async()=>{
      const r=consume(id,'STAGE'),before=await read();initial(before);
      if(digest(before)!==r.hash)fail('CHANGESET_CHANGED');if(before.patchId)fail('UNAUTHORIZED_CHANGESET');if(clock()>=r.expires)fail('REVIEW_EXPIRED');
      uncertain=true;const receipt:any=await provider.stage();
      if(!valid()||!object(receipt)||Object.hasOwn(receipt,'errors')||receipt.data?.environmentStageChanges?.status!=='STAGED')fail('RESULT_UNCERTAIN');
      const after=snapshot(await provider.read());if(!valid())fail('RESULT_UNCERTAIN');unchanged(before,after);
      if(!after.patchId||receipt.data.environmentStageChanges.id!==after.patchId||!same(after.patch,COMMERCIAL_CONFIG_PATCH))fail('UNAUTHORIZED_CHANGESET');
      uncertain=false;return issue(after,'SAVE');
    }),
    save:(id:string)=>exclusive(async()=>{
      const r=consume(id,'SAVE'),before=await read();initial(before);
      if(digest(before)!==r.hash)fail('CHANGESET_CHANGED');if(!before.patchId||!same(before.patch,COMMERCIAL_CONFIG_PATCH))fail('UNAUTHORIZED_CHANGESET');if(clock()>=r.expires)fail('REVIEW_EXPIRED');
      const expected=merged(before),expectedWeb={...before.web,...COMMERCIAL_CONFIG_SETTINGS};
      uncertain=true;const receipt:any=await provider.commit();
      if(!valid()||!object(receipt)||Object.hasOwn(receipt,'errors')||typeof receipt.data?.environmentPatchCommitStaged!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(receipt.data.environmentPatchCommitStaged))fail('RESULT_UNCERTAIN');
      for(let attempt=0;attempt<5;attempt++){
        const after=snapshot(await provider.read(),true);if(!valid())fail('RESULT_UNCERTAIN');
        if(!same(before.api,after.api)||!same(before.deployments,after.deployments)||!same(before.web.activeDeployments,after.web.activeDeployments))fail('DEPLOYMENT_CHANGED');
        if(!after.patchId&&same(expected,after.config)&&same(expectedWeb,after.web)){
          uncertain=false;finished=true;
          return Object.freeze({state:'SAVED_WITHOUT_DEPLOYMENT',webDeploymentId:webId,webSha:COMMERCIAL_IPHONE.baseline,api:'UNCHANGED',newDeployments:0,staged:'EMPTY',authorizedToDeploy:false}) satisfies MigrationSaved;
        }
        if(before.patchId!==after.patchId||!same(before.patch,after.patch)||!same(before.config,after.config)||!same(before.web,after.web))fail('RESULT_UNCERTAIN');
        if(attempt<4)await new Promise<void>(r=>setTimeout(r,250));
      }
      return fail('RESULT_UNCERTAIN');
    }),
  });
}
