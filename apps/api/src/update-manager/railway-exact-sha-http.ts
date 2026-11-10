import { request as httpsRequest } from "node:https";
import { EventEmitter } from "node:events";
import { buildExactShaRequest, parseExactShaReply } from "./railway-exact-sha-protocol";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

type Input = Parameters<typeof buildExactShaRequest>[0];
type CredentialProvider = () => Promise<string>;
type Reply = { kind: "response"; status: number; body: string } | { kind: "timeout" | "network-error" };
type Request = NonNullable<ReturnType<typeof buildExactShaRequest>>;
type TestHttp = Readonly<{ calls: () => readonly Request[] }>;
const fakes = new WeakMap<TestHttp, { reply: Reply; calls: Request[] }>();
const devtest = APPROVED_READ_ONLY_TARGETS.find(target => target.id === "development-test")!;
// Enabling writes requires a separately reviewed code change and explicit live authorization.
// Neither the browser, an environment variable nor a supplied credential can change this.
const REAL_RAILWAY_WRITES_ENABLED: boolean = false;
export const isRealRailwayWebDispatchEnabled = () => REAL_RAILWAY_WRITES_ENABLED;
/** A forged object or ordinary HTTP client cannot act as this in-memory test transport. */
export function isExactShaHttpTestDouble(value: unknown): value is TestHttp {
  return !!value && typeof value === "object" && fakes.has(value as TestHttp);
}

/** This internal HTTPS implementation has no enabled production call path. */
async function fixedHttps(request: Request, token: string, requester: typeof httpsRequest = httpsRequest): Promise<Reply> {
  return await new Promise(resolve => {
    let settled = false;
    const finish = (reply: Reply) => { if (!settled) { settled = true; clearTimeout(timer); resolve(reply); } };
    const req = requester("https://backboard.railway.com/graphql/v2", {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      rejectUnauthorized: true, minVersion: "TLSv1.2",
    }, res => {
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131072) { finish({ kind: "network-error" }); req.destroy(); } else chunks.push(chunk); });
      res.on("error", () => finish({ kind: "network-error" }));
      res.on("end", () => finish({ kind: "response", status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    const timer = setTimeout(() => { finish({ kind: "timeout" }); req.destroy(); }, 10_000);
    req.on("timeout", () => { finish({ kind: "timeout" }); req.destroy(); });
    req.on("error", () => finish({ kind: "network-error" }));
    req.end(request.body);
  });
}

/** Fixed DevTest Web transport. Disabled before credentials or network are accessed. */
export async function dispatchDevtestWebExactSha(input: Input, credentials: CredentialProvider, revalidate: () => Promise<boolean>) {
  const result = (reason: string, deploymentId: string | null = null) => ({ outcome: "UNKNOWN" as const, reason, deploymentId, authorizedToDeploy: false as const, retry: false as const });
  if (!REAL_RAILWAY_WRITES_ENABLED) return result("REAL_EXECUTOR_DISABLED");
  if (input.serviceId !== devtest.webServiceId) return result("INVALID_TARGET_OR_SHA");
  const request = buildExactShaRequest(input);
  if (!request) return result("INVALID_TARGET_OR_SHA");
  try {
    const token = await credentials();
    if (typeof token !== "string" || !/^[^\s\x00-\x1f\x7f]{1,8192}$/.test(token)) return result("CREDENTIAL_UNAVAILABLE");
    if (!(await revalidate())) return result("AUTHORIZATION_OR_EVIDENCE_EXPIRED");
    const reply = await fixedHttps(request, token);
    if (reply.kind !== "response") return result(reply.kind === "timeout" ? "TIMEOUT_UNKNOWN" : "NETWORK_UNKNOWN");
    const parsed = parseExactShaReply(reply.status, reply.body);
    return result(parsed.reason, parsed.deploymentId);
  } catch { return result("DISPATCH_UNKNOWN"); }
}

/** Sealed fake: no caller-supplied callback, network, credential capture or raw errors. */
export function createExactShaHttpTestDouble(reply: Reply): TestHttp {
  const calls: Request[] = [], fake = Object.freeze({ calls: () => calls.slice() });
  fakes.set(fake, { reply, calls }); return fake;
}

/** No dashboard route can activate the real network transport; it remains disabled. */
export async function exerciseExactShaHttp(input: Input, credentials: CredentialProvider, http?: TestHttp) {
  const result = (reason: string, deploymentId: string | null = null) => ({ outcome: "UNKNOWN" as const, reason, deploymentId, authorizedToDeploy: false as const, retry: false as const });
  const request = buildExactShaRequest(input);
  if (!request) return result("INVALID_TARGET_OR_SHA");
  const fake = http && fakes.get(http);
  // Production execution cannot be enabled through input, environment or browser.
  if (!fake) { void fixedHttps; return result("TRANSPORT_DISABLED"); }
  try {
    if (typeof credentials !== "function") return result("CREDENTIAL_UNAVAILABLE");
    const token = await credentials();
    if (typeof token !== "string" || !/^[^\s\x00-\x1f\x7f]{1,8192}$/.test(token)) return result("CREDENTIAL_UNAVAILABLE");
    const requester = ((url: string, options: { method: string; headers: Record<string, string>; rejectUnauthorized: boolean; minVersion: string }, callback: (response: EventEmitter & { statusCode: number }) => void) => {
      if (url !== request.url || options.method !== "POST" || options.headers.authorization !== `Bearer ${token}` || options.headers["content-type"] !== "application/json" || options.rejectUnauthorized !== true || options.minVersion !== "TLSv1.2") throw Error("INVALID_TEST_REQUEST");
      const req = new EventEmitter() as EventEmitter & { end: (body: string) => void; destroy: () => void };
      req.destroy = () => {};
      req.end = body => { if (body !== request.body) throw Error("INVALID_TEST_BODY"); fake.calls.push(request); queueMicrotask(() => {
        const reply = fake.reply;
        if (reply.kind === "timeout") { req.emit("timeout"); return; }
        if (reply.kind === "network-error") { req.emit("error", Error("synthetic")); return; }
        if (reply.kind !== "response") { req.emit("error", Error("synthetic")); return; }
        const res = Object.assign(new EventEmitter(), { statusCode: reply.status }); callback(res);
        res.emit("data", Buffer.from(reply.body)); res.emit("end");
      }); };
      return req;
    }) as unknown as typeof httpsRequest;
    const reply = await fixedHttps(request, token, requester);
    if (reply.kind !== "response") return result(reply.kind === "timeout" ? "TIMEOUT_UNKNOWN" : "NETWORK_UNKNOWN");
    const parsed = parseExactShaReply(reply.status, reply.body);
    return result(parsed.deploymentId ? "SIMULATED_ACCEPTED_UNVERIFIED" : parsed.reason, parsed.deploymentId);
  } catch { return result("CREDENTIAL_UNAVAILABLE"); }
}
