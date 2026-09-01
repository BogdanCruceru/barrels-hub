import { inspect } from "node:util";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import {
  InvalidSessionActivationConfigurationError,
  SessionActivation,
} from "./session.activation";
import {
  MINIMUM_REFRESH_HMAC_KEY_BYTES,
  MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES,
  SessionConfig,
} from "./session.config";

const refreshSecret = Buffer.alloc(MINIMUM_REFRESH_HMAC_KEY_BYTES, 0x41).toString("base64url");
const accessSecret = Buffer.alloc(MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES, 0x52).toString(
  "base64url",
);

function validEnabledValues(): Record<string, string> {
  return {
    AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "2592000",
    AUTH_REFRESH_GRACE_SECONDS: "30",
    AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
    AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({ 1: refreshSecret }),
    AUTH_REFRESH_IDLE_TTL_SECONDS: "604800",
    AUTH_RENEWABLE_ACCESS_JWT_SECRET: accessSecret,
    AUTH_RENEWABLE_ACCESS_TTL_SECONDS: "900",
    AUTH_RENEWABLE_ALLOWED_ORIGINS: "https://barrels.example.test",
    AUTH_RENEWABLE_SESSIONS_MODE: "enabled",
    AUTH_SESSION_MAX_ACTIVE_FAMILIES: "10",
  };
}

function validPilotValues(): Record<string, string> {
  return {
    ...validEnabledValues(),
    AUTH_RENEWABLE_PILOT_USER_IDS:
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102, 4B7574EE-13A4-44A8-8EC0-D5A1DA3E4103 ",
    AUTH_RENEWABLE_SESSIONS_MODE: "pilot",
  };
}

function activation(values: Record<string, string> = {}): SessionActivation {
  const config = new ConfigService(values);
  return new SessionActivation(config, new SessionConfig(config));
}

function expectInvalid(values: Record<string, string>, forbidden: string[] = []): void {
  try {
    activation(values);
    throw new Error("Activation configuration should have been rejected.");
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidSessionActivationConfigurationError);
    expect(error).toMatchObject({ code: "invalid_session_activation_configuration" });
    const output = `${String(error)} ${JSON.stringify(error)} ${inspect(error)}`;
    for (const value of forbidden) expect(output).not.toContain(value);
  }
}

describe("SessionActivation mode", () => {
  it.each([undefined, "", "disabled"])("treats mode %s as disabled", (mode) => {
    const values: Record<string, string> = {};
    if (mode !== undefined) values.AUTH_RENEWABLE_SESSIONS_MODE = mode;
    const state = activation(values);

    expect(state.mode).toBe("disabled");
    expect(state.accessTtlSeconds).toBeUndefined();
    expect(state.accessJwtSecret()).toBeUndefined();
    expect(state.isAllowedOrigin("https://barrels.example.test")).toBe(false);
  });

  it("does not parse any renewable setting while disabled", () => {
    const state = activation({
      AUTH_REFRESH_HMAC_KEYS_JSON: refreshSecret,
      AUTH_RENEWABLE_ACCESS_JWT_SECRET: "plain secret that must not be parsed",
      AUTH_RENEWABLE_ALLOWED_ORIGINS: "not an origin",
      AUTH_RENEWABLE_PILOT_USER_IDS: "not a UUID",
      AUTH_RENEWABLE_SESSIONS_MODE: "disabled",
    });

    expect(state.mode).toBe("disabled");
  });

  it.each(["true", "false", "ENABLED", " disabled", "enabled ", " "])(
    "rejects unsupported nonempty mode %s",
    (mode) => expectInvalid({ AUTH_RENEWABLE_SESSIONS_MODE: mode }),
  );
});

describe("SessionActivation pilot cohort", () => {
  it("loads the active renewable configuration and matches canonical user IDs exactly", () => {
    const state = activation(validPilotValues());

    expect(state.mode).toBe("pilot");
    expect(state.accessTtlSeconds).toBe(900);
    expect(state.isAllowedOrigin("https://barrels.example.test")).toBe(true);
    expect(state.renewableLoginAllowed("4b7574ee-13a4-44a8-8ec0-d5a1da3e4102")).toBe(true);
    expect(state.renewableLoginAllowed("4b7574ee-13a4-44a8-8ec0-d5a1da3e4103")).toBe(true);
    expect(state.renewableLoginAllowed("4b7574ee-13a4-44a8-8ec0-d5a1da3e4104")).toBe(false);
    expect(state.renewableLoginAllowed("prefix-4b7574ee-13a4-44a8-8ec0-d5a1da3e4102")).toBe(false);
  });

  it.each([
    undefined,
    "",
    " ",
    ",",
    "*",
    "staff.pub",
    "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102,",
    "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102,4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
    "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102,4B7574EE-13A4-44A8-8EC0-D5A1DA3E4102",
    "4b7574ee-13a4-04a8-8ec0-d5a1da3e4102",
  ])("rejects an unsafe pilot allowlist without exposing it: %s", (pilotUserIds) => {
    const values = validPilotValues();
    if (pilotUserIds === undefined) delete values.AUTH_RENEWABLE_PILOT_USER_IDS;
    else values.AUTH_RENEWABLE_PILOT_USER_IDS = pilotUserIds;
    expectInvalid(values, pilotUserIds && pilotUserIds.length >= 8 ? [pilotUserIds] : []);
  });

  it("requires the pilot allowlist only in pilot mode", () => {
    expect(activation(validEnabledValues()).mode).toBe("enabled");
    expect(
      activation({
        ...validEnabledValues(),
        AUTH_RENEWABLE_PILOT_USER_IDS: "ignored outside pilot",
      }).mode,
    ).toBe("enabled");
  });

  it("does not reveal the pilot allowlist through enumeration or inspection", () => {
    const values = validPilotValues();
    const allowlist = values.AUTH_RENEWABLE_PILOT_USER_IDS;
    const state = activation(values);

    expect(Object.keys(state)).toEqual([]);
    for (const output of [JSON.stringify(state), inspect(state)]) {
      expect(output).not.toContain(allowlist);
      expect(output).not.toContain("4b7574ee-13a4-44a8-8ec0-d5a1da3e4102");
    }
  });
});

