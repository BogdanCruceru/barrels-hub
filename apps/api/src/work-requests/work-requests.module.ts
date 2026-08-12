import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrganizationModule } from "../organization/organization.module";
import { PushNotificationsModule } from "../push-notifications/push-notifications.module";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

@Module({
  controllers: [WorkRequestsController],
  imports: [AuthModule, OrganizationModule, PushNotificationsModule],
  providers: [WorkRequestsRepository, WorkRequestsService],
})
export class WorkRequestsModule {}
