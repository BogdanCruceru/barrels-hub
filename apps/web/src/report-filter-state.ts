import type { RequestReportExportQuery, TaskReportExportQuery } from "@barrels/contracts";

type ReportFilters = Partial<RequestReportExportQuery> | Partial<TaskReportExportQuery>;

const allValueFields = new Set([
  "blocked",
  "overdue",
  "requestType",
  "requestStatus",
  "approvalLinkage",
  "approvalAuthorityType",
  "fulfillmentState",
]);

// These are export/filter queries, never pagination or UI state. ALL and empty
// values do not constrain a report; dateField only chooses how dates are interpreted.
function filterEntries(filters: ReportFilters) {
  return Object.entries(filters)
    .map(
      ([key, value]) =>
        [
          key,
          Array.isArray(value)
            ? [...value].sort()
            : typeof value === "string"
              ? value.trim()
              : value,
        ] as const,
    )
    .filter(([key, value]) =>
      Array.isArray(value)
        ? value.length > 0
        : value != null && value !== "" && (value !== "ALL" || !allValueFields.has(key)),
    )
    .sort(([left], [right]) => left.localeCompare(right));
}

export function hasActiveReportFilters(filters: ReportFilters): boolean {
  return filterEntries(filters).some(([key]) => key !== "dateField");
}

export function reportFilterKey(filters: ReportFilters): string {
  return JSON.stringify(filterEntries(filters));
}

export const reportInitialMessage =
  "Selectează cel puțin un filtru și apasă «Aplică filtre» pentru a genera raportul.";
export const reportFilterRequiredMessage =
  "Selectează cel puțin un filtru pentru a genera raportul.";
export const reportDirtyMessage =
  "Filtrele au fost modificate. Apasă «Aplică filtre» pentru a actualiza raportul. Rezultatele afișate corespund filtrelor aplicate anterior.";
