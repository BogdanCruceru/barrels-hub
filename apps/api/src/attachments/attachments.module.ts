import { Module } from "@nestjs/common";
import { AttachmentsConfig } from "./attachments.config";
import { AttachmentsRepository } from "./attachments.repository";
import { ImageProcessorPort } from "./image-processor.port";
import { SharpImageProcessorAdapter } from "./sharp-image-processor.adapter";

@Module({
  exports: [AttachmentsConfig, AttachmentsRepository, ImageProcessorPort],
  providers: [
    AttachmentsConfig,
    AttachmentsRepository,
    { provide: ImageProcessorPort, useClass: SharpImageProcessorAdapter },
  ],
})
export class AttachmentsModule {}
