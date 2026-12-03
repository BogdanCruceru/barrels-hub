import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
import { createSavedApplicationAccess, persistentClientApplicationSession, revokePersistentClientApplicationSession, authenticateDevtestApplication, persistentDevtestApplicationSession, revokePersistentDevtestApplicationSession, collectHttpsHealth, collectDevtestWebSmoke, collectAuthenticatedWebSmoke, isTrustedAuthenticatedWebSmoke, isTrustedDevtestWebSmoke, isPublicHealthAddress } from "./https-health-collector";
import type { ViewerCredentialVault } from "./windows-credential-vault";
import { collectClientIphoneRouteHealth, isTrustedClientIphoneRouteHealth, collectCommercialIphoneRouteHealth, isTrustedCommercialIphoneRouteHealth, applicationAuthDiagnostic, sanitizeApplicationAuthDiagnostic, requestClientIphoneApplicationSession, requestCommercialIphoneApplicationSession } from './https-health-collector';

function answer(status: number, body: string, contentType = "application/json") {
  mocks.request.mockImplementation((_options, cb) => {
    const req = new EventEmitter() as EventEmitter & { end(): void };
    req.end = () => { const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string,string>; destroy(): void }; res.statusCode = status; res.headers = { "content-type": contentType }; res.destroy = () => {}; cb(res); if (status < 300 || status >= 400) { res.emit("data", Buffer.from(body)); res.emit("end"); } };
    return req;
  });
}
function answerAuth(replies: { status:number; body:string; cookie?:string; cacheControl?:string; contentType?:string; encoding?:string; networkError?:boolean; responseError?:boolean; stall?:boolean }[]) {
  mocks.request.mockImplementation((options, cb) => {
    const req = new EventEmitter() as any;
    req.end = () => {
      const next = replies.shift(); if (!next) throw Error('UNEXPECTED_SYNTHETIC_REQUEST');
      if(next.networkError){req.emit('error',Error('SYNTHETIC_PRIVATE_TRANSPORT'));return;}
      if(next.stall){options.signal.addEventListener('abort',()=>req.emit('error',Error('SYNTHETIC_PRIVATE_ABORT')),{once:true});return;}
      const res = new EventEmitter() as any; res.statusCode=next.status; res.headers={ 'content-type':next.contentType??'application/json', 'cache-control':next.cacheControl ?? 'no-store', ...(next.cookie ? { 'set-cookie':[next.cookie] } : {}),...(next.encoding?{'content-encoding':next.encoding}:{}) }; res.destroy=()=>{};
      cb(res);if(next.responseError)res.emit('error',Error('SYNTHETIC_PRIVATE_RESPONSE'));else{res.emit('data',Buffer.from(next.body));res.emit('end');}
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
  const authUser='11111111-1111-1111-1111-111111111111',authToken=`e30.${Buffer.from(JSON.stringify({sub:authUser})).toString('base64url')}.c2ln`;
  const authCookie='__Host-barrels_refresh=rt1.k1.SYNTHETIC; Path=/; HttpOnly; Secure; SameSite=Lax',authBody=JSON.stringify({accessToken:authToken,principal:{userId:authUser}}),probe={status:401,body:'{"error":"auth_invalid"}'};
  const provider=()=>Promise.resolve({username:'synthetic.operator',pin:'2468'});
  it('seals Commercial ready proof only for its own fixed HTTPS Web host and contract',async()=>{
    answerAuth([{status:200,body:JSON.stringify({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}})}]);
    const proof=await collectCommercialIphoneRouteHealth();expect(proof).toMatchObject({status:'PASS',source:'FIXED_COMMERCIAL_WEB_HTTPS_TLS',noStore:true,httpStatus:200});expect(isTrustedCommercialIphoneRouteHealth(proof)).toBe(true);expect(isTrustedCommercialIphoneRouteHealth({...proof})).toBe(false);expect(isTrustedClientIphoneRouteHealth(proof)).toBe(false);expect(mocks.request).toHaveBeenCalledOnce();expect(mocks.request.mock.calls[0]![0]).toMatchObject({hostname:'report-track-web-production.up.railway.app',path:'/api/v1/health/ready',method:'GET',rejectUnauthorized:true,minVersion:'TLSv1.2'});
  });
  it.each(['redirect','http','contract','cache','network','private-dns'])('leaves Commercial readiness unverified on %s without retry',async mode=>{
    if(mode==='private-dns')mocks.lookup.mockResolvedValue([{address:'127.0.0.1',family:4}]);
    answerAuth([{status:mode==='redirect'?302:mode==='http'?503:200,body:JSON.stringify(mode==='contract'?{private:'SYNTHETIC_PRIVATE'}:{status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}}),cacheControl:mode==='cache'?'public':'no-store',networkError:mode==='network'}]);
    const proof=await collectCommercialIphoneRouteHealth();expect(proof.status).toBe('UNKNOWN');expect(mocks.request).toHaveBeenCalledTimes(mode==='private-dns'?0:1);expect(JSON.stringify(proof)).not.toContain('SYNTHETIC_PRIVATE');
  });
  it('bounds Commercial readiness and never repeats a timed-out GET',async()=>{vi.useFakeTimers();answerAuth([{status:0,body:'',stall:true}]);const pending=collectCommercialIphoneRouteHealth();await vi.advanceTimersByTimeAsync(8001);expect((await pending).status).toBe('UNKNOWN');expect(mocks.request).toHaveBeenCalledOnce();});
  it('keeps Commercial normal LOGIN and authenticated smoke on its own fixed Web host',async()=>{
    answerAuth([{status:200,body:authBody},{status:200,body:JSON.stringify({userId:authUser,displayName:'Synthetic',roles:['STAFF'],locationIds:[]})}]);
    const session=await requestCommercialIphoneApplicationSession(provider);
    expect(mocks.request).toHaveBeenCalledOnce();expect(mocks.request.mock.calls[0]![0]).toMatchObject({hostname:'report-track-web-production.up.railway.app',path:'/api/v1/auth/login',method:'POST'});
    expect(mocks.request.mock.calls[0]![0].headers.cookie).toBeUndefined();
    const smoke=await collectAuthenticatedWebSmoke('commercial',session);expect(smoke.status).toBe('AUTHENTICATED_SMOKE_OK');expect(isTrustedAuthenticatedWebSmoke(smoke)).toBe(true);
    expect(mocks.request.mock.calls[1]![0]).toMatchObject({hostname:'report-track-web-production.up.railway.app',path:'/api/v1/me'});expect(JSON.stringify(smoke)).not.toContain(authToken);await session.dispose!();
  });
  it('does not accept a rejected Commercial LOGIN or reuse the Client session',async()=>{
    answerAuth([{status:403,body:'{"private":"SYNTHETIC_PRIVATE"}'}]);const error=await requestCommercialIphoneApplicationSession(provider).catch(v=>v);
    expect(applicationAuthDiagnostic(error)).toEqual({phase:'LOGIN',httpStatus:403,code:'HTTP_AUTH_REJECTED'});expect(mocks.request).toHaveBeenCalledOnce();expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');
  });
  it('selects ordinary Client LOGIN explicitly, keeps the bearer transient and still requires authenticated /me',async()=>{
    answerAuth([{status:200,body:authBody},{status:200,body:JSON.stringify({userId:authUser,displayName:'Synthetic',roles:['STAFF'],locationIds:[]})}]);
    const credentials=vi.fn(provider),session=await requestClientIphoneApplicationSession(credentials);
    expect(credentials).toHaveBeenCalledOnce();expect(mocks.request).toHaveBeenCalledOnce();
    const login=mocks.request.mock.calls[0]![0];expect(login).toMatchObject({hostname:'romantic-respect-production-2bb8.up.railway.app',path:'/api/v1/auth/login',method:'POST',rejectUnauthorized:true,minVersion:'TLSv1.2'});
    for(const key of ['cookie','origin','x-barrels-session','authorization'])expect(Object.hasOwn(login.headers,key)).toBe(false);
    expect(isTrustedAuthenticatedWebSmoke(session)).toBe(false);
    const smoke=await collectAuthenticatedWebSmoke('client-production',session);expect(smoke.status).toBe('AUTHENTICATED_SMOKE_OK');expect(isTrustedAuthenticatedWebSmoke(smoke)).toBe(true);
    expect(JSON.stringify(smoke)).not.toContain(authToken);expect(await session.dispose!()).toBe(true);expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it.each([401,403,404,500])('stops ordinary Client LOGIN at HTTP %s without trying another mode',async status=>{
    answerAuth([{status,body:'{"private":"SYNTHETIC_PRIVATE_BODY"}'}]);
    const error=await requestClientIphoneApplicationSession(provider).catch(value=>value);
    expect(error.diagnostic).toBe('SESSION_AUTH_UNAVAILABLE');expect(applicationAuthDiagnostic(error)).toEqual({phase:'LOGIN',httpStatus:status,code:[401,403].includes(status)?'HTTP_AUTH_REJECTED':'HTTP_ERROR'});expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).toHaveBeenCalledOnce();
  });
  it.each([
    ['json','SYNTHETIC_PRIVATE_BODY','LOGIN_JSON_INVALID'],['token','{}','LOGIN_TOKEN_INVALID'],['principal',JSON.stringify({accessToken:authToken,principal:{userId:'22222222-2222-2222-2222-222222222222'}}),'LOGIN_PRINCIPAL_MISMATCH'],
  ])('rejects an invalid ordinary Client %s response without accepting a session',async(_mode,body,code)=>{
    answerAuth([{status:200,body}]);const error=await requestClientIphoneApplicationSession(provider).catch(value=>value);expect(applicationAuthDiagnostic(error)).toEqual({phase:'RESPONSE_VALIDATION',httpStatus:200,code});expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(JSON.stringify(error)).not.toContain(authToken);expect(mocks.request).toHaveBeenCalledOnce();
  });
  it('reports a normal Client network failure without retry or exposing the transport',async()=>{
    answerAuth([{status:0,body:'',networkError:true}]);const error=await requestClientIphoneApplicationSession(provider).catch(value=>value);expect(applicationAuthDiagnostic(error)).toEqual({phase:'LOGIN',httpStatus:null,code:'NETWORK_ERROR'});expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).toHaveBeenCalledOnce();
  });
  it('bounds ordinary Client LOGIN and distinguishes an expired local sign-in attempt',async()=>{
    vi.useFakeTimers();answerAuth([{status:0,body:'',stall:true}]);const failure=requestClientIphoneApplicationSession(provider).catch(value=>value);await vi.advanceTimersByTimeAsync(8001);const error=await failure;expect(applicationAuthDiagnostic(error)).toEqual({phase:'LOGIN',httpStatus:null,code:'TIMEOUT'});expect(mocks.request).toHaveBeenCalledOnce();
  });
  it.each(['APPLICATION_DIALOG_START_FAILED','APPLICATION_DIALOG_CANCELLED','APPLICATION_DIALOG_TIMEOUT','APPLICATION_DIALOG_INVALID_RESPONSE','SYNTHETIC_PRIVATE_FAILURE'])('preserves the ordinary Client dialog failure %s before any authentication request',async code=>{
    const error=await requestClientIphoneApplicationSession(async()=>{throw Error(code)}).catch(value=>value);expect(error.message).toBe('APPLICATION_AUTH_UNAVAILABLE');expect(error.diagnostic).toBe(code==='SYNTHETIC_PRIVATE_FAILURE'?'SESSION_DIALOG_UNAVAILABLE':code.replace('APPLICATION_','SESSION_'));expect(applicationAuthDiagnostic(error)).toBeNull();expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).not.toHaveBeenCalled();
  });
  it('keeps the renewable Client probe fail-closed rather than treating HTTP 403 as session expiry',async()=>{
    answerAuth([{status:403,body:'{"error":"request_forbidden"}'}]);const error=await authenticateDevtestApplication(await provider(),undefined,undefined,'client-production').catch(value=>value);
    expect(applicationAuthDiagnostic(error)).toEqual({phase:'REFRESH_PROBE',httpStatus:403,code:'HTTP_AUTH_REJECTED'});expect(mocks.request).toHaveBeenCalledOnce();
  });
  it('still refuses a wrong or expired bearer at the Client authenticated-smoke boundary',async()=>{
    answerAuth([{status:200,body:authBody},{status:401,body:'{}'}]);const session=await requestClientIphoneApplicationSession(provider);const smoke=await collectAuthenticatedWebSmoke('client-production',session);expect(smoke.status).toBe('BLOCKED');expect(isTrustedAuthenticatedWebSmoke(smoke)).toBe(false);expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it.each([
    [500,'HTTP_ERROR'],[401,'HTTP_AUTH_REJECTED'],[403,'HTTP_AUTH_REJECTED'],
    [404,'RENEWABLE_SESSIONS_UNAVAILABLE'],[409,'AUTH_SESSION_LIMIT_REACHED'],[503,'AUTH_VERIFICATION_UNAVAILABLE'],
  ])('retains only LOGIN HTTP %s and an allowlisted code %s, without legacy fallback',async(status,code)=>{
    const errors:Record<string,string>={RENEWABLE_SESSIONS_UNAVAILABLE:'renewable_sessions_unavailable',AUTH_SESSION_LIMIT_REACHED:'auth_session_limit_reached',AUTH_VERIFICATION_UNAVAILABLE:'auth_verification_unavailable'};
    answerAuth([probe,{status,body:JSON.stringify({error:errors[code]??'SYNTHETIC_PRIVATE_BODY',private:'SYNTHETIC_PRIVATE_BODY'})}]);
    const error=await persistentClientApplicationSession(memoryVault().vault,provider).catch(value=>value);
    expect(error.diagnostic).toBe('SESSION_AUTH_UNAVAILABLE');expect(applicationAuthDiagnostic(error)).toEqual({phase:'LOGIN',httpStatus:status,code});
    expect(Object.keys(error).sort()).toEqual(['authDiagnostic','diagnostic']);expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['probe-http','REFRESH_PROBE',503,'HTTP_ERROR'],['probe-type','RESPONSE_VALIDATION',401,'PROBE_CONTENT_TYPE_INVALID'],['probe-json','RESPONSE_VALIDATION',401,'PROBE_JSON_INVALID'],['probe-body','RESPONSE_VALIDATION',401,'PROBE_BODY_INVALID'],['probe-mode','RESPONSE_VALIDATION',401,'PROBE_MODE_UNVERIFIED'],['probe-cache','RESPONSE_VALIDATION',401,'PROBE_NO_STORE_MISSING'],
    ['login-type','RESPONSE_VALIDATION',200,'LOGIN_CONTENT_TYPE_INVALID'],['login-json','RESPONSE_VALIDATION',200,'LOGIN_JSON_INVALID'],['login-body','RESPONSE_VALIDATION',200,'LOGIN_BODY_INVALID'],['login-token','RESPONSE_VALIDATION',200,'LOGIN_TOKEN_INVALID'],['login-user','RESPONSE_VALIDATION',200,'LOGIN_PRINCIPAL_MISMATCH'],['login-cookie','RESPONSE_VALIDATION',200,'LOGIN_COOKIE_INVALID'],['login-cache','RESPONSE_VALIDATION',200,'LOGIN_NO_STORE_MISSING'],
  ])('identifies the failed response condition %s without disclosing the response',async(mode,phase,httpStatus,code)=>{
    const initial={...probe},login={status:200,body:authBody,cookie:authCookie,cacheControl:'no-store',contentType:'application/json'};
    if(mode==='probe-http')initial.status=503;
    if(mode==='probe-json')initial.body='SYNTHETIC_PRIVATE_BODY';if(mode==='probe-body')initial.body='[]';if(mode==='probe-mode')initial.body='{"error":"SYNTHETIC_PRIVATE_BODY"}';
    if(mode==='login-json')login.body='SYNTHETIC_PRIVATE_BODY';if(mode==='login-body')login.body='[]';if(mode==='login-token')login.body='{"accessToken":"SYNTHETIC_PRIVATE_BODY"}';
    if(mode==='login-user')login.body=JSON.stringify({accessToken:authToken,principal:{userId:'22222222-2222-2222-2222-222222222222'}});
    if(mode==='login-type')login.contentType='text/html';if(mode==='login-cookie')login.cookie='';if(mode==='login-cache')login.cacheControl='public';
    answerAuth([{...initial,...(mode==='probe-type'?{contentType:'text/html'}:{}),...(mode==='probe-cache'?{cacheControl:'public'}:{})},login,{status:204,body:''}]);
    const error=await persistentClientApplicationSession(memoryVault().vault,provider).catch(value=>value);
    expect(applicationAuthDiagnostic(error)).toEqual({phase,httpStatus,code});expect(error.diagnostic).toBe('SESSION_AUTH_UNAVAILABLE');expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(JSON.stringify(error)).not.toContain(authToken);
  });
  it.each(['REFRESH_PROBE','REFRESH','LOGIN'] as const)('classifies a network failure at %s without retaining a private transport error or retrying',async phase=>{
    const memory=memoryVault();if(phase==='REFRESH')await memory.vault.save('client-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC');
    answerAuth([...(phase==='LOGIN'?[probe]:[]),{status:0,body:'',networkError:true}]);
    const credentials=vi.fn(provider),error=await persistentClientApplicationSession(memory.vault,credentials).catch(value=>value);
    expect(applicationAuthDiagnostic(error)).toEqual({phase,httpStatus:null,code:'NETWORK_ERROR'});expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).toHaveBeenCalledTimes(phase==='LOGIN'?2:1);
    expect(memory.stored()).toBe('client-v1:pending');expect(credentials).toHaveBeenCalledTimes(phase==='REFRESH'?0:1);
  });
  it.each([
    ['http','REFRESH',503,'AUTH_VERIFICATION_UNAVAILABLE'],['conflict','REFRESH',409,'AUTH_REFRESH_CONFLICT'],['cache','RESPONSE_VALIDATION',200,'REFRESH_NO_STORE_MISSING'],['type','RESPONSE_VALIDATION',200,'REFRESH_CONTENT_TYPE_INVALID'],['json','RESPONSE_VALIDATION',200,'REFRESH_JSON_INVALID'],['body','RESPONSE_VALIDATION',200,'REFRESH_BODY_INVALID'],['token','RESPONSE_VALIDATION',200,'REFRESH_TOKEN_INVALID'],['cookie','RESPONSE_VALIDATION',200,'REFRESH_COOKIE_INVALID'],
  ])('preserves the refresh rotation fence and identifies %s without opening a dialog',async(mode,phase,httpStatus,code)=>{
    const memory=memoryVault();await memory.vault.save('client-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC');const credentials=vi.fn(provider);
    answerAuth([{status:httpStatus,body:mode==='http'?'{"error":"auth_verification_unavailable"}':mode==='conflict'?'{"error":"auth_refresh_conflict"}':mode==='json'?'SYNTHETIC_PRIVATE_BODY':mode==='body'?'[]':mode==='token'?'{}':authBody,cookie:mode==='cookie'?'':authCookie,cacheControl:mode==='cache'?'public':'no-store',contentType:mode==='type'?'text/html':'application/json'}]);
    const error=await persistentClientApplicationSession(memory.vault,credentials).catch(value=>value);
    expect(applicationAuthDiagnostic(error)).toEqual({phase,httpStatus,code});expect(memory.stored()).toBe('client-v1:pending');expect(credentials).not.toHaveBeenCalled();expect(mocks.request).toHaveBeenCalledOnce();expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');
  });
  it('handles an expired Client session through the existing dialog and does not leave a stale failure on success',async()=>{
    const memory=memoryVault();await memory.vault.save('client-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC');const credentials=vi.fn(provider);
    answerAuth([probe,probe,{status:200,body:authBody,cookie:authCookie}]);
    const session=await persistentClientApplicationSession(memory.vault,credentials);expect(session.userId).toBe(authUser);expect(applicationAuthDiagnostic(session)).toBeNull();expect(credentials).toHaveBeenCalledOnce();expect(mocks.request).toHaveBeenCalledTimes(3);expect(memory.stored()?.startsWith('client-v1:ready:')).toBe(true);
  });
  it.each(['timeout','cancelled'] as const)('distinguishes %s without an automatic authentication retry',async mode=>{
    vi.useFakeTimers();answerAuth([{status:0,body:'',stall:true}]);const controller=new AbortController();
    const failure=persistentClientApplicationSession(memoryVault().vault,provider,controller.signal).catch(value=>value);
    await vi.advanceTimersByTimeAsync(0);if(mode==='cancelled')controller.abort();else await vi.advanceTimersByTimeAsync(8001);
    const error=await failure;expect(applicationAuthDiagnostic(error)).toEqual({phase:'REFRESH_PROBE',httpStatus:null,code:mode==='cancelled'?'CANCELLED':'TIMEOUT'});expect(error.diagnostic).toBe(mode==='cancelled'?'SESSION_CANCELLED':'SESSION_AUTH_UNAVAILABLE');expect(mocks.request).toHaveBeenCalledOnce();
  });
  it.each([
    ['redirect',302,'REDIRECT_REJECTED'],['size',200,'RESPONSE_TOO_LARGE'],['encoding',200,'ENCODING_INVALID'],['stream',200,'RESPONSE_READ_FAILED'],
  ])('keeps the known HTTP status on %s transport rejection without returning response data',async(mode,httpStatus,code)=>{
    answerAuth([{status:httpStatus,body:mode==='size'?'x'.repeat(65537):'SYNTHETIC_PRIVATE_BODY',encoding:mode==='encoding'?'gzip':undefined,responseError:mode==='stream'}]);
    const error=await persistentClientApplicationSession(memoryVault().vault,provider).catch(value=>value);expect(applicationAuthDiagnostic(error)).toEqual({phase:'REFRESH_PROBE',httpStatus,code});expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE');expect(mocks.request).toHaveBeenCalledOnce();
  });
  it('accepts only a minimal immutable diagnostic with known codes and no secret-bearing extra fields',()=>{
    const valid={phase:'LOGIN',httpStatus:401,code:'HTTP_AUTH_REJECTED'};const result=sanitizeApplicationAuthDiagnostic(valid);expect(result).toEqual(valid);expect(Object.isFrozen(result)).toBe(true);
    for(const value of [{...valid,raw:'SYNTHETIC_PRIVATE'},{...valid,code:'SYNTHETIC_PRIVATE'},{...valid,httpStatus:'401'},{...valid,httpStatus:0},{...valid,phase:'RESPONSE_VALIDATION'},Object.defineProperty({...valid},'code',{enumerable:true,get:()=>{throw Error('SYNTHETIC_PRIVATE')}})])expect(sanitizeApplicationAuthDiagnostic(value)).toBeNull();
    expect(applicationAuthDiagnostic(Object.defineProperty({},'authDiagnostic',{get:()=>{throw Error('SYNTHETIC_PRIVATE')}}))).toBeNull();
  });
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
  const me = { status: 200, body: JSON.stringify({ userId: authUser, displayName: "Synthetic", roles: ["STAFF"], locationIds: [] }) };

  it("renews and later reconnects DevTest after expiry using the saved login without a second prompt", async () => {
    const login = memoryVault(), session = memoryVault(), prompt = vi.fn(provider);
    const build = () => createSavedApplicationAccess("development-test", login.vault, prompt, session.vault);
    answerAuth([probe, { status: 200, body: authBody, cookie: authCookie }, me, { status: 204, body: "" }]);
    await build().replace();
    expect(await build().status()).toBe("SAVED");
    // Install a session from the preceding authenticated operation as the real launcher would.
    await session.vault.save("devtest-v1:ready:__Host-barrels_refresh=rt1.k1.PREVIOUS");
    const sequence = [
      { status: 200, body: JSON.stringify({ accessToken: authToken }), cookie: authCookie },
      probe, probe, { status: 200, body: authBody, cookie: authCookie },
    ];
    answerAuth(sequence);
    expect(await build().acquire()).toMatchObject({ userId: authUser });
    expect(await build().acquire()).toMatchObject({ userId: authUser });
    expect(sequence).toEqual([]);
    expect(prompt).toHaveBeenCalledOnce();
    expect(session.stored()).toBe("devtest-v1:ready:__Host-barrels_refresh=rt1.k1.SYNTHETIC");
    await build().remove();
    expect(await build().status()).toBe("NOT_CONFIGURED");
    expect(session.stored()).toBeNull();
    await expect(build().acquire()).rejects.toMatchObject({ diagnostic: "SESSION_CREDENTIALS_REQUIRED" });
    expect(prompt).toHaveBeenCalledOnce();
  });

  it.each([
    ["client-production", "romantic-respect-production-2bb8.up.railway.app"],
    ["commercial", "report-track-web-production.up.railway.app"],
  ] as const)("reuses the saved %s login after restart and suppresses repeated rejected PIN attempts", async (target, hostname) => {
    const login = memoryVault(), prompt = vi.fn(provider);
    const build = () => createSavedApplicationAccess(target, login.vault, prompt);
    const answers = [{ status: 200, body: authBody }, me, { status: 200, body: authBody }, probe];
    answerAuth(answers);
    await build().replace();
    expect(await build().acquire()).toMatchObject({ userId: authUser });
    await expect(build().acquire()).rejects.toMatchObject({ diagnostic: "SESSION_CREDENTIALS_REJECTED" });
    expect(await build().status()).toBe("REJECTED");
    await expect(build().acquire()).rejects.toMatchObject({ diagnostic: "SESSION_CREDENTIALS_REJECTED" });
    expect(answers).toEqual([]);
    expect(prompt).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls.map(call=>[call[0].hostname,call[0].path])).toEqual([
      [hostname,"/api/v1/auth/login"],[hostname,"/api/v1/me"],
      [hostname,"/api/v1/auth/login"],[hostname,"/api/v1/auth/login"],
    ]);
  });

  it("uses the existing ordinary bearer until its provider expiry, then reconnects silently", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const login = memoryVault(), prompt = vi.fn(provider), now = Date.now();
    const token = `e30.${Buffer.from(JSON.stringify({ sub: authUser, exp: Math.floor(now/1000)+60 })).toString("base64url")}.c2ln`;
    const signed = { status: 200, body: JSON.stringify({ accessToken: token, principal: { userId: authUser } }) };
    const responses = [signed, me, signed, signed];
    answerAuth(responses);
    const access = createSavedApplicationAccess("client-production", login.vault, prompt);
    await access.replace();
    await access.acquire();
    await access.acquire();
    expect(responses).toHaveLength(1);
    vi.setSystemTime(now + 61_000);
    await access.acquire();
    expect(responses).toHaveLength(0);
    expect(prompt).toHaveBeenCalledOnce();
  });

  it("keeps a valid saved login when a replacement fails authenticated /me", async () => {
    const login = memoryVault(), prompt = vi.fn(provider);
    const access = createSavedApplicationAccess("commercial", login.vault, prompt);
    answerAuth([{ status: 200, body: authBody }, me]);
    await access.replace();
    const previous = login.stored();
    answerAuth([{ status: 200, body: authBody }, { status: 403, body: "" }]);
    await expect(access.replace()).rejects.toThrow("APPLICATION_LOGIN_NOT_VERIFIED");
    expect(login.stored()).toBe(previous);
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
    expect((await collectAuthenticatedWebSmoke("commercial",credential)).status).toBe("AUTHENTICATED_SMOKE_OK");expect(mocks.request).toHaveBeenCalledTimes(3);expect(mocks.request.mock.calls[2]![0].hostname).toBe('report-track-web-production.up.railway.app');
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
