import type { LoginResult } from "@barrels/contracts";
import { HttpException, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { IdentityService } from "./identity.service";
import { generateRefreshCredential } from "./refresh-credential";
import { RenewableAccessTokenService } from "./renewable-access-token.service";
import { SessionActivation } from "./session.activation";
import { SessionConfig } from "./session.config";
import {
  type CreateSessionFamilyInput,
  type RotateRefreshCredentialInput,
  SessionRepository,
} from "./session.repository";
import { SessionService } from "./session.service";
import { REFRESH_COOKIE_NAME, serializeClearedRefreshCookie } from "./session-http.policy";

const origin = "https://barrels.example";
const legacySecret = "renewable-http-legacy-secret";
const renewableSecret = Buffer.alloc(32, 0x71);
const staffUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const familyId = "80387f21-63da-4f47-8ddb-1308580ef95a";

interface ResponseState {
  headers: Map<string, unknown>;
  statusCode?: number;
}

function configuration(
  mode: "disabled" | "enabled" | "pilot" = "enabled",
  pilotUserIds = staffUserId,
): ConfigService {
  if (mode === "disabled") {
    return new ConfigService({
      AUTH_RENEWABLE_SESSIONS_MODE: "disabled",
      DEMO_USERS_ENABLED: "true",
      NODE_ENV: "test",
    });
  }
  return new ConfigService({
    AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "2592000",
    AUTH_REFRESH_GRACE_SECONDS: "30",
    AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
    AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({
      1: Buffer.alloc(32, 0x72).toString("base64url"),
    }),
    AUTH_REFRESH_IDLE_TTL_SECONDS: "604800",
    AUTH_RENEWABLE_ACCESS_JWT_SECRET: renewableSecret.toString("base64url"),
    AUTH_RENEWABLE_ACCESS_TTL_SECONDS: "900",
    AUTH_RENEWABLE_ALLOWED_ORIGINS: origin,
    AUTH_RENEWABLE_PILOT_USER_IDS: pilotUserIds,
    AUTH_RENEWABLE_SESSIONS_MODE: mode,
    AUTH_SESSION_MAX_ACTIVE_FAMILIES: "10",
    DEMO_USERS_ENABLED: "true",
    NODE_ENV: "test",
  });
}

function createdSession(input: CreateSessionFamilyInput) {
  return {
    absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
    createdAt: "2030-01-01T00:00:00.000Z",
    familyId: input.familyId,
    idleExpiresAt: "2030-01-01T00:10:00.000Z",
    lastUsedAt: "2030-01-01T00:00:00.000Z",
    tokenCreatedAt: "2030-01-01T00:00:00.000Z",
    tokenExpiresAt: "2030-01-01T00:10:00.000Z",
    tokenHashKeyVersion: input.tokenHashKeyVersion,
    tokenId: input.tokenId,
    userId: input.userId,
    version: 1,
  };
}

function rotatedSession(input: RotateRefreshCredentialInput) {
  return {
    absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
    familyId,
    generation: 2,
    idleExpiresAt: "2030-01-01T00:10:00.000Z",
    lastUsedAt: "2030-01-01T00:00:30.000Z",
    successorTokenCreatedAt: "2030-01-01T00:00:30.000Z",
    successorTokenExpiresAt: "2030-01-01T00:10:00.000Z",
    successorTokenHashKeyVersion: input.successorTokenHashKeyVersion,
    successorTokenId: input.successorTokenId,
    userId: staffUserId,
    version: 1,
  };
}

function repositoryDouble() {
  const methods = {
    createSessionFamily: vi.fn<SessionRepository["createSessionFamily"]>(async () => ({
      status: "user_invalid",
    })),
    revokeAllUserFamilies: vi.fn<SessionRepository["revokeAllUserFamilies"]>(async () => ({
      revokedCount: 0,
      status: "revoked",
    })),
    revokeFamily: vi.fn<SessionRepository["revokeFamily"]>(async () => ({
      status: "not_found",
    })),
    revokeFamilyByRefreshCredential: vi.fn<SessionRepository["revokeFamilyByRefreshCredential"]>(
      async () => ({ status: "invalid" }),
    ),
    rotateRefreshCredential: vi.fn<SessionRepository["rotateRefreshCredential"]>(async () => ({
      status: "invalid",
    })),
    validateFamilyForAccessToken: vi.fn<SessionRepository["validateFamilyForAccessToken"]>(
      async () => ({ status: "valid" }),
    ),
  };
  return { methods, repository: methods as unknown as SessionRepository };
}

function harness(mode: "disabled" | "enabled" | "pilot" = "enabled", pilotUserIds = staffUserId) {
  const config = configuration(mode, pilotUserIds);
  const sessionConfig = new SessionConfig(config);
  const activation = new SessionActivation(config, sessionConfig);
  const { methods, repository } = repositoryDouble();
  const sessions = new SessionService(sessionConfig, repository);
  const renewable = new RenewableAccessTokenService(activation, sessions);
  const identity = new IdentityService(config);
  const jwt = new JwtService({ secret: legacySecret, signOptions: { expiresIn: "2h" } });
  const audit = new AuditService();
  const auth = new AuthService(audit, identity, jwt, renewable, sessions, activation);
  return {
    activation,
    audit,
    auth,
    config: sessionConfig,
    controller: new AuthController(auth, activation, sessions),
    identity,
    jwt,
    methods,
    renewable,
    sessions,
  };
}

function httpRequest(overrides: Record<string, unknown> = {}, method = "POST"): Request {
  const headers: Record<string, unknown> = {
    "content-type": "application/json",
    origin,
    "sec-fetch-site": "same-origin",
    "x-barrels-session": "renewable-v1",
    ...overrides,
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) delete headers[name];
  }
  return { headers, method } as unknown as Request;
}

