import { randomUUID } from "node:crypto";
import {
  createLinkedApprovalSchema,
  linkedApprovalDecisionSchema,
  type AuthPrincipal,
  type LinkedApprovalDto,
  type TaskDto,
  type WorkRequestDto,
} from "@barrels/contracts";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { isUUID } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import type { DatabaseTransaction } from "../database/database.service";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { linkedApprovalConflict } from "./linked-approvals.policy";
import { WorkRequestsRepository } from "./work-requests.repository";

@Injectable()
export class LinkedApprovalsService {
  constructor(
    private readonly repository: WorkRequestsRepository,
    private readonly catalog: AdminTaskResponsibleDivisionRepository,
    private readonly scopes: TaskManagementScopeAuthorization,
    private readonly audit: AuditService,
    @Optional() private readonly eligibility?: AssignmentEligibilityRepository,
    @Optional() private readonly identity?: IdentityService,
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

  async options(taskId: string, principal: AuthPrincipal) {
    this.assertId(taskId);
    return this.repository.withTaskForUpdate(taskId, async (task, transaction) => {
      await this.assertAccess(task, principal, transaction);
      if (!task) throw new NotFoundException();
      if (!["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status)) {
        throw linkedApprovalConflict("linked_approval_parent_terminal");
      }
      if (await this.repository.isFulfillmentTask(taskId, transaction)) {
        throw linkedApprovalConflict("linked_approval_recursive_parent");
      }
      if (!(await this.catalog.findLocationById(task.locationId, transaction))?.active) {
        throw linkedApprovalConflict("linked_approval_location_inactive");
      }
      return (await this.catalog.listSelectableDivisions(task.locationId, transaction))
        .sort((a, b) => a.name.localeCompare(b.name, "ro") || a.divisionId.localeCompare(b.divisionId));
    }, false);
  }

  async decide(taskId: string, approvalId: string, rawInput: unknown, principal: AuthPrincipal): Promise<LinkedApprovalDto> {
    this.assertId(taskId);
    this.assertId(approvalId);
    const parsed = linkedApprovalDecisionSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException({ error: "validation_failed", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    return this.repository.withTaskForUpdate(taskId, async (task, transaction) => {
      if (!task || !principal.locationIds.includes(task.locationId)) throw new NotFoundException();
      const approval = await this.repository.lockLinkedApproval(taskId, approvalId, transaction);
      if (!approval || approval.locationId !== task.locationId) throw new NotFoundException();
      const forbidden = () => new ForbiddenException({ error: "linked_approval_decision_forbidden" });
      const exactScope = async (divisionId: string) => {
        if (!principal.roles.includes("DIVISION_MANAGER") || !transaction) throw forbidden();
        await this.scopes.assertExactScope(principal.userId, approval.locationId, divisionId, transaction);
      };
      // Authority comes exclusively from the approval, never the parent Task Division.
      if (approval.approvalAuthorityType === "EXECUTIVE") {
        if (!principal.roles.includes("EXECUTIVE_MANAGER")) throw forbidden();
        if (transaction) {
          const actor = await transaction.query(`SELECT id FROM users WHERE id=$1 AND active=true
            AND roles @> '["EXECUTIVE_MANAGER"]'::jsonb AND location_ids @> $2::jsonb`,
          [principal.userId, JSON.stringify([approval.locationId])]);
          if (!actor.rows.length) throw forbidden();
        }
      } else if (approval.approvalAuthorityType === "DIVISION" && approval.approvalDivision) {
        await exactScope(approval.approvalDivision.id);
      } else throw forbidden();
      if (!["SUBMITTED", "IN_REVIEW"].includes(approval.status) || approval.fulfillmentTask) {
        throw linkedApprovalConflict("linked_approval_already_decided");
      }
      const location = await this.catalog.findLocationById(approval.locationId, transaction);
      if (!location?.active) throw linkedApprovalConflict("linked_approval_location_inactive");
      let fulfillment: TaskDto | undefined;
      const now = new Date().toISOString();
      if (input.decision === "APPROVE" && approval.fulfillmentDivision) {
        const divisionId = approval.fulfillmentDivision.id;
        if (!input.fulfillmentAssigneeId || !input.fulfillmentDueAt || Date.parse(input.fulfillmentDueAt) <= Date.now()) {
          throw new BadRequestException({ error: "linked_approval_fulfillment_required", message: "Alege un executant și un termen valid în viitor." });
        }
        if (approval.approvalAuthorityType === "DIVISION") await exactScope(divisionId);
        const division = await this.catalog.findDivisionById(divisionId, transaction);
        const mapping = await this.catalog.findMapping(approval.locationId, divisionId, transaction);
        if (!division?.active || !mapping?.active) throw linkedApprovalConflict("linked_approval_division_unavailable");
        if (!this.eligibility || !(await this.eligibility.hasActiveMembership(input.fulfillmentAssigneeId, approval.locationId, divisionId, transaction))) {
          throw linkedApprovalConflict("assignee_not_eligible_for_division");
        }
        const assignee = transaction
          ? (await transaction.query<{id:string;display_name:string}>("SELECT id,display_name FROM users WHERE id=$1", [input.fulfillmentAssigneeId])).rows[0]
          : await this.memoryAssignee(input.fulfillmentAssigneeId, approval.locationId);
        if (!assignee) throw linkedApprovalConflict("assignee_not_eligible_for_division");
        fulfillment = {
          id: randomUUID(), code: await this.repository.nextTaskCode(transaction),
          sourceRequestId: approval.id, sourceRequestCode: approval.code,
          locationId: approval.locationId, responsibleDivisionId: divisionId,
          assigneeId: assignee.id, assigneeName: assignee.display_name,
          title: `Executare aprobare: ${approval.title}`.slice(0, 160), description: approval.description,
          dueAt: new Date(input.fulfillmentDueAt).toISOString(), blockedReviewAt: null,
          status: "ASSIGNED", createdAt: now, updatedAt: now,
        };
      } else if (input.fulfillmentAssigneeId !== undefined || input.fulfillmentDueAt !== undefined) {
        throw new BadRequestException({ error: "linked_approval_fulfillment_not_allowed" });
      }
      const decided: LinkedApprovalDto = { ...approval, status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED",
        decidedById: principal.userId, decidedAt: now, decisionReason: input.decisionReason ?? null,
        fulfillmentTask: fulfillment ? { id: fulfillment.id, code: fulfillment.code, status: fulfillment.status, managerDecision: null } : null };
      const metadata = { taskId, approvalRequestId: approvalId, authorityType: approval.approvalAuthorityType,
        fulfillmentDivisionId: approval.fulfillmentDivision?.id ?? null, fulfillmentTaskId: fulfillment?.id ?? null };
      return this.repository.commitLinkedDecision(decided, fulfillment, tx => this.audit.recordMany([
        { action: input.decision === "APPROVE" ? "task.approval_approved" : "task.approval_rejected",
          actorId: principal.userId, resourceId: taskId, resourceType: "task", metadata },
        ...(fulfillment ? [{ action: "task.assigned", actorId: principal.userId, resourceId: fulfillment.id,
          resourceType: "task", metadata: { ...metadata, assigneeId: fulfillment.assigneeId } }] : []),
      ], tx), transaction);
      // No decision notification/broad manager routing. Delivery is deferred to Phase D.
    }, false);
  }

  private async memoryAssignee(userId: string, locationId: string) {
    if (!this.identity || !(await this.identity.isAssignableToLocation(userId, locationId))) return undefined;
    const user = await this.identity.findDirectoryUser(userId);
    return user ? { id: user.id, display_name: user.displayName } : undefined;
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
