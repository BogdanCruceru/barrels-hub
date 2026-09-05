import type { AuthPrincipal, TaskReportRowDto } from "@barrels/contracts";
import { HttpException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { ReportingRepository } from "./reporting.repository";
import { ReportingService, TASK_REPORT_EXPORT_LIMIT } from "./reporting.service";
import type { ReportingXlsxService } from "./reporting-xlsx.service";
import { buildTaskReportWorkbookSheets, TASK_REPORT_XLSX_MIME } from "./reporting-xlsx.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const userId = "10000000-0000-4000-8000-000000000001";
const divisionId = "40000000-0000-4000-8000-000000000001";
const missingDivisionId = "40000000-0000-4000-8000-000000000002";

const executive: AuthPrincipal = {
  displayName: "Executive",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId,
};

const reportRow: TaskReportRowDto = {
  acknowledgedAt: null,
  adminClosedAt: null,
  assigneeId: "10000000-0000-4000-8000-000000000002",
  assigneeName: "Executant istoric",
  blockReason: null,
  blocked: false,
  blockedAt: null,
  blockedReviewAt: null,
  closureReason: null,
  createdAt: "2026-09-03T10:00:00.000Z",
  description: "Descriere privată",
  dueAt: "2026-09-04T10:00:00.000Z",
  locationCode: "BP",
  locationId,
  locationName: "Barrels Pub",
  managerDecision: null,
  overdue: false,
  reopenedAt: null,
  reopenReason: null,
  resolutionNotes: null,
  resolvedAt: null,
  responsibleDivisionId: null,
  responsibleDivisionCode: null,
  responsibleDivisionName: null,
  seenAt: null,
  sourceRequestCode: "REQ-1",
  sourceRequestId: "20000000-0000-4000-8000-000000000001",
  startedAt: null,
  status: "ASSIGNED",
  taskCode: "TASK-1",
  taskId: "30000000-0000-4000-8000-000000000001",
  title: "Titlu privat",
  verifiedAt: null,
  verifiedById: null,
};

function errorCode(error: unknown): string | undefined {
  if (!(error instanceof HttpException)) return undefined;
  const response = error.getResponse();
  return typeof response === "object" && response !== null && "error" in response
    ? String(response.error)
    : undefined;
}

function createService() {
  const audit = { record: vi.fn() };
  const repository = {
    findDivisionLabelById: vi.fn().mockResolvedValue(null),
    findTasks: vi.fn().mockResolvedValue({ items: [reportRow], total: 1 }),
    listAssigneeOptions: vi.fn().mockResolvedValue([]),
    listLocationCodes: vi.fn().mockResolvedValue(new Map([[locationId, "BP"]])),
  };
  const xlsx = {
    generate: vi.fn().mockResolvedValue({
      buffer: Buffer.from("PK workbook"),
      filename: "barrel-hub-tasks-20260903-130000.xlsx",
    }),
  };
  const service = new ReportingService(
    audit as unknown as AuditService,
    new AuthorizationService(),
    repository as unknown as ReportingRepository,
    xlsx as unknown as ReportingXlsxService,
  );
  return { audit, repository, service, xlsx };
}

describe("ReportingService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-03T10:00:00.000Z"));
  });

  afterEach(() => vi.useRealTimers());

  it.each([undefined, divisionId, "UNASSIGNED"])(
    "shares the normalized Division filter %s between preview, export and audit",
    async (responsibleDivisionId) => {
      const { audit, repository, service, xlsx } = createService();
      const query = { responsibleDivisionId, locationIds: locationId, statuses: "ASSIGNED" };
      const preview = await service.preview(query, executive);
      await service.export(query, executive);

      expect(preview.normalizedFilters.responsibleDivisionId).toBe(responsibleDivisionId ?? null);
      expect(repository.findTasks).toHaveBeenCalledTimes(2);
      const [previewQuery, exportQuery] = repository.findTasks.mock.calls.map(([input]) => input);
      expect(previewQuery).toMatchObject({ page: 1, pageSize: 50 });
      expect(exportQuery).toMatchObject({ maxRows: TASK_REPORT_EXPORT_LIMIT });
      for (const input of [previewQuery, exportQuery]) {
        expect(input.filters).toEqual(preview.normalizedFilters);
        expect(input.effectiveLocationIds).toEqual([locationId]);
        expect(input.generatedAt).toBe(preview.generatedAt);
      }
      expect(xlsx.generate.mock.calls[0]?.[1].filters).toEqual(preview.normalizedFilters);
      const event = audit.record.mock.calls[0]?.[0];
      expect(event.action).toBe("report.exported");
      expect(event.metadata.normalizedFilters).toEqual(preview.normalizedFilters);
      expect(Object.keys(event.metadata).sort()).toEqual([
        "effectiveLocationCodes", "effectiveLocationIds", "format", "generatedAt",
        "normalizedFilters", "reportType", "requestedLocationCodes", "requestedLocationIds", "rowCount",
      ]);
      expect(event.metadata).not.toHaveProperty("responsibleDivisionName");
      expect(event.metadata).not.toHaveProperty("responsibleDivisionLabel");
    },
  );

  it.each(["garbage", "ALL", "unassigned", "", null, [divisionId]])(
    "rejects invalid Division filter %j as HTTP 400 in preview and export",
    async (responsibleDivisionId) => {
      const { audit, repository, service } = createService();
      for (const method of ["preview", "export"] as const) {
        await expect(service[method]({ responsibleDivisionId }, executive)).rejects.toSatisfy(
          (error: unknown) => error instanceof HttpException && error.getStatus() === 400
            && errorCode(error) === "report_filters_invalid",
        );
      }
      expect(repository.findTasks).not.toHaveBeenCalled();
      expect(repository.findDivisionLabelById).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it.each(["preview", "export"] as const)(
    "%s still rejects non-Executive access with a Division filter",
    async (method) => {
      const { repository, service } = createService();
      await expect(service[method]({ responsibleDivisionId: divisionId }, {
        ...executive, roles: ["DIVISION_MANAGER"],
      })).rejects.toSatisfy((error: unknown) => errorCode(error) === "reports_forbidden");
      expect(repository.findTasks).not.toHaveBeenCalled();
      expect(repository.findDivisionLabelById).not.toHaveBeenCalled();
    },
  );

  it.each(["preview", "export"] as const)(
    "%s retains 403 for mixed authorized/unauthorized Locations with a Division filter",
    async (method) => {
      const { repository, service } = createService();
      await expect(service[method]({
        locationIds: `${locationId},${otherLocationId}`,
        responsibleDivisionId: divisionId,
      }, executive)).rejects.toSatisfy(
        (error: unknown) => error instanceof HttpException && error.getStatus() === 403
          && errorCode(error) === "report_scope_forbidden",
      );
      expect(repository.findTasks).not.toHaveBeenCalled();
      expect(repository.findDivisionLabelById).not.toHaveBeenCalled();
    },
  );

  it.each([
    [undefined, "Toate"],
    [divisionId, "TECHNICAL — Întreținere / Tehnic"],
    ["UNASSIGNED", "Neatribuită"],
    [missingDivisionId, missingDivisionId],
  ] as const)("exports the canonical Division label for %s even with zero rows", async (filter, label) => {
    const { audit, repository, service, xlsx } = createService();
    repository.findTasks.mockResolvedValue({ items: [], total: 0 });
    repository.findDivisionLabelById.mockImplementation(async (id: string) => id === divisionId
      ? { id, code: "TECHNICAL", name: "Întreținere / Tehnic" }
      : null);

    const preview = await service.preview({ responsibleDivisionId: filter }, executive);
    expect(preview.items).toEqual([]);
    expect(preview.total).toBe(0);
    await expect(service.export({ responsibleDivisionId: filter }, executive)).resolves.toMatchObject({
      mime: TASK_REPORT_XLSX_MIME,
    });
    const workbookMetadata = xlsx.generate.mock.calls[0]?.[1];
    expect(workbookMetadata.responsibleDivisionLabel).toBe(label);
    expect(xlsx.generate.mock.calls[0]?.[0]).toEqual([]);
    const sheets = buildTaskReportWorkbookSheets([], workbookMetadata);
    const filterRow = sheets[1]?.data.find((cells) => cells[0]?.value === "Divizie responsabilă");
    expect(filterRow?.[1]?.value).toBe(label);
    if (filter && filter !== "UNASSIGNED") {
      expect(repository.findDivisionLabelById).toHaveBeenCalledExactlyOnceWith(filter);
    } else {
      expect(repository.findDivisionLabelById).not.toHaveBeenCalled();
    }
    expect(JSON.stringify(audit.record.mock.calls[0]?.[0].metadata)).not.toContain("Întreținere / Tehnic");
  });

  it("uses one generatedAt for preview metadata and the repository query", async () => {
    const { audit, repository, service } = createService();

    const result = await service.preview({}, executive);

    expect(result).toMatchObject({
      generatedAt: "2026-09-03T10:00:00.000Z",
      page: 1,
      pageSize: 50,
      timezone: "Europe/Bucharest",
      total: 1,
    });
    expect(repository.findTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveLocationIds: [locationId],
        generatedAt: result.generatedAt,
        page: 1,
        pageSize: 50,
      }),
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("normalizes comma-separated list duplicates deterministically", async () => {
    const { repository, service } = createService();
    await service.preview(
      {
        locationIds: `${locationId},${locationId}`,
        statuses: "BLOCKED,ASSIGNED,BLOCKED",
      },
      executive,
    );

    expect(repository.findTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({
          locationIds: [locationId],
          statuses: ["BLOCKED", "ASSIGNED"],
        }),
      }),
    );
  });

  it.each([
    ["unknown query field", { surprise: "1" }],
    ["invalid date", { from: "2026-02-30" }],
    ["reversed period", { from: "2026-09-04", to: "2026-09-03" }],
    ["invalid status", { statuses: "DONE" }],
    ["invalid UUID", { assigneeId: "not-a-uuid" }],
    ["page below one", { page: "0" }],
    ["pageSize below one", { pageSize: "0" }],
    ["pageSize above max", { pageSize: "201" }],
  ])("rejects %s with report_filters_invalid", async (_name, query) => {
    const { repository, service } = createService();
    await expect(service.preview(query, executive)).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "report_filters_invalid",
    );
    expect(repository.findTasks).not.toHaveBeenCalled();
  });

  it("rejects non-Executive access before querying", async () => {
    const { repository, service } = createService();
    await expect(
      service.preview({}, { ...executive, roles: ["DIVISION_MANAGER"] }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === "reports_forbidden");
    expect(repository.findTasks).not.toHaveBeenCalled();
  });

  it("rejects an unauthorized requested location instead of silently dropping it", async () => {
    const { repository, service } = createService();
    await expect(service.preview({ locationIds: otherLocationId }, executive)).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "report_scope_forbidden",
    );
    expect(repository.findTasks).not.toHaveBeenCalled();
  });

  it("lists historical assignee options only through the authorized scope", async () => {
    const { repository, service } = createService();
    repository.listAssigneeOptions.mockResolvedValue([
      { active: false, id: reportRow.assigneeId, name: reportRow.assigneeName },
    ]);

    await expect(service.listAssigneeOptions({}, executive)).resolves.toEqual([
      { active: false, id: reportRow.assigneeId, name: reportRow.assigneeName },
    ]);
    expect(repository.listAssigneeOptions).toHaveBeenCalledWith([locationId]);
  });

  it("exports at the 10,000 row boundary and records one privacy-safe audit", async () => {
    const { audit, repository, service, xlsx } = createService();
    repository.findTasks.mockResolvedValue({ items: [reportRow], total: TASK_REPORT_EXPORT_LIMIT });

    const result = await service.export({ statuses: "ASSIGNED" }, executive);

    expect(result.mime).toBe(TASK_REPORT_XLSX_MIME);
    expect(xlsx.generate).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledOnce();
    const event = audit.record.mock.calls[0]?.[0];
    expect(event).toMatchObject({
      action: "report.exported",
      actorId: userId,
      metadata: {
        format: "xlsx",
        generatedAt: "2026-09-03T10:00:00.000Z",
        reportType: "TASKS",
        rowCount: TASK_REPORT_EXPORT_LIMIT,
      },
      resourceType: "report",
    });
    expect(JSON.stringify(event?.metadata)).not.toContain(reportRow.title);
    expect(JSON.stringify(event?.metadata)).not.toContain(reportRow.description);
    expect(JSON.stringify(event?.metadata)).not.toContain(reportRow.assigneeName);
  });

  it.each([undefined, divisionId, "UNASSIGNED"])("rejects exports above 10,000 with Division %s before generation or audit", async (responsibleDivisionId) => {
    const { audit, repository, service, xlsx } = createService();
    repository.findTasks.mockResolvedValue({ items: [], total: TASK_REPORT_EXPORT_LIMIT + 1 });

    await expect(service.export({ responsibleDivisionId }, executive)).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "report_export_too_large",
    );
    expect(repository.findTasks).toHaveBeenCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ responsibleDivisionId: responsibleDivisionId ?? null }),
      maxRows: TASK_REPORT_EXPORT_LIMIT,
    }));
    expect(repository.findDivisionLabelById).not.toHaveBeenCalled();
    expect(xlsx.generate).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("rejects preview-only pagination fields on export without auditing", async () => {
    const { audit, repository, service } = createService();
    await expect(service.export({ page: "1" }, executive)).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "report_filters_invalid",
    );
    expect(repository.findTasks).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("maps XLSX failures to the safe error contract without auditing", async () => {
    const { audit, service, xlsx } = createService();
    xlsx.generate.mockRejectedValue(new Error("workbook internals"));

    await expect(service.export({}, executive)).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "report_xlsx_generation_failed",
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("fails closed when the export audit write fails", async () => {
    const { audit, service } = createService();
    const failure = new Error("audit unavailable");
    audit.record.mockRejectedValue(failure);

    await expect(service.export({}, executive)).rejects.toBe(failure);
  });
});
