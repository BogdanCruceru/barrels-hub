import { pilotLocations } from "@barrels/contracts";
import { Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { isUUID } from "class-validator";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { DatabaseService } from "../database/database.service";

export interface LocationDto {
  id: string;
  code: string;
  name: string;
}

@Injectable()
export class OrganizationService {
  constructor(
    @Optional() private readonly database?: DatabaseService,
    @Optional() private readonly catalog?: AdminOrganizationRepository,
  ) {}

  async listLocations(): Promise<LocationDto[]> {
    // Preserve the legacy catalog only in memory mode, where no persisted catalog exists.
    if (!this.database?.enabled) return pilotLocations.map((location) => ({ ...location }));
    return (await this.persistedCatalog().listLocations())
      .filter((location) => location.active)
      .map(({ id, code, name }) => ({ id, code, name }));
  }

  async locationExists(locationId: string): Promise<boolean> {
    if (!isUUID(locationId)) return false;
    if (!this.database?.enabled) return pilotLocations.some((location) => location.id === locationId);
    // Operational availability only; historical record access uses its existing policies.
    return (await this.persistedCatalog().findLocationById(locationId))?.active === true;
  }

  private persistedCatalog(): AdminOrganizationRepository {
    if (!this.catalog) {
      throw new ServiceUnavailableException({ error: "organization_catalog_unavailable" });
    }
    return this.catalog;
  }
}
