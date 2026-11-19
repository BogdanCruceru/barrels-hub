import type {
  PushPayload,
  TaskDto,
  TaskPushNotificationType,
  WorkRequestDto,
} from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import { ReleaseState } from "../release/release-state";
import { AuthorizationService } from "../authorization/authorization.service";
import type { PushDeliveryConfig } from "./push-delivery.config";
import type { PushDeliveryRepository } from "./push-delivery.repository";
import {
  derivePushPayload,
  PushDeliveryService,
  parseDerivedPushPayload,
  retryDelaySeconds,
  revalidationFailure,
} from "./push-delivery.service";
import type {
  ClaimedPushDelivery,
  DerivedPushEventPayload,
  LifecycleOutboxEvent,
  PushDeliveryContext,
  PushProviderError,
  PushProviderResult,
  PushSender,
  StoredPushSubscription,
  StoredRequestSnapshot,
  StoredTaskSnapshot,
} from "./push-delivery.types";
import type { PushRecipientResolver } from "./push-recipient-resolver";

const taskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const eventId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
const recipientId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const otherUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4107";
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const stateTime = "2026-08-17T10:00:00.000Z";
const databaseNow = "2026-08-17T10:10:00.000Z";
const dueAt = "2026-08-17T10:05:00.000Z";

describe("Phase D linked notification revalidation",()=>{
  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)("suppresses queued self-approval alerts for %s in both workflows", async role => {
    for (const linked of [false, true]) {
      const context=validRequestContext("APPROVAL_REQUEST");
      context.recipient!.roles=[role]; context.request!.request.reporterId=recipientId;
      if(linked){ context.request!.request.sourceTaskId=taskId; context.linkedAuthorityAllowed=true; }
      const harness=deliveryHarness({context}); await harness.service.runOnce();
      expect(harness.sender.send).not.toHaveBeenCalled();
      expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(context.deliveryId,expect.any(String),"REQUEST_REVIEW_STATE_CHANGED");
    }
  });
  it.each([false,true])("suppresses queued approval alerts with missing requester (linked=%s)", async linked => {
    const context=validRequestContext("APPROVAL_REQUEST"); context.request!.request.reporterId="";
    if(linked){context.request!.request.sourceTaskId=taskId;context.linkedAuthorityAllowed=true;}
    const harness=deliveryHarness({context});await harness.service.runOnce();
    expect(harness.sender.send).not.toHaveBeenCalled();
    expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(context.deliveryId,expect.any(String),"REQUEST_REVIEW_STATE_CHANGED");
  });
  it.each([false,true])("allows approval alerts for another authorized manager (linked=%s)", linked => {
    const context=validRequestContext("APPROVAL_REQUEST");
    if(linked){context.request!.request.sourceTaskId=taskId;context.linkedAuthorityAllowed=true;}
    expect(revalidationFailure(context,new AuthorizationService())).toBeNull();
  });
  it.each([false,true])("allows queued decision notification for the original requester (linked=%s)", linked => {
    const context=validDecisionContext("APPROVAL_REQUEST","APPROVED");
    if(linked)context.request!.request.sourceTaskId=taskId;
    expect(revalidationFailure(context,new AuthorizationService())).toBeNull();
  });
  it.each(["scope revoked", "role revoked", "location revoked", "personal access revoked"])("independent delivery suppresses %s before provider call", async () => {
    const context = validRequestContext("APPROVAL_REQUEST");
    context.independentAuthorityAllowed = false;
    const harness = deliveryHarness({ context });
    await harness.service.runOnce();
    expect(harness.sender.send).not.toHaveBeenCalled();
    expect(harness.repository.cancelDelivery).toHaveBeenCalled();
  });
  it("dispatches fulfillment_completed through canonical Request and delivers once across repeated runs", async () => {
    const source: LifecycleOutboxEvent = { id: eventId, aggregateId: requestId, occurredAt: stateTime,
      type: "request.fulfillment_completed", payload: { taskId } };
    const context = validDecisionContext("APPROVAL_REQUEST", "APPROVED");
    context.request!.request.sourceTaskId = taskId;
    context.request!.request.fulfillmentCompletedAt = stateTime;
    context.event = derivePushPayload(source, otherUserId)!.payload;
    const harness = deliveryHarness({ context });
    harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([source]);
    harness.repository.findRequest.mockResolvedValue(context.request);
    harness.recipients.resolveRequest.mockResolvedValue([otherUserId, otherUserId]);
    harness.repository.claimDeliveries.mockResolvedValueOnce([harness.claim]).mockResolvedValue([]);
    await harness.service.runOnce();
    await harness.service.runOnce();
    expect(harness.repository.findRequest).toHaveBeenCalledWith(requestId);
    expect(harness.repository.findTask).not.toHaveBeenCalled();
    expect(harness.recipients.resolveRequest).toHaveBeenCalledWith(source, context.request);
    expect(harness.recipients.resolve).not.toHaveBeenCalled();
    expect(harness.repository.insertDerivedEvent).toHaveBeenCalledTimes(1);
    expect(harness.repository.markLifecycleEventProcessed).toHaveBeenCalledTimes(1);
    expect(harness.sender.send).toHaveBeenCalledTimes(1);
    expect(harness.sender.send.mock.calls[0]?.[1]).toMatchObject({ type: "APPROVAL_FULFILLMENT_COMPLETED" });
    expect(harness.repository.markDeliverySent).toHaveBeenCalledTimes(1);
  });
  it("dispatcher never derives fulfillment delivery without verified completion marker", async () => {
    const harness = deliveryHarness();
    const source: LifecycleOutboxEvent = { id: eventId, aggregateId: requestId, occurredAt: stateTime,
      type: "request.fulfillment_completed", payload: { taskId } };
    harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([source]);
    harness.repository.findRequest.mockResolvedValue(validDecisionContext("APPROVAL_REQUEST", "APPROVED").request);
    harness.repository.claimDeliveries.mockResolvedValue([]);
    await harness.service.runOnce();
    expect(harness.recipients.resolveRequest).not.toHaveBeenCalled();
    expect(harness.repository.insertDerivedEvent).not.toHaveBeenCalled();
    expect(harness.sender.send).not.toHaveBeenCalled();
  });
  it.each(["scope revoked", "location removed", "role changed", "Task reclassified"])("queued Task push is suppressed: %s", async () => {
    const harness = deliveryHarness();
    harness.repository.canReadTask.mockResolvedValue(false);
    await harness.service.runOnce();
    expect(harness.sender.send).not.toHaveBeenCalled();
    expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(expect.any(String), expect.any(String), "TASK_READ_FORBIDDEN");
  });
  it("Task authorization dependency failure never sends a queued push", async () => {
    const harness = deliveryHarness();
    harness.repository.canReadTask.mockRejectedValue(new Error("Synthetic authorization unavailable"));
    await harness.service.runOnce().catch(() => undefined);
    expect(harness.sender.send).not.toHaveBeenCalled();
  });
  it.each([false,undefined])("queued approval with current authority %s never reaches provider",async allowed=>{
    const context=validRequestContext("APPROVAL_REQUEST");
    context.request!.request.sourceTaskId=taskId;
    context.recipient!.roles=["DIVISION_MANAGER"];
    context.linkedAuthorityAllowed=allowed;
    const harness=deliveryHarness({context});await harness.service.runOnce();
    expect(harness.sender.send).not.toHaveBeenCalled();
    expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(context.deliveryId,expect.any(String),"REQUEST_REVIEW_STATE_CHANGED");
  });
  it("linked requester decisions need only reporter relationship and location, not managerial scope",()=>{
    for(const decision of ["APPROVED","REJECTED"] as const){
      const context=validDecisionContext("APPROVAL_REQUEST",decision);context.request!.request.sourceTaskId=taskId;
      context.linkedAuthorityAllowed=false;
      expect(revalidationFailure(context,new AuthorizationService())).toBeNull();
    }
  });
  it("fulfillment-complete payload stays personal, validates completion marker and rejects wrong reporter",()=>{
    const source:LifecycleOutboxEvent={id:eventId,aggregateId:requestId,occurredAt:stateTime,type:"request.fulfillment_completed",payload:{taskId}};
    const derived=derivePushPayload(source,otherUserId)!;
    expect(derived.payload.type).toBe("APPROVAL_FULFILLMENT_COMPLETED");
    expect(parseDerivedPushPayload(derived.payload)).toEqual(derived.payload);
    const context=validDecisionContext("APPROVAL_REQUEST","APPROVED");context.event=derived.payload;
    context.request!.request.sourceTaskId=taskId;
    expect(revalidationFailure(context,new AuthorizationService())).not.toBeNull();
    context.request!.request.fulfillmentCompletedAt=stateTime;
    expect(revalidationFailure(context,new AuthorizationService())).toBeNull();
    context.request!.request.reporterId=recipientId;
    expect(revalidationFailure(context,new AuthorizationService())).not.toBeNull();
  });
});
const blockedReviewAt = "2026-08-17T10:15:00.000Z";

