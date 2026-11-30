import { AttachmentsConfig } from "../attachments/attachments.config";
import { parseSupabaseS3Config } from "../attachments/supabase-object-storage.adapter";
import { withoutV22AttachmentDelta } from "./schema-v22";
import { withoutV23UserTrigger } from "./schema-v23";
import type { ConfigService } from "@nestjs/config";
import { CLEAN_BASELINE_APPLICATION_TABLES, classifySchema, cleanBaselineContract, verifyBaselineArtifact } from "./database-initialization";
import { readSchemaContract, type SchemaExecutor } from "./schema-contract";

/** Protects startup, while normal API operations can write once the API is serving. */
export function commercialStartupEnabled(config: ConfigService): boolean {
  const mode = config.get<string>("COMMERCIAL_STARTUP_MODE");
  if (mode === undefined) {
    if (config.get<string>("RAILWAY_PROJECT_ID") === "e46cb947-e96d-4fbe-8812-cefb98b64425") {
      throw new Error("COMMERCIAL_STARTUP_MODE_REQUIRED");
    }
    return false;
  }
  if (mode !== "verify-legacy-v23") throw new Error("COMMERCIAL_STARTUP_MODE_INVALID");
  if (config.get<string>("DATA_STORE") !== "postgres" || config.get<string>("DATABASE_TLS_MODE") !== "verify-full" ||
      ![undefined, "verify"].includes(config.get<string>("API_SCHEMA_POLICY")))
    throw new Error("COMMERCIAL_STARTUP_REQUIRES_VERIFIED_POSTGRES_TLS");
  if (config.get("DATABASE_PROVIDER_PROFILE") !== undefined) throw new Error("COMMERCIAL_LEGACY_PROFILE_REQUIRED");
  const demo = config.get<string>("DEMO_USERS_ENABLED");
  if (demo !== undefined && demo.trim().toLowerCase() !== "false") throw new Error("COMMERCIAL_STARTUP_SIDE_EFFECT_BLOCKED:DEMO_USERS_ENABLED");
  const enabled = config.get<string>("ATTACHMENTS_ENABLED", "false");
  const conversation = config.get<string>("TASK_CONVERSATION_PHOTOS_ENABLED", "false");
  const canPublish = enabled === "true" && config.get<string>("TASK_CONVERSATION_ENABLED") === "true";
  if (!["true", "false"].includes(enabled) || !["true", "false"].includes(conversation) || (conversation === "true" && !canPublish)) {
    throw new Error("COMMERCIAL_PHOTO_CONFIGURATION_INVALID");
  }
  if (enabled === "true") {
    const storage = parseSupabaseS3Config(new AttachmentsConfig(config).storageEnvironment());
    if (storage.endpoint !== "https://iejwixsxkesqyfrwscdr.storage.supabase.co/storage/v1/s3") {
      throw new Error("COMMERCIAL_STORAGE_TARGET_REQUIRED");
    }
  }
  return true;
}

export async function verifyCommercialLegacyV23(db: SchemaExecutor): Promise<void> {
  const state = await classifySchema(db, "postgres");
  if (state.origin !== "LEGACY" || state.version !== 23) throw new Error("COMMERCIAL_LEGACY_V23_REQUIRED");
  verifyBaselineArtifact();
  const expected = cleanBaselineContract("postgres");
  // classifySchema already verified the v22 and v23 changes and effective access.
  const actual = withoutV22AttachmentDelta(withoutV23UserTrigger(await readSchemaContract(db, CLEAN_BASELINE_APPLICATION_TABLES)));
  const fields: Record<string, string[]> = {
    tables: ["name", "relkind", "relpersistence", "relrowsecurity", "relforcerowsecurity"],
    columns: ["table_name", "name", "type", "attnotnull", "attidentity", "attgenerated", "default_value"],
    constraints: ["table_name", "name", "contype", "convalidated", "condeferrable", "condeferred", "definition"],
    indexes: ["table_name", "name", "indisvalid", "indisready", "indisunique", "indisprimary", "definition"],
    sequences: ["name", "seqstart", "seqincrement", "seqmax", "seqmin", "seqcache", "seqcycle"],
  };
  for (const [section, keys] of Object.entries(fields)) {
    const reference = expected[section as keyof typeof expected] as Array<Record<string, unknown>>;
    const observed = actual[section] as Array<Record<string, unknown>>;
    if (!reference.every(row => observed.some(item => keys.every(key => item[key] === row[key]))))
      throw new Error(`COMMERCIAL_V23_CONTRACT_INVALID:${section}`);
  }
}
