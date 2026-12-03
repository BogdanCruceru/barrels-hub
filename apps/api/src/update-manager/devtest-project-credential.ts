import { request as httpsRequest } from "node:https";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import type { ViewerCredentialVault } from "./windows-credential-vault";

type Check = "VALID" | "REJECTED" | "WRONG_TARGET" | "UNAVAILABLE";
type Validator = (credential: string, signal?: AbortSignal) => Promise<Check>;
type Prompt = (signal?: AbortSignal) => Promise<string>;
export type DevtestProjectCredentialControl = { acquire: Prompt; acquireExisting: Prompt; replace: (signal?: AbortSignal) => Promise<void>; remove: () => Promise<void> };

const devtestTarget = APPROVED_READ_ONLY_TARGETS.find(item => item.id === "development-test")!;
const clientTarget = APPROVED_READ_ONLY_TARGETS.find(item => item.id === "client-production")!;
const endpoint = "https://backboard.railway.com/graphql/v2";
const body = JSON.stringify({ query: "query { projectToken { projectId environmentId } }" });
const validFormat = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 8192 && /^[\x21-\x7e]+$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** A fixed, read-only project-token identity query; never follows redirects. */
async function validateProjectCredentialFor(target: typeof devtestTarget, credential: string, signal?: AbortSignal, requester: typeof httpsRequest = httpsRequest): Promise<Check> {
  if (!validFormat(credential) || signal?.aborted) return "UNAVAILABLE";
  return await new Promise<Check>(resolve => {
    let settled = false, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: Check) => { if (settled) return; settled = true; if (timer) clearTimeout(timer); signal?.removeEventListener("abort", abort); resolve(result); };
    let req: ReturnType<typeof httpsRequest>;
    const abort = () => { if (req) req.destroy(); finish("UNAVAILABLE"); };
    try {
      req = requester(endpoint, { method: "POST", headers: { "Project-Access-Token": credential, "content-type": "application/json", "content-length": Buffer.byteLength(body) }, rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false }, res => {
        if (res.statusCode === 401 || res.statusCode === 403) { res.resume(); finish("REJECTED"); return; }
        if (res.statusCode !== 200) { res.resume(); finish("UNAVAILABLE"); return; }
        const chunks: Buffer[] = []; let size = 0;
        res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131072) { res.destroy(); finish("UNAVAILABLE"); } else chunks.push(chunk); });
        res.on("error", () => finish("UNAVAILABLE"));
        res.on("end", () => {
          try {
            const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (!object(value)) return finish("UNAVAILABLE");
            if (Object.hasOwn(value, "errors")) {
              const denied = Array.isArray(value.errors) && value.errors.length > 0 && value.errors.every(item => object(item) && object(item.extensions) && ["UNAUTHENTICATED", "FORBIDDEN"].includes(String(item.extensions.code)));
              return finish(denied ? "REJECTED" : "UNAVAILABLE");
            }
            const data = value.data; if (!object(data) || !object(data.projectToken)) return finish("UNAVAILABLE");
            const info = data.projectToken;
            if (typeof info.projectId !== "string" || typeof info.environmentId !== "string") return finish("UNAVAILABLE");
            return finish(info.projectId === target.projectId && info.environmentId === target.environmentId ? "VALID" : "WRONG_TARGET");
          } catch { return finish("UNAVAILABLE"); }
        });
      });
      req.on("error", () => finish("UNAVAILABLE"));
      timer = setTimeout(abort, 10000); timer.unref();
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) return abort();
      req.end(body);
    } catch { finish("UNAVAILABLE"); }
  });
}

export async function requireValidDevtestProjectCredential(credential: string, signal?: AbortSignal, validate: Validator = validateDevtestProjectCredential, validationUnavailable = "CREDENTIAL_UNAVAILABLE"): Promise<void> {
  if (!validFormat(credential) || signal?.aborted) throw Error("CREDENTIAL_UNAVAILABLE");
  const result = await validate(credential, signal);
  if (signal?.aborted) throw Error("CREDENTIAL_CANCELLED");
  if (result !== "VALID") throw Error(result === "REJECTED" ? "CREDENTIAL_REJECTED" : result === "WRONG_TARGET" ? "CREDENTIAL_WRONG_TARGET" : validationUnavailable);
}

