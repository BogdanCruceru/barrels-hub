import type { AuthPrincipal } from "@barrels/contracts";
import { Controller, Get, Query, StreamableFile, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { RequestReportingService } from "./request-reporting.service";

@Controller("admin/reports/requests")
@UseGuards(JwtAuthGuard)
export class RequestReportingController {
  constructor(private readonly reporting: RequestReportingService) {}
  @Get()
  preview(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.reporting.preview(query, principal);
  }
  @Get("reporters")
  reporters(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.reporting.reporters(query, principal);
  }
  @Get("export")
  async export(
    @Query() query: Record<string, unknown>,
    @CurrentPrincipal() principal: AuthPrincipal,
  ) {
    const file = await this.reporting.export(query, principal);
    return new StreamableFile(file.buffer, {
      type: file.mime,
      length: file.buffer.byteLength,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}
