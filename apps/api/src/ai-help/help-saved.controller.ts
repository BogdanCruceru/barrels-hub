import { aiHelpSavedDeleteRevisionSchema, aiHelpSavedWriteSchema } from "@barrels/contracts";
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Put, Query, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { AiHelpService } from "./help.service";
import { AiHelpSavedStore } from "./help-saved-store";

const invalid = () => new BadRequestException({
  error: "ai_help_saved_input", message: "Titlul, revizia sau selecția de schimburi este invalidă.",
});

function token(request: AuthenticatedRequest) { return request.headers.authorization!.split(" ")[1]!; }

@Controller("help/saved")
@UseGuards(JwtAuthGuard)
export class AiHelpSavedController {
  constructor(private readonly store: AiHelpSavedStore, private readonly help: AiHelpService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@Req() request: AuthenticatedRequest) {
    const result = await this.store.list(request.principal.userId);
    await this.help.savedIdentity(request.principal, token(request));
    return result;
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  async open(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const { principal } = request;
    const { item, capsules } = await this.store.open(principal.userId, id);
    const { version, turns, withheld } = await this.help.verifySavedTurns(principal, token(request), capsules, true);
    await this.store.confirmOpen(principal.userId, id, item.revision);
    await this.help.savedIdentity(principal, token(request), version);
    return { item, turns, withheld };
  }

  @Put(":id")
  @Header("Cache-Control", "private, no-store")
  async put(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() input: unknown) {
    const parsed = aiHelpSavedWriteSchema.safeParse(input);
    if (!parsed.success) throw invalid();
    const { principal } = request;
    let expected: string | undefined;
    if (parsed.data.capsules) {
      if (!await this.store.available()) throw new ServiceUnavailableException({ error: "ai_help_saved_unavailable" });
      const { version, withheld } = await this.help.verifySavedTurns(principal, token(request), parsed.data.capsules, false);
      if (Object.values(withheld).some(Boolean)) throw new ConflictException({
        error: "ai_help_saved_turn_withheld",
        message: "Cel puțin un schimb din selecție nu mai poate fi verificat. Salvarea nu a fost actualizată.",
      });
      expected = version;
    }
    return this.store.put(principal.userId, id, parsed.data, async () => {
      await this.help.savedIdentity(principal, token(request), expected);
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "private, no-store")
  async delete(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Query("revision") revision: unknown) {
    const parsed = aiHelpSavedDeleteRevisionSchema.safeParse(revision);
    if (!parsed.success) throw invalid();
    await this.store.delete(request.principal.userId, id, parsed.data, async () => {
      await this.help.savedIdentity(request.principal, token(request));
    });
  }
}
