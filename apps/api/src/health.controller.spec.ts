import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller";
import { DatabaseService } from "./database/database.service";

describe("public release readiness protocol", () => {
  it("advertises fixed protocol IDs only when ready and never caches readiness", async () => {
    let ready=true;
    const database={readiness:async()=>ready,enabled:true,storage:"postgres"};
    @Module({controllers:[HealthController],providers:[{provide:DatabaseService,useValue:database}]}) class Fixture {}
    const app=await NestFactory.create(Fixture,{logger:false,abortOnError:false});
    app.setGlobalPrefix("api/v1");await app.listen(0,"127.0.0.1");
    try {
      const base=await app.getUrl();
      const response=await fetch(base+"/api/v1/health/ready");
      expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        status: "ready",
        protocols: {
          reassignment: "reassign-v19-uuid-v1",
          reconciliation: "reassignment-terminal-v1",
          problemAssignment: "scoped-report-assignment-v1",
          problemTriage: "routed-problems-v1",
          problemTriageWrites: process.env.PROBLEM_TRIAGE_READ_ONLY !== "true",
          taskTimeline: "timeline-correction-v1",
          conversationPhotos: "photos-v22",
          communications: "communications-v23",
          communicationWrites: process.env.COMMUNICATIONS_READ_ONLY !== "true",
        },
      });
      ready=false;
      const unavailable=await fetch(base+"/api/v1/health/ready");
      expect(unavailable.status).toBe(503);expect(unavailable.headers.get("cache-control")).toBe("no-store");
      expect(await unavailable.json()).toEqual({error:"application_not_ready"});
      expect(await (await fetch(base+"/api/v1/health/live")).json()).toEqual({status:"alive"});
      expect(await (await fetch(base+"/api/v1/health")).json()).toEqual({persistent:true,service:"barrels-hub-api",status:"ok",storage:"postgres"});
    } finally {await app.close();}
  });
});
