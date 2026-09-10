import "reflect-metadata";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppModule } from "../app.module";
import { DatabaseService } from "../database/database.service";
import { REPORT_BRAND_PROFILE, reportBrandProvider, resolveReportBrandProfile } from "./report-branding";
import { ReportingXlsxService, type TaskReportWorkbookMetadata } from "./reporting-xlsx.service";
import { RequestReportingXlsxService } from "./request-reporting-xlsx.service";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const metadata: TaskReportWorkbookMetadata = {
  authorizedLocationCodes: [], effectiveLocationCodes: [], requestedLocationCodes: [],
  generatedAt: "2026-09-10T09:00:00.000Z", responsibleDivisionLabel: "Toate", rowCount: 0, timezone: "Europe/Bucharest",
  filters: { assigneeId: null, blocked: "ALL", codePrefix: null, dateField: "createdAt", from: null, locationIds: [], overdue: "ALL", responsibleDivisionId: null, statuses: [], to: null },
};

describe("report presentation configuration", () => {
  it.each([undefined, "barrel-hub", "report-track"])("resolves %s and injects only filename presentation", async (value) => {
    @Module({ providers: [
      { provide: ConfigService, useValue: new ConfigService(value === undefined ? {} : { BRAND_PROFILE: value }) },
      reportBrandProvider, ReportingXlsxService, RequestReportingXlsxService,
    ] })
    class ReportTestModule {}
    const app = await NestFactory.createApplicationContext(ReportTestModule, { logger: false });
    try {
      const profile = value ?? "barrel-hub";
      expect(app.get(REPORT_BRAND_PROFILE)).toBe(profile);
      const tasks = await app.get(ReportingXlsxService).generate([], metadata);
      const requests = await app.get(RequestReportingXlsxService).generate([], { generatedAt: metadata.generatedAt, labels: [], rowCount: 0 });
      expect(tasks.filename).toBe(`${profile}-tasks-20260910-120000.xlsx`);
      expect(requests.filename).toBe(`${profile}-requests-20260910-120000.xlsx`);
      for (const report of [tasks, requests]) expect([...report.buffer.subarray(0, 4)]).toEqual([80, 75, 3, 4]);
    } finally { await app.close(); }
  });
  it.each(["", " ", "REPORT-TRACK", "report-track ", "bad", null, 123])("rejects explicit invalid %j", (value) => {
    expect(() => resolveReportBrandProfile(value)).toThrow("Invalid BRAND_PROFILE");
  });
  it("rejects invalid configuration in the real application before any DB startup hook", async () => {
    vi.stubEnv("BRAND_PROFILE", "invalid-profile");
    const databaseStartup = vi.spyOn(DatabaseService.prototype, "onModuleInit").mockResolvedValue(undefined);
    // create() constructs the real module graph; init()/listen() would run hooks.
    await expect(NestFactory.create(AppModule, { abortOnError: false, logger: false })).rejects.toThrow("Invalid BRAND_PROFILE");
    expect(databaseStartup).not.toHaveBeenCalled();
  });
});
