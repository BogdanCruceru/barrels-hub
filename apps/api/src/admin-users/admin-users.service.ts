import {
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminUserAccessStateDto,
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
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { IdentityService, type UserMutationContext } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminUserAccessService, requireAccessTransaction } from "./admin-user-access.service";

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly identity: IdentityService,
    private readonly organization: OrganizationService,
    @Optional() private readonly access?: AdminUserAccessService,
  ) {}

  async list(principal: AuthPrincipal): Promise<AdminUserDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    return this.identity.listAdminUsers();
  }

  async accessState(userId: string, principal: AuthPrincipal): Promise<AdminUserAccessStateDto> {
    this.authorization.assertCanAdministerUsers(principal);
    if (!isUUID(userId))
      throw new BadRequestException({
        error: "validation_failed",
        fields: { userId: ["ID-ul trebuie să fie un UUID valid."] },
      });
    return this.identity.withUserMutation([principal.userId, userId], async (context) => {
      await this.assertCurrentAdmin(principal, context);
      this.assertAccessSupported(context);
      const user = await this.identity.findAdminUser(userId, context);
      if (!user) throw new NotFoundException("Utilizatorul nu a fost găsit.");
      return this.access!.snapshot(user, requireAccessTransaction(context.transaction));
    });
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
      if (input.accessConfiguration) this.assertAccessSupported(context);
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
      return input.accessConfiguration
        ? this.access!.reconcile(
            saved,
            input.accessConfiguration,
            principal,
            requireAccessTransaction(context.transaction),
          )
        : saved;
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
      if (input.accessConfiguration) this.assertAccessSupported(context);
      this.assertLocationsExist(input.locationIds);
      const current = await this.identity.findAdminUser(userId, context);
      if (!current) throw new NotFoundException("Utilizatorul nu a fost găsit.");
      if (input.accessConfiguration) {
        await this.access!.assertCurrentState(
          current,
          input.expectedAccessStateToken!,
          requireAccessTransaction(context.transaction),
        );
      }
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
      return input.accessConfiguration
        ? this.access!.reconcile(
            saved,
            input.accessConfiguration,
            principal,
            requireAccessTransaction(context.transaction),
          )
        : saved;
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

  private assertAccessSupported(context: UserMutationContext): void {
    requireAccessTransaction(context.transaction);
    if (!this.access)
      throw new ServiceUnavailableException({
        error: "access_configuration_unavailable",
        message: "Configurarea atomică a accesului nu este disponibilă.",
      });
  }

  private assertLocationsExist(locationIds: string[]): void {
    const invalid = locationIds.filter(
      (locationId) => !this.organization.locationExists(locationId),
    );
    if (invalid.length > 0) throw new BadRequestException("Una dintre locații nu există.");
  }
}
