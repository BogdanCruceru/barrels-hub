import {
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminUserDto,
  type AuthPrincipal,
  adminCreateUserSchema,
  adminUpdateUserSchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { IdentityService, type UserMutationContext } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly identity: IdentityService,
    private readonly organization: OrganizationService,
  ) {}

  async list(principal: AuthPrincipal): Promise<AdminUserDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    return this.identity.listAdminUsers();
  }

  async create(rawInput: unknown, principal: AuthPrincipal): Promise<AdminUserDto> {
    this.authorization.assertCanAdministerUsers(principal);
    return this.identity.withUserMutation([principal.userId], async (context) => {
      await this.assertCurrentAdmin(principal, context);
      const parsed = adminCreateUserSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new BadRequestException({
          error: "validation_failed",
          fields: parsed.error.flatten().fieldErrors,
        });
      }
      const input: AdminCreateUserInput = parsed.data;
      this.assertLocationsExist(input.locationIds);
      const saved = await this.identity.createUser(input, context);
      await this.audit.record(
        {
          action: "user.created",
          actorId: principal.userId,
          metadata: {
            active: saved.active,
            displayName: saved.displayName,
            locationIds: saved.locationIds,
            roles: saved.roles,
          },
          resourceId: saved.id,
          resourceType: "user",
        },
        context.transaction,
      );
      return saved;
    });
  }

  async update(userId: string, rawInput: unknown, principal: AuthPrincipal): Promise<AdminUserDto> {
    this.authorization.assertCanAdministerUsers(principal);
    return this.identity.withUserMutation([principal.userId, userId], async (context) => {
      await this.assertCurrentAdmin(principal, context);
      const parsed = adminUpdateUserSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new BadRequestException({
          error: "validation_failed",
          fields: parsed.error.flatten().fieldErrors,
        });
      }
      const input: AdminUpdateUserInput = parsed.data;
      this.assertLocationsExist(input.locationIds);
      const current = await this.identity.findAdminUser(userId, context);
      if (!current) throw new NotFoundException("Utilizatorul nu a fost găsit.");
      if (
        userId === principal.userId &&
        (!input.active || !input.roles.includes("EXECUTIVE_MANAGER"))
      ) {
        throw new ForbiddenException(
          "Nu îți poți dezactiva propriul cont și nu îți poți elimina rolul Executive Manager.",
        );
      }

      const saved = await this.identity.updateUser(userId, input, context);
      if (!saved) throw new NotFoundException("Utilizatorul nu a fost găsit.");
      await this.audit.record(
        {
          action: "user.updated",
          actorId: principal.userId,
          metadata: {
            active: saved.active,
            changedSecret: Boolean(input.secret),
            locationIds: saved.locationIds,
            previousActive: current.active,
            previousLocationIds: current.locationIds,
            previousRoles: current.roles,
            roles: saved.roles,
          },
          resourceId: saved.id,
          resourceType: "user",
        },
        context.transaction,
      );
      return saved;
    });
  }

  private async assertCurrentAdmin(
    principal: AuthPrincipal,
    context: UserMutationContext,
  ): Promise<void> {
    const actor = await this.identity.findAdminUser(principal.userId, context);
    if (!actor?.active) throw new ForbiddenException();
    this.authorization.assertCanAdministerUsers({ ...principal, roles: actor.roles });
  }

  private assertLocationsExist(locationIds: string[]): void {
    const invalid = locationIds.filter(
      (locationId) => !this.organization.locationExists(locationId),
    );
    if (invalid.length > 0) throw new BadRequestException("Una dintre locații nu există.");
  }
}
