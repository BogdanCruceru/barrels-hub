import { randomUUID } from "node:crypto";
import {
  type AdminUserMembershipDto,
  type AdminCreateUserMembershipInput,
  type AuthPrincipal,
  adminCreateUserMembershipSchema,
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
  AdminUserMembershipsRepository,
  UserMembershipTripleConflictError,
} from "./admin-user-memberships.repository";

@Injectable()
export class AdminUserMembershipsService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: AdminUserMembershipsRepository,
  ) {}

  async list(userId: string, principal: AuthPrincipal): Promise<AdminUserMembershipDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertUuid(userId, "userId");
    if (!(await this.repository.findUserById(userId))) throw this.userNotFound();
    return this.repository.listByUserId(userId);
  }

  async create(
    userId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertUuid(userId, "userId");
    const parsed = adminCreateUserMembershipSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }
    const input = parsed.data;

    try {
      return await this.repository.transaction((transaction) =>
        this.createInTransaction(userId, input, principal, transaction),
      );
    } catch (error) {
      if (error instanceof UserMembershipTripleConflictError) {
        const existing = await this.repository.findByTriple(
          userId,
          input.locationId,
          input.divisionId,
        );
        if (existing) throw this.existingMembershipConflict(existing);
      }
      throw error;
    }
  }

  // Internal composition only: caller owns authorization and transaction lifetime.
  async createInTransaction(
    userId: string,
    input: AdminCreateUserMembershipInput,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto> {
    await this.assertActiveInTransaction(userId, input, transaction);

    const existing = await this.repository.findByTriple(
      userId,
      input.locationId,
      input.divisionId,
      transaction,
    );
    if (existing) throw this.existingMembershipConflict(existing);

    const saved = await this.repository.create({ ...input, id: randomUUID(), userId }, transaction);
    await this.recordAudit("created", saved, principal, transaction);
    return saved;
  }

  async activate(
    userId: string,
    membershipId: string,
    principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertLifecycleIds(userId, membershipId);
    return this.setActive(userId, membershipId, true, principal);
  }

  async deactivate(
    userId: string,
    membershipId: string,
    principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    this.authorization.assertCanAdministerUsers(principal);
    this.assertLifecycleIds(userId, membershipId);
    return this.setActive(userId, membershipId, false, principal);
  }

  private async setActive(
    userId: string,
    membershipId: string,
    active: boolean,
    principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    return this.repository.transaction((transaction) =>
      this.setActiveInTransaction(userId, membershipId, active, principal, transaction),
    );
  }

  // Preserves standalone lifecycle conflicts, identity and audit semantics.
  async setActiveInTransaction(
    userId: string,
    membershipId: string,
    active: boolean,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto> {
    const user = await this.repository.findUserById(userId, transaction, true);
    if (!user) throw this.userNotFound();

    const current = await this.repository.findByIdForUpdate(membershipId, transaction);
    if (!current || current.userId !== userId) throw this.membershipNotFound();
    if (current.active === active) throw this.membershipStateConflict(active);

    if (active) {
      if (!user.active) throw this.userInactive();
      await this.assertOrganizationContext(current, transaction);
    }

    const saved = await this.repository.setActive(membershipId, active, transaction);
    if (!saved) throw this.membershipNotFound();
    await this.recordAudit(active ? "activated" : "deactivated", saved, principal, transaction, {
      previousActive: current.active,
    });
    return saved;
  }

  async assertActiveInTransaction(
    userId: string,
    input: AdminCreateUserMembershipInput,
    transaction: DatabaseTransaction,
  ): Promise<void> {
    await this.assertContextInTransaction(userId, input, transaction, true);
  }

  // Aggregate composition only: caller has established the same target-owned row
  // is already active under the target user lock. Inactive users/parents may keep
  // that history; this never creates or activates a row.
  async assertPreservedInTransaction(
    userId: string,
    input: AdminCreateUserMembershipInput,
    transaction: DatabaseTransaction,
  ): Promise<void> {
    await this.assertContextInTransaction(userId, input, transaction, false);
  }

  private async assertContextInTransaction(
    userId: string,
    input: AdminCreateUserMembershipInput,
    transaction: DatabaseTransaction,
    requireActiveContext: boolean,
  ): Promise<void> {
    const user = await this.repository.findUserById(userId, transaction, true);
    if (!user) throw this.userNotFound();
    if (requireActiveContext && !user.active) throw this.userInactive();
    await this.assertOrganizationContext(input, transaction, requireActiveContext);
  }

  private async assertOrganizationContext(
    membership: AdminCreateUserMembershipInput,
    transaction: DatabaseTransaction,
    requireActiveParents = true,
  ): Promise<void> {
    const location = await this.repository.findLocationById(
      membership.locationId,
      transaction,
      true,
    );
    if (!location) throw this.locationNotFound();

    const division = await this.repository.findDivisionById(
      membership.divisionId,
      transaction,
      true,
    );
    if (!division) throw this.divisionNotFound();
    if (requireActiveParents && (!location.active || !division.active)) throw this.parentInactive();

    const mapping = await this.repository.findLocationDivisionByPair(
      membership.locationId,
      membership.divisionId,
      transaction,
      true,
    );
    if (!mapping || (requireActiveParents && !mapping.active)) throw this.mappingUnavailable();
  }

  private async recordAudit(
    action: "activated" | "created" | "deactivated",
    membership: AdminUserMembershipDto,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
    lifecycle?: { previousActive: boolean },
  ): Promise<void> {
    await this.audit.record(
      {
        action: `user_membership.${action}`,
        actorId: principal.userId,
        metadata: {
          active: membership.active,
          divisionId: membership.divisionId,
          locationId: membership.locationId,
          ...(lifecycle ?? {}),
          userId: membership.userId,
        },
        resourceId: membership.id,
        resourceType: "user_membership",
      },
      transaction,
    );
  }

  private assertLifecycleIds(userId: string, membershipId: string): void {
    this.assertUuid(userId, "userId");
    this.assertUuid(membershipId, "membershipId");
  }

  private assertUuid(id: string, field: "membershipId" | "userId"): void {
    if (!isUUID(id)) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: { [field]: ["ID-ul trebuie să fie un UUID valid."] },
      });
    }
  }

  private userNotFound(): NotFoundException {
    return new NotFoundException({
      error: "user_not_found",
      message: "Utilizatorul nu există.",
    });
  }

  private locationNotFound(): NotFoundException {
    return new NotFoundException({
      error: "location_not_found",
      message: "Locația nu există.",
    });
  }

  private divisionNotFound(): NotFoundException {
    return new NotFoundException({
      error: "division_not_found",
      message: "Divizia nu există.",
    });
  }

  private membershipNotFound(): NotFoundException {
    return new NotFoundException({
      error: "user_membership_not_found",
      message: "Apartenența utilizatorului nu există.",
    });
  }

  private userInactive(): ConflictException {
    return new ConflictException({
      error: "membership_user_inactive",
      message: "Utilizatorul trebuie să fie activ.",
    });
  }

  private parentInactive(): ConflictException {
    return new ConflictException({
      error: "membership_parent_inactive",
      message: "Locația și divizia trebuie să fie active.",
    });
  }

  private mappingUnavailable(): ConflictException {
    return new ConflictException({
      error: "membership_mapping_unavailable",
      message: "Asocierea activă dintre locație și divizie nu este disponibilă.",
    });
  }

  private existingMembershipConflict(existing: AdminUserMembershipDto): ConflictException {
    if (existing.active) return this.membershipStateConflict(true);
    return new ConflictException({
      error: "membership_inactive_exists",
      existingMembershipId: existing.id,
      message: "Apartenența există deja, dar este inactivă.",
    });
  }

  private membershipStateConflict(active: boolean): ConflictException {
    return new ConflictException({
      error: active ? "membership_already_active" : "membership_already_inactive",
      message: `Apartenența este deja ${active ? "activă" : "inactivă"}.`,
    });
  }
}
