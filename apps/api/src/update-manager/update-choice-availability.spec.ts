import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID,createHash } from 'node:crypto';
import { request,type Server } from 'node:http';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const f=vi.hoisted(()=>({trusted:new WeakSet<object>(),sourceTrusted:new WeakSet<object>(),state:'SUCCESS',stale:false,forged:false,otherDeployment:false,otherSha:false}));
vi.mock('./browser-oauth',async original=>({...await original<typeof import('./browser-oauth')>(),isTrustedBrowserObservation:(v:any)=>!f.forged&&f.trusted.has(v)}));
vi.mock('./github-candidate',async original=>({...await original<typeof import('./github-candidate')>(),
  isTrustedGithubCandidate:(v:any)=>f.sourceTrusted.has(v),readVerifiedGitHubCandidate:async(id:string,selection:string)=>{
    const value={instanceId:id,ref:approvedGitHubRef(id,selection),status:'VERIFIED_SOURCE',sha:'b'.repeat(40),authorizedToDeploy:false,approvedForRelease:false,
      observedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+25000).toISOString()};f.sourceTrusted.add(value);return value;
  }}));
import { DevtestApprovalStore,readDevtestPendingOperations } from './devtest-approval-store';
import { createLocalStatusServer } from './local-status-server';
import { APPROVED_READ_ONLY_TARGETS,namedReleaseCandidates,approvedGitHubRef } from './approved-read-only-targets';
import { createApiRuntimeSimulation } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';

const pass='synthetic-choice-operator-password',apiId='11111111-1111-4111-8111-111111111111',webId='33333333-3333-4333-8333-333333333333';
const resources:{root:string;store:DevtestApprovalStore;server:Server}[]=[];
beforeEach(()=>{f.trusted=new WeakSet();f.sourceTrusted=new WeakSet();f.state='SUCCESS';f.stale=f.forged=f.otherDeployment=f.otherSha=false});
afterEach(async()=>{for(const r of resources.splice(0)){await new Promise<void>(ok=>r.server.close(()=>ok()));r.store.close();
  if(!resolve(r.root).startsWith(resolve(tmpdir())+sep+'um-choices-'))throw Error('Unsafe cleanup');rmSync(r.root,{recursive:true,force:true});}});
