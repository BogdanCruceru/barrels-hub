import { readFileSync } from "node:fs";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "./database.service";
import {
  CLEAN_BASELINE_ID,
  CURRENT_SCHEMA_VERSION,
  InitializationError,
} from "./database-initialization";
import type { CleanTargetBinding } from "./clean-target";

/** No AppModule, dotenv, HTTP listener, workers, provisioning or credential discovery. */
export async function runCleanInitializer(args: string[]): Promise<void> {
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(
      "Usage: node dist/database/initialize-clean.js --binding <approved-nonsecret-json-file>\n" +
        "Requires exclusive provisioning of a fresh target and explicit DATA_STORE. Uses existing protected process connection settings.\n",
    );
    return;
  }
  if (args.length !== 2 || args[0] !== "--binding" || !args[1])
    throw new InitializationError("clean_initializer_arguments_invalid");
  const binding = JSON.parse(readFileSync(args[1], "utf8")) as CleanTargetBinding;
  const database = new DatabaseService(
    new ConfigService({
      DATA_STORE: process.env.DATA_STORE,
      DATABASE_URL: process.env.DATABASE_URL,
      DATABASE_PROVIDER_PROFILE: process.env.DATABASE_PROVIDER_PROFILE,
      PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR,
      DEMO_USERS_ENABLED: process.env.DEMO_USERS_ENABLED,
    }),
  );
  try {
    const result = await database.initializeClean(binding);
    process.stdout.write(
      JSON.stringify({ ...result, schema: CURRENT_SCHEMA_VERSION, baseline: CLEAN_BASELINE_ID }) +
        "\n",
    );
  } finally {
    await database.onApplicationShutdown();
  }
}

if (require.main === module) {
  void runCleanInitializer(process.argv.slice(2)).catch((error) => {
    // PostgreSQL errors/arguments can contain target or credential material; never echo them.
    process.stderr.write(
      (error instanceof InitializationError ? error.code : "clean_initialization_failed") + "\n",
    );
    process.exitCode = 1;
  });
}
