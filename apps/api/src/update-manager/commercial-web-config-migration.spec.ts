import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { COMMERCIAL_CONFIG_PATCH as patch, COMMERCIAL_CONFIG_SETTINGS as settings, createCommercialConfigMigration } from './commercial-web-config-migration';
import { commercialTarget as t } from './commercial-iphone-policy';
import { COMMERCIAL_IPHONE as release } from './commercial-iphone-preparation';
import { createCommercialMigrationProvider, checkCommercialProjectGrant } from './railway-oauth-transport';
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const webId='05f2bac2-e1fc-4941-86e8-41f5719069dd',apiId='7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8';
function fixture():any {
 const active=(id:string,serviceId:string)=>({serviceId,environmentId:t.environmentId,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:release.baseline,serviceManifest:{build:{builder:'DOCKERFILE',dockerfilePath:'/Dockerfile.web'},deploy:{restartPolicyMaxRetries:10}}}}]});
 return {data:{environment:{id:t.environmentId,projectId:t.projectId,config:{services:{
  [t.webServiceId]:{source:{repo:'BogdanCruceru/barrels-hub',branch:'commercial/v20-tls-release-20261105',commitSha:release.baseline},build:{builder:'DOCKERFILE',dockerfilePath:'/Dockerfile.web',buildCommand:''},deploy:{runtime:'V2',multiRegionConfig:{ams:{numReplicas:1}}},variables:{SYNTHETIC:{value:'opaque-encrypted-test-value'}}},
  [t.apiServiceId]:{deploy:{runtime:'V2'}},other:{variables:{KEEP:{value:'opaque-other-test-value'}}}}}},
  service:{id:t.webServiceId,projectId:t.projectId},apiService:{id:t.apiServiceId,projectId:t.projectId},
  web:{...active(webId,t.webServiceId),builder:'RAILPACK',dockerfilePath:'/Dockerfile.web',railwayConfigFile:null,buildCommand:'',preDeployCommand:[],rootDirectory:null,startCommand:null,healthcheckPath:null,healthcheckTimeout:null,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10},api:active(apiId,t.apiServiceId),environmentStagedChanges:null,
  deployments:{edges:[webId,apiId].map((id,i)=>({node:{id,environmentId:t.environmentId,serviceId:i?t.apiServiceId:t.webServiceId,status:'SUCCESS',createdAt:new Date(Date.UTC(2026,10,14)-i*1000).toISOString()}}))}}};
}
function setup(){
 let state=fixture(),valid=true,now=1000;
 const provider={read:vi.fn(async()=>copy(state)),stage:vi.fn(async()=>{state.data.environmentStagedChanges={id:'opaque:commercial-patch',environmentId:t.environmentId,status:'STAGED',patch:copy(patch)};return {data:{environmentStageChanges:{id:'opaque:commercial-patch',status:'STAGED'}}};}),commit:vi.fn(async()=>{
  const w=state.data.environment.config.services[t.webServiceId];w.source.rootDirectory='/';Object.assign(w.deploy,patch.services[t.webServiceId]!.deploy);Object.assign(state.data.web,settings);state.data.environmentStagedChanges=null;return {data:{environmentPatchCommitStaged:'synthetic-workflow-id'}};
 })};
 return {provider,control:createCommercialConfigMigration(provider,()=>valid,()=>now),get state(){return state;},set state(v:any){state=v;},set valid(v:boolean){valid=v;},set now(v:number){now=v;}};
}
describe('exact Commercial five-field staging and non-deploying save, synthetic provider only',()=>{
 it('matches the approved local proposal and preserves every unrelated field and historical deployment',async()=>{
  const proposal=JSON.parse(readFileSync(resolve('../../tools/update-manager-browser/commercial-iphone-settings.changeset.json'),'utf8'));expect(proposal.update).toEqual(settings);expect(proposal.target).toEqual({projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId});
  const x=setup(),before=copy(x.state),r=await x.control.inspect();expect(r.action).toBe('STAGE');expect(x.provider.stage).not.toHaveBeenCalled();
  const review=await x.control.stage(r.reviewId);expect(review.action).toBe('SAVE');expect(x.state.data.environment.config).toEqual(before.data.environment.config);expect(x.state.data.environmentStagedChanges.patch).toEqual(patch);
  expect(await x.control.save(review.reviewId)).toMatchObject({state:'SAVED_WITHOUT_DEPLOYMENT',api:'UNCHANGED',newDeployments:0,staged:'EMPTY',authorizedToDeploy:false});
  const after=x.state.data.environment.config.services;expect(after[t.apiServiceId]).toEqual(before.data.environment.config.services[t.apiServiceId]);expect(after.other).toEqual(before.data.environment.config.services.other);expect(after[t.webServiceId].build).toEqual(before.data.environment.config.services[t.webServiceId].build);expect(after[t.webServiceId].variables).toEqual(before.data.environment.config.services[t.webServiceId].variables);expect(x.state.data.web.activeDeployments).toEqual(before.data.web.activeDeployments);expect(x.state.data.deployments).toEqual(before.data.deployments);
  expect(x.provider.stage).toHaveBeenCalledOnce();expect(x.provider.commit).toHaveBeenCalledOnce();await expect(x.control.save(review.reviewId)).rejects.toMatchObject({code:'ALREADY_SAVED'});
  expect(JSON.stringify(review)).not.toContain('opaque-encrypted');
 });
 it('resumes only the exact already-staged five-field patch, without restaging',async()=>{
  const x=setup();x.state.data.environmentStagedChanges={id:'opaque:resume',environmentId:t.environmentId,status:'STAGED',patch:copy(patch)};
  const r=await x.control.inspect();expect(r.action).toBe('SAVE');await x.control.save(r.reviewId);expect(x.provider.stage).not.toHaveBeenCalled();
 });
 it.each(['manifest-conflict','manifest-current','history-id','history-date','native-sha'])('blocks unexplained before-state differences: %s',async mode=>{
  const x=setup();if(mode==='manifest-conflict')x.state.data.web.activeDeployments[0].meta.serviceManifest.deploy.restartPolicyMaxRetries=11;if(mode==='manifest-current')x.state.data.web.activeDeployments[0].meta.serviceManifest.deploy.startCommand=settings.startCommand;if(mode==='history-id')x.state.data.deployments.edges[0].node.id=[webId];if(mode==='history-date')x.state.data.deployments.edges[0].node.createdAt=42;if(mode==='native-sha')x.state.data.environment.config.services[t.webServiceId].source.commitSha=release.candidate;
  await expect(x.control.inspect()).rejects.toThrow();expect(x.provider.stage).not.toHaveBeenCalled();
 });
 it('binds the active deployment SHA even when source config omits its optional commit selector',async()=>{
  const x=setup();delete x.state.data.environment.config.services[t.webServiceId].source.commitSha;expect((await x.control.inspect()).action).toBe('STAGE');
 });
 it.each(['other-service','variable','extra-field','unknown-map','missing-field','wrong-target','wrong-api','source','wrong-before','incomplete','pending-deploy'])('blocks unapproved or incomplete %s evidence before any mutation',async mode=>{
  const x=setup();
  if(['other-service','variable','extra-field','unknown-map'].includes(mode)){const p:any=copy(patch);if(mode==='other-service')p.services[t.apiServiceId]={deploy:{healthcheckTimeout:60}};if(mode==='variable')p.sharedVariables={SYNTHETIC:{value:'fake'}};if(mode==='extra-field')p.services[t.webServiceId].deploy.restartPolicyType='ALWAYS';if(mode==='unknown-map')p.unknown={};x.state.data.environmentStagedChanges={id:'opaque:test',environmentId:t.environmentId,status:'STAGED',patch:p};}
  if(mode==='missing-field')delete x.state.data.environmentStagedChanges;
  if(mode==='wrong-target')x.state.data.environment.projectId='wrong';
  if(mode==='wrong-api')x.state.data.api.activeDeployments[0].meta.commitHash=release.candidate;
  if(mode==='source')x.state.data.environment.config.services[t.webServiceId].source.branch='other';
  if(mode==='wrong-before')x.state.data.web.restartPolicyMaxRetries=11;
  if(mode==='incomplete')delete x.state.data.web.healthcheckTimeout;
  if(mode==='pending-deploy')x.state.data.deployments.edges[0].node.status='DEPLOYING';
  await expect(x.control.inspect()).rejects.toThrow();expect(x.provider.stage).not.toHaveBeenCalled();expect(x.provider.commit).not.toHaveBeenCalled();
 });
 it.each(['stage','save'] as const)('rejects concurrent config changes immediately before %s',async action=>{
  const x=setup(),first=await x.control.inspect(),r=action==='save'?await x.control.stage(first.reviewId):first;
  x.state.data.environment.config.services.other.variables.KEEP.value='changed';
  await expect(x.control[action](r.reviewId)).rejects.toMatchObject({code:'CHANGESET_CHANGED'});expect(x.provider.commit).not.toHaveBeenCalled();if(action==='stage')expect(x.provider.stage).not.toHaveBeenCalled();
 });
 it.each(['stage','save'] as const)('consumes reviews, fences duplicates and stops after uncertain %s',async action=>{
  const x=setup(),first=await x.control.inspect(),r=action==='save'?await x.control.stage(first.reviewId):first;
  x.provider[action==='save'?'commit':'stage'].mockRejectedValueOnce(Error('synthetic-private-error'));
  await expect(x.control[action](r.reviewId)).rejects.toMatchObject({code:'RESULT_UNCERTAIN'});
  await expect(x.control.inspect()).rejects.toMatchObject({code:'RESULT_UNCERTAIN'});expect(x.provider[action==='save'?'commit':'stage']).toHaveBeenCalledOnce();
 });
 it.each(['expired','session','replayed'])('blocks %s reviews without mutation',async mode=>{
  const x=setup(),r=await x.control.inspect();if(mode==='expired')x.now=61001;if(mode==='session')x.valid=false;
  if(mode==='replayed'){await x.control.stage(r.reviewId);await expect(x.control.stage(r.reviewId)).rejects.toMatchObject({code:'REVIEW_EXPIRED'});expect(x.provider.stage).toHaveBeenCalledOnce();}
  else{await expect(x.control.stage(r.reviewId)).rejects.toThrow();expect(x.provider.stage).not.toHaveBeenCalled();}
 });
 it('blocks simultaneous operations and invalidates work when the owner session ends',async()=>{
  const x=setup();let release!:()=>void;x.provider.read.mockImplementationOnce(()=>new Promise(r=>{release=()=>r(copy(x.state));}));const reading=x.control.inspect();await expect(x.control.inspect()).rejects.toMatchObject({code:'BUSY'});x.valid=false;release();await expect(reading).rejects.toMatchObject({code:'SESSION_REQUIRED'});expect(x.provider.stage).not.toHaveBeenCalled();
 });
 it.each(['extra-stage','staging-mutated-saved','saved-extra-field','api-deployed','new-deployment','mirror-missing'])('does not report success after %s',async mode=>{
  const x=setup(),first=await x.control.inspect();
  if(mode==='extra-stage'||mode==='staging-mutated-saved'){const work=x.provider.stage.getMockImplementation()!;x.provider.stage.mockImplementationOnce(async()=>{const receipt=await work();if(mode==='extra-stage')x.state.data.environmentStagedChanges.patch.services[t.apiServiceId]={};else x.state.data.environment.config.services.other.changed=true;return receipt;});await expect(x.control.stage(first.reviewId)).rejects.toThrow();expect(x.provider.commit).not.toHaveBeenCalled();return;}
  const r=await x.control.stage(first.reviewId),work=x.provider.commit.getMockImplementation()!;x.provider.commit.mockImplementationOnce(async()=>{const receipt=await work();if(mode==='saved-extra-field')x.state.data.environment.config.services.other.changed=true;if(mode==='api-deployed')x.state.data.api.activeDeployments[0].id='11111111-1111-4111-8111-111111111111';if(mode==='new-deployment')x.state.data.deployments.edges.unshift({node:{...x.state.data.deployments.edges[0].node,id:'11111111-1111-4111-8111-111111111111'}});if(mode==='mirror-missing')x.state.data.web.healthcheckTimeout=null;return receipt;});await expect(x.control.save(r.reviewId)).rejects.toThrow();expect(x.provider.commit).toHaveBeenCalledOnce();await expect(x.control.inspect()).rejects.toThrow();
 });
 it('bounds asynchronous save readback and never repeats commit on timeout',async()=>{
  const x=setup(),first=await x.control.inspect(),r=await x.control.stage(first.reviewId);x.provider.commit.mockImplementationOnce(async()=>{x.state.data.environmentStagedChanges.status='APPLYING';return {data:{environmentPatchCommitStaged:'pending-workflow'}};});const reads=x.provider.read.mock.calls.length;
  await expect(x.control.save(r.reviewId)).rejects.toMatchObject({code:'RESULT_UNCERTAIN'});expect(x.provider.read.mock.calls.length-reads).toBe(6);expect(x.provider.commit).toHaveBeenCalledOnce();
 });
 it('accepts a bounded asynchronous save once the complete readback becomes stable',async()=>{
  const x=setup(),first=await x.control.inspect(),r=await x.control.stage(first.reviewId),save=x.provider.commit.getMockImplementation()!;let pending=false;
  x.provider.commit.mockImplementationOnce(async()=>{pending=true;return {data:{environmentPatchCommitStaged:'pending-workflow'}};});x.provider.read.mockImplementation(async()=>{if(pending){pending=false;const before=copy(x.state);before.data.environmentStagedChanges.status='APPLYING';await save();return before;}return copy(x.state);});expect((await x.control.save(r.reviewId)).state).toBe('SAVED_WITHOUT_DEPLOYMENT');expect(x.provider.commit).toHaveBeenCalledOnce();
 });
});
describe('fixed Commercial OAuth transport, no live calls',()=>{
 it('sends only approved fixed scope, merge true and skipDeploys true, without deploy endpoints',async()=>{
  const requests:any[]=[];let valid=true;const fetcher=(async(url:string,init:any)=>{requests.push({url,headers:init.headers,...JSON.parse(init.body)});return new Response('{}',{status:200});}) as typeof fetch;
  const p=createCommercialMigrationProvider('synthetic-oauth-member',()=>valid,fetcher);await p.read();await p.stage();await p.commit();
  expect(requests).toHaveLength(3);expect(requests[0].variables).toEqual({environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId,input:{projectId:t.projectId,environmentId:t.environmentId}});expect(requests[1].query).toMatch(/environmentStageChanges\([^]*merge: true\)/);expect(requests[1].variables.input).toEqual(patch);expect(requests[2].query).toMatch(/environmentPatchCommitStaged\([^]*skipDeploys: true\)/);expect(requests[2].variables).toEqual({environmentId:t.environmentId});for(const r of requests){expect(r.headers['Project-Access-Token']).toBeUndefined();expect(r.query).not.toMatch(/\b(?:serviceInstanceDeploy|redeploy|accept.?deploy)\b/i);}
  valid=false;await expect(p.commit()).rejects.toMatchObject({code:'SESSION_REQUIRED'});expect(requests).toHaveLength(3);
 });
 it.each(['commercial','devtest','missing','denied','malformed'])('checks only the authenticated Commercial grant inventory: %s',async mode=>{
  const raw=mode==='denied'?{errors:[{extensions:{code:'FORBIDDEN'}}]}:mode==='malformed'?{data:{}}:{data:{externalWorkspaces:[{projects:mode==='missing'?[]:[{id:mode==='commercial'?t.projectId:'a7e9f609-19e0-43c6-bb00-0f2b0f3e6941'}]}]}};
  const fetcher=(async()=>new Response(JSON.stringify(raw),{status:200})) as typeof fetch;expect(await checkCommercialProjectGrant('synthetic-member',fetcher)).toBe(mode==='commercial'?'COMMERCIAL_GRANTED':mode==='denied'?'INSUFFICIENT_PERMISSION':mode==='malformed'?'INVALID_RESPONSE':'COMMERCIAL_NOT_GRANTED');
 });
});
