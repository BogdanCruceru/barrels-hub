import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import type { ReadStream, WriteStream } from "node:tty";
import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertZeroOperationalRows } from "../database/database-initialization";
import type { DatabaseService } from "../database/database.service";
import {
  assertBootstrapDemoDisabled,
  bootstrapFailure,
  validateBootstrapBinding,
} from "../database/first-administrator-guard";
import { BootstrapTerminal } from "./bootstrap-terminal";
import {
  collectBootstrapAccount,
  runFirstAdministrator,
  validateBootstrapArguments,
} from "./bootstrap-first-administrator";
import { FirstAdministratorService } from "./first-administrator.service";

// Entirely synthetic fixtures, never operator or deployed credentials.
const syntheticPin = () => Array.from({ length: 4 }, (_, i) => String(i + 3)).join("");
const binding = {
  engine: "postgres" as const,
  database: "bh103_synthetic_test",
  user: "postgres",
  serverAddress: "127.0.0.1",
  serverPort: 5432,
  initializationId: randomUUID(),
  exclusiveProvisioning: true as const,
};
const isolatedConfig = (values: Record<string, unknown> = {}) =>
  ({ get: (key: string) => values[key] }) as ConfigService;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("first Administrator input and isolation", () => {
  it.each([
    ["--pin", syntheticPin()],
    ["--binding", "fixture.json", "--pin", syntheticPin()],
    [],
    ["--config", "fixture.json"],
  ])("rejects unsupported arguments without echoing them", async (...args) => {
    await expect(runFirstAdministrator(args)).rejects.toMatchObject({
      code: "first_admin_arguments_invalid",
    });
  });
  it.each([
    "PIN",
    "ADMIN_PIN",
    "FIRST_ADMIN_PIN",
    "BOOTSTRAP_PIN",
    "BOOTSTRAP_SECRET",
    "FIRST_ADMIN_PASSWORD",
  ])("rejects credential environment name %s", (key) => {
    expect(() =>
      validateBootstrapArguments(["--binding", "fixture.json"], { [key]: syntheticPin() }),
    ).toThrow("first_admin_arguments_invalid");
  });
  it("only accepts the non-secret binding argument", () => {
    expect(validateBootstrapArguments(["--binding", "fixture.json"], {})).toBe("fixture.json");
    expect(validateBootstrapBinding(binding, "postgres")).toEqual(binding);
  });
  it.each(["pin", "secret", "password", "account", "role", "config", "DATABASE_URL"])(
    "rejects extra binding/config field %s",
    (key) => {
      expect(() =>
        validateBootstrapBinding({ ...binding, [key]: syntheticPin() }, "postgres"),
      ).toThrow("first_admin_binding_invalid");
    },
  );
  it.each([undefined, "memory", "POSTGRES", "unknown"])(
    "requires explicitly supported persistent engine (%s)",
    (value) => {
      expect(() => validateBootstrapBinding(binding, value)).toThrow("first_admin_binding_invalid");
    },
  );
  it.each(["true", "TRUE", "", "0", "false ", false, true, null])(
    "demo configuration fails closed (%s)",
    (value) => {
      expect(() => assertBootstrapDemoDisabled(value)).toThrow("first_admin_demo_forbidden");
      expect(
        () =>
          new FirstAdministratorService(
            {} as DatabaseService,
            isolatedConfig({ DEMO_USERS_ENABLED: value }),
          ),
      ).toThrow("first_admin_demo_forbidden");
    },
  );
  it.each([undefined, "false"])("accepts only approved demo-disabled values (%s)", (value) =>
    expect(() => assertBootstrapDemoDisabled(value)).not.toThrow(),
  );
  it("validates and normalizes canonical details and confirms the receipt/PIN", async () => {
    const answers = [
      binding.initializationId.toUpperCase(),
      "  Synthetic Administrator  ",
      "  SYNTHETIC.ADMIN  ",
      "",
      syntheticPin(),
      syntheticPin(),
    ];
    const read = vi.fn(async () => answers.shift()!);
    expect(await collectBootstrapAccount({ read }, binding.initializationId)).toEqual({
      displayName: "Synthetic Administrator",
      employeeCode: "synthetic.admin",
      secret: syntheticPin(),
    });
    expect(read.mock.calls).toHaveLength(6);
  });
  it.each(["", "123", "12345", "abcd", " 1234", "１２３４"])(
    "rejects malformed PIN without revealing it",
    async (pin) => {
      const answers = [
        binding.initializationId,
        "Synthetic Administrator",
        "synthetic.admin",
        "",
        pin,
        pin,
      ];
      await expect(
        collectBootstrapAccount({ read: async () => answers.shift()! }, binding.initializationId),
      ).rejects.toMatchObject({ code: "first_admin_input_invalid" });
    },
  );
  it("rejects mismatched confirmation", async () => {
    const answers = [
      binding.initializationId,
      "Synthetic Administrator",
      "synthetic.admin",
      "",
      syntheticPin(),
      syntheticPin().split("").reverse().join(""),
    ];
    await expect(
      collectBootstrapAccount({ read: async () => answers.shift()! }, binding.initializationId),
    ).rejects.toMatchObject({ code: "first_admin_pin_confirmation_mismatch" });
  });
  it.each([
    "displayName",
    "employeeCode",
    "email",
    "secret",
    "roles",
    "locationIds",
    "active",
    "accessConfiguration",
  ])("invalid or unauthorized account field %s cannot reach a transaction", async (field) => {
    const transaction = vi.fn();
    const service = new FirstAdministratorService(
      { firstAdministratorTransaction: transaction } as unknown as DatabaseService,
      isolatedConfig(),
    );
    await expect(
      service.bootstrap(binding, {
        displayName: "Synthetic Administrator",
        employeeCode: "synthetic.admin",
        secret: syntheticPin(),
        [field]: field === "secret" ? "invalid" : "",
      }),
    ).rejects.toMatchObject({ code: "first_admin_input_invalid" });
    expect(transaction).not.toHaveBeenCalled();
  });
  it("sanitizes raw database errors and secret material", () => {
    for (const code of [undefined, "23505", "55P03", "40P01"]) {
      const error = Object.assign(
        new Error("postgresql://synthetic:credential@invalid/ " + syntheticPin() + " secret_hash"),
        { code },
      );
      expect(bootstrapFailure(error).message).not.toMatch(/postgresql|credential|secret_hash/);
      expect(bootstrapFailure(error).message).not.toContain(syntheticPin());
    }
  });
  // Independent approved zero-data inventory: removing a production check must fail this test.
  it.each([
    "users",
    "locations",
    "divisions",
    "location_divisions",
    "user_location_divisions",
    "user_management_scopes",
    "work_requests",
    "tasks",
    "manager_notifications",
    "attachments",
    "auth_session_families",
    "auth_refresh_tokens",
    "audit_events",
    "outbox_events",
    "push_subscriptions",
    "push_deliveries",
  ])("zero-state rejects nonzero %s independently", async (dirty) => {
    const query = vi.fn(async (sql: string) => ({
      rows: sql.includes("is_called")
        ? [{ is_called: false }]
        : [{ count: sql.endsWith("public." + dirty) ? 1 : 0 }],
    }));
    await expect(
      assertZeroOperationalRows({ query, exec: vi.fn() } as never),
    ).rejects.toMatchObject({ code: "clean_initialization_nonzero_rows" });
  });
});

