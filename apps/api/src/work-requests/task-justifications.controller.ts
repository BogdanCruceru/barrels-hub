import type { AuthPrincipal } from "@barrels/contracts";
import { Body, Controller, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { TaskJustificationsService } from "./task-justifications.service";

@Controller("requests/tasks/:taskId/unacknowledged-justifications")
@UseGuards(JwtAuthGuard)
export class TaskJustificationsController {
  constructor(private readonly service: TaskJustificationsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Param("taskId") taskId: string, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.service.list(taskId, principal);
  }

  @Post()
  @Header("Cache-Control", "no-store")
  create(@Param("taskId") taskId: string, @Body() input: unknown, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.service.create(taskId, input, principal);
  }

  @Post(":requestId/response")
  @Header("Cache-Control", "no-store")
  respond(@Param("taskId") taskId: string, @Param("requestId") requestId: string, @Body() input: unknown, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.service.respond(taskId, requestId, input, principal);
  }

  @Post(":requestId/review-events")
  @Header("Cache-Control", "no-store")
  review(@Param("taskId") taskId: string, @Param("requestId") requestId: string, @Body() input: unknown, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.service.review(taskId,requestId,input,principal);
  }
}

@Controller("requests/justification-notifications")
@UseGuards(JwtAuthGuard)
export class TaskJustificationNotificationsController {
  constructor(private readonly service: TaskJustificationsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentPrincipal() principal: AuthPrincipal) { return this.service.inbox(principal); }

  @Post(":id/read")
  @Header("Cache-Control", "no-store")
  read(@Param("id") id: string, @CurrentPrincipal() principal: AuthPrincipal) { return this.service.markNotificationRead(id, principal); }
}
