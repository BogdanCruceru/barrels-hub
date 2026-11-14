import { EventEmitter } from 'node:events';
import { request } from 'node:http';
import { mkdtempSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
const f=vi.hoisted(()=>({trusted:new WeakSet<object>(),github:null as any,railway:null as any,diff:null as any,history:null as any,configuration:null as any,smoke:null as any,auth:null as any,appError:null as unknown,connected:true,sends:[] as any[],commercialReads:0,appReads:0,devtestReads:0,reject:false,token:'',replaceError:'',railwayWait:null as Promise<void>|null,onRead:null as (()=>void)|null}));
vi.mock('./github-candidate',()=>({readVerifiedGitHubCandidate:async()=>f.github,readVerifiedWebOnlyDiff:async()=>f.diff,isTrustedGithubCandidate:(v:any)=>!!v&&f.trusted.has(v),isTrustedWebOnlyDiff:(v:any)=>!!v&&f.trusted.has(v),isTrustedDevtestWebDiff:(v:any)=>!!v&&f.trusted.has(v)}));
vi.mock('./browser-oauth',()=>({isTrustedBrowserObservation:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserWebHistory:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserSavedConfiguration:(v:any)=>!!v&&f.trusted.has(v),isTrustedBrowserWebSettings:()=>false}));
vi.mock('./https-health-collector',async importOriginal=>({...await importOriginal<typeof import('./https-health-collector')>(),collectWebOnlySmoke:async()=>f.smoke,collectDevtestWebSmoke:async()=>null,collectAuthenticatedWebSmoke:async()=>f.auth,collectHttpsHealth:async()=>({status:'UNKNOWN'}),isTrustedDevtestWebSmoke:(v:any)=>!!v&&f.trusted.has(v),isTrustedWebOnlySmoke:(v:any)=>!!v&&f.trusted.has(v),isTrustedAuthenticatedWebSmoke:(v:any)=>!!v&&f.trusted.has(v)}));
vi.mock('node:https',()=>({request:(_url:any,options:any,callback:any)=>{
 const req:any=new EventEmitter();req.destroy=()=>{};req.end=(body:string)=>queueMicrotask(()=>{const q=JSON.parse(body),identity=q.query.includes('projectToken');
 if(!identity)f.sends.push(q);const res:any=new EventEmitter();res.statusCode=options.headers['Project-Access-Token']===f.token?200:403;res.headers={};res.resume=()=>{};callback(res);
 res.emit('data',Buffer.from(JSON.stringify({data:identity?{projectToken:{projectId:'e46cb947-e96d-4fbe-8812-cefb98b64425',environmentId:'05f0f479-ad4a-4594-a747-465f008784bb'}}:{serviceInstanceDeployV2:'33333333-3333-3333-3333-333333333333'}})));res.emit('end');});return req;
}}));
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { commercialTarget as t } from './commercial-iphone-policy';
const p={...COMMERCIAL_IPHONE,webId:'22222222-2222-4222-8222-222222222222',apiId:'11111111-1111-4111-8111-111111111111'};
import { createLocalStatusServer } from './local-status-server';
import { DevtestApprovalStore,readDevtestPendingOperations } from './devtest-approval-store';
const roots:string[]=[],servers:ReturnType<typeof createLocalStatusServer>[]=[],stores:DevtestApprovalStore[]=[];
afterEach(async()=>{vi.restoreAllMocks();for(const s of servers.splice(0))await new Promise<void>(r=>s.close(()=>r()));stores.splice(0);for(const dir of roots.splice(0)){if(dirname(dir)!==resolve(process.cwd())||!dir.includes('.commercial-iphone-flow-'))throw Error('UNSAFE_TEST_CLEANUP');rmSync(dir,{recursive:true,force:true});}});
async function setup(existingFile?: string) {
 f.trusted=new WeakSet();f.connected=true;f.sends=[];f.commercialReads=0;f.appReads=0;f.appError=null;f.devtestReads=0;f.reject=false;f.replaceError='';f.railwayWait=null;f.onRead=null;f.token=randomBytes(24).toString('base64url');const now=Date.now(),time={observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString()};
 f.github={...time,instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref:p.ref,sha:p.candidate,status:'VERIFIED_SOURCE',authorizedToDeploy:false,approvedForRelease:false};
 f.railway={...time,instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,services:{web:{serviceId:t.webServiceId,id:p.webId,sha:p.baseline,state:'SUCCESS'},api:{serviceId:t.apiServiceId,id:p.apiId,sha:p.baseline,state:'SUCCESS'}}};
 f.diff={...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,baseSha:p.baseline,candidateSha:p.candidate,ref:p.ref,status:'WEB_FILES_ONLY',source:'GITHUB_API',authorizedToDeploy:false,commercialIphone:true,apiSourceSha:p.baseline,apiSourceDeploymentId:p.apiId};
 f.configuration={...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:'MATCH',staged:'EMPTY',reasons:[],webDeploymentId:p.webId,webSha:p.baseline,apiDeploymentId:p.apiId,apiSha:p.baseline,configurationDigest:'a'.repeat(64)};
 f.history={...time,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,current:{id:p.webId,sha:p.baseline,canRollback:true},historyCoverage:'ORDERED_PREFIX'};f.smoke={...time,targetId:t.id,status:'PUBLIC_WEB_SMOKE_OK'};
 for(const v of [f.github,f.railway,f.diff,f.configuration,f.history,f.smoke])f.trusted.add(v);
 const dir=existingFile?null:mkdtempSync(join(resolve(process.cwd()),'.commercial-iphone-flow-'));if(dir)roots.push(dir);const file=existingFile??join(dir!,'isolated.sqlite');
 const storeFactory=()=>{const s=new DevtestApprovalStore(file,{newVersion:5});stores.push(s);return s;};
 const credentials={acquire:async()=>{f.commercialReads++;return f.token;},acquireExisting:async()=>{f.commercialReads++;return f.token;},replace:async()=>{if(f.replaceError)throw Error(f.replaceError);},remove:async()=>{}};
 const oauth={begin:async()=>'',close:()=>{f.connected=false;},state:()=>f.connected?'CONNECTED' as const:'DISCONNECTED' as const,read:async()=>{if(f.railwayWait){f.onRead?.();await f.railwayWait;}return f.railway;},readWebHistory:async()=>f.history,readCommercialConfiguration:async()=>f.configuration};
 const pass='isolated-client-operator-password';
 const server=createLocalStatusServer(pass,'isolated',undefined,oauth,undefined,storeFactory,()=>readDevtestPendingOperations(file),async()=>{f.devtestReads++;throw Error('WRONG_CREDENTIAL_ROUTE');},{enabled:true,commercial:{enabled:true,commercialIphone:true,projectCredentials:credentials,appSession:async()=>{f.appReads++;if(f.appError)throw f.appError;return {token:'isolated-session',userId:'11111111-1111-1111-1111-111111111111'};},projectCredentialCheck:async()=>{if(f.reject)throw Error('CREDENTIAL_WRONG_TARGET');}}});
 servers.push(server);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();if(!addr||typeof addr==='string')throw Error();const host='127.0.0.1:'+addr.port;
 const send=(url:string,method='GET',headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,reject)=>{const req=request({hostname:'127.0.0.1',port:addr.port,path:url,method,headers:{host,...headers}},res=>{let body='';res.on('data',b=>body+=b);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.on('error',reject);req.end();});
 const login=await send('/','GET',{'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')});
 f.connected=true;
 const headers={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie};
 return {file,server,get:(url:string)=>send(url,'GET',headers),post:(url:string,review:string)=>send(url,'POST',{...headers,origin:'http://'+host,'x-update-manager-request':'1','content-length':'0','x-update-manager-review':review}),review:async()=>JSON.parse((await send('/web-only-oneclick?target=commercial&selection=commercial-web-ios-1b91a58','GET',headers)).body)};
}
async function installedFixture() {
 const s=await setup(),review=await s.review();expect(review.ready).toBe(true);expect((await s.post('/web-only-oneclick/credential',review.reviewId)).status).toBe(200);
 const response=await s.post('/web-only-oneclick',review.reviewId);expect(response.status,response.body).toBe(202);const installed=JSON.parse(response.body);expect(installed.state).toBe('DISPATCH_RECORDED');
 return {...s,id:installed.operationId as string};
}
function observeReceipt(file:string,state='SUCCESS') {
 const row=readDevtestPendingOperations(file).operations[0]!,at=new Date().toISOString(),end=new Date(Date.now()+25000).toISOString(),id=row.providerDeploymentId!;
 Object.assign(f.railway,{observedAt:at,expiresAt:end});Object.assign(f.railway.services.web,{id,sha:p.candidate,state});
 Object.assign(f.history,{observedAt:at,expiresAt:end,current:{id,sha:p.candidate},previous:{id:p.webId,sha:p.baseline},recent:[{id,sha:p.candidate,status:state,createdAt:row.dispatchAt},{id:p.webId,sha:p.baseline,status:'REMOVED',createdAt:new Date(Date.parse(row.dispatchAt!)-60000).toISOString()}]});
 Object.assign(f.smoke,{observedAt:at,expiresAt:end,source:'FIXED_HTTPS_TLS',authorizedToDeploy:false});
 f.auth={observedAt:at,expiresAt:end,targetId:t.id,status:'AUTHENTICATED_SMOKE_OK',source:'FIXED_HTTPS_APP_SESSION',authorizedToDeploy:false};f.trusted.add(f.auth);
}
const journalHash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
describe('Commercial iPhone one-confirmation HTTP flow, isolated journal and provider',()=>{
 it.each([
  {phase:'REFRESH_PROBE',httpStatus:503,code:'HTTP_ERROR'},
  {phase:'REFRESH',httpStatus:null,code:'NETWORK_ERROR'},
  {phase:'LOGIN',httpStatus:401,code:'HTTP_AUTH_REJECTED'},
  {phase:'RESPONSE_VALIDATION',httpStatus:200,code:'LOGIN_TOKEN_INVALID'},
 ])('returns only the sanitized Commercial auth diagnostic $phase/$code without reconciling',async detail=>{
  const s=await installedFixture();observeReceipt(s.file);const before=journalHash(s.file);
  f.appError=Object.assign(Error('SYNTHETIC_PRIVATE_EXCEPTION'),{diagnostic:'SESSION_AUTH_UNAVAILABLE',authDiagnostic:detail,private:'SYNTHETIC_PRIVATE_FIELD'});
  const response=await s.get('/web-only-result?id='+s.id),result=JSON.parse(response.body);
  expect(response.status).toBe(200);expect(result.appAuthDiagnostic).toEqual(detail);expect(result.appSessionDiagnostic).toBe('SESSION_AUTH_UNAVAILABLE');expect(result.state).toBe('RECONCILIATION_REQUIRED');expect(result.authenticatedSmoke).not.toBe('VERIFIED');expect(result.health).not.toBe('SCOPED_CHECKS_VERIFIED');
  expect(response.body).not.toContain('SYNTHETIC_PRIVATE');expect(journalHash(s.file)).toBe(before);expect(f.sends).toHaveLength(1);
 });
 it.each(['extra','unknown','dialog','missing'])('drops unsafe or inapplicable auth detail: %s',async mode=>{
  const s=await installedFixture();observeReceipt(s.file);const before=journalHash(s.file),detail={phase:'LOGIN',httpStatus:401,code:'HTTP_AUTH_REJECTED'};
  f.appError=Object.assign(Error('APPLICATION_AUTH_UNAVAILABLE'),{diagnostic:mode==='dialog'?'SESSION_DIALOG_CANCELLED':'SESSION_AUTH_UNAVAILABLE',...(mode==='missing'?{}:{authDiagnostic:mode==='extra'?{...detail,cookie:'SYNTHETIC_PRIVATE_COOKIE'}:mode==='unknown'?{...detail,code:'SYNTHETIC_PRIVATE_CODE'}:detail})});
  const response=await s.get('/web-only-result?id='+s.id);expect(response.status).toBe(200);expect(JSON.parse(response.body).appAuthDiagnostic).toBeNull();expect(response.body).not.toContain('SYNTHETIC_PRIVATE');expect(journalHash(s.file)).toBe(before);expect(f.sends).toHaveLength(1);
 });
 it('waits on a bound DEPLOYING receipt without smoke or journal writes, then verifies SUCCESS once',async()=>{
  const s=await installedFixture();observeReceipt(s.file,'DEPLOYING');const before=journalHash(s.file);
  for(let i=0;i<3;i++){const r=JSON.parse((await s.get('/web-only-result?id='+s.id)).body);expect(r.providerDisposition).toBe('IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED');expect(r.state).toBe('RECONCILIATION_REQUIRED');expect(r.api).toBe('MATCHES_DECLARED_BASELINE_UNVERIFIED');expect(r.web).toBe('UNKNOWN');expect(r.appSessionDiagnostic).toBe('SESSION_NOT_ATTEMPTED');}
  expect(journalHash(s.file)).toBe(before);expect(f.appReads).toBe(0);expect((await s.post('/web-only-reconcile?id='+s.id,'')).status).toBe(403);
  observeReceipt(s.file);const result=JSON.parse((await s.get('/web-only-result?id='+s.id)).body);expect(result.health).toBe('SCOPED_CHECKS_VERIFIED');expect(result.authenticatedSmoke).toBe('VERIFIED');
  expect(JSON.parse((await s.post('/web-only-reconcile?id='+s.id,'')).body).state).toBe('VERIFIED_SUCCESS');expect(f.sends).toHaveLength(1);
 });
 it.each(['baseline-to-deploying','baseline-to-success','deploying-to-success'])('waits safely when sequential provider reads straddle %s',async transition=>{
  const s=await installedFixture();observeReceipt(s.file,transition==='baseline-to-deploying'?'DEPLOYING':'SUCCESS');
  Object.assign(f.railway.services.web,transition==='deploying-to-success'?{state:'DEPLOYING'}:{id:p.webId,sha:p.baseline,state:'SUCCESS'});
  const before=journalHash(s.file),r=JSON.parse((await s.get('/web-only-result?id='+s.id)).body);expect(r.providerDisposition).toBe('IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED');expect(r.web).not.toBe('OBSERVED_MATCH_NOT_POST_VERIFIED');expect(f.appReads).toBe(0);expect(journalHash(s.file)).toBe(before);
  observeReceipt(s.file);expect(JSON.parse((await s.get('/web-only-result?id='+s.id)).body).health).toBe('SCOPED_CHECKS_VERIFIED');expect(f.sends).toHaveLength(1);
 });
 it('reconciles the exact existing Commercial receipt after restart using fresh provider corroboration, without another dispatch',async()=>{
  const installed=await installedFixture(),s=await setup(installed.file);observeReceipt(s.file);
  const r=JSON.parse((await s.get('/web-only-result?id='+installed.id)).body);expect(r.baselineProvenance).toBe('PROVIDER_CORROBORATED');expect(r.authenticatedSmoke).toBe('VERIFIED');
  expect(JSON.parse((await s.post('/web-only-reconcile?id='+installed.id,'')).body).state).toBe('VERIFIED_SUCCESS');expect(f.sends).toHaveLength(0);expect(f.commercialReads).toBe(0);expect(f.appReads).toBe(1);
  expect((await s.post('/web-only-reconcile?id='+installed.id,'')).status).toBe(403);
 });
 it.each(['api','baseline','receipt','expired','auth','public'])('preserves every final Commercial guard after restart when %s evidence fails',async mode=>{
  const installed=await installedFixture(),s=await setup(installed.file);observeReceipt(s.file);
  if(mode==='api')f.railway.services.api.sha=p.candidate;
  if(mode==='baseline')f.history.recent[1].sha=p.candidate;
  if(mode==='receipt')f.history.recent[0].id=p.webId;
  if(mode==='expired')f.railway.expiresAt=new Date(Date.now()-1).toISOString();
  if(mode==='auth')f.auth=null;
  if(mode==='public')f.smoke.status='UNKNOWN';
  const r=JSON.parse((await s.get('/web-only-result?id='+installed.id)).body);expect(r.health).not.toBe('SCOPED_CHECKS_VERIFIED');
  const audited=await s.post('/web-only-reconcile?id='+installed.id,'');if(audited.status===200)expect(JSON.parse(audited.body).state).toBe('RECONCILIATION_REQUIRED');else expect(audited.status).toBe(403);
  expect(f.sends).toHaveLength(0);expect(f.commercialReads).toBe(0);expect(readDevtestPendingOperations(s.file).operations).toHaveLength(1);
 });
 it('does not use a progressing observation to prepare a new installation',async()=>{
  const s=await setup();f.railway.services.web.state='DEPLOYING';const review=await s.review();expect(review.ready).toBe(false);expect(existsSync(s.file)).toBe(false);expect(f.sends).toHaveLength(0);
 });
 it.each(['api','sha','receipt','baseline','coverage','ambiguous','expired','forged','missing','failed'] as const)('does not wait on or complete insufficient Commercial %s evidence',async mode=>{
  const s=await installedFixture();observeReceipt(s.file,'DEPLOYING');
  if(mode==='api')f.railway.services.api.sha=p.candidate;
  if(mode==='sha')f.history.recent[0].sha=p.baseline;
  if(mode==='receipt')f.history.recent[0].id=p.webId;
  if(mode==='baseline')f.history.recent[1].sha=p.candidate;
  if(mode==='coverage')f.history.historyCoverage='UNKNOWN';
  if(mode==='ambiguous')f.history.recent.push({...f.history.recent[0],id:'44444444-4444-4444-4444-444444444444'});
  if(mode==='expired')f.railway.expiresAt=new Date(Date.now()-1).toISOString();
  if(mode==='forged')f.history={...f.history};
  if(mode==='missing')f.history=null;
  if(mode==='failed'){f.history.recent[0].status='FAILED';f.railway.services.web.state='FAILED';}
  const before=journalHash(s.file),r=JSON.parse((await s.get('/web-only-result?id='+s.id)).body);expect(r.providerDisposition).not.toBe('IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED');expect(r.state).toBe('RECONCILIATION_REQUIRED');expect(r.health).not.toBe('SCOPED_CHECKS_VERIFIED');expect(r.authenticatedSmoke).not.toBe('VERIFIED');expect(f.appReads).toBe(0);expect(f.sends).toHaveLength(1);expect(journalHash(s.file)).toBe(before);
 });
 it('blocks simultaneous result checks without duplicate journal or provider operations',async()=>{
  const s=await installedFixture();observeReceipt(s.file,'DEPLOYING');let release!:()=>void;const reading=new Promise<void>(r=>f.onRead=r);f.railwayWait=new Promise<void>(r=>release=()=>{f.railwayWait=null;r();});
  const pending=s.get('/web-only-result?id='+s.id);await reading;
  // Release after the second request enters the server, so even a future lock
  // regression fails by status rather than leaving the fixture hanging.
  s.server.once('request',()=>release());expect((await s.get('/web-only-result?id='+s.id)).status).toBe(409);expect((await pending).status).toBe(200);expect(f.sends).toHaveLength(1);expect(f.appReads).toBe(0);
 });
 it.each(['CREDENTIAL_VALIDATION_UNAVAILABLE','CREDENTIAL_SAVE_FAILED','isolated-private-error'])('returns only a sanitized setup error for %s without journaling',async code=>{
  const s=await setup();f.replaceError=code;const result=await s.post('/commercial-project-credential/replace','');
  expect(result.status).toBe(403);expect(result.body).toBe(code==='isolated-private-error'?'CREDENTIAL_UNAVAILABLE':code);
  expect(existsSync(s.file)).toBe(false);expect(f.sends).toHaveLength(0);expect(f.devtestReads).toBe(0);
 });
 it('routes only Commercial credentials, fences once and rejects a duplicate confirmation',async()=>{
  const s=await setup(),review=await s.review();expect(review.ready,JSON.stringify({stops:review.stops,recovery:review.recovery,mode:review.executionMode})).toBe(true);expect(review.executionMode).toBe('LIVE_COMMERCIAL_IPHONE_CONFIGURED');expect(existsSync(s.file)).toBe(false);
  expect((await s.post('/web-only-oneclick/credential',review.reviewId)).status).toBe(200);expect(f.commercialReads).toBe(1);expect(f.devtestReads).toBe(0);expect(existsSync(s.file)).toBe(false);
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
  if(mode==='token-replaced')expect((await s.post('/commercial-project-credential/replace',review.reviewId)).status).toBe(200);
  if(mode==='token-removed')expect((await s.post('/commercial-project-credential/remove',review.reviewId)).status).toBe(200);
  if(mode==='confirmation-expired')vi.spyOn(Date,'now').mockReturnValue(Date.now()+121000);
  expect((await s.post('/web-only-oneclick',review.reviewId)).status).not.toBe(202);expect(f.sends).toHaveLength(0);expect(existsSync(s.file)).toBe(false);
 });
 it('keeps Commercial credentials scoped through the existing advanced approval/install route',async()=>{
  const s=await setup();expect((await s.review()).ready).toBe(true);
  expect((await s.post('/web-only-approval','')).status).toBe(200);
  expect((await s.post('/web-only-confirm','')).status).toBe(200);
  const result=await s.post('/web-only-install','');expect(result.status,result.body).toBe(202);
  expect(f.commercialReads).toBe(2);expect(f.devtestReads).toBe(0);expect(f.sends).toHaveLength(1);
  expect(JSON.stringify(f.sends[0])).toContain(t.webServiceId);expect(JSON.stringify(f.sends[0])).not.toContain(t.apiServiceId);
 });
 it('verifies Commercial automatically through its own app session and keeps API unchanged',async()=>{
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
