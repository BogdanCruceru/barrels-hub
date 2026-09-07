import type { AuthPrincipal, LinkedApprovalDto } from "@barrels/contracts";
import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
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

  @Post(":approvalId/supersede")
  supersede(
    @Param("taskId") taskId: string,
    @Param("approvalId") approvalId: string,
    @Body() input: unknown,
    @Headers("idempotency-key") key: string | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LinkedApprovalDto> {
    return this.approvals.supersede(taskId, approvalId, input, key, principal);
  }

  @Get("options")
  options(@Param("taskId") taskId: string, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.approvals.options(taskId, principal);
  }

  @Post(":approvalId/decision")
  @HttpCode(HttpStatus.OK)
  decide(
    @Param("taskId") taskId: string,
    @Param("approvalId") approvalId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<LinkedApprovalDto> {
    return this.approvals.decide(taskId, approvalId, input, principal);
  }

  @Get(":approvalId/decision-options")
  decisionOptions(@Param("taskId") taskId: string, @Param("approvalId") approvalId: string,
    @Query("divisionId") divisionId: string | undefined, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.approvals.decisionOptions(taskId, approvalId, divisionId, principal);
  }
}
