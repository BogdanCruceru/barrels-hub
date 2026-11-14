import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import type { request as httpsRequest } from "node:https";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createClientProjectCredentialControl, validateClientProjectCredential, createCommercialProjectCredentialControl, validateCommercialProjectCredential, createDevtestProjectCredentialControl, validateDevtestProjectCredential } from "./devtest-project-credential";
import type { ViewerCredentialVault } from "./windows-credential-vault";

const secret = () => randomBytes(24).toString("base64url");
it('binds Commercial credentials to its environment and never accepts the other two projects',async()=>{
 const t=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial')!,value=secret(),capture:any={};
 expect(await validateCommercialProjectCredential(value,undefined,requester(200,{data:{projectToken:{projectId:t.projectId,environmentId:t.environmentId}}},capture))).toBe('VALID');
 expect(JSON.parse(capture.body).query).toBe('query { projectToken { projectId environmentId } }');expect(capture.options.headers['Project-Access-Token']===value).toBe(true);expect(capture.body.includes(value)).toBe(false);
 for(const other of APPROVED_READ_ONLY_TARGETS.filter(t=>t.id!=='commercial'))expect(await validateCommercialProjectCredential(value,undefined,requester(200,{data:{projectToken:{projectId:other.projectId,environmentId:other.environmentId}}},{}))).toBe('WRONG_TARGET');
 const stored=memoryVault(),control=createCommercialProjectCredentialControl(stored.vault,async()=>value,async()=> 'WRONG_TARGET');await expect(control.replace()).rejects.toThrow('CREDENTIAL_WRONG_TARGET');expect(stored.stored()).toBeNull();
});
function memoryVault(initial: string | null = null) {
  let stored = initial, locked = false;
  const vault: ViewerCredentialVault = {
    load: async () => stored, save: async value => { stored = value; }, markPending: async () => { throw Error("NOT_APPLICABLE"); }, clear: async () => { stored = null; },
    withLock: async action => { if (locked) throw Error("VAULT_UNAVAILABLE"); locked = true; try { return await action(); } finally { locked = false; } },
  };
  return { vault, stored: () => stored };
}
function requester(status: number, response: unknown, capture: { url?: string; options?: any; body?: string }) {
  return ((url: string, options: any, callback: (response: any) => void) => {
    capture.url = url; capture.options = options;
    const req = new EventEmitter() as any; req.destroy = () => {}; req.end = (body: string) => {
      capture.body = body; queueMicrotask(() => {
        const res = new EventEmitter() as any; res.statusCode = status; res.resume = () => {}; res.destroy = () => {};
        callback(res); if (status === 200) { res.emit("data", Buffer.from(JSON.stringify(response))); res.emit("end"); }
      });
    }; return req;
  }) as unknown as typeof httpsRequest;
}

