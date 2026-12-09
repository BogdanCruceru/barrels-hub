import { AttentionOverviewService } from "./attention-overview.service";
import { Body, Controller, Get, Post, Header, Query, UseGuards } from "@nestjs/common";
import type { AuthPrincipal } from "@barrels/contracts";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { TaskAttentionService } from "./task-attention.service";

@Controller()
@UseGuards(JwtAuthGuard)
export class TaskAttentionController {
  constructor(private readonly service: TaskAttentionService, private readonly overviewService: AttentionOverviewService) {}
  @Get("attention-overview")
  @Header("Cache-Control", "no-store")
  overview(
    @CurrentPrincipal() actor: AuthPrincipal,
    @Query("includeConversation") includeConversation?: string,
    @Query("includeAcknowledgements") includeAcknowledgements?: string,
    @Query("includeTaskStarted") includeTaskStarted?: string,
    @Query("view") view?: string,
    @Query("general") general?:string,
    @Query("problemTriage") problemTriage?: string,
  ) {
    if (view === "badge" && includeConversation === "1" && includeAcknowledgements === "1" && includeTaskStarted === "1") {
      return this.overviewService.badge(actor,general==="1",problemTriage==="1");
    }
    return this.overviewService.overview(
      actor, includeConversation === "1", includeAcknowledgements === "1", includeTaskStarted === "1",general==="1",problemTriage==="1",
    );
  }
  @Post("information-read")
  @Header("Cache-Control", "no-store")
  readInformation(@Body() input: unknown, @CurrentPrincipal() actor: AuthPrincipal) { return this.overviewService.markInformationRead(input, actor); }
  @Get("managerial-workload")
  @Header("Cache-Control", "no-store")
  workload(@CurrentPrincipal() actor: AuthPrincipal) {
    return this.service.workload(actor);
  }
  @Get("task-assignment-notifications")
  @Header("Cache-Control", "no-store")
  inbox(
    @CurrentPrincipal() actor: AuthPrincipal,
    @Query("includeAcknowledgements") includeAcknowledgements?: string,
    @Query("includeTaskStarted") includeTaskStarted?: string,
  ) {
    return this.service.inbox(actor, includeAcknowledgements === "1", includeTaskStarted === "1");
  }
}
