import { createHmac } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import {
  generateRefreshCredential,
  InvalidRefreshCredentialError,
  parseAndHashPresentedRefreshCredential,
  parseRefreshCredential,
  REFRESH_CREDENTIAL_RANDOM_BYTES,
  REFRESH_CREDENTIAL_RANDOM_LENGTH,
} from "./refresh-credential";
import { SessionConfig } from "./session.config";

const testKeyOneBytes = Buffer.alloc(32, 0x31);
const testKeyTwoBytes = Buffer.alloc(32, 0x32);
const testKeyOne = testKeyOneBytes.toString("base64url");
const testKeyTwo = testKeyTwoBytes.toString("base64url");

function keyring(currentVersion = 2, includeSecondVersion = true) {
  const keys = includeSecondVersion ? { 1: testKeyOne, 2: testKeyTwo } : { 1: testKeyOne };
  return new SessionConfig(
    new ConfigService({
      AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: String(currentVersion),
      AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify(keys),
    }),
  ).hmacKeyring;
}

function credentialFor(version: number, byte: number): string {
  return `rt1.k${version}.${Buffer.alloc(REFRESH_CREDENTIAL_RANDOM_BYTES, byte).toString("base64url")}`;
}

function expectSafeCredentialError(action: () => unknown, rawCredential: string): void {
  try {
    action();
    throw new Error("Credential should have been rejected.");
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidRefreshCredentialError);
    expect(error).toMatchObject({ code: "invalid_refresh_credential" });
    expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain(rawCredential);
  }
}

describe("refresh credential generation", () => {
  it("generates the approved canonical 256-bit opaque format", () => {
    const generated = generateRefreshCredential(keyring());
    const segments = generated.credential.split(".");
    const randomPart = segments[2];

    expect(segments).toHaveLength(3);
    expect(segments[0]).toBe("rt1");
    expect(segments[1]).toBe("k2");
    expect(randomPart).toHaveLength(REFRESH_CREDENTIAL_RANDOM_LENGTH);
    expect(randomPart).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(randomPart).not.toContain("=");
    expect(Buffer.from(randomPart ?? "", "base64url")).toHaveLength(
      REFRESH_CREDENTIAL_RANDOM_BYTES,
    );
    expect(generated.tokenHash).toHaveLength(32);
    expect(generated.tokenHashKeyVersion).toBe(2);
  });

  it("produces distinct credentials and hashes on successive generations", () => {
    const first = generateRefreshCredential(keyring());
    const second = generateRefreshCredential(keyring());

    expect(first.credential).not.toBe(second.credential);
    expect(first.tokenHash.equals(second.tokenHash)).toBe(false);
  });
});

describe("refresh credential parser", () => {
  it("accepts a strict canonical credential", () => {
    expect(parseRefreshCredential(credentialFor(32767, 0x44))).toEqual({
      tokenHashKeyVersion: 32767,
    });
  });

  it.each([
    ["unsupported format", credentialFor(1, 1).replace("rt1", "rt2")],
    ["missing format", credentialFor(1, 1).slice(4)],
    ["missing key prefix", credentialFor(1, 1).replace(".k1.", ".1.")],
    ["zero version", credentialFor(1, 1).replace(".k1.", ".k0.")],
    ["negative version", credentialFor(1, 1).replace(".k1.", ".k-1.")],
    ["leading-zero version", credentialFor(1, 1).replace(".k1.", ".k01.")],
    ["fractional version", credentialFor(1, 1).replace(".k1.", ".k1.5.")],
    ["scientific-like version", credentialFor(1, 1).replace(".k1.", ".k1e2.")],
    ["NaN-like version", credentialFor(1, 1).replace(".k1.", ".kNaN.")],
    ["Unicode digit", credentialFor(1, 1).replace(".k1.", ".k١.")],
    ["overflow version", credentialFor(1, 1).replace(".k1.", ".k32768.")],
    ["missing random part", "rt1.k1."],
    ["missing segment", "rt1.k1"],
    ["extra segment", `${credentialFor(1, 1)}.extra`],
    ["leading whitespace", ` ${credentialFor(1, 1)}`],
    ["trailing whitespace", `${credentialFor(1, 1)} `],
    ["embedded tab", credentialFor(1, 1).replace(".k1.", ".k1.\t")],
    ["embedded newline", credentialFor(1, 1).replace(".k1.", ".k1.\n")],
    ["Unicode punctuation", credentialFor(1, 1).replace("rt1.", "rt1．")],
    ["padding", `${credentialFor(1, 1)}=`],
    ["invalid characters", `${credentialFor(1, 1).slice(0, -1)}+`],
    ["short random part", credentialFor(1, 1).slice(0, -1)],
    ["long random part", `${credentialFor(1, 1)}A`],
    ["noncanonical base64url", `rt1.k1.${"A".repeat(42)}B`],
  ])("rejects %s", (_label, rawCredential) => {
    expectSafeCredentialError(() => parseRefreshCredential(rawCredential), rawCredential);
  });

  it("rejects non-string input generically", () => {
    expect(() => parseRefreshCredential(undefined)).toThrow(InvalidRefreshCredentialError);
  });
});

describe("refresh credential HMAC", () => {
  it("is deterministic and hashes the complete credential with its selected key", () => {
    const rawCredential = credentialFor(1, 0x55);
    const first = parseAndHashPresentedRefreshCredential(rawCredential, keyring());
    const second = parseAndHashPresentedRefreshCredential(rawCredential, keyring());
    const expected = createHmac("sha256", testKeyOneBytes).update(rawCredential, "utf8").digest();

    expect(first.tokenHash).toHaveLength(32);
    expect(first.tokenHash).toEqual(second.tokenHash);
    expect(first.tokenHash).toEqual(expected);
    expect(first.tokenHashKeyVersion).toBe(1);
  });

  it("changes when the credential changes", () => {
    const first = parseAndHashPresentedRefreshCredential(credentialFor(1, 1), keyring());
    const second = parseAndHashPresentedRefreshCredential(credentialFor(1, 2), keyring());

    expect(first.tokenHash.equals(second.tokenHash)).toBe(false);
  });

  it("changes when the configured key changes", () => {
    const rawCredential = credentialFor(1, 3);
    const first = parseAndHashPresentedRefreshCredential(rawCredential, keyring(1, false));
    const replacementKeyring = new SessionConfig(
      new ConfigService({
        AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
        AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({ 1: testKeyTwo }),
      }),
    ).hmacKeyring;
    const second = parseAndHashPresentedRefreshCredential(rawCredential, replacementKeyring);

    expect(first.tokenHash.equals(second.tokenHash)).toBe(false);
  });

  it("continues to hash an old credential while its key remains configured", () => {
    const rawCredential = credentialFor(1, 4);
    const result = parseAndHashPresentedRefreshCredential(rawCredential, keyring(2, true));

    expect(result.tokenHashKeyVersion).toBe(1);
    expect(result.tokenHash).toEqual(
      createHmac("sha256", testKeyOneBytes).update(rawCredential, "utf8").digest(),
    );
  });

  it("fails closed for an unknown key version without echoing the credential", () => {
    const rawCredential = credentialFor(2, 5);

    expectSafeCredentialError(
      () => parseAndHashPresentedRefreshCredential(rawCredential, keyring(1, false)),
      rawCredential,
    );
  });

  it("does not log credentials, keys, or digests", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const generated = generateRefreshCredential(keyring());
      parseAndHashPresentedRefreshCredential(generated.credential, keyring());

      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    }
  });
});
