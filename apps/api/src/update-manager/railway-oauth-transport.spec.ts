import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createRailwayOAuthTransport, isTrustedRailwayReport, readActiveDeployments } from "./railway-oauth-transport";

const target = APPROVED_READ_ONLY_TARGETS[0]!;
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const postBody = new URLSearchParams({ grant_type: "authorization_code", code: "synthetic", client_id: "rlwy_oaci_synthetic", redirect_uri: "http://127.0.0.1:43187/oauth/callback", code_verifier: "a".repeat(43) }).toString();
function provider() {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { variables: { serviceId: string; environmentId: string } };
    const serviceId = body.variables.serviceId;
    return response({ data: { service: { id: serviceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId, environmentId: target.environmentId, activeDeployments: [{ id: serviceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } } });
  });
}

describe("Railway OAuth transport", () => {
  it("posts only to the official token endpoint without client secret", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response({ access_token: "synthetic", token_type: "Bearer", expires_in: 10 }));
    await createRailwayOAuthTransport(fetcher)({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody });
    expect(fetcher).toHaveBeenCalledOnce(); const request = fetcher.mock.calls[0]!;
    expect(request[0]).toBe("https://backboard.railway.com/oauth/token");
    expect(request[1]).toMatchObject({ method: "POST", redirect: "error" });
    expect(String(request[1]?.body)).not.toContain("client_secret");
  });
  it("rejects arbitrary endpoints and sanitizes network errors", async () => {
    const fetcher = vi.fn(async () => { throw new Error("synthetic-private"); }), transport = createRailwayOAuthTransport(fetcher);
    await expect(transport({ endpoint: "https://example.invalid", body: postBody })).rejects.toThrow("INVALID_REQUEST");
    await expect(transport({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody })).rejects.toThrow("TOKEN_EXCHANGE_FAILED");
  });
  it.each([undefined, null, "synthetic-private-refresh"])("returns only access fields regardless of refresh field", async refresh => {
    const fetcher = vi.fn(async () => response({ access_token: "synthetic-access", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60, refresh_token: refresh, id_token: "synthetic-private-id" }));
    const value = await createRailwayOAuthTransport(fetcher)({ endpoint: "https://backboard.railway.com/oauth/token", body: postBody });
    expect(value).toEqual({ access_token: "synthetic-access", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 });
    expect(JSON.stringify(value)).not.toContain("synthetic-private"); expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("active deployment read", () => {
  it("binds separate API and Web results to registry identities", async () => {
    const fetcher = provider(), result = await readActiveDeployments("synthetic-token", target.id, fetcher);
    expect(result.services.api?.id).toBe(target.apiServiceId); expect(result.services.web?.id).toBe(target.webServiceId);
    expect(result).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false }); expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain("synthetic-token");
    for (const [url, init] of fetcher.mock.calls) {
      expect(url).toBe("https://backboard.railway.com/graphql/v2");
      expect(init?.redirect).toBe("error");
      expect(String(init?.body)).not.toMatch(/\bmutation\b/i);
    }
  });
  it("never treats provider-shaped authenticity claims as verified evidence", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { variables: { serviceId: string } };
      const serviceId = request.variables.serviceId;
      return response({ authenticated: true, provenance: "AUTHENTICATED", data: { service: { id: serviceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId, environmentId: target.environmentId, activeDeployments: [{ id: serviceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } } });
    });
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.services.api).not.toBeNull(); expect(result.services.web).not.toBeNull();
    expect(result).toMatchObject({ status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false });
    expect(isTrustedRailwayReport(result, target.id)).toBe(false);
    expect(isTrustedRailwayReport({ ...result, provenance: "VERIFIED" } as never, target.id)).toBe(false);
  });
  it("rejects unknown projects before any request", async () => {
    const fetcher = provider(); expect((await readActiveDeployments("synthetic", "unapproved", fetcher)).status).toBe("BLOCKED"); expect(fetcher).not.toHaveBeenCalled();
  });
  it("permits only the two approved service IDs for every approved project", async () => {
    for (const item of APPROVED_READ_ONLY_TARGETS) {
      const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as { variables: { serviceId: string; environmentId: string } };
        expect([item.apiServiceId, item.webServiceId]).toContain(request.variables.serviceId);
        expect(request.variables.environmentId).toBe(item.environmentId);
        return response({ errors: [] });
      });
      await readActiveDeployments("synthetic", item.id, fetcher); expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
  it("sanitizes network and malformed JSON errors", async () => {
    for (const fetcher of [vi.fn(async () => { throw new Error("synthetic-secret"); }), vi.fn(async () => new Response("not-json"))]) {
      const result = await readActiveDeployments("synthetic", target.id, fetcher);
      expect(result.services).toEqual({ api: null, web: null }); expect(JSON.stringify(result)).not.toContain("synthetic-secret");
    }
  });
  it("classifies explicit GraphQL permission errors without retaining details", async () => {
    const fetcher = vi.fn(async () => response({ errors: [{ extensions: { code: "FORBIDDEN" }, message: "synthetic-secret" }] }));
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.diagnostics).toContain("PERMISSION_DENIED"); expect(JSON.stringify(result)).not.toContain("synthetic-secret");
  });
  it.each(["errors", "multiple", "wrong-identity", "missing-sha", "http-401", "http-403"])("returns UNKNOWN for %s", async mode => {
    const fetcher = vi.fn(async () => {
      const data = { service: { id: target.apiServiceId, projectId: target.projectId }, environment: { id: target.environmentId, projectId: target.projectId }, serviceInstance: { serviceId: target.apiServiceId, environmentId: target.environmentId, activeDeployments: [{ id: target.apiServiceId, status: "SUCCESS", meta: { commitHash: "a".repeat(40) } }] } };
      if (mode === "multiple") data.serviceInstance.activeDeployments.push(data.serviceInstance.activeDeployments[0]!);
      if (mode === "wrong-identity") data.service.projectId = "wrong";
      if (mode === "missing-sha") data.serviceInstance.activeDeployments[0]!.meta.commitHash = "";
      return response(mode === "errors" ? { errors: ["synthetic-private"], data } : { data }, mode === "http-401" ? 401 : mode === "http-403" ? 403 : 200);
    });
    const result = await readActiveDeployments("synthetic", target.id, fetcher);
    expect(result.services).toEqual({ api: null, web: null }); expect(result.status).toBe("UNKNOWN");
    const code = mode === "errors" ? "GRAPHQL_FAILED" : mode === "wrong-identity" ? "IDENTITY_MISMATCH" : mode === "http-401" || mode === "http-403" ? "PERMISSION_DENIED" : "INCOMPLETE_RESPONSE";
    expect(result.diagnostics).toContain(code);
    expect(JSON.stringify(result)).not.toContain("synthetic-private");
  });
});
