import type {
  AuthPrincipal,
  TaskReportAssigneeOptionDto,
  TaskReportPreviewDto,
} from "@barrels/contracts";
import { Controller, Get, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { ReportingService } from "./reporting.service";

@Controller("admin/reports")
@UseGuards(JwtAuthGuard)
export class ReportingController {
  constructor(private readonly reporting: ReportingService) {}

  @Get("tasks")
  preview(
    @Query() query: Record<string, unknown>,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskReportPreviewDto> {
    return this.reporting.preview(query, principal);
  }

  @Get("tasks/assignees")
  assignees(
    @Query() query: Record<string, unknown>,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskReportAssigneeOptionDto[]> {
    return this.reporting.listAssigneeOptions(query, principal);
  }

  @Get("tasks/export")
  async export(
    @Query() query: Record<string, unknown>,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Buffer> {
    const exported = await this.reporting.export(query, principal);
    response.setHeader("Content-Type", exported.mime);
    response.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
    response.setHeader("Content-Length", String(exported.buffer.byteLength));
    return exported.buffer;
  }
}