function responseRecorder(): { response: Response; state: ResponseState } {
  const state: ResponseState = { headers: new Map() };
  const response = {
    setHeader(name: string, value: unknown) {
      state.headers.set(name.toLowerCase(), value);
      return this;
    },
    status(code: number) {
      state.statusCode = code;
      return this;
    },
  } as unknown as Response;
  return { response, state };
}

function header(state: ResponseState, name: string): unknown {
  return state.headers.get(name.toLowerCase());
}

async function expectHttpError(
  action: Promise<unknown>,
  status: number,
  errorCode: string,
): Promise<HttpException> {
  try {
    await action;
    throw new Error("http_error_expected");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toEqual({ error: errorCode });
    return exception;
  }
}

function cookieRequest(rawCredential: string, overrides: Record<string, unknown> = {}): Request {
  return httpRequest({ cookie: `${REFRESH_COOKIE_NAME}=${rawCredential}`, ...overrides });
}

function expectNoStore(state: ResponseState): void {
  expect(header(state, "cache-control")).toBe("no-store");
  expect(header(state, "pragma")).toBe("no-cache");
}

describe("renewable auth HTTP feature and policy", () => {
  it.each(["marked login", "refresh", "logout", "logout-all"] as const)(
    "returns the same disabled 404 without persistence or cookies for %s",
    async (operation) => {
      const test = harness("disabled");
      const { response, state } = responseRecorder();
      const request = httpRequest();
      const action =
        operation === "marked login"
          ? test.controller.login({ pin: "2468", username: "staff.pub" }, request, response)
          : operation === "refresh"
            ? test.controller.refresh(request, response)
            : operation === "logout"
              ? test.controller.logout(request, response)
              : test.controller.logoutAll(request, response);

      await expectHttpError(action, 404, "renewable_sessions_unavailable");
      expectNoStore(state);
      expect(header(state, "set-cookie")).toBeUndefined();
      expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
      expect(test.methods.rotateRefreshCredential).not.toHaveBeenCalled();
      expect(test.methods.revokeFamilyByRefreshCredential).not.toHaveBeenCalled();
      expect(test.methods.revokeAllUserFamilies).not.toHaveBeenCalled();
    },
  );

  it("keeps unmarked login unchanged while the renewable feature is disabled", async () => {
    const test = harness("disabled");
    const { response, state } = responseRecorder();
    const result = await test.controller.login(
      { pin: "2468", username: "staff.pub" },
      httpRequest({ "x-barrels-session": undefined }),
      response,
    );
    const decoded = test.jwt.decode<{ exp: number; iat: number }>(result.accessToken);

    expect(decoded.exp - decoded.iat).toBe(7_200);
    expect(state.statusCode).toBeUndefined();
    expect(header(state, "set-cookie")).toBeUndefined();
    expect(header(state, "cache-control")).toBeUndefined();
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
  });

  it.each([
    ["missing origin", { origin: undefined }],
    ["wrong origin", { origin: "https://evil.example" }],
    ["null origin", { origin: "null" }],
    ["missing capability", { "x-barrels-session": undefined }],
    ["wrong capability", { "x-barrels-session": "legacy" }],
    ["wrong content type", { "content-type": "text/plain" }],
    ["cross-site fetch", { "sec-fetch-site": "cross-site" }],
  ] as const)("maps %s to a sanitized policy rejection", async (_label, overrides) => {
    const test = harness();
    const { response, state } = responseRecorder();
    const exception = await expectHttpError(
      test.controller.refresh(httpRequest({ ...overrides }), response),
      403,
      "request_forbidden",
    );

    expectNoStore(state);
    expect(JSON.stringify(exception.getResponse())).not.toContain("evil.example");
    expect(test.methods.rotateRefreshCredential).not.toHaveBeenCalled();
  });

  it("accepts the exact policy with Sec-Fetch-Site absent", async () => {
    const test = harness();
    const { response, state } = responseRecorder();
    await test.controller.logout(httpRequest({ "sec-fetch-site": undefined }), response);

    expect(state.statusCode).toBe(204);
    expectNoStore(state);
    expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
  });

  it("maps a non-POST request to the same sanitized policy rejection", async () => {
    const test = harness();
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.refresh(httpRequest({}, "GET"), response),
      403,
      "request_forbidden",
    );
    expectNoStore(state);
    expect(test.methods.rotateRefreshCredential).not.toHaveBeenCalled();
  });
});

