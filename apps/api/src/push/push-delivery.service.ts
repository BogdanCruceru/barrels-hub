import { randomUUID } from "node:crypto";
import { awaitsProblemTriage } from "../authorization/independent-request.policy";
import { canReceiveApprovalReviewAlert } from "./approval-push-policy";
import type { ReleaseState } from "../release/release-state";
import { drainBounded } from "../attachments/attachment-worker.utils";
import {
  type PushPayload,
  type RequestPushNotificationType,
  requestPushNotificationTypes,
  type TaskPushNotificationType,
  taskPushNotificationTypes,
  type WorkRequestDto,
} from "@barrels/contracts";
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { AuthorizationService } from "../authorization/authorization.service";
import { PushDeliveryConfig } from "./push-delivery.config";
import { PushDeliveryRepository } from "./push-delivery.repository";
import {
  type ClaimedPushDelivery,
  type DerivedPushEventPayload,
  type DerivedPushEventType,
  type LifecycleOutboxEvent,
  personalTaskPushEventTypes,
  taskPushNotificationUrl,
  PUSH_RANDOM,
  PUSH_SENDER,
  type PushDeliveryContext,
  type PushExpectedState,
  type PushProviderError,
  type PushSender,
} from "./push-delivery.types";
import { PushRecipientResolver } from "./push-recipient-resolver";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const taskSourceMapping: Partial<
  Record<
    LifecycleOutboxEvent["type"],
    { derivedType: DerivedPushEventType; notificationType: TaskPushNotificationType }
  >
