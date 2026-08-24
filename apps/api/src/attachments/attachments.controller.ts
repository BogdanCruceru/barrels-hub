import type {
  AttachmentDto,
  AuthPrincipal,
  InitiateAttachmentResponseDto,
  SignedDownloadResponseDto,
  TaskBlockageEpisodeDto,
} from "@barrels/contracts";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { AttachmentsService } from "./attachments.service";

@Controller("attachments")
@UseGuards(JwtAuthGuard)
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post("requests/:requestId/initiate")
  initiateForRequest(
    @Param("requestId") requestId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<InitiateAttachmentResponseDto> {
    return this.attachments.initiateForRequest(requestId, input, principal);
  }

  @Post("tasks/:taskId/initiate")
  initiateForTask(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<InitiateAttachmentResponseDto> {
    return this.attachments.initiateForTask(taskId, input, principal);
  }

  @Post(":attachmentId/finalize")
  @HttpCode(HttpStatus.OK)
  finalize(
    @Param("attachmentId") attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AttachmentDto> {
    return this.attachments.finalize(attachmentId, principal);
  }

  @Post(":attachmentId/cancel")
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param("attachmentId") attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AttachmentDto> {
    return this.attachments.cancel(attachmentId, principal);
  }

  @Get("requests/:requestId")
  listForRequest(
    @Param("requestId") requestId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AttachmentDto[]> {
    return this.attachments.listForRequest(requestId, principal);
  }

  @Get("tasks/:taskId")
  listForTask(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AttachmentDto[]> {
    return this.attachments.listForTask(taskId, principal);
  }

  @Get("tasks/:taskId/source-report")
  listSourceReportForTask(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AttachmentDto[]> {
    return this.attachments.listSourceReportForTask(taskId, principal);
  }

  @Get("tasks/:taskId/source-report/:attachmentId/download")
  downloadSourceReportForTask(
    @Param("taskId") taskId: string,
    @Param("attachmentId") attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<SignedDownloadResponseDto> {
    return this.attachments.createSourceReportDownload(taskId, attachmentId, principal);
  }

  @Get(":attachmentId/download")
  download(
    @Param("attachmentId") attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<SignedDownloadResponseDto> {
    return this.attachments.createDownload(attachmentId, principal);
  }
}

@Controller("requests/tasks")
@UseGuards(JwtAuthGuard)
export class TaskBlockageHistoryController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get(":taskId/blockage-history")
  list(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskBlockageEpisodeDto[]> {
    return this.attachments.listTaskBlockageHistory(taskId, principal);
  }
}
