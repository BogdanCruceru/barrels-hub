import type { AttachmentsRepository } from "./attachments.repository";
import type { ObjectStoragePort } from "./object-storage.port";

export class AttachmentStagingCleanupService {
  constructor(
    private readonly repository: AttachmentsRepository,
    private readonly storage: ObjectStoragePort,
  ) {}

  async assertRuntimeReady(): Promise<void> {
    await this.repository.assertSchemaVersion9();
  }

  async processNext(): Promise<"COMPLETED" | "IDLE"> {
    const completed = await this.repository.processNextStagingCleanup((objectKey) =>
      this.storage.deleteKnownStagingObject(objectKey),
    );
    return completed ? "COMPLETED" : "IDLE";
  }
}
