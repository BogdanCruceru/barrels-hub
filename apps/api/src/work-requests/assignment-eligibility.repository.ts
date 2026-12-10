import type { TaskAssignmentAssigneeOptionDto, TaskAssignmentDivisionOptionDto } from "@barrels/contracts";
import { Injectable, Optional } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { REQUEST_MANAGER_SQL } from "../authorization/independent-request.policy";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

export const ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL = `
  FROM user_location_divisions membership
  JOIN users app_user ON app_user.id = membership.user_id
  JOIN locations location ON location.id = membership.location_id
  JOIN divisions division ON division.id = membership.division_id
  JOIN location_divisions mapping
    ON mapping.location_id = membership.location_id AND mapping.division_id = membership.division_id
  WHERE membership.active AND app_user.active
    AND app_user.location_ids @> jsonb_build_array(membership.location_id)
    AND NOT app_user.roles @> '["EXTERNAL_PARTNER"]'::jsonb
    AND location.active AND division.active AND mapping.active`;

// Establish the actor's complete grants for the selected Location before
// evaluating which assignees have an eligible membership in those Divisions.
const reportAssignmentGrants = `
  WITH actor AS (
    SELECT u.id, u.roles, ${REQUEST_MANAGER_SQL} AS mandatory
    FROM users u JOIN locations l ON l.id=($2::text)::uuid AND l.active
    WHERE u.id=$1 AND u.active AND u.location_ids @> jsonb_build_array($2::text)
  ), authorized_divisions AS (
    SELECT d.id AS division_id, d.code, d.name
    FROM actor a
    JOIN location_divisions ld ON ld.location_id=($2::text)::uuid AND ld.active
    JOIN divisions d ON d.id=ld.division_id AND d.active
    WHERE a.mandatory OR (a.roles @> '["DIVISION_MANAGER"]'::jsonb AND EXISTS (
      SELECT 1 FROM user_management_scopes s
      WHERE s.user_id=a.id AND s.active AND s.location_id=ld.location_id AND s.division_id=d.id
    ))
  )`;

interface ProblemAssignmentContext {
  mandatory: boolean;
  divisions: Array<TaskAssignmentDivisionOptionDto & { hasEligibleAssignees: boolean }>;
}

interface EligibleUserRow extends QueryResultRow {
  user_id: string;
}

export interface AssignmentEligibilityMemoryMembership {
  active: boolean;
  divisionId: string;
  locationId: string;
  userId: string;
}

function membershipKey(userId: string, locationId: string, divisionId: string): string {
  return `${userId}:${locationId}:${divisionId}`;
}

@Injectable()
export class AssignmentEligibilityRepository {
  private readonly memoryMemberships = new Map<string, AssignmentEligibilityMemoryMembership>();

  constructor(@Optional() private readonly database?: DatabaseService) {}

  async problemAssignmentContext(
    actorId: string,
    locationId: string,
    transaction?: DatabaseTransaction,
  ): Promise<ProblemAssignmentContext | undefined> {
    if (!this.database?.enabled) return undefined;
    const { rows } = await (transaction ?? this.database).query<{
      mandatory: boolean;
      division_id: string | null;
      code: string;
      name: string;
      has_eligible: boolean;
    }>(`${reportAssignmentGrants}
      SELECT a.mandatory, d.division_id, d.code, d.name, EXISTS (
        SELECT 1 ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
        AND membership.location_id=($2::text)::uuid AND membership.division_id=d.division_id
      ) AS has_eligible
      FROM actor a LEFT JOIN authorized_divisions d ON true`, [actorId, locationId]);
    if (!rows.length) return undefined;
    return {
      mandatory: rows[0]!.mandatory,
      divisions: rows.flatMap(row => row.division_id ? [{
        divisionId: row.division_id,
        code: row.code,
        name: row.name,
        hasEligibleAssignees: row.has_eligible,
      }] : []),
    };
  }

  async problemAssignmentAssignees(
    actorId: string,
    locationId: string,
    divisionId: string,
  ): Promise<TaskAssignmentAssigneeOptionDto[] | undefined> {
    if (!this.database?.enabled) return undefined;
    const { rows } = await this.database.query<{ user_id: string | null; display_name: string }>(
      `${reportAssignmentGrants}
        SELECT eligible.user_id, eligible.display_name
        FROM authorized_divisions d LEFT JOIN LATERAL (
          SELECT membership.user_id, app_user.display_name ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND membership.location_id=($2::text)::uuid AND membership.division_id=d.division_id
        ) eligible ON true
        WHERE d.division_id=$3`, [actorId, locationId, divisionId]);
    if (!rows.length) return undefined;
    return rows.flatMap(row => row.user_id ? [{ userId: row.user_id, displayName: row.display_name }] : []);
  }

  async listActiveMemberUserIds(locationId: string, divisionId: string, transaction?: DatabaseTransaction): Promise<string[]> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<EligibleUserRow>(
        `SELECT DISTINCT membership.user_id ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND membership.location_id = $1 AND membership.division_id = $2`,
        [locationId, divisionId],
      );
      return result.rows.map((row) => row.user_id);
    }

    return [...this.memoryMemberships.values()]
      .filter(
        (membership) =>
          membership.active &&
          membership.locationId === locationId &&
          membership.divisionId === divisionId,
      )
      .map((membership) => membership.userId);
  }

  async hasActiveMembership(
    userId: string,
    locationId: string,
    divisionId: string,
    transaction?: DatabaseTransaction,
  ): Promise<boolean> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query(
        `SELECT 1 ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND membership.user_id = $1 AND membership.location_id = $2 AND membership.division_id = $3
          LIMIT 1`,
        [userId, locationId, divisionId],
      );
      return result.rows.length === 1;
    }

    return Boolean(
      this.memoryMemberships.get(membershipKey(userId, locationId, divisionId))?.active,
    );
  }

  async listActiveMemberDivisionIds(userId: string, locationId: string): Promise<string[]> {
    if (this.database?.enabled) {
      const result = await this.database.query<{ division_id: string }>(
        `SELECT membership.division_id ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND membership.user_id = $1 AND membership.location_id = $2`,
        [userId, locationId],
      );
      return result.rows.map(row => row.division_id);
    }
    return [...this.memoryMemberships.values()]
      .filter(membership => membership.active && membership.userId === userId && membership.locationId === locationId)
      .map(membership => membership.divisionId);
  }

  seedMemoryMemberships(memberships: AssignmentEligibilityMemoryMembership[]): void {
    if (this.database?.enabled) {
      throw new Error("Membership-urile in-memory pot fi configurate numai cu DATA_STORE=memory.");
    }
    this.memoryMemberships.clear();
    for (const membership of memberships) {
      this.memoryMemberships.set(
        membershipKey(membership.userId, membership.locationId, membership.divisionId),
        structuredClone(membership),
      );
    }
  }
}