const sourceCases: Array<{
  payload: Record<string, unknown>;
  pushType: TaskPushNotificationType;
  sourceType: LifecycleOutboxEvent["type"];
}> = [
  {
    payload: { assigneeId: recipientId, taskUpdatedAt: stateTime },
    pushType: "TASK_ASSIGNED",
    sourceType: "task.assigned",
  },
  {
    payload: { newAssigneeId: recipientId, taskUpdatedAt: stateTime },
    pushType: "TASK_REASSIGNED",
    sourceType: "task.reassigned",
  },
  {
    payload: { assigneeId: recipientId, taskUpdatedAt: stateTime },
    pushType: "TASK_BLOCKED_CLARIFICATION",
    sourceType: "task.blocked_clarification",
  },
  {
    payload: { assigneeId: recipientId, dueAt, taskUpdatedAt: stateTime },
    pushType: "TASK_RESUME_PLAN_CONFIRMED",
    sourceType: "task.resume_plan_confirmed",
  },
  {
    payload: { assigneeId: recipientId, dueAt, taskUpdatedAt: stateTime },
    pushType: "TASK_DEADLINE_UPDATED",
    sourceType: "task.deadline_updated",
  },
  {
    payload: { assigneeId: recipientId, dueAt },
    pushType: "TASK_DEADLINE_OVERDUE",
    sourceType: "task.deadline_overdue",
  },
  {
    payload: { blockedAt: stateTime },
    pushType: "TASK_BLOCKED",
    sourceType: "task.block",
  },
  {
    payload: { assigneeId: recipientId, blockedAt: stateTime, blockedReviewAt },
    pushType: "TASK_BLOCKAGE_REVIEW_SCHEDULED",
    sourceType: "task.blockage_review_scheduled",
  },
  {
    payload: { blockedAt: stateTime, blockedReviewAt: dueAt },
    pushType: "TASK_BLOCKAGE_REVIEW_DUE",
    sourceType: "task.blockage_review_due",
  },
  {
    payload: { dueAt, taskUpdatedAt: stateTime },
    pushType: "TASK_RESUMED",
    sourceType: "task.resume",
  },
  {
    payload: { resolvedAt: stateTime },
    pushType: "TASK_RESOLVED",
    sourceType: "task.resolve",
  },
  {
    payload: { assigneeId: recipientId, reopenedAt: stateTime },
    pushType: "TASK_REOPENED",
    sourceType: "task.reopened",
  },
  {
    payload: { assigneeId: recipientId, verifiedAt: stateTime },
    pushType: "TASK_CLOSED",
    sourceType: "task.closed",
  },
  {
    payload: { assigneeId: recipientId, closedAt: stateTime },
    pushType: "TASK_ADMIN_CLOSED",
    sourceType: "task.admin_closed",
  },
];

function source(testCase: (typeof sourceCases)[number]): LifecycleOutboxEvent {
  return {
    aggregateId: taskId,
    id: eventId,
    occurredAt: stateTime,
    payload: testCase.payload,
    type: testCase.sourceType,
  };
}

function baseTask(): TaskDto {
  return {
    assigneeId: recipientId,
    assigneeName: "Executant",
    blockedReviewAt: null,
    code: "BT-001",
    createdAt: "2026-08-17T08:00:00.000Z",
    description: "Test",
    dueAt,
    id: taskId,
    locationId,
    sourceRequestCode: "BH-001",
    sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
    status: "ASSIGNED",
    title: "Task",
    updatedAt: stateTime,
  };
}

function validContext(type: TaskPushNotificationType): PushDeliveryContext {
  const testCase = sourceCases.find((candidate) => candidate.pushType === type);
  if (!testCase) throw new Error(`Missing test case for ${type}.`);
  const derived = derivePushPayload(source(testCase), recipientId);
  if (!derived) throw new Error(`Cannot derive test payload for ${type}.`);
  const event = derived.payload;
  const task = baseTask();
  if (
    type === "TASK_BLOCKED" ||
    type === "TASK_BLOCKAGE_REVIEW_SCHEDULED" ||
    type === "TASK_BLOCKAGE_REVIEW_DUE"
  ) {
    task.blockedAt = stateTime;
    task.blockedReviewAt = type === "TASK_BLOCKED"
      ? null
      : type === "TASK_BLOCKAGE_REVIEW_DUE"
        ? dueAt
        : blockedReviewAt;
    task.status = "BLOCKED";
  } else if (
    type === "TASK_RESUMED" ||
    type === "TASK_BLOCKED_CLARIFICATION" ||
    type === "TASK_RESUME_PLAN_CONFIRMED" ||
    type === "TASK_DEADLINE_UPDATED"
  ) {
    task.status = "IN_PROGRESS";
  } else if (type === "TASK_RESOLVED") {
    task.assigneeId = otherUserId;
    task.resolvedAt = stateTime;
    task.status = "RESOLVED";
  } else if (type === "TASK_REOPENED") {
    task.managerDecision = "REOPENED";
    task.reopenedAt = stateTime;
    task.status = "IN_PROGRESS";
  } else if (type === "TASK_CLOSED") {
    task.managerDecision = "CLOSED";
    task.status = "RESOLVED";
    task.verifiedAt = stateTime;
  } else if (type === "TASK_ADMIN_CLOSED") {
    task.closedAt = stateTime;
    task.status = "ADMIN_CLOSED";
  }
  return {
    attemptCount: 1,
    databaseNow,
    deliveryId: "delivery-id",
    event,
    outboxEventId: eventId,
    recipient: {
      active: true,
      id: recipientId,
      locationIds: [locationId],
      roles: type === "TASK_BLOCKED" ? ["EXECUTIVE_MANAGER"] : ["DIVISION_MANAGER"],
    },
    request: null,
    subscription: {
      active: true,
      auth: "auth-key",
      endpoint: "https://push.example/device",
      expirationTime: null,
      id: "subscription-id",
      p256dh: "public-key",
      userId: recipientId,
    },
    subscriptionId: "subscription-id",
    task: { dueAt: task.dueAt, task, updatedAt: stateTime },
  };
}

