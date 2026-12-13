import { aiHelpAnalyticsDays } from "@barrels/contracts";
import { BadRequestException, Controller, Get, Header, NotFoundException, Query, Req, UseGuards } from "@nestjs/common";
import { type AuthenticatedRequest, JwtAuthGuard } from "../auth/auth.guard";
import { AuthorizationService } from "../authorization/authorization.service";
import { AiHelpQuality } from "./help-quality";
import { AiHelpService } from "./help.service";

@Controller("admin/ai-analytics")
@UseGuards(JwtAuthGuard)
export class AiHelpAnalyticsController {
  constructor(private readonly authorization: AuthorizationService, private readonly quality: AiHelpQuality,
    private readonly help: AiHelpService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  async dashboard(@Req() request: AuthenticatedRequest, @Query("days") input: unknown) {
    this.authorization.assertCanAccessReports(request.principal);
    if (!this.quality.enabled) throw new NotFoundException();
    const days = aiHelpAnalyticsDays.safeParse(input === "7" ? 7 : input === "30" ? 30 : undefined);
    if (!days.success) throw new BadRequestException({ error: "ai_help_analytics_period_invalid", message: "Selectează 7 sau 30 de zile." });
    return this.quality.analytics(days.data, await this.help.generationAvailable(), this.help.budgetLimits);
  }
}
