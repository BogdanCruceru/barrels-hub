import type { AuthPrincipal, TaskDto } from "@barrels/contracts";
import { ForbiddenException, Injectable } from "@nestjs/common";
import type { DatabaseTransaction } from "../database/database.service";
import { AuthorizationService } from "./authorization.service";

// Only the four Phase 3A Task writes use this policy. No read/request/report policy changes.
@Injectable()
export class TaskManagementScopeAuthorization {
  constructor(private readonly authorization: AuthorizationService) {}

  assertCanWrite(
    principal: AuthPrincipal,
    currentTask: TaskDto,
    transaction?: DatabaseTransaction,
  ): void | Promise<void> {
    this.authorization.assertCanApproveAssignment(principal, currentTask.locationId);
    // Explicit bypass preserves Executive rules, including legacy location access.
    // Synchronous completion also preserves the existing memory-mode atomic writes.
    if (principal.roles.includes("EXECUTIVE_MANAGER")) return;
    if (!principal.roles.includes("DIVISION_MANAGER") || !currentTask.responsibleDivisionId || !transaction) {
      throw this.forbidden();
    }
    return this.assertExactScope(principal.userId, currentTask.locationId, currentTask.responsibleDivisionId, transaction);
  }

  // Reused by linked approval decisions, whose authority Division is not the parent Task Division.
  async assertExactScope(
    userId: string,
    locationId: string,
    divisionId: string,
    transaction: DatabaseTransaction,
  ): Promise<void> {
    // The caller holds the authoritative Task lock. Never query through a separate
    // connection or use JWT scopes, a location-wide row, or organizational membership.
    try {
      const result = await transaction.query(
        `SELECT 1
         FROM user_management_scopes scope
         JOIN users actor ON actor.id = scope.user_id
         JOIN locations location ON location.id = scope.location_id
         JOIN divisions division ON division.id = scope.division_id
         JOIN location_divisions mapping
           ON mapping.location_id = scope.location_id AND mapping.division_id = scope.division_id
         WHERE scope.user_id = $1 AND scope.location_id = $2 AND scope.division_id = $3
           AND scope.active = true AND actor.active = true
           AND actor.roles @> '["DIVISION_MANAGER"]'::jsonb
           AND actor.location_ids @> $4::jsonb
           AND location.active = true AND division.active = true AND mapping.active = true
         LIMIT 1`,
        [userId, locationId, divisionId, JSON.stringify([locationId])],
      );
      if (result.rows.length !== 1) throw this.forbidden();
    } catch {
      // A missing/unavailable canonical source must never restore role+location-only access.
      throw this.forbidden();
    }
  }

  private forbidden(): ForbiddenException {
    return new ForbiddenException({
      error: "management_scope_forbidden",
      message: "Nu ai autoritate managerială pentru acest task.",
    });
  }
}
