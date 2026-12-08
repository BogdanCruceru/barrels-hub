import { stagingObjectKey } from "./attachment-object-keys";
import { documentDraftCleanupType, draftCleanupType, type AttachmentsRepository } from "./attachments.repository";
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
    if (this.conversationCleanup || this.repository.supportsDocuments) {
      const event = await this.repository.nextCleanupEventType(this.conversationCleanup);
      if (!event) return "IDLE";
      if (event === draftCleanupType) {
        const completed = await this.repository.cleanConversationDraft((id, pdf) => this.removeDraftObjects(id, pdf));
        return completed ? "COMPLETED" : "IDLE";
      }
      if (event === documentDraftCleanupType) {
        const completed = await this.repository.cleanDocumentDraft(id => this.removeDraftObjects(id, true));
        return completed ? "COMPLETED" : "IDLE";
      }
    }
    const cleaned = await this.repository.processNextStagingCleanup(
      key => this.storage.deleteKnownStagingObject(key), this.conversationCleanup,
    );
    return cleaned ? "COMPLETED" : "IDLE";
  }

  private async removeDraftObjects(id: string, pdf: boolean): Promise<void> {
    if (pdf) {
      if (!this.storage.deleteDraftDocument) throw new Error("Document draft cleanup unavailable");
      await this.storage.deleteDraftDocument(id);
    } else {
      if (!this.storage.deleteConversationDraftObjects) throw new Error("Conversation draft cleanup unavailable");
      await this.storage.deleteConversationDraftObjects(id);
    }
    await this.storage.deleteKnownStagingObject(stagingObjectKey(id));
  }
}
