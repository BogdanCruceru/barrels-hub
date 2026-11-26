import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import { AttachmentsConfig } from "../attachments/attachments.config";
import { createAttachmentRuntime } from "../attachments/attachment-runtime.provider";
import type { AttachmentsRepository } from "../attachments/attachments.repository";
import { FakeObjectStorageAdapter } from "../attachments/fake-object-storage.adapter";
import type { ImageProcessorPort } from "../attachments/image-processor.port";
import { commercialStartupEnabled } from "./commercial-startup";

const base = { COMMERCIAL_STARTUP_MODE:"verify-legacy-v22", DATABASE_TLS_MODE:"verify-full", DATA_STORE:"postgres", API_SCHEMA_POLICY:"verify" };
const s3 = { SUPABASE_STORAGE_S3_ENDPOINT:"https://iejwixsxkesqyfrwscdr.storage.supabase.co/storage/v1/s3",
  SUPABASE_STORAGE_S3_REGION:"eu-central-1", SUPABASE_STORAGE_S3_ACCESS_KEY_ID:"synthetic-id",
  SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY:"synthetic-secret" };
const on = { ...base, ...s3, ATTACHMENTS_ENABLED:"true", TASK_CONVERSATION_ENABLED:"true", TASK_CONVERSATION_PHOTOS_ENABLED:"true" };

describe("Commercial v22 photo startup", () => {
  it("starts with capability off and no Storage configuration", async () => {
    const config = new ConfigService(base);
    expect(commercialStartupEnabled(config)).toBe(true);
    const loaders = { createStorage:vi.fn(), createImageProcessor:vi.fn() };
    expect(await createAttachmentRuntime(new AttachmentsConfig(config), {} as AttachmentsRepository, loaders)).toEqual({enabled:false});
    expect(loaders.createStorage).not.toHaveBeenCalled();
    expect(loaders.createImageProcessor).not.toHaveBeenCalled();
  });
  it("supports the enabled profile using only an in-memory Storage fixture", async () => {
    const config = new ConfigService(on);
    expect(commercialStartupEnabled(config)).toBe(true);
    const attachments = new AttachmentsConfig(config);
    expect(attachments.conversationPhotosEnabled).toBe(true);
    const storage = new FakeObjectStorageAdapter();
    const loaders = {createStorage:vi.fn(async () => storage), createImageProcessor:vi.fn(async () => ({} as ImageProcessorPort))};
    const runtime = await createAttachmentRuntime(attachments, {} as AttachmentsRepository, loaders);
    expect(runtime.enabled && runtime.storage).toBe(storage);
    expect(loaders.createStorage).toHaveBeenCalledTimes(1);
  });
  it.each(Object.keys(s3))("fails with active photos and missing %s", key => {
    expect(() => commercialStartupEnabled(new ConfigService({...on,[key]:undefined}))).toThrow();
  });
  it.each(["http://test.invalid", "https://other.storage.supabase.co/storage/v1/s3", s3.SUPABASE_STORAGE_S3_ENDPOINT + "?query=1"])("refuses an invalid Storage destination", endpoint => {
    expect(() => commercialStartupEnabled(new ConfigService({...on,SUPABASE_STORAGE_S3_ENDPOINT:endpoint}))).toThrow();
  });
  it("requires a strict mode in the bound Railway project and refuses incompatible flags", () => {
    expect(() => commercialStartupEnabled(new ConfigService({RAILWAY_PROJECT_ID:"e46cb947-e96d-4fbe-8812-cefb98b64425"}))).toThrow("COMMERCIAL_STARTUP_MODE_REQUIRED");
    expect(() => commercialStartupEnabled(new ConfigService({...on,DATABASE_PROVIDER_PROFILE:"supabase-clean-v1"}))).toThrow();
    expect(() => commercialStartupEnabled(new ConfigService({...on,ATTACHMENTS_ENABLED:"false"}))).toThrow();
    expect(() => commercialStartupEnabled(new ConfigService({...on,TASK_CONVERSATION_ENABLED:"false"}))).toThrow();
  });
});
