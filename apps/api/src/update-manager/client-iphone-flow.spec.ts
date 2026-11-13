import { EventEmitter } from 'node:events';
import { request } from 'node:http';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
const f=vi.hoisted(()=>({trusted:new WeakSet<object>(),github:null as any,railway:null as any,diff:null as any,history:null as any,configuration:null as any,smoke:null as any,auth:null as any,connected:true,sends:[] as any[],clientReads:0,appReads:0,devtestReads:0,reject:false,token:'',replaceError:''}));
vi.mock('./github-candidate',()=>({readVerifiedGitHubCandidate:async()=>f.github,readVerifiedWebOnlyDiff:async()=>f.diff,isTrustedGithubCandidate:(v:any)=>!!v&&f.trusted.has(v),isTrustedWebOnlyDiff:(v:any)=>!!v&&f.trusted.has(v),isTrustedDevtestWebDiff:(v:any)=>!!v&&f.trusted.has(v)}));
vi.mock('./browser-oauth',()=>({isTrustedBrowserObservation:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserWebHistory:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserSavedConfiguration:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserWebSettings:()=>false}));
vi.mock('./https-health-collector',()=>({collectWebOnlySmoke:async()=>f.smoke,collectDevtestWebSmoke:async()=>null,collectAuthenticatedWebSmoke:async()=>f.auth,collectHttpsHealth:async()=>({status:'UNKNOWN'}),isTrustedDevtestWebSmoke:(v:any)=>!!v&&f.trusted.has(v),isTrustedWebOnlySmoke:(v:any)=>!!v&&f.trusted.has(v),isTrustedAuthenticatedWebSmoke:(v:any)=>!!v&&f.trusted.has(v)}));
vi.mock('node:https',()=>({request:(_url:any,options:any,callback:any)=>{
 const req:any=new EventEmitter();req.destroy=()=>{};req.end=(body:string)=>queueMicrotask(()=>{const q=JSON.parse(body),identity=q.query.includes('projectToken');
 if(!identity)f.sends.push(q);const res:any=new EventEmitter();res.statusCode=options.headers['Project-Access-Token']===f.token?200:403;res.headers={};res.resume=()=>{};callback(res);
 res.emit('data',Buffer.from(JSON.stringify({data:identity?{projectToken:{projectId:'a8c01a79-56d9-4e44-a50b-b9f5d406b381',environmentId:'864f7470-3b98-467a-9f60-e0042c87df99'}}:{serviceInstanceDeployV2:'33333333-3333-3333-3333-333333333333'}})));res.emit('end');});return req;
}}));
import { CLIENT_IPHONE as p,clientTarget as t } from './client-iphone-policy';
import { createLocalStatusServer } from './local-status-server';
import { DevtestApprovalStore,readDevtestPendingOperations } from './devtest-approval-store';
const roots:string[]=[],servers:ReturnType<typeof createLocalStatusServer>[]=[],stores:DevtestApprovalStore[]=[];
afterEach(async()=>{vi.restoreAllMocks();for(const s of servers.splice(0))await new Promise<void>(r=>s.close(()=>r()));stores.splice(0);for(const dir of roots.splice(0)){if(dirname(dir)!==resolve(process.cwd())||!dir.includes('.client-iphone-flow-'))throw Error('UNSAFE_TEST_CLEANUP');rmSync(dir,{recursive:true,force:true});}});
async function setup() {
 f.trusted=new WeakSet();f.connected=true;f.sends=[];f.clientReads=0;f.appReads=0;f.devtestReads=0;f.reject=false;f.replaceError='';f.token=randomBytes(24).toString('base64url');const now=Date.now(),time={observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString()};
 f.github={...time,instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref:p.ref,sha:p.candidate,status:'VERIFIED_SOURCE',authorizedToDeploy:false,approvedForRelease:false};
 f.railway={...time,instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,services:{web:{serviceId:t.webServiceId,id:p.webId,sha:p.baseline,state:'SUCCESS'},api:{serviceId:t.apiServiceId,id:p.apiId,sha:p.baseline,state:'SUCCESS'}}};
 f.diff={...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,baseSha:p.baseline,candidateSha:p.candidate,ref:p.ref,status:'WEB_FILES_ONLY',source:'GITHUB_API',authorizedToDeploy:false,clientIphone:true};
 f.configuration={...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:'MATCH',staged:'EMPTY',reasons:[],webDeploymentId:p.webId,webSha:p.baseline,apiDeploymentId:p.apiId,apiSha:p.baseline,configurationDigest:'a'.repeat(64)};
 f.history={...time,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,current:{id:p.webId,sha:p.baseline,canRollback:true},historyCoverage:'ORDERED_PREFIX'};f.smoke={...time,targetId:t.id,status:'PUBLIC_WEB_SMOKE_OK'};
 for(const v of [f.github,f.railway,f.diff,f.configuration,f.history,f.smoke])f.trusted.add(v);
 const dir=mkdtempSync(join(resolve(process.cwd()),'.client-iphone-flow-'));roots.push(dir);const file=join(dir,'isolated.sqlite');
 const storeFactory=()=>{const s=new DevtestApprovalStore(file,{newVersion:5});stores.push(s);return s;};
 const credentials={acquire:async()=>{f.clientReads++;return f.token;},acquireExisting:async()=>{f.clientReads++;return f.token;},replace:async()=>{if(f.replaceError)throw Error(f.replaceError);},remove:async()=>{}};
 const oauth={begin:async()=>'',close:()=>{f.connected=false;},state:()=>f.connected?'CONNECTED' as const:'DISCONNECTED' as const,read:async()=>f.railway,readWebHistory:async()=>f.history,readClientConfiguration:async()=>f.configuration};
 const pass='isolated-client-operator-password';
 const server=createLocalStatusServer(pass,'isolated',undefined,oauth,undefined,storeFactory,()=>readDevtestPendingOperations(file),async()=>{f.devtestReads++;throw Error('WRONG_CREDENTIAL_ROUTE');},{enabled:true,client:{enabled:true,clientIphone:true,projectCredentials:credentials,appSession:async()=>{f.appReads++;return {token:'isolated-session',userId:'11111111-1111-1111-1111-111111111111'};},projectCredentialCheck:async()=>{if(f.reject)throw Error('CREDENTIAL_WRONG_TARGET');}}});
 servers.push(server);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();if(!addr||typeof addr==='string')throw Error();const host='127.0.0.1:'+addr.port;
 const send=(url:string,method='GET',headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,reject)=>{const req=request({hostname:'127.0.0.1',port:addr.port,path:url,method,headers:{host,...headers}},res=>{let body='';res.on('data',b=>body+=b);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.on('error',reject);req.end();});
 const login=await send('/','GET',{'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')});
 f.connected=true;
 const headers={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie};
 return {file,get:(url:string)=>send(url,'GET',headers),post:(url:string,review:string)=>send(url,'POST',{...headers,origin:'http://'+host,'x-update-manager-request':'1','content-length':'0','x-update-manager-review':review}),review:async()=>JSON.parse((await send('/web-only-oneclick?target=client-production&selection=client-web-ios-2bdd6989','GET',headers)).body)};
}
describe('Client iPhone one-confirmation HTTP flow, isolated journal and provider',()=>{
 it.each(['CREDENTIAL_VALIDATION_UNAVAILABLE','CREDENTIAL_SAVE_FAILED','isolated-private-error'])('returns only a sanitized setup error for %s without journaling',async code=>{
  const s=await setup();f.replaceError=code;const result=await s.post('/client-project-credential/replace','');
  expect(result.status).toBe(403);expect(result.body).toBe(code==='isolated-private-error'?'CREDENTIAL_UNAVAILABLE':code);
  expect(existsSync(s.file)).toBe(false);expect(f.sends).toHaveLength(0);expect(f.devtestReads).toBe(0);
 });
 it('routes only Client credentials, fences once and rejects a duplicate confirmation',async()=>{
  const s=await setup(),review=await s.review();expect(review.ready,JSON.stringify({stops:review.stops,recovery:review.recovery,mode:review.executionMode})).toBe(true);expect(review.executionMode).toBe('LIVE_CLIENT_IPHONE_CONFIGURED');expect(existsSync(s.file)).toBe(false);
  expect((await s.post('/web-only-oneclick/credential',review.reviewId)).status).toBe(200);expect(f.clientReads).toBe(1);expect(f.devtestReads).toBe(0);expect(existsSync(s.file)).toBe(false);
  const result=await s.post('/web-only-oneclick',review.reviewId);expect(result.status).toBe(202);expect(JSON.parse(result.body).state).toBe('DISPATCH_RECORDED');expect(f.sends).toHaveLength(1);
  expect(JSON.stringify(f.sends[0])).toContain(p.candidate);expect(JSON.stringify(f.sends[0])).toContain(t.webServiceId);expect(JSON.stringify(f.sends[0])).not.toContain(t.apiServiceId);
  expect((await s.post('/web-only-oneclick',review.reviewId)).status).toBe(403);expect(f.sends).toHaveLength(1);expect(f.devtestReads).toBe(0);
 });
 it.each(['cancel','wrong-credential','api-changed','expired-session','token-replaced','token-removed','confirmation-expired'] as const)('never journals or dispatches after %s',async mode=>{
  const s=await setup(),review=await s.review();expect(review.ready,JSON.stringify({stops:review.stops,recovery:review.recovery,mode:review.executionMode})).toBe(true);
  expect((await s.post('/web-only-oneclick/credential',review.reviewId)).status).toBe(200);
  if(mode==='cancel')await s.post('/web-only-oneclick/cancel',review.reviewId);
  if(mode==='wrong-credential')f.reject=true;
  if(mode==='api-changed')f.railway.services.api.sha=p.candidate;
  if(mode==='expired-session')f.connected=false;
  if(mode==='token-replaced')expect((await s.post('/client-project-credential/replace',review.reviewId)).status).toBe(200);
  if(mode==='token-removed')expect((await s.post('/client-project-credential/remove',review.reviewId)).status).toBe(200);
  if(mode==='confirmation-expired')vi.spyOn(Date,'now').mockReturnValue(Date.now()+121000);
  expect((await s.post('/web-only-oneclick',review.reviewId)).status).not.toBe(202);expect(f.sends).toHaveLength(0);expect(existsSync(s.file)).toBe(false);
 });
 it('keeps Client credentials scoped through the existing advanced approval/install route',async()=>{
  const s=await setup();expect((await s.review()).ready).toBe(true);
  expect((await s.post('/web-only-approval','')).status).toBe(200);
  expect((await s.post('/web-only-confirm','')).status).toBe(200);
  const result=await s.post('/web-only-install','');expect(result.status,result.body).toBe(202);
  expect(f.clientReads).toBe(2);expect(f.devtestReads).toBe(0);expect(f.sends).toHaveLength(1);
  expect(JSON.stringify(f.sends[0])).toContain(t.webServiceId);expect(JSON.stringify(f.sends[0])).not.toContain(t.apiServiceId);
 });
 it('verifies Client automatically through its own app session and keeps API unchanged',async()=>{
  const s=await setup(),review=await s.review();await s.post('/web-only-oneclick/credential',review.reviewId);
  const installed=JSON.parse((await s.post('/web-only-oneclick',review.reviewId)).body),row=readDevtestPendingOperations(s.file).operations[0]!;
  const time=Date.now(),at=new Date(time).toISOString(),end=new Date(time+25000).toISOString(),providerId='33333333-3333-3333-3333-333333333333';
  Object.assign(f.railway,{observedAt:at,expiresAt:end});Object.assign(f.railway.services.web,{id:providerId,sha:p.candidate});
  Object.assign(f.history,{observedAt:at,expiresAt:end,current:{id:providerId,sha:p.candidate},previous:{id:p.webId,sha:p.baseline},recent:[{id:providerId,sha:p.candidate,status:'SUCCESS',createdAt:row.dispatchAt},{id:p.webId,sha:p.baseline,status:'REMOVED',createdAt:new Date(Date.parse(row.dispatchAt!)-60000).toISOString()}]});
  Object.assign(f.smoke,{observedAt:at,expiresAt:end,source:'FIXED_HTTPS_TLS',authorizedToDeploy:false});
  f.auth={observedAt:at,expiresAt:end,targetId:t.id,status:'AUTHENTICATED_SMOKE_OK',source:'FIXED_HTTPS_APP_SESSION',authorizedToDeploy:false};f.trusted.add(f.auth);
  const result=JSON.parse((await s.get('/web-only-result?id='+installed.operationId)).body);
  expect(result.baselineEvidence).toBe('PROVIDER_CORROBORATED');expect(result.authenticatedSmoke).toBe('VERIFIED');expect(result.health).toBe('SCOPED_CHECKS_VERIFIED');
  const audited=JSON.parse((await s.post('/web-only-reconcile?id='+installed.operationId,'automatic-result-review')).body);expect(audited.state,JSON.stringify(audited)).toBe('VERIFIED_SUCCESS');
  expect(f.appReads).toBe(1);expect(f.devtestReads).toBe(0);expect(f.sends).toHaveLength(1);expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);
 });
});
