import type { AuthPrincipal, PushConfigurationDto } from "@barrels/contracts";
import { Body, Controller, Delete, Get, Post, UseGuards } from "@nestjs/common";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PushNotificationsService } from "./push-notifications.service";

@Controller("push")
@UseGuards(JwtAuthGuard)
export class PushNotificationsController {
  constructor(private readonly pushNotifications: PushNotificationsService) {}

  @Get("configuration")
  configuration(): PushConfigurationDto {
    return this.pushNotifications.getConfiguration();
  }

  @Post("subscriptions")
  async subscribe(@Body() input: unknown, @CurrentPrincipal() principal: AuthPrincipal): Promise<void> {
    await this.pushNotifications.subscribe(input, principal);
  }

  @Delete("subscriptions")
  async unsubscribe(
    @Body("endpoint") endpoint: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<void> {
    await this.pushNotifications.unsubscribe(endpoint, principal);
  }
}
