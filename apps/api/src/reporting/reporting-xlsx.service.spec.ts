import type { TaskReportNormalizedFilters, TaskReportRowDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import {
  buildTaskReportWorkbookSheets,
  formatRomaniaTimestamp,
  ReportingXlsxService,
  safeSpreadsheetText,
  TASK_REPORT_HEADERS,
  TASK_REPORT_SHEET_NAMES,
  type TaskReportWorkbookMetadata,
  taskReportFilename,
  XLSX_MAX_CELL_CHARACTERS,
} from "./reporting-xlsx.service";

const filters: TaskReportNormalizedFilters = {
  assigneeId: null,
  blocked: "ALL",
  codePrefix: null,
  dateField: "createdAt",
  from: null,
  locationIds: [],
  overdue: "ALL",
  statuses: [],
  to: null,
};

const metadata: TaskReportWorkbookMetadata = {
  authorizedLocationCodes: ["BP", "RN"],
  effectiveLocationCodes: ["BP", "RN"],
  filters,
  generatedAt: "2026-09-03T10:00:00.000Z",
  requestedLocationCodes: [],
  rowCount: 1,
  timezone: "Europe/Bucharest",
};

const row: TaskReportRowDto = {
  acknowledgedAt: "2026-09-03T08:01:00.000Z",
  adminClosedAt: null,
  assigneeId: "10000000-0000-4000-8000-000000000001",
  assigneeName: "+Executant",
  blockReason: null,
  blocked: false,
  blockedAt: null,
  blockedReviewAt: null,
  closureReason: null,
  createdAt: "2026-09-03T08:00:00.000Z",
  description: "Întreținere\u0000\u0007\r\ncentrală",
  dueAt: "2026-09-04T08:00:00.000Z",
  locationCode: "BP",
  locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
  locationName: "Barrels Pub",
  managerDecision: null,
  overdue: false,
  reopenedAt: null,
  reopenReason: null,
  resolutionNotes: null,
  resolvedAt: null,
  seenAt: "2026-09-03T08:00:30.000Z",
  sourceRequestCode: "REQ-1",
  sourceRequestId: "20000000-0000-4000-8000-000000000001",
  startedAt: null,
  status: "ACKNOWLEDGED",
  taskCode: "TASK-1",
  taskId: "30000000-0000-4000-8000-000000000001",
  title: "=SUM(A1:A2)",
  verifiedAt: null,
  verifiedById: null,
};

function value(cell: unknown): string | undefined {
  if (!cell || typeof cell !== "object" || !("value" in cell)) return undefined;
  return String(cell.value);
}

describe("ReportingXlsxService", () => {
  it("generates an in-memory XLSX Buffer with the ZIP signature for a zero-row report", async () => {
    const generated = await new ReportingXlsxService().generate([], { ...metadata, rowCount: 0 });
    expect(Buffer.isBuffer(generated.buffer)).toBe(true);
    expect([...generated.buffer.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(generated.filename).toBe("barrel-hub-tasks-20260903-130000.xlsx");
  });

  it("builds exactly Raport and Filtre with the approved report headers", () => {
    const sheets = buildTaskReportWorkbookSheets([row], metadata);
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(TASK_REPORT_SHEET_NAMES);
    expect(sheets).toHaveLength(2);
    expect(sheets[0]?.data[0]?.map(value)).toEqual(TASK_REPORT_HEADERS);
    expect(sheets[0]?.data).toHaveLength(2);
    expect(sheets[1]?.data.length).toBeGreaterThan(2);
  });

  it("uses explicit String cells and never configures Formula, macros, links, or features", () => {
    const sheets = buildTaskReportWorkbookSheets([row], metadata);
    expect(sheets.every((sheet) => Object.keys(sheet).sort().join(",") === "data,sheet")).toBe(
      true,
    );
    const cells = sheets.flatMap((sheet) => sheet.data.flat()).filter(Boolean);
    expect(cells.every((cell) => cell?.type === String)).toBe(true);
    expect(cells.some((cell) => String(cell?.type) === "Formula")).toBe(false);
  });

  it("preserves diacritics while cleaning controls, normalizing line breaks, and neutralizing formulas", () => {
    const sheets = buildTaskReportWorkbookSheets([row], metadata);
    const dataRow = sheets[0]?.data[1] ?? [];
    expect(value(dataRow[3])).toBe("'=SUM(A1:A2)");
    expect(value(dataRow[4])).toBe("Întreținere\ncentrală");
    expect(value(dataRow[6])).toBe("'+Executant");

    expect(safeSpreadsheetText("  @command")).toBe("'  @command");
    expect(safeSpreadsheetText("-10")).toBe("'-10");
    expect(safeSpreadsheetText("normal")).toBe("normal");
    expect(safeSpreadsheetText("x".repeat(XLSX_MAX_CELL_CHARACTERS + 10))).toHaveLength(
      XLSX_MAX_CELL_CHARACTERS,
    );
    const astralText = safeSpreadsheetText("😀".repeat(XLSX_MAX_CELL_CHARACTERS));
    expect(astralText.length).toBeLessThanOrEqual(XLSX_MAX_CELL_CHARACTERS);
    expect(astralText.endsWith("\ud83d")).toBe(false);
    expect(safeSpreadsheetText(`=${"x".repeat(XLSX_MAX_CELL_CHARACTERS)}`)).toHaveLength(
      XLSX_MAX_CELL_CHARACTERS,
    );
  });

  it.each([
    ["winter", "2026-01-15T10:00:00.000Z", "2026-01-15 12:00:00"],
    ["summer", "2026-07-15T10:00:00.000Z", "2026-07-15 13:00:00"],
    ["before DST jump", "2026-03-29T00:30:00.000Z", "2026-03-29 02:30:00"],
    ["after DST jump", "2026-03-29T01:30:00.000Z", "2026-03-29 04:30:00"],
  ])("formats the Romania %s timestamp deterministically", (_name, input, expected) => {
    expect(formatRomaniaTimestamp(input)).toBe(expected);
  });

  it("uses only a server-generated filename", () => {
    expect(taskReportFilename("2026-09-03T10:00:00.000Z")).toMatch(
      /^barrel-hub-tasks-\d{8}-\d{6}\.xlsx$/,
    );
  });
});
