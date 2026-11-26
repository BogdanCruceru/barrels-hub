import type { AttachmentRole, AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ForbiddenException, Injectable } from "@nestjs/common";
import {
  requestAllowsAttachmentUpload,
  taskAllowsAttachmentUpload,
} from "../attachments/attachment-api.policy";

const managementRoles = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
  "ACCOUNTING",
  "MARKETING",
]);

const assignmentApproverRoles = new Set(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);
export const operationalManagerRoles: ReadonlySet<string> = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
]);

@Injectable()
export class AuthorizationService {
  assertCanClassifyTaskResponsibleDivision(principal: AuthPrincipal): void {
    if (!principal.roles.includes("EXECUTIVE_MANAGER")) {
      throw new ForbiddenException({
        error: "responsible_division_forbidden",
        message: "Doar Executive Manager poate clasifica divizia responsabilă.",
      });
    }
  }

  assertCanAccessReports(principal: AuthPrincipal): void {
    if (!principal.roles.includes("EXECUTIVE_MANAGER")) {
      throw new ForbiddenException({
        error: "reports_forbidden",
        message: "Doar Executive Manager poate accesa rapoartele.",
      });
    }
  }

  getAuthorizedReportLocationIds(principal: AuthPrincipal): string[] {
    this.assertCanAccessReports(principal);
    return [...new Set(principal.locationIds)];
  }

  getEffectiveReportLocationIds(
    principal: AuthPrincipal,
    requestedLocationIds?: readonly string[],
  ): string[] {
    const authorizedLocationIds = this.getAuthorizedReportLocationIds(principal);
    if (!requestedLocationIds?.length) return authorizedLocationIds;

    const authorized = new Set(authorizedLocationIds);
    if (requestedLocationIds.some((locationId) => !authorized.has(locationId))) {
      throw new ForbiddenException({
        error: "report_scope_forbidden",
        message: "Filtrul de raport conține o locație neautorizată.",
      });
    }
    return [...requestedLocationIds];
  }

  assertCanAdministerOrganizationCatalog(principal: AuthPrincipal): void {
    if (!principal.roles.includes("EXECUTIVE_MANAGER")) {
      throw new ForbiddenException({
        error: "admin_organization_forbidden",
        message: "Doar Executive Manager poate administra catalogul organizației.",
      });
    }
  }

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
    // Linked approvals have explicit parent-scoped routes. Generic request/attachment
    // access stays personal, never the legacy all-managers-in-location fallback.
    if (request.sourceTaskId) return request.reporterId === principal.userId && principal.locationIds.includes(request.locationId);
    if (request.reporterId === principal.userId) return true;
    if (request.assignmentProposal?.finalAssigneeId === principal.userId) return true;
    if (!principal.locationIds.includes(request.locationId)) return false;
    return principal.roles.some((role) => managementRoles.has(role));
  }

  canUploadRequestAttachment(principal: AuthPrincipal, request: WorkRequestDto): boolean {
    return (
      request.reporterId === principal.userId &&
      principal.locationIds.includes(request.locationId) &&
      requestAllowsAttachmentUpload(request)
    );
  }

  canUploadTaskAttachment(principal: AuthPrincipal, task: TaskDto, role: AttachmentRole): boolean {
    return (
      task.assigneeId === principal.userId &&
      principal.locationIds.includes(task.locationId) &&
      taskAllowsAttachmentUpload(task, role)
    );
  }

  canReadTaskAttachment(
    principal: AuthPrincipal,
    task: TaskDto,
    sourceRequest: WorkRequestDto,
  ): boolean {
    return task.assigneeId === principal.userId || this.canReadRequest(principal, sourceRequest);
  }

  canReadTaskSourceReport(principal: AuthPrincipal, task: TaskDto): boolean {
    return (
      task.assigneeId === principal.userId && principal.locationIds.includes(task.locationId)
    );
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

  assertCanReviewRequest(principal: AuthPrincipal, locationId: string): void {
    if (!this.canReviewRequest(principal, locationId)) {
      throw new ForbiddenException(
        "Doar un manager autorizat pentru locație poate prelua cererea spre analiză.",
      );
    }
  }

  canReviewRequest(principal: AuthPrincipal, locationId: string): boolean {
    return (
      principal.locationIds.includes(locationId) &&
      principal.roles.some((role) => operationalManagerRoles.has(role))
    );
  }

  canAssignDirectly(principal: AuthPrincipal, locationId: string): boolean {
    return this.canApproveAssignment(principal, locationId);
  }

  canReceiveTaskNotifications(principal: AuthPrincipal, locationId: string): boolean {
    return (
      principal.locationIds.includes(locationId) &&
      principal.roles.some((role) => operationalManagerRoles.has(role))
    );
  }
}
