import { inspect } from "node:util";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_REFRESH_ABSOLUTE_TTL_SECONDS,
  DEFAULT_REFRESH_GRACE_SECONDS,
  DEFAULT_REFRESH_IDLE_TTL_SECONDS,
  DEFAULT_SESSION_MAX_ACTIVE_FAMILIES,
  InvalidRefreshConfigurationError,
  MINIMUM_REFRESH_HMAC_KEY_BYTES,
  MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES,
  SessionConfig,
} from "./session.config";

const testKeyOne = Buffer.alloc(MINIMUM_REFRESH_HMAC_KEY_BYTES, 0x11).toString("base64url");
const testKeyTwo = Buffer.alloc(MINIMUM_REFRESH_HMAC_KEY_BYTES, 0x22).toString("base64url");

function sessionConfig(values: Record<string, string> = {}): SessionConfig {
  return new SessionConfig(new ConfigService(values));
}

function validValues(): Record<string, string> {
  return {
    AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "2",
    AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({ 1: testKeyOne, 2: testKeyTwo }),
  };
}

function expectSafeConfigurationError(action: () => unknown, forbiddenValues: string[] = []): void {
  try {
    action();
    throw new Error("Configuration should have been rejected.");
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidRefreshConfigurationError);
    expect(error).toMatchObject({ code: "invalid_refresh_configuration" });
    const output = `${String(error)} ${JSON.stringify(error)}`;
    for (const forbidden of forbiddenValues) expect(output).not.toContain(forbidden);
  }
}

