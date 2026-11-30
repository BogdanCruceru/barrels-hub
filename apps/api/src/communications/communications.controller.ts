import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  Header,
  ParseUUIDPipe,
  BadRequestException,
} from "@nestjs/common";
import type { AuthPrincipal } from "@barrels/contracts";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CommunicationRateGuard } from "./communication-rate.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { CommunicationService } from "./communication.service";
import { CommunicationMediaService } from "./communication-media.service";

function page(raw: string | undefined, fallback = 0) {
  if (raw === undefined) return fallback;
  if (!/^\d{1,10}$/u.test(raw) || Number(raw) > 2147483647) throw new BadRequestException();
  return Number(raw);
}
@Controller("communications")
@UseGuards(JwtAuthGuard, CommunicationRateGuard)
export class CommunicationsController {
  constructor(
    private readonly service: CommunicationService,
    private readonly media: CommunicationMediaService,
  ) {}
  @Get("directory")
  @Header("Cache-Control", "private, no-store")
  directory(
    @CurrentPrincipal() user: AuthPrincipal,
    @Query("q") q = "",
    @Query("offset") offset?: string,
  ) {
    return this.service.directory(user.userId, q, page(offset));
  }
  @Get("catalog")
  @Header("Cache-Control", "private, no-store")
  catalog(@CurrentPrincipal() user: AuthPrincipal) {
    return this.service.catalog(user.userId);
  }
  @Post("preview")
  @Header("Cache-Control", "private, no-store")
  preview(@CurrentPrincipal() user: AuthPrincipal, @Body() input: unknown) {
    return this.service.preview(user.userId, input);
  }
  @Get("")
  @Header("Cache-Control", "private, no-store")
  list(
    @CurrentPrincipal() user: AuthPrincipal,
    @Query("archived") archived?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.list(user.userId, archived === "true", page(offset));
  }
  @Post(":id/draft")
  @Header("Cache-Control", "private, no-store")
  draft(@CurrentPrincipal() user: AuthPrincipal, @Param("id", ParseUUIDPipe) id: string) {
    return this.service.draft(user.userId, id);
  }
  @Get("read-selection")
  @Header("Cache-Control", "private, no-store")
  readSelection(@CurrentPrincipal() user: AuthPrincipal) {
    return this.service.readSelection(user.userId);
  }
  @Post("read-selection")
  @Header("Cache-Control", "private, no-store")
  markSelectedRead(@CurrentPrincipal() user: AuthPrincipal, @Body() input: unknown) {
    return this.service.markSelectedRead(user.userId, input);
  }
  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  detail(@CurrentPrincipal() user: AuthPrincipal, @Param("id", ParseUUIDPipe) id: string) {
    return this.service.detail(user.userId, id);
  }
  @Get(":id/participants")
  @Header("Cache-Control", "private, no-store")
  members(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("offset") offset?: string,
    @Query("readStatus") readStatus?: string,
  ) {
    return readStatus === "1"
      ? this.service.participantReadPage(user.userId, id, page(offset))
      : this.service.members(user.userId, id, page(offset));
  }
  @Get(":id/messages")
  @Header("Cache-Control", "private, no-store")
  history(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("before") before?: string,
    @Query("after") after?: string,
  ) {
    return this.service.history(user.userId, id, page(before, 2147483647), page(after));
  }
  @Post(":id/messages")
  @Header("Cache-Control", "private, no-store")
  publish(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: unknown,
  ) {
    return this.service.publish(user.userId, id, input);
  }
  @Post(":id/preferences")
  @Header("Cache-Control", "private, no-store")
  preferences(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: unknown,
  ) {
    return this.service.preferences(user.userId, id, input);
  }
  @Get(":id/receipts/:operation")
  @Header("Cache-Control", "private, no-store")
  receipt(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("operation", ParseUUIDPipe) operation: string,
  ) {
    return this.service.receipt(user.userId, id, operation);
  }
  @Post(":id/media")
  @Header("Cache-Control", "private, no-store")
  reserve(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: unknown,
  ) {
    return this.media.reserve(user.userId, id, input);
  }
  @Post(":id/media/:media/finish")
  @Header("Cache-Control", "private, no-store")
  finish(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("media", ParseUUIDPipe) media: string,
  ) {
    return this.media.finish(user.userId, id, media);
  }
  @Post(":id/media/:media/cancel")
  @Header("Cache-Control", "private, no-store")
  cancel(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("media", ParseUUIDPipe) media: string,
  ) {
    return this.media.cancel(user.userId, id, media);
  }
  @Get(":id/media/:media/download")
  @Header("Cache-Control", "private, no-store")
  download(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("media", ParseUUIDPipe) media: string,
    @Query("thumbnail") thumb?: string,
  ) {
    return this.media.download(user.userId, id, media, thumb === "true");
  }
  @Get(":id/media")
  @Header("Cache-Control", "private, no-store")
  archive(
    @CurrentPrincipal() user: AuthPrincipal,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("kind") kind: string,
    @Query("offset") offset?: string,
  ) {
    return this.media.archive(user.userId, id, kind, page(offset));
  }
}
