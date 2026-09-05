import type { CreateLinkedApprovalInput, LinkedApprovalDto } from "@barrels/contracts";
import { ConflictException } from "@nestjs/common";

export function linkedApprovalConflict(error: string): ConflictException {
  return new ConflictException({ error, message: error === "task_approval_gate_blocked"
    ? "Taskul are aprobări blocante nesatisfăcute." : "Operația nu este disponibilă pentru această aprobare." });
}

export function assertLinkedApprovalRetry(existing: LinkedApprovalDto, taskId: string, input: CreateLinkedApprovalInput): void {
  if (existing.sourceTaskId !== taskId || existing.title !== input.title || existing.description !== input.description ||
      existing.requestedDecision !== input.requestedDecision || existing.approvalAuthorityType !== input.approvalAuthorityType ||
      (existing.approvalDivision?.id ?? null) !== input.approvalDivisionId ||
      (existing.fulfillmentDivision?.id ?? null) !== input.fulfillmentDivisionId || existing.blocksCompletion !== input.blocksCompletion) {
    throw linkedApprovalConflict("idempotency_conflict");
  }
}

// Phase B: every direct blocking obligation counts. Supersession-chain semantics
// deliberately remain deferred; unknown states fail closed.
export function linkedApprovalSatisfied(approval: LinkedApprovalDto): boolean {
  return !approval.blocksCompletion || (approval.status === "APPROVED" &&
    (!approval.fulfillmentDivision || (approval.fulfillmentTask?.status === "RESOLVED" &&
      approval.fulfillmentTask.managerDecision === "CLOSED")));
}
