import type {
  AuthPrincipal,
  PushConfigurationDto,
  PushSubscriptionResultDto,
  PushSubscriptionStatusDto,
} from "@barrels/contracts";
import { Body, Controller, Delete, Get, Post, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { PushService } from "./push.service";

@Controller("push")
@UseGuards(JwtAuthGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get("configuration")
  configuration(): PushConfigurationDto {
    return this.push.configuration();
  }

  @Post("subscriptions")
  subscribe(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<PushSubscriptionResultDto> {
    return this.push.subscribe(input, principal);
  }

  @Delete("subscriptions")
  unsubscribe(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<PushSubscriptionResultDto> {
    return this.push.unsubscribe(input, principal);
  }

  @Post("subscriptions/status")
  status(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<PushSubscriptionStatusDto> {
    return this.push.status(input, principal);
  }
}
