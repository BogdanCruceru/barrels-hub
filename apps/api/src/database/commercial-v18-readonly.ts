import type { ConfigService } from "@nestjs/config";
import { CLEAN_BASELINE_APPLICATION_TABLES, classifySchema, cleanBaselineContract, verifyBaselineArtifact } from "./database-initialization";
import { readSchemaContract, type SchemaExecutor } from "./schema-contract";

/** This mode protects startup only; it does not make normal API operations read-only. */
export function commercialReadOnlyStartup(config: ConfigService): boolean {
  const mode = config.get<string>("COMMERCIAL_STARTUP_MODE");
  if (mode === undefined) return false;
  if (mode !== "verify-legacy-v18") throw new Error("COMMERCIAL_STARTUP_MODE_INVALID");
  if (config.get<string>("DATA_STORE") !== "postgres" || config.get<string>("DATABASE_TLS_MODE") !== "verify-full")
    throw new Error("COMMERCIAL_STARTUP_REQUIRES_VERIFIED_POSTGRES_TLS");
  for (const name of ["DEMO_USERS_ENABLED", "ATTACHMENTS_ENABLED", "WEB_PUSH_DELIVERY_ENABLED"]) {
    const value = config.get<string>(name);
    if (value !== undefined && value.trim().toLowerCase() !== "false")
      throw new Error(`COMMERCIAL_STARTUP_SIDE_EFFECT_BLOCKED:${name}`);
  }
  return true;
}

/** Compare required v16 catalog definitions as a subset; v18 additions are checked separately by classifySchema. */
export async function verifyCommercialLegacyV18(db: SchemaExecutor): Promise<void> {
  const state = await classifySchema(db, "postgres");
  if (state.origin !== "LEGACY" || state.version !== 18) throw new Error("COMMERCIAL_LEGACY_V18_REQUIRED");
  verifyBaselineArtifact();
  const expected = cleanBaselineContract("postgres");
  const actual = await readSchemaContract(db, CLEAN_BASELINE_APPLICATION_TABLES);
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
      throw new Error(`COMMERCIAL_V18_CONTRACT_INVALID:${section}`);
  }
}
