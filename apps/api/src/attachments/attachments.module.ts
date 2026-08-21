import { Module } from "@nestjs/common";
import { AttachmentProcessingWorker } from "./attachment-processing.worker";
import {
  attachmentRuntimeLoadersProvider,
  attachmentRuntimeProvider,
} from "./attachment-runtime.provider";
import { AttachmentStagingCleanupWorker } from "./attachment-staging-cleanup.worker";
import { AttachmentsConfig } from "./attachments.config";
import { AttachmentsRepository } from "./attachments.repository";

@Module({
  exports: [AttachmentsConfig, AttachmentsRepository],
  providers: [
    AttachmentsConfig,
    AttachmentsRepository,
    attachmentRuntimeLoadersProvider,
    attachmentRuntimeProvider,
    AttachmentProcessingWorker,
    AttachmentStagingCleanupWorker,
  ],
})
export class AttachmentsModule {}