> = {
  "task.admin_closed": {
    derivedType: "push.task.admin_closed",
    notificationType: "TASK_ADMIN_CLOSED",
  },
  "task.assigned": {
    derivedType: "push.task.assigned",
    notificationType: "TASK_ASSIGNED",
  },
  "task.block": {
    derivedType: "push.task.blocked",
    notificationType: "TASK_BLOCKED",
  },
  "task.blockage_review_scheduled": {
    derivedType: "push.task.blockage_review_scheduled",
    notificationType: "TASK_BLOCKAGE_REVIEW_SCHEDULED",
  },
  "task.blockage_review_due": {
    derivedType: "push.task.blockage_review_due",
    notificationType: "TASK_BLOCKAGE_REVIEW_DUE",
  },
  "task.resume": {
    derivedType: "push.task.resumed",
    notificationType: "TASK_RESUMED",
  },
  "task.closed": {
    derivedType: "push.task.closed",
    notificationType: "TASK_CLOSED",
  },
  "task.deadline_overdue": {
    derivedType: "push.task.deadline_overdue",
    notificationType: "TASK_DEADLINE_OVERDUE",
  },
  "task.deadline_updated": {
    derivedType: "push.task.deadline_updated",
    notificationType: "TASK_DEADLINE_UPDATED",
  },
  "task.reassigned": {
    derivedType: "push.task.reassigned",
    notificationType: "TASK_REASSIGNED",
  },
  "task.blocked_clarification": {
    derivedType: "push.task.blocked_clarification",
    notificationType: "TASK_BLOCKED_CLARIFICATION",
  },
  "task.resume_plan_confirmed": {
    derivedType: "push.task.resume_plan_confirmed",
    notificationType: "TASK_RESUME_PLAN_CONFIRMED",
  },
  "task.reopened": {
    derivedType: "push.task.reopened",
    notificationType: "TASK_REOPENED",
  },
  "task.resolve": {
    derivedType: "push.task.resolved",
    notificationType: "TASK_RESOLVED",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function requiredString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function canonicalIso(value: unknown): string | null {
  const string = requiredString(value);
  if (!string) return null;
  const timestamp = Date.parse(string);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function requestNotificationUrl(requestId: string): string {
  return `/inbox?requestId=${requestId}`;
}

function expectedState(source: LifecycleOutboxEvent): PushExpectedState | null {
  switch (source.type) {
    case "request.fulfillment_completed":
      return { kind: "REQUEST_DECISION", decision: "FULFILLED", requestKind: "APPROVAL_REQUEST" };
    case "task.assigned":
      return assignmentExpected(source.payload.assigneeId, source.payload.taskUpdatedAt);
    case "task.reassigned":
      return assignmentExpected(source.payload.newAssigneeId, source.payload.taskUpdatedAt);
    case "task.blocked_clarification": {
      const assigneeId = requiredString(source.payload.assigneeId);
      const taskUpdatedAt = canonicalIso(source.payload.taskUpdatedAt);
      return assigneeId && taskUpdatedAt
        ? { assigneeId, kind: "BLOCKED_CLARIFICATION", taskUpdatedAt }
        : null;
    }
    case "task.resume_plan_confirmed": {
      const assigneeId = requiredString(source.payload.assigneeId);
      const dueAt = canonicalIso(source.payload.dueAt);
      const taskUpdatedAt = canonicalIso(source.payload.taskUpdatedAt);
      return assigneeId && dueAt && taskUpdatedAt
        ? { assigneeId, dueAt, kind: "RESUME_PLAN_CONFIRMED", taskUpdatedAt }
        : null;
    }
    case "task.deadline_updated": {
      const assigneeId = requiredString(source.payload.assigneeId);
      const dueAt = canonicalIso(source.payload.dueAt);
      const taskUpdatedAt = canonicalIso(source.payload.taskUpdatedAt);
      return assigneeId && dueAt && taskUpdatedAt
        ? { assigneeId, dueAt, kind: "DEADLINE_UPDATED", taskUpdatedAt }
        : null;
    }
    case "task.deadline_overdue": {
      const assigneeId = requiredString(source.payload.assigneeId);
      const dueAt = canonicalIso(source.payload.dueAt);
      return assigneeId && dueAt ? { assigneeId, dueAt, kind: "DEADLINE" } : null;
    }
    case "task.block": {
      const blockedAt = canonicalIso(source.payload.blockedAt);
      return blockedAt ? { blockedAt, kind: "BLOCKED" } : null;
    }
    case "task.blockage_review_scheduled": {
      const assigneeId = requiredString(source.payload.assigneeId);
      const blockedAt = canonicalIso(source.payload.blockedAt);
      const blockedReviewAt = canonicalIso(source.payload.blockedReviewAt);
      return assigneeId && blockedAt && blockedReviewAt
        ? { assigneeId, blockedAt, blockedReviewAt, kind: "BLOCKAGE_REVIEW_SCHEDULED" }
        : null;
    }
    case "task.blockage_review_due": {
      const blockedAt = canonicalIso(source.payload.blockedAt);
      const blockedReviewAt = canonicalIso(source.payload.blockedReviewAt);
      return blockedAt && blockedReviewAt
        ? { blockedAt, blockedReviewAt, kind: "BLOCKAGE_REVIEW_DUE" }
        : null;
    }
    case "task.resume": {
      const dueAt = canonicalIso(source.payload.dueAt);
      const taskUpdatedAt = canonicalIso(source.payload.taskUpdatedAt);
      return dueAt && taskUpdatedAt ? { dueAt, kind: "RESUMED", taskUpdatedAt } : null;
    }
    case "task.resolve": {
      const resolvedAt = canonicalIso(source.payload.resolvedAt);
      return resolvedAt ? { kind: "RESOLVED", resolvedAt } : null;
    }
    case "task.reopened": {
      const reopenedAt = canonicalIso(source.payload.reopenedAt);
      return reopenedAt ? { kind: "REOPENED", reopenedAt } : null;
    }
    case "task.closed": {
      const verifiedAt = canonicalIso(source.payload.verifiedAt);
      return verifiedAt ? { kind: "CLOSED", verifiedAt } : null;
    }
    case "task.admin_closed": {
      const closedAt = canonicalIso(source.payload.closedAt);
      return closedAt ? { closedAt, kind: "ADMIN_CLOSED" } : null;
    }
    case "request.created": {
      const locationId = requiredString(source.payload.locationId);
      const requestKind = source.payload.kind;
      if (!locationId || !uuidPattern.test(locationId)) return null;
      if (requestKind === "PROBLEM_REPORT") {
        return { kind: "PROBLEM_ATTENTION", locationId, requestKind };
      }
      return requestKind === "APPROVAL_REQUEST" || requestKind === "SUGGESTION"
        ? { kind: "REQUEST_REVIEW", locationId, requestKind }
        : null;
    }
    case "request.triage_created":
    case "request.redirected": {
      const { locationId, triageDivisionId, triageRevision } = source.payload;
      if (![locationId, triageDivisionId, triageRevision].every(value =>
        typeof value === "string" && uuidPattern.test(value))) return null;
      return { kind: "ROUTED_PROBLEM_ATTENTION", requestKind: "PROBLEM_REPORT", locationId: locationId as string,
        triageDivisionId: triageDivisionId as string, triageRevision: triageRevision as string,
        redirected: source.type === "request.redirected" };
    }
    case "request.review_decided": {
      if (source.payload.reporterNotificationVersion !== 1) return null;
      const requestKind = source.payload.kind;
      const decision = source.payload.decision;
      if (requestKind === "APPROVAL_REQUEST") {
        return decision === "APPROVED" || decision === "REJECTED"
          ? { decision, kind: "REQUEST_DECISION", requestKind }
          : null;
      }
      if (requestKind === "SUGGESTION") {
        return decision === "ACCEPTED" || decision === "REJECTED"
          ? { decision, kind: "REQUEST_DECISION", requestKind }
          : null;
      }
      return null;
    }
  }
}

function requestMatchesExpectedState(
  request: WorkRequestDto,
  expected: PushExpectedState,
): boolean {
  if (
    expected.kind !== "REQUEST_REVIEW" &&
    expected.kind !== "PROBLEM_ATTENTION" &&
    expected.kind !== "ROUTED_PROBLEM_ATTENTION" &&
    expected.kind !== "REQUEST_DECISION"
  ) {
    return false;
  }
  if (expected.kind !== "REQUEST_DECISION" && request.locationId !== expected.locationId) {
    return false;
  }
  if (expected.kind === "REQUEST_REVIEW") {
    return request.kind === expected.requestKind && request.status === "SUBMITTED";
  }
  if (expected.kind === "PROBLEM_ATTENTION") {
    return awaitsProblemTriage(request) && !request.triageRevision && !request.triageDivisionId;
  }
  if (expected.kind === "ROUTED_PROBLEM_ATTENTION") {
    return awaitsProblemTriage(request) && request.triageRevision === expected.triageRevision &&
      request.triageDivisionId === expected.triageDivisionId;
  }
  if (expected.kind === "REQUEST_DECISION") {
    if (expected.decision === "FULFILLED") return Boolean(request.sourceTaskId && request.kind === "APPROVAL_REQUEST" &&
      request.status === "APPROVED" && request.fulfillmentCompletedAt);
    return request.kind === expected.requestKind && request.status === expected.decision;
  }
  return false;
}

function assignmentExpected(
  assigneeValue: unknown,
  updatedAtValue: unknown,
): PushExpectedState | null {
  const assigneeId = requiredString(assigneeValue);
  const taskUpdatedAt = canonicalIso(updatedAtValue);
  return assigneeId && taskUpdatedAt ? { assigneeId, kind: "ASSIGNMENT", taskUpdatedAt } : null;
}

export function derivePushPayload(
  source: LifecycleOutboxEvent,
  recipientUserId: string,
): { eventType: DerivedPushEventType; payload: DerivedPushEventPayload } | null {
  const expected = expectedState(source);
  if (
    !uuidPattern.test(source.id) ||
    !uuidPattern.test(source.aggregateId) ||
    !uuidPattern.test(recipientUserId) ||
    !expected
  ) {
    return null;
  }

  if (
    expected.kind === "REQUEST_REVIEW" ||
    expected.kind === "PROBLEM_ATTENTION" ||
    expected.kind === "ROUTED_PROBLEM_ATTENTION" ||
    expected.kind === "REQUEST_DECISION"
  ) {
    if (expected.kind === "REQUEST_DECISION") {
      if (expected.decision === "FULFILLED") return {
        eventType: "push.request.fulfillment_completed",
        payload: { expected, recipientUserId, requestId: source.aggregateId, sourceEventId: source.id,
          type: "APPROVAL_FULFILLMENT_COMPLETED", url: requestNotificationUrl(source.aggregateId), v: 1 },
      };
      const approved = expected.decision === "APPROVED" || expected.decision === "ACCEPTED";
      const approval = expected.requestKind === "APPROVAL_REQUEST";
      return {
        eventType: approval
          ? approved
            ? "push.request.approval_approved"
            : "push.request.approval_rejected"
          : approved
            ? "push.request.suggestion_accepted"
            : "push.request.suggestion_rejected",
        payload: {
          expected,
          recipientUserId,
          requestId: source.aggregateId,
          sourceEventId: source.id,
          type: approval
            ? approved
              ? "APPROVAL_REQUEST_APPROVED"
              : "APPROVAL_REQUEST_REJECTED"
            : approved
              ? "SUGGESTION_ACCEPTED"
              : "SUGGESTION_REJECTED",
          url: requestNotificationUrl(source.aggregateId),
          v: 1,
        },
      };
    }
    const notificationType: RequestPushNotificationType =
      expected.kind === "ROUTED_PROBLEM_ATTENTION" && expected.redirected
        ? "PROBLEM_REPORT_REDIRECTED"
        : expected.requestKind === "PROBLEM_REPORT" ? "PROBLEM_REPORT_SUBMITTED"
        : expected.requestKind === "APPROVAL_REQUEST"
          ? "APPROVAL_REQUEST_SUBMITTED"
          : "SUGGESTION_SUBMITTED";
    return {
      eventType:
        expected.kind === "ROUTED_PROBLEM_ATTENTION"
          ? expected.redirected ? "push.request.problem_redirected" : "push.request.problem_triage_submitted"
          : expected.kind === "PROBLEM_ATTENTION" ? "push.request.problem_submitted"
          : expected.requestKind === "APPROVAL_REQUEST"
            ? "push.request.approval_submitted"
            : "push.request.suggestion_submitted",
      payload: {
        expected,
        recipientUserId,
        requestId: source.aggregateId,
        sourceEventId: source.id,
        type: notificationType,
        url: requestNotificationUrl(source.aggregateId),
        v: 1,
      },
    };
  }

  const mapping = taskSourceMapping[source.type];
  if (!mapping) return null;
  return {
    eventType: mapping.derivedType,
    payload: {
      expected,
      recipientUserId,
      sourceEventId: source.id,
      taskId: source.aggregateId,
      type: mapping.notificationType,
      url: taskPushNotificationUrl(mapping.notificationType, source.aggregateId),
      v: 1,
    },
  };
}

function validExpected(value: unknown): value is PushExpectedState {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "COMMUNICATION":
      return Object.keys(value).sort().join(",")==="firstSeq,kind,until" && Number.isSafeInteger(value.firstSeq) && Number(value.firstSeq)>0 && typeof value.until==="string" && Number.isFinite(Date.parse(value.until));
    case "TASK_NOTICE":
      return Object.keys(value).sort().join(",") === "expiresAt,kind" &&
        Boolean(canonicalIso(value.expiresAt));
    case "JUSTIFICATION_PENDING":
      return Object.keys(value).sort().join(",") === "assigneeId,assignmentCycleId,justificationRequestId,kind" &&
        uuidPattern.test(requiredString(value.assigneeId) ?? "") &&
        uuidPattern.test(requiredString(value.assignmentCycleId) ?? "") &&
        uuidPattern.test(requiredString(value.justificationRequestId) ?? "");
    case "ASSIGNMENT_CYCLE":
      return uuidPattern.test(requiredString(value.assigneeId) ?? "") &&
        uuidPattern.test(requiredString(value.assignmentCycleId) ?? "") && typeof value.reminder === "boolean";
    case "ASSIGNMENT":
      return Boolean(requiredString(value.assigneeId) && canonicalIso(value.taskUpdatedAt));
    case "BLOCKED_CLARIFICATION":
      return Boolean(requiredString(value.assigneeId) && canonicalIso(value.taskUpdatedAt));
    case "DEADLINE":
      return Boolean(requiredString(value.assigneeId) && canonicalIso(value.dueAt));
    case "DEADLINE_UPDATED":
      return Boolean(
        requiredString(value.assigneeId) &&
          canonicalIso(value.dueAt) &&
          canonicalIso(value.taskUpdatedAt),
      );
    case "RESUME_PLAN_CONFIRMED":
      return Boolean(
        requiredString(value.assigneeId) &&
          canonicalIso(value.dueAt) &&
          canonicalIso(value.taskUpdatedAt),
      );
    case "BLOCKED":
      return Boolean(canonicalIso(value.blockedAt));
    case "BLOCKAGE_REVIEW_SCHEDULED":
      return Boolean(
        requiredString(value.assigneeId) &&
          canonicalIso(value.blockedAt) &&
          canonicalIso(value.blockedReviewAt),
      );
    case "BLOCKAGE_REVIEW_DUE":
      return Boolean(canonicalIso(value.blockedAt) && canonicalIso(value.blockedReviewAt));
    case "RESUMED":
      return Boolean(canonicalIso(value.dueAt) && canonicalIso(value.taskUpdatedAt));
    case "RESOLVED":
      return Boolean(canonicalIso(value.resolvedAt));
    case "REOPENED":
      return Boolean(canonicalIso(value.reopenedAt));
    case "CLOSED":
      return Boolean(canonicalIso(value.verifiedAt));
    case "ADMIN_CLOSED":
      return Boolean(canonicalIso(value.closedAt));
    case "REQUEST_REVIEW":
      return Boolean(
        uuidPattern.test(requiredString(value.locationId) ?? "") &&
          (value.requestKind === "APPROVAL_REQUEST" || value.requestKind === "SUGGESTION"),
      );
    case "PROBLEM_ATTENTION":
      return Boolean(
        uuidPattern.test(requiredString(value.locationId) ?? "") &&
          value.requestKind === "PROBLEM_REPORT",
      );
    case "ROUTED_PROBLEM_ATTENTION":
      return Boolean(
        uuidPattern.test(requiredString(value.locationId) ?? "") && value.requestKind === "PROBLEM_REPORT" &&
            uuidPattern.test(requiredString(value.triageRevision) ?? "") &&
            uuidPattern.test(requiredString(value.triageDivisionId) ?? "") &&
            typeof value.redirected === "boolean",
      );
    case "REQUEST_DECISION":
      return Boolean(
        value.requestKind === "APPROVAL_REQUEST"
          ? value.decision === "APPROVED" || value.decision === "REJECTED" || value.decision === "FULFILLED"
          : value.requestKind === "SUGGESTION" &&
              (value.decision === "ACCEPTED" || value.decision === "REJECTED"),
      );
    default:
      return false;
  }
}

export function parseDerivedPushPayload(value: unknown): DerivedPushEventPayload | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value).sort().join(",");
  if (
    value.v !== 1 ||
    typeof value.type !== "string" ||
    !uuidPattern.test(requiredString(value.sourceEventId) ?? "") ||
    !uuidPattern.test(requiredString(value.recipientUserId) ?? "") ||
    !validExpected(value.expected)
  ) {
    return null;
  }

  if(value.expected.kind==="COMMUNICATION") {
    return keys==="conversationId,expected,recipientUserId,sourceEventId,type,url,v" && value.type==="COMMUNICATION_MESSAGE" &&
      typeof value.conversationId==="string" && uuidPattern.test(value.conversationId) && value.url==="/communications/"+value.conversationId ? value as unknown as DerivedPushEventPayload : null;
  }
  if (keys === "expected,recipientUserId,requestId,sourceEventId,type,url,v") {
    if (
      !requestPushNotificationTypes.includes(value.type as RequestPushNotificationType) ||
      !uuidPattern.test(requiredString(value.requestId) ?? "") ||
      (value.expected.kind !== "REQUEST_REVIEW" &&
        value.expected.kind !== "PROBLEM_ATTENTION" &&
        value.expected.kind !== "ROUTED_PROBLEM_ATTENTION" &&
        value.expected.kind !== "REQUEST_DECISION")
    ) {
      return null;
    }
    const expectedType =
      value.expected.kind === "REQUEST_DECISION"
        ? value.expected.requestKind === "APPROVAL_REQUEST"
          ? value.expected.decision === "FULFILLED" ? "APPROVAL_FULFILLMENT_COMPLETED" : value.expected.decision === "APPROVED"
            ? "APPROVAL_REQUEST_APPROVED"
            : "APPROVAL_REQUEST_REJECTED"
          : value.expected.decision === "ACCEPTED"
            ? "SUGGESTION_ACCEPTED"
            : "SUGGESTION_REJECTED"
        : value.expected.kind === "ROUTED_PROBLEM_ATTENTION" && value.expected.redirected
          ? "PROBLEM_REPORT_REDIRECTED"
          : value.expected.requestKind === "PROBLEM_REPORT" ? "PROBLEM_REPORT_SUBMITTED"
          : value.expected.requestKind === "APPROVAL_REQUEST"
            ? "APPROVAL_REQUEST_SUBMITTED"
            : "SUGGESTION_SUBMITTED";
    const requestId = value.requestId as string;
    if (value.type !== expectedType || value.url !== requestNotificationUrl(requestId)) return null;
    return value as unknown as DerivedPushEventPayload;
  }

  if (keys !== "expected,recipientUserId,sourceEventId,taskId,type,url,v") return null;
  if (
    !taskPushNotificationTypes.includes(value.type as TaskPushNotificationType) ||
    !uuidPattern.test(requiredString(value.taskId) ?? "") ||
    value.expected.kind === "REQUEST_REVIEW" ||
    value.expected.kind === "PROBLEM_ATTENTION" ||
    value.expected.kind === "ROUTED_PROBLEM_ATTENTION" ||
    value.expected.kind === "REQUEST_DECISION"
  ) {
    return null;
  }
  if (Object.hasOwn(personalTaskPushEventTypes, value.type) !== (value.expected.kind === "TASK_NOTICE")) return null;
  if ((value.type === "TASK_JUSTIFICATION_REQUESTED") !== (value.expected.kind === "JUSTIFICATION_PENDING")) return null;
  if (value.expected.kind === "JUSTIFICATION_PENDING" &&
    (value.expected.assigneeId !== value.recipientUserId || value.expected.justificationRequestId !== value.sourceEventId)) return null;
  const taskId = value.taskId as string;
  if (value.url !== taskPushNotificationUrl(value.type as TaskPushNotificationType, taskId))
    return null;
  return value as unknown as DerivedPushEventPayload;
}