describe("DevTest project credential with synthetic input", () => {
  it("saves after validation and reloads automatically after restart", async () => {
    const value = secret(), store = memoryVault(), prompt = vi.fn(async () => value), validate = vi.fn(async () => "VALID" as const);
    const first = createDevtestProjectCredentialControl(store.vault, prompt, validate);
    expect(await first.acquire() === value).toBe(true); expect(store.stored() === value).toBe(true);
    const restarted = createDevtestProjectCredentialControl(store.vault, prompt, validate);
    expect(await restarted.acquire() === value).toBe(true); expect(prompt).toHaveBeenCalledOnce(); expect(validate).toHaveBeenCalledTimes(2);
  });
  it.each(["REJECTED", "WRONG_TARGET", "UNAVAILABLE"] as const)("does not save a newly entered %s credential", async status => {
    const value = secret(), store = memoryVault(), control = createDevtestProjectCredentialControl(store.vault, async () => value, async () => status);
    await expect(control.acquire()).rejects.toThrow(/^CREDENTIAL_/); expect(store.stored()).toBeNull();
  });
  it("requires explicit replacement when a saved credential is rejected and preserves it if replacement fails", async () => {
    const oldValue = secret(), nextValue = secret(), store = memoryVault(oldValue), prompt = vi.fn(async () => nextValue);
    const bad = createDevtestProjectCredentialControl(store.vault, prompt, async value => value === oldValue ? "REJECTED" : "WRONG_TARGET");
    await expect(bad.acquire()).rejects.toThrow("CREDENTIAL_REJECTED"); expect(prompt).not.toHaveBeenCalled();
    await expect(bad.replace()).rejects.toThrow("CREDENTIAL_WRONG_TARGET"); expect(store.stored() === oldValue).toBe(true);
    const good = createDevtestProjectCredentialControl(store.vault, prompt, async value => value === oldValue ? "REJECTED" : "VALID");
    await good.replace(); expect(await good.acquireExisting() === nextValue).toBe(true); expect(store.stored() === nextValue).toBe(true);
  });
  it("replaces atomically, removes locally, and does not prompt on an unavailable provider", async () => {
    const oldValue = secret(), nextValue = secret(), store = memoryVault(oldValue), prompt = vi.fn(async () => nextValue);
    const unavailable = createDevtestProjectCredentialControl(store.vault, prompt, async () => "UNAVAILABLE");
    await expect(unavailable.acquire()).rejects.toThrow("CREDENTIAL_UNAVAILABLE"); expect(prompt).not.toHaveBeenCalled(); expect(store.stored() === oldValue).toBe(true);
    const control = createDevtestProjectCredentialControl(store.vault, prompt, async () => "VALID"); await control.replace(); expect(store.stored() === nextValue).toBe(true); await control.remove(); expect(store.stored()).toBeNull();
  });
  it("does not save a credential when the request is cancelled", async () => {
    const store = memoryVault(), controller = new AbortController(), control = createDevtestProjectCredentialControl(store.vault, async () => { controller.abort(); return secret(); }, async () => "VALID");
    await expect(control.acquire(controller.signal)).rejects.toThrow(/^CREDENTIAL_/); expect(store.stored()).toBeNull();
  });
  it("never opens a first-setup prompt after an installation was confirmed", async () => {
    const store = memoryVault(), prompt = vi.fn(async () => secret()), control = createDevtestProjectCredentialControl(store.vault, prompt, async () => "VALID");
    await expect(control.acquireExisting()).rejects.toThrow("CREDENTIAL_UNAVAILABLE"); expect(prompt).not.toHaveBeenCalled(); expect(store.stored()).toBeNull();
  });
  it("uses only the fixed read-only identity query and checks the exact DevTest project and environment", async () => {
    const value = secret(), target = APPROVED_READ_ONLY_TARGETS.find(item => item.id === "development-test")!, capture: { url?: string; options?: any; body?: string } = {};
    const valid = requester(200, { data: { projectToken: { projectId: target.projectId, environmentId: target.environmentId } } }, capture);
    expect(await validateDevtestProjectCredential(value, undefined, valid)).toBe("VALID");
    expect(capture.url).toBe("https://backboard.railway.com/graphql/v2"); expect(capture.options.method).toBe("POST"); expect(capture.options.rejectUnauthorized).toBe(true);
    expect(capture.options.headers["Project-Access-Token"] === value).toBe(true); expect(capture.body?.includes(value)).toBe(false);
    expect(JSON.parse(capture.body!).query).toBe("query { projectToken { projectId environmentId } }");
    const wrong = requester(200, { data: { projectToken: { projectId: target.projectId, environmentId: "different" } } }, {});
    expect(await validateDevtestProjectCredential(value, undefined, wrong)).toBe("WRONG_TARGET");
    expect(await validateDevtestProjectCredential(value, undefined, requester(401, {}, {}))).toBe("REJECTED");
    expect(await validateDevtestProjectCredential(value, undefined, requester(500, {}, {}))).toBe("UNAVAILABLE");
  });
});

it('never accepts a DevTest project credential for Client and scopes the Client check without a mutation',async()=>{
 const t=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='client-production')!,d=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='development-test')!,value=secret(),capture:any={};
 expect(await validateClientProjectCredential(value,undefined,requester(200,{data:{projectToken:{projectId:t.projectId,environmentId:t.environmentId}}},capture))).toBe('VALID');
 expect(JSON.parse(capture.body).query).toBe('query { projectToken { projectId environmentId } }');
 expect(await validateClientProjectCredential(value,undefined,requester(200,{data:{projectToken:{projectId:d.projectId,environmentId:d.environmentId}}},{}))).toBe('WRONG_TARGET');
 const memory=memoryVault(),control=createClientProjectCredentialControl(memory.vault,async()=>value,async()=> 'VALID');await control.acquire();expect(memory.stored()===value).toBe(true);await control.remove();expect(memory.stored()).toBeNull();
});

describe('Client credential setup diagnostics with an isolated memory vault',()=>{
  it.each(['unavailable','unexpected-error'] as const)('separates %s validation from saving and preserves the old credential',async kind=>{
    const oldValue=secret(),store=memoryVault(oldValue),save=vi.spyOn(store.vault,'save');
    const control=createClientProjectCredentialControl(store.vault,async()=>secret(),async()=>{if(kind==='unexpected-error')throw Error('isolated-private-provider-detail');return 'UNAVAILABLE';});
    await expect(control.replace()).rejects.toThrow(/^CREDENTIAL_VALIDATION_UNAVAILABLE$/);
    expect(save).not.toHaveBeenCalled();expect(store.stored()===oldValue).toBe(true);
  });
  it('reports a save failure only after successful validation without exposing vault details',async()=>{
    const oldValue=secret(),store=memoryVault(oldValue),steps:string[]=[];
    store.vault.save=async()=>{steps.push('save');throw Error('isolated-private-vault-detail');};
    const control=createClientProjectCredentialControl(store.vault,async()=>secret(),async()=>{steps.push('validate');return 'VALID';});
    await expect(control.replace()).rejects.toThrow(/^CREDENTIAL_SAVE_FAILED$/);
    expect(steps).toEqual(['validate','save']);expect(store.stored()===oldValue).toBe(true);
  });
});
