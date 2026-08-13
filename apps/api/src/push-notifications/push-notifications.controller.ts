import type {
  AuthPrincipal,
  PushConfigurationDto,
  PushDeliverySummaryDto,
} from "@barrels/contracts";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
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
  @HttpCode(HttpStatus.NO_CONTENT)
  async subscribe(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<void> {
    await this.pushNotifications.subscribe(input, principal);
  }

  @Post("test")
  test(
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<PushDeliverySummaryDto> {
    return this.pushNotifications.sendTest(input, principal.userId);
  }

  @Delete("subscriptions")
  @HttpCode(HttpStatus.NO_CONTENT)
  async unsubscribe(
    @Body("endpoint") endpoint: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<void> {
    await this.pushNotifications.unsubscribe(endpoint, principal);
  }
}
