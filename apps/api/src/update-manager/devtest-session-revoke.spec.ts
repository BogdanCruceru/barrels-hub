import { request } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";

describe("DevTest session revocation boundary with a synthetic provider",()=>{
  it("requires the local session and CSRF, and excludes concurrent revocation",async()=>{
    let release!:()=>void,throwNow=false;const revoke=vi.fn(()=>{if(throwNow)throw Error('synthetic-private-error');return new Promise<'REVOKED'>(resolve=>{release=()=>resolve('REVOKED')})});
    const password='synthetic-local-password-12345',oauth={begin:async()=>'',close:()=>{},state:()=>'DISCONNECTED' as const,read:async()=>({})};
    const server=createLocalStatusServer(password,'synthetic',undefined,oauth,undefined,undefined,undefined,undefined,{enabled:false,revokeAppSession:revoke});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const a=server.address();if(!a||typeof a==='string')throw Error('ADDRESS_INVALID');const host=`127.0.0.1:${a.port}`;
    const send=(url:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port:a.port,path:url,method,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',reject);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+password).toString('base64')},same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'},post={...same,origin:`http://${host}`,'x-update-manager-request':'1','content-length':'0'};
    try {
      expect((await send('/devtest-app-session/revoke','POST',post)).status).toBe(401);expect(revoke).not.toHaveBeenCalled();
      const login=await send('/','GET',nav),headers={...post,cookie:login.cookie};
      expect(JSON.parse((await send('/devtest-app-session/status','GET',{...same,cookie:login.cookie})).body)).toEqual({available:true,authorizedToDeploy:false});
      expect((await send('/devtest-app-session/revoke','POST',{...headers,origin:'https://evil.invalid'})).status).toBe(403);expect(revoke).not.toHaveBeenCalled();
      const first=send('/devtest-app-session/revoke','POST',headers);await vi.waitFor(()=>expect(revoke).toHaveBeenCalledOnce());
      expect((await send('/devtest-app-session/revoke','POST',headers)).status).toBe(409);release();expect(JSON.parse((await first).body)).toEqual({state:'REVOKED',authorizedToDeploy:false});
      throwNow=true;const failed=await send('/devtest-app-session/revoke','POST',headers);expect(JSON.parse(failed.body)).toEqual({state:'UNKNOWN',authorizedToDeploy:false});expect(failed.body).not.toContain('synthetic-private-error');
    } finally {release?.();await new Promise<void>(resolve=>server.close(()=>resolve()))}
  });
});
