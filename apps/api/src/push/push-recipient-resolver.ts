import { Injectable } from "@nestjs/common";
import { canReceiveApprovalReviewAlert } from "./approval-push-policy";
import { AuthorizationService } from "../authorization/authorization.service";
import { PushDeliveryRepository } from "./push-delivery.repository";
import type {
  LifecycleOutboxEvent,
  PushRecipient,
  StoredRequestSnapshot,
  StoredTaskSnapshot,
} from "./push-delivery.types";

const assignmentManagerRoles = new Set(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

@Injectable()
export class PushRecipientResolver {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: PushDeliveryRepository,
  ) {}

  async resolve(source: LifecycleOutboxEvent, snapshot: StoredTaskSnapshot): Promise<string[]> {
    const candidates = await this.resolveTaskCandidates(source, snapshot);
    const readable: string[] = [];
    for (const userId of candidates) {
      if (await this.repository.canReadTask(userId, snapshot.task.id)) readable.push(userId);
    }
    return readable;
  }

  private async resolveTaskCandidates(source: LifecycleOutboxEvent, snapshot: StoredTaskSnapshot): Promise<string[]> {
    if (
      source.type === "task.assigned" ||
      source.type === "task.reassigned" ||
      source.type === "task.blocked_clarification" ||
      source.type === "task.resume_plan_confirmed" ||
      source.type === "task.deadline_updated" ||
      source.type === "task.deadline_overdue" ||
      source.type === "task.blockage_review_scheduled" ||
      source.type === "task.reopened" ||
      source.type === "task.closed" ||
      source.type === "task.admin_closed"
    ) {
      const assigneeId = stringValue(
        source.type === "task.reassigned"
          ? source.payload.newAssigneeId
          : source.payload.assigneeId,
      );
      return assigneeId ? [assigneeId] : [];
    }

    const managers = await this.repository.listActiveUsersForLocation(snapshot.task.locationId);
    if (source.type === "task.resume") {
      return managers
        .filter((manager) => {
          if (!manager.active) return false;
          return this.authorization.canReceiveTaskNotifications(
            {
              displayName: "Push recipient",
              locationIds: manager.locationIds,
              roles: manager.roles,
              userId: manager.id,
            },
            snapshot.task.locationId,
          );
        })
        .map((manager) => manager.id);
    }
    if (source.type === "task.block" || source.type === "task.blockage_review_due") {
      return managers
        .filter(
          (manager) =>
            manager.active &&
            manager.locationIds.includes(snapshot.task.locationId) &&
            manager.roles.some((role) => assignmentManagerRoles.has(role)),
        )
        .map((manager) => manager.id);
    }

    return managers
      .filter((manager) => this.canVerifyResolution(manager, snapshot))
      .map((manager) => manager.id);
  }

  async resolveRequest(
    source: LifecycleOutboxEvent,
    snapshot: StoredRequestSnapshot,
  ): Promise<string[]> {
    const { request } = snapshot;
    if (source.type === "request.redirected" || source.type === "request.triage_created") {
      return this.repository.listProblemTriageRecipients(request.id, source.type === "request.redirected");
    }
    if (source.type === "request.review_decided" || source.type === "request.fulfillment_completed") {
      const reporter = await this.repository.findActiveUser(request.reporterId);
      if (!reporter?.active || reporter.id !== request.reporterId) return [];
      const canRead = request.sourceTaskId
        ? reporter.locationIds.includes(request.locationId)
        : await this.repository.canAccessIndependentRequest(request.id, reporter.id, true);
      return canRead ? [reporter.id] : [];
    }
    const candidates = await this.repository.listActiveUsersForLocation(request.locationId);
    const approvalReview = source.type === "request.created" && request.kind === "APPROVAL_REQUEST";
    if (request.sourceTaskId) {
      const eligible: string[] = [];
      for (const candidate of candidates) {
        if (candidate.active && (!approvalReview || canReceiveApprovalReviewAlert(request.reporterId, candidate.id)) &&
          await this.repository.canDecideLinked(request.id, candidate.id)) eligible.push(candidate.id);
      }
      return eligible;
    }
    const eligible: string[] = [];
    for (const candidate of candidates) {
      if (candidate.active && (!approvalReview || canReceiveApprovalReviewAlert(request.reporterId, candidate.id)) &&
        await this.repository.canAccessIndependentRequest(request.id, candidate.id)) {
        eligible.push(candidate.id);
      }
    }
    return eligible;
  }

  private canVerifyResolution(manager: PushRecipient, snapshot: StoredTaskSnapshot): boolean {
    if (!manager.active) return false;
    const principal = {
      displayName: "Push recipient",
      locationIds: manager.locationIds,
      roles: manager.roles,
      userId: manager.id,
    };
    if (!this.authorization.canReceiveTaskNotifications(principal, snapshot.task.locationId)) {
      return false;
    }
    if (manager.id !== snapshot.task.assigneeId) return true;
    return manager.roles.includes("EXECUTIVE_MANAGER");
  }
}