describe("renewable refresh endpoint", () => {
  it("rotates, signs, and returns only the access token and exact successor cookie", async () => {
    const test = harness();
    const predecessor = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.rotateRefreshCredential.mockImplementation(async (input) => ({
      rotation: rotatedSession(input),
      status: "rotated",
    }));
    const identityRead = vi.spyOn(test.identity, "findDirectoryUser");
    const { response, state } = responseRecorder();

    const body = await test.controller.refresh(cookieRequest(predecessor.credential), response);

    expect(Object.keys(body)).toEqual(["accessToken"]);
    expect(JSON.stringify(body)).not.toContain("rt1.");
    expect(test.renewable.verificationPath(body.accessToken)).toBe("renewable");
    expect(state.statusCode).toBe(200);
    expectNoStore(state);
    const cookie = String(header(state, "set-cookie"));
    expect(cookie).toMatch(
      new RegExp(
        `^${REFRESH_COOKIE_NAME}=rt1\\.k1\\.[A-Za-z0-9_-]+; Max-Age=570; Expires=Tue, 01 Jan 2030 00:10:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax$`,
        "u",
      ),
    );
    expect(cookie).not.toContain("Domain=");
    expect(identityRead).not.toHaveBeenCalled();
  });

  it("returns conflict without mutating the cookie", async () => {
    const test = harness();
    const predecessor = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.rotateRefreshCredential.mockResolvedValue({ status: "refresh_conflict" });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.refresh(cookieRequest(predecessor.credential), response),
      409,
      "auth_refresh_conflict",
    );
    expect(header(state, "set-cookie")).toBeUndefined();
    expectNoStore(state);
  });

  it("emits distinct privacy-safe events for conflict and confirmed reuse", async () => {
    const test = harness();
    const credential = generateRefreshCredential(test.config.hmacKeyring);
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const { response: conflictResponse } = responseRecorder();
    test.methods.rotateRefreshCredential.mockResolvedValueOnce({ status: "refresh_conflict" });

    await expectHttpError(
      test.controller.refresh(cookieRequest(credential.credential), conflictResponse),
      409,
      "auth_refresh_conflict",
    );
    expect(warn).toHaveBeenLastCalledWith({
      event: "renewable_refresh_conflict",
      outcome: "conflict",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(credential.credential);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(staffUserId);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("renewable_refresh_reuse");

    const { response: reuseResponse } = responseRecorder();
    test.methods.rotateRefreshCredential.mockResolvedValueOnce({ status: "confirmed_reuse" });
    await expectHttpError(
      test.controller.refresh(cookieRequest(credential.credential), reuseResponse),
      401,
      "auth_invalid",
    );
    expect(warn).toHaveBeenLastCalledWith({
      event: "renewable_refresh_reuse",
      outcome: "confirmed_reuse",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(credential.credential);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(staffUserId);
    warn.mockRestore();
  });

  it.each(["invalid", "confirmed_reuse"] as const)(
    "returns generic 401 and clears the cookie for %s",
    async (status) => {
      const test = harness();
      const predecessor = generateRefreshCredential(test.config.hmacKeyring);
      test.methods.rotateRefreshCredential.mockResolvedValue({ status });
      const { response, state } = responseRecorder();

      await expectHttpError(
        test.controller.refresh(cookieRequest(predecessor.credential), response),
        401,
        "auth_invalid",
      );
      expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
    },
  );

  it.each([
    ["missing", undefined],
    ["malformed", "not-a-cookie"],
    ["duplicate", `${REFRESH_COOKIE_NAME}=one; ${REFRESH_COOKIE_NAME}=two`],
  ])("rejects a %s cookie without exposing or rotating it", async (_label, cookie) => {
    const test = harness();
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.refresh(httpRequest({ cookie }), response),
      401,
      "auth_invalid",
    );
    expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
    expect(test.methods.rotateRefreshCredential).not.toHaveBeenCalled();
  });

  it("returns 503 without clearing or replacing a recoverable cookie", async () => {
    const test = harness();
    const predecessor = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.rotateRefreshCredential.mockResolvedValue({ status: "dependency_failure" });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.refresh(cookieRequest(predecessor.credential), response),
      503,
      "auth_verification_unavailable",
    );
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("emits a privacy-safe dependency event without credential material", async () => {
    const test = harness();
    const credential = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.rotateRefreshCredential.mockResolvedValue({ status: "dependency_failure" });
    const error = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { response } = responseRecorder();

    await expectHttpError(
      test.controller.refresh(cookieRequest(credential.credential), response),
      503,
      "auth_verification_unavailable",
    );
    expect(error).toHaveBeenCalledWith({
      event: "renewable_auth_dependency_unavailable",
      outcome: "dependency_failure",
      reason: "refresh",
    });
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain(credential.credential);
    expect(logged).not.toContain(staffUserId);
    expect(logged).not.toContain("staff.pub");
    error.mockRestore();
  });
});

describe("renewable current-device logout", () => {
  it("revokes a valid credential through the hash-only boundary and clears it", async () => {
    const test = harness();
    const credential = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.revokeFamilyByRefreshCredential.mockResolvedValue({
      status: "revoked",
      transitioned: true,
      version: 2,
    });
    const { response, state } = responseRecorder();

    await test.controller.logout(cookieRequest(credential.credential), response);

    expect(state.statusCode).toBe(204);
    expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
    expect(test.methods.revokeFamilyByRefreshCredential).toHaveBeenCalledWith({
      reason: "manual_logout",
      tokenHash: credential.tokenHash,
      tokenHashKeyVersion: credential.tokenHashKeyVersion,
    });
  });

  it.each([undefined, "malformed"])(
    "keeps missing or malformed credential logout idempotent",
    async (cookie) => {
      const test = harness();
      const { response, state } = responseRecorder();
      await test.controller.logout(httpRequest({ cookie }), response);

      expect(state.statusCode).toBe(204);
      expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
      expect(test.methods.revokeFamilyByRefreshCredential).not.toHaveBeenCalled();
    },
  );

  it.each(["invalid", "already revoked"] as const)(
    "keeps an %s persisted credential result idempotent",
    async (stateLabel) => {
      const test = harness();
      const credential = generateRefreshCredential(test.config.hmacKeyring);
      test.methods.revokeFamilyByRefreshCredential.mockResolvedValue(
        stateLabel === "invalid"
          ? { status: "invalid" }
          : { status: "revoked", transitioned: false, version: 2 },
      );
      const { response, state } = responseRecorder();

      await test.controller.logout(cookieRequest(credential.credential), response);

      expect(state.statusCode).toBe(204);
      expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
    },
  );

  it("returns 503 without clearing when revocation is unconfirmed", async () => {
    const test = harness();
    const credential = generateRefreshCredential(test.config.hmacKeyring);
    test.methods.revokeFamilyByRefreshCredential.mockResolvedValue({
      status: "dependency_failure",
    });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.logout(cookieRequest(credential.credential), response),
      503,
      "auth_verification_unavailable",
    );
    expect(header(state, "set-cookie")).toBeUndefined();
  });
});

describe("renewable logout-all", () => {
  async function renewableBearer(test: ReturnType<typeof harness>): Promise<string> {
    const issued = test.renewable.issueRenewableAccessToken({
      familyId,
      familyVersion: 1,
      userId: staffUserId,
    });
    if (issued.status !== "issued") throw new Error("renewable_token_not_issued");
    return issued.accessToken;
  }

  it("requires a family-validated renewable bearer, revokes all, and clears the cookie", async () => {
    const test = harness();
    test.methods.revokeAllUserFamilies.mockResolvedValue({ revokedCount: 2, status: "revoked" });
    const token = await renewableBearer(test);
    const { response, state } = responseRecorder();

    await test.controller.logoutAll(httpRequest({ authorization: `Bearer ${token}` }), response);

    expect(test.methods.validateFamilyForAccessToken).toHaveBeenCalledWith({
      expectedVersion: 1,
      familyId,
      userId: staffUserId,
    });
    expect(test.methods.revokeAllUserFamilies).toHaveBeenCalledWith({
      reason: "manual_logout",
      userId: staffUserId,
    });
    expect(state.statusCode).toBe(204);
    expect(header(state, "set-cookie")).toBe(serializeClearedRefreshCookie());
  });

  it("rejects a valid legacy bearer without revocation or cookie mutation", async () => {
    const test = harness();
    const principal = await test.identity.authenticate("staff.pub", "2468");
    if (!principal) throw new Error("test_principal_missing");
    const token = test.jwt.sign(principal);
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.logoutAll(httpRequest({ authorization: `Bearer ${token}` }), response),
      401,
      "auth_invalid",
    );
    expect(test.methods.revokeAllUserFamilies).not.toHaveBeenCalled();
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it.each([undefined, "Basic credentials", "Bearer malformed"])(
    "rejects missing or malformed authorization without mutation",
    async (authorization) => {
      const test = harness();
      const { response, state } = responseRecorder();

      await expectHttpError(
        test.controller.logoutAll(httpRequest({ authorization }), response),
        401,
        "auth_invalid",
      );
      expectNoStore(state);
      expect(test.methods.revokeAllUserFamilies).not.toHaveBeenCalled();
      expect(header(state, "set-cookie")).toBeUndefined();
    },
  );

  it("maps invalid renewable family state to 401", async () => {
    const test = harness();
    const token = await renewableBearer(test);
    test.methods.validateFamilyForAccessToken.mockResolvedValue({ status: "invalid" });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.logoutAll(httpRequest({ authorization: `Bearer ${token}` }), response),
      401,
      "auth_invalid",
    );
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("maps a user invalidated after verification to 401 without clearing", async () => {
    const test = harness();
    const token = await renewableBearer(test);
    test.methods.revokeAllUserFamilies.mockResolvedValue({ status: "user_invalid" });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.logoutAll(httpRequest({ authorization: `Bearer ${token}` }), response),
      401,
      "auth_invalid",
    );
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it.each(["verification", "revocation"] as const)(
    "maps %s dependency failure to 503 without clearing",
    async (failure) => {
      const test = harness();
      const token = await renewableBearer(test);
      if (failure === "verification") {
        test.methods.validateFamilyForAccessToken.mockResolvedValue({
          status: "dependency_failure",
        });
      } else {
        test.methods.revokeAllUserFamilies.mockResolvedValue({ status: "dependency_failure" });
      }
      const { response, state } = responseRecorder();

      await expectHttpError(
        test.controller.logoutAll(httpRequest({ authorization: `Bearer ${token}` }), response),
        503,
        "auth_verification_unavailable",
      );
      expect(header(state, "set-cookie")).toBeUndefined();
    },
  );
});

describe("capability-marked login", () => {
  function allowFamilyCreation(test: ReturnType<typeof harness>): void {
    test.methods.createSessionFamily.mockImplementation(async (input) => ({
      session: createdSession(input),
      status: "created",
    }));
  }

  it("keeps unmarked response, token lifetime, and persistence behavior unchanged", async () => {
    const test = harness();
    const { response, state } = responseRecorder();
    const result = await test.controller.login(
      { pin: "2468", username: "staff.pub" },
      httpRequest({ "x-barrels-session": undefined }),
      response,
    );
    const payload = test.jwt.decode<{ exp: number; iat: number }>(result.accessToken);

    expect(payload.exp - payload.iat).toBe(7_200);
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
    expect(header(state, "set-cookie")).toBeUndefined();
    expect(state.statusCode).toBeUndefined();
  });

  it("creates one family and returns the existing shape with renewable token and exact cookie", async () => {
    const test = harness();
    allowFamilyCreation(test);
    const { response, state } = responseRecorder();

    const result = await test.controller.login(
      { pin: "2468", username: "staff.pub" },
      httpRequest(),
      response,
    );

    expect(Object.keys(result).sort()).toEqual(["accessToken", "principal"]);
    expect(result.principal.userId).toBe(staffUserId);
    expect(test.renewable.verificationPath(result.accessToken)).toBe("renewable");
    expect(test.methods.createSessionFamily).toHaveBeenCalledOnce();
    expect(state.statusCode).toBe(200);
    expectNoStore(state);
    expect(String(header(state, "set-cookie"))).toMatch(
      new RegExp(
        `^${REFRESH_COOKIE_NAME}=rt1\\.k1\\.[A-Za-z0-9_-]+; Max-Age=600; Expires=Tue, 01 Jan 2030 00:10:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax$`,
        "u",
      ),
    );
  });

  it("allows a cohort member through the pilot gate", async () => {
    const test = harness("pilot");
    allowFamilyCreation(test);
    const { response, state } = responseRecorder();

    const result = await test.controller.login(
      { pin: "2468", username: "staff.pub" },
      httpRequest(),
      response,
    );

    expect(test.renewable.verificationPath(result.accessToken)).toBe("renewable");
    expect(test.methods.createSessionFamily).toHaveBeenCalledOnce();
    expect(state.statusCode).toBe(200);
    expect(header(state, "set-cookie")).toBeDefined();
  });

  it("keeps enabled mode global even when a pilot allowlist value is irrelevant", async () => {
    const test = harness("enabled", "not parsed outside pilot");
    allowFamilyCreation(test);
    const { response } = responseRecorder();

    await expect(
      test.controller.login({ pin: "2468", username: "staff.pub" }, httpRequest(), response),
    ).resolves.toMatchObject({ principal: { userId: staffUserId } });
    expect(test.methods.createSessionFamily).toHaveBeenCalledOnce();
  });

  it("rejects an authenticated non-cohort pilot login before audit, family, token, or cookie", async () => {
    const nonMatchingPilotId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
    const test = harness("pilot", nonMatchingPilotId);
    const audit = vi.spyOn(test.audit, "record");
    const issue = vi.spyOn(test.renewable, "issueRenewableAccessToken");
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.login({ pin: "2468", username: "staff.pub" }, httpRequest(), response),
      404,
      "renewable_sessions_unavailable",
    );
    expect(audit).not.toHaveBeenCalled();
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("authenticates credentials before applying the pilot cohort result", async () => {
    const test = harness("pilot", "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103");
    const { response } = responseRecorder();

    await expectHttpError(
      test.controller.login({ pin: "0000", username: "staff.pub" }, httpRequest(), response),
      401,
      "auth_invalid",
    );
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
  });

  it("keeps unmarked login legacy for a non-cohort user in pilot mode", async () => {
    const test = harness("pilot", "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103");
    const { response, state } = responseRecorder();

    const result = await test.controller.login(
      { pin: "2468", username: "staff.pub" },
      httpRequest({ "x-barrels-session": undefined }),
      response,
    );

    expect(test.renewable.verificationPath(result.accessToken)).toBe("legacy");
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it.each([
    ["session limit", "session_limit_reached", 409, "auth_session_limit_reached"],
    ["dependency", "dependency_failure", 503, "auth_verification_unavailable"],
  ] as const)("maps %s without cookie or legacy fallback", async (_label, status, code, error) => {
    const test = harness();
    test.methods.createSessionFamily.mockResolvedValue({ status });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.login({ pin: "2468", username: "staff.pub" }, httpRequest(), response),
      code,
      error,
    );
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("does not create a family or cookie for invalid credentials", async () => {
    const test = harness();
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.login({ pin: "0000", username: "staff.pub" }, httpRequest(), response),
      401,
      "auth_invalid",
    );
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("compensates a newly created family when access-token issuance fails", async () => {
    const test = harness();
    allowFamilyCreation(test);
    test.methods.revokeFamily.mockResolvedValue({
      status: "revoked",
      transitioned: true,
      version: 2,
    });
    vi.spyOn(test.renewable, "issueRenewableAccessToken").mockImplementationOnce(() => {
      throw new Error("test-only issuance failure");
    });
    const { response, state } = responseRecorder();

    await expectHttpError(
      test.controller.login({ pin: "2468", username: "staff.pub" }, httpRequest(), response),
      503,
      "auth_verification_unavailable",
    );
    const createdInput = test.methods.createSessionFamily.mock.calls[0]?.[0];
    expect(test.methods.revokeFamily).toHaveBeenCalledWith({
      familyId: createdInput?.familyId,
      reason: "security_reset",
    });
    expect(header(state, "set-cookie")).toBeUndefined();
  });

  it("never turns a disabled marked login into legacy success", async () => {
    const test = harness("disabled");
    const { response, state } = responseRecorder();
    let result: LoginResult | undefined;
    try {
      result = await test.controller.login(
        { pin: "2468", username: "staff.pub" },
        httpRequest(),
        response,
      );
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(404);
    }
    expect(result).toBeUndefined();
    expect(header(state, "set-cookie")).toBeUndefined();
    expect(test.methods.createSessionFamily).not.toHaveBeenCalled();
  });
});
