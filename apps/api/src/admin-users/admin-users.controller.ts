import type { AdminUserDto, AuthPrincipal } from "@barrels/contracts";
import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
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
  ): Promise<AdminUserDto> {
    return this.users.create(input, principal);
  }

  @Patch(":userId")
  update(
    @Param("userId") userId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserDto> {
    return this.users.update(userId, input, principal);
  }
}
