import { randomUUID } from "node:crypto";
import { scanAssignmentReminders } from "../work-requests/task-assignment-notifications";
import type { RoleCode, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import {
  readableTaskIds,
  TASK_CONVERSATION_PARTICIPANT_SQL,
  TASK_MANAGEMENT_READ_SQL,
} from "../authorization/task-read.policy";
import {
  INDEPENDENT_PROBLEM_DIVISION_SQL, INDEPENDENT_REQUEST_MANAGER_SQL, INDEPENDENT_REQUEST_SCOPE_SQL,
  independentRequestAccess, problemTriageAuthority,
} from "../authorization/independent-request.policy";
import { canDecideLinkedApproval } from "../work-requests/linked-approvals.policy";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import {
  type ClaimedPushDelivery,
  type DerivedPushEventPayload,
  type DerivedPushEventType,
  derivedPushEventTypes,
  personalTaskPushEventTypes,
  type LifecycleOutboxEvent,
  lifecyclePushEventTypes,
  type PushCutoverMarker,
  type PushDeliveryContext,
  type PushRecipient,
  type StoredPushSubscription,
  type StoredRequestSnapshot,
  type StoredTaskSnapshot,
} from "./push-delivery.types";

interface CutoverRow extends QueryResultRow {
  id: string;
  occurred_at: Date | string;
}

export interface OutboxRow extends QueryResultRow {
  aggregate_id: string;
  event_type: string;
  id: string;
  occurred_at: Date | string;
  payload: Record<string, unknown>;
}

interface TaskRow extends QueryResultRow {
  blocked_review_at: Date | string | null;
  due_at: Date | string | null;
  payload: TaskDto;
  updated_at: Date | string;
}

interface RequestRow extends QueryResultRow {
  payload: WorkRequestDto;
}

interface DeadlineTaskRow extends TaskRow {
  assignee_id: string;
  id: string;
}

interface BlockageReviewTaskRow extends TaskRow {
  assignee_id: string;
  id: string;
  source_request_id: string;
}

interface UserRow extends QueryResultRow {
  active: boolean;
  id: string;
  location_ids: string[];
  roles: RoleCode[];
}

interface SubscriptionRow extends QueryResultRow {
  active: boolean;
  endpoint: string;
  expiration_time: Date | string | null;
  id: string;
  payload: { keys?: { auth?: string; p256dh?: string } };
  user_id: string;
}

interface ClaimedRow extends QueryResultRow {
  attempt_count: number;
  delivery_id: string;
  outbox_event_id: string;
  payload: DerivedPushEventPayload;
  subscription_id: string;
}

interface BooleanRow extends QueryResultRow {
  value: boolean;
}

interface TimestampRow extends QueryResultRow {
  value: Date | string;
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function sameTimestamp(left: string | undefined, right: string): boolean {
  return Boolean(left && Date.parse(left) === Date.parse(right));
}

function taskFromRow(row: TaskRow): StoredTaskSnapshot {
  const { dueAt: _ignoredPayloadDueAt, ...payload } = row.payload;
  const dueAt = row.due_at ? iso(row.due_at) : undefined;
  const blockedReviewAt = row.blocked_review_at ? iso(row.blocked_review_at) : null;
  const task: TaskDto = dueAt ? { ...payload, blockedReviewAt, dueAt } : { ...payload, blockedReviewAt };
  return { dueAt, task, updatedAt: iso(row.updated_at) };
}

function subscriptionFromRow(row: SubscriptionRow): StoredPushSubscription {
  return {
    active: row.active,
    auth: row.payload.keys?.auth ?? "",
    endpoint: row.endpoint,
    expirationTime: row.expiration_time ? iso(row.expiration_time) : null,
    id: row.id,
    p256dh: row.payload.keys?.p256dh ?? "",
    userId: row.user_id,
  };
}

const guardedTaskPushEventTypes = [
  "push.communication.message",
  "push.request.problem_triage_submitted",
  "push.request.problem_redirected",
  "push.task.assignment_cycle",
  "push.task.unacknowledged_reminder",
  "push.task.justification_requested",
  ...Object.values(personalTaskPushEventTypes),
];

@Injectable()
export class PushDeliveryRepository {
  async scanAssignmentReminders(): Promise<void> {
    await this.database.transaction(scanAssignmentReminders);
  }

  async markGuardedDispatchStarted(claim: ClaimedPushDelivery, workerId: string): Promise<boolean> {
    // Autocommit BEFORE network I/O, outside the lock-holding transaction. If
    // receipt commit is lost, this durable marker forbids automatic resend.
    const result=await this.database.query(`UPDATE push_deliveries SET last_error_code='ASSIGNMENT_DISPATCH_STARTED'
      WHERE id=$1 AND status='PROCESSING' AND lease_owner=$2 AND lease_expires_at>clock_timestamp() RETURNING id`,[claim.deliveryId,workerId]);
    return result.rows.length===1;
  }

  async withGuardedTaskDelivery(claim: ClaimedPushDelivery, work: (locked: PushDeliveryRepository) => Promise<void>): Promise<boolean> {
    const expected = claim.event.expected;
    if (expected.kind === "ROUTED_PROBLEM_ATTENTION" && "requestId" in claim.event) {
      const { requestId, recipientUserId } = claim.event;
      const { locationId, triageDivisionId, triageRevision, redirected } = expected;
      return this.database.transaction(async tx => {
        const request = await tx.query(`SELECT id FROM work_requests WHERE id=$1 AND source_task_id IS NULL
          AND payload->>'kind'='PROBLEM_REPORT' AND payload->>'triageRevision'=$2
          AND (NOT $3::boolean OR reporter_id<>$4) AND payload->>'assignedTaskId' IS NULL
          AND payload->>'status' IN ('AWAITING_TRIAGE','AWAITING_ASSIGNMENT_APPROVAL') FOR SHARE`,
        [requestId, triageRevision, redirected === true, recipientUserId]);
        if (!request.rows.length) return false;
        await tx.query("SELECT id FROM users WHERE id=$1 FOR SHARE", [recipientUserId]);
        const location = await tx.query("SELECT id FROM locations WHERE id=$1 AND active FOR SHARE", [locationId]);
        const division = await tx.query("SELECT id FROM divisions WHERE id=$1 AND active FOR SHARE", [triageDivisionId]);
        const mapping = await tx.query(`SELECT id FROM location_divisions WHERE location_id=$1
          AND division_id=$2 AND active FOR SHARE`, [locationId, triageDivisionId]);
        if (!location.rows.length || !division.rows.length || !mapping.rows.length) return false;
        await tx.query(`SELECT id FROM user_management_scopes WHERE user_id=$1 AND location_id=$2
          AND (division_id IS NULL OR division_id=$3) ORDER BY id FOR SHARE`, [recipientUserId, locationId, triageDivisionId]);
        const authority = await problemTriageAuthority(tx, recipientUserId, requestId);
        if (!authority.division && (redirected || !authority.wide)) return false;
        const subscription = await tx.query(`SELECT id FROM push_subscriptions WHERE id=$1 AND user_id=$2 AND active FOR UPDATE`,
          [claim.subscriptionId, recipientUserId]);
        if (!subscription.rows.length) return false;
        await this.withLockedRepository(tx, work);
        return true;
      });
    }
    if (expected.kind==="COMMUNICATION" && "conversationId" in claim.event) {
      const {conversationId,recipientUserId}=claim.event;
      return this.database.transaction(async tx=>{
        await tx.query("SELECT id FROM communications WHERE id=$1 FOR SHARE",[conversationId]);
        const allowed=await tx.query(`SELECT p.user_id FROM users u JOIN communication_participants p ON p.user_id=u.id
          WHERE p.conversation_id=$1 AND u.id=$2 AND u.active AND NOT p.muted AND EXISTS(
            SELECT FROM communication_messages m WHERE m.conversation_id=p.conversation_id AND m.author_id<>u.id
            AND m.seq>greatest(p.last_read_seq,p.push_after_seq) AND m.seq>=$3 AND m.created_at<$4) FOR SHARE OF u,p`,
          [conversationId,recipientUserId,expected.firstSeq,expected.until]);
        if(!allowed.rows.length || process.env.COMMUNICATIONS_READ_ONLY==="true") return false;
        const subscription=await tx.query("SELECT id FROM push_subscriptions WHERE id=$1 AND user_id=$2 AND active FOR UPDATE",[claim.subscriptionId,recipientUserId]);
        if(!subscription.rows.length) return false;
        await this.withLockedRepository(tx,work);return true;
      });
    }
    if ((expected.kind !== "ASSIGNMENT_CYCLE" && expected.kind !== "JUSTIFICATION_PENDING" &&
      expected.kind !== "TASK_NOTICE") || !("taskId" in claim.event)) return false;
    const taskId=claim.event.taskId;
    return this.database.transaction(async tx => {
      const task = await tx.query(`SELECT id FROM tasks WHERE id=$1 FOR SHARE`,[taskId]);
      if (!task.rows.length) return false;
      if (expected.kind === "TASK_NOTICE") {
        if (!(await this.lockPersonalTaskNotice(tx, taskId, claim))) return false;
      } else {
        const allowed = await tx.query(`SELECT t.id FROM tasks t
          JOIN users u ON u.id=$2 JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id
          WHERE t.id=$1 AND c.id=$3 AND c.task_id=t.id AND c.ended_at IS NULL
            AND (c.assigned_at IS NOT NULL OR $5::boolean) AND c.assignee_id=u.id AND t.assignee_id=u.id
            AND u.active AND u.location_ids @> jsonb_build_array(t.location_id)
            AND (NOT $4::boolean OR (t.payload->>'status'='ASSIGNED'
              AND NULLIF(t.payload->>'acknowledgedAt','') IS NULL
              AND c.assigned_at+interval '5 minutes'<=clock_timestamp())) FOR SHARE OF u`,
          [taskId,claim.event.recipientUserId,expected.assignmentCycleId,expected.kind === "ASSIGNMENT_CYCLE" && expected.reminder, expected.kind === "JUSTIFICATION_PENDING"]);
        if (!allowed.rows.length) return false;
      }
      // Guarded notices can be processed concurrently for the same subscription.
      // Lock for the receipt write up front to avoid competing lock upgrades.
      const subscription=await tx.query(`SELECT id FROM push_subscriptions
        WHERE id=$1 AND user_id=$2 AND active FOR UPDATE`,
        [claim.subscriptionId,claim.event.recipientUserId]);
      if (!subscription.rows.length) return false;
      if (expected.kind === "JUSTIFICATION_PENDING") {
        const request = await tx.query(`SELECT id FROM task_justification_requests
          WHERE id=$1 AND assignment_cycle_id=$2 AND recipient_user_id=$3
            AND kind='UNACKNOWLEDGED_ASSIGNMENT' AND state='PENDING' FOR SHARE`,
          [expected.justificationRequestId, expected.assignmentCycleId, claim.event.recipientUserId]);
        if (!request.rows.length) return false;
      }
      // Task changes, scope/access changes and subscription revocation serialize with the send.
      // Delivery receipt/subscription updates must use this same connection, not
      // wait behind our own subscription lock through another pool checkout.
      await this.withLockedRepository(tx,work);
      return true;
    });
  }
  private async withLockedRepository(tx:DatabaseTransaction,work:(locked:PushDeliveryRepository)=>Promise<void>) {
      let pending=Promise.resolve();
      const serial:DatabaseTransaction={query:<Row extends QueryResultRow>(sql:string,values?:readonly unknown[])=>{
        const result=pending.then(()=>tx.query<Row>(sql,values));
        pending=result.then(()=>undefined,()=>undefined);
        return result;
      }};
      const locked = new PushDeliveryRepository({
        enabled: true,
        query: serial.query,
        transaction: <T>(callback: (transaction: DatabaseTransaction) => Promise<T>) => callback(serial),
      } as unknown as DatabaseService);
      await work(locked);
  }
  private async lockPersonalTaskNotice(
    tx: DatabaseTransaction,
    taskId: string,
    claim: ClaimedPushDelivery,
  ): Promise<boolean> {
    const { recipientUserId, sourceEventId, type } = claim.event;
    // The Task is already locked. Management Scope administration locks the user
    // before modifying scopes, and catalog changes lock the relevant records.
    const user = await tx.query("SELECT id FROM users WHERE id=$1 AND active FOR SHARE", [recipientUserId]);
    if (!user.rows.length) return false;
    await tx.query(`SELECT l.id FROM tasks t JOIN locations l ON l.id=t.location_id
      WHERE t.id=$1 FOR SHARE OF l`, [taskId]);
    await tx.query(`SELECT d.id FROM tasks t JOIN divisions d ON d.id=t.responsible_division_id
      WHERE t.id=$1 FOR SHARE OF d`, [taskId]);
    await tx.query(`SELECT m.id FROM tasks t JOIN location_divisions m
      ON m.location_id=t.location_id AND m.division_id=t.responsible_division_id
      WHERE t.id=$1 FOR SHARE OF m`, [taskId]);

    const notice = await tx.query(
      `SELECT n.id FROM manager_notifications n JOIN tasks t ON t.id=n.task_id
       JOIN users u ON u.id=$2
       WHERE t.id=$1 AND n.id=$3 AND n.notification_type=$4
         AND n.payload->>'recipientUserId'=u.id::text AND u.active
         AND u.location_ids @> jsonb_build_array(t.location_id)
         AND (
           (n.notification_type='TASK_ACKNOWLEDGED'
             AND n.payload->>'assignmentCycleId'=t.current_assignment_cycle_id::text
             AND EXISTS (SELECT 1 FROM task_assignment_cycles c WHERE c.id=t.current_assignment_cycle_id
               AND c.task_id=t.id AND c.ended_at IS NULL))
           OR (n.notification_type='TASK_STARTED' AND (${TASK_MANAGEMENT_READ_SQL}))
           OR (n.notification_type='TASK_CONVERSATION_MESSAGE'
             AND (${TASK_CONVERSATION_PARTICIPANT_SQL})
             AND EXISTS (SELECT 1 FROM task_conversation_messages m WHERE m.task_id=t.id
               AND m.id::text=n.payload->>'messageId' AND m.author_id<>u.id))
         )`,
      [taskId, recipientUserId, sourceEventId, type],
    );
    return notice.rows.length === 1;
  }

  constructor(private readonly database: DatabaseService) {}

  async canReadTask(userId: string, taskId: string): Promise<boolean> {
    return (await readableTaskIds(this.database, userId, [taskId])).has(taskId);
  }

  get available(): boolean {
    return this.database.enabled;
  }

  async ensureCutoverMarker(): Promise<PushCutoverMarker> {
    const id = randomUUID();
    const inserted = await this.database.query<CutoverRow>(
      `INSERT INTO outbox_events
         (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
       VALUES ($1, $1, 'push.cutover', now(), '{"v":1}'::jsonb, 'push.cutover.v1')
       ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING
       RETURNING id, occurred_at`,
      [id],
    );
    const row =
      inserted.rows[0] ??
      (
        await this.database.query<CutoverRow>(
          `SELECT id, occurred_at
           FROM outbox_events
           WHERE deduplication_key = 'push.cutover.v1'`,
        )
      ).rows[0];
    if (!row) throw new Error("Markerul Web Push cutover nu a putut fi creat.");
    return { id: row.id, occurredAt: iso(row.occurred_at) };
  }

  async listLifecycleEventsAfterCutover(
    cutover: PushCutoverMarker,
    limit: number,
  ): Promise<LifecycleOutboxEvent[]> {
    const result = await this.database.query<OutboxRow>(
      `SELECT id, aggregate_id, event_type, occurred_at, payload
       FROM outbox_events
       WHERE published_at IS NULL
         AND occurred_at > $1
         AND event_type = ANY($2::text[])
         AND (
           (event_type = 'request.created'
             AND payload->>'kind' IN ('APPROVAL_REQUEST', 'PROBLEM_REPORT', 'SUGGESTION'))
           OR (event_type = 'request.review_decided'
             AND payload->>'reporterNotificationVersion' = '1')
           OR event_type NOT IN ('request.created', 'request.review_decided')
         )
       ORDER BY occurred_at, id
       LIMIT $3`,
      [cutover.occurredAt, lifecyclePushEventTypes, limit],
    );
    return result.rows.map((row) => ({
      aggregateId: row.aggregate_id,
      id: row.id,
      occurredAt: iso(row.occurred_at),
      payload: row.payload,
      type: row.event_type as LifecycleOutboxEvent["type"],
    }));
  }

  async findTask(taskId: string): Promise<StoredTaskSnapshot | null> {
    const result = await this.database.query<TaskRow>(
      `SELECT payload || jsonb_build_object('id', id, 'locationId', location_id,
                'responsibleDivisionId', responsible_division_id, 'assigneeId', assignee_id,
                'sourceRequestId', source_request_id) AS payload, due_at, blocked_review_at, updated_at
       FROM tasks
       WHERE id = $1`,
      [taskId],
    );
    return result.rows[0] ? taskFromRow(result.rows[0]) : null;
  }

  async findRequest(requestId: string): Promise<StoredRequestSnapshot | null> {
    const result = await this.database.query<RequestRow>(
      `SELECT CASE WHEN source_task_id IS NULL THEN (payload - 'sourceTaskId') || jsonb_build_object('reporterId',reporter_id,'id',id)
         ELSE payload || jsonb_build_object('sourceTaskId',source_task_id,'locationId',approval_location_id,
           'reporterId',reporter_id,'id',id) END AS payload
       FROM work_requests
       WHERE id = $1`,
      [requestId],
    );
    return result.rows[0] ? { request: result.rows[0].payload } : null;
  }

  async findActiveUser(userId: string): Promise<PushRecipient | null> {
    const result = await this.database.query<UserRow>(
      `SELECT id, active, roles, location_ids
       FROM users
       WHERE id = $1 AND active = true`,
      [userId],
    );
    const row = result.rows[0];
    return row
      ? {
          active: row.active,
          id: row.id,
          locationIds: [...row.location_ids] as unknown as string[],
          roles: [...row.roles],
        }
      : null;
  }

  async canAccessIndependentRequest(requestId: string, userId: string, personal = false): Promise<boolean> {
    return independentRequestAccess(this.database, userId, requestId, personal ? "personal" : "manage");
  }

  async listProblemTriageRecipients(requestId: string, destinationOnly: boolean): Promise<string[]> {
    const result = await this.database.query<{ id: string }>(`SELECT u.id FROM work_requests r
      JOIN users u ON u.active
      WHERE r.id=$1 AND ${INDEPENDENT_REQUEST_SCOPE_SQL} AND r.payload->>'kind'='PROBLEM_REPORT'
        AND (NOT $2::boolean OR r.reporter_id<>u.id)
        AND (${INDEPENDENT_PROBLEM_DIVISION_SQL} OR (NOT $2::boolean AND ${INDEPENDENT_REQUEST_MANAGER_SQL}))`,
    [requestId, destinationOnly]);
    return result.rows.map(row => row.id);
  }

  async listActiveUsersForLocation(locationId: string): Promise<PushRecipient[]> {
    const result = await this.database.query<UserRow>(
      `SELECT id, active, roles, location_ids
       FROM users
       WHERE active = true
         AND location_ids @> $1::jsonb`,
      [JSON.stringify([locationId])],
    );
    return result.rows.map((row) => ({
      active: row.active,
      id: row.id,
      locationIds: [...row.location_ids] as unknown as string[],
      roles: [...row.roles],
    }));
  }

  async insertDerivedEvent(
    source: LifecycleOutboxEvent,
    recipientUserId: string,
    type: DerivedPushEventType,
    payload: DerivedPushEventPayload,
  ): Promise<void> {
    const deduplicationKey = `push:${source.type}:${source.id}:${recipientUserId}`;
    await this.database.query(
      `INSERT INTO outbox_events
         (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
       VALUES ($1, $2, $3, now(), $4::jsonb, $5)
       ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING`,
      [randomUUID(), source.aggregateId, type, JSON.stringify(payload), deduplicationKey],
    );
  }

  async markLifecycleEventProcessed(eventId: string, cutover: PushCutoverMarker): Promise<void> {
    await this.database.query(
      `UPDATE outbox_events
       SET published_at = COALESCE(published_at, now())
       WHERE id = $1
         AND occurred_at > $2
         AND event_type = ANY($3::text[])
         AND (
           (event_type = 'request.created'
             AND payload->>'kind' IN ('APPROVAL_REQUEST', 'PROBLEM_REPORT', 'SUGGESTION'))
           OR (event_type = 'request.review_decided'
             AND payload->>'reporterNotificationVersion' = '1')
           OR event_type NOT IN ('request.created', 'request.review_decided')
         )`,
      [eventId, cutover.occurredAt, lifecyclePushEventTypes],
    );
  }

  async scanDeadlineSources(cutover: PushCutoverMarker): Promise<number> {
    const result = await this.database.query<DeadlineTaskRow>(
      `SELECT id, assignee_id, payload, due_at, blocked_review_at, updated_at
       FROM tasks
       WHERE due_at IS NOT NULL
         AND due_at >= $1
         AND due_at < now()
         AND (payload->>'status') IN ('ASSIGNED', 'ACKNOWLEDGED', 'IN_PROGRESS')
       ORDER BY due_at, id`,
      [cutover.occurredAt],
    );
    let created = 0;
    for (const row of result.rows) {
      if (!row.due_at) continue;
      const dueAt = iso(row.due_at);
      const inserted = await this.database.query(
        `INSERT INTO outbox_events
           (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
         VALUES ($1, $2, 'task.deadline_overdue', now(), $3::jsonb, $4)
         ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [
          randomUUID(),
          row.id,
          JSON.stringify({ assigneeId: row.assignee_id, dueAt }),
          `task.deadline_overdue:${row.id}:${dueAt}`,
        ],
      );
      created += inserted.rowCount ?? 0;
    }
    return created;
  }

  canDecideLinked(approvalId: string, userId: string): Promise<boolean> {
    return canDecideLinkedApproval(this.database, approvalId, userId);
  }

  async scanBlockageReviewSources(): Promise<number> {
    const candidates = await this.database.query<BlockageReviewTaskRow>(
      `SELECT id, source_request_id, assignee_id, payload, due_at, blocked_review_at, updated_at
       FROM tasks
       WHERE blocked_review_at IS NOT NULL
         AND blocked_review_at <= now()
         AND payload->>'status' = 'BLOCKED'
       ORDER BY blocked_review_at, id`,
    );
    let created = 0;
    for (const candidate of candidates.rows) {
      if (!candidate.blocked_review_at) continue;
      const expectedReviewAt = iso(candidate.blocked_review_at);
      const expectedBlockedAt = candidate.payload.blockedAt;
      if (!expectedBlockedAt) continue;
      created += await this.database.transaction(async (transaction) => {
        const locked = await transaction.query<BlockageReviewTaskRow>(
          `SELECT id, source_request_id, assignee_id, payload, due_at, blocked_review_at, updated_at
           FROM tasks WHERE id = $1 FOR UPDATE`,
          [candidate.id],
        );
        const row = locked.rows[0];
        if (!row?.blocked_review_at) return 0;
        const snapshot = taskFromRow(row);
        const clock = await transaction.query<TimestampRow>("SELECT now() AS value");
        const databaseNow = iso(clock.rows[0]?.value ?? new Date());
        if (
          snapshot.task.status !== "BLOCKED" ||
          !snapshot.task.blockedAt ||
          !sameTimestamp(snapshot.task.blockedAt, expectedBlockedAt) ||
          !sameTimestamp(snapshot.task.blockedReviewAt ?? undefined, expectedReviewAt) ||
          Date.parse(expectedReviewAt) > Date.parse(databaseNow)
        ) return 0;
        const deduplicationKey =
          `task.blockage_review_due:${row.id}:` +
          `${new Date(snapshot.task.blockedAt).toISOString()}:${expectedReviewAt}`;
        const sourceId = randomUUID();
        const inserted = await transaction.query<{ id: string }>(
          `INSERT INTO outbox_events
             (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
           VALUES ($1, $2, 'task.blockage_review_due', $3, $4::jsonb, $5)
           ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING
           RETURNING id`,
          [sourceId, row.id, databaseNow, JSON.stringify({
            blockedAt: new Date(snapshot.task.blockedAt).toISOString(),
            blockedReviewAt: expectedReviewAt,
            taskCode: snapshot.task.code,
          }), deduplicationKey],
        );
        if (!inserted.rows[0]) return 0;
        const notification = {
          assigneeName: snapshot.task.assigneeName,
          blockedReviewAt: expectedReviewAt,
          createdAt: databaseNow,
          id: randomUUID(),
          locationId: snapshot.task.locationId,
          message: "Blocaj necesită reevaluare",
          readAtByUserId: {},
          requestCode: snapshot.task.sourceRequestCode,
          requestId: snapshot.task.sourceRequestId,
          taskCode: snapshot.task.code,
          taskId: snapshot.task.id,
          title: snapshot.task.title,
          type: "TASK_BLOCKAGE_REVIEW_DUE",
        };
        await transaction.query(
          `INSERT INTO manager_notifications
             (id, task_id, location_id, notification_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          [notification.id, notification.taskId, notification.locationId,
            notification.type, JSON.stringify(notification), databaseNow],
        );
        return 1;
      });
    }
    return created;
  }

  async listPushEventsToMaterialize(limit: number): Promise<OutboxRow[]> {
    const result = await this.database.query<OutboxRow>(
      `SELECT id, aggregate_id, event_type, occurred_at, payload
       FROM outbox_events
       WHERE published_at IS NULL
         AND event_type = ANY($1::text[])
       ORDER BY occurred_at, id
       LIMIT $2`,
      [derivedPushEventTypes.filter(type=>type!=="push.communication.message"), limit],
    );
    return result.rows;
  }

  async materializeDeliveries(
    outboxEventId: string,
    recipientUserId: string,
    expiresAt?: string,
  ): Promise<number> {
    const result = await this.database.query(
      `INSERT INTO push_deliveries (outbox_event_id, subscription_id)
       SELECT $1, subscription.id
       FROM push_subscriptions subscription
       JOIN users app_user ON app_user.id = subscription.user_id
       WHERE subscription.user_id = $2
         AND app_user.active = true
         AND subscription.active = true
         AND (subscription.expiration_time IS NULL OR subscription.expiration_time > now())
         AND ($3::timestamptz IS NULL OR $3::timestamptz > clock_timestamp())
       ON CONFLICT (outbox_event_id, subscription_id) DO NOTHING
       RETURNING id`,
      [outboxEventId, recipientUserId, expiresAt ?? null],
    );
    return result.rowCount ?? 0;
  }

  async markPushEventPublishedIfTerminal(outboxEventId: string): Promise<boolean> {
    const result = await this.database.query<BooleanRow>(
      `WITH updated AS (
         UPDATE outbox_events event
         SET published_at = COALESCE(event.published_at, now())
         WHERE event.id = $1
           AND event.event_type = ANY($2::text[])
           AND NOT EXISTS (
             SELECT 1
             FROM push_deliveries delivery
             WHERE delivery.outbox_event_id = event.id
               AND delivery.status NOT IN ('SENT', 'CANCELLED', 'PERMANENT_FAILURE')
           )
         RETURNING true AS value
       )
       SELECT value FROM updated`,
      [outboxEventId, derivedPushEventTypes],
    );
    return result.rows[0]?.value === true;
  }

  async claimDeliveries(
    workerId: string,
    batchSize: number,
    leaseSeconds: number,
  ): Promise<ClaimedPushDelivery[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<ClaimedRow>(
        `WITH claimable AS (
           SELECT delivery.id
           FROM push_deliveries delivery
           WHERE delivery.available_at <= now()
             AND EXISTS (SELECT 1 FROM outbox_events supported
                         WHERE supported.id = delivery.outbox_event_id AND supported.event_type = ANY($4::text[]))
             AND (NOT $6::boolean OR NOT EXISTS (SELECT FROM outbox_events e WHERE e.id=delivery.outbox_event_id AND e.event_type='push.communication.message'))
             AND (
               delivery.status = 'PENDING'
               OR (
                 delivery.status = 'PROCESSING'
                 AND NOT (COALESCE(delivery.last_error_code,'')='ASSIGNMENT_DISPATCH_STARTED'
                   AND EXISTS (SELECT 1 FROM outbox_events e WHERE e.id=delivery.outbox_event_id
                     AND e.event_type = ANY($5::text[])))
                 AND delivery.lease_expires_at IS NOT NULL
                 AND delivery.lease_expires_at <= now()
               )
             )
           ORDER BY delivery.available_at, delivery.created_at, delivery.id
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         ), claimed AS (
           UPDATE push_deliveries delivery
           SET status = 'PROCESSING',
               lease_owner = $2,
               lease_expires_at = now() + ($3 * interval '1 second'),
               last_attempt_at = now(),
               attempt_count = delivery.attempt_count + 1,
               updated_at = now()
           FROM claimable
           WHERE delivery.id = claimable.id
           RETURNING delivery.id, delivery.outbox_event_id, delivery.subscription_id,
                     delivery.attempt_count
         )
         SELECT claimed.id AS delivery_id,
                claimed.outbox_event_id,
                claimed.subscription_id,
                claimed.attempt_count,
                event.payload
         FROM claimed
         JOIN outbox_events event ON event.id = claimed.outbox_event_id
         ORDER BY claimed.id`,
        [batchSize, workerId, leaseSeconds, derivedPushEventTypes, guardedTaskPushEventTypes, process.env.COMMUNICATIONS_READ_ONLY === "true"],
      );
      return result.rows.map((row) => ({
        attemptCount: row.attempt_count,
        deliveryId: row.delivery_id,
        event: row.payload,
        outboxEventId: row.outbox_event_id,
        subscriptionId: row.subscription_id,
      }));
    });
  }

  async loadDeliveryContext(
    claim: ClaimedPushDelivery,
    workerId: string,
  ): Promise<PushDeliveryContext | null> {
    const ownership = await this.database.query<BooleanRow>(
      `SELECT EXISTS (
         SELECT 1
         FROM push_deliveries
         WHERE id = $1
           AND status = 'PROCESSING'
           AND lease_owner = $2
           AND lease_expires_at > now()
       ) AS value`,
      [claim.deliveryId, workerId],
    );
    if (ownership.rows[0]?.value !== true) return null;

    const taskPromise =
      "taskId" in claim.event ? this.findTask(claim.event.taskId) : Promise.resolve(null);
    const requestPromise =
      "requestId" in claim.event ? this.findRequest(claim.event.requestId) : Promise.resolve(null);
    const [task, request, userResult, subscriptionResult, databaseTimeResult] = await Promise.all([
      taskPromise,
      requestPromise,
      this.database.query<UserRow>(
        "SELECT id, active, roles, location_ids FROM users WHERE id = $1",
        [claim.event.recipientUserId],
      ),
      this.database.query<SubscriptionRow>(
        `SELECT id, endpoint, user_id, payload, expiration_time, active
         FROM push_subscriptions
         WHERE id = $1`,
        [claim.subscriptionId],
      ),
      this.database.query<TimestampRow>(claim.event.expected.kind === "TASK_NOTICE"
        ? "SELECT clock_timestamp() AS value" : "SELECT now() AS value"),
    ]);
    const user = userResult.rows[0];
    const subscription = subscriptionResult.rows[0];
    const databaseNow = databaseTimeResult.rows[0]?.value;
    if (!databaseNow) throw new Error("Timestamp-ul bazei de date nu a putut fi citit.");
    const routed = claim.event.expected.kind === "ROUTED_PROBLEM_ATTENTION"
      ? claim.event.expected : undefined;
    const authority = request && routed
      ? await problemTriageAuthority(this.database, claim.event.recipientUserId, request.request.id) : undefined;
    return {
      ...claim,
      databaseNow: iso(databaseNow),
      recipient: user
        ? {
            active: user.active,
            id: user.id,
            locationIds: [...user.location_ids] as unknown as string[],
            roles: [...user.roles],
          }
        : null,
      request,
      independentAuthorityAllowed: request && !request.request.sourceTaskId
        ? routed ? Boolean(authority?.division || (!routed.redirected && authority?.wide))
          : await this.canAccessIndependentRequest(request.request.id, claim.event.recipientUserId,
            claim.event.expected.kind === "REQUEST_DECISION") : undefined,
      linkedAuthorityAllowed: request?.request.sourceTaskId && claim.event.expected.kind === "REQUEST_REVIEW"
        ? await this.canDecideLinked(request.request.id, claim.event.recipientUserId) : undefined,
      subscription: subscription ? subscriptionFromRow(subscription) : null,
      task,
    };
  }

  async cancelDelivery(deliveryId: string, workerId: string, reasonCode: string): Promise<void> {
    await this.database.query(
      `UPDATE push_deliveries
       SET status = 'CANCELLED', cancelled_at = now(), cancellation_reason_code = $3,
           lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
       WHERE id = $1 AND status = 'PROCESSING' AND lease_owner = $2`,
      [deliveryId, workerId, reasonCode],
    );
  }

  async markDeliverySent(
    deliveryId: string,
    subscriptionId: string,
    workerId: string,
    statusCode: number,
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `UPDATE push_deliveries
         SET status = 'SENT', sent_at = now(), last_status_code = $3,
             last_error_code = NULL, lease_owner = NULL, lease_expires_at = NULL,
             updated_at = now()
         WHERE id = $1 AND status = 'PROCESSING' AND lease_owner = $2`,
        [deliveryId, workerId, statusCode],
      );
      await transaction.query(
        `UPDATE push_subscriptions
         SET failure_count = 0, last_success_at = now(), last_status_code = $2,
             last_error_code = NULL, updated_at = now()
         WHERE id = $1`,
        [subscriptionId, statusCode],
      );
    });
  }

  async markProviderGone(
    deliveryId: string,
    subscriptionId: string,
    workerId: string,
    statusCode: number,
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `UPDATE push_subscriptions
         SET active = false, disabled_at = COALESCE(disabled_at, now()),
             disabled_reason = 'PROVIDER_GONE', failure_count = failure_count + 1,
             last_failure_at = now(), last_status_code = $2,
             last_error_code = 'PROVIDER_GONE', updated_at = now()
         WHERE id = $1`,
        [subscriptionId, statusCode],
      );
      await transaction.query(
        `UPDATE push_deliveries
         SET status = 'PERMANENT_FAILURE', last_status_code = $3,
             last_error_code = 'PROVIDER_GONE', lease_owner = NULL,
             lease_expires_at = NULL, updated_at = now()
         WHERE id = $1 AND status = 'PROCESSING' AND lease_owner = $2`,
        [deliveryId, workerId, statusCode],
      );
    });
  }

  async retryDelivery(
    deliveryId: string,
    subscriptionId: string,
    workerId: string,
    delaySeconds: number,
    statusCode: number | null,
    errorCode: string,
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `UPDATE push_deliveries
         SET status = 'PENDING', available_at = now() + ($3 * interval '1 second'),
             last_status_code = $4, last_error_code = $5, lease_owner = NULL,
             lease_expires_at = NULL, updated_at = now()
         WHERE id = $1 AND status = 'PROCESSING' AND lease_owner = $2`,
        [deliveryId, workerId, delaySeconds, statusCode, errorCode],
      );
      await this.recordSubscriptionFailure(transaction, subscriptionId, statusCode, errorCode);
    });
  }

  async markPermanentFailure(
    deliveryId: string,
    subscriptionId: string,
    workerId: string,
    statusCode: number | null,
    errorCode: string,
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `UPDATE push_deliveries
         SET status = 'PERMANENT_FAILURE', last_status_code = $3,
             last_error_code = $4, lease_owner = NULL, lease_expires_at = NULL,
             updated_at = now()
         WHERE id = $1 AND status = 'PROCESSING' AND lease_owner = $2`,
        [deliveryId, workerId, statusCode, errorCode],
      );
      await this.recordSubscriptionFailure(transaction, subscriptionId, statusCode, errorCode);
    });
  }

  private async recordSubscriptionFailure(
    transaction: DatabaseTransaction,
    subscriptionId: string,
    statusCode: number | null,
    errorCode: string,
  ): Promise<void> {
    await transaction.query(
      `UPDATE push_subscriptions
       SET failure_count = failure_count + 1, last_failure_at = now(),
           last_status_code = $2, last_error_code = $3, updated_at = now()
       WHERE id = $1`,
      [subscriptionId, statusCode, errorCode],
    );
  }
}
