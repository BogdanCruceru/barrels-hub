import { Module } from "@nestjs/common";
import {CommunicationsController} from "../communications/communications.controller";
import {CommunicationService} from "../communications/communication.service";
import {CommunicationMediaService} from "../communications/communication-media.service";
import { AuthModule } from "../auth/auth.module";
import { WorkRequestsModule } from "../work-requests/work-requests.module";
import { AttachmentProcessingWorker } from "./attachment-processing.worker";
import {
  attachmentRuntimeLoadersProvider,
  attachmentRuntimeProvider,
} from "./attachment-runtime.provider";
import { AttachmentStagingCleanupWorker } from "./attachment-staging-cleanup.worker";
import { AttachmentsConfig } from "./attachments.config";
import { AttachmentsController, TaskBlockageHistoryController } from "./attachments.controller";
import { AttachmentsRepository } from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";

@Module({
  controllers: [AttachmentsController, TaskBlockageHistoryController, CommunicationsController],
  exports: [AttachmentsConfig, AttachmentsRepository],
  imports: [AuthModule, WorkRequestsModule],
  providers: [
    CommunicationService,
    CommunicationMediaService,
    AttachmentsConfig,
    AttachmentsRepository,
    AttachmentsService,
    attachmentRuntimeLoadersProvider,
    attachmentRuntimeProvider,
    AttachmentProcessingWorker,
    AttachmentStagingCleanupWorker,
  ],
})
export class AttachmentsModule {}
