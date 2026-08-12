import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationController } from "./organization.controller";
import { OrganizationService } from "./organization.service";

@Module({
  controllers: [OrganizationController],
  exports: [OrganizationService],
  imports: [AuthModule],
  providers: [OrganizationService],
})
export class OrganizationModule {}
