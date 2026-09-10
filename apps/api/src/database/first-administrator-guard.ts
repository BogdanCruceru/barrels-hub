import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { validateBinding, type CleanTargetBinding } from "./clean-target";

export type BootstrapFailureCode =
  | "first_admin_arguments_invalid"
  | "first_admin_binding_invalid"
  | "first_admin_demo_forbidden"
  | "first_admin_input_invalid"
  | "first_admin_pin_confirmation_mismatch"
  | "first_admin_interactive_tty_required"
  | "first_admin_cancelled"
  | "first_admin_terminal_failed"
  | "first_admin_precondition_failed"
  | "first_admin_lock_unavailable"
  | "first_admin_postcondition_failed"
  | "first_admin_failed"
  | "first_admin_commit_outcome_unknown_verification_required";

/** Never attach raw input, database errors, connection strings or diagnostic causes. */
export class BootstrapError extends Error {
  constructor(readonly code: BootstrapFailureCode) {
    super(code);
  }
}

export function bootstrapFailure(error: unknown): BootstrapError {
  if (error instanceof BootstrapError) return error;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "55P03" || error.code === "40P01")
  ) {
    return new BootstrapError("first_admin_lock_unavailable");
  }
  return new BootstrapError("first_admin_failed");
}

export function assertBootstrapDemoDisabled(value: unknown): void {
  if (value !== undefined && value !== "false")
    throw new BootstrapError("first_admin_demo_forbidden");
}

/** Binding files describe an approved target, never account/credential configuration. */
export function validateBootstrapBinding(
  value: unknown,
  configuredStore: unknown,
): CleanTargetBinding {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    const binding = value as CleanTargetBinding;
    const keys =
      binding.engine === "postgres"
        ? [
            "engine",
            "database",
            "user",
            "serverAddress",
            "serverPort",
            "initializationId",
            "exclusiveProvisioning",
          ]
        : ["engine", "directory", "initializationId", "exclusiveProvisioning"];
    if (binding.engine === "postgres" && Object.hasOwn(value, "providerProfile")) keys.push("providerProfile");
    if (
      Object.keys(value).length !== keys.length ||
      Object.keys(value).some((key) => !keys.includes(key))
    )
      throw new Error();
    for (const key of keys.filter(
      (key) => key !== "serverPort" && key !== "exclusiveProvisioning",
    )) {
      if (typeof (value as Record<string, unknown>)[key] !== "string") throw new Error();
    }
    validateBinding(binding, configuredStore);
    return binding;
  } catch {
    throw new BootstrapError("first_admin_binding_invalid");
  }
}

export function assertExistingBootstrapDirectory(
  binding: CleanTargetBinding,
  configured: unknown,
): void {
  if (binding.engine !== "pglite") return;
  try {
    if (
      typeof configured !== "string" ||
      realpathSync(configured) !== binding.directory ||
      !statSync(join(binding.directory, "PG_VERSION")).isFile()
    )
      throw new Error();
  } catch {
    throw new BootstrapError("first_admin_binding_invalid");
  }
}
