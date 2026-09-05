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
  responsibleDivisionId: null,
  statuses: [],
  to: null,
};

const metadata: TaskReportWorkbookMetadata = {
  authorizedLocationCodes: ["BP", "RN"],
  effectiveLocationCodes: ["BP", "RN"],
  filters,
  generatedAt: "2026-09-03T10:00:00.000Z",
  requestedLocationCodes: [],
  responsibleDivisionLabel: "Toate",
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
  responsibleDivisionId: null,
  responsibleDivisionCode: null,
  responsibleDivisionName: null,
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
    expect(sheets[0]?.data[0]?.map(value)).toEqual([
      "Cod task", "Cerere sursă", "Locație", "Divizie responsabilă", "Titlu", "Descriere",
      "Status", "Executant", "Data creare", "Termen", "Întârziat", "Văzut la", "Preluat la",
      "Început la", "Blocat", "Blocat la", "Motiv blocaj", "Reverificare blocaj", "Rezolvat la",
      "Note rezolvare", "Verificat la", "Decizie manager", "Închis administrativ la",
      "Motiv închidere", "Redeschis la", "Motiv redeschidere",
    ]);
    expect(sheets[0]?.data[1]).toHaveLength(26);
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
    expect(value(dataRow[4])).toBe("'=SUM(A1:A2)");
    expect(value(dataRow[5])).toBe("Întreținere\ncentrală");
    expect(value(dataRow[7])).toBe("'+Executant");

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
    ["specific", "40000000-0000-4000-8000-000000000001", "TECHNICAL", "Întreținere / Tehnic", "TECHNICAL — Întreținere / Tehnic"],
    ["inactive", "40000000-0000-4000-8000-000000000002", "FINANCE", "Contabilitate / Financiar", "FINANCE — Contabilitate / Financiar"],
    ["unassigned", null, null, null, "Neatribuită"],
    ["missing metadata", "40000000-0000-4000-8000-000000000003", null, null, "40000000-0000-4000-8000-000000000003"],
  ])("renders %s Division in the report cell without invented names", (_name, id, code, name, expected) => {
    const sheets = buildTaskReportWorkbookSheets([{
      ...row,
      responsibleDivisionId: id,
      responsibleDivisionCode: code,
      responsibleDivisionName: name,
    }], metadata);
    expect(sheets[0]?.data[1]?.[3]).toEqual({ type: String, value: expected });
  });

  it.each([
    [null, "Toate"],
    ["40000000-0000-4000-8000-000000000001", "TECHNICAL — Întreținere / Tehnic"],
    ["UNASSIGNED", "Neatribuită"],
    ["40000000-0000-4000-8000-000000000003", "40000000-0000-4000-8000-000000000003"],
  ])("renders the Division filter %s in Filtre with no report rows", (responsibleDivisionId, label) => {
    const sheets = buildTaskReportWorkbookSheets([], {
      ...metadata,
      filters: { ...filters, responsibleDivisionId },
      responsibleDivisionLabel: label!,
      rowCount: 0,
    });
    expect(sheets[0]?.data).toHaveLength(1);
    const filterRow = sheets[1]?.data.find((cells) => value(cells[0]) === "Divizie responsabilă");
    expect(filterRow?.[1]).toEqual({ type: String, value: label });
  });

  it("sanitizes new Division report and filter cells including formulas, controls and long text", () => {
    const code = "  =TECHNICAL";
    const name = `Întreținere\u0000\u0007\u007f\r\n${"x".repeat(XLSX_MAX_CELL_CHARACTERS)}`;
    const label = `${code} — ${name}`;
    const sheets = buildTaskReportWorkbookSheets([{
      ...row,
      responsibleDivisionId: "40000000-0000-4000-8000-000000000001",
      responsibleDivisionCode: code,
      responsibleDivisionName: name,
    }], { ...metadata, responsibleDivisionLabel: label });
    const reportCell = sheets[0]?.data[1]?.[3];
    const filterCell = sheets[1]?.data.find((cells) => value(cells[0]) === "Divizie responsabilă")?.[1];
    for (const cell of [reportCell, filterCell]) {
      expect(cell?.type).toBe(String);
      expect(cell?.value).toBe(safeSpreadsheetText(label));
      expect(cell?.value.startsWith("'  =TECHNICAL — Întreținere\n")).toBe(true);
      expect(cell?.value).not.toMatch(/[\u0000\u0007\u007f\r]/u);
      expect(cell?.value).toHaveLength(XLSX_MAX_CELL_CHARACTERS);
    }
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
