import { describe, expect, it } from "vitest";
import { hasActiveReportFilters, reportFilterKey } from "./report-filter-state";
import type { RequestReportExportQuery, TaskReportExportQuery } from "@barrels/contracts";

describe("meaningful report filters", () => {
  it.each<Partial<TaskReportExportQuery> | Partial<RequestReportExportQuery>>([
    {},
    { dateField: "createdAt" },
    {
      dateField: "dueAt",
      from: "",
      to: "",
      locationIds: [],
      responsibleDivisionId: "",
      blocked: "ALL",
      overdue: "ALL",
      statuses: [],
      codePrefix: "  ",
    },
    {
      requestType: "ALL",
      requestStatus: "ALL",
      approvalLinkage: "ALL",
      approvalAuthorityType: "ALL",
      fulfillmentState: "ALL",
    },
  ])("does not generate for defaults %j", (filters) => {
    expect(hasActiveReportFilters(filters)).toBe(false);
  });
  it.each<Partial<TaskReportExportQuery> | Partial<RequestReportExportQuery>>([
    { from: "2026-09-01" },
    { to: "2026-09-02" },
    { locationIds: ["location"] },
    { responsibleDivisionId: "division" },
    { responsibleDivisionId: "UNASSIGNED" },
    { assigneeId: "user" },
    { codePrefix: "TASK" },
    { codePrefix: "ALL" },
    { statuses: ["BLOCKED"] },
    { blocked: "NOT_BLOCKED" },
    { overdue: "NOT_OVERDUE" },
    { createdFrom: "2026-09-01" },
    { createdTo: "2026-09-02" },
    { requestType: "SUGGESTION" },
    { requestStatus: "REJECTED" },
    { reporterId: "user" },
    { approvalLinkage: "LINKED" },
    { sourceTaskCode: "BT-1" },
    { approvalAuthorityType: "DIVISION" },
    { approvalDivisionId: "division" },
    { fulfillmentDivisionId: "division" },
    { fulfillmentState: "NONE" },
  ])("recognizes a meaningful filter %j", (filters) => {
    expect(hasActiveReportFilters(filters)).toBe(true);
  });
  it("compares normalized snapshots independently of empty values and property/selection order", () => {
    expect(reportFilterKey({ from: "2026-09-01", locationIds: ["b", "a"], blocked: "ALL" })).toBe(
      reportFilterKey({ locationIds: ["a", "b"], from: "2026-09-01", codePrefix: " " }),
    );
    expect(reportFilterKey({ from: "2026-09-01", dateField: "createdAt" })).not.toBe(
      reportFilterKey({ from: "2026-09-01", dateField: "dueAt" }),
    );
  });
});
