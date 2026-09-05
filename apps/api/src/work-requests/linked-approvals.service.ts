import { randomUUID } from "node:crypto";
import {
  createLinkedApprovalSchema,
  type AuthPrincipal,
  type LinkedApprovalDto,
  type TaskDto,
  type WorkRequestDto,
} from "@barrels/contracts";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { isUUID } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import type { DatabaseTransaction } from "../database/database.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { linkedApprovalConflict } from "./linked-approvals.policy";
import { WorkRequestsRepository } from "./work-requests.repository";

@Injectable()
export class LinkedApprovalsService {
  constructor(
    private readonly repository: WorkRequestsRepository,
    private readonly catalog: AdminTaskResponsibleDivisionRepository,
    private readonly scopes: TaskManagementScopeAuthorization,
    private readonly audit: AuditService,
  ) {}

  async create(
    taskId: string,
    rawInput: unknown,
    key: string | undefined,
    principal: AuthPrincipal,
  ): Promise<LinkedApprovalDto> {
    this.assertId(taskId);
    if (!key?.trim() || key.length > 200) {
      throw new BadRequestException({ error: "idempotency_key_invalid" });
    }
    const parsed = createLinkedApprovalSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({ error: "validation_failed", fields: parsed.error.flatten().fieldErrors });
    }
    const input = parsed.data;
    return this.repository.withTaskForUpdate(taskId, async (task, transaction) => {
      await this.assertAccess(task, principal, transaction);
      if (!task) throw new NotFoundException();
      const retry = await this.repository.linkedApprovalRetry(principal.userId, key, taskId, input, transaction);
      if (retry) return retry;
      if (!["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status)) {
        throw linkedApprovalConflict("linked_approval_parent_terminal");
      }
      if (await this.repository.isFulfillmentTask(taskId, transaction)) {
        throw linkedApprovalConflict("linked_approval_recursive_parent");
      }
      const location = await this.catalog.findLocationById(task.locationId, transaction);
      if (!location?.active) throw linkedApprovalConflict("linked_approval_location_inactive");
      const validateDivision = async (id: string | null) => {
        if (!id) return null;
        const division = await this.catalog.findDivisionById(id, transaction);
        const mapping = await this.catalog.findMapping(task.locationId, id, transaction);
        if (!division?.active || !mapping?.active) {
          throw linkedApprovalConflict("linked_approval_division_unavailable");
        }
        return { id: division.id, code: division.code, name: division.name };
      };
      const approvalDivision = await validateDivision(input.approvalDivisionId);
      const fulfillmentDivision = await validateDivision(input.fulfillmentDivisionId);
      const now = new Date().toISOString();
      const request: WorkRequestDto = {
        id: randomUUID(), code: await this.repository.nextRequestCode(transaction),
        reporterId: principal.userId, locationId: task.locationId, kind: "APPROVAL_REQUEST", status: "SUBMITTED",
        title: input.title, description: input.description, requestedDecision: input.requestedDecision,
        createdAt: now, updatedAt: now,
      };
      const dto: LinkedApprovalDto = {
        id: request.id, code: request.code, sourceTaskId: taskId, locationId: task.locationId,
        title: input.title, description: input.description, requestedDecision: input.requestedDecision, status: "SUBMITTED",
        approvalAuthorityType: input.approvalAuthorityType, approvalDivision, fulfillmentDivision,
        blocksCompletion: input.blocksCompletion, createdAt: now,
        reporter: { id: principal.userId, displayName: principal.displayName },
        decidedById: null, decidedAt: null, decisionReason: null, supersedesApprovalId: null, fulfillmentTask: null,
      };
      return this.repository.insertLinkedApproval(request, dto, input, key, tx => this.audit.record({
        action: "task.approval_requested", actorId: principal.userId, resourceId: taskId, resourceType: "task",
        metadata: {
          taskId, approvalRequestId: request.id, approvalAuthorityType: input.approvalAuthorityType,
          approvalDivisionId: input.approvalDivisionId, fulfillmentDivisionId: input.fulfillmentDivisionId,
          blocksCompletion: input.blocksCompletion,
        },
      }, tx), transaction);
    }, false);
  }

  async list(taskId: string, principal: AuthPrincipal): Promise<LinkedApprovalDto[]> {
    this.assertId(taskId);
    return this.repository.withTaskForUpdate(taskId, async (task, transaction) => {
      await this.assertAccess(task, principal, transaction);
      return this.repository.listLinkedApprovals(taskId, transaction);
    }, false);
  }

  private assertId(id: string): void {
    if (!isUUID(id)) throw new BadRequestException({ error: "task_id_invalid" });
  }

  private async assertAccess(
    task: TaskDto | undefined,
    principal: AuthPrincipal,
    transaction?: DatabaseTransaction,
  ): Promise<void> {
    if (!task || !principal.locationIds.includes(task.locationId)) throw new NotFoundException("Taskul nu a fost găsit.");
    if (task.assigneeId === principal.userId) return;
    if (!principal.roles.includes("EXECUTIVE_MANAGER") && !principal.roles.includes("DIVISION_MANAGER")) {
      throw new ForbiddenException({ error: "linked_approval_forbidden" });
    }
    await this.scopes.assertCanWrite(principal, task, transaction);
  }
}
