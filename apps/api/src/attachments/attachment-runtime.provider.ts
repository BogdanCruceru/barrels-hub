import type { Provider } from "@nestjs/common";
import { AttachmentProcessingService } from "./attachment-processing.service";
import { AttachmentStagingCleanupService } from "./attachment-staging-cleanup.service";
import { AttachmentsConfig } from "./attachments.config";
import { AttachmentsRepository } from "./attachments.repository";
import type { ImageProcessorPort } from "./image-processor.port";
import type { ObjectStoragePort } from "./object-storage.port";
import type { SupabaseObjectStorageEnvironment } from "./supabase-object-storage.adapter";

export const ATTACHMENT_RUNTIME = Symbol("ATTACHMENT_RUNTIME");
export const ATTACHMENT_RUNTIME_LOADERS = Symbol("ATTACHMENT_RUNTIME_LOADERS");

export interface AttachmentRuntimeLoaders {
  createImageProcessor(): Promise<ImageProcessorPort>;
  createStorage(environment: SupabaseObjectStorageEnvironment): Promise<ObjectStoragePort>;
}

export type AttachmentRuntime =
  | { enabled: false }
  | {
      cleanupService: AttachmentStagingCleanupService;
      enabled: true;
      processingService: AttachmentProcessingService;
      imageProcessor?: ImageProcessorPort;
      storage: ObjectStoragePort;
    };

export const defaultAttachmentRuntimeLoaders: AttachmentRuntimeLoaders = {
  async createImageProcessor() {
    const { SharpImageProcessorAdapter } = await import("./sharp-image-processor.adapter.js");
    return new SharpImageProcessorAdapter();
  },
  async createStorage(environment) {
    const { SupabaseObjectStorageAdapter } = await import("./supabase-object-storage.adapter.js");
    return new SupabaseObjectStorageAdapter(environment);
  },
};

export async function createAttachmentRuntime(
  config: AttachmentsConfig,
  repository: AttachmentsRepository,
  loaders: AttachmentRuntimeLoaders,
): Promise<AttachmentRuntime> {
  if (!config.enabled) return { enabled: false };

  const storage = await loaders.createStorage(config.storageEnvironment());
  const imageProcessor = await loaders.createImageProcessor();
  return {
    cleanupService: new AttachmentStagingCleanupService(repository, storage, config.conversationPhotosEnabled),
    enabled: true,
    imageProcessor,
    processingService: new AttachmentProcessingService(repository, storage, imageProcessor, undefined, config.conversationPhotosEnabled),
    storage,
  };
}

export const attachmentRuntimeLoadersProvider: Provider = {
  provide: ATTACHMENT_RUNTIME_LOADERS,
  useValue: defaultAttachmentRuntimeLoaders,
};

export const attachmentRuntimeProvider: Provider = {
  inject: [AttachmentsConfig, AttachmentsRepository, ATTACHMENT_RUNTIME_LOADERS],
  provide: ATTACHMENT_RUNTIME,
  useFactory: createAttachmentRuntime,
};