function requestSnapshot(
  kind: "APPROVAL_REQUEST" | "PROBLEM_REPORT" | "SUGGESTION",
  status: WorkRequestDto["status"] = kind === "PROBLEM_REPORT" ? "AWAITING_TRIAGE" : "SUBMITTED",
): StoredRequestSnapshot {
  return {
    request: {
      code: "BH-001",
      createdAt: stateTime,
      description: "Synthetic request",
      id: requestId,
      kind,
      locationId,
      reporterId: otherUserId,
      status,
      title: "Synthetic request",
      updatedAt: stateTime,
      ...(kind === "APPROVAL_REQUEST"
        ? { requestedDecision: "Approve synthetic request" }
        : kind === "SUGGESTION"
          ? { expectedBenefit: "Synthetic benefit" }
          : {}),
    },
  };
}

function requestSource(
  kind: "APPROVAL_REQUEST" | "PROBLEM_REPORT" | "SUGGESTION",
): LifecycleOutboxEvent {
  return {
    aggregateId: requestId,
    id: eventId,
    occurredAt: stateTime,
    payload: { kind, locationId },
    type: "request.created",
  };
}

function decisionSource(
  kind: "APPROVAL_REQUEST" | "SUGGESTION",
  decision: "ACCEPTED" | "APPROVED" | "REJECTED",
): LifecycleOutboxEvent {
  return {
    aggregateId: requestId,
    id: eventId,
    occurredAt: stateTime,
    payload: { decision, kind, locationId, reporterNotificationVersion: 1 },
    type: "request.review_decided",
  };
}

function validDecisionContext(
  kind: "APPROVAL_REQUEST" | "SUGGESTION",
  decision: "ACCEPTED" | "APPROVED" | "REJECTED",
): PushDeliveryContext {
  const source = decisionSource(kind, decision);
  const derived = derivePushPayload(source, otherUserId);
  if (!derived) throw new Error(`Cannot derive decision payload for ${kind}/${decision}.`);
  const request = requestSnapshot(kind, decision);
  return {
    independentAuthorityAllowed: true,
    attemptCount: 1,
    databaseNow,
    deliveryId: "delivery-id",
    event: derived.payload,
    outboxEventId: eventId,
    recipient: {
      active: true,
      id: otherUserId,
      locationIds: [locationId],
      roles: ["STAFF"],
    },
    request,
    subscription: {
      active: true,
      auth: "auth-key",
      endpoint: "https://push.example/device",
      expirationTime: null,
      id: "subscription-id",
      p256dh: "public-key",
      userId: otherUserId,
    },
    subscriptionId: "subscription-id",
    task: null,
  };
}

function pendingProblemSnapshot(): StoredRequestSnapshot {
  const snapshot = requestSnapshot("PROBLEM_REPORT", "AWAITING_ASSIGNMENT_APPROVAL");
  snapshot.request.assignmentProposal = {
    id: "84f652d3-12c0-4e31-8373-1a4785fb58f1",
    proposedAssigneeId: otherUserId,
    proposedAssigneeName: "Synthetic assignee",
    proposedAt: stateTime,
    proposedById: otherUserId,
    status: "PENDING",
  };
  return snapshot;
}

function validRequestContext(
  kind: "APPROVAL_REQUEST" | "PROBLEM_REPORT" | "SUGGESTION",
): PushDeliveryContext {
  const derived = derivePushPayload(requestSource(kind), recipientId);
  if (!derived) throw new Error(`Cannot derive request payload for ${kind}.`);
  return {
    independentAuthorityAllowed: true,
    attemptCount: 1,
    databaseNow,
    deliveryId: "delivery-id",
    event: derived.payload,
    outboxEventId: eventId,
    recipient: {
      active: true,
      id: recipientId,
      locationIds: [locationId],
      roles: kind === "PROBLEM_REPORT" ? ["EXECUTIVE_MANAGER"] : ["LOCATION_MANAGER"],
    },
    request: requestSnapshot(kind),
    subscription: {
      active: true,
      auth: "auth-key",
      endpoint: "https://push.example/device",
      expirationTime: null,
      id: "subscription-id",
      p256dh: "public-key",
      userId: recipientId,
    },
    subscriptionId: "subscription-id",
    task: null,
  };
}

function config(enabled = true): PushDeliveryConfig {
  return {
    batchSize: 50,
    enabled,
    leaseSeconds: 90,
    maxAttempts: 6,
    retryBaseSeconds: 30,
    retryMaxSeconds: 3_600,
    scanIntervalSeconds: 30,
    ttlSeconds: 300,
  } as PushDeliveryConfig;
}

function deliveryHarness(
  options: {
    attemptCount?: number;
    context?: PushDeliveryContext;
    enabled?: boolean;
    provider?: PushProviderError | number;
  } = {},
) {
  const context = options.context ?? validContext("TASK_ASSIGNED");
  const claim: ClaimedPushDelivery = {
    attemptCount: options.attemptCount ?? 1,
    deliveryId: context.deliveryId,
    event: context.event,
    outboxEventId: context.outboxEventId,
    subscriptionId: context.subscriptionId,
  };
  const repository = {
    canReadTask: vi.fn(async () => true),
    available: true,
    cancelDelivery: vi.fn(async () => undefined),
    claimDeliveries: vi.fn(async (): Promise<ClaimedPushDelivery[]> => [claim]),
    ensureCutoverMarker: vi.fn(async () => ({ id: eventId, occurredAt: stateTime })),
    findRequest: vi.fn(async (_requestId: string): Promise<StoredRequestSnapshot | null> => null),
    findTask: vi.fn(async (_taskId: string): Promise<StoredTaskSnapshot | null> => null),
    insertDerivedEvent: vi.fn(async () => undefined),
    listLifecycleEventsAfterCutover: vi.fn(async (): Promise<LifecycleOutboxEvent[]> => []),
    listPushEventsToMaterialize: vi.fn(async () => []),
    loadDeliveryContext: vi.fn(async () => context),
    markDeliverySent: vi.fn(async () => undefined),
    markLifecycleEventProcessed: vi.fn(async () => undefined),
    markPermanentFailure: vi.fn(async () => undefined),
    markProviderGone: vi.fn(async () => undefined),
    markPushEventPublishedIfTerminal: vi.fn(async () => true),
    materializeDeliveries: vi.fn(async () => 0),
    retryDelivery: vi.fn(async () => undefined),
    scanDeadlineSources: vi.fn(async () => 0),
    scanBlockageReviewSources: vi.fn(async () => 0),
  };
  const sender = {
    assertConfigured: vi.fn(),
    send: vi.fn(
      async (
        _subscription: StoredPushSubscription,
        _payload: PushPayload,
        _ttlSeconds: number,
      ): Promise<PushProviderResult> => {
        if (typeof options.provider === "object") throw options.provider;
        return { statusCode: options.provider ?? 201 };
      },
    ),
  };
  const recipients = {
    resolve: vi.fn(
      async (_source: LifecycleOutboxEvent, _snapshot: StoredTaskSnapshot): Promise<string[]> => [],
    ),
    resolveRequest: vi.fn(async (_snapshot: StoredRequestSnapshot): Promise<string[]> => []),
  };
  const service = new PushDeliveryService(
    new AuthorizationService(),
    config(options.enabled ?? true),
    recipients as unknown as PushRecipientResolver,
    repository as unknown as PushDeliveryRepository,
    sender as PushSender,
    () => 0,
  );
  return { claim, context, recipients, repository, sender, service };
}

