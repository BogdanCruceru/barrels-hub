import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import type { createLocalOAuthSession } from "./railway-oauth-local";

const provider = vi.hoisted(() => ({ responses: [] as unknown[], requests: [] as {query:string;variables:unknown}[] }));
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  return { request: (_url: string, _options: unknown, callback: (response: any) => void) => {
    const request = new EventEmitter() as any;
    request.end = (body: string) => {
      provider.requests.push(JSON.parse(body));
      const value = provider.responses.shift();
      queueMicrotask(() => {
        const response = new EventEmitter() as any; response.statusCode = 200;
        callback(response); response.emit("data", Buffer.from(JSON.stringify(value))); response.emit("end");
      });
    };
    request.destroy = () => request.emit("error", new Error("SYNTHETIC_NETWORK"));
    return request;
  } };
});

import { createBrowserOAuth, isTrustedBrowserWebSettings } from "./browser-oauth";
import { isTrustedDevtestWebSettings, readTrustedDevtestWebSettings, readTrustedDevtestConfigSettings } from "./railway-oauth-transport";

describe("DevTest Railway configuration evidence boundary", () => {
  it("uses only the fixed DevTest Web service for the configuration credential", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==="development-test")!,id="22222222-2222-2222-2222-222222222222",sha="b".repeat(40);
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:null,startCommand:null,preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:"RAILPACK",dockerfilePath:null,railwayConfigFile:"/apps/web/railway.toml"};
    const service={id:target.webServiceId,projectId:target.projectId},environment={id:target.environmentId,projectId:target.projectId};
    for(const expected of [true,false]) {
      provider.requests=[];provider.responses=[{data:{service,environment,serviceInstance:instance}},{data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:"SUCCESS",meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:expected?"Dockerfile.web":"[REDACTED]",OTHER:"synthetic-private"}}}];
      const proof=await readTrustedDevtestConfigSettings("synthetic-private-token");
      expect(proof.dockerfileOverride).toBe(expected?"VERIFIED_EXPECTED":"UNKNOWN");expect(isTrustedDevtestWebSettings(proof)).toBe(true);
      expect(provider.requests).toHaveLength(2);expect(provider.requests.every(r=>!r.query.includes("DevtestWebVariableNames")&&!/\bmutation\b/i.test(r.query))).toBe(true);
      expect(provider.requests[1]?.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});expect(JSON.stringify(proof)).not.toContain("synthetic-private");
    }
  });
  it("binds the fixed provider response to the active browser session without exposing the variables map", async () => {
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==="development-test")!;
    const instance={serviceId:target.webServiceId,environmentId:target.environmentId,buildCommand:"pnpm --filter @barrels/web build",startCommand:"pnpm --filter @barrels/web dev",preDeployCommand:null,rootDirectory:null,healthcheckPath:null,builder:"RAILPACK",dockerfilePath:null,railwayConfigFile:"/apps/web/railway.toml"};
    const service={id:target.webServiceId,projectId:target.projectId}, environment={id:target.environmentId,projectId:target.projectId};
    const id="22222222-2222-2222-2222-222222222222", sha="b".repeat(40);
    provider.requests=[];provider.responses=[
      {data:{service,environment,serviceInstance:instance}},
      {data:{environment:{...environment,variables:{edges:[{node:{name:"RAILWAY_DOCKERFILE_PATH",serviceId:target.webServiceId}}],pageInfo:{hasNextPage:false}}}}},
      {data:{service,environment,serviceInstance:{...instance,activeDeployments:[{id,status:"SUCCESS",meta:{commitHash:sha}}]},variablesForServiceDeployment:{RAILWAY_DOCKERFILE_PATH:"Dockerfile.web",DATABASE_URL:"synthetic-private-database"}}},
    ];
    let valid=true;
    const fake={begin:async()=>({authorizationUrl:"synthetic",completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>valid,expiresAt:()=>valid?Date.now()+60000:null,readSettings:async()=>readTrustedDevtestWebSettings("synthetic-private-token")} as unknown as ReturnType<typeof createLocalOAuthSession>;
    const oauth=createBrowserOAuth(()=>fake), log=vi.spyOn(console,"log"), error=vi.spyOn(console,"error");
    try {
      await oauth.begin(()=>valid);await Promise.resolve();
      const proof=await oauth.readWebSettings!(()=>valid,Date.now()+10000) as Record<string,unknown>;
      expect(isTrustedBrowserWebSettings(proof)).toBe(true);
      expect(proof).toMatchObject({targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,source:"RAILWAY_OAUTH",scope:"SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE",dockerfileOverride:"VERIFIED_EXPECTED",overrideDeploymentId:id,overrideDeploymentSha:sha,authorizedToDeploy:false});
      expect(Date.parse(proof.expiresAt as string)-Date.now()).toBeLessThanOrEqual(10000);
      expect(provider.requests).toHaveLength(3);expect(provider.requests[2]?.variables).toEqual({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId});
      const exposed=JSON.stringify([proof,log.mock.calls,error.mock.calls]);expect(exposed).not.toMatch(/synthetic-private|DATABASE_URL/);
      expect(isTrustedDevtestWebSettings({...proof})).toBe(false);valid=false;expect(await oauth.readWebSettings!(()=>valid,Date.now()+10000)).toBeNull();
    } finally {oauth.close();log.mockRestore();error.mockRestore();}
  });
});
