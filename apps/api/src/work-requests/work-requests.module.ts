import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationModule } from "../organization/organization.module";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

@Module({
  controllers: [WorkRequestsController],
  exports: [WorkRequestsRepository],
  imports: [AuthModule, OrganizationModule],
  providers: [WorkRequestsRepository, WorkRequestsService],
})
export class WorkRequestsModule {}
