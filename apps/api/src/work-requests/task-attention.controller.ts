import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import type { AuthPrincipal } from "@barrels/contracts";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { TaskAttentionService } from "./task-attention.service";

@Controller()
@UseGuards(JwtAuthGuard)
export class TaskAttentionController {
  constructor(private readonly service: TaskAttentionService) {}
  @Get("managerial-workload")
  @Header("Cache-Control", "no-store")
  workload(@CurrentPrincipal() actor: AuthPrincipal) {
    return this.service.workload(actor);
  }
  @Get("task-assignment-notifications")
  @Header("Cache-Control", "no-store")
  inbox(@CurrentPrincipal() actor: AuthPrincipal) {
    return this.service.inbox(actor);
  }
}
