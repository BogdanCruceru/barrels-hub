import { mkdirSync, realpathSync, rmdirSync } from "node:fs";
import { resolve } from "node:path";
import { initializationFailure } from "./database-initialization";
import type { SchemaExecutor } from "./schema-contract";

interface CommonBinding {
  initializationId: string;
  exclusiveProvisioning: true;
}
export type CleanTargetBinding = CommonBinding &
  (
    | {
        engine: "postgres";
        database: string;
        user: string;
        serverAddress: string;
        serverPort: number;
      }
    | { engine: "pglite"; directory: string }
  );

export function validateBinding(binding: CleanTargetBinding, configuredStore: unknown): void {
  if (
    !binding ||
    !["postgres", "pglite"].includes(binding.engine) ||
    configuredStore !== binding.engine ||
    binding.exclusiveProvisioning !== true ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      binding.initializationId,
    )
  ) {
    initializationFailure("clean_target_binding_invalid");
  }
  if (
    binding.engine === "postgres" &&
    (!binding.database ||
      !binding.user ||
      !binding.serverAddress ||
      !Number.isInteger(binding.serverPort) ||
      binding.serverPort < 1 ||
      binding.serverPort > 65535)
  ) {
    initializationFailure("clean_target_binding_invalid");
  }
  if (
    binding.engine === "pglite" &&
    (!binding.directory || resolve(binding.directory) !== binding.directory)
  ) {
    initializationFailure("clean_target_binding_invalid");
  }
}

export async function verifyTargetBinding(
  db: SchemaExecutor,
  binding: CleanTargetBinding,
  directory?: string,
): Promise<void> {
  if (binding.engine === "postgres") {
    const result = await db.query<{
      database: string;
      user: string;
      address: string;
      port: number;
    }>(
      "SELECT current_database() AS database,current_user AS user,host(inet_server_addr()) AS address,inet_server_port() AS port",
    );
    const actual = result.rows[0];
    if (
      !actual ||
      actual.database !== binding.database ||
      actual.user !== binding.user ||
      actual.address !== binding.serverAddress ||
      actual.port !== binding.serverPort
    ) {
      initializationFailure("clean_target_identity_mismatch");
    }
  } else if (!directory || realpathSync(directory) !== binding.directory) {
    initializationFailure("clean_target_identity_mismatch");
  }
}

/** Held for the PGlite connection lifetime. Never steal/remove an existing lock after a crash. */
export function acquirePgliteOwnership(directory: string): () => void {
  const canonical = realpathSync(directory);
  const lock = canonical + ".barrels-db-lock";
  try {
    mkdirSync(lock);
  } catch {
    initializationFailure("pglite_database_in_use_or_lock_unavailable");
  }
  let owned = true;
  return () => {
    if (owned) {
      rmdirSync(lock);
      owned = false;
    }
  };
}
