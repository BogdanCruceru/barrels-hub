import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationModule } from "../organization/organization.module";
import { AdminUsersController } from "./admin-users.controller";
import { AdminUsersService } from "./admin-users.service";
import { AdminAuthorityProjection } from "./admin-authority-projection";
import { AdminUserAccessService } from "./admin-user-access.service";
import { AdminUserMembershipsModule } from "../admin-user-memberships/admin-user-memberships.module";
import { AdminUserManagementScopesModule } from "../admin-user-management-scopes/admin-user-management-scopes.module";
import { AdminOrganizationModule } from "../admin-organization/admin-organization.module";

@Module({
  controllers: [AdminUsersController],
  imports: [
    AuthModule,
    OrganizationModule,
    AdminOrganizationModule,
    AdminUserMembershipsModule,
    AdminUserManagementScopesModule,
  ],
  providers: [AdminUsersService, AdminUserAccessService, AdminAuthorityProjection],
})
export class AdminUsersModule {}
