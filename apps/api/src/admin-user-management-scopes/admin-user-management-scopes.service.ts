import { randomUUID } from "node:crypto";
import {
  type AdminUserManagementScopeDto,
  type AdminCreateUserManagementScopeInput,
  type AuthPrincipal,
  adminCreateUserManagementScopeSchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseTransaction } from "../database/database.service";
import {
  AdminUserManagementScopesRepository,
  ManagementScopeConflictError,
  type ManagementScopeUserState,
} from "./admin-user-management-scopes.repository";

@Injectable()
export class AdminUserManagementScopesService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: AdminUserManagementScopesRepository,
  ) {}

  async list(userId: string, principal: AuthPrincipal): Promise<AdminUserManagementScopeDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertUuid(userId, "userId");
    if (!(await this.repository.findUserById(userId))) throw this.notFound("user");
    return this.repository.listByUserId(userId);
  }

  async create(
    userId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertUuid(userId, "userId");
    const parsed = adminCreateUserManagementScopeSchema.safeParse(rawInput);
    if (!parsed.success)
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    const input = parsed.data;
    try {
      return await this.repository.transaction((transaction) =>
        this.createInTransaction(userId, input, principal, transaction),
      );
    } catch (error) {
      if (error instanceof ManagementScopeConflictError) {
        const existing = await this.repository.findByTriple(
          userId,
          input.locationId,
          input.divisionId,
        );
        if (existing) throw this.existingConflict(existing);
        throw this.conflict(
          "conflict",
          "Configurația s-a schimbat. Reîncarcă și încearcă din nou.",
        );
      }
      throw error;
    }
  }

  // Internal composition only: caller owns authorization and transaction lifetime.
  async createInTransaction(
    userId: string,
    input: AdminCreateUserManagementScopeInput,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto> {
    const user = await this.repository.findUserById(userId, transaction, true);
    if (!user) throw this.notFound("user");
    await this.assertContext(user, input, transaction);
    const existing = await this.repository.findByTriple(
      userId,
      input.locationId,
      input.divisionId,
      transaction,
    );
    if (existing) throw this.existingConflict(existing);
    const saved = await this.repository.create({ ...input, id: randomUUID(), userId }, transaction);
    await this.recordAudit("created", saved, principal, transaction, null);
    return saved;
  }

  async activate(
    userId: string,
    scopeId: string,
    principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    return this.setActive(userId, scopeId, true, principal);
  }

  async deactivate(
    userId: string,
    scopeId: string,
    principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    return this.setActive(userId, scopeId, false, principal);
  }

  private async setActive(
    userId: string,
    scopeId: string,
    active: boolean,
    principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertUuid(userId, "userId");
    this.assertUuid(scopeId, "scopeId");
    return this.repository.transaction((transaction) =>
      this.setActiveInTransaction(userId, scopeId, active, principal, transaction),
    );
  }

  // Preserves standalone lifecycle conflicts, identity and audit semantics.
  async setActiveInTransaction(
    userId: string,
    scopeId: string,
    active: boolean,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto> {
    const user = await this.repository.findUserById(userId, transaction, true);
    if (!user) throw this.notFound("user");
    const current = await this.repository.findByIdForUpdate(scopeId, transaction);
    if (!current || current.userId !== userId) throw this.notFound("management_scope");
    if (current.active === active) throw this.stateConflict(active);
    if (active) await this.assertContext(user, current, transaction);
    const saved = await this.repository.setActive(scopeId, active, transaction);
    if (!saved) throw this.notFound("management_scope");
    await this.recordAudit(
      active ? "reactivated" : "deactivated",
      saved,
      principal,
      transaction,
      current.active,
    );
    return saved;
  }

  async assertActiveInTransaction(
    userId: string,
    input: AdminCreateUserManagementScopeInput,
    transaction: DatabaseTransaction,
  ): Promise<void> {
    await this.assertContextInTransaction(userId, input, transaction, true);
  }

  // Aggregate composition only: caller has established the same target-owned row
  // is already active under the target user lock. Inactive users/parents may keep
  // that history; this never creates or activates a row.
  async assertPreservedInTransaction(
    userId: string,
    input: AdminCreateUserManagementScopeInput,
    transaction: DatabaseTransaction,
  ): Promise<void> {
    await this.assertContextInTransaction(userId, input, transaction, false);
  }

  private async assertContextInTransaction(
    userId: string,
    input: AdminCreateUserManagementScopeInput,
    transaction: DatabaseTransaction,
    requireActiveContext: boolean,
  ): Promise<void> {
    const user = await this.repository.findUserById(userId, transaction, true);
    if (!user) throw this.notFound("user");
    await this.assertContext(user, input, transaction, requireActiveContext);
  }

  private async assertContext(
    user: ManagementScopeUserState,
    scope: { locationId: string; divisionId: string | null },
    transaction: DatabaseTransaction,
    requireActiveContext = true,
  ): Promise<void> {
    if (requireActiveContext && !user.active)
      throw this.conflict("user_inactive", "Utilizatorul trebuie să fie activ.");
    // A compatible role validates configuration shape only; it grants no authority here.
    const requiredRole = scope.divisionId === null ? "LOCATION_MANAGER" : "DIVISION_MANAGER";
    if (!user.roles.includes(requiredRole))
      throw this.conflict(
        "role_incompatible",
        "Rolurile utilizatorului nu permit acest tip de scope managerial.",
      );
    if (!user.location_ids.includes(scope.locationId))
      throw this.conflict(
        "location_access_missing",
        "Locația nu este în accesul actual al utilizatorului.",
      );
    const location = await this.repository.findLocationById(scope.locationId, transaction);
    if (!location) throw this.notFound("location");
    if (requireActiveContext && !location.active)
      throw this.conflict("parent_inactive", "Locația trebuie să fie activă.");
    if (scope.divisionId === null) return;
    const division = await this.repository.findDivisionById(scope.divisionId, transaction);
    if (!division) throw this.notFound("division");
    if (requireActiveContext && !division.active)
      throw this.conflict("parent_inactive", "Divizia trebuie să fie activă.");
    const mapping = await this.repository.findLocationDivisionByPair(
      scope.locationId,
      scope.divisionId,
      transaction,
    );
    if (!mapping || (requireActiveContext && !mapping.active))
      throw this.conflict(
        "mapping_unavailable",
        "Asocierea activă Locație–Divizie nu este disponibilă.",
      );
  }

  private async recordAudit(
    action: "created" | "deactivated" | "reactivated",
    scope: AdminUserManagementScopeDto,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
    previousActive: boolean | null,
  ): Promise<void> {
    await this.audit.record(
      {
        action: `management_scope.${action}`,
        actorId: principal.userId,
        resourceId: scope.id,
        resourceType: "management_scope",
        metadata: {
          userId: scope.userId,
          locationId: scope.locationId,
          divisionId: scope.divisionId,
          previousActive,
          active: scope.active,
        },
      },
      transaction,
    );
  }

  private assertUuid(id: string, field: "userId" | "scopeId"): void {
    if (!isUUID(id))
      throw new BadRequestException({
        error: "validation_failed",
        fields: { [field]: ["ID-ul trebuie să fie un UUID valid."] },
      });
  }

  private notFound(
    entity: "user" | "location" | "division" | "management_scope",
  ): NotFoundException {
    return new NotFoundException({
      error: `${entity}_not_found`,
      message: "Resursa solicitată nu există.",
    });
  }

  private conflict(code: string, message: string): ConflictException {
    return new ConflictException({ error: `management_scope_${code}`, message });
  }

  private stateConflict(active: boolean): ConflictException {
    return this.conflict(
      active ? "already_active" : "already_inactive",
      `Scope-ul este deja ${active ? "activ" : "inactiv"}.`,
    );
  }

  private existingConflict(scope: AdminUserManagementScopeDto): ConflictException {
    if (scope.active) return this.stateConflict(true);
    return new ConflictException({
      error: "management_scope_inactive_exists",
      existingScopeId: scope.id,
      message: "Scope-ul există deja, dar este inactiv. Reactivează aceeași înregistrare.",
    });
  }
}
