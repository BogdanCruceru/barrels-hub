import { randomUUID } from "node:crypto";
import { readableTaskIds, TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import type { DatabaseTransaction } from "../database/database.service";
import { enqueuePersonalTaskPush } from "../push/personal-task-push";

export const assignmentNotificationsEnabled = () =>
  process.env.TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED === "true";

/** Caller holds the canonical Task lock. Inbox and delivery intent share its transaction. */
export async function recordAssignmentNotification(
  tx: DatabaseTransaction,
  taskId: string,
  reminder = false,
): Promise<void> {
  if (!assignmentNotificationsEnabled()) return;
  const row = (
    await tx.query<{ cycle: string; recipient: string; location: string }>(
      `
    SELECT c.id AS cycle,c.assignee_id AS recipient,t.location_id AS location
    FROM tasks t JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
    JOIN users u ON u.id=t.assignee_id
    WHERE t.id=$1 AND c.ended_at IS NULL AND c.assigned_at IS NOT NULL
      AND c.assignee_id=t.assignee_id AND u.active AND u.location_ids @> jsonb_build_array(t.location_id)
      AND ($2::boolean OR c.assigning_actor_id IS DISTINCT FROM c.assignee_id)
      AND (NOT $2::boolean OR (c.assigned_at+interval '5 minutes'<=clock_timestamp()
        AND t.payload->>'status'='ASSIGNED' AND NULLIF(t.payload->>'acknowledgedAt','') IS NULL))
    FOR SHARE OF u`,
      [taskId, reminder],
    )
  ).rows[0];
  if (!row) return;
  const type = reminder ? "TASK_UNACKNOWLEDGED_REMINDER" : "TASK_ASSIGNED";
  const id = randomUUID();
  const payload = {
    v: 1,
    taskId,
    assignmentCycleId: row.cycle,
    recipientUserId: row.recipient,
    type,
    url: `/tasks?taskId=${taskId}`,
    sourceEventId: id,
    expected: {
      kind: "ASSIGNMENT_CYCLE",
      assigneeId: row.recipient,
      assignmentCycleId: row.cycle,
      reminder,
    },
  };
  const inserted = await tx.query(
    `INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
    VALUES($1,$2,$3,clock_timestamp(),$4::jsonb,$5)
    ON CONFLICT(deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING RETURNING id`,
    [
      id,
      taskId,
      reminder ? "push.task.unacknowledged_reminder" : "push.task.assignment_cycle",
      // Internal cycle identity belongs in expected, not the public Push envelope.
      JSON.stringify({ ...payload, assignmentCycleId: undefined }),
      `assignment:${type}:${row.cycle}:${row.recipient}`,
    ],
  );
  if (!inserted.rows.length) return;
  await tx.query(
    `INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
    VALUES($1,$2,$3,$4,$5::jsonb,clock_timestamp())`,
    [
      id,
      taskId,
      row.location,
      type,
      JSON.stringify({
        id,
        type,
        taskId,
        locationId: row.location,
        recipientUserId: row.recipient,
        assignmentCycleId: row.cycle,
        readAtByUserId: {},
      }),
    ],
  );
}

/** Called inside the same Task lock and transaction as ACKNOWLEDGE. */
export async function recordAcknowledgementNotification(
  tx: DatabaseTransaction,
  taskId: string,
  assigneeId: string,
  locationId: string,
  acknowledgedAt: string,
): Promise<void> {
  if (!assignmentNotificationsEnabled()) return;
  const assignment = (await tx.query<{ cycle: string; author: string | null }>(`
    SELECT c.id AS cycle,
      COALESCE(c.assigning_actor_id, (
        SELECT a.actor_id FROM audit_events a
        WHERE a.resource_id=t.id AND a.resource_type='task' AND a.action='task.assigned'
        ORDER BY a.occurred_at,a.id LIMIT 1
      )) AS author
    FROM tasks t JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
    WHERE t.id=$1 AND c.assignee_id=$2 AND c.ended_at IS NULL`, [taskId, assigneeId])).rows[0];
  if (!assignment?.author || assignment.author === assigneeId ||
    !(await readableTaskIds(tx, assignment.author, [taskId])).has(taskId)) return;

  const id = randomUUID();
  const type = "TASK_ACKNOWLEDGED";
  const inserted = await tx.query<{ id: string }>(`
    INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
    SELECT $1,$2,$3,$4,$5::jsonb,$6
    WHERE NOT EXISTS (
      SELECT 1 FROM manager_notifications n WHERE n.task_id=$2 AND n.notification_type=$4
        AND n.payload->>'recipientUserId'=$7 AND n.payload->>'assignmentCycleId'=$8
    )
    RETURNING id`,
  [id, taskId, locationId, type, JSON.stringify({
    id, type, taskId, locationId, recipientUserId: assignment.author,
    assignmentCycleId: assignment.cycle, readAtByUserId: {},
  }), acknowledgedAt, assignment.author, assignment.cycle]);
  await enqueuePersonalTaskPush(tx, taskId, type, inserted.rows.map(row => row.id));
}

/** The Task lock and ACKNOWLEDGED -> IN_PROGRESS check serialize concurrent starts. */
export async function recordTaskStartedNotifications(
  tx: DatabaseTransaction,
  taskId: string,
  startedAt: string,
): Promise<void> {
  if (!assignmentNotificationsEnabled()) return;
  const inserted = await tx.query<{ id: string }>(
    `WITH recipients AS (
      SELECT gen_random_uuid() AS id, u.id AS recipient, t.location_id
      FROM tasks t JOIN users u ON u.active AND u.location_ids @> jsonb_build_array(t.location_id)
      WHERE t.id=$1 AND (${TASK_MANAGEMENT_READ_SQL})
    )
    INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
    SELECT id,$1,location_id,'TASK_STARTED',jsonb_build_object(
      'id',id,'type','TASK_STARTED','taskId',$1::uuid,'locationId',location_id,
      'recipientUserId',recipient,'readAtByUserId','{}'::jsonb
    ),$2
    FROM recipients
    RETURNING id`,
    [taskId, startedAt],
  );
  await enqueuePersonalTaskPush(tx, taskId, "TASK_STARTED", inserted.rows.map(row => row.id));
}

/** No volatile timers per Task. A restart resumes from current cycles and durable dedup keys. */
export async function scanAssignmentReminders(tx: DatabaseTransaction): Promise<void> {
  const tasks = await tx.query<{ id: string }>(`SELECT t.id FROM tasks t
    JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
    JOIN users u ON u.id=t.assignee_id AND u.active AND u.location_ids @> jsonb_build_array(t.location_id)
    WHERE c.ended_at IS NULL AND c.assigned_at IS NOT NULL
      AND c.assigned_at+interval '5 minutes'<=clock_timestamp()
      AND t.payload->>'status'='ASSIGNED' AND NULLIF(t.payload->>'acknowledgedAt','') IS NULL
      AND NOT EXISTS(SELECT 1 FROM outbox_events e WHERE e.deduplication_key=
        'assignment:TASK_UNACKNOWLEDGED_REMINDER:'||c.id::text||':'||c.assignee_id::text)
    ORDER BY c.assigned_at,t.id LIMIT 50 FOR UPDATE OF t SKIP LOCKED`);
  for (const task of tasks.rows) await recordAssignmentNotification(tx, task.id, true);
}
