import type {
  PushPayload,
  RequestPushNotificationType,
  RoleCode,
  TaskDto,
  TaskPushNotificationType,
  WorkRequestDto,
} from "@barrels/contracts";

export const lifecyclePushEventTypes = [
  "task.assigned",
  "task.reassigned",
  "task.blocked_clarification",
  "task.resume_plan_confirmed",
  "task.deadline_updated",
  "task.deadline_overdue",
  "task.block",
  "task.blockage_review_scheduled",
  "task.blockage_review_due",
  "task.resume",
  "task.resolve",
  "task.reopened",
  "task.closed",
  "task.admin_closed",
  "request.created",
  "request.triage_created",
  "request.redirected",
  "request.review_decided",
  "request.fulfillment_completed",
] as const;
export type LifecyclePushEventType = (typeof lifecyclePushEventTypes)[number];

export const personalTaskPushEventTypes = {
  TASK_ACKNOWLEDGED: "push.task.acknowledged",
  TASK_STARTED: "push.task.started",
  TASK_CONVERSATION_MESSAGE: "push.task.conversation_message",
} as const;
export type PersonalTaskNoticeType = keyof typeof personalTaskPushEventTypes;

export function taskPushNotificationUrl(type: TaskPushNotificationType, taskId: string): string {
  const path = type === "TASK_RESOLVED" ? "/inbox" : "/tasks";
  const url = `${path}?taskId=${taskId}`;
  return type === "TASK_CONVERSATION_MESSAGE" ? `${url}&conversation=1` : url;
}

export const derivedPushEventTypes = [
  "push.communication.message",
  ...Object.values(personalTaskPushEventTypes),
  "push.task.justification_requested",
  "push.task.assignment_cycle",
  "push.task.unacknowledged_reminder",
  "push.task.assigned",
  "push.task.reassigned",
  "push.task.blocked_clarification",
  "push.task.resume_plan_confirmed",
  "push.task.deadline_updated",
  "push.task.deadline_overdue",
  "push.task.blocked",
  "push.task.blockage_review_scheduled",
  "push.task.blockage_review_due",
  "push.task.resumed",
  "push.task.resolved",
  "push.task.reopened",
  "push.task.closed",
  "push.task.admin_closed",
  "push.request.approval_submitted",
  "push.request.approval_approved",
  "push.request.fulfillment_completed",
  "push.request.approval_rejected",
  "push.request.problem_submitted",
  "push.request.problem_triage_submitted",
  "push.request.problem_redirected",
  "push.request.suggestion_accepted",
  "push.request.suggestion_rejected",
  "push.request.suggestion_submitted",
] as const;
export type DerivedPushEventType = (typeof derivedPushEventTypes)[number];

export interface LifecycleOutboxEvent {
  aggregateId: string;
  id: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  type: LifecyclePushEventType;
}

export interface PushCutoverMarker {
  id: string;
  occurredAt: string;
}

export interface StoredTaskSnapshot {
  dueAt?: string;
  task: TaskDto;
  updatedAt: string;
}

export interface StoredRequestSnapshot {
  request: WorkRequestDto;
}

export interface PushRecipient {
  active: boolean;
  id: string;
  locationIds: string[];
  roles: RoleCode[];
}

export type PushExpectedState =
  | {kind:"COMMUNICATION";firstSeq:number;until:string}
  | { kind: "TASK_NOTICE"; expiresAt: string }
  | { kind: "JUSTIFICATION_PENDING"; assigneeId: string; assignmentCycleId: string; justificationRequestId: string }
  | { kind: "ASSIGNMENT_CYCLE"; assigneeId: string; assignmentCycleId: string; reminder: boolean }
  | { assigneeId: string; kind: "ASSIGNMENT"; taskUpdatedAt: string }
  | {
      assigneeId: string;
      dueAt: string;
      kind: "RESUME_PLAN_CONFIRMED";
      taskUpdatedAt: string;
    }
  | { assigneeId: string; dueAt: string; kind: "DEADLINE_UPDATED"; taskUpdatedAt: string }
  | { assigneeId: string; dueAt: string; kind: "DEADLINE" }
  | { assigneeId: string; kind: "BLOCKED_CLARIFICATION"; taskUpdatedAt: string }
  | { blockedAt: string; kind: "BLOCKED" }
  | {
      assigneeId: string;
      blockedAt: string;
      blockedReviewAt: string;
      kind: "BLOCKAGE_REVIEW_SCHEDULED";
    }
  | { blockedAt: string; blockedReviewAt: string; kind: "BLOCKAGE_REVIEW_DUE" }
  | { dueAt: string; kind: "RESUMED"; taskUpdatedAt: string }
  | { kind: "RESOLVED"; resolvedAt: string }
  | { kind: "REOPENED"; reopenedAt: string }
  | { kind: "CLOSED"; verifiedAt: string }
  | { closedAt: string; kind: "ADMIN_CLOSED" }
  | {
      kind: "REQUEST_REVIEW";
      locationId: string;
      requestKind: "APPROVAL_REQUEST" | "SUGGESTION";
    }
  | {
      kind: "PROBLEM_ATTENTION";
      locationId: string;
      requestKind: "PROBLEM_REPORT";
    }
  | {
      kind: "ROUTED_PROBLEM_ATTENTION";
      locationId: string;
      requestKind: "PROBLEM_REPORT";
      triageDivisionId: string;
      triageRevision: string;
      redirected: boolean;
    }
  | {
      decision: "ACCEPTED" | "APPROVED" | "REJECTED" | "FULFILLED";
      kind: "REQUEST_DECISION";
      requestKind: "APPROVAL_REQUEST" | "SUGGESTION";
    };

interface DerivedPushEventPayloadBase {
  expected: PushExpectedState;
  recipientUserId: string;
  sourceEventId: string;
  url: string;
  v: 1;
}

export interface DerivedTaskPushEventPayload extends DerivedPushEventPayloadBase {
  taskId: string;
  type: TaskPushNotificationType;
}

export interface DerivedRequestPushEventPayload extends DerivedPushEventPayloadBase {
  requestId: string;
  type: RequestPushNotificationType;
}

export type DerivedPushEventPayload =
  | DerivedRequestPushEventPayload
  | DerivedTaskPushEventPayload
  | (DerivedPushEventPayloadBase & {type:"COMMUNICATION_MESSAGE";conversationId:string});

export interface StoredPushSubscription {
  active: boolean;
  auth: string;
  endpoint: string;
  expirationTime: string | null;
  id: string;
  p256dh: string;
  userId: string;
}

export interface ClaimedPushDelivery {
  attemptCount: number;
  deliveryId: string;
  event: DerivedPushEventPayload;
  outboxEventId: string;
  subscriptionId: string;
}

export interface PushDeliveryContext extends ClaimedPushDelivery {
  independentAuthorityAllowed?: boolean;
  linkedAuthorityAllowed?: boolean;
  databaseNow: string;
  recipient: PushRecipient | null;
  request: StoredRequestSnapshot | null;
  subscription: StoredPushSubscription | null;
  task: StoredTaskSnapshot | null;
}

export interface PushProviderResult {
  statusCode: number;
}

export interface PushProviderError extends Error {
  headers?: Record<string, string | string[] | undefined>;
  statusCode?: number;
}

export interface PushSender {
  assertConfigured(): void;
  send(
    subscription: StoredPushSubscription,
    payload: PushPayload,
    ttlSeconds: number,
    timeoutMs?: number,
  ): Promise<PushProviderResult>;
}

export const PUSH_SENDER = Symbol("PUSH_SENDER");
export const PUSH_RANDOM = Symbol("PUSH_RANDOM");
