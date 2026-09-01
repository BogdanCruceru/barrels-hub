import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it, vi } from "vitest";
import {
  type IssueRenewableAccessTokenInput,
  RENEWABLE_ACCESS_TOKEN_AUDIENCE,
  RENEWABLE_ACCESS_TOKEN_ISSUER,
  RENEWABLE_ACCESS_TOKEN_KID,
  RENEWABLE_ACCESS_TOKEN_TYPE,
  RenewableAccessTokenService,
} from "./renewable-access-token.service";
import { SessionActivation } from "./session.activation";
import { SessionConfig } from "./session.config";
import type { ValidateSessionFamilyResult } from "./session.repository";
import type { SessionService } from "./session.service";

const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const familyId = "e128c4dc-47d8-4d43-84d7-6c608f88a85d";
const tokenId = "b59bb408-fc24-493b-a355-f9c0a71c90ae";
const familyVersion = 7;
const configuredTtlSeconds = 900;
const renewableSecret = Buffer.alloc(32, 0x41);
const legacySecret = "legacy-auth-test-secret-that-is-not-the-renewable-key";

interface JoseHeader {
  alg: "HS256";
  kid?: string;
  typ?: string;
}

interface CompleteToken {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

function configValues(mode: "disabled" | "enabled" | "pilot"): Record<string, string> {
  if (mode === "disabled") return { AUTH_RENEWABLE_SESSIONS_MODE: "disabled" };
  return {
    AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "2592000",
    AUTH_REFRESH_GRACE_SECONDS: "30",
    AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
    AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({
      1: Buffer.alloc(32, 0x52).toString("base64url"),
    }),
    AUTH_REFRESH_IDLE_TTL_SECONDS: "604800",
    AUTH_RENEWABLE_ACCESS_JWT_SECRET: renewableSecret.toString("base64url"),
    AUTH_RENEWABLE_ACCESS_TTL_SECONDS: String(configuredTtlSeconds),
    AUTH_RENEWABLE_ALLOWED_ORIGINS: "https://barrels.example",
    AUTH_RENEWABLE_PILOT_USER_IDS: userId,
    AUTH_RENEWABLE_SESSIONS_MODE: mode,
    AUTH_SESSION_MAX_ACTIVE_FAMILIES: "10",
    NODE_ENV: "test",
  };
}

function activation(mode: "disabled" | "enabled" | "pilot" = "enabled"): SessionActivation {
  const config = new ConfigService(configValues(mode));
  return new SessionActivation(config, new SessionConfig(config));
}

function sessionDouble(status: ValidateSessionFamilyResult["status"] = "valid"): {
  sessions: SessionService;
  validate: ReturnType<typeof vi.fn>;
} {
  const validate = vi.fn(async (): Promise<ValidateSessionFamilyResult> => ({ status }));
  return {
    sessions: { validateFamilyForAccessToken: validate } as unknown as SessionService,
    validate,
  };
}

function harness(
  mode: "disabled" | "enabled" | "pilot" = "enabled",
  familyStatus: ValidateSessionFamilyResult["status"] = "valid",
): {
  activation: SessionActivation;
  service: RenewableAccessTokenService;
  validate: ReturnType<typeof vi.fn>;
} {
  const session = sessionDouble(familyStatus);
  const sessionActivation = activation(mode);
  return {
    activation: sessionActivation,
    service: new RenewableAccessTokenService(sessionActivation, session.sessions),
    validate: session.validate,
  };
}

function issuanceInput(
  overrides: Partial<IssueRenewableAccessTokenInput> = {},
): IssueRenewableAccessTokenInput {
  return { familyId, familyVersion, userId, ...overrides };
}

function standardClaims(): Record<string, unknown> {
  const issuedAt = Math.floor(Date.now() / 1_000);
  return {
    aud: RENEWABLE_ACCESS_TOKEN_AUDIENCE,
    exp: issuedAt + configuredTtlSeconds,
    iat: issuedAt,
    iss: RENEWABLE_ACCESS_TOKEN_ISSUER,
    jti: tokenId,
    sid: familyId,
    sub: userId,
    sv: familyVersion,
  };
}

function renewableHeader(overrides: Partial<JoseHeader> = {}): JoseHeader {
  return {
    alg: "HS256",
    kid: RENEWABLE_ACCESS_TOKEN_KID,
    typ: RENEWABLE_ACCESS_TOKEN_TYPE,
    ...overrides,
  };
}

function signToken(
  options: {
    claims?: Record<string, unknown>;
    header?: JoseHeader;
    noTimestamp?: boolean;
    secret?: Buffer | string;
  } = {},
): string {
  return new JwtService().sign(options.claims ?? standardClaims(), {
    algorithm: "HS256",
    header: options.header ?? renewableHeader(),
    secret: options.secret ?? renewableSecret,
    ...(options.noTimestamp === undefined ? {} : { noTimestamp: options.noTimestamp }),
  });
}

function issuedToken(service: RenewableAccessTokenService): string {
  const issued = service.issueRenewableAccessToken(issuanceInput());
  if (issued.status !== "issued") throw new Error("renewable_token_not_issued");
  return issued.accessToken;
}

describe("RenewableAccessTokenService issuance", () => {
  it("issues the exact separate short-lived token contract without principal authorization data", () => {
    const { service } = harness();
    const token = issuedToken(service);
    const decoded = new JwtService().decode<CompleteToken>(token, { complete: true });

    expect(decoded.header).toMatchObject({
      alg: "HS256",
      kid: RENEWABLE_ACCESS_TOKEN_KID,
      typ: RENEWABLE_ACCESS_TOKEN_TYPE,
    });
    expect(decoded.payload).toMatchObject({
      aud: RENEWABLE_ACCESS_TOKEN_AUDIENCE,
      iss: RENEWABLE_ACCESS_TOKEN_ISSUER,
      sid: familyId,
      sub: userId,
      sv: familyVersion,
    });
    expect(decoded.payload.exp).toBe((decoded.payload.iat as number) + configuredTtlSeconds);
    expect(decoded.payload.jti).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(decoded.payload).not.toHaveProperty("roles");
    expect(decoded.payload).not.toHaveProperty("locationIds");
    expect(() => new JwtService({ secret: legacySecret }).verify(token)).toThrow();
    expect(() => new JwtService().verify(token, { secret: renewableSecret })).not.toThrow();
  });

  it.each([
    { familyId: "not-a-uuid", familyVersion, userId },
    { familyId, familyVersion: 0, userId },
    { familyId, familyVersion: -1, userId },
    { familyId, familyVersion: 1.5, userId },
    { familyId, familyVersion, userId: "not-a-uuid" },
  ])("rejects malformed trusted issuance metadata", (input) => {
    const { service } = harness();
    expect(() => service.issueRenewableAccessToken(input)).toThrow(
      "invalid_renewable_access_token_input",
    );
  });

  it("fails closed without reading signing material when the feature is disabled", async () => {
    const { activation: disabledActivation, service, validate } = harness("disabled");
    const secret = vi.spyOn(disabledActivation, "accessJwtSecret");
    const token = signToken();

    expect(service.issueRenewableAccessToken(issuanceInput())).toEqual({ status: "unavailable" });
    await expect(service.verifyRenewableAccessToken(token)).resolves.toEqual({ status: "invalid" });
    expect(secret).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
  });

  it("issues and verifies renewable tokens while the API is in pilot mode", async () => {
    const { service, validate } = harness("pilot");
    const token = issuedToken(service);

    await expect(service.verifyRenewableAccessToken(token)).resolves.toEqual({
      familyId,
      familyVersion,
      status: "valid",
      userId,
    });
    expect(validate).toHaveBeenCalledOnce();
  });
});

describe("RenewableAccessTokenService verification", () => {
  it("verifies the signature and claims before requiring the exact active family", async () => {
    const { service, validate } = harness();
    const token = issuedToken(service);

    await expect(service.verifyRenewableAccessToken(token)).resolves.toEqual({
      familyId,
      familyVersion,
      status: "valid",
      userId,
    });
    expect(validate).toHaveBeenCalledOnce();
    expect(validate).toHaveBeenCalledWith(userId, familyId, familyVersion);
  });

  it("uses either reserved JOSE marker only for verification-path selection", () => {
    const { service } = harness();
    expect(service.looksRenewable(signToken())).toBe(true);
    expect(
      service.looksRenewable(signToken({ header: renewableHeader({ kid: "wrong-kid" }) })),
    ).toBe(true);
    expect(
      service.looksRenewable(signToken({ header: renewableHeader({ typ: "wrong-type" }) })),
    ).toBe(true);
    const unknownMarker = signToken({
      header: { alg: "HS256", kid: "wrong-kid", typ: "wrong-type" },
    });
    expect(service.looksRenewable(unknownMarker)).toBe(false);
    expect(service.verificationPath(unknownMarker)).toBe("invalid");
    expect(service.verificationPath(signToken({ header: { alg: "HS256", typ: "JWT" } }))).toBe(
      "legacy",
    );
    expect(service.verificationPath("malformed-token")).toBe("invalid");
    expect(service.looksRenewable("malformed-token")).toBe(false);
  });

  it("rejects a token signed with the wrong secret before family validation", async () => {
    const { service, validate } = harness();
    await expect(
      service.verifyRenewableAccessToken(signToken({ secret: legacySecret })),
    ).resolves.toEqual({ status: "invalid" });
    expect(validate).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong issuer", { iss: "wrong-issuer" }],
    ["wrong audience", { aud: "wrong-audience" }],
  ])("rejects %s", async (_label, overrides) => {
    const { service, validate } = harness();
    await expect(
      service.verifyRenewableAccessToken(
        signToken({ claims: { ...standardClaims(), ...overrides } }),
      ),
    ).resolves.toEqual({ status: "invalid" });
    expect(validate).not.toHaveBeenCalled();
  });

  it.each([
    ["missing kid", { alg: "HS256", typ: RENEWABLE_ACCESS_TOKEN_TYPE }],
    ["wrong kid", renewableHeader({ kid: "wrong-kid" })],
    ["missing type", { alg: "HS256", kid: RENEWABLE_ACCESS_TOKEN_KID }],
    ["wrong type", renewableHeader({ typ: "wrong-type" })],
  ] as const)("rejects %s after signature verification", async (_label, header) => {
    const { service, validate } = harness();
    await expect(service.verifyRenewableAccessToken(signToken({ header }))).resolves.toEqual({
      status: "invalid",
    });
    expect(validate).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed sid", { sid: "not-a-uuid" }],
    ["string sv", { sv: "7" }],
    ["fractional sv", { sv: 1.5 }],
    ["zero sv", { sv: 0 }],
    ["negative sv", { sv: -1 }],
    ["malformed sub", { sub: "not-a-uuid" }],
    ["malformed jti", { jti: "not-a-uuid" }],
    ["extended lifetime", { exp: Math.floor(Date.now() / 1_000) + 1_800 }],
  ])("rejects %s", async (_label, overrides) => {
    const { service, validate } = harness();
    await expect(
      service.verifyRenewableAccessToken(
        signToken({ claims: { ...standardClaims(), ...overrides } }),
      ),
    ).resolves.toEqual({ status: "invalid" });
    expect(validate).not.toHaveBeenCalled();
  });

  it.each(["sub", "sid", "sv", "jti", "exp", "iss", "aud"] as const)(
    "rejects a missing %s claim",
    async (claim) => {
      const { service, validate } = harness();
      const claims = standardClaims();
      delete claims[claim];

      await expect(service.verifyRenewableAccessToken(signToken({ claims }))).resolves.toEqual({
        status: "invalid",
      });
      expect(validate).not.toHaveBeenCalled();
    },
  );

  it("rejects a missing iat claim", async () => {
    const { service, validate } = harness();
    const claims = standardClaims();
    delete claims.iat;

    await expect(
      service.verifyRenewableAccessToken(signToken({ claims, noTimestamp: true })),
    ).resolves.toEqual({ status: "invalid" });
    expect(validate).not.toHaveBeenCalled();
  });

  it("rejects partial renewable claims without treating them as legacy authority", async () => {
    const { service, validate } = harness();
    const issuedAt = Math.floor(Date.now() / 1_000);
    const partial = {
      exp: issuedAt + configuredTtlSeconds,
      iat: issuedAt,
      sid: familyId,
      sub: userId,
    };

    await expect(
      service.verifyRenewableAccessToken(signToken({ claims: partial })),
    ).resolves.toEqual({ status: "invalid" });
    expect(validate).not.toHaveBeenCalled();
  });

  it("maps every family-invalid result to the same generic token result", async () => {
    const { service } = harness("enabled", "invalid");
    await expect(service.verifyRenewableAccessToken(issuedToken(service))).resolves.toEqual({
      status: "invalid",
    });
  });

  it("preserves family dependency failure as an internal classification", async () => {
    const { service } = harness("enabled", "dependency_failure");
    await expect(service.verifyRenewableAccessToken(issuedToken(service))).resolves.toEqual({
      status: "dependency_failure",
    });
  });

  it("sanitizes an unexpected family-validation exception", async () => {
    const session = sessionDouble();
    session.validate.mockRejectedValue(new Error("provider-internal token detail"));
    const service = new RenewableAccessTokenService(activation(), session.sessions);

    await expect(service.verifyRenewableAccessToken(issuedToken(service))).resolves.toEqual({
      status: "dependency_failure",
    });
  });
});
