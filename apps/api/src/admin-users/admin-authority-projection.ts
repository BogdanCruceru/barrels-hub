import type {
  AdminOperationalScopeDto,
  AdminOrganizationPersonDto,
  AdminUserAuthorityDto,
} from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import {
  INDEPENDENT_PROBLEM_DIVISION_SQL,
  INDEPENDENT_REQUEST_MANAGER_SQL,
} from "../authorization/independent-request.policy";
import { TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import type { DatabaseTransaction } from "../database/database.service";
import { ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL } from "../work-requests/assignment-eligibility.repository";

type PeopleDimension = "user" | "location" | "division";

@Injectable()
export class AdminAuthorityProjection {
  async people(
    transaction: DatabaseTransaction,
    dimension: PeopleDimension,
    id: string,
  ): Promise<AdminOrganizationPersonDto[]> {
    const membershipMatch = dimension === "user" ? "membership.user_id = $1"
      : dimension === "location" ? "membership.location_id = $1" : "membership.division_id = $1";
    const scopeMatch = dimension === "user" ? "s.user_id = $1"
      : dimension === "location" ? "s.location_id = $1"
      : "(s.division_id = $1 OR (s.division_id IS NULL AND contextual_mapping.id IS NOT NULL))";
    const divisionContext = dimension === "division"
      ? "LEFT JOIN location_divisions contextual_mapping ON contextual_mapping.location_id = l.id AND contextual_mapping.division_id = $1"
      : "";
    const scopeMappingIssue = dimension === "division"
      ? `WHEN s.division_id IS NULL AND NOT EXISTS (SELECT 1 FROM divisions d WHERE d.id = $1 AND d.active) THEN 'division_inactive'
         WHEN s.division_id IS NULL AND NOT contextual_mapping.active THEN 'association_inactive'`
      : "";
    const executiveMatch = dimension === "location" ? "l.id = $1" : "contextual_mapping.id IS NOT NULL";
    const executiveRows = dimension === "user" ? "" : `
      UNION ALL
      SELECT u.id, u.display_name, l.id, NULL::uuid, 'executive',
        CASE WHEN NOT u.active THEN 'account_inactive'
             WHEN NOT l.active THEN 'location_inactive'
             ${dimension === "division" ? `
             WHEN NOT EXISTS (SELECT 1 FROM divisions d WHERE d.id = $1 AND d.active) THEN 'division_inactive'
             WHEN NOT contextual_mapping.active THEN 'association_inactive'` : ""}
        END
      FROM locations l
      JOIN users u ON u.location_ids @> jsonb_build_array(l.id)
      ${divisionContext}
      WHERE ${executiveMatch} AND u.roles @> '["EXECUTIVE_MANAGER"]'::jsonb`;
    const result = await transaction.query<AdminOrganizationPersonDto>(`
      WITH eligible_memberships AS (
        SELECT membership.id ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND ${membershipMatch}
      )
      SELECT u.id AS "userId", u.display_name AS "displayName", l.id AS "locationId",
        d.id AS "divisionId", 'membership' AS kind,
        CASE WHEN eligible.id IS NOT NULL THEN NULL
             WHEN NOT membership.active THEN 'relationship_inactive'
             WHEN NOT u.active THEN 'account_inactive'
             WHEN NOT l.active THEN 'location_inactive'
             WHEN NOT u.location_ids @> jsonb_build_array(l.id) THEN 'location_access_missing'
             WHEN NOT d.active THEN 'division_inactive'
             WHEN m.active IS DISTINCT FROM true THEN 'association_inactive'
             ELSE 'assignee_ineligible' END AS issue
      FROM user_location_divisions membership
      JOIN users u ON u.id = membership.user_id
      JOIN locations l ON l.id = membership.location_id
      JOIN divisions d ON d.id = membership.division_id
      LEFT JOIN location_divisions m ON m.location_id = l.id AND m.division_id = d.id
      LEFT JOIN eligible_memberships eligible ON eligible.id = membership.id
      WHERE ${membershipMatch}
      UNION ALL
      SELECT u.id, u.display_name, l.id, d.id, 'management_scope',
        CASE WHEN NOT s.active THEN 'relationship_inactive'
             WHEN NOT u.active THEN 'account_inactive'
             WHEN NOT l.active THEN 'location_inactive'
             WHEN NOT u.location_ids @> jsonb_build_array(l.id) THEN 'location_access_missing'
             WHEN s.division_id IS NOT NULL AND NOT d.active THEN 'division_inactive'
             WHEN s.division_id IS NOT NULL AND m.active IS DISTINCT FROM true THEN 'association_inactive'
             ${scopeMappingIssue}
             WHEN s.division_id IS NULL AND NOT u.roles @> '["LOCATION_MANAGER"]'::jsonb THEN 'role_incompatible'
             WHEN s.division_id IS NOT NULL AND NOT u.roles @> '["DIVISION_MANAGER"]'::jsonb THEN 'role_incompatible' END
      FROM user_management_scopes s
      JOIN users u ON u.id = s.user_id
      JOIN locations l ON l.id = s.location_id
      LEFT JOIN divisions d ON d.id = s.division_id
      LEFT JOIN location_divisions m ON m.location_id = l.id AND m.division_id = d.id
      ${divisionContext}
      WHERE ${scopeMatch}
      ${executiveRows}
      ORDER BY "displayName", "userId", "locationId", "divisionId", kind
    `, [id]);
    return result.rows;
  }

  async user(transaction: DatabaseTransaction, userId: string): Promise<AdminUserAuthorityDto> {
    // Evaluate the operational predicates on the saved user's active catalog
    // contexts. Individual Tasks and requests still have their own policy checks.
    const result = await transaction.query<AdminOperationalScopeDto>(`
      WITH accessible AS (
        SELECT l.id FROM locations l JOIN users u ON u.id = $1 AND u.active
        WHERE l.active AND u.location_ids @> jsonb_build_array(l.id)
      ), contexts AS (
        SELECT id AS location_id, NULL::uuid AS responsible_division_id FROM accessible
        UNION ALL
        SELECT m.location_id, m.division_id FROM accessible l
        JOIN location_divisions m ON m.location_id = l.id AND m.active
        JOIN divisions d ON d.id = m.division_id AND d.active
      ), eligible_contexts AS (
        SELECT DISTINCT membership.location_id, membership.division_id
          ${ACTIVE_ASSIGNMENT_MEMBERSHIPS_SQL}
          AND membership.location_id IN (SELECT id FROM accessible)
      )
      SELECT t.location_id AS "locationId", t.responsible_division_id AS "divisionId",
        (${TASK_MANAGEMENT_READ_SQL}) IS TRUE AS "readsManagedTasks",
        (${INDEPENDENT_REQUEST_MANAGER_SQL} OR ${INDEPENDENT_PROBLEM_DIVISION_SQL}) IS TRUE AS "seesProblemQueue",
        ((${INDEPENDENT_REQUEST_MANAGER_SQL} OR ${INDEPENDENT_PROBLEM_DIVISION_SQL}) AND eligible.location_id IS NOT NULL)
          IS TRUE AS "assignsProblemsDirectly"
      FROM contexts t JOIN users u ON u.id = $1
      CROSS JOIN LATERAL (
        SELECT jsonb_build_object('kind', 'PROBLEM_REPORT', 'locationId', t.location_id,
          'triageDivisionId', t.responsible_division_id) AS payload
      ) r
      LEFT JOIN eligible_contexts eligible ON eligible.location_id = t.location_id
        AND eligible.division_id = t.responsible_division_id
      ORDER BY t.location_id, t.responsible_division_id NULLS FIRST
    `, [userId]);
    return {
      accessibleLocationIds: result.rows.filter(row => row.divisionId === null).map(row => row.locationId),
      operationalScopes: result.rows.filter(row => row.readsManagedTasks || row.seesProblemQueue || row.assignsProblemsDirectly),
      relationships: await this.people(transaction, "user", userId),
    };
  }
}
