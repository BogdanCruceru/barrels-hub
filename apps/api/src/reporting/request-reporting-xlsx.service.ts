import type { RequestReportRow } from "@barrels/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { REPORT_BRAND_PROFILE, type ReportBrandProfile } from "./report-branding";
import { formatRomaniaTimestamp, safeSpreadsheetText } from "./reporting-xlsx.service";

export const REQUEST_REPORT_HEADERS = [
  "Cod cerere",
  "Tip",
  "Status cerere",
  "Locație",
  "Titlu",
  "Descriere",
  "Raportat de",
  "Creat la",
  "Actualizat la",
  "Task atribuit",
  "Divizie Task atribuit",
  "Status Task atribuit",
  "Executant curent",
  "Task creat la",
  "Status propunere atribuire",
  "Legată de Task",
  "Task părinte",
  "Divizie Task părinte",
  "Autoritate aprobare",
  "Divizie aprobare",
  "Ce trebuie aprobat",
  "Decizie",
  "Decis de",
  "Decis la",
  "Motiv decizie",
  "Divizie fulfillment",
  "Task fulfillment",
  "Status Task fulfillment",
  "Decizie manager fulfillment",
  "Stare fulfillment",
  "Blochează finalizarea",
  "Înlocuiește aprobarea",
  "Înlocuită de",
  "Beneficiu estimat",
] as const;

export interface RequestWorkbookMetadata {
  generatedAt: string;
  labels: Array<[string, string]>;
  rowCount: number;
}
const label = (code: string | null, name: string | null): string =>
  [code, name].filter(Boolean).join(" — ");
const cell = (value: unknown) => ({ type: String, value: safeSpreadsheetText(value) });

export function requestReportCells(r: RequestReportRow): string[] {
  return [
    r.code,
    r.type,
    r.status,
    label(r.locationCode, r.locationName),
    r.title,
    r.description,
    r.reporterName ?? "",
    formatRomaniaTimestamp(r.createdAt),
    formatRomaniaTimestamp(r.updatedAt),
    r.assignedTaskCode ?? "",
    r.assignedTaskId
      ? label(r.assignedTaskResponsibleDivisionCode, r.assignedTaskResponsibleDivisionName) ||
        "Neatribuită"
      : "",
    r.assignedTaskStatus ?? "",
    r.assignedTaskAssigneeName ?? "",
    formatRomaniaTimestamp(r.assignedTaskCreatedAt),
    r.assignmentProposalStatus ?? "",
    r.type === "APPROVAL_REQUEST" ? (r.linked ? "Da" : "Nu") : "",
    r.sourceTaskCode ?? "",
    r.sourceTaskId
      ? label(r.sourceTaskResponsibleDivisionCode, r.sourceTaskResponsibleDivisionName) ||
        "Neatribuită"
      : "",
    r.approvalAuthorityType ?? "",
    label(r.approvalDivisionCode, r.approvalDivisionName),
    r.requestedDecision ?? "",
    r.decision ?? "",
    r.decisionActorName ?? "",
    formatRomaniaTimestamp(r.decisionAt),
    r.decisionReason ?? "",
    label(r.fulfillmentDivisionCode, r.fulfillmentDivisionName),
    r.fulfillmentTaskCode ?? "",
    r.fulfillmentTaskStatus ?? "",
    r.fulfillmentTaskManagerDecision ?? "",
    r.fulfillmentState ?? "",
    r.blocksCompletion === null ? "" : r.blocksCompletion ? "Da" : "Nu",
    r.supersedesApprovalCode ?? "",
    r.supersededByApprovalCode ?? "",
    r.expectedBenefit ?? "",
  ];
}

export function buildRequestWorkbook(
  rows: readonly RequestReportRow[],
  metadata: RequestWorkbookMetadata,
) {
  return [
    {
      sheet: "Cereri",
      data: [
        REQUEST_REPORT_HEADERS.map((h) => ({ ...cell(h), fontWeight: "bold" as const })),
        ...rows.map((r) => requestReportCells(r).map(cell)),
      ],
    },
    {
      sheet: "Filtre",
      data: [
        ["Generat la (Europe/Bucharest)", formatRomaniaTimestamp(metadata.generatedAt)],
        ...metadata.labels,
        ["Număr rezultate", String(metadata.rowCount)],
        [
          "Notă",
          "Raportul reflectă starea curentă pentru câmpurile operaționale (Task, executant, statusuri curente și denumiri de catalog) și datele istorice persistate explicit pentru deciziile linked.",
        ],
      ].map((row) => row.map(cell)),
    },
  ];
}

@Injectable()
export class RequestReportingXlsxService {
  constructor(@Inject(REPORT_BRAND_PROFILE) private readonly profile: ReportBrandProfile = "barrel-hub") {}

  async generate(
    rows: readonly RequestReportRow[],
    metadata: RequestWorkbookMetadata,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { default: writeXlsxFile } = await import("write-excel-file/node");
    const buffer = await writeXlsxFile(buildRequestWorkbook(rows, metadata)).toBuffer();
    const stamp = formatRomaniaTimestamp(metadata.generatedAt)
      .replaceAll("-", "")
      .replace(" ", "-")
      .replaceAll(":", "");
    return { buffer, filename: `${this.profile}-requests-${stamp}.xlsx` };
  }
}
