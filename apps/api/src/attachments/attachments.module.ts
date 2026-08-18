import { Module } from "@nestjs/common";
import { AttachmentsConfig } from "./attachments.config";
import { AttachmentsRepository } from "./attachments.repository";

@Module({
  exports: [AttachmentsConfig, AttachmentsRepository],
  providers: [AttachmentsConfig, AttachmentsRepository],
})
export class AttachmentsModule {}