function sameInstant(left: string | undefined, right: string): boolean {
  return Boolean(left && Date.parse(left) === Date.parse(right));
}

function managerPrincipal(context: PushDeliveryContext) {
  const recipient = context.recipient;
  if (!recipient) return null;
  return {
    displayName: "Push recipient",
    locationIds: recipient.locationIds,
    roles: recipient.roles,
    userId: recipient.id,
  };
}

function publicPushPayload(event: DerivedPushEventPayload, eventId: string): PushPayload {
  if ("conversationId" in event) return {eventId,type:event.type,url:event.url,v:1,conversationId:event.conversationId};
  if ("requestId" in event) {
    return {
      eventId,
      requestId: event.requestId,
      type: event.type,
      url: event.url,
      v: 1,
    };
  }
  const type = event.type;
  if (type === "TASK_RESUME_PLAN_CONFIRMED") {
    if (event.expected.kind !== "RESUME_PLAN_CONFIRMED") {
      throw new Error("Evenimentul de confirmare nu conține starea așteptată.");
    }
    return {
      dueAt: event.expected.dueAt,
      eventId,
      taskId: event.taskId,
      type,
      url: event.url,
      v: 1,
    };
  }
  if (type === "TASK_BLOCKAGE_REVIEW_SCHEDULED") {
    if (event.expected.kind !== "BLOCKAGE_REVIEW_SCHEDULED") {
      throw new Error("Evenimentul de reverificare nu conține starea așteptată.");
    }
    return {
      eventId,
      reviewAt: event.expected.blockedReviewAt,
      taskId: event.taskId,
      type,
      url: event.url,
      v: 1,
    };
  }
  return {
    eventId,
    taskId: event.taskId,
    type,
    url: event.url,
    v: 1,
  };
}

