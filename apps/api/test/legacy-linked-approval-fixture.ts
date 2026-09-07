import { randomUUID } from "node:crypto";
import { createLinkedApprovalSchema, type AuthPrincipal, type LinkedApprovalDto, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import type { AuditService } from "../src/audit/audit.service";
import type { AdminTaskResponsibleDivisionRepository } from "../src/work-requests/admin-task-responsible-division.repository";
import type { WorkRequestsRepository } from "../src/work-requests/work-requests.repository";

// Explicit historical fixture: old routing can no longer be created through the new endpoint.
// Uses the real repository/transaction and deliberately omits the workflow marker.
export async function seedLegacyLinkedApproval(repository: WorkRequestsRepository, catalog: AdminTaskResponsibleDivisionRepository,
  audit: AuditService, task: TaskDto, actor: AuthPrincipal, rawInput: unknown): Promise<LinkedApprovalDto> {
  const input = createLinkedApprovalSchema.parse(rawInput);
  return repository.withTaskForUpdate(task.id, async (_task, tx) => {
    const division = async (id: string | null) => {
      const value = id ? await catalog.findDivisionById(id, tx) : undefined;
      return value ? { id: value.id, code: value.code, name: value.name } : null;
    };
    const now = new Date().toISOString();
    const request: WorkRequestDto = { id: randomUUID(), code: await repository.nextRequestCode(tx),
      kind: "APPROVAL_REQUEST", status: "SUBMITTED", title: input.title, description: input.description,
      requestedDecision: input.requestedDecision, reporterId: actor.userId, locationId: task.locationId, createdAt: now, updatedAt: now };
    const dto: LinkedApprovalDto = { id: request.id, code: request.code, sourceTaskId: task.id, locationId: task.locationId,
      title: input.title, description: input.description, requestedDecision: input.requestedDecision,
      approvalAuthorityType: input.approvalAuthorityType, approvalDivision: await division(input.approvalDivisionId),
      fulfillmentDivision: await division(input.fulfillmentDivisionId), blocksCompletion: input.blocksCompletion,
      status: "SUBMITTED", createdAt: now, reporter: { id: actor.userId, displayName: actor.displayName },
      decidedById: null, decidedAt: null, decisionReason: null, supersedesApprovalId: null, fulfillmentTask: null };
    return repository.insertLinkedApproval(request, dto, input, randomUUID(), transaction => audit.record({
      action: "task.approval_requested", actorId: actor.userId, resourceId: task.id, resourceType: "task",
      metadata: { taskId: task.id, approvalRequestId: request.id, blocksCompletion: input.blocksCompletion },
    }, transaction), tx, [{ id: randomUUID(), aggregateId: request.id, occurredAt: now,
      type: "request.created", payload: { kind: "APPROVAL_REQUEST", locationId: task.locationId } }]);
  }, false);
}
