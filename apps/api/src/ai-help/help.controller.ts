import { aiHelpFeedbackUpdateSchema, aiHelpPreferencesUpdateSchema, aiHelpQuestionSchema, aiHelpRevalidationSchema, aiHelpScreenSchema } from "@barrels/contracts";
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { type AuthenticatedRequest, JwtAuthGuard } from "../auth/auth.guard";
import { AiHelpService } from "./help.service";
import { copyableHelpText } from "./help-copy";
import { AiHelpQuality } from "./help-quality";

@Controller("help")
@UseGuards(JwtAuthGuard)
export class AiHelpController {
  constructor(private readonly help: AiHelpService, private readonly quality: AiHelpQuality) {}

  @Get("catalog")
  @Header("Cache-Control", "private, no-store")
  async catalog(@Req() request: AuthenticatedRequest, @Query("screen") input: unknown, @Query("operational") operational?: string,
    @Query("proof") proof?: string, @Query("objectives") objectives?: string, @Query("basis") basis?: string,
    @Query("v11") v11?: string, @Query("selections") selections?: string, @Query("saved") saved?: string,
    @Query("personalization") personalization?: string, @Query("semantic") semantic?: string) {
    const screen = aiHelpScreenSchema.safeParse(input);
    if (!screen.success) throw new BadRequestException({ error: "ai_help_input_invalid", message: "Secțiunea este invalidă." });
    const catalog = await this.help.catalog(request.principal, screen.data, operational === "1", proof === "1",
      objectives === "1", basis === "1", selections === "1", saved === "1", personalization === "1", semantic === "1");
    if (v11 !== "1") return catalog;
    const copy = process.env.AI_HELP_V11_COPY_ENABLED === "true";
    const quality = await this.quality.available();
    return copy || quality ? {
      ...catalog, features: { ...(copy ? { copy: true as const } : {}), ...(quality ? { quality: true as const } : {}) },
    } : catalog;
  }

  @Post("questions")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async question(@Req() request: AuthenticatedRequest, @Body() input: unknown, @Query("v11") v11?: string,
    @Query("personalization") personalization?: string) {
    const question = aiHelpQuestionSchema.safeParse(input);
    if (!question.success) throw new BadRequestException({ error: "ai_help_input_invalid", message: "Întrebarea este invalidă." });
    const principal = request.principal;
    const token = request.headers.authorization!.split(" ")[1]!;
    const negotiated = v11 === "1";
    const started = performance.now();
    let fromModel = false;
    const onModelReply = this.quality.enabled ? () => { fromModel = true; } : undefined;
    const reply = await this.help.ask(question.data, principal, token, onModelReply, personalization === "1").catch(async (error: unknown) => {
      await this.quality.capture(question.data, principal.userId, undefined, false, performance.now() - started, false);
      throw error;
    });
    const feedbackId = await this.quality.capture(question.data, principal.userId, reply,
      fromModel, performance.now() - started, negotiated);
    const copyText = negotiated && process.env.AI_HELP_V11_COPY_ENABLED === "true"
      ? copyableHelpText(reply, question.data.question) : undefined;
    return copyText || feedbackId ? {
      ...reply, ...(copyText ? { copyText } : {}), ...(feedbackId ? { feedbackId } : {}),
    } : reply;
  }

  @Put("preferences")
  @Header("Cache-Control", "private, no-store")
  preferences(@Req() request: AuthenticatedRequest, @Body() input: unknown) {
    const update = aiHelpPreferencesUpdateSchema.safeParse(input);
    if (!update.success) throw new BadRequestException({ error: "ai_help_preferences_invalid", message: "Preferințele sunt invalide." });
    return this.help.updatePreferences(request.principal, update.data.preferences);
  }

  @Put("answers/:id/feedback")
  @Header("Cache-Control", "private, no-store")
  feedback(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() input: unknown) {
    const feedback = aiHelpFeedbackUpdateSchema.safeParse(input);
    if (!feedback.success) throw new BadRequestException({ error: "ai_help_feedback_invalid", message: "Evaluarea este invalidă." });
    return this.quality.vote(request.principal.userId, id, feedback.data);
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
