import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PushDeliveryConfig } from "./push-delivery.config";
import { PushDeliveryRepository } from "./push-delivery.repository";
import { PushDeliveryService } from "./push-delivery.service";
import { PUSH_RANDOM, PUSH_SENDER } from "./push-delivery.types";
import { PushRecipientResolver } from "./push-recipient-resolver";
import { PushSubscriptionsRepository } from "./push-subscriptions.repository";
import { PushController } from "./push.controller";
import { PushService } from "./push.service";
import { WebPushSender } from "./web-push.sender";

@Module({
  controllers: [PushController],
  imports: [AuthModule],
  providers: [
    PushService,
    PushSubscriptionsRepository,
    PushDeliveryConfig,
    PushDeliveryRepository,
    PushDeliveryService,
    PushRecipientResolver,
    WebPushSender,
    { provide: PUSH_SENDER, useExisting: WebPushSender },
    { provide: PUSH_RANDOM, useValue: Math.random },
  ],
})
export class PushModule {}
