import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminOrganizationController } from "./admin-organization.controller";
import { AdminOrganizationRepository } from "./admin-organization.repository";
import { AdminOrganizationService } from "./admin-organization.service";

@Module({
  controllers: [AdminOrganizationController],
  imports: [AuthModule],
  exports: [AdminOrganizationRepository],
  providers: [AdminOrganizationRepository, AdminOrganizationService],
})
export class AdminOrganizationModule {}
