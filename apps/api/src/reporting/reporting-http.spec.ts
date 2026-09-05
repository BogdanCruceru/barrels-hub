import type { AuthPrincipal, TaskReportNormalizedFilters } from "@barrels/contracts";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthService } from "../auth/auth.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { ReportingController } from "./reporting.controller";
import { ReportingService } from "./reporting.service";
import {
  ReportingXlsxService,
  TASK_REPORT_XLSX_MIME,
  type TaskReportWorkbookMetadata,
} from "./reporting-xlsx.service";

const principal: AuthPrincipal = {
  displayName: "Executive",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "10000000-0000-4000-8000-000000000001",
};

const filters: TaskReportNormalizedFilters = {
  assigneeId: null,
  blocked: "ALL",
  codePrefix: null,
  dateField: "createdAt",
  from: null,
  locationIds: [],
  overdue: "ALL",
  responsibleDivisionId: null,
  statuses: [],
  to: null,
};

const metadata: TaskReportWorkbookMetadata = {
  authorizedLocationCodes: ["BP"],
  effectiveLocationCodes: ["BP"],
  filters,
  generatedAt: "2026-09-03T10:00:00.000Z",
  requestedLocationCodes: [],
  responsibleDivisionLabel: "Toate",
  rowCount: 0,
  timezone: "Europe/Bucharest",
};

const reporting = {
  export: vi.fn(),
  listAssigneeOptions: vi.fn(),
  preview: vi.fn(),
};

const auth = {
  verify: vi.fn().mockResolvedValue(principal),
};

@Module({
  controllers: [ReportingController],
  providers: [
    JwtAuthGuard,
    { provide: AuthService, useValue: auth },
    { provide: ReportingService, useValue: reporting },
  ],
})
class ReportingHttpTestModule {}

describe("ReportingController HTTP binary response", () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>;

  beforeAll(async () => {
    app = await NestFactory.create(ReportingHttpTestModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
  });

  afterAll(async () => {
    await app.close();
  });

  it("sends the generated workbook bytes unchanged through Nest and Express", async () => {
    const generated = await new ReportingXlsxService().generate([], metadata);
    reporting.export.mockResolvedValueOnce({
      ...generated,
      mime: TASK_REPORT_XLSX_MIME,
    });

    const response = await fetch(`${await app.getUrl()}/api/v1/admin/reports/tasks/export`, {
      headers: { Authorization: "Bearer test-token" },
    });
    const body = Buffer.from(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(body).toEqual(generated.buffer);
    expect([...body.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(body[0]).not.toBe(0x7b);
    expect(body.toString("utf8")).not.toContain('{"type":"Buffer","data":[');
    expect(response.headers.get("content-type")).toBe(TASK_REPORT_XLSX_MIME);
    expect(response.headers.get("content-type")).not.toContain("application/json");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="${generated.filename}"`,
    );
    expect(response.headers.get("content-length")).toBe(String(generated.buffer.byteLength));
    expect(reporting.export).toHaveBeenCalledWith({}, principal);
  });
});
