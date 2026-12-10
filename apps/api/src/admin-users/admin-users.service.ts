import {
  type AdminCreateUserInput,
  type AdminOrganizationPersonDto,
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
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AuditService } from "../audit/audit.service";
import { IdentityService, type UserMutationContext } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminUserAccessService, requireAccessTransaction } from "./admin-user-access.service";
import { AdminAuthorityProjection } from "./admin-authority-projection";

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly identity: IdentityService,
    private readonly organization: OrganizationService,
    @Optional() private readonly access?: AdminUserAccessService,
    @Optional() private readonly catalog?: AdminOrganizationRepository,
    @Optional() private readonly authority?: AdminAuthorityProjection,
  ) {}

  async list(principal: AuthPrincipal): Promise<AdminUserDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    return this.identity.listAdminUsers();
  }

  async accessState(userId: string, principal: AuthPrincipal, includeAuthority = false): Promise<AdminUserAccessStateDto> {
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
      const state = await this.access!.snapshot(user, requireAccessTransaction(context.transaction));
      return this.withAuthority(state, includeAuthority, context);
    });
  }

  async organizationPeople(dimension: string, id: string, principal: AuthPrincipal): Promise<AdminOrganizationPersonDto[]> {
    this.authorization.assertCanAdministerUsers(principal);
    if ((dimension !== "location" && dimension !== "division") || !isUUID(id))
      throw new BadRequestException("Selectează o locație sau o divizie validă.");
    return this.identity.withUserMutation([principal.userId], async context => {
      await this.assertCurrentAdmin(principal, context);
      if (!this.authority) throw new ServiceUnavailableException("Proiecția administrativă este indisponibilă.");
      return this.authority.people(requireAccessTransaction(context.transaction), dimension, id);
    });
  }

  async create(rawInput: unknown, principal: AuthPrincipal, includeAuthority = false): Promise<AdminUserDto> {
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
      await this.assertLocationsAllowed(input.locationIds, [], context);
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
      const state = input.accessConfiguration
        ? await this.access!.reconcile(
            saved,
            input.accessConfiguration,
            principal,
            requireAccessTransaction(context.transaction),
          )
        : saved;
      return this.withAuthority(state, includeAuthority, context);
    });
  }

  async update(userId: string, rawInput: unknown, principal: AuthPrincipal, includeAuthority = false): Promise<AdminUserDto> {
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
      const current = await this.identity.findAdminUser(userId, context);
      if (!current) throw new NotFoundException("Utilizatorul nu a fost găsit.");
      const currentAccess = input.accessConfiguration
        ? await this.access!.assertCurrentState(
          current,
          input.expectedAccessStateToken!,
          requireAccessTransaction(context.transaction),
        )
        : undefined;
      const retainEmptyAccess = !input.locationIds.length && currentAccess && input.accessConfiguration &&
        !input.accessConfiguration.memberships.length && !input.accessConfiguration.managementScopes.length && this.access!.sameAccess(
        currentAccess, { ...current, active: input.active, roles: input.roles, locationIds: input.locationIds },
        input.accessConfiguration,
      );
      if (!input.locationIds.length && !retainEmptyAccess)
        throw new BadRequestException("Selectează cel puțin o locație pentru noua configurație.");
      if (
        userId === principal.userId &&
        (!input.active || !input.roles.includes("EXECUTIVE_MANAGER"))
      ) {
        throw new ForbiddenException(
          "Nu îți poți dezactiva propriul cont și nu îți poți elimina rolul Executive Manager.",
        );
      }

      await this.assertLocationsAllowed(input.locationIds, current.locationIds, context);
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
      if (!input.accessConfiguration) return saved;
      const transaction = requireAccessTransaction(context.transaction);
      const state = await this.access!.reconcile(saved, input.accessConfiguration, principal, transaction);
      return this.withAuthority(state, includeAuthority, context);
    });
  }

  private async withAuthority<T extends AdminUserDto>(
    state: T, include: boolean, context: UserMutationContext,
  ): Promise<T> {
    if (!include || !this.authority || !context.transaction) return state;
    return { ...state, authority: await this.authority.user(context.transaction, state.id) };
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

  private async assertLocationsAllowed(
    locationIds: string[],
    previousLocationIds: string[],
    context: UserMutationContext,
  ): Promise<void> {
    const previous = new Set(previousLocationIds);
    const added = locationIds.filter((id) => !previous.has(id));
    if (!context.transaction) {
      // Memory/demo mode has no persisted catalog. Keep its existing pilot catalog.
      for (const id of added) {
        if (!(await this.organization.locationExists(id)))
          throw new BadRequestException("Una dintre locații nu există.");
      }
      return;
    }
    if (!this.catalog)
      throw new ServiceUnavailableException({
        error: "organization_catalog_unavailable",
        message: "Catalogul organizației nu este disponibil.",
      });
    // Lock ALL final locations, not just additions: aggregate reconciliation may
    // revisit retained locations, and must never acquire a lower ID afterward.
    const locations = await this.catalog.findLocationsByIdsForUpdate(
      locationIds,
      context.transaction,
    );
    const byId = new Map(locations.map((location) => [location.id, location]));
    // Retained historical IDs are not new grants. Do not force unrelated edits
    // to remove access after catalog deactivation (or repair historical data).
    if (added.some((id) => !byId.has(id)))
      throw new BadRequestException({
        error: "user_location_not_found",
        message: "Una dintre locațiile nou solicitate nu există.",
      });
    if (added.some((id) => !byId.get(id)!.active))
      throw new BadRequestException({
        error: "user_location_inactive",
        message: "Accesul nou poate fi acordat doar la locații active.",
      });
  }
}
