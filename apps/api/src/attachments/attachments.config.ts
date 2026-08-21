import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { SupabaseObjectStorageEnvironment } from "./supabase-object-storage.adapter";

@Injectable()
export class AttachmentsConfig {
  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.config.get<string>("ATTACHMENTS_ENABLED", "false") === "true";
  }

  storageEnvironment(): SupabaseObjectStorageEnvironment {
    return {
      SUPABASE_STORAGE_S3_ACCESS_KEY_ID: this.config.get<string>(
        "SUPABASE_STORAGE_S3_ACCESS_KEY_ID",
      ),
      SUPABASE_STORAGE_S3_ENDPOINT: this.config.get<string>("SUPABASE_STORAGE_S3_ENDPOINT"),
      SUPABASE_STORAGE_S3_REGION: this.config.get<string>("SUPABASE_STORAGE_S3_REGION"),
      SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY: this.config.get<string>(
        "SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY",
      ),
    };
  }
}
