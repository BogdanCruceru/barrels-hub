import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import type { DatabaseTransaction } from "../database/database.service";

// Shared management READ predicate. Callers supply aliases u (current user) and
// t (location_id, responsible_division_id), and separately require active identity/location access.
// Catalog memberships never enter this predicate and never grant Task management visibility.
export const TASK_MANAGEMENT_READ_SQL = `u.roles @> '["EXECUTIVE_MANAGER"]'::jsonb
         OR EXISTS (
           SELECT 1 FROM user_management_scopes s
           JOIN locations l ON l.id = s.location_id AND l.active = true
           WHERE s.user_id = u.id AND s.location_id = t.location_id AND s.active = true
             AND ((u.roles @> '["LOCATION_MANAGER"]'::jsonb AND s.division_id IS NULL)
               OR (u.roles @> '["DIVISION_MANAGER"]'::jsonb
                 AND t.responsible_division_id IS NOT NULL
                 AND s.division_id = t.responsible_division_id
                 AND EXISTS (SELECT 1 FROM divisions d JOIN location_divisions m
                   ON m.division_id = d.id AND m.location_id = t.location_id
                   WHERE d.id = t.responsible_division_id AND d.active = true AND m.active = true))))`;

// Conversation participation is narrower than general Task visibility.
export const TASK_CONVERSATION_PARTICIPANT_SQL = `u.active AND u.location_ids @> jsonb_build_array(t.location_id)
  AND (t.assignee_id=u.id OR (${TASK_MANAGEMENT_READ_SQL}))`;

// READ only. Do not reuse this predicate to grant Task writes or approval decisions.
// Reporting deliberately retains its separate Executive-only location policy.
// Batch IDs avoid an authorization/source-request query per Task. All grants use
// current database identity and canonical Task columns, never JWT scope claims.
export const TASK_READ_PREDICATE_SQL = `u.active = true
       AND u.location_ids @> jsonb_build_array(t.location_id)
       AND (
         t.assignee_id = u.id
         OR (t.fulfillment_approval_id IS NULL AND EXISTS (
           SELECT 1 FROM work_requests r WHERE r.id = t.source_request_id
             AND r.source_task_id IS NULL AND r.reporter_id = u.id
             AND r.payload->>'locationId' = t.location_id::text))
         OR ${TASK_MANAGEMENT_READ_SQL}
       )`;

export const TASK_READ_IDS_SQL = `SELECT t.id FROM tasks t JOIN users u ON u.id = $1
     WHERE ($2::uuid[] IS NULL OR t.id = ANY($2::uuid[])) AND ${TASK_READ_PREDICATE_SQL}`;

export async function readableTaskIds(
  database: DatabaseTransaction,
  userId: string,
  taskIds: readonly string[],
): Promise<Set<string>> {
  if (!taskIds.length) return new Set();
  const result = await database.query<{ id: string }>(TASK_READ_IDS_SQL, [userId, [...taskIds]]);
  return new Set(result.rows.map((row) => row.id));
}

// Memory mode has no authoritative scope store: managerial scopes fail closed.
// Caller supplies an active, current identity, or null when unavailable/inactive.
export function canReadMemoryTask(
  actor: AuthPrincipal | null,
  task: TaskDto,
  source: WorkRequestDto | undefined,
  fulfillment: boolean,
): boolean {
  if (!actor?.locationIds.includes(task.locationId)) return false;
  return (
    actor.roles.includes("EXECUTIVE_MANAGER") ||
    task.assigneeId === actor.userId ||
    (!fulfillment &&
      source?.id === task.sourceRequestId &&
      !source.sourceTaskId &&
      source.locationId === task.locationId &&
      source.reporterId === actor.userId)
  );
}
