import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('node:https', () => ({ request: fixture.request }));
import { isTrustedClientIphoneConfiguration, readClientIphoneConfiguration } from './railway-oauth-transport';

// Exercise the real fixed transport with HTTPS fully replaced, not the injected
// fetch seam. Only synthetic credentials/errors are used; no sockets are opened.
function mockHttps(kind: 'request' | 'response' | 'sync' | 'timeout' | 'status', code: unknown = 'UNKNOWN', status = 200) {
  fixture.request.mockImplementation((_url, options, callback) => {
    const error = Object.assign(new Error('isolated-private-message https://private.invalid/credential'), { code, hostname: 'isolated-private-host', address: 'isolated-private-address', token: 'isolated-private-token' });
    if (kind === 'sync') throw error;
    expect(options).toMatchObject({ method: 'POST', rejectUnauthorized: true, minVersion: 'TLSv1.2', timeout: 10000 });
    const req: any = new EventEmitter(); req.destroy = vi.fn();
    req.end = () => queueMicrotask(() => {
      if (kind === 'request') { req.emit('error', error); return; }
      if (kind === 'timeout') { req.emit('timeout'); return; }
      const res: any = new EventEmitter(); res.statusCode = status; callback(res);
      if (kind === 'response') { res.emit('error', error); return; }
      res.emit('data', Buffer.from('{"data":null}')); res.emit('end');
    });
    return req;
  });
}
beforeEach(() => { fixture.request.mockReset(); });
describe('Client fixed Railway transport diagnostics without live access', () => {
  it('identifies the existing Project Token header rejection before any HTTPS request, without accepting it', async () => {
    const r = await readClientIphoneConfiguration('isolated-fixture', undefined, 'project');
    expect(fixture.request).not.toHaveBeenCalled();
    expect(r.status).toBe('UNKNOWN'); expect(r.reasons).toEqual(['IDENTITY_UNVERIFIED']); expect(r.configurationDigest).toBeNull(); expect(r.authorizedToDeploy).toBe(false);
    expect(r.diagnostics).toEqual(['SNAPSHOT','SETTINGS'].map(request => ({ request, field:null, reason:'READ_FAILED', httpStatus:null, transport:{phase:'REQUEST_VALIDATION',code:'REQUEST_HEADERS_REJECTED'} })));
    expect(isTrustedClientIphoneConfiguration(r)).toBe(true); expect(isTrustedClientIphoneConfiguration({...r})).toBe(false);
    expect(JSON.stringify(r)).not.toContain('isolated-fixture');
  });
  const codes = ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','EPIPE','ENETUNREACH','EHOSTUNREACH','EACCES','EPERM','EPROTO','CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID','ABORT_ERR'];
  it.each(codes)('preserves allowlisted %s at the request and response stages without private details or retries', async code => {
    for (const kind of ['request','response','sync'] as const) {
      fixture.request.mockReset(); mockHttps(kind, code);
      const r = await readClientIphoneConfiguration('isolated-fixture');
      expect(fixture.request).toHaveBeenCalledTimes(2); expect(r.status).toBe('UNKNOWN'); expect(r.configurationDigest).toBeNull(); expect(r.authorizedToDeploy).toBe(false);
      expect(r.diagnostics).toEqual(['SNAPSHOT','SETTINGS'].map(request => ({request,field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:kind==='response'?'RESPONSE_READ':'REQUEST',code}})));
      expect(r.diagnostics.every(d => Object.isFrozen(d.transport))).toBe(true); expect(JSON.stringify(r)).not.toContain('isolated-private'); expect(JSON.stringify(r)).not.toContain('isolated-fixture');
    }
  });
  it.each(['isolated-private-code', undefined, 42, {raw:'isolated-private-code'}])('keeps unknown transport codes private (%#)', async code => {
    mockHttps('request', code); const r = await readClientIphoneConfiguration('isolated-fixture');
    expect(r.diagnostics.every(d => d.transport?.code==='UNKNOWN' && d.transport.phase==='REQUEST')).toBe(true); expect(JSON.stringify(r)).not.toContain('isolated-private');
  });
  it('distinguishes local response construction failure', async () => {
    mockHttps('status', undefined, 0); const r = await readClientIphoneConfiguration('isolated-fixture');
    expect(r.diagnostics.every(d => d.transport?.phase==='RESPONSE_BUILD' && d.transport.code==='RESPONSE_BUILD_FAILED')).toBe(true);
  });
  it('does not relabel timeouts or HTTP failures as transport subcauses', async () => {
    for (const kind of ['timeout','request','status'] as const) {
      fixture.request.mockReset(); mockHttps(kind,'ETIMEDOUT',403); const r = await readClientIphoneConfiguration('isolated-fixture');
      expect(r.diagnostics.every(d => d.reason===(kind==='status'?'ACCESS_DENIED':'TIMEOUT') && d.transport===undefined)).toBe(true); expect(fixture.request).toHaveBeenCalledTimes(2);
    }
  });
  it('recognizes a bounded nested code but never exception text or unknown nested data', async () => {
    const fail = (error: unknown) => readClientIphoneConfiguration('isolated-fixture', async () => { throw error; });
    const nested = await fail(new Error('isolated-private-message',{cause:{code:'ENOTFOUND',address:'isolated-private-address'}}));
    expect(nested.diagnostics.every(d => d.transport?.phase==='UNKNOWN' && d.transport.code==='ENOTFOUND')).toBe(true);
    const deep = await fail({cause:{cause:{cause:{code:'ENOTFOUND'}}}});
    expect(deep.diagnostics.every(d => d.transport?.code==='UNKNOWN')).toBe(true);
    const cyclic:any={code:'isolated-private-code'};cyclic.cause=cyclic;
    expect((await fail(cyclic)).diagnostics.every(d => d.transport?.code==='UNKNOWN')).toBe(true);
    expect(JSON.stringify(nested)).not.toContain('isolated-private');
  });
});
