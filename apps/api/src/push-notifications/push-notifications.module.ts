import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PushNotificationsController } from "./push-notifications.controller";
import { PushNotificationsRepository } from "./push-notifications.repository";
import { PushNotificationsService } from "./push-notifications.service";

@Module({
  controllers: [PushNotificationsController],
  exports: [PushNotificationsService],
  imports: [AuthModule],
  providers: [PushNotificationsRepository, PushNotificationsService],
})
export class PushNotificationsModule {}
