import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import type { DatabaseTransaction } from "../database/database.service";

// Request authority is independent from Task read/write and linked approval authority.
export const REQUEST_MANAGER_SQL = `(u.roles @> '["EXECUTIVE_MANAGER"]'::jsonb OR
  (u.roles @> '["LOCATION_MANAGER"]'::jsonb AND EXISTS (
    SELECT 1 FROM user_management_scopes s JOIN locations l ON l.id=s.location_id
    WHERE s.user_id=u.id AND s.location_id=($2::text)::uuid AND s.division_id IS NULL
      AND s.active=true AND l.active=true)))`;

export async function requestLocationAccess(db: DatabaseTransaction, userId: string, locationId: string,
  management = false): Promise<boolean> {
  const result = await db.query<{ allowed: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM users u WHERE u.id=$1 AND u.active=true
      AND u.location_ids @> jsonb_build_array($2::text)
      ${management ? `AND ${REQUEST_MANAGER_SQL}` : ""}) AS allowed`, [userId, locationId]);
  return result.rows[0]?.allowed === true;
}

export const INDEPENDENT_REQUEST_SCOPE_SQL = `r.source_task_id IS NULL
  AND r.payload->>'kind' IN ('PROBLEM_REPORT','APPROVAL_REQUEST','SUGGESTION')
  AND u.location_ids @> jsonb_build_array(r.payload->>'locationId')`;

export const INDEPENDENT_REQUEST_MANAGER_SQL = `(u.roles @> '["EXECUTIVE_MANAGER"]'::jsonb OR
  (u.roles @> '["LOCATION_MANAGER"]'::jsonb AND EXISTS (
    SELECT 1 FROM user_management_scopes s JOIN locations l ON l.id=s.location_id
    WHERE s.user_id=u.id AND s.location_id::text=r.payload->>'locationId'
      AND s.division_id IS NULL AND s.active=true AND l.active=true)))`;

export async function independentRequestAccess(db: DatabaseTransaction, userId: string, requestId: string,
  purpose: "read" | "manage" | "personal" = "read"): Promise<boolean> {
  const grant = purpose === "manage" ? INDEPENDENT_REQUEST_MANAGER_SQL : purpose === "personal" ? "r.reporter_id=u.id"
    : `(r.reporter_id=u.id OR ${INDEPENDENT_REQUEST_MANAGER_SQL})`;
  const result = await db.query<{ allowed: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM work_requests r JOIN users u ON u.id=$1
    WHERE r.id=$2 AND u.active=true AND ${INDEPENDENT_REQUEST_SCOPE_SQL} AND ${grant}
    ) AS allowed`, [userId, requestId]);
  return result.rows[0]?.allowed === true;
}

// No scope store in memory: LM management fails closed; personal/Executive remain valid.
export function memoryRequestAccess(actor: AuthPrincipal | null, request: WorkRequestDto,
  purpose: "read" | "manage" | "personal" = "read"): boolean {
  if (!actor || request.sourceTaskId || !actor.locationIds.includes(request.locationId)) return false;
  const personal = request.reporterId === actor.userId;
  const manager = actor.roles.includes("EXECUTIVE_MANAGER");
  return purpose === "personal" ? personal : purpose === "manage" ? manager : personal || manager;
}
