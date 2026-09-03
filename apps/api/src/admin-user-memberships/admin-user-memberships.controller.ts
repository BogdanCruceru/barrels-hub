import type { AdminUserMembershipDto, AuthPrincipal } from "@barrels/contracts";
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
import { AdminUserMembershipsService } from "./admin-user-memberships.service";

@Controller("admin/users/:userId/memberships")
@UseGuards(JwtAuthGuard)
export class AdminUserMembershipsController {
  constructor(private readonly memberships: AdminUserMembershipsService) {}

  @Get()
  list(
    @Param("userId") userId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto[]> {
    return this.memberships.list(userId, principal);
  }

  @Post()
  create(
    @Param("userId") userId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    return this.memberships.create(userId, input, principal);
  }

  @Post(":membershipId/activate")
  @HttpCode(HttpStatus.OK)
  activate(
    @Param("userId") userId: string,
    @Param("membershipId") membershipId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    return this.memberships.activate(userId, membershipId, principal);
  }

  @Post(":membershipId/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivate(
    @Param("userId") userId: string,
    @Param("membershipId") membershipId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminUserMembershipDto> {
    return this.memberships.deactivate(userId, membershipId, principal);
  }
}