describe('coordinated Push release drain',()=>{
  it('finishes an already claimed send, waits for its receipt and never claims another batch',async()=>{
    const h=deliveryHarness(),state=new ReleaseState();state.serve();h.service.attachRelease(state);
    let sent!:()=>void,entered!:()=>void;
    const sending=new Promise<void>(resolve=>{entered=resolve;});
    h.sender.send.mockImplementation(async()=>{entered();await new Promise<void>(resolve=>{sent=resolve;});return {statusCode:201};});
    const active=h.service.runOnce();await sending;
    expect(await state.drain(1)).toMatchObject({status:'INCOMPLETE'});
    await h.service.runOnce();expect(h.repository.claimDeliveries).toHaveBeenCalledTimes(1);
    sent();await active;expect(h.repository.markDeliverySent).toHaveBeenCalledOnce();
    expect(await state.drain()).toMatchObject({status:'COMPLETE'});await h.service.onApplicationShutdown();
  });
  it('a stop during scanning cannot enter the next claim stage',async()=>{
    const h=deliveryHarness(),state=new ReleaseState();h.service.attachRelease(state);
    let finish!:()=>void;
    h.repository.scanDeadlineSources.mockImplementation(async()=>{await new Promise<void>(resolve=>{finish=resolve;});return 0;});
    const active=h.service.runOnce();
    while(!finish)await Promise.resolve();state.beginDrain();finish();await active;
    expect(h.repository.claimDeliveries).not.toHaveBeenCalled();expect(await state.drain()).toMatchObject({status:'COMPLETE'});
  });
  it('unknown external delivery retains its lease, stops processing and fails the release gate without retry',async()=>{
    const h=deliveryHarness({provider:new Error('synthetic transport outcome unknown')}),state=new ReleaseState();
    h.repository.claimDeliveries.mockResolvedValue([h.claim,{...h.claim,deliveryId:'second-synthetic-claim'}]);
    h.service.attachRelease(state);await h.service.runOnce();await h.service.runOnce();
    expect(h.sender.send).toHaveBeenCalledOnce();expect(h.repository.retryDelivery).not.toHaveBeenCalled();
    expect(h.repository.markDeliverySent).not.toHaveBeenCalled();expect(h.repository.markPushEventPublishedIfTerminal).not.toHaveBeenCalled();
    expect(await state.drain()).toMatchObject({status:'INCOMPLETE',unresolved:1});
  });
});

describe("generic push event derivation", () => {
  it.each(sourceCases)("derives $pushType from $sourceType", (testCase) => {
    const derived = derivePushPayload(source(testCase), recipientId);

    expect(derived?.payload).toMatchObject({
      recipientUserId: recipientId,
      sourceEventId: eventId,
      taskId,
      type: testCase.pushType,
      v: 1,
    });
    expect(derived?.payload.url).toBe(
      `${testCase.pushType === "TASK_RESOLVED" ? "/inbox" : "/tasks"}?taskId=${taskId}`,
    );
    expect(parseDerivedPushPayload(derived?.payload)).toEqual(derived?.payload);
  });

  it.each([
    ["APPROVAL_REQUEST", "APPROVAL_REQUEST_SUBMITTED", "push.request.approval_submitted"],
    ["PROBLEM_REPORT", "PROBLEM_REPORT_SUBMITTED", "push.request.problem_submitted"],
    ["SUGGESTION", "SUGGESTION_SUBMITTED", "push.request.suggestion_submitted"],
  ] as const)("derives %s request review Push", (kind, pushType, eventType) => {
    const derived = derivePushPayload(requestSource(kind), recipientId);

    expect(derived).toMatchObject({
      eventType,
      payload: {
        recipientUserId: recipientId,
        requestId,
        sourceEventId: eventId,
        type: pushType,
        url: `/inbox?requestId=${requestId}`,
        v: 1,
      },
    });
    expect(parseDerivedPushPayload(derived?.payload)).toEqual(derived?.payload);
  });

  it("does not derive reporter Push from pre-feature review decisions", () => {
    const historical = decisionSource("APPROVAL_REQUEST", "APPROVED");
    delete historical.payload.reporterNotificationVersion;
    expect(derivePushPayload(historical, otherUserId)).toBeNull();
  });

  it.each([
    ["APPROVAL_REQUEST", "APPROVED", "APPROVAL_REQUEST_APPROVED", "push.request.approval_approved"],
    ["APPROVAL_REQUEST", "REJECTED", "APPROVAL_REQUEST_REJECTED", "push.request.approval_rejected"],
    ["SUGGESTION", "ACCEPTED", "SUGGESTION_ACCEPTED", "push.request.suggestion_accepted"],
    ["SUGGESTION", "REJECTED", "SUGGESTION_REJECTED", "push.request.suggestion_rejected"],
  ] as const)("derives the %s/%s reporter decision Push", (kind, decision, pushType, eventType) => {
    const derived = derivePushPayload(decisionSource(kind, decision), otherUserId);

    expect(derived).toMatchObject({
      eventType,
      payload: {
        recipientUserId: otherUserId,
        requestId,
        sourceEventId: eventId,
        type: pushType,
        url: `/inbox?requestId=${requestId}`,
        v: 1,
      },
    });
    expect(parseDerivedPushPayload(derived?.payload)).toEqual(derived?.payload);
  });

  it.each([
    "TASK_ACKNOWLEDGED", "TASK_STARTED", "TASK_CONVERSATION_MESSAGE",
  ] as const)("parses only the exact private intent and route for %s", (type) => {
    const payload: DerivedPushEventPayload = {
      v: 1, type, sourceEventId: eventId, recipientUserId: recipientId, taskId,
      url: `/tasks?taskId=${taskId}${type === "TASK_CONVERSATION_MESSAGE" ? "&conversation=1" : ""}`,
      expected: { kind: "TASK_NOTICE", expiresAt: dueAt },
    };
    expect(parseDerivedPushPayload(payload)).toEqual(payload);
    expect(parseDerivedPushPayload({ ...payload, expected: { kind: "TASK_NOTICE", expiresAt: "invalid" } })).toBeNull();
    expect(parseDerivedPushPayload({ ...payload, expected: { ...payload.expected, message: "Private" } })).toBeNull();
    expect(parseDerivedPushPayload({ ...payload, expected: { kind: "ASSIGNMENT", assigneeId: recipientId, taskUpdatedAt: stateTime } })).toBeNull();
    expect(parseDerivedPushPayload({ ...payload, type: "TASK_ASSIGNED" })).toBeNull();
    expect(parseDerivedPushPayload({ ...payload, url: payload.url + "&unexpected=1" })).toBeNull();
    expect(parseDerivedPushPayload({ ...payload, authorName: "Private" })).toBeNull();
  });

  it("rejects internal payload drift and unexpected fields", () => {
    const firstCase = sourceCases[0];
    if (!firstCase) throw new Error("Missing assignment test case.");
    const result = derivePushPayload(source(firstCase), recipientId);
    if (!result) throw new Error("Cannot derive assignment test payload.");
    const derived = result.payload;
    expect(parseDerivedPushPayload({ ...derived, secret: "no" })).toBeNull();
    expect(parseDerivedPushPayload({ ...derived, url: `/admin?taskId=${taskId}` })).toBeNull();
    expect(
      derivePushPayload({ ...source(sourceCases[0]!), id: "invalid" }, recipientId),
    ).toBeNull();
  });
});