async function setup(id='client-production',mode='success',recordTarget=id){
  const root=mkdtempSync(join(tmpdir(),'um-choices-')),file=join(root,'synthetic.sqlite'),store=new DevtestApprovalStore(file,{newVersion:5});
  const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id===id)!,choice=recordTarget==='development-test'?{sha:'b'.repeat(40)}:namedReleaseCandidates(recordTarget)[0]!;
  const schemaBaseline=recordTarget==='commercial'?'e24a1e8c81245eeaf079917c59baa5cb4422b29b':'a'.repeat(40);
  if(!mode.startsWith('api')){
    const op=store.recordWebOnlyOperation(recordTarget,choice.sha,Date.now()+30000,'c'.repeat(64),{apiSha:schemaBaseline,webSha:schemaBaseline,apiDeploymentId:apiId,webDeploymentId:'22222222-2222-4222-8222-222222222222'});
    if(mode!=='pending'){
      const db=new DatabaseSync(file),at=new Date().toISOString(),state=mode==='failed'?'RECONCILED_FAILURE':'VERIFIED_SUCCESS';
      db.prepare('INSERT INTO web_dispatches VALUES (?,?,?)').run(op.intentId,at,webId);
      db.prepare('UPDATE attempts SET state=? WHERE id=?').run(state,op.intentId);
      if(mode!=='invalid')db.prepare('INSERT INTO web_reconciliation_events VALUES (?,?,?,?,?,?)').run(randomUUID(),op.intentId,at,state,webId,'d'.repeat(64));
      db.close();
    }
  }
  const baseline={deploymentId:apiId,instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,webDeploymentId:webId,webSha:p.web,
    configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),process:{pid:9,startTicks:'1',executable:'/usr/bin/node',cwd:'/app',argv:['node','apps/api/dist/main.js']}};
  let activeApi=apiId,apiSha=schemaBaseline;
  if(mode.startsWith('api')){
    const j=store.apiOnly();j.enable('ENABLE_API_JOURNAL_V1');const op=j.prepare(baseline,'c'.repeat(64),'d'.repeat(64),Date.now()+60000);
    for(const step of ['SIGNAL','REMOVE','DISPATCH'] as const){j.claim(op.id,step);j.confirm(op.id,step,step==='DISPATCH'?'77777777-7777-4777-8777-777777777777':null)}
    if(mode==='api-success')j.complete(op.id,'e'.repeat(64));else j.stop(op.id);
    activeApi='77777777-7777-4777-8777-777777777777';apiSha=p.candidate;
  }
  const oauth={begin:async()=>'',close:()=>{},state:()=>'CONNECTED' as const,read:async()=>{
    const start=Date.now()-(f.stale?60000:0),proof={instanceId:id,projectId:target.projectId,environmentId:target.environmentId,provenance:'VERIFIED',source:'RAILWAY_OAUTH',authorizedToDeploy:false,
      observedAt:new Date(start).toISOString(),expiresAt:new Date(start+25000).toISOString(),services:{
        api:{id:activeApi,serviceId:target.apiServiceId,sha:apiSha,state:f.state},
        web:{id:f.otherDeployment?'99999999-9999-4999-8999-999999999999':webId,serviceId:target.webServiceId,sha:f.otherSha?'f'.repeat(40):choice.sha,state:f.state}}};
    f.trusted.add(proof);return proof;
  }};
  const server=createLocalStatusServer(pass,'<html></html>',undefined,oauth,undefined,()=>store,(include=false)=>readDevtestPendingOperations(file,include),undefined,
    {enabled:false,apiRuntime:createApiRuntimeSimulation(baseline).runtime});
  resources.push({root,store,server});await new Promise<void>(ok=>server.listen(0,'127.0.0.1',()=>ok()));
  const port=(server.address() as {port:number}).port;let cookie='';
  const get=(url:string,login=false)=>new Promise<{status:number;body:any}>(ok=>{
    const req=request({host:'127.0.0.1',port,path:url,headers:{host:`127.0.0.1:${port}`,...(login?{authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64'),'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document'}:{cookie,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'})}},res=>{
      if(login)cookie=res.headers['set-cookie']![0]!.split(';')[0]!;let body='';res.on('data',v=>body+=v);res.on('end',()=>ok({status:res.statusCode!,body:login?body:JSON.parse(body)}));});req.end();
  });
  await get('/',true);return{file,store,choices:async()=> (await get('/release-candidate-refs/'+id)).body};
}
describe('Installed choices — fresh provider plus validated read-only temporary journal',()=>{
  it.each(['development-test','client-production','commercial'])('confirms only the current exact %s Web deployment without changing history',async id=>{
    const h=await setup(id),before=createHash('sha256').update(readFileSync(h.file)).digest('hex'),view=await h.choices();
    expect(view.availabilityStatus).toBe('VERIFIED');expect(view.confirmedSelections).toHaveLength(1);
    expect(createHash('sha256').update(readFileSync(h.file)).digest('hex')).toBe(before);
    expect(readDevtestPendingOperations(h.file)).not.toHaveProperty('confirmed');
  });
  it.each(['pending','failed','invalid'])('does not hide a %s journal operation',async mode=>{
    const h=await setup('client-production',mode);expect((await h.choices()).confirmedSelections).toEqual([]);
  });
  it.each(['FAILED','BUILDING','DEPLOYING'])('does not confuse current %s with confirmed installation',async state=>{
    const h=await setup();f.state=state;expect((await h.choices()).confirmedSelections).toEqual([]);
  });
  it.each(['stale','forged','otherDeployment','otherSha'] as const)('rejects %s evidence even when journal says success',async key=>{
    const h=await setup();f[key]=true;expect((await h.choices()).confirmedSelections).toEqual([]);
  });
  it('never transfers another instance confirmation',async()=>{
    const h=await setup('client-production','success','commercial');expect((await h.choices()).confirmedSelections).toEqual([]);
  });
  it.each(['api-success','api-uncertain'])('handles %s using the same durable API receipts, without execution',async mode=>{
    const h=await setup('commercial',mode),view=await h.choices();
    expect(view.confirmedSelections).toEqual(mode==='api-success'?[p.id]:[]);
    expect(h.store.apiOnly().list()).toHaveLength(1);
  });
});