/** The saved project credential is independent of both OAuth and app sessions. */
export function createDevtestProjectCredentialControl(vault: ViewerCredentialVault, prompt: Prompt, validate: Validator = validateDevtestProjectCredential): DevtestProjectCredentialControl {
  const enter = async (signal?: AbortSignal) => {
    const credential = await prompt(signal);
    try { await requireValidDevtestProjectCredential(credential, signal, validate); }
    catch (error) {
      const code = error instanceof Error && ["CREDENTIAL_CANCELLED", "CREDENTIAL_REJECTED", "CREDENTIAL_WRONG_TARGET"].includes(error.message) ? error.message : "CREDENTIAL_VALIDATION_UNAVAILABLE";
      throw Error(code);
    }
    if (signal?.aborted) throw Error("CREDENTIAL_CANCELLED");
    try { await vault.save(credential); }
    catch { throw Error("CREDENTIAL_SAVE_FAILED"); }
    if (signal?.aborted) throw Error("CREDENTIAL_CANCELLED");
    return credential;
  };
  const acquire = async (signal?: AbortSignal, allowFirstSetup = true) => vault.withLock(async () => {
    if (signal?.aborted) throw Error("CREDENTIAL_CANCELLED");
    const saved = await vault.load();
    if (!saved) { if (allowFirstSetup) return enter(signal); throw Error("CREDENTIAL_UNAVAILABLE"); }
    // Replacing a rejected credential is an explicit action, so it always
    // invalidates an existing confirmation instead of changing it underneath.
    await requireValidDevtestProjectCredential(saved, signal, validate,
      allowFirstSetup ? "CREDENTIAL_UNAVAILABLE" : "CREDENTIAL_VALIDATION_UNAVAILABLE");
    return saved;
  });
  return Object.freeze({
    async acquire(signal?: AbortSignal) { return acquire(signal); },
    async acquireExisting(signal?: AbortSignal) { return acquire(signal, false); },
    async replace(signal?: AbortSignal) { await vault.withLock(async () => { await enter(signal); }); },
    async remove() { await vault.withLock(async () => { await vault.clear(); }); },
  });
}

export function validateDevtestProjectCredential(credential: string, signal?: AbortSignal, requester: typeof httpsRequest = httpsRequest): Promise<Check> { return validateProjectCredentialFor(devtestTarget, credential, signal, requester); }
export function validateClientProjectCredential(credential: string, signal?: AbortSignal, requester: typeof httpsRequest = httpsRequest): Promise<Check> { return validateProjectCredentialFor(clientTarget, credential, signal, requester); }
export function requireValidClientProjectCredential(credential: string, signal?: AbortSignal) { return requireValidDevtestProjectCredential(credential, signal, validateClientProjectCredential); }
export function createClientProjectCredentialControl(vault: ViewerCredentialVault, prompt: Prompt, validate: Validator = validateClientProjectCredential) { return createDevtestProjectCredentialControl(vault, prompt, validate); }

const commercialCredentialTarget=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial')!;
export function validateCommercialProjectCredential(credential:string,signal?:AbortSignal,requester:typeof httpsRequest=httpsRequest):Promise<Check>{return validateProjectCredentialFor(commercialCredentialTarget,credential,signal,requester)}
export function requireValidCommercialProjectCredential(credential:string,signal?:AbortSignal){return requireValidDevtestProjectCredential(credential,signal,validateCommercialProjectCredential)}
export function createCommercialProjectCredentialControl(vault:ViewerCredentialVault,prompt:Prompt,validate:Validator=validateCommercialProjectCredential){return createDevtestProjectCredentialControl(vault,prompt,validate)}
