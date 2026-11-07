import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

// Simulation only: no network, browser launch, token storage, or Railway CLI access.
export const SIMULATED_SCOPES = Object.freeze(["openid", "project:viewer"] as const);
const redirect = "http://127.0.0.1:43187/oauth/callback";
const sha = /^[a-f0-9]{40}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));

export function createSimulatedOAuth(now: number) {
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("INVALID_TIME");
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  let consumed = false;
  return Object.freeze({
    request: Object.freeze({ redirectUri: redirect, scopes: SIMULATED_SCOPES, state, codeChallenge: challenge, codeChallengeMethod: "S256" as const }),
    complete(callback: string, at: number, exchange: (input: Readonly<{ code: string; verifier: string; redirectUri: string }>) => unknown): boolean {
      if (consumed) return false;
      consumed = true;
      if (!Number.isSafeInteger(at) || at < now || at - now > 300_000 || typeof callback !== "string" || !callback.startsWith(redirect + "?") || callback.length > 2048 || typeof exchange !== "function") return false;
      try {
        const url = new URL(callback);
        if (url.origin + url.pathname !== redirect || url.hash || url.username || url.password || [...url.searchParams.keys()].sort().join(",") !== "code,iss,state" || url.searchParams.get("iss") !== "https://backboard.railway.com") return false;
        const returnedState = url.searchParams.get("state") ?? "";
        const a = Buffer.from(returnedState), b = Buffer.from(state);
        const code = url.searchParams.get("code");
        if (a.length !== b.length || !timingSafeEqual(a, b) || !code || !/^[A-Za-z0-9_-]{1,256}$/.test(code)) return false;
        // Fixture exchange is deliberately reduced to a boolean: credentials never leave this boundary.
        return exchange(Object.freeze({ code, verifier, redirectUri: redirect })) === true;
      } catch { return false; }
    },
  });
}

/** Provider-shaped fixture input is never evidence of real authentication or authorization. */
export function assessSimulatedActiveDeployments(instanceId: unknown, input: unknown, observedAt: number, now: number) {
  const result = { status: "UNKNOWN" as const, provenance: "SIMULATED_UNVERIFIED" as const, authorizedToDeploy: false as const, services: { api: null as null | { id: string; sha: string }, web: null as null | { id: string; sha: string } } };
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === instanceId);
  if (!target || !Number.isSafeInteger(now) || !Number.isSafeInteger(observedAt) || observedAt > now || now - observedAt > 300_000 || !exact(input, ["projectId", "environmentId", "services"]) || input.projectId !== target.projectId || input.environmentId !== target.environmentId || !exact(input.services, ["api", "web"])) return result;
  for (const role of ["api", "web"] as const) {
    const service = input.services[role];
    const expected = role === "api" ? target.apiServiceId : target.webServiceId;
    if (!exact(service, ["serviceId", "activeDeployments"]) || service.serviceId !== expected || !Array.isArray(service.activeDeployments) || service.activeDeployments.length !== 1) continue;
    const deployment = service.activeDeployments[0];
    if (!exact(deployment, ["id", "sha", "state"]) || typeof deployment.id !== "string" || !uuid.test(deployment.id) || typeof deployment.sha !== "string" || !sha.test(deployment.sha) || deployment.state !== "SUCCESS") continue;
    result.services[role] = { id: deployment.id, sha: deployment.sha };
  }
  if (result.services.api && result.services.web && result.services.api.id === result.services.web.id) { result.services.api = null; result.services.web = null; }
  return result;
}
