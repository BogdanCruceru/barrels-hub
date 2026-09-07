import { Injectable, Optional } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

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

  async listActiveMemberUserIds(locationId: string, divisionId: string, transaction?: DatabaseTransaction): Promise<string[]> {
    if (this.database?.enabled) {
      const result = await (transaction ?? this.database).query<EligibleUserRow>(
        `SELECT DISTINCT membership.user_id
         FROM user_location_divisions membership
         JOIN users app_user ON app_user.id = membership.user_id
         JOIN locations location ON location.id = membership.location_id
         JOIN divisions division ON division.id = membership.division_id
         JOIN location_divisions mapping
           ON mapping.location_id = membership.location_id
          AND mapping.division_id = membership.division_id
         WHERE membership.location_id = $1
           AND membership.division_id = $2
           AND membership.active = true
           AND app_user.active = true
           AND app_user.location_ids @> $3::jsonb
           AND NOT app_user.roles @> '["EXTERNAL_PARTNER"]'::jsonb
           AND location.active = true
           AND division.active = true
           AND mapping.active = true`,
        [locationId, divisionId, JSON.stringify([locationId])],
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
        `SELECT 1
         FROM user_location_divisions membership
         JOIN users app_user ON app_user.id = membership.user_id
         JOIN locations location ON location.id = membership.location_id
         JOIN divisions division ON division.id = membership.division_id
         JOIN location_divisions mapping
           ON mapping.location_id = membership.location_id
          AND mapping.division_id = membership.division_id
         WHERE membership.user_id = $1
           AND membership.location_id = $2
           AND membership.division_id = $3
           AND membership.active = true
           AND app_user.active = true
           AND app_user.location_ids @> $4::jsonb
           AND NOT app_user.roles @> '["EXTERNAL_PARTNER"]'::jsonb
           AND location.active = true
           AND division.active = true
           AND mapping.active = true
         LIMIT 1`,
        [userId, locationId, divisionId, JSON.stringify([locationId])],
      );
      return result.rows.length === 1;
    }

    return Boolean(
      this.memoryMemberships.get(membershipKey(userId, locationId, divisionId))?.active,
    );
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
