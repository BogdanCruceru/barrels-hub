import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
import { persistentClientApplicationSession, revokePersistentClientApplicationSession, authenticateDevtestApplication, persistentDevtestApplicationSession, revokePersistentDevtestApplicationSession, collectHttpsHealth, collectDevtestWebSmoke, collectAuthenticatedWebSmoke, isTrustedAuthenticatedWebSmoke, isTrustedDevtestWebSmoke, isPublicHealthAddress } from "./https-health-collector";
import type { ViewerCredentialVault } from "./windows-credential-vault";
import { collectClientIphoneRouteHealth, isTrustedClientIphoneRouteHealth } from './https-health-collector';

function answer(status: number, body: string, contentType = "application/json") {
  mocks.request.mockImplementation((_options, cb) => {
    const req = new EventEmitter() as EventEmitter & { end(): void };
    req.end = () => { const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string,string>; destroy(): void }; res.statusCode = status; res.headers = { "content-type": contentType }; res.destroy = () => {}; cb(res); if (status < 300 || status >= 400) { res.emit("data", Buffer.from(body)); res.emit("end"); } };
    return req;
  });
}
function answerAuth(replies: { status:number; body:string; cookie?:string; cacheControl?:string }[]) {
  mocks.request.mockImplementation((_options, cb) => {
    const req = new EventEmitter() as any;
    req.end = () => {
      const next = replies.shift(); if (!next) throw Error('UNEXPECTED_SYNTHETIC_REQUEST');
      const res = new EventEmitter() as any; res.statusCode=next.status; res.headers={ 'content-type':'application/json', 'cache-control':next.cacheControl ?? 'no-store', ...(next.cookie ? { 'set-cookie':[next.cookie] } : {}) }; res.destroy=()=>{};
      cb(res); res.emit('data',Buffer.from(next.body)); res.emit('end');
    };
    return req;
  });
}
function memoryVault() {
  let stored:string|null=null,locked=false;
  const vault:ViewerCredentialVault={load:async()=>stored,save:async value=>{stored=value},markPending:async value=>{stored=value},clear:async()=>{stored=null},withLock:async action=>{if(locked)throw Error('BUSY');locked=true;try{return await action()}finally{locked=false}}};
  return {vault,stored:()=>stored};
}
describe("HTTPS health collector with mocked DNS and HTTPS", () => {
  beforeEach(() => { mocks.lookup.mockReset().mockResolvedValue([{ address: "8.8.8.8", family: 4 }]); mocks.request.mockReset(); });
  afterEach(() => vi.useRealTimers());
  it('seals only a single fixed Client Web ready GET with TLS, exact protocol contract and no-store',async()=>{
    answerAuth([{status:200,body:JSON.stringify({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'},private:'isolated-private-body'}),cacheControl:'private, no-store'}]);
    const r=await collectClientIphoneRouteHealth();expect(r).toMatchObject({source:'FIXED_CLIENT_WEB_HTTPS_TLS',path:'/api/v1/health/ready',status:'PASS',httpStatus:200,noStore:true,runtimeAttribution:'NOT_ATTESTED'});
    expect(isTrustedClientIphoneRouteHealth(r)).toBe(true);expect(isTrustedClientIphoneRouteHealth({...r})).toBe(false);expect(Object.isFrozen(r)).toBe(true);expect(Date.parse(r.expiresAt)-Date.parse(r.observedAt)).toBe(30000);
    expect(mocks.lookup).toHaveBeenCalledWith('romantic-respect-production-2bb8.up.railway.app',{all:true,family:4});
    const options=mocks.request.mock.calls[0]![0];expect(options).toMatchObject({protocol:'https:',hostname:'romantic-respect-production-2bb8.up.railway.app',servername:'romantic-respect-production-2bb8.up.railway.app',path:'/api/v1/health/ready',method:'GET',family:4,port:443,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false});
    const cb=vi.fn();options.lookup('ignored',{},cb);expect(cb).toHaveBeenCalledWith(null,'8.8.8.8',4);expect(options.headers.authorization).toBeUndefined();expect(mocks.request).toHaveBeenCalledTimes(1);expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it.each(['dns','tls','redirect','size','contract','no-store'])('keeps Client route health UNKNOWN on %s without retry',async mode=>{
    const body=JSON.stringify({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}});
    answerAuth([{status:mode==='redirect'?302:200,body:mode==='size'?'x'.repeat(65537):mode==='contract'?'{}':body,cacheControl:mode==='no-store'?'x-no-store':'no-store'}]);
    if(mode==='dns')mocks.lookup.mockResolvedValue([{address:'127.0.0.1',family:4}]);
    if(mode==='tls')mocks.request.mockImplementation(()=>{const req=new EventEmitter() as any;req.end=()=>queueMicrotask(()=>req.emit('error',Object.assign(Error('isolated-private-error'),{code:'CERT_HAS_EXPIRED'})));return req;});
    const r=await collectClientIphoneRouteHealth();expect(r.status).toBe('UNKNOWN');expect(mocks.request).toHaveBeenCalledTimes(mode==='dns'?0:1);expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('uses a disposable renewable DevTest login and revokes its synthetic session',async()=>{
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({userId})).toString('base64url')}.c2ln`;
    answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:200,body:JSON.stringify({accessToken:token,principal:{userId}}),cookie:'__Host-barrels_refresh=rt1.k1.SYNTHETIC; Path=/; HttpOnly; Secure; SameSite=Lax'},{status:204,body:''}]);
    const session=await authenticateDevtestApplication({username:'Synthetic.Operator',pin:'2468'});
    expect(session).toMatchObject({token,userId});expect(await session.dispose?.()).toBe(true);expect(await session.dispose?.()).toBe(true);
    const options=mocks.request.mock.calls.map(call=>call[0]);
    expect(options.map(option=>option.path)).toEqual(['/api/v1/auth/refresh','/api/v1/auth/login','/api/v1/auth/logout']);
    expect(options.every(option=>option.hostname==='barrelsweb-production.up.railway.app'&&option.method==='POST'&&option.rejectUnauthorized===true)).toBe(true);
    expect(options[1].headers).toMatchObject({origin:'https://barrelsweb-production.up.railway.app','x-barrels-session':'renewable-v1'});
    expect(options[2].headers.cookie).toBe('__Host-barrels_refresh=rt1.k1.SYNTHETIC');
  });
  it('uses legacy login only after the API explicitly reports renewable sessions disabled',async()=>{
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({userId})).toString('base64url')}.c2ln`;
    answerAuth([{status:404,body:'{"error":"renewable_sessions_unavailable"}'},{status:201,body:JSON.stringify({accessToken:token,principal:{userId}})}]);
    const session=await authenticateDevtestApplication({username:'synthetic.operator',pin:'2468'});expect(await session.dispose?.()).toBe(true);
    expect(mocks.request).toHaveBeenCalledTimes(2);expect(mocks.request.mock.calls[1]![0].headers['x-barrels-session']).toBeUndefined();
  });
  it('does not fall back to legacy after a renewable login rejection or an ambiguous probe',async()=>{
    answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:404,body:'{"error":"renewable_sessions_unavailable"}'}]);
    await expect(authenticateDevtestApplication({username:'synthetic.operator',pin:'2468'})).rejects.toThrow('APPLICATION_AUTH_UNAVAILABLE');expect(mocks.request).toHaveBeenCalledTimes(2);
    mocks.request.mockClear();answerAuth([{status:401,body:'{"error":"auth_invalid"}',cacheControl:'public'}]);
    await expect(authenticateDevtestApplication({username:'synthetic.operator',pin:'2468'})).rejects.toThrow('APPLICATION_AUTH_UNAVAILABLE');expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it('stores a renewable DevTest session and rotates it after a synthetic restart without retaining the PIN',async()=>{
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({sub:userId})).toString('base64url')}.c2ln`,memory=memoryVault(),credentials=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));
    const cookie=(value:string)=>`__Host-barrels_refresh=${value}; Path=/; HttpOnly; Secure; SameSite=Lax`;
    answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:200,body:JSON.stringify({accessToken:token,principal:{userId}}),cookie:cookie('rt1.k1.SYNTHETIC1')},{status:200,body:JSON.stringify({accessToken:token}),cookie:cookie('rt1.k1.SYNTHETIC2')}]);
    expect(await persistentDevtestApplicationSession(memory.vault,credentials)).toEqual({token,userId});expect(credentials).toHaveBeenCalledOnce();expect(memory.stored()).toBe('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC1');expect(memory.stored()).not.toContain('2468');
    expect(await persistentDevtestApplicationSession(memory.vault,credentials)).toEqual({token,userId});expect(credentials).toHaveBeenCalledOnce();expect(memory.stored()).toBe('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC2');
    expect(mocks.request.mock.calls.map(call=>call[0].path)).toEqual(['/api/v1/auth/refresh','/api/v1/auth/login','/api/v1/auth/refresh']);
    expect(mocks.request.mock.calls[2]![0].headers.cookie).toBe('__Host-barrels_refresh=rt1.k1.SYNTHETIC1');
  });
  it('requires fresh credentials after a revoked renewable DevTest session',async()=>{
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({sub:userId})).toString('base64url')}.c2ln`,memory=memoryVault(),credentials=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));
    await memory.vault.save('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.OLD');
    answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:401,body:'{"error":"auth_invalid"}'},{status:200,body:JSON.stringify({accessToken:token,principal:{userId}}),cookie:'__Host-barrels_refresh=rt1.k1.NEW; Path=/; HttpOnly; Secure; SameSite=Lax'}]);
    expect(await persistentDevtestApplicationSession(memory.vault,credentials)).toEqual({token,userId});expect(credentials).toHaveBeenCalledOnce();expect(memory.stored()).toBe('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.NEW');
  });
  it('rejects a renewable login if its cookie is missing required security attributes',async()=>{
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({sub:userId})).toString('base64url')}.c2ln`;
    answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:200,body:JSON.stringify({accessToken:token,principal:{userId}}),cookie:'__Host-barrels_refresh=rt1.k1.INSECURE; Path=/; HttpOnly'}]);
    await expect(authenticateDevtestApplication({username:'synthetic.operator',pin:'2468'})).rejects.toThrow('APPLICATION_AUTH_UNAVAILABLE');
  });
  it('does not reuse a DevTest refresh credential after an ambiguous response',async()=>{
    const memory=memoryVault(),credentials=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));await memory.vault.save('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.OLD');
    answerAuth([{status:500,body:'{}'}]);await expect(persistentDevtestApplicationSession(memory.vault,credentials)).rejects.toThrow('APPLICATION_AUTH_UNAVAILABLE');
    expect(memory.stored()).toBe('devtest-v1:pending');expect(credentials).not.toHaveBeenCalled();expect(mocks.request).toHaveBeenCalledOnce();
  });
  it('reports fixed session diagnostics without exposing vault, dialog or authentication failures',async()=>{
    const secretMarker='SYNTHETIC_PRIVATE_FAILURE',memory=memoryVault(),credentials=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));
    const locked={...memory.vault,withLock:async()=>{throw Error(secretMarker)}};
    const vaultError=await persistentDevtestApplicationSession(locked,credentials).catch(error=>error);
    expect(vaultError).toMatchObject({message:'APPLICATION_AUTH_UNAVAILABLE',diagnostic:'SESSION_VAULT_UNAVAILABLE'});expect(credentials).not.toHaveBeenCalled();expect(JSON.stringify(vaultError)).not.toContain(secretMarker);
    const dialogError=await persistentDevtestApplicationSession(memory.vault,async()=>{throw Error(secretMarker)}).catch(error=>error);
    expect(dialogError).toMatchObject({message:'APPLICATION_AUTH_UNAVAILABLE',diagnostic:'SESSION_DIALOG_UNAVAILABLE'});expect(JSON.stringify(dialogError)).not.toContain(secretMarker);
    answerAuth([{status:500,body:'{}'}]);const authError=await persistentDevtestApplicationSession(memory.vault,credentials).catch(error=>error);
    expect(authError).toMatchObject({message:'APPLICATION_AUTH_UNAVAILABLE',diagnostic:'SESSION_AUTH_UNAVAILABLE'});expect(JSON.stringify(authError)).not.toContain(secretMarker);
    const controller=new AbortController();controller.abort();const cancelled=await persistentDevtestApplicationSession(memory.vault,credentials,controller.signal).catch(error=>error);
    expect(cancelled).toMatchObject({message:'APPLICATION_AUTH_UNAVAILABLE',diagnostic:'SESSION_CANCELLED'});
  });
  it.each([
    ['APPLICATION_DIALOG_START_FAILED','SESSION_DIALOG_START_FAILED'],
    ['APPLICATION_DIALOG_PROCESS_FAILED','SESSION_DIALOG_PROCESS_FAILED'],
    ['APPLICATION_DIALOG_CANCELLED','SESSION_DIALOG_CANCELLED'],
    ['APPLICATION_DIALOG_TIMEOUT','SESSION_DIALOG_TIMEOUT'],
    ['APPLICATION_DIALOG_INVALID_RESPONSE','SESSION_DIALOG_INVALID_RESPONSE'],
  ])('preserves the fixed dialog diagnostic %s',async(code,diagnostic)=>{
    const memory=memoryVault(),error=await persistentDevtestApplicationSession(memory.vault,async()=>{throw Error(code)}).catch(value=>value);
    expect(error).toMatchObject({message:'APPLICATION_AUTH_UNAVAILABLE',diagnostic});expect(memory.stored()).toBeNull();expect(mocks.request).not.toHaveBeenCalled();
  });
  it('classifies failures reading or writing the session vault without changing the rotation fence',async()=>{
    const memory=memoryVault(),credentials=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));
    const readFailure={...memory.vault,load:async()=>{throw Error('SYNTHETIC_PRIVATE_FAILURE')}};
    await expect(persistentDevtestApplicationSession(readFailure,credentials)).rejects.toMatchObject({diagnostic:'SESSION_VAULT_UNAVAILABLE'});expect(credentials).not.toHaveBeenCalled();
    await memory.vault.save('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.OLD');
    const writeFailure={...memory.vault,save:async()=>{throw Error('SYNTHETIC_PRIVATE_FAILURE')}};
    const userId='11111111-1111-1111-1111-111111111111',token=`e30.${Buffer.from(JSON.stringify({sub:userId})).toString('base64url')}.c2ln`;
    answerAuth([{status:200,body:JSON.stringify({accessToken:token}),cookie:'__Host-barrels_refresh=rt1.k1.NEW; Path=/; HttpOnly; Secure; SameSite=Lax'}]);
    await expect(persistentDevtestApplicationSession(writeFailure,credentials)).rejects.toMatchObject({diagnostic:'SESSION_VAULT_UNAVAILABLE'});expect(memory.stored()).toBe('devtest-v1:pending');expect(credentials).not.toHaveBeenCalled();
  });
  it('only reports DevTest revocation after the fixed logout succeeds',async()=>{
    const memory=memoryVault();expect(await revokePersistentDevtestApplicationSession(memory.vault)).toBe('NOT_CONFIGURED');
    await memory.vault.save('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC');answerAuth([{status:204,body:''}]);
    expect(await revokePersistentDevtestApplicationSession(memory.vault)).toBe('REVOKED');expect(memory.stored()).toBeNull();expect(mocks.request.mock.calls[0]![0].path).toBe('/api/v1/auth/logout');
    await memory.vault.save('devtest-v1:ready:__Host-barrels_refresh=rt1.k1.OTHER');answerAuth([{status:500,body:'{}'}]);
    expect(await revokePersistentDevtestApplicationSession(memory.vault)).toBe('UNKNOWN');expect(memory.stored()).toBe('devtest-v1:pending');
    expect(await revokePersistentDevtestApplicationSession(memory.vault)).toBe('UNKNOWN');expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it("accepts only approved targets and pins public DNS to a fixed GET with TLS validation", async () => {
    answer(200, JSON.stringify({ status: "ready", protocols: { reassignment: "a", reconciliation: "b" } }));
    const r = await collectHttpsHealth("development-test", "api");
    expect(r).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false });
    const options = mocks.request.mock.calls[0]![0];
    expect(options).toMatchObject({ hostname: "barrelsapi-production.up.railway.app", method: "GET", path: "/api/v1/health/ready", rejectUnauthorized: true, servername: "barrelsapi-production.up.railway.app", agent: false });
    const cb = vi.fn(); options.lookup("host", {}, cb); expect(cb).toHaveBeenCalledWith(null, "8.8.8.8", 4);
    expect((await collectHttpsHealth("https://evil.invalid", "api")).status).toBe("BLOCKED");
    expect((await collectHttpsHealth("commercial", "admin")).status).toBe("BLOCKED");
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it("maps all six approved domains and does not treat web availability as health", async () => {
    answer(200, "<html><script src='app.js'></script></html>", "text/html");
    for (const id of ["development-test", "client-production", "commercial"]) {
      const r = await collectHttpsHealth(id, "web"); expect(r.status).toBe("UNKNOWN");
    }
    expect(mocks.request.mock.calls.map(c => c[0].hostname)).toEqual(["barrelsweb-production.up.railway.app", "romantic-respect-production-2bb8.up.railway.app", "report-track-web-production.up.railway.app"]);
    answer(200, "{}");
    for (const id of ["development-test", "client-production", "commercial"]) await collectHttpsHealth(id, "api");
    expect(mocks.request.mock.calls.slice(3).map(c => c[0].hostname)).toEqual(["barrelsapi-production.up.railway.app", "balanced-solace-production-8717.up.railway.app", "report-track-api-production.up.railway.app"]);
  });
  it("reports shell markers separately without claiming authenticated health or running the app", async () => {
    answer(200, "<html><div id='root'></div><script src='app.js'></script></html>", "text/html; charset=utf-8");
    const r = await collectHttpsHealth("development-test", "web");
    expect(r).toMatchObject({ status: "UNKNOWN", reason: "WEB_CONTENT_UNAUTHENTICATED", httpStatus: 200, smokeTests: "SHELL_MARKERS_ONLY_UNVERIFIED", provenance: "UNVERIFIED", authorizedToDeploy: false });
    expect(mocks.request).toHaveBeenCalledTimes(1);
    answer(200, "<html><script src='app.js'></script></html>", "text/html");
    expect((await collectHttpsHealth("development-test", "web")).smokeTests).toBe("UNKNOWN");
  });
  it("checks only the fixed DevTest TLS origin and a bounded same-origin JavaScript asset", async () => {
    mocks.request.mockImplementation((options, cb) => {
      const req=new EventEmitter() as any; req.end=()=>{const res=new EventEmitter() as any;res.statusCode=200;res.headers={'content-type':options.path==='/'?'text/html':'application/javascript'};res.destroy=()=>{};cb(res);res.emit('data',Buffer.from(options.path==='/'?'<html><div id="root"></div><script type="module" src="/assets/index-abc123.js"></script></html>':'const synthetic = true;'));res.emit('end')};return req;
    });
    const proof=await collectDevtestWebSmoke();expect(proof).toMatchObject({status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:'development-test',authorizedToDeploy:false});expect(isTrustedDevtestWebSmoke(proof)).toBe(true);
    expect(mocks.request.mock.calls.map(c=>c[0].path)).toEqual(['/','/assets/index-abc123.js']);expect(mocks.request.mock.calls[1]![0]).toMatchObject({hostname:'barrelsweb-production.up.railway.app',method:'GET',rejectUnauthorized:true,headers:{range:'bytes=0-4095'}});
    expect(isTrustedDevtestWebSmoke({...proof})).toBe(false);
  });
  it("refuses cross-origin or malformed shell assets without contacting them", async () => {
    for(const src of ['https://evil.invalid/x.js','/assets/../private.js','/api/data.js','/assets/x.js?secret=1']) {
      answer(200,`<html><div id='root'></div><script src='${src}'></script></html>`,'text/html');
      const before=mocks.request.mock.calls.length;const result=await collectDevtestWebSmoke();expect(result.status).toBe('UNKNOWN');expect(isTrustedDevtestWebSmoke(result)).toBe(false);expect(mocks.request.mock.calls.length-before).toBe(1);
    }
  });
  it("does not claim smoke success for access restriction or an HTML asset response", async () => {
    answer(403,'not-disclosed','text/html');expect((await collectDevtestWebSmoke()).status).toBe('BLOCKED');
    answer(200,"<html><div id='root'></div><script src='/assets/x.js'></script></html>",'text/html');const proof=await collectDevtestWebSmoke();expect(proof.status).toBe('UNKNOWN');expect(isTrustedDevtestWebSmoke(proof)).toBe(false);
  });
  it("checks an existing app session through only the selected fixed Web origin", async () => {
    const userId="11111111-1111-1111-1111-111111111111",credential={token:"synthetic.header.signature",userId};
    answer(200,JSON.stringify({userId,displayName:"Synthetic",roles:["STAFF"],locationIds:[]}));
    for(const id of ["development-test","client-production"]){const proof=await collectAuthenticatedWebSmoke(id,credential);expect(proof).toMatchObject({status:"AUTHENTICATED_SMOKE_OK",targetId:id,authorizedToDeploy:false});expect(isTrustedAuthenticatedWebSmoke(proof)).toBe(true);expect(JSON.stringify(proof)).not.toContain(credential.token);}
    expect(mocks.request.mock.calls.map(call=>call[0].hostname)).toEqual(["barrelsweb-production.up.railway.app","romantic-respect-production-2bb8.up.railway.app"]);
    expect(mocks.request.mock.calls.every(call=>call[0].path==="/api/v1/me" && call[0].method==="GET" && call[0].rejectUnauthorized===true)).toBe(true);
    expect((await collectAuthenticatedWebSmoke("commercial",credential)).status).toBe("UNKNOWN");expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it("refuses invalid sessions, wrong principals and inaccessible authenticated endpoints", async () => {
    const credential={token:"synthetic.header.signature",userId:"11111111-1111-1111-1111-111111111111"};
    expect((await collectAuthenticatedWebSmoke("development-test",{...credential,token:"invalid token"})).status).toBe("UNKNOWN");expect(mocks.request).not.toHaveBeenCalled();
    answer(401,"synthetic-private");expect((await collectAuthenticatedWebSmoke("development-test",credential)).status).toBe("BLOCKED");
    answer(200,JSON.stringify({userId:"22222222-2222-2222-2222-222222222222",displayName:"Other",roles:["STAFF"],locationIds:[]}));const wrong=await collectAuthenticatedWebSmoke("development-test",credential);expect(wrong.status).toBe("UNKNOWN");expect(isTrustedAuthenticatedWebSmoke(wrong)).toBe(false);expect(JSON.stringify(wrong)).not.toContain("22222222");
  });
  it("reports 403 as a possible access restriction without attributing it to Edge", async () => {
    answer(403, "synthetic-sensitive-body");
    for (const role of ["api", "web"] as const) {
      const result = await collectHttpsHealth("development-test", role);
      expect(result).toMatchObject({ status: "BLOCKED", reason: "ACCESS_RESTRICTED_POSSIBLE", authorizedToDeploy: false });
      expect(JSON.stringify(result)).not.toMatch(/synthetic-sensitive-body|railway.edge/i);
    }
    answer(401, "");
    expect(await collectHttpsHealth("development-test", "api")).toMatchObject({ status: "BLOCKED", reason: "HTTP_NOT_OK", authorizedToDeploy: false });
    answer(200, JSON.stringify({ status: "ready", protocols: { reassignment: "a", reconciliation: "b" } }));
    expect(await collectHttpsHealth("development-test", "api")).toMatchObject({ status: "UNKNOWN", reason: "API_READINESS_UNAUTHENTICATED", authorizedToDeploy: false });
  });
  it("rejects private, special and mixed DNS answers and IPv6", async () => {
    for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "::1", "::ffff:8.8.8.8"]) expect(isPublicHealthAddress(ip)).toBe(false);
    mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 }]);
    expect((await collectHttpsHealth("commercial", "web")).reason).toBe("UNSAFE_DNS"); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("rejects redirects, oversized responses and invalid JSON without leaking data", async () => {
    answer(302, ""); expect((await collectHttpsHealth("commercial", "web")).reason).toBe("REDIRECT");
    answer(200, "x".repeat(65537)); expect((await collectHttpsHealth("commercial", "web")).reason).toBe("TOO_LARGE");
    answer(200, "sensitive-synthetic"); const r = await collectHttpsHealth("commercial", "api"); expect(r.reason).toBe("API_RESPONSE_INCOMPLETE"); expect(JSON.stringify(r)).not.toContain("sensitive-synthetic");
  });
  it("times out stalled DNS without starting HTTPS", async () => {
    vi.useFakeTimers(); mocks.lookup.mockReturnValue(new Promise(() => {}));
    const p = collectHttpsHealth("commercial", "api"); await vi.advanceTimersByTimeAsync(8000);
    expect((await p).reason).toBe("TIMEOUT"); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("sanitizes TLS errors and bounds a stalled HTTP response", async () => {
    mocks.request.mockImplementation(() => { const req = new EventEmitter() as EventEmitter & { end(): void }; req.end = () => req.emit("error", new Error("synthetic-secret")); return req; });
    const failure = await collectHttpsHealth("commercial", "api");
    expect(failure.reason).toBe("NETWORK"); expect(JSON.stringify(failure)).not.toContain("synthetic-secret");
    vi.useFakeTimers();
    mocks.request.mockImplementation(() => { const req = new EventEmitter() as EventEmitter & { end(): void }; req.end = () => {}; return req; });
    const pending = collectHttpsHealth("commercial", "web"); await vi.advanceTimersByTimeAsync(8000);
    expect((await pending).reason).toBe("TIMEOUT");
  });
});

it('binds Client login, restart refresh and revoke only to the Client origin and its own vault prefix',async()=>{
 const userId='11111111-1111-1111-1111-111111111111',token='e30.'+Buffer.from(JSON.stringify({sub:userId})).toString('base64url')+'.c2ln',memory=memoryVault(),provider=vi.fn(async()=>({username:'synthetic.operator',pin:'2468'}));
 mocks.request.mockReset();mocks.lookup.mockResolvedValue([{address:'1.1.1.1',family:4}]);
 const cookie=(v:string)=>'__Host-barrels_refresh='+v+'; Path=/; HttpOnly; Secure; SameSite=Lax';
 answerAuth([{status:401,body:'{"error":"auth_invalid"}'},{status:200,body:JSON.stringify({accessToken:token,principal:{userId}}),cookie:cookie('rt1.k1.CLIENT1')},{status:200,body:JSON.stringify({accessToken:token}),cookie:cookie('rt1.k1.CLIENT2')},{status:204,body:''}]);
 expect((await persistentClientApplicationSession(memory.vault,provider)).userId).toBe(userId);expect(memory.stored()?.startsWith('client-v1:ready:')).toBe(true);
 expect((await persistentClientApplicationSession(memory.vault,provider)).userId).toBe(userId);expect(provider).toHaveBeenCalledOnce();expect(await revokePersistentClientApplicationSession(memory.vault)).toBe('REVOKED');expect(memory.stored()).toBeNull();
 expect(mocks.request.mock.calls.every(c=>c[0].hostname==='romantic-respect-production-2bb8.up.railway.app')).toBe(true);
});
