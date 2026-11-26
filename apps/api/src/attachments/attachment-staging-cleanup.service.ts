import { stagingObjectKey } from "./attachment-object-keys";
import { draftCleanupType, type AttachmentsRepository } from "./attachments.repository";
import type { ObjectStoragePort } from "./object-storage.port";

export class AttachmentStagingCleanupService {
  constructor(
    private readonly repository: AttachmentsRepository,
    private readonly storage: ObjectStoragePort,
    private readonly conversationCleanup = false,
  ) {}

  async assertRuntimeReady(): Promise<void> {
    await this.repository.assertSchemaVersion9();
  }

  async processNext(): Promise<"COMPLETED" | "IDLE"> {
    if (this.conversationCleanup) {
      const event = await this.repository.nextCleanupEventType();
      if (!event) return "IDLE";
      if (event === draftCleanupType) {
        const completed = await this.repository.cleanConversationDraft(async id => {
          if (!this.storage.deleteConversationDraftObjects) throw new Error("Conversation draft cleanup unavailable");
          await this.storage.deleteConversationDraftObjects(id);
          await this.storage.deleteKnownStagingObject(stagingObjectKey(id));
        });
        return completed ? "COMPLETED" : "IDLE";
      }
    }
    const cleaned = await this.repository.processNextStagingCleanup(
      key => this.storage.deleteKnownStagingObject(key), this.conversationCleanup,
    );
    return cleaned ? "COMPLETED" : "IDLE";
  }
}