export function revalidationFailure(
  context: PushDeliveryContext,
  authorization: AuthorizationService,
  now = Date.parse(context.databaseNow),
): string | null {
  const parsed = parseDerivedPushPayload(context.event);
  if (!parsed) return "INVALID_PUSH_EVENT";
  if (!context.recipient?.active) return "RECIPIENT_INACTIVE";
  if (!context.subscription?.active) return "SUBSCRIPTION_INACTIVE";
  if (
    context.subscription.userId !== parsed.recipientUserId ||
    context.recipient.id !== parsed.recipientUserId
  ) {
    return "SUBSCRIPTION_OWNER_MISMATCH";
  }
  if (
    context.subscription.expirationTime &&
    Date.parse(context.subscription.expirationTime) <= now
  ) {
    return "SUBSCRIPTION_EXPIRED";
  }

  if ("conversationId" in parsed) return null; // The transaction holding the participant lock checks unread and mute.
  const { expected } = parsed;
  if ("requestId" in parsed) {
    const principal = managerPrincipal(context);
    const request = context.request?.request;
    if (!request) {
      return "REQUEST_REVIEW_STATE_CHANGED";
    }
    if (
      request.id !== parsed.requestId ||
      !requestMatchesExpectedState(request, expected) ||
      !principal
    ) {
      return "REQUEST_REVIEW_STATE_CHANGED";
    }
    if (expected.kind === "REQUEST_REVIEW" && request.kind === "APPROVAL_REQUEST" &&
      !canReceiveApprovalReviewAlert(request.reporterId, parsed.recipientUserId)) {
      return "REQUEST_REVIEW_STATE_CHANGED";
    }
    if (expected.kind === "ROUTED_PROBLEM_ATTENTION") {
      return context.independentAuthorityAllowed === true && principal.locationIds.includes(request.locationId) &&
        (!expected.redirected || request.reporterId !== parsed.recipientUserId) ? null : "PROBLEM_TRIAGE_STATE_CHANGED";
    }
    const authorized = !request.sourceTaskId
      ? context.independentAuthorityAllowed === true && principal.locationIds.includes(request.locationId) &&
        (expected.kind === "REQUEST_DECISION" ? request.reporterId === parsed.recipientUserId :
          principal.roles.some(role => role === "EXECUTIVE_MANAGER" || role === "LOCATION_MANAGER"))
      : expected.kind === "REQUEST_DECISION"
        ? request.reporterId === parsed.recipientUserId && principal.locationIds.includes(request.locationId)
        : expected.kind === "REQUEST_REVIEW" && context.linkedAuthorityAllowed === true;
    return authorized ? null : "REQUEST_REVIEW_STATE_CHANGED";
  }

  if (!context.task) return "TASK_NOT_FOUND";
  const { task, updatedAt } = context.task;
  switch (parsed.type) {
    case "TASK_ACKNOWLEDGED":
    case "TASK_STARTED":
    case "TASK_CONVERSATION_MESSAGE":
      // Notice ownership and exact current authority are checked under the Task lock.
      if (expected.kind !== "TASK_NOTICE" || task.id !== parsed.taskId ||
        !context.recipient.locationIds.includes(task.locationId)) return "TASK_NOTICE_CHANGED";
      return Date.parse(expected.expiresAt) > now ? null : "TASK_NOTICE_EXPIRED";
    case "TASK_JUSTIFICATION_REQUESTED":
      // Request state and current cycle are locked/rechecked by withGuardedTaskDelivery.
      return expected.kind === "JUSTIFICATION_PENDING" && task.assigneeId === parsed.recipientUserId
        ? null : "JUSTIFICATION_CHANGED";
    case "TASK_UNACKNOWLEDGED_REMINDER":
      return expected.kind === "ASSIGNMENT_CYCLE" && expected.reminder &&
        task.status === "ASSIGNED" && !task.acknowledgedAt && task.assigneeId === parsed.recipientUserId
        ? null : "ASSIGNMENT_CHANGED";
    case "TASK_ASSIGNED":
    case "TASK_REASSIGNED":
      if (expected.kind === "ASSIGNMENT_CYCLE") return !expected.reminder &&
        task.assigneeId === parsed.recipientUserId ? null : "ASSIGNMENT_CHANGED";
      return expected.kind === "ASSIGNMENT" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        task.status === "ASSIGNED" &&
        sameInstant(updatedAt, expected.taskUpdatedAt)
        ? null
        : "ASSIGNMENT_CHANGED";
    case "TASK_BLOCKED_CLARIFICATION":
      return expected.kind === "BLOCKED_CLARIFICATION" &&
        task.status === "IN_PROGRESS" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        sameInstant(updatedAt, expected.taskUpdatedAt)
        ? null
        : "BLOCKED_CLARIFICATION_STATE_CHANGED";
    case "TASK_DEADLINE_OVERDUE":
      return expected.kind === "DEADLINE" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        sameInstant(task.dueAt, expected.dueAt) &&
        Date.parse(expected.dueAt) < now &&
        ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"].includes(task.status)
        ? null
        : "DEADLINE_STATE_CHANGED";
    case "TASK_DEADLINE_UPDATED":
      return expected.kind === "DEADLINE_UPDATED" &&
        task.status === "IN_PROGRESS" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        sameInstant(task.dueAt, expected.dueAt) &&
        sameInstant(updatedAt, expected.taskUpdatedAt)
        ? null
        : "DEADLINE_STATE_CHANGED";
    case "TASK_RESUME_PLAN_CONFIRMED":
      return expected.kind === "RESUME_PLAN_CONFIRMED" &&
        task.status === "IN_PROGRESS" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        sameInstant(task.dueAt, expected.dueAt) &&
        sameInstant(updatedAt, expected.taskUpdatedAt)
        ? null
        : "RESUME_PLAN_STATE_CHANGED";
    case "TASK_BLOCKED": {
      const principal = managerPrincipal(context);
      return expected.kind === "BLOCKED" &&
        task.status === "BLOCKED" &&
        sameInstant(task.blockedAt, expected.blockedAt) &&
        principal?.roles.some((role) =>
          ["EXECUTIVE_MANAGER", "DIVISION_MANAGER"].includes(role),
        ) &&
        principal.locationIds.includes(task.locationId)
        ? null
        : "BLOCKED_STATE_CHANGED";
    }
    case "TASK_BLOCKAGE_REVIEW_SCHEDULED":
      return expected.kind === "BLOCKAGE_REVIEW_SCHEDULED" &&
        task.status === "BLOCKED" &&
        task.assigneeId === parsed.recipientUserId &&
        task.assigneeId === expected.assigneeId &&
        sameInstant(task.blockedAt, expected.blockedAt) &&
        sameInstant(task.blockedReviewAt ?? undefined, expected.blockedReviewAt)
        ? null
        : "BLOCKAGE_REVIEW_STATE_CHANGED";
    case "TASK_BLOCKAGE_REVIEW_DUE": {
      const principal = managerPrincipal(context);
      return expected.kind === "BLOCKAGE_REVIEW_DUE" &&
        task.status === "BLOCKED" &&
        sameInstant(task.blockedAt, expected.blockedAt) &&
        sameInstant(task.blockedReviewAt ?? undefined, expected.blockedReviewAt) &&
        Date.parse(expected.blockedReviewAt) <= now &&
        principal?.roles.some((role) =>
          ["EXECUTIVE_MANAGER", "DIVISION_MANAGER"].includes(role),
        ) &&
        principal.locationIds.includes(task.locationId)
        ? null
        : "BLOCKAGE_REVIEW_STATE_CHANGED";
    }
    case "TASK_RESUMED": {
      const principal = managerPrincipal(context);
      return expected.kind === "RESUMED" &&
        task.status === "IN_PROGRESS" &&
        sameInstant(task.dueAt, expected.dueAt) &&
        sameInstant(updatedAt, expected.taskUpdatedAt) &&
        principal &&
        authorization.canReceiveTaskNotifications(principal, task.locationId)
        ? null
        : "RESUME_STATE_CHANGED";
    }
    case "TASK_RESOLVED": {
      const principal = managerPrincipal(context);
      const selfAllowed =
        task.assigneeId !== parsed.recipientUserId ||
        Boolean(principal?.roles.includes("EXECUTIVE_MANAGER"));
      return expected.kind === "RESOLVED" &&
        task.status === "RESOLVED" &&
        !task.managerDecision &&
        sameInstant(task.resolvedAt, expected.resolvedAt) &&
        principal &&
        authorization.canReceiveTaskNotifications(principal, task.locationId) &&
        selfAllowed
        ? null
        : "RESOLUTION_STATE_CHANGED";
    }
    case "TASK_REOPENED":
      return expected.kind === "REOPENED" &&
        task.status === "IN_PROGRESS" &&
        task.managerDecision === "REOPENED" &&
        task.assigneeId === parsed.recipientUserId &&
        sameInstant(task.reopenedAt, expected.reopenedAt)
        ? null
        : "REOPEN_STATE_CHANGED";
    case "TASK_CLOSED":
      return expected.kind === "CLOSED" &&
        task.status === "RESOLVED" &&
        task.managerDecision === "CLOSED" &&
        task.assigneeId === parsed.recipientUserId &&
        sameInstant(task.verifiedAt, expected.verifiedAt)
        ? null
        : "CLOSED_STATE_CHANGED";
    case "TASK_ADMIN_CLOSED":
      return expected.kind === "ADMIN_CLOSED" &&
        task.status === "ADMIN_CLOSED" &&
        task.assigneeId === parsed.recipientUserId &&
        sameInstant(task.closedAt, expected.closedAt)
        ? null
        : "ADMIN_CLOSED_STATE_CHANGED";
  }
}

