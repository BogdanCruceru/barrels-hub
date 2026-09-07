import type { TaskStatus, WorkRequestKind, WorkRequestStatus } from "@barrels/contracts";

// Existing Task-report terminology, shared with linked Task details in Request reports.
export const taskReportStatusOptions: Array<{ label: string; value: TaskStatus }> = [
  { label: "Atribuit", value: "ASSIGNED" },
  { label: "Preluat", value: "ACKNOWLEDGED" },
  { label: "În lucru", value: "IN_PROGRESS" },
  { label: "Blocat", value: "BLOCKED" },
  { label: "Rezolvat", value: "RESOLVED" },
  { label: "Închis administrativ", value: "ADMIN_CLOSED" },
];

export const taskReportStatusLabels = Object.fromEntries(
  taskReportStatusOptions.map((option) => [option.value, option.label]),
) as Record<TaskStatus, string>;

export function reportManagerDecisionLabel(decision: "CLOSED" | "REOPENED" | null): string | null {
  return decision === "CLOSED" ? "Închis" : decision === "REOPENED" ? "Redeschis" : null;
}

export const requestKindLabels: Record<WorkRequestKind, string> = {
  APPROVAL_REQUEST: "Aprobare",
  PROBLEM_REPORT: "Problemă",
  SUGGESTION: "Sugestie",
};

export const requestStatusLabels: Record<WorkRequestStatus, string> = {
  ACCEPTED: "Acceptată",
  APPROVED: "Aprobată",
  ASSIGNED: "Atribuită",
  AWAITING_ASSIGNMENT_APPROVAL: "Așteaptă aprobarea atribuirii",
  AWAITING_TRIAGE: "În așteptarea triajului",
  CANCELLED: "Anulată",
  CLOSED: "Închisă",
  IMPLEMENTED: "Implementată",
  IN_PROGRESS: "În rezolvare",
  IN_REVIEW: "În analiză",
  NEW: "Nouă",
  REJECTED: "Respinsă",
  REOPENED: "Redeschisă",
  RESOLVED: "Rezolvată",
  SUBMITTED: "Trimisă",
  TRIAGE: "În triere",
  VERIFIED: "Verificată",
  WAITING: "În așteptare",
};
