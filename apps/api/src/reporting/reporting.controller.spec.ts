import type { AuthPrincipal, TaskReportPreviewDto } from "@barrels/contracts";
import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";
import { ReportingController } from "./reporting.controller";
import type { ReportingService } from "./reporting.service";
import { TASK_REPORT_XLSX_MIME } from "./reporting-xlsx.service";

const principal: AuthPrincipal = {
  displayName: "Executive",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "10000000-0000-4000-8000-000000000001",
};

function createController() {
  const reporting = {
    export: vi.fn(),
    listAssigneeOptions: vi.fn(),
    preview: vi.fn(),
  };
  return {
    controller: new ReportingController(reporting as unknown as ReportingService),
    reporting,
  };
}

describe("ReportingController", () => {
  it.each([
    ["preview", ReportingController.prototype.preview, "tasks"],
    ["assignees", ReportingController.prototype.assignees, "tasks/assignees"],
    ["export", ReportingController.prototype.export, "tasks/export"],
  ])("configures the %s GET route", (_name, handler, path) => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
  });

  it("passes the raw preview query to the service", async () => {
    const { controller, reporting } = createController();
    const response: TaskReportPreviewDto = {
      generatedAt: "2026-09-03T10:00:00.000Z",
      items: [],
      normalizedFilters: {
        assigneeId: null,
        blocked: "ALL",
        codePrefix: null,
        dateField: "createdAt",
        from: null,
        locationIds: [],
        overdue: "ALL",
        statuses: [],
        to: null,
      },
      page: 1,
      pageSize: 50,
      timezone: "Europe/Bucharest",
      total: 0,
    };
    reporting.preview.mockResolvedValue(response);

    await expect(controller.preview({ statuses: "BLOCKED" }, principal)).resolves.toBe(response);
    expect(reporting.preview).toHaveBeenCalledWith({ statuses: "BLOCKED" }, principal);
  });

  it("sets the safe XLSX response headers and returns the generated Buffer", async () => {
    const { controller, reporting } = createController();
    const buffer = Buffer.from("PK workbook");
    reporting.export.mockResolvedValue({
      buffer,
      filename: "barrel-hub-tasks-20260903-180000.xlsx",
      mime: TASK_REPORT_XLSX_MIME,
    });
    const headers = new Map<string, string>();
    const response = {
      setHeader: vi.fn((name: string, value: string) => headers.set(name, value)),
    };

    await expect(controller.export({}, principal, response as never)).resolves.toBe(buffer);
    expect(headers.get("Content-Type")).toBe(TASK_REPORT_XLSX_MIME);
    expect(headers.get("Content-Disposition")).toBe(
      'attachment; filename="barrel-hub-tasks-20260903-180000.xlsx"',
    );
    expect(headers.get("Content-Length")).toBe(String(buffer.byteLength));
  });
});
