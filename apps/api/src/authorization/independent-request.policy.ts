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

// Callers also apply INDEPENDENT_REQUEST_SCOPE_SQL (including explicit location access).
export const INDEPENDENT_PROBLEM_DIVISION_SQL = `(
  r.payload->>'kind'='PROBLEM_REPORT' AND r.payload->>'triageDivisionId' IS NOT NULL
  AND u.roles @> '["DIVISION_MANAGER"]'::jsonb AND EXISTS (
    SELECT 1 FROM user_management_scopes s
    JOIN location_divisions ld USING (location_id, division_id)
    JOIN locations l ON l.id=s.location_id AND l.active
    JOIN divisions d ON d.id=s.division_id AND d.active
    WHERE s.user_id=u.id AND s.active AND ld.active
      AND s.location_id::text=r.payload->>'locationId'
      AND s.division_id::text=r.payload->>'triageDivisionId'))`;

export function awaitsProblemTriage(request: WorkRequestDto): boolean {
  return request.kind === "PROBLEM_REPORT" && !request.sourceTaskId && !request.assignedTaskId && (
    request.status === "AWAITING_TRIAGE" ||
    (request.status === "AWAITING_ASSIGNMENT_APPROVAL" && request.assignmentProposal?.status === "PENDING")
  );
}

export type IndependentRequestAccess = "read" | "manage" | "personal" | "division";

export interface ProblemTriageAuthority {
  wide: boolean;
  division: boolean;
}

export function problemTriageWritesEnabled(): boolean {
  return process.env.PROBLEM_TRIAGE_READ_ONLY !== "true";
}

export async function problemTriageAuthority(db: DatabaseTransaction, userId: string, requestId: string):
Promise<ProblemTriageAuthority> {
  const result = await db.query<ProblemTriageAuthority>(`SELECT
    ${INDEPENDENT_REQUEST_MANAGER_SQL} IS TRUE AS wide,
    ${INDEPENDENT_PROBLEM_DIVISION_SQL} IS TRUE AS division
    FROM work_requests r JOIN users u ON u.id=$1 AND u.active
    WHERE r.id=$2 AND r.payload->>'kind'='PROBLEM_REPORT' AND ${INDEPENDENT_REQUEST_SCOPE_SQL}`, [userId, requestId]);
  return result.rows[0] ?? { wide: false, division: false };
}

export async function independentRequestAccess(db: DatabaseTransaction, userId: string, requestId: string,
  purpose: IndependentRequestAccess = "read"): Promise<boolean> {
  const grant = purpose === "manage" ? INDEPENDENT_REQUEST_MANAGER_SQL : purpose === "personal" ? "r.reporter_id=u.id"
    : purpose === "division" ? INDEPENDENT_PROBLEM_DIVISION_SQL
    : `(r.reporter_id=u.id OR ${INDEPENDENT_REQUEST_MANAGER_SQL} OR ${INDEPENDENT_PROBLEM_DIVISION_SQL})`;
  const result = await db.query<{ allowed: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM work_requests r JOIN users u ON u.id=$1
    WHERE r.id=$2 AND u.active=true AND ${INDEPENDENT_REQUEST_SCOPE_SQL} AND ${grant}
    ) AS allowed`, [userId, requestId]);
  return result.rows[0]?.allowed === true;
}

// No scope store in memory: LM management fails closed; personal/Executive remain valid.
export function memoryRequestAccess(actor: AuthPrincipal | null, request: WorkRequestDto,
  purpose: IndependentRequestAccess = "read"): boolean {
  if (!actor || request.sourceTaskId || !actor.locationIds.includes(request.locationId)) return false;
  if (purpose === "division") return false;
  const personal = request.reporterId === actor.userId;
  const manager = actor.roles.includes("EXECUTIVE_MANAGER");
  return purpose === "personal" ? personal : purpose === "manage" ? manager : personal || manager;
}
