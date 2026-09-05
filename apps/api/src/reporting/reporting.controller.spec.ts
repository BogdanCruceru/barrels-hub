import type { AuthPrincipal, TaskReportPreviewDto } from "@barrels/contracts";
import { RequestMethod, StreamableFile } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ExpressAdapter } from "@nestjs/platform-express";
import { PassThrough } from "node:stream";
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
        responsibleDivisionId: null,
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

  it("returns the generated XLSX Buffer as a raw StreamableFile with safe headers", async () => {
    const { controller, reporting } = createController();
    const buffer = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x08, 0x00]);
    reporting.export.mockResolvedValue({
      buffer,
      filename: "barrel-hub-tasks-20260903-180000.xlsx",
      mime: TASK_REPORT_XLSX_MIME,
    });

    const result = await controller.export({}, principal);

    expect(result).toBeInstanceOf(StreamableFile);
    expect(result.getHeaders()).toEqual({
      disposition: 'attachment; filename="barrel-hub-tasks-20260903-180000.xlsx"',
      length: buffer.byteLength,
      type: TASK_REPORT_XLSX_MIME,
    });

    const headers = new Map<string, string>();
    const json = vi.fn();
    const response = Object.assign(new PassThrough(), {
      getHeader: (name: string) => headers.get(name),
      json,
      setHeader: (name: string, value: number | string) => headers.set(name, String(value)),
    });
    const chunks: Buffer[] = [];
    response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    const finished = new Promise<void>((resolve, reject) => {
      response.once("finish", resolve);
      response.once("error", reject);
    });

    new ExpressAdapter().reply(response, result);
    await finished;

    expect(json).not.toHaveBeenCalled();
    expect(Buffer.concat(chunks)).toEqual(buffer);
    expect(headers).toEqual(
      new Map([
        ["Content-Type", TASK_REPORT_XLSX_MIME],
        ["Content-Disposition", 'attachment; filename="barrel-hub-tasks-20260903-180000.xlsx"'],
        ["Content-Length", String(buffer.byteLength)],
      ]),
    );
  });
});
