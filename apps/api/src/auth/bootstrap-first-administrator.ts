import { readFileSync } from "node:fs";
import { pinSchema } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../database/database.service";
import {
  assertBootstrapDemoDisabled,
  BootstrapError,
  bootstrapFailure,
  validateBootstrapBinding,
} from "../database/first-administrator-guard";
import { BootstrapTerminal } from "./bootstrap-terminal";
import {
  bootstrapDetailsSchema,
  FirstAdministratorService,
  type BootstrapAccount,
} from "./first-administrator.service";

export async function collectBootstrapAccount(
  terminal: Pick<BootstrapTerminal, "read">,
  initializationId: string,
): Promise<BootstrapAccount> {
  let pin = "";
  let confirmation = "";
  try {
    const receipt = await terminal.read("Expected CLEAN initialization UUID: ");
    if (receipt.trim().toLowerCase() !== initializationId.toLowerCase())
      throw new BootstrapError("first_admin_binding_invalid");
    const displayName = await terminal.read("Display name (input hidden): ");
    const employeeCode = await terminal.read("Username (input hidden): ");
    const email = await terminal.read("Email, optional (input hidden): ");
    const details = bootstrapDetailsSchema.safeParse({
      displayName,
      employeeCode,
      ...(email.trim() ? { email } : {}),
    });
    if (!details.success) throw new BootstrapError("first_admin_input_invalid");
    pin = await terminal.read("PIN: ");
    confirmation = await terminal.read("Confirm PIN: ");
    if (!pinSchema.safeParse(pin).success) throw new BootstrapError("first_admin_input_invalid");
    if (pin !== confirmation) throw new BootstrapError("first_admin_pin_confirmation_mismatch");
    return { ...details.data, secret: pin };
  } finally {
    pin = "";
    confirmation = "";
  }
}

export function validateBootstrapArguments(args: string[], environment: NodeJS.ProcessEnv): string {
  if (args.length !== 2 || args[0] !== "--binding" || !args[1] || args[1].startsWith("--")) {
    throw new BootstrapError("first_admin_arguments_invalid");
  }
  // No credential setting is supported. Inspect names only, never values or inherited secrets.
  if (
    Object.keys(environment).some(
      (key) =>
        /(?:^|_)PIN(?:_|$)/i.test(key) ||
        /(?:BOOTSTRAP|FIRST_?ADMIN).*?(?:SECRET|PASSWORD)/i.test(key),
    )
  ) {
    throw new BootstrapError("first_admin_arguments_invalid");
  }
  return args[1];
}

/** Dedicated entrypoint: no AppModule, Nest lifecycle, dotenv, workers, migrations or initializer call. */
export async function runFirstAdministrator(args: string[]): Promise<void> {
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(
      "Usage: node dist/auth/bootstrap-first-administrator.js --binding <approved-nonsecret-json-file>\n" +
        "Requires an existing verified CLEAN v17 target, matching initialization receipt and an interactive TTY. All input is non-echoing.\n",
    );
    return;
  }
  let terminal: BootstrapTerminal | undefined;
  let database: DatabaseService | undefined;
  let account: BootstrapAccount | undefined;
  let committed = false;
  try {
    const path = validateBootstrapArguments(args, process.env);
    assertBootstrapDemoDisabled(process.env.DEMO_USERS_ENABLED);
    const binding = validateBootstrapBinding(
      JSON.parse(readFileSync(path, "utf8")),
      process.env.DATA_STORE,
    );
    terminal = new BootstrapTerminal(process.stdin, process.stdout);
    account = await collectBootstrapAccount(terminal, binding.initializationId);
    terminal.close();
    terminal = undefined;
    const config = new ConfigService({
      DATA_STORE: process.env.DATA_STORE,
      DATABASE_URL: process.env.DATABASE_URL,
      DATABASE_PROVIDER_PROFILE: process.env.DATABASE_PROVIDER_PROFILE,
      PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR,
      DEMO_USERS_ENABLED: process.env.DEMO_USERS_ENABLED,
    });
    database = new DatabaseService(config);
    const result = await new FirstAdministratorService(database, config).bootstrap(
      binding,
      account,
    );
    committed = true;
    process.stdout.write(
      "FIRST ADMINISTRATOR BOOTSTRAP: SUCCESS\nUser ID: " + result.userId + "\n",
    );
  } catch (error) {
    if (committed)
      throw new BootstrapError("first_admin_commit_outcome_unknown_verification_required");
    throw bootstrapFailure(error);
  } finally {
    if (account) account.secret = "";
    try {
      terminal?.close();
    } finally {
      try {
        await database?.onApplicationShutdown();
      } catch {
        throw new BootstrapError("first_admin_commit_outcome_unknown_verification_required");
      }
    }
  }
}

if (require.main === module) {
  void runFirstAdministrator(process.argv.slice(2)).catch((error) => {
    process.stderr.write(bootstrapFailure(error).code + "\n");
    process.exitCode = 1;
  });
}