describe("SessionActivation enabled configuration", () => {
  it("constructs one enabled immutable snapshot only after all values validate", () => {
    const state = activation(validEnabledValues());
    const firstSecret = state.accessJwtSecret();
    firstSecret?.fill(0);

    expect(state.mode).toBe("enabled");
    expect(state.accessTtlSeconds).toBe(900);
    expect(state.isAllowedOrigin("https://barrels.example.test")).toBe(true);
    expect(state.accessJwtSecret()).toEqual(Buffer.alloc(32, 0x52));
    expect(state.renewableLoginAllowed("4b7574ee-13a4-44a8-8ec0-d5a1da3e4199")).toBe(true);
  });

  it.each(
    Object.keys(validEnabledValues()).filter((key) => key !== "AUTH_RENEWABLE_SESSIONS_MODE"),
  )("rejects enabled mode when %s is missing", (missingKey) => {
    const values = validEnabledValues();
    delete values[missingKey];
    expectInvalid(values, [refreshSecret, accessSecret]);
  });

  it.each([
    ["AUTH_RENEWABLE_ALLOWED_ORIGINS", "*"],
    ["AUTH_RENEWABLE_ACCESS_JWT_SECRET", "plain-password"],
    ["AUTH_RENEWABLE_ACCESS_TTL_SECONDS", "0"],
    ["AUTH_REFRESH_HMAC_KEYS_JSON", "{"],
    ["AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION", "0"],
    ["AUTH_REFRESH_IDLE_TTL_SECONDS", "0"],
    ["AUTH_REFRESH_ABSOLUTE_TTL_SECONDS", "0"],
    ["AUTH_REFRESH_GRACE_SECONDS", "0"],
    ["AUTH_SESSION_MAX_ACTIVE_FAMILIES", "0"],
  ])("rejects malformed enabled value %s", (key, value) => {
    expectInvalid({ ...validEnabledValues(), [key]: value }, [refreshSecret, accessSecret]);
  });

  it("keeps both signing secrets out of enumeration and inspection", () => {
    const state = activation(validEnabledValues());

    expect(Object.keys(state)).toEqual([]);
    for (const output of [JSON.stringify(state), inspect(state)]) {
      expect(output).not.toContain(refreshSecret);
      expect(output).not.toContain(accessSecret);
    }
  });
});

describe("SessionActivation origins", () => {
  it("normalizes safe URL cosmetics and checks exact normalized membership", () => {
    const state = activation({
      ...validEnabledValues(),
      AUTH_RENEWABLE_ALLOWED_ORIGINS:
        " HTTPS://BARRELS.EXAMPLE.TEST:443/ , https://second.example.test ",
    });

    expect(state.isAllowedOrigin("https://barrels.example.test")).toBe(true);
    expect(state.isAllowedOrigin("https://second.example.test")).toBe(true);
    expect(state.isAllowedOrigin("https://barrels.example.test.attacker.test")).toBe(false);
    expect(state.isAllowedOrigin("https://attacker-barrels.example.test")).toBe(false);
    expect(state.isAllowedOrigin("null")).toBe(false);
    expect(state.isAllowedOrigin(undefined)).toBe(false);
  });

  it.each([
    "*",
    "null",
    "https://barrels.example.test/path",
    "https://barrels.example.test/path/..",
    "https://barrels.example.test?query=value",
    "https://barrels.example.test#fragment",
    "https://user:password@barrels.example.test",
    "ftp://barrels.example.test",
    "http://barrels.example.test",
    "https://barrels.example.test,",
  ])("rejects unsafe origin configuration without echoing it: %s", (origin) => {
    expectInvalid({ ...validEnabledValues(), AUTH_RENEWABLE_ALLOWED_ORIGINS: origin }, [origin]);
  });

  it("rejects origins that normalize to duplicates", () => {
    expectInvalid({
      ...validEnabledValues(),
      AUTH_RENEWABLE_ALLOWED_ORIGINS:
        "https://barrels.example.test,HTTPS://BARRELS.EXAMPLE.TEST:443/",
    });
  });

  it.each(["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173"])(
    "accepts explicit local HTTP origin in test mode: %s",
    (origin) => {
      const state = activation({
        ...validEnabledValues(),
        AUTH_RENEWABLE_ALLOWED_ORIGINS: origin,
        NODE_ENV: "test",
      });
      expect(state.isAllowedOrigin(origin)).toBe(true);
    },
  );

  it("rejects local HTTP outside explicit development/test mode", () => {
    expectInvalid({
      ...validEnabledValues(),
      AUTH_RENEWABLE_ALLOWED_ORIGINS: "http://localhost:5173",
      NODE_ENV: "production",
    });
  });
});
