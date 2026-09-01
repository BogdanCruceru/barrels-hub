import type { AuthPrincipal } from "@barrels/contracts";
import {
  BadRequestException,
  type ExecutionContext,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { type AuthenticatedRequest, JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { IdentityService } from "./identity.service";
import {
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

const jwtSecret = "auth-guard-test-secret";
const renewableSecret = Buffer.alloc(32, 0x61);
const renewableUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const renewableFamilyId = "fdb33c38-555e-4f20-8fc2-0b2ea6bb8369";

function demoIdentity(): IdentityService {
  return new IdentityService(new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }));
}

function renewableConfig(mode: "disabled" | "enabled"): ConfigService {
  if (mode === "disabled") {
    return new ConfigService({ AUTH_RENEWABLE_SESSIONS_MODE: "disabled" });
  }
  return new ConfigService({
    AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "2592000",
    AUTH_REFRESH_GRACE_SECONDS: "30",
    AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
    AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({
      1: Buffer.alloc(32, 0x62).toString("base64url"),
    }),
    AUTH_REFRESH_IDLE_TTL_SECONDS: "604800",
    AUTH_RENEWABLE_ACCESS_JWT_SECRET: renewableSecret.toString("base64url"),
    AUTH_RENEWABLE_ACCESS_TTL_SECONDS: "900",
    AUTH_RENEWABLE_ALLOWED_ORIGINS: "https://barrels.example",
    AUTH_RENEWABLE_SESSIONS_MODE: "enabled",
    AUTH_SESSION_MAX_ACTIVE_FAMILIES: "10",
    NODE_ENV: "test",
  });
}

function renewableAccessTokens(
  mode: "disabled" | "enabled" = "disabled",
  familyStatus: ValidateSessionFamilyResult["status"] = "valid",
): {
  activation: SessionActivation;
  service: RenewableAccessTokenService;
  sessions: SessionService;
  validate: ReturnType<typeof vi.fn>;
} {
  const config = renewableConfig(mode);
  const activation = new SessionActivation(config, new SessionConfig(config));
  const validate = vi.fn(
    async (): Promise<ValidateSessionFamilyResult> => ({ status: familyStatus }),
  );
  const sessions = { validateFamilyForAccessToken: validate } as unknown as SessionService;
  return {
    activation,
    service: new RenewableAccessTokenService(activation, sessions),
    sessions,
    validate,
  };
}

function authService(
  identity: IdentityService,
  jwt: JwtService,
  renewable = renewableAccessTokens(),
): AuthService {
  return new AuthService(
    new AuditService(),
    identity,
    jwt,
    renewable.service,
    renewable.sessions,
    renewable.activation,
  );
}

function executionContext(authorization?: string): {
  context: ExecutionContext;
  request: Partial<AuthenticatedRequest> & { headers: { authorization?: string } };
} {
  const request = { headers: authorization ? { authorization } : {} };
  return {
    context: {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext,
    request,
  };
}

async function createGuard(): Promise<{
  guard: JwtAuthGuard;
  identity: IdentityService;
  jwt: JwtService;
  principal: AuthPrincipal;
}> {
  const identity = demoIdentity();
  const jwt = new JwtService({ secret: jwtSecret });
  const principal = await identity.authenticate("staff.pub", "2468");
  if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
  return {
    guard: new JwtAuthGuard(authService(identity, jwt)),
    identity,
    jwt,
    principal,
  };
}

async function createEnabledRenewableGuard(
  familyStatus: ValidateSessionFamilyResult["status"] = "valid",
): Promise<{
  accessToken: string;
  guard: JwtAuthGuard;
  principal: AuthPrincipal;
  validate: ReturnType<typeof vi.fn>;
}> {
  const identity = demoIdentity();
  const legacyJwt = new JwtService({ secret: jwtSecret });
  const principal = await identity.authenticate("staff.pub", "2468");
  if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
  const renewable = renewableAccessTokens("enabled", familyStatus);
  const issued = renewable.service.issueRenewableAccessToken({
    familyId: renewableFamilyId,
    familyVersion: 3,
    userId: renewableUserId,
  });
  if (issued.status !== "issued") throw new Error("renewable_token_not_issued");
  return {
    accessToken: issued.accessToken,
    guard: new JwtAuthGuard(authService(identity, legacyJwt, renewable)),
    principal,
    validate: renewable.validate,
  };
}

function signReservedMarkerToken(
  payload: Record<string, unknown>,
  secret: string | Buffer,
): string {
  return new JwtService().sign(payload, {
    algorithm: "HS256",
    audience: RENEWABLE_ACCESS_TOKEN_AUDIENCE,
    expiresIn: 900,
    header: {
      alg: "HS256",
      kid: RENEWABLE_ACCESS_TOKEN_KID,
      typ: RENEWABLE_ACCESS_TOKEN_TYPE,
    },
    issuer: RENEWABLE_ACCESS_TOKEN_ISSUER,
    jwtid: "592502a7-82a6-4a64-ac33-a544b6cf2ab0",
    secret,
    subject: renewableUserId,
  });
}

async function expectAuthFailure(
  action: Promise<unknown>,
  expected: {
    code: "auth_invalid" | "auth_verification_unavailable";
    exception: typeof ServiceUnavailableException | typeof UnauthorizedException;
    status: 401 | 503;
  },
): Promise<HttpException> {
  try {
    await action;
    throw new Error("Requestul trebuia respins.");
  } catch (error) {
    expect(error).toBeInstanceOf(expected.exception);
    expect((error as HttpException).getStatus()).toBe(expected.status);
    expect((error as HttpException).getResponse()).toMatchObject({ error: expected.code });
    return error as HttpException;
  }
}

function expectUnauthorized(action: Promise<unknown>): Promise<HttpException> {
  return expectAuthFailure(action, {
    code: "auth_invalid",
    exception: UnauthorizedException,
    status: 401,
  });
}

function expectVerificationUnavailable(action: Promise<unknown>): Promise<HttpException> {
  return expectAuthFailure(action, {
    code: "auth_verification_unavailable",
    exception: ServiceUnavailableException,
    status: 503,
  });
}

describe("JwtAuthGuard", () => {
  it("allows a valid token and reconstructs the current principal", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(
      {
        ...principal,
        displayName: "Nume vechi din token",
        locationIds: [],
        roles: ["EXECUTIVE_MANAGER"],
      },
      { expiresIn: "5m" },
    );
    const { context, request } = executionContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.principal).toEqual(principal);
  });

  it("returns 401 for an expired token", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(principal, { expiresIn: -1 });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid for a malformed token", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext("Bearer invalid-token").context));
  });

  it("returns 401 auth_invalid for a token with an invalid signature", async () => {
    const { guard, principal } = await createGuard();
    const token = new JwtService({ secret: "different-auth-guard-test-secret" }).sign(principal, {
      expiresIn: "5m",
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid when the token user is missing", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign({
      ...principal,
      userId: "00000000-0000-4000-8000-000000000001",
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid when the token user is inactive", async () => {
    const { guard, identity, jwt } = await createGuard();
    const inactive = await identity.createUser({
      active: false,
      displayName: "Cont inactiv",
      employeeCode: "guard.inactive",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const token = jwt.sign({
      displayName: inactive.displayName,
      locationIds: inactive.locationIds,
      roles: inactive.roles,
      userId: inactive.id,
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns sanitized 503 when identity lookup throws", async () => {
    const { guard, identity, jwt, principal } = await createGuard();
    vi.spyOn(identity, "findDirectoryUser").mockRejectedValue(
      new Error("provider-internal database detail"),
    );
    const token = jwt.sign(principal);

    const error = await expectVerificationUnavailable(
      guard.canActivate(executionContext(`Bearer ${token}`).context),
    );
    expect(JSON.stringify(error.getResponse())).not.toContain("provider-internal database detail");
  });

  it("returns 401 auth_invalid when the bearer credential is missing", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext().context));
  });
});

describe("JwtAuthGuard renewable access-token integration", () => {
  it("accepts a valid renewable token only after family validation and reloads current authority", async () => {
    const { accessToken, guard, principal, validate } = await createEnabledRenewableGuard();
    const { context, request } = executionContext(`Bearer ${accessToken}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(validate).toHaveBeenCalledWith(renewableUserId, renewableFamilyId, 3);
    expect(request.principal).toEqual(principal);
  });

  it.each([
    "missing family",
    "wrong user",
    "version mismatch",
    "revoked family",
    "idle expiry",
    "absolute expiry",
    "inactive user",
  ])("returns the same generic 401 for %s", async () => {
    const { accessToken, guard } = await createEnabledRenewableGuard("invalid");
    const error = await expectUnauthorized(
      guard.canActivate(executionContext(`Bearer ${accessToken}`).context),
    );
    expect(error.getResponse()).toMatchObject({ error: "auth_invalid" });
  });

  it("returns sanitized 503 when family verification is unavailable", async () => {
    const { accessToken, guard } = await createEnabledRenewableGuard("dependency_failure");
    const error = await expectVerificationUnavailable(
      guard.canActivate(executionContext(`Bearer ${accessToken}`).context),
    );
    expect(JSON.stringify(error.getResponse())).not.toContain("family");
  });

  it("never falls back to legacy verification for a reserved renewable marker", async () => {
    const identity = demoIdentity();
    const principal = await identity.authenticate("staff.pub", "2468");
    if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
    const renewable = renewableAccessTokens("enabled");
    const guard = new JwtAuthGuard(
      authService(identity, new JwtService({ secret: jwtSecret }), renewable),
    );
    const legacySigned = signReservedMarkerToken({ ...principal }, jwtSecret);

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${legacySigned}`).context));
    expect(renewable.validate).not.toHaveBeenCalled();
  });

  it("does not accept the renewable key on the legacy verification path", async () => {
    const { guard, principal } = await createGuard();
    const wrongKeyLegacyToken = new JwtService({ secret: renewableSecret }).sign(principal);

    await expectUnauthorized(
      guard.canActivate(executionContext(`Bearer ${wrongKeyLegacyToken}`).context),
    );
  });

  it("rejects an unknown JOSE marker even when signed with the legacy key", async () => {
    const { guard, principal } = await createGuard();
    const unknownMarker = new JwtService().sign(principal, {
      algorithm: "HS256",
      header: { alg: "HS256", kid: "unknown-key", typ: "unknown-token" },
      secret: jwtSecret,
    });

    await expectUnauthorized(
      guard.canActivate(executionContext(`Bearer ${unknownMarker}`).context),
    );
  });

  it("keeps a valid legacy token out of family validation while renewable mode is enabled", async () => {
    const identity = demoIdentity();
    const principal = await identity.authenticate("staff.pub", "2468");
    if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
    const legacyJwt = new JwtService({ secret: jwtSecret });
    const renewable = renewableAccessTokens("enabled");
    const guard = new JwtAuthGuard(authService(identity, legacyJwt, renewable));

    await expect(
      guard.canActivate(executionContext(`Bearer ${legacyJwt.sign(principal)}`).context),
    ).resolves.toBe(true);
    expect(renewable.validate).not.toHaveBeenCalled();
  });

  it("rejects a legacy token using an unapproved HMAC algorithm", async () => {
    const { guard, principal } = await createGuard();
    const token = new JwtService().sign(principal, {
      algorithm: "HS512",
      secret: jwtSecret,
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("fails closed on partial renewable claims carried by a legacy-signed token", async () => {
    const { guard, jwt, principal } = await createGuard();
    const partial = jwt.sign({ ...principal, sid: renewableFamilyId });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${partial}`).context));
  });

  it("rejects a renewable-looking token generically while renewable mode is disabled", async () => {
    const { guard, principal } = await createGuard();
    const token = signReservedMarkerToken({ ...principal }, renewableSecret);

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });
});

describe("AuthService login regression", () => {
  it("keeps login issuance legacy-only with the unchanged two-hour lifetime", async () => {
    const identity = demoIdentity();
    const jwt = new JwtService({ secret: jwtSecret, signOptions: { expiresIn: "2h" } });
    const renewable = renewableAccessTokens("disabled");
    const service = authService(identity, jwt, renewable);
    const result = await service.login({ pin: "2468", username: "staff.pub" });
    const decoded = jwt.decode<{
      header: Record<string, unknown>;
      payload: { exp: number; iat: number };
    }>(result.accessToken, { complete: true });

    expect(decoded.payload.exp - decoded.payload.iat).toBe(7_200);
    expect(decoded.header.kid).not.toBe(RENEWABLE_ACCESS_TOKEN_KID);
    expect(decoded.header.typ).not.toBe(RENEWABLE_ACCESS_TOKEN_TYPE);
    expect(renewable.validate).not.toHaveBeenCalled();
  });

  it.each([
    ["STAFF", "phase.staff"],
    ["TECHNICAL", "phase.technical"],
    ["EXECUTIVE_MANAGER", "phase.executive"],
    ["DIVISION_MANAGER", "phase.division"],
    ["LOCATION_MANAGER", "phase.location"],
  ] as const)("allows %s to use employeeCode and PIN", async (role, employeeCode) => {
    const identity = demoIdentity();
    await identity.createUser({
      active: true,
      displayName: `Cont ${role}`,
      employeeCode,
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: [role],
      secret: "4826",
    });
    const service = authService(identity, new JwtService({ secret: jwtSecret }));

    await expect(service.login({ pin: "4826", username: employeeCode })).resolves.toMatchObject({
      principal: { roles: [role] },
    });
  });

  it.each([
    ["STAFF.PUB", "uppercase"],
    ["  staff.pub  ", "surrounding whitespace"],
  ])("normalizes a username with %s", async (username) => {
    const service = authService(demoIdentity(), new JwtService({ secret: jwtSecret }));

    await expect(service.login({ pin: "2468", username })).resolves.toMatchObject({
      principal: { roles: ["STAFF"] },
    });
  });

  it.each([
    { label: "wrong PIN", pin: "0000", username: "staff.pub" },
    { label: "missing username", pin: "4826", username: "missing.user" },
  ])("returns the same generic error for $label", async ({ pin, username }) => {
    const service = authService(demoIdentity(), new JwtService({ secret: jwtSecret }));

    await expect(service.login({ pin, username })).rejects.toThrow(
      "Date de autentificare invalide.",
    );
  });

  it.each(["123", "12345", "12a4"])("rejects invalid PIN format %s", async (pin) => {
    const service = authService(demoIdentity(), new JwtService({ secret: jwtSecret }));

    await expect(service.login({ pin, username: "staff.pub" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("rejects an inactive account without revealing its status", async () => {
    const identity = demoIdentity();
    await identity.createUser({
      active: false,
      displayName: "Cont inactiv",
      employeeCode: "cont.inactiv",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = authService(identity, new JwtService({ secret: jwtSecret }));

    await expect(service.login({ pin: "4826", username: "cont.inactiv" })).rejects.toThrow(
      "Date de autentificare invalide.",
    );
  });

  it("does not accept email as a login identifier", async () => {
    const identity = demoIdentity();
    await identity.createUser({
      active: true,
      displayName: "Contact email only",
      email: "contact-only@example.test",
      employeeCode: "contact.only",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = authService(identity, new JwtService({ secret: jwtSecret }));

    await expect(
      service.login({ pin: "4826", username: "contact-only@example.test" }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects the legacy EMAIL login request structure", async () => {
    const service = authService(demoIdentity(), new JwtService({ secret: jwtSecret }));

    await expect(
      service.login({
        identifier: "contact-only@example.test",
        method: "EMAIL",
        secret: "4826",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("allows four failures, locks on the fifth, and succeeds after ten minutes", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-08-17T10:00:00.000Z"));
      const identity = demoIdentity();
      await identity.createUser({
        active: true,
        displayName: "Lockout test",
        employeeCode: "lockout.test",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
        roles: ["STAFF"],
        secret: "4826",
      });

      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect(await identity.authenticate("lockout.test", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "4826")).not.toBeNull();

      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect(await identity.authenticate("lockout.test", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "4826")).toBeNull();

      vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      expect(await identity.authenticate("lockout.test", "4826")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a successful login resets the failed-attempt series", async () => {
    const identity = demoIdentity();
    await identity.createUser({
      active: true,
      displayName: "Counter reset",
      employeeCode: "counter.reset",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });

    for (let series = 0; series < 2; series += 1) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect(await identity.authenticate("counter.reset", "0000")).toBeNull();
      }
      expect(await identity.authenticate("counter.reset", "4826")).not.toBeNull();
    }
  });
});
