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
  list(@CurrentPrincipal() principal: AuthPrincipal): LocationDto[] {
    const allowed = new Set(principal.locationIds);
    return this.organization.listLocations().filter((location) => allowed.has(location.id));
  }
}
