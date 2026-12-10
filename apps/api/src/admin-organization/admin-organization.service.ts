import { randomUUID } from "node:crypto";
import {
  type AdminDivisionDto,
  type AdminLocationDto,
  type AdminUpdateDivisionInput,
  type AdminUpdateLocationInput,
  type AuthPrincipal,
  adminCreateDivisionSchema,
  adminCreateLocationDivisionSchema,
  adminCreateLocationSchema,
  adminUpdateDivisionSchema,
  adminUpdateLocationSchema,
  type LocationDivisionDto,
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
  AdminOrganizationRepository,
  CatalogCodeConflictError,
  LocationDivisionPairConflictError,
} from "./admin-organization.repository";

type CatalogDto = AdminDivisionDto | AdminLocationDto;
type CatalogKind = "division" | "location";

@Injectable()
export class AdminOrganizationService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: AdminOrganizationRepository,
  ) {}

  async listLocations(principal: AuthPrincipal): Promise<AdminLocationDto[]> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    return this.repository.listLocations();
  }

  async createLocation(rawInput: unknown, principal: AuthPrincipal): Promise<AdminLocationDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    const input = this.parseInput(adminCreateLocationSchema.safeParse(rawInput));

    try {
      return await this.withCurrentAdministrator(principal, async (transaction) => {
        if (await this.repository.findLocationByCode(input.code, transaction)) {
          throw this.codeConflict("location");
        }
        const saved = await this.repository.createLocation(
          { ...input, id: randomUUID() },
          transaction,
        );
        await this.audit.record(
          {
            action: "location.created",
            actorId: principal.userId,
            metadata: { active: true, code: saved.code, name: saved.name },
            resourceId: saved.id,
            resourceType: "location",
          },
          transaction,
        );
        return saved;
      });
    } catch (error) {
      if (error instanceof CatalogCodeConflictError && error.kind === "location") {
        throw this.codeConflict("location");
      }
      throw error;
    }
  }

  async updateLocation(
    id: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<AdminLocationDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    const input = this.parseInput(adminUpdateLocationSchema.safeParse(rawInput));
    return this.updateName("location", id, input, principal);
  }

  async activateLocation(id: string, principal: AuthPrincipal): Promise<AdminLocationDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setActive("location", id, true, principal);
  }

  async deactivateLocation(id: string, principal: AuthPrincipal): Promise<AdminLocationDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setActive("location", id, false, principal);
  }

  async listDivisions(principal: AuthPrincipal): Promise<AdminDivisionDto[]> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    return this.repository.listDivisions();
  }

  async createDivision(rawInput: unknown, principal: AuthPrincipal): Promise<AdminDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    const input = this.parseInput(adminCreateDivisionSchema.safeParse(rawInput));

    try {
      return await this.withCurrentAdministrator(principal, async (transaction) => {
        if (await this.repository.findDivisionByCode(input.code, transaction)) {
          throw this.codeConflict("division");
        }
        const saved = await this.repository.createDivision(
          { ...input, id: randomUUID() },
          transaction,
        );
        await this.audit.record(
          {
            action: "division.created",
            actorId: principal.userId,
            metadata: { active: true, code: saved.code, name: saved.name },
            resourceId: saved.id,
            resourceType: "division",
          },
          transaction,
        );
        return saved;
      });
    } catch (error) {
      if (error instanceof CatalogCodeConflictError && error.kind === "division") {
        throw this.codeConflict("division");
      }
      throw error;
    }
  }

  async updateDivision(
    id: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<AdminDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    const input = this.parseInput(adminUpdateDivisionSchema.safeParse(rawInput));
    return this.updateName("division", id, input, principal);
  }

  async activateDivision(id: string, principal: AuthPrincipal): Promise<AdminDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setActive("division", id, true, principal);
  }

  async deactivateDivision(id: string, principal: AuthPrincipal): Promise<AdminDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setActive("division", id, false, principal);
  }

  async listLocationDivisions(principal: AuthPrincipal): Promise<LocationDivisionDto[]> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    return this.repository.listLocationDivisions();
  }

  async createLocationDivision(
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    const input = this.parseInput(adminCreateLocationDivisionSchema.safeParse(rawInput));

    try {
      return await this.withCurrentAdministrator(principal, async (transaction) => {
        const location = await this.repository.findLocationById(input.locationId, transaction);
        if (!location) throw this.notFound("location");

        const division = await this.repository.findDivisionById(input.divisionId, transaction);
        if (!division) throw this.notFound("division");

        if (!location.active) {
          throw this.mappingParentInactive("location", location.id);
        }
        if (!division.active) {
          throw this.mappingParentInactive("division", division.id);
        }

        const existing = await this.repository.findLocationDivisionByPair(
          input.locationId,
          input.divisionId,
          transaction,
        );
        if (existing) throw this.existingMappingConflict(existing);

        const saved = await this.repository.createLocationDivision(
          { ...input, id: randomUUID() },
          transaction,
        );
        await this.audit.record(
          {
            action: "location_division.created",
            actorId: principal.userId,
            metadata: {
              active: true,
              divisionCode: division.code,
              divisionId: division.id,
              locationCode: location.code,
              locationId: location.id,
            },
            resourceId: saved.id,
            resourceType: "location_division",
          },
          transaction,
        );
        return saved;
      });
    } catch (error) {
      if (error instanceof LocationDivisionPairConflictError) {
        const existing = await this.repository.findLocationDivisionByPair(
          input.locationId,
          input.divisionId,
        );
        if (existing) throw this.existingMappingConflict(existing);
        throw this.mappingStateConflict(true);
      }
      throw error;
    }
  }

  async activateLocationDivision(
    id: string,
    principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setLocationDivisionActive(id, true, principal);
  }

  async deactivateLocationDivision(
    id: string,
    principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    this.authorization.assertCanAdministerOrganizationCatalog(principal);
    this.assertUuid(id);
    return this.setLocationDivisionActive(id, false, principal);
  }

  private withCurrentAdministrator<T>(principal: AuthPrincipal, work: (transaction: DatabaseTransaction) => Promise<T>): Promise<T> {
    return this.repository.transaction(async transaction => {
      const roles = await this.repository.lockActiveUserRoles(principal.userId, transaction);
      this.authorization.assertCanAdministerOrganizationCatalog({ ...principal, roles });
      return work(transaction);
    });
  }

  private async updateName(
    kind: CatalogKind,
    id: string,
    input: AdminUpdateDivisionInput | AdminUpdateLocationInput,
    principal: AuthPrincipal,
  ): Promise<CatalogDto> {
    return this.withCurrentAdministrator(principal, async (transaction) => {
      const current = await this.findById(kind, id, transaction, true);
      if (!current) throw this.notFound(kind);
      const saved = await this.updateNameInRepository(kind, id, input.name, transaction);
      if (!saved) throw this.notFound(kind);
      await this.audit.record(
        {
          action: `${kind}.updated`,
          actorId: principal.userId,
          metadata: {
            code: saved.code,
            newName: saved.name,
            previousName: current.name,
          },
          resourceId: saved.id,
          resourceType: kind,
        },
        transaction,
      );
      return saved;
    });
  }

  private async setActive(
    kind: CatalogKind,
    id: string,
    active: boolean,
    principal: AuthPrincipal,
  ): Promise<CatalogDto> {
    return this.withCurrentAdministrator(principal, async (transaction) => {
      const current = await this.findById(kind, id, transaction, true);
      if (!current) throw this.notFound(kind);
      if (current.active === active) throw this.stateConflict(kind, active);
      const saved = await this.setActiveInRepository(kind, id, active, transaction);
      if (!saved) throw this.notFound(kind);
      await this.audit.record(
        {
          action: `${kind}.${active ? "activated" : "deactivated"}`,
          actorId: principal.userId,
          metadata: { active, code: saved.code, previousActive: current.active },
          resourceId: saved.id,
          resourceType: kind,
        },
        transaction,
      );
      return saved;
    });
  }

  private async setLocationDivisionActive(
    id: string,
    active: boolean,
    principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    return this.withCurrentAdministrator(principal, async (transaction) => {
      const current = await this.repository.findLocationDivisionById(id, transaction, true);
      if (!current) throw this.locationDivisionNotFound();
      if (current.active === active) throw this.mappingStateConflict(active);

      const location = await this.repository.findLocationById(current.locationId, transaction);
      if (!location) throw this.notFound("location");
      const division = await this.repository.findDivisionById(current.divisionId, transaction);
      if (!division) throw this.notFound("division");

      if (active && !location.active) {
        throw this.mappingParentInactive("location", location.id);
      }
      if (active && !division.active) {
        throw this.mappingParentInactive("division", division.id);
      }

      const saved = await this.repository.setLocationDivisionActive(id, active, transaction);
      if (!saved) throw this.locationDivisionNotFound();
      await this.audit.record(
        {
          action: `location_division.${active ? "activated" : "deactivated"}`,
          actorId: principal.userId,
          metadata: {
            active,
            divisionCode: division.code,
            divisionId: division.id,
            locationCode: location.code,
            locationId: location.id,
            previousActive: current.active,
          },
          resourceId: saved.id,
          resourceType: "location_division",
        },
        transaction,
      );
      return saved;
    });
  }

  private findById(
    kind: CatalogKind,
    id: string,
    transaction: DatabaseTransaction,
    forUpdate: boolean,
  ): Promise<CatalogDto | undefined> {
    return kind === "location"
      ? this.repository.findLocationById(id, transaction, forUpdate)
      : this.repository.findDivisionById(id, transaction, forUpdate);
  }

  private updateNameInRepository(
    kind: CatalogKind,
    id: string,
    name: string,
    transaction: DatabaseTransaction,
  ): Promise<CatalogDto | undefined> {
    return kind === "location"
      ? this.repository.updateLocationName(id, name, transaction)
      : this.repository.updateDivisionName(id, name, transaction);
  }

  private setActiveInRepository(
    kind: CatalogKind,
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<CatalogDto | undefined> {
    return kind === "location"
      ? this.repository.setLocationActive(id, active, transaction)
      : this.repository.setDivisionActive(id, active, transaction);
  }

  private parseInput<Input>(result: {
    data?: Input;
    error?: { flatten(): { fieldErrors: Record<string, string[] | undefined> } };
    success: boolean;
  }): Input {
    if (!result.success || result.data === undefined) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: result.error?.flatten().fieldErrors ?? {},
      });
    }
    return result.data;
  }

  private assertUuid(id: string): void {
    if (!isUUID(id)) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: { id: ["ID-ul trebuie să fie un UUID valid."] },
      });
    }
  }

  private codeConflict(kind: CatalogKind): ConflictException {
    return new ConflictException({
      error: `${kind}_code_conflict`,
      message: `Codul ${kind === "location" ? "locației" : "diviziei"} este deja folosit.`,
    });
  }

  private notFound(kind: CatalogKind): NotFoundException {
    return new NotFoundException({
      error: `${kind}_not_found`,
      message: `${kind === "location" ? "Locația" : "Divizia"} nu există.`,
    });
  }

  private locationDivisionNotFound(): NotFoundException {
    return new NotFoundException({
      error: "location_division_not_found",
      message: "Asocierea dintre locație și divizie nu există.",
    });
  }

  private mappingParentInactive(kind: CatalogKind, id: string): ConflictException {
    return new ConflictException({
      error: "mapping_parent_inactive",
      [kind === "location" ? "locationId" : "divisionId"]: id,
      message: `${kind === "location" ? "Locația" : "Divizia"} trebuie să fie activă.`,
    });
  }

  private existingMappingConflict(existing: LocationDivisionDto): ConflictException {
    if (existing.active) return this.mappingStateConflict(true);
    return new ConflictException({
      error: "mapping_inactive_exists",
      existingMappingId: existing.id,
      message: "Asocierea există deja, dar este inactivă.",
    });
  }

  private mappingStateConflict(active: boolean): ConflictException {
    return new ConflictException({
      error: active ? "mapping_already_active" : "mapping_already_inactive",
      message: `Asocierea este deja ${active ? "activă" : "inactivă"}.`,
    });
  }

  private stateConflict(kind: CatalogKind, active: boolean): ConflictException {
    return new ConflictException({
      error: "catalog_state_conflict",
      message: `${kind === "location" ? "Locația" : "Divizia"} este deja ${
        active ? "activă" : "inactivă"
      }.`,
    });
  }
}
