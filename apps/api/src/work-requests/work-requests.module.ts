import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationModule } from "../organization/organization.module";
import { AdminTaskResponsibleDivisionController } from "./admin-task-responsible-division.controller";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { BlockageReviewConfig } from "./blockage-review.config";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

@Module({
  controllers: [AdminTaskResponsibleDivisionController, WorkRequestsController],
  exports: [WorkRequestsRepository],
  imports: [AuthModule, OrganizationModule],
  providers: [
    AdminTaskResponsibleDivisionRepository,
    AdminTaskResponsibleDivisionService,
    BlockageReviewConfig,
    WorkRequestsRepository,
    WorkRequestsService,
  ],
})
export class WorkRequestsModule {}
