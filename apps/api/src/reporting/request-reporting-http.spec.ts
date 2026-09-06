import type { AuthPrincipal } from "@barrels/contracts";
import { roleCodes } from "@barrels/contracts";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthService } from "../auth/auth.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { ReportingRepository } from "./reporting.repository";
import { RequestReportingController } from "./request-reporting.controller";
import { RequestReportingRepository } from "./request-reporting.repository";
import { RequestReportingService } from "./request-reporting.service";
import { RequestReportingXlsxService } from "./request-reporting-xlsx.service";
import { TASK_REPORT_XLSX_MIME } from "./reporting-xlsx.service";
import {
  reportExecutive,
  reportForeignLocationId,
  reportLocationId,
  requestRow,
} from "./request-reporting.test-fixture";

let actor: AuthPrincipal = reportExecutive;
const repo = {
  findRequests: vi.fn().mockResolvedValue({ items: [requestRow()], total: 1 }),
  listReporters: vi.fn().mockResolvedValue([]),
};
const audit = { record: vi.fn() };
const xlsx = new RequestReportingXlsxService();
@Module({
  controllers: [RequestReportingController],
  providers: [
    JwtAuthGuard,
    RequestReportingService,
    AuthorizationService,
    { provide: AuthService, useValue: { verify: async () => actor } },
    { provide: AuditService, useValue: audit },
    { provide: RequestReportingRepository, useValue: repo },
    { provide: RequestReportingXlsxService, useValue: xlsx },
    {
      provide: ReportingRepository,
      useValue: { listLocationCodes: async () => new Map([[reportLocationId, "BP"]]) },
    },
  ],
})
class RequestReportTestModule {}
describe("Request Reporting real Nest/Express HTTP", () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  beforeAll(async () => {
    app = await NestFactory.create(RequestReportTestModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
  });
  afterAll(async () => {
    await app.close();
  });
  const get = async (suffix: string, authenticated = true) =>
    fetch(`${await app.getUrl()}/api/v1/admin/reports/requests${suffix}`, {
      headers: authenticated ? { Authorization: "Bearer synthetic-test-token" } : {},
    });
  it.each(roleCodes.filter((role) => role !== "EXECUTIVE_MANAGER"))(
    "HTTP denies %s preview/options/export",
    async (role) => {
      actor = { ...reportExecutive, roles: [role] };
      for (const suffix of ["", "/reporters", "/export"])
        expect((await get(suffix)).status).toBe(403);
    },
  );
  it("requires authentication and rejects foreign requested location", async () => {
    actor = reportExecutive;
    expect((await get("", false)).status).toBe(401);
    expect((await get(`?locationIds=${reportForeignLocationId}`)).status).toBe(403);
  });
  it("real controller streams bytes equal to generated Buffer with XLSX headers, never Buffer JSON", async () => {
    actor = reportExecutive;
    const spy = vi.spyOn(xlsx, "generate");
    const response = await get("/export");
    const body = Buffer.from(await response.arrayBuffer());
    const generated = await spy.mock.results[0]?.value;
    expect(response.status).toBe(200);
    expect(body).toEqual(generated.buffer);
    expect(body.subarray(0, 4)).toEqual(Buffer.from([80, 75, 3, 4]));
    expect(body.toString()).not.toContain('{"type":"Buffer"');
    expect(response.headers.get("content-type")).toBe(TASK_REPORT_XLSX_MIME);
    expect(response.headers.get("content-length")).toBe(String(body.length));
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="${generated.filename}"`,
    );
    spy.mockRestore();
    expect((await get("")).status).toBe(200);
    expect((await get("/reporters")).status).toBe(200);
  });
});
