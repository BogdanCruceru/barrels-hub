import type { AdminOrganizationPersonDto, AdminUserAccessStateDto, AdminUserDto, AuthPrincipal } from "@barrels/contracts";
import { Body, Controller, Get, Header, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { AdminUsersService } from "./admin-users.service";

@Controller("admin/users")
@UseGuards(JwtAuthGuard)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<AdminUserDto[]> {
    return this.users.list(principal);
  }

  @Post()
  create(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Query("includeAuthority") includeAuthority?: string,
  ): Promise<AdminUserDto> {
    return this.users.create(input, principal, includeAuthority === "1");
  }

  @Get("organization-people")
  @Header("Cache-Control", "no-store")
  organizationPeople(
    @Query("dimension") dimension: string,
    @Query("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminOrganizationPersonDto[]> {
    return this.users.organizationPeople(dimension, id, principal);
  }

  @Get(":userId/access-state")
  @Header("Cache-Control", "no-store")
  accessState(
    @Param("userId") userId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Query("includeAuthority") includeAuthority?: string,
  ): Promise<AdminUserAccessStateDto> {
    return this.users.accessState(userId, principal, includeAuthority === "1");
  }

  @Patch(":userId")
  update(
    @Param("userId") userId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Query("includeAuthority") includeAuthority?: string,
  ): Promise<AdminUserDto> {
    return this.users.update(userId, input, principal, includeAuthority === "1");
  }
}