function tty() {
  const input = new PassThrough() as unknown as ReadStream;
  const output = new PassThrough() as unknown as WriteStream;
  Object.assign(input, { isTTY: true, isRaw: false });
  Object.assign(output, { isTTY: true });
  input.setRawMode = vi.fn((mode: boolean) => {
    input.isRaw = mode;
    return input;
  });
  let printed = "";
  output.on("data", (chunk) => {
    printed += chunk.toString();
  });
  return {
    input,
    output,
    printed: () => printed,
    type: (value: string) => (input as unknown as PassThrough).write(value),
  };
}
describe("non-echoing TTY input", () => {
  it.each(["input", "output"] as const)("refuses non-TTY %s", (stream) => {
    const f = tty();
    f[stream].isTTY = false;
    expect(() => new BootstrapTerminal(f.input, f.output)).toThrow(
      "first_admin_interactive_tty_required",
    );
  });
  it("does not echo typed digits, handles backspace and restores raw/paused state", async () => {
    const f = tty();
    f.input.pause();
    const terminal = new BootstrapTerminal(f.input, f.output);
    const pending = terminal.read("PIN: ");
    f.type(syntheticPin() + "9\b\r");
    expect(await pending).toBe(syntheticPin());
    terminal.close();
    expect(f.printed()).toBe("PIN: \n");
    expect(f.input.isRaw).toBe(false);
    expect(f.input.isPaused()).toBe(true);
    expect(f.input.listenerCount("data")).toBe(0);
  });
  it.each(["cancel", "error", "end", "invalid", "overflow"])(
    "restores terminal after %s without leaking input",
    async (kind) => {
      const f = tty();
      const terminal = new BootstrapTerminal(f.input, f.output);
      const pending = terminal.read("PIN: ");
      const rejected = expect(pending).rejects.toThrow(/^first_admin_/);
      f.type(syntheticPin());
      if (kind === "error") f.input.emit("error", new Error("synthetic sensitive error"));
      else if (kind === "end") f.input.emit("end");
      else f.type(kind === "cancel" ? "\u0003" : kind === "invalid" ? "\u001b" : "x".repeat(257));
      await rejected;
      terminal.close();
      expect(f.printed()).toBe("PIN: ");
      expect(f.input.isRaw).toBe(false);
    },
  );
  it("drops pasted-ahead input instead of treating it as confirmation", async () => {
    const f = tty();
    const terminal = new BootstrapTerminal(f.input, f.output);
    const first = terminal.read("PIN: ");
    f.type(syntheticPin() + "\r" + syntheticPin() + "\r");
    await first;
    const second = terminal.read("Confirm PIN: ");
    f.type("\r");
    expect(await second).toBe("");
    terminal.close();
    expect(f.printed()).not.toContain(syntheticPin());
  });
});