describe("SessionConfig HMAC keyring", () => {
  it("accepts a canonical base64url keyring and selects the current version", () => {
    const keyring = sessionConfig(validValues()).hmacKeyring;

    expect(keyring.currentVersion).toBe(2);
    expect(keyring.keyForVersion(1)).toEqual(Buffer.alloc(32, 0x11));
    expect(keyring.keyForVersion(2)).toEqual(Buffer.alloc(32, 0x22));
    expect(keyring.keyForVersion(3)).toBeUndefined();
  });

  it("does not expose mutable keyring storage", () => {
    const keyring = sessionConfig(validValues()).hmacKeyring;
    const firstRead = keyring.keyForVersion(1);
    firstRead?.fill(0);

    expect(keyring.keyForVersion(1)).toEqual(Buffer.alloc(32, 0x11));
  });

  it("does not expose key configuration when the config or parsed keyring is inspected", () => {
    const encodedSecretMarker = Buffer.alloc(MINIMUM_REFRESH_HMAC_KEY_BYTES, 0x5a).toString(
      "base64url",
    );
    const config = sessionConfig({
      AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
      AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({ 1: encodedSecretMarker }),
    });
    const keyring = config.hmacKeyring;

    for (const output of [JSON.stringify(config), inspect(config)]) {
      expect(output).not.toContain("AUTH_REFRESH_HMAC_KEYS_JSON");
      expect(output).not.toContain(encodedSecretMarker);
    }
    for (const output of [JSON.stringify(keyring), inspect(keyring)]) {
      expect(output).not.toContain(encodedSecretMarker);
      expect(output).not.toContain("5a 5a 5a 5a");
    }
    expect(Object.keys(config)).toEqual([]);
    expect(Object.keys(keyring)).toEqual(["currentVersion"]);
  });

  it.each([
    ["missing configuration", {}],
    [
      "empty object",
      { AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1", AUTH_REFRESH_HMAC_KEYS_JSON: "{}" },
    ],
    [
      "malformed JSON",
      { AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1", AUTH_REFRESH_HMAC_KEYS_JSON: "{" },
    ],
    ["array", { AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1", AUTH_REFRESH_HMAC_KEYS_JSON: "[]" }],
    [
      "non-string secret",
      { AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1", AUTH_REFRESH_HMAC_KEYS_JSON: '{"1":32}' },
    ],
    [
      "non-JSON Unicode whitespace",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{\u00a0"1":"${testKeyOne}"}`,
      },
    ],
    [
      "zero version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"0":"${testKeyOne}"}`,
      },
    ],
    [
      "negative version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"-1":"${testKeyOne}"}`,
      },
    ],
    [
      "fractional version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"1.5":"${testKeyOne}"}`,
      },
    ],
    [
      "overflow version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "32768",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"32768":"${testKeyOne}"}`,
      },
    ],
    [
      "equivalent noncanonical version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"01":"${testKeyOne}"}`,
      },
    ],
    [
      "missing current key",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "2",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"1":"${testKeyOne}"}`,
      },
    ],
    [
      "invalid current version",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1.0",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"1":"${testKeyOne}"}`,
      },
    ],
    [
      "empty secret",
      { AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1", AUTH_REFRESH_HMAC_KEYS_JSON: '{"1":""}' },
    ],
    [
      "padded secret",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"1":"${testKeyOne}="}`,
      },
    ],
    [
      "invalid secret characters",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: '{"1":"not+base64url"}',
      },
    ],
    [
      "undersized secret",
      {
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: `{"1":"${Buffer.alloc(31, 1).toString("base64url")}"}`,
      },
    ],
  ] as const)("fails closed for %s", (_label, values) => {
    expectSafeConfigurationError(() => sessionConfig(values).hmacKeyring);
  });

  it("rejects duplicate JSON keys instead of accepting the last secret", () => {
    const rawConfiguration = `{"1":"${testKeyOne}","1":"${testKeyTwo}"}`;

    expectSafeConfigurationError(
      () =>
        sessionConfig({
          AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
          AUTH_REFRESH_HMAC_KEYS_JSON: rawConfiguration,
        }).hmacKeyring,
      [testKeyOne, testKeyTwo],
    );
  });

  it("does not echo a secret from malformed JSON", () => {
    const rawConfiguration = `{"1":"${testKeyOne}"`;

    expectSafeConfigurationError(
      () =>
        sessionConfig({
          AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
          AUTH_REFRESH_HMAC_KEYS_JSON: rawConfiguration,
        }).hmacKeyring,
      [testKeyOne, rawConfiguration],
    );
  });
});

describe("SessionConfig policy", () => {
  it("uses only the approved dormant defaults and leaves retention and cleanup unset", () => {
    expect(sessionConfig().policy).toEqual({
      absoluteTtlSeconds: DEFAULT_REFRESH_ABSOLUTE_TTL_SECONDS,
      cleanupBatchSize: undefined,
      graceSeconds: DEFAULT_REFRESH_GRACE_SECONDS,
      historyRetentionDays: undefined,
      idleTtlSeconds: DEFAULT_REFRESH_IDLE_TTL_SECONDS,
      maxActiveFamilies: DEFAULT_SESSION_MAX_ACTIVE_FAMILIES,
    });
  });

  it("accepts explicit positive integer policy values", () => {
    const config = sessionConfig({
      AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "200",
      AUTH_REFRESH_GRACE_SECONDS: "20",
      AUTH_REFRESH_IDLE_TTL_SECONDS: "100",
      AUTH_SESSION_CLEANUP_BATCH_SIZE: "50",
      AUTH_SESSION_HISTORY_RETENTION_DAYS: "90",
      AUTH_SESSION_MAX_ACTIVE_FAMILIES: "8",
    });

    expect(config.policy).toEqual({
      absoluteTtlSeconds: 200,
      cleanupBatchSize: 50,
      graceSeconds: 20,
      historyRetentionDays: 90,
      idleTtlSeconds: 100,
      maxActiveFamilies: 8,
    });
  });

  it.each([
    ["zero", { AUTH_REFRESH_GRACE_SECONDS: "0" }],
    ["negative", { AUTH_REFRESH_IDLE_TTL_SECONDS: "-1" }],
    ["NaN", { AUTH_REFRESH_GRACE_SECONDS: "NaN" }],
    ["Infinity", { AUTH_REFRESH_GRACE_SECONDS: "Infinity" }],
    ["scientific notation", { AUTH_REFRESH_GRACE_SECONDS: "3e1" }],
    ["fraction", { AUTH_SESSION_MAX_ACTIVE_FAMILIES: "1.5" }],
    ["leading whitespace", { AUTH_SESSION_CLEANUP_BATCH_SIZE: " 50" }],
    ["trailing whitespace", { AUTH_SESSION_CLEANUP_BATCH_SIZE: "50 " }],
    ["unsafe integer", { AUTH_SESSION_HISTORY_RETENTION_DAYS: "9007199254740992" }],
    [
      "idle beyond absolute",
      { AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "99", AUTH_REFRESH_IDLE_TTL_SECONDS: "100" },
    ],
    [
      "grace beyond idle",
      { AUTH_REFRESH_GRACE_SECONDS: "101", AUTH_REFRESH_IDLE_TTL_SECONDS: "100" },
    ],
  ] as const)("rejects %s policy configuration", (_label, values) => {
    expectSafeConfigurationError(() => sessionConfig(values).policy);
  });

  it("does not read the reserved access JWT lifetime setting", () => {
    const config = sessionConfig({ AUTH_ACCESS_JWT_TTL_SECONDS: "not-wired-in-b3-1" });

    expect(config.policy.idleTtlSeconds).toBe(DEFAULT_REFRESH_IDLE_TTL_SECONDS);
  });

  it("requires every session policy value for atomic activation", () => {
    const required = sessionConfig({
      AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "200",
      AUTH_REFRESH_GRACE_SECONDS: "20",
      AUTH_REFRESH_IDLE_TTL_SECONDS: "100",
      AUTH_SESSION_MAX_ACTIVE_FAMILIES: "8",
    }).requiredPolicy;

    expect(required).toMatchObject({
      absoluteTtlSeconds: 200,
      graceSeconds: 20,
      idleTtlSeconds: 100,
      maxActiveFamilies: 8,
    });
    expectSafeConfigurationError(() => sessionConfig().requiredPolicy);
  });
});

describe("SessionConfig renewable access settings", () => {
  it("accepts only canonical base64url signing material and a positive TTL", () => {
    const secret = Buffer.alloc(MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES, 0x33).toString(
      "base64url",
    );
    const config = sessionConfig({
      AUTH_RENEWABLE_ACCESS_JWT_SECRET: secret,
      AUTH_RENEWABLE_ACCESS_TTL_SECONDS: "900",
    });

    expect(config.renewableAccessJwtSecret).toEqual(Buffer.alloc(32, 0x33));
    expect(config.renewableAccessTtlSeconds).toBe(900);
  });

  it.each([
    ["missing secret", {}],
    ["plain passphrase", { AUTH_RENEWABLE_ACCESS_JWT_SECRET: "not a canonical secret" }],
    [
      "undersized secret",
      {
        AUTH_RENEWABLE_ACCESS_JWT_SECRET: Buffer.alloc(31, 0x33).toString("base64url"),
      },
    ],
  ] as const)("rejects %s", (_label, values) => {
    expectSafeConfigurationError(() => sessionConfig(values).renewableAccessJwtSecret);
  });

  it.each([undefined, "", "0", "-1", "1.5", "3e2", "9007199254740992"])(
    "rejects renewable access TTL %s",
    (value) => {
      expectSafeConfigurationError(
        () =>
          sessionConfig(value === undefined ? {} : { AUTH_RENEWABLE_ACCESS_TTL_SECONDS: value })
            .renewableAccessTtlSeconds,
      );
    },
  );
});
