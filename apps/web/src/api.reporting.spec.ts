import type { TaskReportExportQuery, TaskReportPreviewQuery } from "@barrels/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportTaskReport, getTaskReport, getTaskReportAssignees } from "./api";

const token = "header.current.signature";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Task Reporting API client", () => {
  it.each([
    ["ALL", "", null],
    ["SPECIFIC", "50000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000001"],
    ["UNASSIGNED", "UNASSIGNED", "UNASSIGNED"],
  ])("shares preview/export filter serialization for Division %s", async (_mode, divisionId, expected) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([80, 75, 3, 4]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const query: TaskReportExportQuery = {
      assigneeId: "20000000-0000-4000-8000-000000000001",
      blocked: "BLOCKED",
      codePrefix: "TASK-20",
      dateField: "dueAt",
      from: "2026-08-01",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      overdue: "OVERDUE",
      responsibleDivisionId: divisionId ?? "",
      statuses: ["BLOCKED"],
      to: "2026-09-03",
    };

    await getTaskReport(token, { ...query, page: 2, pageSize: 50 });
    await exportTaskReport(token, query);

    const previewParams = new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams;
    const exportParams = new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams;
    expect(previewParams.get("responsibleDivisionId")).toBe(expected);
    expect(exportParams.get("responsibleDivisionId")).toBe(expected);
    expect(exportParams.has("page")).toBe(false);
    expect(exportParams.has("pageSize")).toBe(false);
    previewParams.delete("page");
    previewParams.delete("pageSize");
    expect(previewParams.toString()).toBe(exportParams.toString());
    expect(previewParams.get("locationIds")).toBe(query.locationIds?.[0]);
    expect(previewParams.get("assigneeId")).toBe(query.assigneeId);
  });

  it("serializes every preview filter in the backend format and authenticates the request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [], total: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const query: TaskReportPreviewQuery = {
      assigneeId: "20000000-0000-4000-8000-000000000001",
      blocked: "NOT_BLOCKED",
      codePrefix: "TASK-20",
      dateField: "dueAt",
      from: "2026-08-01",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02"],
      overdue: "OVERDUE",
      page: 3,
      pageSize: 50,
      statuses: ["ASSIGNED", "IN_PROGRESS"],
      to: "2026-09-03",
    };

    await getTaskReport(token, query);

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "http://localhost:3000/api/v1/admin/reports/tasks?dateField=dueAt&from=2026-08-01&locationIds=80d56d4a-2165-4c0e-a0e9-d0bf50d69a01%2C80d56d4a-2165-4c0e-a0e9-d0bf50d69a02&to=2026-09-03&statuses=ASSIGNED%2CIN_PROGRESS&assigneeId=20000000-0000-4000-8000-000000000001&overdue=OVERDUE&blocked=NOT_BLOCKED&codePrefix=TASK-20&page=3&pageSize=50",
    );
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("omits empty optional values and supports scoped historical assignee options", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }))
      .mockResolvedValueOnce(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await getTaskReport(token, {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      page: 1,
      pageSize: 50,
    });
    await getTaskReportAssignees(token, {
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a03"],
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:3000/api/v1/admin/reports/tasks?dateField=createdAt&overdue=ALL&blocked=ALL&page=1&pageSize=50",
      "http://localhost:3000/api/v1/admin/reports/tasks/assignees?locationIds=80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
    ]);
  });

  it("downloads the XLSX as a Blob, keeps pagination out, and uses a safe server filename", async () => {
    const bytes = new Uint8Array([80, 75, 3, 4]);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(bytes, {
        headers: {
          "Content-Disposition": 'attachment; filename="barrel-hub-tasks-20260903.xlsx"',
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const query: TaskReportExportQuery = {
      blocked: "BLOCKED",
      dateField: "createdAt",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      overdue: "ALL",
      statuses: ["BLOCKED"],
    };

    const result = await exportTaskReport(token, query);

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "http://localhost:3000/api/v1/admin/reports/tasks/export?dateField=createdAt&locationIds=80d56d4a-2165-4c0e-a0e9-d0bf50d69a01&statuses=BLOCKED&overdue=ALL&blocked=BLOCKED",
    );
    expect(url).not.toMatch(/page(?:Size)?=/);
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    expect(result.filename).toBe("barrel-hub-tasks-20260903.xlsx");
    expect(Array.from(new Uint8Array(await result.blob.arrayBuffer()))).toEqual(Array.from(bytes));
  });

  it("falls back to the fixed safe filename when Content-Disposition is unusable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([80, 75]), {
          headers: { "Content-Disposition": 'attachment; filename="../unsafe.txt"' },
          status: 200,
        }),
      ),
    );

    const result = await exportTaskReport(token, {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
    });

    expect(result.filename).toBe("barrel-hub-taskuri.xlsx");
  });
});
