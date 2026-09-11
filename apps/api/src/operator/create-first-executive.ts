import "reflect-metadata";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { adminCreateUserSchema, pilotLocations } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { DatabaseService } from "../database/database.service";

const inputSchema = adminCreateUserSchema.pick({
  employeeCode: true,
  displayName: true,
  secret: true,
}).strict();

const emptyTables = [
  "users", "divisions", "location_divisions", "user_location_divisions",
  "user_management_scopes", "work_requests", "tasks", "manager_notifications",
  "attachments", "outbox_events", "push_subscriptions", "push_deliveries",
  "auth_session_families", "auth_refresh_tokens", "audit_events",
] as const;

const messages = {
  invalid_input: "Invalid username, display name or PIN. Use the existing account input rules.",
  schema_v16_required: "Refused: the database must already have exactly migrations v1-v16 complete.",
  installation_not_empty: "Refused: application data already exists. Nothing was provisioned.",
  seed_catalog_unexpected: "Refused: the Location catalog is not the three unchanged legacy seeds.",
  postgres_required: "Requires DATA_STORE=postgres and an existing DATABASE_URL; demo users must be disabled.",
  interactive_terminal_required: "Requires an interactive input/output terminal. Redirected credential input is refused.",
  cancelled: "Cancelled. Nothing was provisioned.",
  invalid_arguments: "No account values or connection strings are accepted as command-line arguments. Use --help.",
} as const;

class ProvisioningError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(code);
  }
}

/** No HTTP registration, startup hook, migrations, seed mutation or demo-user lifecycle. */
export async function provisionFirstExecutive(
  rawInput: unknown,
  database: DatabaseService,
  identity: IdentityService,
  audit: AuditService,
): Promise<string> {
  const parsed = inputSchema.safeParse(rawInput);
  if (!parsed.success) throw new ProvisioningError("invalid_input");
  if (database.storage !== "postgres") throw new ProvisioningError("postgres_required");

  return database.transaction(async (transaction) => {
    // A waiting second invocation must see the first transaction's committed user.
    await transaction.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await transaction.query("SET LOCAL lock_timeout = '5s'");
    await transaction.query("SET LOCAL statement_timeout = '30s'");
    await transaction.query("SET LOCAL search_path = pg_catalog, public");
    // These constant names cover every application table. Block concurrent writes,
    // including ordinary user creation; locking an empty SELECT result is insufficient.
    await transaction.query(`LOCK TABLE public.schema_migrations, public.locations,
      ${emptyTables.map((table) => `public.${table}`).join(", ")}
      IN SHARE ROW EXCLUSIVE MODE`);

    const ledger = await transaction.query<{ version: number }>(
      "SELECT version FROM public.schema_migrations ORDER BY version",
    );
    if (ledger.rows.length !== 16 || ledger.rows.some((row, index) => row.version !== index + 1)) {
      throw new ProvisioningError("schema_v16_required");
    }
    for (const table of emptyTables) {
      const result = await transaction.query<{ present: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM public.${table}) AS present`,
      );
      if (result.rows[0]?.present !== false) throw new ProvisioningError("installation_not_empty");
    }
    const locations = await transaction.query<{ id: string; code: string; name: string; active: boolean }>(
      "SELECT id, code, name, active FROM public.locations ORDER BY id",
    );
    if (locations.rows.length !== pilotLocations.length || locations.rows.some((row) => {
      const seed = pilotLocations.find((candidate) => candidate.id === row.id);
      return !seed || row.code !== seed.code || row.name !== seed.name || typeof row.active !== "boolean";
    })) throw new ProvisioningError("seed_catalog_unexpected");

    const user = await identity.createUser({
      ...parsed.data,
      active: true,
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: [],
    }, { transaction });
    await audit.record({
      action: "user.first_executive_provisioned",
      actorId: user.id,
      resourceId: user.id,
      resourceType: "user",
      metadata: { source: "operator-command", roles: ["EXECUTIVE_MANAGER"], locationIds: [] },
    }, transaction);
    return user.id;
  });
}

export interface OperatorTerminal {
  input: NodeJS.ReadStream;
  output: NodeJS.WriteStream;
}

/** readline still handles editing and restores terminal mode; its PIN output is discarded. */
export function readOperatorLine(terminal: OperatorTerminal, prompt: string, hidden = false): Promise<string> {
  if (!terminal.input.isTTY || !terminal.output.isTTY) {
    return Promise.reject(new ProvisioningError("interactive_terminal_required"));
  }
  return new Promise((resolve, reject) => {
    const output = new Writable({
      write(chunk, _encoding, done) {
        if (!hidden) terminal.output.write(chunk);
        done();
      },
    });
    const reader = createInterface({ input: terminal.input, output, terminal: true, historySize: 0 });
    let finished = false;
    const finish = (value?: string) => {
      if (finished) return;
      finished = true;
      reader.close();
      output.end();
      if (hidden) terminal.output.write("\n");
      if (value === undefined) reject(new ProvisioningError("cancelled"));
      else resolve(value);
    };
    reader.once("SIGINT", () => finish());
    reader.once("close", () => finish());
    reader.once("error", () => finish());
    reader.question("", (answer) => finish(answer));
    terminal.output.write(prompt);
  });
}

export async function runFirstExecutiveCommand(
  terminal: OperatorTerminal = { input: process.stdin, output: process.stdout },
  args: readonly string[] = process.argv.slice(2),
): Promise<number> {
  let database: DatabaseService | undefined;
  let createdId: string;
  try {
    if (args.length === 1 && args[0] === "--help") {
      terminal.output.write("Usage: pnpm --filter @barrels/api operator:first-executive\n" +
        "Run after the API build, against an already initialized, empty v16 PostgreSQL installation.\n" +
        "Uses existing DATA_STORE=postgres / DATABASE_URL. DEMO_USERS_ENABLED must be absent or false.\n" +
        "Username and display name are prompted; the PIN is prompted without echo. No value arguments.\n");
      return 0;
    }
    if (args.length) throw new ProvisioningError("invalid_arguments");
    const config = new ConfigService();
    if (config.get("DATA_STORE") !== "postgres" || !config.get("DATABASE_URL") ||
      ![undefined, "false"].includes(config.get("DEMO_USERS_ENABLED"))) {
      throw new ProvisioningError("postgres_required");
    }
    const employeeCode = await readOperatorLine(terminal, "Username: ");
    const displayName = await readOperatorLine(terminal, "Display name: ");
    const secret = await readOperatorLine(terminal, "PIN (hidden): ", true);
    const input = inputSchema.safeParse({ employeeCode, displayName, secret });
    if (!input.success) throw new ProvisioningError("invalid_input");
    database = new DatabaseService(config);
    await database.connectExistingPostgres();
    const identity = new IdentityService(new ConfigService({ DEMO_USERS_ENABLED: "false" }), database);
    createdId = await provisionFirstExecutive(input.data, database, identity, new AuditService(database));
  } catch (error) {
    // Never emit database errors, validation payloads, stacks or connection values.
    terminal.output.write((error instanceof ProvisioningError ? messages[error.code] :
      "Provisioning failed. Verify the target/schema and application state before retrying. No error details are printed.") + "\n");
    return 1;
  } finally {
    await database?.onApplicationShutdown().catch(() => undefined);
  }
  terminal.output.write(`First Executive created (${createdId}).\n` +
    "Log in and deactivate BP / RN / CP using Administration. This command did not change Locations.\n");
  return 0;
}

if (require.main === module) {
  void runFirstExecutiveCommand().then((code) => { process.exitCode = code; });
}
