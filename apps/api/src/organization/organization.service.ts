import { pilotLocations } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";

export interface LocationDto {
  id: string;
  code: string;
  name: string;
}

@Injectable()
export class OrganizationService {
  listLocations(): LocationDto[] {
    return pilotLocations.map((location) => ({ ...location }));
  }

  locationExists(locationId: string): boolean {
    return pilotLocations.some((location) => location.id === locationId);
  }
}
