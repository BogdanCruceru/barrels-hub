import { get } from "node:http";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { readActiveDeployments } from "./railway-oauth-transport";

// Hard gate: this operation has no real token transport, external browser or live provider.
export async function simulateDesktopOAuth(instanceId: unknown) {
  const empty = { status: "UNKNOWN" as const, provenance: "SIMULATED_UNVERIFIED" as const, authorizedToDeploy: false as const, liveOAuthEnabled: false as const, services: { api: null as string | null, web: null as string | null } };
  const target = APPROVED_READ_ONLY_TARGETS.find(row => row.id === instanceId);
  if (!target) return empty;
  const fakeFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { variables: { serviceId: string; environmentId: string } };
    if (body.variables.environmentId !== target.environmentId || ![target.apiServiceId, target.webServiceId].includes(body.variables.serviceId)) throw new Error("INVALID_FIXTURE");
    const serviceId = body.variables.serviceId;
    const data = { service: { id: serviceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId, environmentId: target.environmentId, activeDeployments: [{ id: serviceId, status: "SUCCESS", meta: { commitHash: (serviceId === target.apiServiceId ? "a" : "b").repeat(40) } }] } };
    return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
  };
  const session = createLocalOAuthSession("rlwy_oaci_synthetic", async () => ({ access_token: "synthetic-only", token_type: "Bearer", scope: "openid project:viewer", expires_in: 10 }), Date.now, (token, id) => readActiveDeployments(token, id, fakeFetch));
  try {
    const flow = await session.begin();
    const state = new URL(flow.authorizationUrl).searchParams.get("state");
    if (!state) return empty;
    const code = await new Promise<number>((resolve, reject) => {
      const req = get({ hostname: "127.0.0.1", port: 43187, agent: false, path: `/oauth/callback?code=synthetic&state=${state}&iss=https%3A%2F%2Fbackboard.railway.com`, headers: { host: "127.0.0.1:43187" }, timeout: 5000 }, res => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
      req.on("error", reject); req.on("timeout", () => req.destroy());
    });
    if (code !== 200 || !await flow.completed) return empty;
    const report = await session.read(target.id);
    if (report.authorizedToDeploy !== false) return empty;
    return { ...empty, services: { api: report.services.api?.sha ?? null, web: report.services.web?.sha ?? null } };
  } catch { return empty; }
  finally { await session.close(); }
}
