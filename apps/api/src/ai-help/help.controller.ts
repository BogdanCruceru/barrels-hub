import { aiHelpQuestionSchema, aiHelpRevalidationSchema, aiHelpScreenSchema } from "@barrels/contracts";
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Post, Query, Req, UseGuards } from "@nestjs/common";
import { type AuthenticatedRequest, JwtAuthGuard } from "../auth/auth.guard";
import { AiHelpService } from "./help.service";

@Controller("help")
@UseGuards(JwtAuthGuard)
export class AiHelpController {
  constructor(private readonly help: AiHelpService) {}

  @Get("catalog")
  @Header("Cache-Control", "private, no-store")
  catalog(@Req() request: AuthenticatedRequest, @Query("screen") input: unknown, @Query("operational") operational?: string,
    @Query("proof") proof?: string, @Query("objectives") objectives?: string, @Query("basis") basis?: string) {
    const screen = aiHelpScreenSchema.safeParse(input);
    if (!screen.success) throw new BadRequestException({ error: "ai_help_input_invalid", message: "Secțiunea este invalidă." });
    return this.help.catalog(request.principal, screen.data, operational === "1", proof === "1", objectives === "1", basis === "1");
  }

  @Post("questions")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  question(@Req() request: AuthenticatedRequest, @Body() input: unknown) {
    const question = aiHelpQuestionSchema.safeParse(input);
    if (!question.success) throw new BadRequestException({ error: "ai_help_input_invalid", message: "Întrebarea este invalidă." });
    return this.help.ask(question.data, request.principal, request.headers.authorization!.split(" ")[1]!);
  }

  @Post("revalidate")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  revalidate(@Req() request: AuthenticatedRequest, @Body() input: unknown) {
    const data = aiHelpRevalidationSchema.safeParse(input);
    if (!data.success) throw new BadRequestException({ error: "ai_help_input_invalid" });
    return this.help.revalidate(data.data, request.principal, request.headers.authorization!.split(" ")[1]!);
  }
}
