import { Module } from "@nestjs/common";
import { AdminOrganizationModule } from "../admin-organization/admin-organization.module";
import { AuthModule } from "../auth/auth.module";
import { OrganizationController } from "./organization.controller";
import { OrganizationService } from "./organization.service";

@Module({
  controllers: [OrganizationController],
  exports: [OrganizationService],
  imports: [AuthModule, AdminOrganizationModule],
  providers: [OrganizationService],
})
export class OrganizationModule {}
