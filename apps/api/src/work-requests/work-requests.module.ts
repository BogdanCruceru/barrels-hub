import { AttentionOverviewService } from "./attention-overview.service";
import { Module } from "@nestjs/common";
import { TaskAttentionController } from "./task-attention.controller";
import { TaskAttentionService } from "./task-attention.service";
import { TaskConversationService } from "./task-conversation.service";
import { TaskTimelineService } from "./task-timeline.service";
import { AuthModule } from "../auth/auth.module";
import { OrganizationModule } from "../organization/organization.module";
import { AdminTaskResponsibleDivisionController } from "./admin-task-responsible-division.controller";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { BlockageReviewConfig } from "./blockage-review.config";
import { LinkedApprovalsController } from "./linked-approvals.controller";
import { LinkedApprovalsService } from "./linked-approvals.service";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";
import { TaskOperationalEventsRepository } from "./task-operational-events.repository";
import { TaskJustificationsController, TaskJustificationNotificationsController } from "./task-justifications.controller";
import { TaskJustificationsService } from "./task-justifications.service";

@Module({
  // Register literal requests/* controllers before WorkRequestsController's
  // requests/:id catch-all. Express resolves the first matching route.
  controllers: [TaskAttentionController, AdminTaskResponsibleDivisionController, LinkedApprovalsController, TaskJustificationsController, TaskJustificationNotificationsController, WorkRequestsController],
  exports: [TaskOperationalEventsRepository, WorkRequestsRepository, WorkRequestsService, TaskAttentionService, AttentionOverviewService, TaskTimelineService],
  imports: [AuthModule, OrganizationModule],
  providers: [
    TaskAttentionService,
    TaskConversationService,
    TaskTimelineService,
    AttentionOverviewService,
    TaskJustificationsService,
    LinkedApprovalsService,
    AdminTaskResponsibleDivisionRepository,
    AdminTaskResponsibleDivisionService,
    AssignmentEligibilityRepository,
    BlockageReviewConfig,
    TaskOperationalEventsRepository,
    WorkRequestsRepository,
    WorkRequestsService,
  ],
})
export class WorkRequestsModule {}
