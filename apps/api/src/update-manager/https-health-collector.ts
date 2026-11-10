/** Read-only, allowlisted HTTPS. Never grants deployment authorization. */
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessHealthObservation } from "./health-observation";

const HOSTS: Readonly<Record<string, Readonly<{ api: string; web: string }>>> = Object.freeze({
  "development-test": Object.freeze({ api: "barrelsapi-production.up.railway.app", web: "barrelsweb-production.up.railway.app" }),
  "client-production": Object.freeze({ api: "balanced-solace-production-8717.up.railway.app", web: "romantic-respect-production-2bb8.up.railway.app" }),
  commercial: Object.freeze({ api: "report-track-api-production.up.railway.app", web: "report-track-web-production.up.railway.app" }),
});
const MAX_BYTES = 65536, TIMEOUT_MS = 8000;
// Only globally routable IPv4 is allowed; IPv6 and special-use ranges fail closed.
export function isPublicHealthAddress(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number) as [number, number, number, number];
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 || b === 88 && c === 99) || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113);
}
type Raw = { status: number; contentType: string; body: string };
async function read(host: string, path: string, signal: AbortSignal): Promise<Raw> {
  const addresses = await lookup(host, { all: true, family: 4 });
  if (signal.aborted) throw new Error("TIMEOUT");
  if (!addresses.length || addresses.some(x => x.family !== 4 || !isPublicHealthAddress(x.address))) throw new Error("UNSAFE_DNS");
  const address = addresses[0]!.address;
  return new Promise((resolve, reject) => {
    const req = request({ protocol: "https:", hostname: host, family: 4, port: 443, path, method: "GET", servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false, signal,
      headers: { accept: path === "/" ? "text/html" : "application/json", "accept-encoding": "identity", "cache-control": "no-store" },
      lookup: (_hostname, _options, callback) => callback(null, address, 4),
    }, res => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.destroy(); reject(new Error("REDIRECT")); return; }
      // A 403 is sufficient for a neutral access diagnostic; do not read its body.
      if (status === 403) { res.destroy(); resolve({ status, contentType: "", body: "" }); return; }
      if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") { res.destroy(); reject(new Error("ENCODING")); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > MAX_BYTES) { res.destroy(); reject(new Error("TOO_LARGE")); } else chunks.push(chunk); });
      res.on("error", () => reject(new Error("RESPONSE_ERROR")));
      res.on("end", () => resolve({ status, contentType: typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : "", body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", () => reject(new Error(signal.aborted ? "TIMEOUT" : "NETWORK")));
    req.end();
  });
}
const safe = (reason: string) => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, source: "HTTPS_COLLECTION" as const, reason, httpStatus: null as number | null, smokeTests: "UNKNOWN" as const, authorizedToDeploy: false as const });

/** Caller chooses only a registry ID and role, never a URL, address, method or transport. */
export async function collectHttpsHealth(targetId: unknown, role: unknown) {
  const target = typeof targetId === "string" ? APPROVED_READ_ONLY_TARGETS.find(t => t.id === targetId) : undefined;
  if (!target || (role !== "api" && role !== "web") || !Object.hasOwn(HOSTS, target.id)) return { ...safe("INVALID_TARGET_OR_SERVICE"), status: "BLOCKED" as const };
  const host = HOSTS[target.id]![role], controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("TIMEOUT")); }, TIMEOUT_MS); });
    const raw = await Promise.race([read(host, role === "api" ? "/api/v1/health/ready" : "/", controller.signal), timeout]);
    let response: unknown = null;
    if (role === "api" && /^application\/json(?:\s*;|$)/i.test(raw.contentType)) { try { response = JSON.parse(raw.body); } catch { /* invalid evidence remains unknown */ } }
    if (role === "web") response = { contentType: raw.contentType, htmlDocument: /<html(?:\s|>)/i.test(raw.body), scriptReference: /<script(?:\s|>)/i.test(raw.body) };
    const now = new Date(), assessment = assessHealthObservation(target.id, role, { kind: "SIMULATED", projectId: target.projectId, environmentId: target.environmentId, serviceId: role === "api" ? target.apiServiceId : target.webServiceId, observedAt: now.toISOString(), httpStatus: raw.status, response }, now, 60000);
    // This inspects the existing response only. HTML markers do not execute JavaScript,
    // authenticate the application or identify the deployment that served the page.
    const shellMarkers = role === "web" && raw.status === 200 && /^text\/html(?:\s*;.*)?$/i.test(raw.contentType) && /<html(?:\s|>)/i.test(raw.body) && /<script(?:\s|>)/i.test(raw.body) && /<div\b[^>]*\bid\s*=\s*(["'])root\1/i.test(raw.body);
    return { ...assessment, source: "HTTPS_COLLECTION" as const, observedAt: now.toISOString(), httpStatus: raw.status, smokeTests: shellMarkers ? "SHELL_MARKERS_ONLY_UNVERIFIED" as const : "UNKNOWN" as const };
  } catch (error) {
    const code = error instanceof Error && ["TIMEOUT", "UNSAFE_DNS", "REDIRECT", "ENCODING", "TOO_LARGE"].includes(error.message) ? error.message : "NETWORK";
    return safe(code);
  } finally { if (timer) clearTimeout(timer); controller.abort(); }
}
