import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import { ForbiddenException, Injectable } from "@nestjs/common";

const managementRoles = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
  "ACCOUNTING",
  "MARKETING",
]);

const assignmentApproverRoles = new Set(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);
const managerNotificationRoles = new Set(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);
const operationalManagerRoles = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
]);

@Injectable()
export class AuthorizationService {
  assertCanAdministerUsers(principal: AuthPrincipal): void {
    if (!principal.roles.includes("EXECUTIVE_MANAGER")) {
      throw new ForbiddenException("Doar Executive Manager poate administra utilizatorii.");
    }
  }

  assertCanCreateRequest(principal: AuthPrincipal, locationId: string): void {
    if (!principal.locationIds.includes(locationId)) {
      throw new ForbiddenException("Nu poți crea o cerere pentru această locație.");
    }
  }

  canReadRequest(principal: AuthPrincipal, request: WorkRequestDto): boolean {
    if (request.reporterId === principal.userId) return true;
    if (request.assignmentProposal?.finalAssigneeId === principal.userId) return true;
    if (!principal.locationIds.includes(request.locationId)) return false;
    return principal.roles.some((role) => managementRoles.has(role));
  }

  assertCanApproveAssignment(principal: AuthPrincipal, locationId: string): void {
    if (
      !principal.locationIds.includes(locationId) ||
      !principal.roles.some((role) => assignmentApproverRoles.has(role))
    ) {
      throw new ForbiddenException(
        "Doar Executive Manager sau Division Manager poate decide atribuirea.",
      );
    }
  }

  canApproveAssignment(principal: AuthPrincipal, locationId: string): boolean {
    return (
      principal.locationIds.includes(locationId) &&
      principal.roles.some((role) => assignmentApproverRoles.has(role))
    );
  }

  canAssignDirectly(principal: AuthPrincipal, locationId: string): boolean {
    return this.canApproveAssignment(principal, locationId);
  }

  canReceiveManagerInboxNotifications(principal: AuthPrincipal, locationId: string): boolean {
    return (
      principal.locationIds.includes(locationId) &&
      principal.roles.some((role) => managerNotificationRoles.has(role))
    );
  }

  canVerifyTaskResolution(principal: AuthPrincipal, locationId: string): boolean {
    return (
      principal.locationIds.includes(locationId) &&
      principal.roles.some((role) => operationalManagerRoles.has(role))
    );
  }
}