describe("push delivery revalidation", () => {
  const authorization = new AuthorizationService();

  it.each(sourceCases.map((testCase) => testCase.pushType))(
    "accepts unchanged fresh state for %s",
    (type) => {
      expect(revalidationFailure(validContext(type), authorization)).toBeNull();
    },
  );

  it.each(["APPROVAL_REQUEST", "SUGGESTION"] as const)(
    "accepts an authorized %s while it remains SUBMITTED",
    (kind) => {
      expect(revalidationFailure(validRequestContext(kind), authorization)).toBeNull();
    },
  );

  it.each([
    ["APPROVAL_REQUEST", "APPROVED"],
    ["APPROVAL_REQUEST", "REJECTED"],
    ["SUGGESTION", "ACCEPTED"],
    ["SUGGESTION", "REJECTED"],
  ] as const)("accepts an unchanged %s/%s reporter decision", (kind, decision) => {
    expect(revalidationFailure(validDecisionContext(kind, decision), authorization)).toBeNull();
  });

  it("cancels a reporter decision for an unrelated recipient", () => {
    const context = validDecisionContext("APPROVAL_REQUEST", "APPROVED");
    context.request!.request.reporterId = recipientId;
    expect(revalidationFailure(context, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");
  });

  it("accepts an authorized PROBLEM_REPORT while assignment attention is required", () => {
    expect(revalidationFailure(validRequestContext("PROBLEM_REPORT"), authorization)).toBeNull();

    const pendingContext = validRequestContext("PROBLEM_REPORT");
    pendingContext.request = pendingProblemSnapshot();
    expect(revalidationFailure(pendingContext, authorization)).toBeNull();
  });

  it("cancels a PROBLEM_REPORT Push after the request is no longer actionable", () => {
    const context = validRequestContext("PROBLEM_REPORT");
    context.request = pendingProblemSnapshot();
    context.request.request.status = "CLOSED";

    expect(revalidationFailure(context, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");
  });

  it("cancels a PROBLEM_REPORT Push for an unauthorized or cross-location recipient", () => {
    const unauthorized = validRequestContext("PROBLEM_REPORT");
    if (!unauthorized.recipient) throw new Error("Missing test recipient.");
    unauthorized.recipient.roles = ["LOCATION_MANAGER"];
    unauthorized.independentAuthorityAllowed = false; // no current location-wide scope
    expect(revalidationFailure(unauthorized, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");

    const crossLocation = validRequestContext("PROBLEM_REPORT");
    if (!crossLocation.recipient) throw new Error("Missing test recipient.");
    crossLocation.recipient.locationIds = ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a02"];
    expect(revalidationFailure(crossLocation, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");
  });

  it("cancels the initial request Push after takeover", () => {
    const context = validRequestContext("SUGGESTION");
    context.request = requestSnapshot("SUGGESTION", "IN_REVIEW");

    expect(revalidationFailure(context, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");
  });

  it("cancels request Push for an unauthorized or cross-location recipient", () => {
    const unauthorized = validRequestContext("APPROVAL_REQUEST");
    unauthorized.recipient!.roles = ["STAFF"];
    expect(revalidationFailure(unauthorized, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");

    const crossLocation = validRequestContext("APPROVAL_REQUEST");
    crossLocation.recipient!.locationIds = ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a02"];
    expect(revalidationFailure(crossLocation, authorization)).toBe("REQUEST_REVIEW_STATE_CHANGED");
  });

  const stateDriftCases: Array<[TaskPushNotificationType, (context: PushDeliveryContext) => void]> =
    [
      [
        "TASK_ASSIGNED",
        (context) => {
          context.task!.task.assigneeId = otherUserId;
        },
      ],
      [
        "TASK_REASSIGNED",
        (context) => {
          context.task!.task.status = "ACKNOWLEDGED";
        },
      ],
      [
        "TASK_DEADLINE_UPDATED",
        (context) => {
          if (context.task) context.task.updatedAt = "2026-08-17T10:01:00.000Z";
        },
      ],
      [
        "TASK_RESUME_PLAN_CONFIRMED",
        (context) => {
          if (context.task) context.task.task.assigneeId = otherUserId;
        },
      ],
      [
        "TASK_DEADLINE_OVERDUE",
        (context) => {
          context.task!.task.dueAt = "2026-08-17T10:06:00.000Z";
        },
      ],
      [
        "TASK_BLOCKED",
        (context) => {
          context.task!.task.status = "IN_PROGRESS";
        },
      ],
      [
        "TASK_BLOCKAGE_REVIEW_SCHEDULED",
        (context) => {
          if (context.task) context.task.task.blockedReviewAt = dueAt;
        },
      ],
      [
        "TASK_BLOCKAGE_REVIEW_DUE",
        (context) => {
          if (context.task) context.task.task.status = "IN_PROGRESS";
        },
      ],
      [
        "TASK_RESUMED",
        (context) => {
          if (!context.task) throw new Error("Missing test task.");
          context.task.task.dueAt = "2026-08-17T10:06:00.000Z";
        },
      ],
      [
        "TASK_RESOLVED",
        (context) => {
          context.task!.task.managerDecision = "CLOSED";
        },
      ],
      [
        "TASK_REOPENED",
        (context) => {
          context.task!.task.managerDecision = undefined;
        },
      ],
      [
        "TASK_CLOSED",
        (context) => {
          context.task!.task.verifiedAt = "2026-08-17T10:01:00.000Z";
        },
      ],
      [
        "TASK_ADMIN_CLOSED",
        (context) => {
          context.task!.task.status = "BLOCKED";
        },
      ],
    ];

  it.each(stateDriftCases)("cancels %s when the expected state changes", (type, mutate) => {
    const context = validContext(type);
    mutate(context);
    expect(revalidationFailure(context, authorization)).not.toBeNull();
  });

  it.each(["STATUS", "ASSIGNEE", "DUE_AT", "UPDATED_AT"] as const)(
    "cancels confirmed resume-plan delivery after %s drift",
    (drift) => {
      const context = validContext("TASK_RESUME_PLAN_CONFIRMED");
      if (!context.task) throw new Error("Missing test task.");
      if (drift === "STATUS") context.task.task.status = "BLOCKED";
      if (drift === "ASSIGNEE") context.task.task.assigneeId = otherUserId;
      if (drift === "DUE_AT") context.task.task.dueAt = "2026-08-17T10:06:00.000Z";
      if (drift === "UPDATED_AT") context.task.updatedAt = "2026-08-17T10:01:00.000Z";

      expect(revalidationFailure(context, authorization)).toBe("RESUME_PLAN_STATE_CHANGED");
    },
  );

  it.each(["STATUS", "ASSIGNEE", "BLOCKED_AT", "REVIEW_AT"] as const)(
    "cancels executor scheduled-review delivery after %s drift",
    (drift) => {
      const context = validContext("TASK_BLOCKAGE_REVIEW_SCHEDULED");
      if (!context.task) throw new Error("Missing test task.");
      if (drift === "STATUS") context.task.task.status = "IN_PROGRESS";
      if (drift === "ASSIGNEE") context.task.task.assigneeId = otherUserId;
      if (drift === "BLOCKED_AT") context.task.task.blockedAt = dueAt;
      if (drift === "REVIEW_AT") context.task.task.blockedReviewAt = dueAt;
      expect(revalidationFailure(context, authorization)).toBe(
        "BLOCKAGE_REVIEW_STATE_CHANGED",
      );
    },
  );

  it.each(["STATUS", "BLOCKED_AT", "REVIEW_AT", "NOT_DUE", "ROLE", "LOCATION"] as const)(
    "cancels manager due-review delivery after %s drift",
    (drift) => {
      const context = validContext("TASK_BLOCKAGE_REVIEW_DUE");
      if (!context.task || !context.recipient) throw new Error("Missing due-review context.");
      if (drift === "STATUS") context.task.task.status = "IN_PROGRESS";
      if (drift === "BLOCKED_AT") context.task.task.blockedAt = dueAt;
      if (drift === "REVIEW_AT") context.task.task.blockedReviewAt = blockedReviewAt;
      if (drift === "NOT_DUE") context.databaseNow = stateTime;
      if (drift === "ROLE") context.recipient.roles = ["LOCATION_MANAGER"];
      if (drift === "LOCATION") context.recipient.locationIds = [];
      expect(revalidationFailure(context, authorization)).toBe(
        "BLOCKAGE_REVIEW_STATE_CHANGED",
      );
    },
  );

  it("cancels due-review delivery for an inactive manager", () => {
    const context = validContext("TASK_BLOCKAGE_REVIEW_DUE");
    if (!context.recipient) throw new Error("Missing due-review recipient.");
    context.recipient.active = false;
    expect(revalidationFailure(context, authorization)).toBe("RECIPIENT_INACTIVE");
  });

  it("uses database time for overdue and subscription expiration checks", () => {
    const context = validContext("TASK_DEADLINE_OVERDUE");
    context.databaseNow = "2026-08-17T10:04:00.000Z";
    expect(revalidationFailure(context, authorization)).toBe("DEADLINE_STATE_CHANGED");

    context.databaseNow = databaseNow;
    context.subscription!.expirationTime = "2026-08-17T10:09:00.000Z";
    expect(revalidationFailure(context, authorization)).toBe("SUBSCRIPTION_EXPIRED");
  });

  it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"] as const)(
    "accepts an unchanged overdue deadline while task is %s",
    (status) => {
      const context = validContext("TASK_DEADLINE_OVERDUE");
      context.task!.task.status = status;
      expect(revalidationFailure(context, authorization)).toBeNull();
    },
  );

  it.each(["BLOCKED", "RESOLVED", "ADMIN_CLOSED"] as const)(
    "cancels an overdue notification after task becomes %s",
    (status) => {
      const context = validContext("TASK_DEADLINE_OVERDUE");
      context.task!.task.status = status;
      expect(revalidationFailure(context, authorization)).toBe("DEADLINE_STATE_CHANGED");
    },
  );

  it("cancels an overdue notification if dueAt disappears", () => {
    const context = validContext("TASK_DEADLINE_OVERDUE");
    context.task!.task.dueAt = undefined;
    expect(revalidationFailure(context, authorization)).toBe("DEADLINE_STATE_CHANGED");
  });

  it("revalidates RESUME against authorization, status, dueAt and task version", () => {
    const valid = validContext("TASK_RESUMED");
    expect(revalidationFailure(valid, authorization)).toBeNull();

    const unauthorized = validContext("TASK_RESUMED");
    if (!unauthorized.recipient) throw new Error("Missing test recipient.");
    unauthorized.recipient.roles = ["STAFF"];
    expect(revalidationFailure(unauthorized, authorization)).toBe("RESUME_STATE_CHANGED");

    const staleStatus = validContext("TASK_RESUMED");
    if (!staleStatus.task) throw new Error("Missing test task.");
    staleStatus.task.task.status = "BLOCKED";
    expect(revalidationFailure(staleStatus, authorization)).toBe("RESUME_STATE_CHANGED");

    const staleVersion = validContext("TASK_RESUMED");
    if (!staleVersion.task) throw new Error("Missing test task.");
    staleVersion.task.updatedAt = "2026-08-17T10:01:00.000Z";
    expect(revalidationFailure(staleVersion, authorization)).toBe("RESUME_STATE_CHANGED");
  });

  const commonFailureCases: Array<[string, string, (context: PushDeliveryContext) => void]> = [
    [
      "missing task",
      "TASK_NOT_FOUND",
      (context) => {
        context.task = null;
      },
    ],
    [
      "inactive recipient",
      "RECIPIENT_INACTIVE",
      (context) => {
        context.recipient!.active = false;
      },
    ],
    [
      "inactive subscription",
      "SUBSCRIPTION_INACTIVE",
      (context) => {
        context.subscription!.active = false;
      },
    ],
    [
      "owner mismatch",
      "SUBSCRIPTION_OWNER_MISMATCH",
      (context) => {
        context.subscription!.userId = otherUserId;
      },
    ],
  ];

  it.each(commonFailureCases)("rejects common state: %s", (_label, reason, mutate) => {
    const context = validContext("TASK_ASSIGNED");
    mutate(context);
    expect(revalidationFailure(context, authorization)).toBe(reason);
  });
});

describe("PushDeliveryService orchestration", () => {
  it("keeps the immediate scan outside Commercial protected mode", async () => {
    const h = deliveryHarness();
    const run = vi.spyOn(h.service, "runOnce").mockResolvedValue();
    await h.service.onApplicationBootstrap();
    expect(run).toHaveBeenCalledTimes(1);
    await h.service.onApplicationShutdown();
  });

  it("starts the Commercial timer after listen and logs a failed scan", async () => {
    vi.useFakeTimers();
    const h = deliveryHarness();
    Object.assign((h.service as unknown as { config: object }).config, { deferInitialScan: true, scanIntervalSeconds: 1 });
    const run = vi.spyOn(h.service, "runOnce").mockRejectedValue(new Error("synthetic failure"));
    const log = vi.spyOn((h.service as unknown as { logger: { error: (message: string) => void } }).logger, "error").mockImplementation(() => {});
    try {
      await h.service.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(3000);
      expect(run).not.toHaveBeenCalled();
      h.service.startAfterListen();
      await vi.advanceTimersByTimeAsync(1000);
      expect(run).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledTimes(1);
    } finally { await h.service.onApplicationShutdown(); vi.useRealTimers(); }
  });
  it("performs zero cutover, scan, producer, worker or sends when disabled", async () => {
    const harness = deliveryHarness({ enabled: false });
    await harness.service.onApplicationBootstrap();
    await harness.service.runOnce();

    expect(harness.repository.ensureCutoverMarker).not.toHaveBeenCalled();
    expect(harness.repository.scanDeadlineSources).not.toHaveBeenCalled();
    expect(harness.repository.claimDeliveries).not.toHaveBeenCalled();
    expect(harness.sender.assertConfigured).not.toHaveBeenCalled();
    expect(harness.sender.send).not.toHaveBeenCalled();
  });

  it("produces only lifecycle events returned after cutover and deduplicates recipients", async () => {
    const harness = deliveryHarness();
    const lifecycle = source(sourceCases[0]!);
    harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
    harness.repository.findTask.mockResolvedValueOnce(validContext("TASK_ASSIGNED").task);
    harness.recipients.resolve.mockResolvedValueOnce([recipientId, recipientId]);
    harness.repository.claimDeliveries.mockResolvedValueOnce([]);

    await harness.service.runOnce();

    expect(harness.repository.listLifecycleEventsAfterCutover).toHaveBeenCalledWith(
      { id: eventId, occurredAt: stateTime },
      50,
    );
    expect(harness.repository.insertDerivedEvent).toHaveBeenCalledTimes(1);
    expect(harness.repository.markLifecycleEventProcessed).toHaveBeenCalledWith(lifecycle.id, {
      id: eventId,
      occurredAt: stateTime,
    });
  });

  it.each(["APPROVAL_REQUEST", "PROBLEM_REPORT", "SUGGESTION"] as const)(
    "produces one derived event per authorized manager for actionable %s",
    async (kind) => {
      const harness = deliveryHarness();
      const lifecycle = requestSource(kind);
      harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
      harness.repository.findRequest.mockResolvedValueOnce(requestSnapshot(kind));
      harness.recipients.resolveRequest.mockResolvedValueOnce([recipientId, recipientId]);
      harness.repository.claimDeliveries.mockResolvedValueOnce([]);

      await harness.service.runOnce();

      expect(harness.recipients.resolveRequest).toHaveBeenCalledTimes(1);
      expect(harness.repository.insertDerivedEvent).toHaveBeenCalledTimes(1);
      expect(harness.repository.insertDerivedEvent).toHaveBeenCalledWith(
        lifecycle,
        recipientId,
        kind === "APPROVAL_REQUEST"
          ? "push.request.approval_submitted"
          : kind === "PROBLEM_REPORT"
            ? "push.request.problem_submitted"
            : "push.request.suggestion_submitted",
        expect.objectContaining({
          requestId,
          type:
            kind === "APPROVAL_REQUEST"
              ? "APPROVAL_REQUEST_SUBMITTED"
              : kind === "PROBLEM_REPORT"
                ? "PROBLEM_REPORT_SUBMITTED"
                : "SUGGESTION_SUBMITTED",
        }),
      );
      expect(harness.repository.markLifecycleEventProcessed).toHaveBeenCalledWith(
        lifecycle.id,
        expect.any(Object),
      );
      expect(harness.recipients.resolve).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["APPROVAL_REQUEST", "APPROVED", "push.request.approval_approved"],
    ["APPROVAL_REQUEST", "REJECTED", "push.request.approval_rejected"],
    ["SUGGESTION", "ACCEPTED", "push.request.suggestion_accepted"],
    ["SUGGESTION", "REJECTED", "push.request.suggestion_rejected"],
  ] as const)(
    "produces exactly one reporter event for %s/%s",
    async (kind, decision, eventType) => {
      const harness = deliveryHarness();
      const lifecycle = decisionSource(kind, decision);
      harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
      harness.repository.findRequest.mockResolvedValueOnce(requestSnapshot(kind, decision));
      harness.recipients.resolveRequest.mockResolvedValueOnce([otherUserId, otherUserId]);
      harness.repository.claimDeliveries.mockResolvedValueOnce([]);

      await harness.service.runOnce();

      expect(harness.recipients.resolveRequest).toHaveBeenCalledWith(
        lifecycle,
        expect.objectContaining({ request: expect.objectContaining({ reporterId: otherUserId }) }),
      );
      expect(harness.repository.insertDerivedEvent).toHaveBeenCalledTimes(1);
      expect(harness.repository.insertDerivedEvent).toHaveBeenCalledWith(
        lifecycle,
        otherUserId,
        eventType,
        expect.objectContaining({ requestId, recipientUserId: otherUserId }),
      );
    },
  );

  it("produces PROBLEM_REPORT Push while an assignment proposal is pending", async () => {
    const harness = deliveryHarness();
    const lifecycle = requestSource("PROBLEM_REPORT");
    harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
    harness.repository.findRequest.mockResolvedValueOnce(pendingProblemSnapshot());
    harness.recipients.resolveRequest.mockResolvedValueOnce([recipientId]);
    harness.repository.claimDeliveries.mockResolvedValueOnce([]);

    await harness.service.runOnce();

    expect(harness.repository.insertDerivedEvent).toHaveBeenCalledWith(
      lifecycle,
      recipientId,
      "push.request.problem_submitted",
      expect.objectContaining({ type: "PROBLEM_REPORT_SUBMITTED" }),
    );
  });

  it("publishes without producing Push when request was taken before processing", async () => {
    const harness = deliveryHarness();
    const lifecycle = requestSource("APPROVAL_REQUEST");
    harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
    harness.repository.findRequest.mockResolvedValueOnce(
      requestSnapshot("APPROVAL_REQUEST", "IN_REVIEW"),
    );
    harness.repository.claimDeliveries.mockResolvedValueOnce([]);

    await harness.service.runOnce();

    expect(harness.recipients.resolveRequest).not.toHaveBeenCalled();
    expect(harness.repository.insertDerivedEvent).not.toHaveBeenCalled();
    expect(harness.repository.markLifecycleEventProcessed).toHaveBeenCalledWith(
      lifecycle.id,
      expect.any(Object),
    );
  });

  it.each(["CLOSED", "RESOLVED"] as const)(
    "publishes a stale PROBLEM_REPORT source without producing Push when status is %s",
    async (status) => {
      const harness = deliveryHarness();
      const lifecycle = requestSource("PROBLEM_REPORT");
      harness.repository.listLifecycleEventsAfterCutover.mockResolvedValueOnce([lifecycle]);
      const staleRequest = pendingProblemSnapshot();
      staleRequest.request.status = status;
      harness.repository.findRequest.mockResolvedValueOnce(staleRequest);
      harness.repository.claimDeliveries.mockResolvedValueOnce([]);

      await harness.service.runOnce();

      expect(harness.recipients.resolveRequest).not.toHaveBeenCalled();
      expect(harness.repository.insertDerivedEvent).not.toHaveBeenCalled();
      expect(harness.repository.markLifecycleEventProcessed).toHaveBeenCalledWith(
        lifecycle.id,
        expect.any(Object),
      );
    },
  );

  it("sends the privacy-safe request payload without changing task delivery", async () => {
    const context = validRequestContext("SUGGESTION");
    const harness = deliveryHarness({ context, provider: 201 });

    await harness.service.runOnce();

    expect(harness.sender.send).toHaveBeenCalledWith(
      context.subscription,
      {
        eventId,
        requestId,
        type: "SUGGESTION_SUBMITTED",
        url: `/inbox?requestId=${requestId}`,
        v: 1,
      },
      300,
    );
  });

  it("sends a privacy-safe reporter decision with the existing Inbox target", async () => {
    const context = validDecisionContext("SUGGESTION", "REJECTED");
    const harness = deliveryHarness({ context, provider: 201 });

    await harness.service.runOnce();

    expect(harness.sender.send).toHaveBeenCalledWith(
      context.subscription,
      {
        eventId,
        requestId,
        type: "SUGGESTION_REJECTED",
        url: `/inbox?requestId=${requestId}`,
        v: 1,
      },
      300,
    );
    expect(JSON.stringify(harness.sender.send.mock.calls[0]?.[1])).not.toMatch(
      /description|expectedBenefit|requestedDecision|reporterId|recipientUserId/i,
    );
  });

  it("cancels stale deliveries before any provider call", async () => {
    const context = validContext("TASK_ASSIGNED");
    context.task!.task.status = "ACKNOWLEDGED";
    const harness = deliveryHarness({ context });

    await harness.service.runOnce();

    expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(
      context.deliveryId,
      expect.any(String),
      "ASSIGNMENT_CHANGED",
    );
    expect(harness.sender.send).not.toHaveBeenCalled();
  });

  it("cancels an invalid internal push event before loading task or calling the provider", async () => {
    const context = validContext("TASK_ASSIGNED");
    context.event = { ...context.event, unexpected: true } as unknown as DerivedPushEventPayload;
    const harness = deliveryHarness({ context });

    await harness.service.runOnce();

    expect(harness.repository.cancelDelivery).toHaveBeenCalledWith(
      context.deliveryId,
      expect.any(String),
      "INVALID_PUSH_EVENT",
    );
    expect(harness.repository.loadDeliveryContext).not.toHaveBeenCalled();
    expect(harness.sender.send).not.toHaveBeenCalled();
  });

  it("sends only the privacy-safe public payload and marks 2xx as sent", async () => {
    const harness = deliveryHarness({ provider: 201 });
    await harness.service.runOnce();

    expect(harness.sender.send).toHaveBeenCalledWith(
      harness.context.subscription,
      {
        eventId,
        taskId,
        type: "TASK_ASSIGNED",
        url: `/tasks?taskId=${taskId}`,
        v: 1,
      },
      300,
    );
    const serialized = JSON.stringify(harness.sender.send.mock.calls[0]?.[1]);
    expect(serialized).not.toMatch(/recipientUserId|expected|jwt|pin|username|description/i);
    expect(harness.repository.markDeliverySent).toHaveBeenCalled();
  });

  it("sends the confirmed resume deadline only to the confirmation payload", async () => {
    const context = validContext("TASK_RESUME_PLAN_CONFIRMED");
    const harness = deliveryHarness({ context, provider: 201 });

    await harness.service.runOnce();

    expect(harness.sender.send).toHaveBeenCalledWith(
      context.subscription,
      {
        dueAt,
        eventId,
        taskId,
        type: "TASK_RESUME_PLAN_CONFIRMED",
        url: `/tasks?taskId=${taskId}`,
        v: 1,
      },
      300,
    );
  });

  it.each([404, 410])("deactivates provider-gone subscriptions for HTTP %s", async (statusCode) => {
    const harness = deliveryHarness({ provider: statusCode });
    await harness.service.runOnce();
    expect(harness.repository.markProviderGone).toHaveBeenCalledWith(
      "delivery-id",
      "subscription-id",
      expect.any(String),
      statusCode,
    );
  });

  it.each([408, 500, 503])(
    "retries HTTP %s with bounded exponential jitter",
    async (statusCode) => {
      const harness = deliveryHarness({ provider: statusCode });
      await harness.service.runOnce();
      expect(harness.repository.retryDelivery).toHaveBeenCalledWith(
        "delivery-id",
        "subscription-id",
        expect.any(String),
        15,
        statusCode,
        `HTTP_${statusCode}`,
      );
    },
  );

  it("respects a valid Retry-After for HTTP 429", async () => {
    const provider = Object.assign(new Error("rate limited"), {
      headers: { "retry-after": "120" },
      statusCode: 429,
    });
    const harness = deliveryHarness({ provider });
    await harness.service.runOnce();
    expect(harness.repository.retryDelivery).toHaveBeenCalledWith(
      "delivery-id",
      "subscription-id",
      expect.any(String),
      120,
      429,
      "HTTP_429",
    );
  });

  it("retries network failures without logging provider secrets", async () => {
    const harness = deliveryHarness({ provider: new Error("network") });
    await harness.service.runOnce();
    expect(harness.repository.retryDelivery).toHaveBeenCalledWith(
      "delivery-id",
      "subscription-id",
      expect.any(String),
      15,
      null,
      "NETWORK_ERROR",
    );
  });

  it("makes other 4xx permanent without disabling the subscription", async () => {
    const harness = deliveryHarness({ provider: 400 });
    await harness.service.runOnce();
    expect(harness.repository.markPermanentFailure).toHaveBeenCalledWith(
      "delivery-id",
      "subscription-id",
      expect.any(String),
      400,
      "HTTP_400",
    );
    expect(harness.repository.markProviderGone).not.toHaveBeenCalled();
  });

  it("stops retrying at max attempts", async () => {
    const harness = deliveryHarness({ attemptCount: 6, provider: 500 });
    await harness.service.runOnce();
    expect(harness.repository.markPermanentFailure).toHaveBeenCalledWith(
      "delivery-id",
      "subscription-id",
      expect.any(String),
      500,
      "MAX_ATTEMPTS",
    );
    expect(harness.repository.retryDelivery).not.toHaveBeenCalled();
  });

  it("caps retry delay and keeps deterministic jitter injectable", () => {
    expect(retryDelaySeconds(10, 30, 3_600, () => 1)).toBe(3_600);
    expect(retryDelaySeconds(1, 30, 3_600, () => 0)).toBe(15);
  });
});


describe("justification request Push dispatch", () => {
  function harness() {
    const context = validContext("TASK_ASSIGNED");
    context.event = { ...context.event, taskId, sourceEventId: requestId, type: "TASK_JUSTIFICATION_REQUESTED",
      expected: { kind: "JUSTIFICATION_PENDING", assigneeId: recipientId,
        assignmentCycleId: eventId, justificationRequestId: requestId } };
    const h = deliveryHarness({ context });
    Object.assign(h.repository, {
      withGuardedTaskDelivery: vi.fn(async (_claim, work) => { await work(h.repository); return true; }),
      markGuardedDispatchStarted: vi.fn(async () => true),
    });
    return h;
  }
  it("sends only a generic task deep link after locked eligibility validation", async () => {
    const h = harness();
    await h.service.runOnce();
    expect(h.sender.send).toHaveBeenCalledTimes(1);
    expect(h.sender.send.mock.calls[0]?.[1]).toEqual({ v: 1, eventId, taskId,
      type: "TASK_JUSTIFICATION_REQUESTED", url: `/tasks?taskId=${taskId}` });
    expect(h.repository.markDeliverySent).toHaveBeenCalled();
  });
  it("never sends when the request/cycle eligibility check fails", async () => {
    const h = harness();
    (h.repository as unknown as { withGuardedTaskDelivery: ReturnType<typeof vi.fn> }).withGuardedTaskDelivery.mockResolvedValue(false);
    await h.service.runOnce();
    expect(h.sender.send).not.toHaveBeenCalled();
    expect(h.repository.cancelDelivery).toHaveBeenCalled();
  });
  it("rechecks canonical Task access immediately before sending", async () => {
    const h = harness(); h.repository.canReadTask.mockResolvedValue(false);
    await h.service.runOnce();
    expect(h.sender.send).not.toHaveBeenCalled();
    expect(h.repository.cancelDelivery).toHaveBeenCalledWith(expect.any(String), expect.any(String), "TASK_READ_FORBIDDEN");
  });
  it("rejects forged recipient, request identity and mismatched event kinds", () => {
    const h = harness(), e = h.context.event;
    expect(parseDerivedPushPayload(e)).toEqual(e);
    expect(parseDerivedPushPayload({ ...e, recipientUserId: otherUserId })).toBeNull();
    expect(parseDerivedPushPayload({ ...e, sourceEventId: eventId })).toBeNull();
    expect(parseDerivedPushPayload({ ...e, type: "TASK_ASSIGNED" })).toBeNull();
  });
  it("suppresses inactive users and missing/expired subscriptions", async () => {
    for (const mutate of [
      (c: PushDeliveryContext) => { c.recipient!.active = false; },
      (c: PushDeliveryContext) => { c.subscription = null; },
      (c: PushDeliveryContext) => { c.subscription!.expirationTime = stateTime; },
    ]) { const h = harness(); mutate(h.context); await h.service.runOnce(); expect(h.sender.send).not.toHaveBeenCalled(); }
  });
});
