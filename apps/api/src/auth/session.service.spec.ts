import { randomBytes, randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import {
  generateRefreshCredential,
  parseAndHashPresentedRefreshCredential,
} from "./refresh-credential";
import { SessionConfig } from "./session.config";
import {
  type CreateSessionFamilyInput,
  type RotateRefreshCredentialInput,
  SessionRepository,
} from "./session.repository";
import { SessionService } from "./session.service";

const secretMarker = "TEST_ONLY_SESSION_SERVICE_SECRET_MARKER_1234567890";
const encodedSecretMarker = Buffer.from(secretMarker).toString("base64url");

function sessionConfig(overrides: Record<string, string> = {}): SessionConfig {
  return new SessionConfig(
    new ConfigService({
      AUTH_REFRESH_ABSOLUTE_TTL_SECONDS: "300",
      AUTH_REFRESH_GRACE_SECONDS: "30",
      AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION: "1",
      AUTH_REFRESH_HMAC_KEYS_JSON: JSON.stringify({ 1: encodedSecretMarker }),
      AUTH_REFRESH_IDLE_TTL_SECONDS: "120",
      AUTH_SESSION_MAX_ACTIVE_FAMILIES: "10",
      ...overrides,
    }),
  );
}

function createdSession(input: CreateSessionFamilyInput) {
  return {
    absoluteExpiresAt: "2030-01-01T00:05:00.000Z",
    createdAt: "2030-01-01T00:00:00.000Z",
    familyId: input.familyId,
    idleExpiresAt: "2030-01-01T00:02:00.000Z",
    lastUsedAt: "2030-01-01T00:00:00.000Z",
    tokenCreatedAt: "2030-01-01T00:00:00.000Z",
    tokenExpiresAt: "2030-01-01T00:02:00.000Z",
    tokenHashKeyVersion: input.tokenHashKeyVersion,
    tokenId: input.tokenId,
    userId: input.userId,
    version: 1,
  };
}

function rotatedSession(input: RotateRefreshCredentialInput) {
  return {
    absoluteExpiresAt: "2030-01-01T00:05:00.000Z",
    familyId: randomUUID(),
    generation: 2,
    idleExpiresAt: "2030-01-01T00:02:00.000Z",
    lastUsedAt: "2030-01-01T00:00:30.000Z",
    successorTokenCreatedAt: "2030-01-01T00:00:30.000Z",
    successorTokenExpiresAt: "2030-01-01T00:02:00.000Z",
    successorTokenHashKeyVersion: input.successorTokenHashKeyVersion,
    successorTokenId: input.successorTokenId,
    userId: randomUUID(),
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
    revokeFamilyByRefreshCredential: vi.fn<SessionRepository["revokeFamilyByRefreshCredential"]>(
      async () => ({ status: "invalid" }),
    ),
    revokeFamily: vi.fn<SessionRepository["revokeFamily"]>(async () => ({
      status: "not_found",
    })),
    rotateRefreshCredential: vi.fn<SessionRepository["rotateRefreshCredential"]>(async () => ({
      status: "invalid",
    })),
    validateFamilyForAccessToken: vi.fn<SessionRepository["validateFamilyForAccessToken"]>(
      async () => ({ status: "invalid" }),
    ),
  };
  return {
    methods,
    repository: methods as unknown as SessionRepository,
  };
}

describe("SessionService creation", () => {
  it("returns one raw credential only after repository creation succeeds", async () => {
    const { methods, repository } = repositoryDouble();
    methods.createSessionFamily.mockImplementation(async (input) => ({
      session: createdSession(input),
      status: "created",
    }));
    const config = sessionConfig();
    const service = new SessionService(config, repository);

    const result = await service.createSessionFamily(randomUUID());

    expect(result.status).toBe("created");
    if (result.status !== "created") throw new Error("Session was not created.");
    const repositoryInput = methods.createSessionFamily.mock.calls[0]?.[0];
    expect(repositoryInput).toBeDefined();
    expect(Object.keys(repositoryInput ?? {}).sort()).toEqual([
      "absoluteTtlSeconds",
      "familyId",
      "idleTtlSeconds",
      "maxActiveFamilies",
      "tokenHash",
      "tokenHashKeyVersion",
      "tokenId",
      "userId",
    ]);
    expect(JSON.stringify(repositoryInput)).not.toContain(result.refreshCredential);
    expect(Buffer.isBuffer(repositoryInput?.tokenHash)).toBe(true);
    expect(repositoryInput?.tokenHash).toHaveLength(32);
    expect(JSON.stringify(result).match(/rt1\./gu)).toHaveLength(1);
    expect(
      parseAndHashPresentedRefreshCredential(result.refreshCredential, config.hmacKeyring)
        .tokenHash,
    ).toEqual(repositoryInput?.tokenHash);
  });

  it.each(["user_invalid", "session_limit_reached", "dependency_failure"] as const)(
    "does not release a generated credential after %s",
    async (status) => {
      const { methods, repository } = repositoryDouble();
      methods.createSessionFamily.mockResolvedValue({ status });
      const result = await new SessionService(sessionConfig(), repository).createSessionFamily(
        randomUUID(),
      );

      expect(result).toEqual({ status });
      expect(JSON.stringify(result)).not.toContain("rt1.");
    },
  );
});

describe("SessionService rotation", () => {
  it("hashes the predecessor and returns the raw successor only after rotation succeeds", async () => {
    const config = sessionConfig();
    const predecessor = generateRefreshCredential(config.hmacKeyring);
    const { methods, repository } = repositoryDouble();
    methods.rotateRefreshCredential.mockImplementation(async (input) => ({
      rotation: rotatedSession(input),
      status: "rotated",
    }));
    const service = new SessionService(config, repository);

    const result = await service.rotateRefreshCredential(predecessor.credential);

    expect(result.status).toBe("rotated");
    if (result.status !== "rotated") throw new Error("Credential was not rotated.");
    const repositoryInput = methods.rotateRefreshCredential.mock.calls[0]?.[0];
    expect(Object.keys(repositoryInput ?? {}).sort()).toEqual([
      "graceSeconds",
      "idleTtlSeconds",
      "presentedTokenHash",
      "presentedTokenHashKeyVersion",
      "successorTokenHash",
      "successorTokenHashKeyVersion",
      "successorTokenId",
    ]);
    expect(repositoryInput?.presentedTokenHash).toEqual(predecessor.tokenHash);
    expect(JSON.stringify(repositoryInput)).not.toContain(predecessor.credential);
    expect(result.refreshCredential).not.toBe(predecessor.credential);
    expect(
      parseAndHashPresentedRefreshCredential(result.refreshCredential, config.hmacKeyring)
        .tokenHash,
    ).toEqual(repositoryInput?.successorTokenHash);
    expect(JSON.stringify(result).match(/rt1\./gu)).toHaveLength(1);
  });

  it.each(["refresh_conflict", "confirmed_reuse", "invalid", "dependency_failure"] as const)(
    "does not release the successor credential after %s",
    async (status) => {
      const config = sessionConfig();
      const predecessor = generateRefreshCredential(config.hmacKeyring);
      const { methods, repository } = repositoryDouble();
      methods.rotateRefreshCredential.mockResolvedValue({ status });

      const result = await new SessionService(config, repository).rotateRefreshCredential(
        predecessor.credential,
      );

      expect(result).toEqual({ status });
      expect(JSON.stringify(result)).not.toContain("rt1.");
    },
  );

  it("maps malformed and unknown-key credentials to the same generic invalid result", async () => {
    const { methods, repository } = repositoryDouble();
    const service = new SessionService(sessionConfig(), repository);
    const unknownKeyCredential = `rt1.k2.${randomBytes(32).toString("base64url")}`;

    await expect(service.rotateRefreshCredential("malformed")).resolves.toEqual({
      status: "invalid",
    });
    await expect(service.rotateRefreshCredential(unknownKeyCredential)).resolves.toEqual({
      status: "invalid",
    });
    expect(methods.rotateRefreshCredential).not.toHaveBeenCalled();
  });

  it("keeps invalid configuration separate as a dependency failure", async () => {
    const { methods, repository } = repositoryDouble();
    const invalidConfig = sessionConfig({ AUTH_REFRESH_HMAC_KEYS_JSON: "invalid-json" });
    const service = new SessionService(invalidConfig, repository);

    await expect(service.createSessionFamily(randomUUID())).resolves.toEqual({
      status: "dependency_failure",
    });
    await expect(service.rotateRefreshCredential("malformed")).resolves.toEqual({
      status: "dependency_failure",
    });
    expect(methods.createSessionFamily).not.toHaveBeenCalled();
    expect(methods.rotateRefreshCredential).not.toHaveBeenCalled();
  });
});

describe("SessionService internal boundaries", () => {
  it("keeps the raw logout credential above the repository hash boundary", async () => {
    const config = sessionConfig();
    const credential = generateRefreshCredential(config.hmacKeyring);
    const { methods, repository } = repositoryDouble();
    methods.revokeFamilyByRefreshCredential.mockResolvedValue({
      status: "revoked",
      transitioned: true,
      version: 2,
    });
    const service = new SessionService(config, repository);

    await expect(service.logoutCurrentSession(credential.credential)).resolves.toEqual({
      status: "revoked",
      transitioned: true,
      version: 2,
    });
    const repositoryInput = methods.revokeFamilyByRefreshCredential.mock.calls[0]?.[0];
    expect(repositoryInput).toEqual({
      reason: "manual_logout",
      tokenHash: credential.tokenHash,
      tokenHashKeyVersion: credential.tokenHashKeyVersion,
    });
    expect(JSON.stringify(repositoryInput)).not.toContain(credential.credential);
  });

  it("maps malformed logout credentials without reaching persistence", async () => {
    const { methods, repository } = repositoryDouble();
    const service = new SessionService(sessionConfig(), repository);

    await expect(service.logoutCurrentSession("malformed")).resolves.toEqual({
      status: "invalid",
    });
    expect(methods.revokeFamilyByRefreshCredential).not.toHaveBeenCalled();
  });

  it("delegates revocation and validation without HTTP exceptions", async () => {
    const { methods, repository } = repositoryDouble();
    methods.revokeFamily.mockResolvedValue({ status: "revoked", transitioned: true, version: 2 });
    methods.revokeAllUserFamilies.mockResolvedValue({ revokedCount: 3, status: "revoked" });
    methods.validateFamilyForAccessToken.mockResolvedValue({ status: "valid" });
    const service = new SessionService(sessionConfig(), repository);
    const familyId = randomUUID();
    const userId = randomUUID();

    await expect(service.revokeFamily(familyId, "manual_logout")).resolves.toEqual({
      status: "revoked",
      transitioned: true,
      version: 2,
    });
    await expect(service.revokeAllUserFamilies(userId, "security_reset")).resolves.toEqual({
      revokedCount: 3,
      status: "revoked",
    });
    await expect(service.validateFamilyForAccessToken(userId, familyId, 2)).resolves.toEqual({
      status: "valid",
    });
  });

  it("keeps key material out of inspection and dependency results", async () => {
    const { methods, repository } = repositoryDouble();
    methods.createSessionFamily.mockRejectedValue(new Error("repository_unavailable"));
    const service = new SessionService(sessionConfig(), repository);

    expect(inspect(service)).not.toContain(encodedSecretMarker);
    expect(inspect(service)).not.toContain(secretMarker);
    expect(JSON.stringify(service)).not.toContain(encodedSecretMarker);
    expect(JSON.stringify(service)).not.toContain(secretMarker);
    await expect(service.createSessionFamily(randomUUID())).resolves.toEqual({
      status: "dependency_failure",
    });
  });
});
