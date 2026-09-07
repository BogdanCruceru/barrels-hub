import type { TaskFilterCatalogDto } from "@barrels/contracts";
import { TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import type { DatabaseTransaction } from "../database/database.service";

// One read snapshot; no client-selected location or Division, and no user-directory projection.
export async function readTaskFilterCatalog(database: DatabaseTransaction, userId: string): Promise<TaskFilterCatalogDto> {
  const result = await database.query<TaskFilterCatalogDto>(`
    WITH actor AS (
      SELECT id, roles, location_ids FROM users WHERE id = $1 AND active = true
    ), allowed_locations AS (
      SELECT location.id, location.name FROM locations location CROSS JOIN actor u
      WHERE location.active = true AND u.location_ids @> jsonb_build_array(location.id)
    ), candidates AS (
      SELECT mapping.location_id, division.id AS responsible_division_id, division.name
      FROM allowed_locations location
      JOIN location_divisions mapping ON mapping.location_id = location.id AND mapping.active = true
      JOIN divisions division ON division.id = mapping.division_id AND division.active = true
    ), allowed_divisions AS (
      SELECT DISTINCT t.responsible_division_id AS id, t.name
      FROM candidates t CROSS JOIN actor u
      WHERE (${TASK_MANAGEMENT_READ_SQL}) OR EXISTS (
        SELECT 1 FROM user_location_divisions membership
        WHERE membership.user_id = u.id AND membership.location_id = t.location_id
          AND membership.division_id = t.responsible_division_id AND membership.active = true
      )
    )
    SELECT
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name, id) FROM allowed_locations), '[]'::jsonb) AS locations,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name, id) FROM allowed_divisions), '[]'::jsonb) AS divisions
  `, [userId]);
  return result.rows[0] ?? { locations: [], divisions: [] };
}