export function retryDelaySeconds(
  attemptCount: number,
  baseSeconds: number,
  maxSeconds: number,
  random: () => number,
  retryAfterSeconds?: number,
): number {
  const exponential = Math.min(maxSeconds, baseSeconds * 2 ** Math.max(0, attemptCount - 1));
  const jittered = Math.max(1, Math.floor(exponential * (0.5 + random())));
  return Math.min(maxSeconds, Math.max(jittered, retryAfterSeconds ?? 0));
}

function retryAfterSeconds(error: PushProviderError, now = Date.now()): number | undefined {
  const header = error.headers?.["retry-after"] ?? error.headers?.["Retry-After"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.ceil((timestamp - now) / 1_000)) : undefined;
}

@Injectable()
export class PushDeliveryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private release?: ReleaseState;
  private activeCycle?: Promise<void>;
  private stopping=false;
  private deliveryUnknown=false;
  attachRelease(release:ReleaseState):void {
    this.release=release;
    release.onStop(()=>{this.stopping=true;if(this.interval)clearInterval(this.interval);});
  }
  private readonly logger = new Logger(PushDeliveryService.name);
  private readonly workerId = randomUUID();
  private interval?: ReturnType<typeof setInterval>;
  private running = false;
  private deferredReady = false;

  constructor(
    private readonly authorization: AuthorizationService,
    private readonly config: PushDeliveryConfig,
    private readonly recipients: PushRecipientResolver,
    private readonly repository: PushDeliveryRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(PUSH_RANDOM) private readonly random: () => number,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.enabled && !this.config.assignmentNotificationsEnabled) return;
    if (!this.repository.available) {
      this.logger.warn("Web Push delivery necesită un DATA_STORE PostgreSQL/PGlite persistent.");
      return;
    }
    if (this.config.enabled) this.sender.assertConfigured();
    if (this.config.deferInitialScan) { this.deferredReady = true; return; }
    await this.runOnce();
    this.schedule();
  }

  startAfterListen(): void {
    if (!this.deferredReady) return;
    this.deferredReady = false;
    this.schedule();
  }

  private schedule(): void {
    if (this.stopping) return;
    this.interval = setInterval(
      () => void this.runSafely(),
      this.config.scanIntervalSeconds * 1_000,
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping=true;
    this.deferredReady=false;
    if (this.interval) clearInterval(this.interval);
    await drainBounded(this.activeCycle);
  }

  runOnce(): Promise<void> {
    if ((!this.config.enabled && !this.config.assignmentNotificationsEnabled) || !this.repository.available || this.running || this.stopping) return Promise.resolve();
    const cycle=this.release?this.release.work(()=>this.runCycle()):this.runCycle();
    this.activeCycle=cycle;
    void cycle.then(()=>{if(this.activeCycle===cycle)this.activeCycle=undefined;},()=>{if(this.activeCycle===cycle)this.activeCycle=undefined;});
    return cycle;
  }
  private async runCycle():Promise<void> {
    this.running = true;
    try {
      if (this.config.assignmentNotificationsEnabled) await this.repository.scanAssignmentReminders();
      if (!this.config.enabled || this.stopping) return;
      const cutover = await this.repository.ensureCutoverMarker();
      if(this.stopping)return;
      await this.repository.scanDeadlineSources(cutover);
      if(this.stopping)return;
      await this.repository.scanBlockageReviewSources();
      if(this.stopping)return;
      await this.produceLifecycleEvents(cutover);
      if(this.stopping)return;
      await this.materializeDeliveries();
      if(this.stopping)return;
      const claims = await this.repository.claimDeliveries(
        this.workerId,
        this.config.batchSize,
        this.config.leaseSeconds,
      );
      for (const claim of claims) {
        if(this.deliveryUnknown)break;
        await this.processClaim(claim);
      }
    } finally {
      this.running = false;
    }
  }

  private async runSafely(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error) {
      if(this.stopping)this.release?.markUnresolved("push_cycle_failed_during_drain");
      const code = error instanceof Error ? error.name : "UNKNOWN_ERROR";
      this.logger.error(`Ciclul Web Push delivery a eșuat (${code}).`);
    }
  }

  private async produceLifecycleEvents(cutover: { id: string; occurredAt: string }): Promise<void> {
    const sources = await this.repository.listLifecycleEventsAfterCutover(
      cutover,
      this.config.batchSize,
    );
    for (const source of sources) {
      // Cycle notifications replace these two legacy Push sources; no double alert.
      if (this.config.assignmentNotificationsEnabled && ["task.assigned", "task.reassigned"].includes(source.type)) {
        await this.repository.markLifecycleEventProcessed(source.id, cutover);
        continue;
      }
      if (source.type === "request.created" || source.type === "request.review_decided" ||
          source.type === "request.fulfillment_completed" || source.type === "request.triage_created" || source.type === "request.redirected") {
        const request = await this.repository.findRequest(source.aggregateId);
        const expected = expectedState(source);
        if (request && expected && requestMatchesExpectedState(request.request, expected)) {
          const recipients = await this.recipients.resolveRequest(source, request);
          for (const recipientUserId of [...new Set(recipients)]) {
            const derived = derivePushPayload(source, recipientUserId);
            if (!derived) continue;
            await this.repository.insertDerivedEvent(
              source,
              recipientUserId,
              derived.eventType,
              derived.payload,
            );
          }
        }
      } else {
        const task = await this.repository.findTask(source.aggregateId);
        if (task) {
          const recipients = await this.recipients.resolve(source, task);
          for (const recipientUserId of [...new Set(recipients)]) {
            const derived = derivePushPayload(source, recipientUserId);
            if (!derived) continue;
            await this.repository.insertDerivedEvent(
              source,
              recipientUserId,
              derived.eventType,
              derived.payload,
            );
          }
        }
      }
      await this.repository.markLifecycleEventProcessed(source.id, cutover);
    }
  }

  private async materializeDeliveries(): Promise<void> {
    const events = await this.repository.listPushEventsToMaterialize(this.config.batchSize);
    for (const event of events) {
      const payload = parseDerivedPushPayload(event.payload);
      if (payload) {
        await this.repository.materializeDeliveries(
          event.id,
          payload.recipientUserId,
          payload.expected.kind === "TASK_NOTICE" ? payload.expected.expiresAt : undefined,
        );
      }
      await this.repository.markPushEventPublishedIfTerminal(event.id);
    }
  }

  private async processClaim(claim: ClaimedPushDelivery, guardLocked = false, repository = this.repository): Promise<void> {
    if (!parseDerivedPushPayload(claim.event)) {
      await repository.cancelDelivery(claim.deliveryId, this.workerId, "INVALID_PUSH_EVENT");
      await repository.markPushEventPublishedIfTerminal(claim.outboxEventId);
      return;
    }
    const routedProblem = claim.event.expected.kind === "ROUTED_PROBLEM_ATTENTION";
    if ((routedProblem || ["ASSIGNMENT_CYCLE", "JUSTIFICATION_PENDING", "TASK_NOTICE","COMMUNICATION"].includes(claim.event.expected.kind)) && !guardLocked) {
      const allowed = await repository.withGuardedTaskDelivery(claim, locked => this.processClaim(claim, true, locked));
      if (!allowed) {
        await repository.cancelDelivery(claim.deliveryId, this.workerId,
          routedProblem ? "PROBLEM_TRIAGE_STATE_CHANGED" :
            claim.event.expected.kind === "TASK_NOTICE" ? "TASK_NOTICE_CHANGED" : "ASSIGNMENT_CHANGED");
        await repository.markPushEventPublishedIfTerminal(claim.outboxEventId);
      }
      return;
    }
    if (claim.attemptCount > this.config.maxAttempts) {
      await repository.markPermanentFailure(
        claim.deliveryId,
        claim.subscriptionId,
        this.workerId,
        null,
        "MAX_ATTEMPTS",
      );
      await repository.markPushEventPublishedIfTerminal(claim.outboxEventId);
      return;
    }

    const context = await repository.loadDeliveryContext(claim, this.workerId);
    if (!context) return;
    // Approval events keep their independent authority. Task events must still be
    // readable now, not merely when queued (scope/role/location/Division may change).
    const taskReadDenied = "taskId" in context.event &&
      !(await repository.canReadTask(context.event.recipientUserId, context.event.taskId));
    const cancellation = context.event.type === "TASK_CONVERSATION_MESSAGE" && !this.config.conversationEnabled
      ? "TASK_CONVERSATION_DISABLED"
      : taskReadDenied ? "TASK_READ_FORBIDDEN" : revalidationFailure(context, this.authorization);
    if (cancellation || !context.subscription) {
      await repository.cancelDelivery(
        claim.deliveryId,
        this.workerId,
        cancellation ?? "SUBSCRIPTION_NOT_FOUND",
      );
      await repository.markPushEventPublishedIfTerminal(claim.outboxEventId);
      return;
    }

    const payload = publicPushPayload(context.event, claim.outboxEventId);
    const ttlSeconds = context.event.expected.kind === "TASK_NOTICE"
      ? Math.min(this.config.ttlSeconds,
        Math.max(0, Math.floor((Date.parse(context.event.expected.expiresAt) - Date.parse(context.databaseNow)) / 1_000)))
      : this.config.ttlSeconds;

    if (guardLocked && !(await this.repository.markGuardedDispatchStarted(claim, this.workerId))) return;

    try {
      const result = guardLocked
        ? await this.sender.send(context.subscription, payload, ttlSeconds, 10_000)
        : await this.sender.send(context.subscription, payload, ttlSeconds);
      if (result.statusCode >= 200 && result.statusCode < 300) {
        await repository.markDeliverySent(
          claim.deliveryId,
          claim.subscriptionId,
          this.workerId,
          result.statusCode,
        );
      } else {
        await this.handleProviderFailure(claim, {
          message: "",
          name: "PushProviderError",
          statusCode: result.statusCode,
        }, repository);
      }
    } catch (error) {
      // An unacknowledged send or receipt write can mean external delivery
      // happened. Preserve its lease; never turn this uncertainty into a retry.
      if((guardLocked || this.release) && typeof (error as PushProviderError).statusCode!=="number") {
        this.deliveryUnknown=true;
        this.release?.markUnresolved("push_delivery_outcome_unknown");
        return;
      }
      await this.handleProviderFailure(claim, error as PushProviderError, repository);
    }
    await repository.markPushEventPublishedIfTerminal(claim.outboxEventId);
  }

  private async handleProviderFailure(
    claim: ClaimedPushDelivery,
    error: PushProviderError,
    repository = this.repository,
  ): Promise<void> {
    const statusCode = typeof error.statusCode === "number" ? error.statusCode : null;
    if (statusCode === 404 || statusCode === 410) {
      await repository.markProviderGone(
        claim.deliveryId,
        claim.subscriptionId,
        this.workerId,
        statusCode,
      );
      return;
    }

    const retryable =
      statusCode === null || statusCode === 408 || statusCode === 429 || statusCode >= 500;
    if (!retryable) {
      await repository.markPermanentFailure(
        claim.deliveryId,
        claim.subscriptionId,
        this.workerId,
        statusCode,
        `HTTP_${statusCode}`,
      );
      return;
    }
    if (claim.attemptCount >= this.config.maxAttempts) {
      await repository.markPermanentFailure(
        claim.deliveryId,
        claim.subscriptionId,
        this.workerId,
        statusCode,
        "MAX_ATTEMPTS",
      );
      return;
    }

    const delay = retryDelaySeconds(
      claim.attemptCount,
      this.config.retryBaseSeconds,
      this.config.retryMaxSeconds,
      this.random,
      statusCode === 429 ? retryAfterSeconds(error) : undefined,
    );
    await repository.retryDelivery(
      claim.deliveryId,
      claim.subscriptionId,
      this.workerId,
      delay,
      statusCode,
      statusCode === null ? "NETWORK_ERROR" : `HTTP_${statusCode}`,
    );
  }
}
