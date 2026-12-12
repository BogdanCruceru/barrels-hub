import type { CreateLinkedApprovalInput, LinkedApprovalDto } from "@barrels/contracts";
import { ConflictException } from "@nestjs/common";
import type { DatabaseTransaction } from "../database/database.service";

// The canonical decision predicate uses aliases wr (request) and u (current actor).
export const LINKED_APPROVAL_DECISION_SQL = `wr.source_task_id IS NOT NULL AND wr.payload->>'kind'='APPROVAL_REQUEST'
      AND wr.reporter_id IS NOT NULL AND wr.reporter_id <> u.id
      AND u.active=true AND u.location_ids @> jsonb_build_array(wr.approval_location_id)
      AND ((wr.approval_authority_type='EXECUTIVE' AND u.roles @> '["EXECUTIVE_MANAGER"]'::jsonb)
        OR (wr.approval_authority_type='DIVISION' AND u.roles @> '["DIVISION_MANAGER"]'::jsonb
          AND EXISTS (SELECT 1 FROM user_management_scopes scope
            JOIN locations l ON l.id=scope.location_id AND l.active=true
            JOIN divisions d ON d.id=scope.division_id AND d.active=true
            JOIN location_divisions ld ON ld.location_id=l.id AND ld.division_id=d.id AND ld.active=true
            WHERE scope.user_id=u.id AND scope.active=true
              AND scope.location_id=wr.approval_location_id AND scope.division_id=wr.approval_division_id)))`;

// No principal cache, location-wide fallback or membership-derived authority.
export async function canDecideLinkedApproval(executor: DatabaseTransaction, approvalId: string, userId: string): Promise<boolean> {
  const result = await executor.query<{ allowed: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM work_requests wr JOIN users u ON u.id=$2
    WHERE wr.id=$1 AND ${LINKED_APPROVAL_DECISION_SQL}
    ) AS allowed`, [approvalId, userId]);
  return result.rows[0]?.allowed === true;
}

export function linkedApprovalConflict(error: string): ConflictException {
  return new ConflictException({ error, message: error === "task_approval_gate_blocked"
    ? "Taskul are aprobări blocante nesatisfăcute." : "Operația nu este disponibilă pentru această aprobare." });
}

// Server-owned policy boundary for NEW lineages. Stored legacy authority is never re-resolved.
export function resolveLinkedApprovalAuthority(): Pick<CreateLinkedApprovalInput, "approvalAuthorityType" | "approvalDivisionId"> {
  return { approvalAuthorityType: "EXECUTIVE", approvalDivisionId: null };
}

export function assertLinkedApprovalRetry(existing: LinkedApprovalDto, taskId: string, input: CreateLinkedApprovalInput, predecessorId: string | null = null): void {
  if (existing.supersedesApprovalId !== predecessorId || existing.sourceTaskId !== taskId || existing.title !== input.title || existing.description !== input.description ||
      existing.requestedDecision !== input.requestedDecision || existing.approvalAuthorityType !== input.approvalAuthorityType ||
      (existing.approvalDivision?.id ?? null) !== input.approvalDivisionId ||
      (existing.linkedApprovalWorkflow === "EXECUTIVE_FIRST" ? null : existing.fulfillmentDivision?.id ?? null) !== input.fulfillmentDivisionId || existing.blocksCompletion !== input.blocksCompletion) {
    throw linkedApprovalConflict("idempotency_conflict");
  }
}

// A replaced node is history; only current leaves carry obligations.
export function linkedApprovalSatisfied(approval: LinkedApprovalDto): boolean {
  return Boolean(approval.supersededByApprovalId) || !approval.blocksCompletion || (approval.status === "APPROVED" &&
    (!approval.fulfillmentDivision || (approval.fulfillmentTask?.status === "RESOLVED" &&
      approval.fulfillmentTask.managerDecision === "CLOSED")));
}
