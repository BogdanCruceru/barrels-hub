import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppModule } from "../app.module";
import {
  type AttachmentRuntimeLoaders,
  createAttachmentRuntime,
} from "./attachment-runtime.provider";
import { AttachmentsConfig } from "./attachments.config";
import type { AttachmentsRepository } from "./attachments.repository";
import { StorageConfigurationError } from "./object-storage.port";
import { SupabaseObjectStorageAdapter } from "./supabase-object-storage.adapter";

const storageEnvironment = {
  SUPABASE_STORAGE_S3_ACCESS_KEY_ID: "synthetic-access-key",
  SUPABASE_STORAGE_S3_ENDPOINT: "https://project-ref.storage.supabase.co/storage/v1/s3",
  SUPABASE_STORAGE_S3_REGION: "eu-central-1",
  SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY: "synthetic-secret-key",
};

const storageVariableNames = Object.keys(storageEnvironment) as Array<
  keyof typeof storageEnvironment
>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const name of ["ATTACHMENTS_ENABLED", "DATA_STORE", ...storageVariableNames]) {
    delete process.env[name];
  }
});

describe("attachment runtime provider", () => {
  it("does not read secrets or initialize Storage/Sharp when disabled", async () => {
    const config = new AttachmentsConfig(new ConfigService({ ATTACHMENTS_ENABLED: "false" }));
    const storageEnvironmentRead = vi.spyOn(config, "storageEnvironment");
    const loaders: AttachmentRuntimeLoaders = {
      createImageProcessor: vi.fn(),
      createStorage: vi.fn(),
    };

    await expect(
      createAttachmentRuntime(config, {} as AttachmentsRepository, loaders),
    ).resolves.toEqual({ enabled: false });
    expect(storageEnvironmentRead).not.toHaveBeenCalled();
    expect(loaders.createStorage).not.toHaveBeenCalled();
    expect(loaders.createImageProcessor).not.toHaveBeenCalled();
  });

  it.each(storageVariableNames)(
    "fails before Sharp initialization when %s is missing",
    async (key) => {
      const values: Record<string, string | undefined> = {
        ATTACHMENTS_ENABLED: "true",
        ...storageEnvironment,
        [key]: undefined,
      };
      const createImageProcessor = vi.fn();
      const loaders: AttachmentRuntimeLoaders = {
        createImageProcessor,
        createStorage: vi.fn(async (environment) => new SupabaseObjectStorageAdapter(environment)),
      };

      await expect(
        createAttachmentRuntime(
          new AttachmentsConfig(new ConfigService(values)),
          {} as AttachmentsRepository,
          loaders,
        ),
      ).rejects.toBeInstanceOf(StorageConfigurationError);
      expect(createImageProcessor).not.toHaveBeenCalled();
    },
  );

  it("constructs enabled services with valid mocked configuration", async () => {
    const storage = {
      createSignedDownload: vi.fn(),
      createSignedUpload: vi.fn(),
      deleteKnownStagingObject: vi.fn(),
      head: vi.fn(),
      read: vi.fn(),
      writeNormalized: vi.fn(),
    };
    const imageProcessor = { process: vi.fn() };
    const loaders: AttachmentRuntimeLoaders = {
      createImageProcessor: vi.fn().mockResolvedValue(imageProcessor),
      createStorage: vi.fn().mockResolvedValue(storage),
    };
    const runtime = await createAttachmentRuntime(
      new AttachmentsConfig(
        new ConfigService({ ATTACHMENTS_ENABLED: "true", ...storageEnvironment }),
      ),
      {} as AttachmentsRepository,
      loaders,
    );

    expect(runtime.enabled).toBe(true);
    expect(loaders.createStorage).toHaveBeenCalledWith(storageEnvironment);
    expect(loaders.createImageProcessor).toHaveBeenCalledTimes(1);
    if (runtime.enabled) {
      expect(runtime.processingService).toBeDefined();
      expect(runtime.cleanupService).toBeDefined();
      expect(runtime.storage).toBe(storage);
    }
  });

  it("starts and closes the complete Nest application without Storage secrets when disabled", async () => {
    process.env.ATTACHMENTS_ENABLED = "false";
    process.env.DATA_STORE = "memory";
    for (const name of storageVariableNames) delete process.env[name];

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    try {
      expect(app.get(AttachmentsConfig).enabled).toBe(false);
    } finally {
      await app.close();
    }
  });

  it.each(storageVariableNames)(
    "fails complete Nest startup before worker timers when enabled and %s is missing",
    async (key) => {
      vi.useFakeTimers();
      process.env.ATTACHMENTS_ENABLED = "true";
      process.env.DATA_STORE = "memory";
      for (const [name, value] of Object.entries(storageEnvironment)) {
        process.env[name] = value;
      }
      delete process.env[key];

      await expect(
        NestFactory.createApplicationContext(AppModule, { abortOnError: false, logger: false }),
      ).rejects.toBeInstanceOf(StorageConfigurationError);
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
    },
  );
});
