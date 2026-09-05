import type { AdminUserManagementScopeDto, AuthPrincipal } from "@barrels/contracts";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { AdminUserManagementScopesService } from "./admin-user-management-scopes.service";

@Controller("admin/users/:userId/management-scopes")
@UseGuards(JwtAuthGuard)
export class AdminUserManagementScopesController {
  constructor(private readonly managementScopes: AdminUserManagementScopesService) {}

  @Get()
  list(
    @Param("userId") userId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto[]> {
    return this.managementScopes.list(userId, principal);
  }

  @Post()
  create(
    @Param("userId") userId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    return this.managementScopes.create(userId, input, principal);
  }

  @Post(":scopeId/activate")
  @HttpCode(HttpStatus.OK)
  activate(
    @Param("userId") userId: string,
    @Param("scopeId") scopeId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    return this.managementScopes.activate(userId, scopeId, principal);
  }

  @Post(":scopeId/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param("userId") userId: string,
    @Param("scopeId") scopeId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserManagementScopeDto> {
    return this.managementScopes.deactivate(userId, scopeId, principal);
  }
}
