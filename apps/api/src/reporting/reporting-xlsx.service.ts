import type { TaskReportNormalizedFilters, TaskReportRowDto } from "@barrels/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { REPORT_BRAND_PROFILE, type ReportBrandProfile } from "./report-branding";

interface XlsxCellObject {
  backgroundColor?: string;
  fontWeight?: "bold";
  type: StringConstructor;
  value: string;
}

type XlsxCell = XlsxCellObject | null;
type XlsxSheetData = XlsxCell[][];

export interface TaskReportWorkbookSheet {
  data: XlsxSheetData;
  sheet: string;
}

export const TASK_REPORT_XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" as const;
export const TASK_REPORT_SHEET_NAMES = ["Raport", "Filtre"] as const;
export const XLSX_MAX_CELL_CHARACTERS = 32_767;

const ROMANIA_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  month: "2-digit",
  second: "2-digit",
  timeZone: "Europe/Bucharest",
  year: "numeric",
});

export interface TaskReportWorkbookMetadata {
  authorizedLocationCodes: string[];
  effectiveLocationCodes: string[];
  filters: TaskReportNormalizedFilters;
  generatedAt: string;
  requestedLocationCodes: string[];
  responsibleDivisionLabel: string;
  rowCount: number;
  timezone: "Europe/Bucharest";
}

export function safeSpreadsheetText(value: unknown): string {
  const normalized = String(value ?? "").replace(/\r\n?/g, "\n");
  const cleaned = [...normalized]
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        codePoint === 0x09 ||
        codePoint === 0x0a ||
        (codePoint >= 0x20 && !(codePoint >= 0x7f && codePoint <= 0x9f))
      );
    })
    .join("");
  const neutralize = /^[\s]*[=+\-@]/u.test(cleaned);
  const maximumContentLength = XLSX_MAX_CELL_CHARACTERS - (neutralize ? 1 : 0);
  let capped = "";
  for (const character of cleaned) {
    if (capped.length + character.length > maximumContentLength) break;
    capped += character;
  }
  return neutralize ? `'${capped}` : capped;
}

