import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PushSubscriptionsRepository } from "./push-subscriptions.repository";
import { PushController } from "./push.controller";
import { PushService } from "./push.service";

@Module({
  controllers: [PushController],
  imports: [AuthModule],
  providers: [PushService, PushSubscriptionsRepository],
})
export class PushModule {}
