import { get, request } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { createPersistentViewerOAuthTransport } from "./railway-oauth-transport";
import type { ViewerCredentialVault } from "./windows-credential-vault";
import { createBrowserOAuth } from "./browser-oauth";
import { createLocalStatusServer } from "./local-status-server";

const clientId="rlwy_oaci_synthetic",endpoint="https://backboard.railway.com/oauth/token";
const reply=(refresh:string,scope="openid project:viewer offline_access")=>({access_token:"synthetic-viewer-access",token_type:"Bearer",scope,expires_in:3600,refresh_token:refresh});
const callback=(path:string)=>new Promise<number>((resolve,reject)=>{get({hostname:"127.0.0.1",port:43187,path,agent:false,headers:{host:"127.0.0.1:43187"}},res=>{res.resume();res.on("end",()=>resolve(res.statusCode??0))}).on("error",reject)});
function memoryVault() {
  let stored:string|null=null,locked=false; const saves:string[]=[];
  const vault:ViewerCredentialVault={load:async()=>stored,save:async value=>{stored=value;saves.push(value)},markPending:async value=>{stored=value;saves.push(value)},clear:async()=>{stored=null},withLock:async action=>{if(locked)throw Error("VAULT_UNAVAILABLE");locked=true;try{return await action()}finally{locked=false}}};
  return {vault,saves,stored:()=>stored};
}

describe("persistent viewer OAuth with synthetic providers",()=>{
  it("requests consent, restores after restart and persists each rotated refresh value",async()=>{
    const memory=memoryVault(),requests:string[]=[];let generation=0;
    const exchange=vi.fn(async(request:{body:string})=>{const params=new URLSearchParams(request.body);requests.push(params.get('grant_type')!);if(params.get('grant_type')==='authorization_code')return reply('synthetic-refresh-1');expect(params.get('refresh_token')).toBe('synthetic-refresh-'+generation);return reply('synthetic-refresh-'+(++generation));});
    const first=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,undefined,undefined,undefined,undefined,memory.vault);
    try {
      const flow=await first.begin(),url=new URL(flow.authorizationUrl);expect(url.searchParams.get('scope')).toBe('openid project:viewer offline_access');expect(url.searchParams.get('prompt')).toBe('consent');expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(await callback(`/oauth/callback?code=synthetic&state=${url.searchParams.get('state')}&iss=https%3A%2F%2Fbackboard.railway.com`)).toBe(200);expect(await flow.completed).toBe(true);expect(first.isAuthenticated()).toBe(true);
      expect(memory.saves).toEqual(['viewer-v1:pending','viewer-v1:ready:synthetic-refresh-1']);expect(JSON.stringify(first)).not.toContain('synthetic-refresh');
    } finally {await first.close()}
    generation=1;const restarted=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,undefined,undefined,undefined,undefined,memory.vault);
    try {expect(await restarted.refresh()).toBe(true);expect(restarted.isAuthenticated()).toBe(true);expect(memory.stored()).toBe('viewer-v1:ready:synthetic-refresh-2');expect(requests).toEqual(['authorization_code','refresh_token']);}
    finally {await restarted.close()}
  });
  it("coalesces simultaneous renewal and never retries a possibly rotated token after a lost response",async()=>{
    const memory=memoryVault();await memory.vault.save('viewer-v1:ready:synthetic-refresh');let release!:()=>void;
    const exchange=vi.fn(async()=>{await new Promise<void>(resolve=>{release=resolve});throw Error('synthetic-network-error')});
    const session=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,undefined,undefined,undefined,undefined,memory.vault);
    try {const first=session.refresh(),second=session.refresh();await vi.waitFor(()=>expect(exchange).toHaveBeenCalledOnce());expect(memory.stored()).toBe('viewer-v1:pending');release();expect(await first).toBe(false);expect(await second).toBe(false);expect(await session.refresh()).toBe(false);expect(exchange).toHaveBeenCalledOnce();expect(session.isAuthenticated()).toBe(false);}
    finally {await session.close()}
    const restarted=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,undefined,undefined,undefined,undefined,memory.vault);
    try {expect(await restarted.refresh()).toBe(false);expect(exchange).toHaveBeenCalledOnce();}finally{await restarted.close()}
  });
  it("rejects a privileged or malformed refresh response and leaves the old credential unusable",async()=>{
    const memory=memoryVault();await memory.vault.save('viewer-v1:ready:synthetic-refresh');
    const exchange=vi.fn(async()=>reply('synthetic-new','openid project:member offline_access'));
    const session=createLocalOAuthSession(clientId,exchange,Date.now,undefined,()=>true,undefined,undefined,undefined,undefined,memory.vault);
    try {expect(await session.refresh()).toBe(false);expect(memory.stored()).toBe('viewer-v1:pending');expect(await session.refresh()).toBe(false);expect(exchange).toHaveBeenCalledOnce();}
    finally {await session.close()}
  });
  it("accepts only the fixed token endpoint and exact native authorization or refresh requests",async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify(reply('synthetic-new')),{status:200,headers:{'content-type':'application/json'}}));
    const transport=createPersistentViewerOAuthTransport(fetcher as typeof fetch);
    const body=new URLSearchParams({grant_type:'refresh_token',client_id:clientId,refresh_token:'synthetic-refresh'}).toString();
    expect(await transport({endpoint,body})).toMatchObject(reply('synthetic-new'));
    await expect(transport({endpoint:'https://evil.invalid',body})).rejects.toThrow('INVALID_REQUEST');
    await expect(transport({endpoint,body:body+'&scope=project%3Amember'})).rejects.toThrow('INVALID_REQUEST');
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("restores only after local sign-in and retains the viewer session after the status response",async()=>{
    const memory=memoryVault();await memory.vault.save('viewer-v1:ready:synthetic-refresh');
    const exchange=vi.fn(async()=>reply('synthetic-rotated'));
    const oauth=createBrowserOAuth(valid=>createLocalOAuthSession(clientId,exchange,Date.now,undefined,valid,undefined,undefined,undefined,undefined,memory.vault),undefined,true);
    const password='synthetic-local-password-12345',server=createLocalStatusServer(password,'synthetic',undefined,oauth);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();if(!address||typeof address==='string')throw Error('ADDRESS_INVALID');
    const host=`127.0.0.1:${address.port}`;
    const send=(url:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port:address.port,path:url,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',reject);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document'},same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'};
    try {
      expect((await send('/oauth/status',same)).status).toBe(401);expect(exchange).not.toHaveBeenCalled();
      const login=await send('/',{...nav,authorization:'Basic '+Buffer.from('operator:'+password).toString('base64')});
      const headers={...same,cookie:login.cookie},first=await send('/oauth/status',headers),second=await send('/oauth/status',headers);
      expect(JSON.parse(first.body)).toEqual({state:'CONNECTED',authorizedToDeploy:false});expect(JSON.parse(second.body)).toEqual({state:'CONNECTED',authorizedToDeploy:false});expect(exchange).toHaveBeenCalledOnce();
      expect(first.body+second.body).not.toContain('synthetic-refresh');expect(first.body+second.body).not.toContain('synthetic-viewer-access');
    } finally {await new Promise<void>(resolve=>server.close(()=>resolve()))}
  });
});
