import type { AuthPrincipal } from "@barrels/contracts";
import { Controller, Get, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { type LocationDto, OrganizationService } from "./organization.service";

@Controller("locations")
@UseGuards(JwtAuthGuard)
export class OrganizationController {
  constructor(private readonly organization: OrganizationService) {}

  @Get()
  async list(@CurrentPrincipal() principal: AuthPrincipal): Promise<LocationDto[]> {
    const allowed = new Set(principal.locationIds);
    if (allowed.size === 0) return [];
    return (await this.organization.listLocations()).filter((location) => allowed.has(location.id));
  }
}