export function formatRomaniaTimestamp(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = Object.fromEntries(
    ROMANIA_TIMESTAMP_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function textCell(
  value: unknown,
  options: Pick<Partial<XlsxCellObject>, "backgroundColor" | "fontWeight"> = {},
): XlsxCellObject {
  return { ...options, type: String, value: safeSpreadsheetText(value) };
}

function taskLocation(row: TaskReportRowDto): string {
  if (row.locationCode && row.locationName) return `${row.locationCode} — ${row.locationName}`;
  return row.locationCode ?? row.locationName ?? row.locationId;
}

function taskResponsibleDivision(row: TaskReportRowDto): string {
  if (!row.responsibleDivisionId) return "Neatribuită";
  if (row.responsibleDivisionCode && row.responsibleDivisionName) {
    return `${row.responsibleDivisionCode} — ${row.responsibleDivisionName}`;
  }
  return row.responsibleDivisionCode ?? row.responsibleDivisionName ?? row.responsibleDivisionId;
}

export const TASK_REPORT_HEADERS = [
  "Cod task",
  "Cerere sursă",
  "Locație",
  "Divizie responsabilă",
  "Titlu",
  "Descriere",
  "Status",
  "Executant",
  "Data creare",
  "Termen",
  "Întârziat",
  "Văzut la",
  "Preluat la",
  "Început la",
  "Blocat",
  "Blocat la",
  "Motiv blocaj",
  "Reverificare blocaj",
  "Rezolvat la",
  "Note rezolvare",
  "Verificat la",
  "Decizie manager",
  "Închis administrativ la",
  "Motiv închidere",
  "Redeschis la",
  "Motiv redeschidere",
] as const;

function reportSheet(rows: readonly TaskReportRowDto[]): XlsxSheetData {
  const header = TASK_REPORT_HEADERS.map((value) =>
    textCell(value, { backgroundColor: "#D9EAF7", fontWeight: "bold" }),
  );
  return [
    header,
    ...rows.map((row) => [
      textCell(row.taskCode),
      textCell(row.sourceRequestCode),
      textCell(taskLocation(row)),
      textCell(taskResponsibleDivision(row)),
      textCell(row.title),
      textCell(row.description),
      textCell(row.status),
      textCell(row.assigneeName),
      textCell(formatRomaniaTimestamp(row.createdAt)),
      textCell(formatRomaniaTimestamp(row.dueAt)),
      textCell(row.overdue ? "DA" : "NU"),
      textCell(formatRomaniaTimestamp(row.seenAt)),
      textCell(formatRomaniaTimestamp(row.acknowledgedAt)),
      textCell(formatRomaniaTimestamp(row.startedAt)),
      textCell(row.blocked ? "DA" : "NU"),
      textCell(formatRomaniaTimestamp(row.blockedAt)),
      textCell(row.blockReason),
      textCell(formatRomaniaTimestamp(row.blockedReviewAt)),
      textCell(formatRomaniaTimestamp(row.resolvedAt)),
      textCell(row.resolutionNotes),
      textCell(formatRomaniaTimestamp(row.verifiedAt)),
      textCell(row.managerDecision),
      textCell(formatRomaniaTimestamp(row.adminClosedAt)),
      textCell(row.closureReason),
      textCell(formatRomaniaTimestamp(row.reopenedAt)),
      textCell(row.reopenReason),
    ]),
  ];
}

function filterSheet(metadata: TaskReportWorkbookMetadata): XlsxSheetData {
  const { filters } = metadata;
  const values: Array<[string, unknown]> = [
    ["Tip raport", "Tasks"],
    ["Generated at", formatRomaniaTimestamp(metadata.generatedAt)],
    ["Timezone", metadata.timezone],
    ["dateField", filters.dateField],
    ["from", filters.from ?? ""],
    ["to", filters.to ?? ""],
    [
      "Locații solicitate",
      metadata.requestedLocationCodes.length > 0
        ? metadata.requestedLocationCodes.join(", ")
        : "TOATE AUTORIZATE",
    ],
    ["Locații autorizate", metadata.authorizedLocationCodes.join(", ")],
    ["Locații efective", metadata.effectiveLocationCodes.join(", ")],
    ["Divizie responsabilă", metadata.responsibleDivisionLabel],
    ["statuses", filters.statuses.length > 0 ? filters.statuses.join(", ") : "ALL"],
    ["assignee ID", filters.assigneeId ?? ""],
    ["overdue", filters.overdue],
    ["blocked", filters.blocked],
    ["code prefix", filters.codePrefix ?? ""],
    ["row count", metadata.rowCount],
    [
      "Definiție Overdue",
      "Termenul este anterior momentului Generated at și statusul este ASSIGNED, ACKNOWLEDGED sau IN_PROGRESS.",
    ],
    ["Definiție Blocked", "Statusul curent al taskului este BLOCKED."],
  ];
  return [
    [
      textCell("Filtru / Metadată", { backgroundColor: "#D9EAF7", fontWeight: "bold" }),
      textCell("Valoare", { backgroundColor: "#D9EAF7", fontWeight: "bold" }),
    ],
    ...values.map(([label, value]) => [textCell(label), textCell(value)]),
  ];
}

export function buildTaskReportWorkbookSheets(
  rows: readonly TaskReportRowDto[],
  metadata: TaskReportWorkbookMetadata,
): TaskReportWorkbookSheet[] {
  return [
    { data: reportSheet(rows), sheet: TASK_REPORT_SHEET_NAMES[0] },
    { data: filterSheet(metadata), sheet: TASK_REPORT_SHEET_NAMES[1] },
  ];
}

export function taskReportFilename(generatedAt: string, profile: ReportBrandProfile = "barrel-hub"): string {
  const timestamp = formatRomaniaTimestamp(generatedAt)
    .replaceAll("-", "")
    .replace(" ", "-")
    .replaceAll(":", "");
  return `${profile}-tasks-${timestamp}.xlsx`;
}

@Injectable()
export class ReportingXlsxService {
  constructor(@Inject(REPORT_BRAND_PROFILE) private readonly profile: ReportBrandProfile = "barrel-hub") {}

  async generate(
    rows: readonly TaskReportRowDto[],
    metadata: TaskReportWorkbookMetadata,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { default: writeXlsxFile } = await import("write-excel-file/node");
    const buffer = await writeXlsxFile(buildTaskReportWorkbookSheets(rows, metadata)).toBuffer();
    return { buffer, filename: taskReportFilename(metadata.generatedAt, this.profile) };
  }
}
