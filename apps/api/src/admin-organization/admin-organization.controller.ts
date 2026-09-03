import type {
  AdminDivisionDto,
  AdminLocationDto,
  AuthPrincipal,
  LocationDivisionDto,
} from "@barrels/contracts";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { AdminOrganizationService } from "./admin-organization.service";

@Controller("admin")
@UseGuards(JwtAuthGuard)
export class AdminOrganizationController {
  constructor(private readonly organization: AdminOrganizationService) {}

  @Get("locations")
  listLocations(@CurrentPrincipal() principal: AuthPrincipal): Promise<AdminLocationDto[]> {
    return this.organization.listLocations(principal);
  }

  @Post("locations")
  createLocation(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminLocationDto> {
    return this.organization.createLocation(input, principal);
  }

  @Patch("locations/:id")
  updateLocation(
    @Param("id") id: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminLocationDto> {
    return this.organization.updateLocation(id, input, principal);
  }

  @Post("locations/:id/activate")
  @HttpCode(HttpStatus.OK)
  activateLocation(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminLocationDto> {
    return this.organization.activateLocation(id, principal);
  }

  @Post("locations/:id/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivateLocation(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminLocationDto> {
    return this.organization.deactivateLocation(id, principal);
  }

  @Get("divisions")
  listDivisions(@CurrentPrincipal() principal: AuthPrincipal): Promise<AdminDivisionDto[]> {
    return this.organization.listDivisions(principal);
  }

  @Post("divisions")
  createDivision(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminDivisionDto> {
    return this.organization.createDivision(input, principal);
  }

  @Patch("divisions/:id")
  updateDivision(
    @Param("id") id: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminDivisionDto> {
    return this.organization.updateDivision(id, input, principal);
  }

  @Post("divisions/:id/activate")
  @HttpCode(HttpStatus.OK)
  activateDivision(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminDivisionDto> {
    return this.organization.activateDivision(id, principal);
  }

  @Post("divisions/:id/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivateDivision(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminDivisionDto> {
    return this.organization.deactivateDivision(id, principal);
  }

  @Get("location-divisions")
  listLocationDivisions(
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LocationDivisionDto[]> {
    return this.organization.listLocationDivisions(principal);
  }

  @Post("location-divisions")
  createLocationDivision(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    return this.organization.createLocationDivision(input, principal);
  }

  @Post("location-divisions/:id/activate")
  @HttpCode(HttpStatus.OK)
  activateLocationDivision(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    return this.organization.activateLocationDivision(id, principal);
  }

  @Post("location-divisions/:id/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivateLocationDivision(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LocationDivisionDto> {
    return this.organization.deactivateLocationDivision(id, principal);
  }
}
