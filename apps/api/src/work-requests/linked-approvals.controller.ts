import type { AuthPrincipal, LinkedApprovalDto } from "@barrels/contracts";
import { Body, Controller, Get, Headers, Param, Post, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { LinkedApprovalsService } from "./linked-approvals.service";

@Controller("requests/tasks/:taskId/approvals")
@UseGuards(JwtAuthGuard)
export class LinkedApprovalsController {
  constructor(private readonly approvals: LinkedApprovalsService) {}

  @Post()
  create(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @Headers("idempotency-key") key: string | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LinkedApprovalDto> {
    return this.approvals.create(taskId, input, key, principal);
  }

  @Get()
  list(@Param("taskId") taskId: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<LinkedApprovalDto[]> {
    return this.approvals.list(taskId, principal);
  }
}
