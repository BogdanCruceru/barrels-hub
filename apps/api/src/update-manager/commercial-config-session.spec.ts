import { get,request } from 'node:http';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { createLocalOAuthSession } from './railway-oauth-local';
import { createBrowserOAuth } from './browser-oauth';
import { createLocalStatusServer,type BrowserOAuthHooks } from './local-status-server';
import type { MigrationReview } from './devtest-web-config-migration';
const review=():MigrationReview=>({state:'REVIEWED',action:'STAGE',reviewId:'1'.repeat(64),expiresAt:Date.now()+60000,patchId:'',settings:{rootDirectory:'/'},authorizedToDeploy:false});
const callback=(url:string)=>new Promise<void>((done,reject)=>get(url,r=>{r.resume();r.on('end',done);}).on('error',reject));
afterEach(()=>vi.restoreAllMocks());
describe('Commercial configuration session isolation',()=>{
 it.each(['commercial','devtest-grant','viewer-scope','revoked','expired'])('allows only its own member grant: %s',async mode=>{
  let now=Date.now(),granted=true;const control={inspect:vi.fn(async()=>review()),stage:vi.fn(async()=>review()),save:vi.fn(async()=>{throw Error('NOT_USED');})},factory=vi.fn(()=>control);
  const session=createLocalOAuthSession('rlwy_oaci_synthetic',async()=>({access_token:'synthetic-commercial-private',token_type:'Bearer',scope:mode==='viewer-scope'?'openid project:viewer':'openid project:member',expires_in:60}),()=>now,undefined,()=>true,undefined,undefined,undefined,{target:'commercial',verifyGrant:async()=>mode==='devtest-grant'?'DEVTEST_GRANTED':granted?'COMMERCIAL_GRANTED':'COMMERCIAL_NOT_GRANTED',migration:factory});
  try{
   await expect(session.inspectConfigMigration(()=>true)).rejects.toMatchObject({code:'SESSION_REQUIRED'});const flow=await session.begin(),url=new URL(flow.authorizationUrl);expect(url.searchParams.get('scope')).toBe('openid project:member');expect(url.searchParams.get('prompt')).toBe('consent');
   await callback('http://127.0.0.1:43187/oauth/callback?code=synthetic&state='+url.searchParams.get('state')+'&iss=https%3A%2F%2Fbackboard.railway.com');
   expect(await flow.completed).toBe(!['devtest-grant','viewer-scope'].includes(mode));
   if(mode==='commercial'){expect((await session.inspectConfigMigration(()=>true)).state).toBe('REVIEWED');expect(factory).toHaveBeenCalledWith('synthetic-commercial-private',expect.any(Function));expect(await session.readSavedConfiguration()).toBeNull();expect(await session.readSettings()).toBeNull();expect(JSON.stringify(session)).not.toContain('synthetic-commercial-private');}
   else{if(mode==='revoked')granted=false;if(mode==='expired')now+=60001;await expect(session.inspectConfigMigration(()=>true)).rejects.toMatchObject({code:'SESSION_REQUIRED'});expect(factory).not.toHaveBeenCalled();}
   await session.close();await expect(session.stageConfigMigration('1'.repeat(64),()=>true)).rejects.toMatchObject({code:'SESSION_REQUIRED'});
  }finally{await session.close();}
 });
 it('does not reuse the viewer or DevTest session and closes all capabilities on logout',async()=>{
  const config=()=>({begin:vi.fn(async()=>({authorizationUrl:'https://backboard.railway.com/oauth/auth',completed:Promise.resolve(true)})),isAuthenticated:()=>true,close:vi.fn(),expiresAt:()=>Date.now()+60000,grantStatus:()=>null,inspectConfigMigration:vi.fn(async()=>review()),stageConfigMigration:vi.fn(async()=>review()),saveConfigMigration:vi.fn()});
  const viewer=config(),devtest=config(),commercial=config(),factory=vi.fn(()=>commercial as any),oauth=createBrowserOAuth(()=>viewer as any,()=>devtest as any,false,undefined,undefined,factory);
  await expect(oauth.inspectCommercialMigration!(()=>true,Date.now()+60000)).rejects.toMatchObject({code:'SESSION_REQUIRED'});expect(factory).not.toHaveBeenCalled();await oauth.begin(()=>true);await Promise.resolve();
  await expect(oauth.inspectCommercialMigration!(()=>true,Date.now()+60000)).rejects.toMatchObject({code:'SESSION_REQUIRED'});await oauth.beginCommercialConfig!(()=>true);await Promise.resolve();
  await oauth.inspectCommercialMigration!(()=>true,Date.now()+60000);expect(commercial.inspectConfigMigration).toHaveBeenCalledOnce();expect(devtest.inspectConfigMigration).not.toHaveBeenCalled();expect(viewer.inspectConfigMigration).not.toHaveBeenCalled();
  await expect(oauth.stageCommercialMigration!('1'.repeat(64),()=>true,Date.now()-1)).rejects.toMatchObject({code:'SESSION_REQUIRED'});oauth.close();expect(commercial.close).toHaveBeenCalledOnce();await expect(oauth.saveCommercialMigration!('1'.repeat(64),()=>true,Date.now()+60000)).rejects.toMatchObject({code:'SESSION_REQUIRED'});
 });
});
describe('Commercial local HTTP surface uses existing operator and CSRF gates',()=>{
 it('requires its separate session, rejects GET/CSRF/replays and shares the mutation lock',async()=>{
  let connected=false,release!:()=>void;const inspect=vi.fn(async()=>review()),stage=vi.fn(async()=>new Promise<MigrationReview>(r=>{release=()=>r(review());})),devtest=vi.fn();
  const oauth:BrowserOAuthHooks={begin:async()=>'',close:()=>{connected=false;},state:()=> 'CONNECTED',read:async()=>null,beginCommercialConfig:async()=>{connected=true;return 'https://backboard.railway.com/oauth/auth';},commercialConfigState:()=>connected?'CONNECTED':'DISCONNECTED',inspectCommercialMigration:inspect,stageCommercialMigration:stage,saveCommercialMigration:async()=>{throw Error('synthetic-private-error');},inspectDevtestMigration:devtest};
  const server=createLocalStatusServer('isolated-operator-password','isolated',undefined,oauth);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();if(!addr||typeof addr==='string')throw Error();const host='127.0.0.1:'+addr.port;
  const send=(url:string,method:string,headers:Record<string,string>={})=>new Promise<{code:number;body:string;cookie:string}>((done,reject)=>{const req=request({hostname:'127.0.0.1',port:addr.port,path:url,method,headers:{host,...headers}},r=>{let body='';r.on('data',v=>body+=v);r.on('end',()=>done({code:r.statusCode!,body,cookie:r.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.on('error',reject);req.end();});
  try{
   const login=await send('/','GET',{'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:isolated-operator-password').toString('base64')});
   const metadata={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie},headers={...metadata,origin:'http://'+host,'x-update-manager-request':'1','content-length':'0'},base='/oauth/commercial-config/migration/';
   expect((await send(base+'review','POST',headers)).code).toBe(403);expect(inspect).not.toHaveBeenCalled();expect((await send('/oauth/commercial-config/start','POST',headers)).code).toBe(200);
   expect((await send(base+'review','GET',metadata)).code).not.toBe(200);expect((await send(base+'review','POST',{...headers,origin:'https://untrusted.invalid'})).code).toBe(403);expect((await send(base+'stage','POST',headers)).code).toBe(400);
   expect((await send(base+'review','POST',headers)).code).toBe(200);expect(inspect).toHaveBeenCalledOnce();
   const pending=send(base+'stage?review='+'1'.repeat(64),'POST',headers);await vi.waitFor(()=>expect(stage).toHaveBeenCalledOnce());expect((await send(base+'review','POST',headers)).code).toBe(409);release();expect((await pending).code).toBe(200);
   const failed=await send(base+'save?review='+'1'.repeat(64),'POST',headers);expect(failed.code).toBe(409);expect(failed.body).toContain('PROVIDER_UNAVAILABLE');expect(failed.body).not.toContain('synthetic-private-error');expect(devtest).not.toHaveBeenCalled();
   connected=false;expect((await send(base+'save?review='+'1'.repeat(64),'POST',headers)).code).toBe(403);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
 });
});
