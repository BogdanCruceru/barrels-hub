import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminUserMembershipsController } from "./admin-user-memberships.controller";
import { AdminUserMembershipsRepository } from "./admin-user-memberships.repository";
import { AdminUserMembershipsService } from "./admin-user-memberships.service";

@Module({
  controllers: [AdminUserMembershipsController],
  imports: [AuthModule],
  exports: [AdminUserMembershipsRepository, AdminUserMembershipsService],
  providers: [AdminUserMembershipsRepository, AdminUserMembershipsService],
})
export class AdminUserMembershipsModule {}
