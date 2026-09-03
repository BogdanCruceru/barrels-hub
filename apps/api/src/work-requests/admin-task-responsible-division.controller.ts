import type {
  AdminTaskResponsibleDivisionOptionsDto,
  AdminTaskResponsibleDivisionResultDto,
  AuthPrincipal,
} from "@barrels/contracts";
import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { AdminTaskResponsibleDivisionService } from "./admin-task-responsible-division.service";

@Controller("admin/tasks")
@UseGuards(JwtAuthGuard)
export class AdminTaskResponsibleDivisionController {
  constructor(private readonly responsibleDivision: AdminTaskResponsibleDivisionService) {}

  @Get(":taskId/responsible-division-options")
  options(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminTaskResponsibleDivisionOptionsDto> {
    return this.responsibleDivision.options(taskId, principal);
  }

  @Patch(":taskId/responsible-division")
  classify(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AdminTaskResponsibleDivisionResultDto> {
    return this.responsibleDivision.classify(taskId, input, principal);
  }
}
