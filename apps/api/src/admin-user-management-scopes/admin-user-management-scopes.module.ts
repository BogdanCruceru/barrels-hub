import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminUserManagementScopesController } from "./admin-user-management-scopes.controller";
import { AdminUserManagementScopesRepository } from "./admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "./admin-user-management-scopes.service";

@Module({
  controllers: [AdminUserManagementScopesController],
  imports: [AuthModule],
  exports: [AdminUserManagementScopesRepository, AdminUserManagementScopesService],
  providers: [AdminUserManagementScopesRepository, AdminUserManagementScopesService],
})
export class AdminUserManagementScopesModule {}
