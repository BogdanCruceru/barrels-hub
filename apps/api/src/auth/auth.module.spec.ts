import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import {
  INVALID_JWT_SECRET_CONFIGURATION,
  InvalidJwtSecretConfigurationError,
  resolveJwtSecret,
} from "./auth.module";

const validSecret = "v".repeat(32);

function isolatedConfig(values: Record<string, unknown>): ConfigService {
  return {
    get: (name: string) => values[name],
  } as unknown as ConfigService;
}

describe("legacy JWT secret configuration", () => {
  it.each([undefined, "production", "staging"])(
    "fails closed when the secret is missing in %s",
    (environment) => {
      expect(() => resolveJwtSecret(isolatedConfig({ NODE_ENV: environment }))).toThrow(
        InvalidJwtSecretConfigurationError,
      );
    },
  );

  it.each(["development", "test"])(
    "allows the fallback only in explicit %s mode",
    (environment) => {
      const resolved = resolveJwtSecret(isolatedConfig({ NODE_ENV: environment }));
      expect(Buffer.byteLength(resolved, "utf8")).toBeGreaterThanOrEqual(32);
    },
  );

  it("preserves a valid explicit secret in every environment", () => {
    for (const environment of [undefined, "development", "test", "production", "staging"]) {
      expect(
        resolveJwtSecret(isolatedConfig({ JWT_SECRET: validSecret, NODE_ENV: environment })),
      ).toBe(validSecret);
    }
  });

  it.each([
    "",
    " short-leading-whitespace-value-123456",
    "short-trailing-whitespace-value-123456 ",
    `control-${String.fromCharCode(10)}-${"x".repeat(32)}`,
    `c1-control-${String.fromCodePoint(0x85)}-${"x".repeat(32)}`,
    "s".repeat(31),
  ])("rejects invalid explicit secret material without echoing it", (configured) => {
    let captured: unknown;
    try {
      resolveJwtSecret(isolatedConfig({ JWT_SECRET: configured, NODE_ENV: "production" }));
    } catch (error) {
      captured = error;
    }
    expect(captured).toBeInstanceOf(InvalidJwtSecretConfigurationError);
    expect((captured as Error).message).toBe(INVALID_JWT_SECRET_CONFIGURATION);
    if (configured.length > 0) {
      expect((captured as Error).message).not.toContain(configured);
    }
  });

  it("rejects the development fallback outside development/test", () => {
    const fallback = resolveJwtSecret(isolatedConfig({ NODE_ENV: "test" }));
    expect(() =>
      resolveJwtSecret(isolatedConfig({ JWT_SECRET: fallback, NODE_ENV: "production" })),
    ).toThrow(InvalidJwtSecretConfigurationError);
  });

  it("validates minimum length in UTF-8 bytes", () => {
    const utf8Secret = "ș".repeat(16);
    expect(
      resolveJwtSecret(isolatedConfig({ JWT_SECRET: utf8Secret, NODE_ENV: "production" })),
    ).toBe(utf8Secret);
  });
});
