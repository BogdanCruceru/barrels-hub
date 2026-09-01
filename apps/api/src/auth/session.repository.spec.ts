import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseService } from "../database/database.service";
import {
  type CreateSessionFamilyInput,
  InvalidSessionRepositoryInputError,
  SessionRepository,
} from "./session.repository";

const dataDir = mkdtempSync(join(tmpdir(), "barrels-session-repository-"));
const database = new DatabaseService(
  new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dataDir }),
);
const repository = new SessionRepository(database);

interface FamilyDatabaseRow {
  absolute_expires_at: Date | string;
  idle_expires_at: Date | string;
  revocation_reason: string | null;
  revoked_at: Date | string | null;
  version: number;
}

interface TokenDatabaseRow {
  expires_at: Date | string;
  generation: number;
  token_hash: Buffer | Uint8Array;
  token_hash_key_version: number;
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

async function insertUser(active = true): Promise<string> {
  const userId = randomUUID();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, active,
        roles, location_ids, created_at, updated_at)
     VALUES ($1, 'Session Repository Test', $2, 'test-only-hash', $3,
             '["STAFF"]'::jsonb, '[]'::jsonb, now(), now())`,
    [userId, `session.repository.${userId}`, active],
  );
  return userId;
}

function createInput(
  userId: string,
  overrides: Partial<CreateSessionFamilyInput> = {},
): CreateSessionFamilyInput {
  return {
    absoluteTtlSeconds: 300,
    familyId: randomUUID(),
    idleTtlSeconds: 120,
    maxActiveFamilies: 10,
    tokenHash: randomBytes(32),
    tokenHashKeyVersion: 1,
    tokenId: randomUUID(),
    userId,
    ...overrides,
  };
}

async function insertFamily(
  userId: string,
  options: {
    absoluteOffsetSeconds?: number;
    createdOffsetSeconds?: number;
    idleOffsetSeconds?: number;
    reason?: string;
    revoked?: boolean;
    version?: number;
  } = {},
): Promise<string> {
  const familyId = randomUUID();
  const createdOffset = options.createdOffsetSeconds ?? -60;
  const idleOffset = options.idleOffsetSeconds ?? 3_600;
  const absoluteOffset = options.absoluteOffsetSeconds ?? 7_200;
  await database.query(
    `INSERT INTO auth_session_families
       (id, user_id, created_at, last_used_at, idle_expires_at,
        absolute_expires_at, revoked_at, revocation_reason, version)
     VALUES (
       $1, $2,
       clock_timestamp() + ($3 * interval '1 second'),
       clock_timestamp() + ($3 * interval '1 second'),
       clock_timestamp() + ($4 * interval '1 second'),
       clock_timestamp() + ($5 * interval '1 second'),
       CASE WHEN $6 THEN clock_timestamp() ELSE NULL END,
       CASE WHEN $6 THEN $7 ELSE NULL END,
       $8
     )`,
    [
      familyId,
      userId,
      createdOffset,
      idleOffset,
      absoluteOffset,
      options.revoked ?? false,
      options.reason ?? "admin_revoked",
      options.version ?? 1,
    ],
  );
  return familyId;
}

async function countFamilies(familyId: string): Promise<number> {
  const result = await database.query<{ count: string | number }>(
    "SELECT count(*) AS count FROM auth_session_families WHERE id = $1",
    [familyId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

beforeAll(async () => {
  await database.onModuleInit();
}, 60_000);

afterAll(async () => {
  await database.onApplicationShutdown();
  rmSync(dataDir, { force: true, recursive: true });
});

describe("SessionRepository family creation", () => {
  it("atomically creates one family and generation-1 binary token using database time", async () => {
    const userId = await insertUser();
    const tokenHash = randomBytes(32);
    const input = createInput(userId, {
      absoluteTtlSeconds: 240,
      idleTtlSeconds: 90,
      tokenHash,
      tokenHashKeyVersion: 7,
    });
    const before = Date.now();

    const result = await repository.createSessionFamily(input);
    const after = Date.now();

    expect(result).toMatchObject({
      session: {
        familyId: input.familyId,
        tokenHashKeyVersion: 7,
        tokenId: input.tokenId,
        userId,
        version: 1,
      },
      status: "created",
    });
    if (result.status !== "created") throw new Error("Session family was not created.");
    expect(Date.parse(result.session.createdAt)).toBeGreaterThanOrEqual(before - 1_000);
    expect(Date.parse(result.session.createdAt)).toBeLessThanOrEqual(after + 1_000);
    expect(Date.parse(result.session.idleExpiresAt) - Date.parse(result.session.createdAt)).toBe(
      90_000,
    );
    expect(
      Date.parse(result.session.absoluteExpiresAt) - Date.parse(result.session.createdAt),
    ).toBe(240_000);
    expect(result.session.tokenCreatedAt).toBe(result.session.createdAt);
    expect(result.session.tokenExpiresAt).toBe(result.session.idleExpiresAt);

    const family = await database.query<FamilyDatabaseRow>(
      `SELECT idle_expires_at, absolute_expires_at, revoked_at,
              revocation_reason, version
       FROM auth_session_families WHERE id = $1`,
      [input.familyId],
    );
    expect(family.rows[0]).toMatchObject({
      revocation_reason: null,
      revoked_at: null,
      version: 1,
    });
    const token = await database.query<TokenDatabaseRow>(
      `SELECT token_hash, token_hash_key_version, generation, expires_at
       FROM auth_refresh_tokens WHERE id = $1`,
      [input.tokenId],
    );
    expect(Buffer.from(token.rows[0]?.token_hash ?? [])).toEqual(tokenHash);
    expect(token.rows[0]).toMatchObject({ generation: 1, token_hash_key_version: 7 });
    expect(iso(token.rows[0]?.expires_at ?? new Date(0))).toBe(result.session.idleExpiresAt);
  });

  it("uses the absolute expiry when it is shorter than the requested idle lifetime", async () => {
    const userId = await insertUser();
    const result = await repository.createSessionFamily(
      createInput(userId, { absoluteTtlSeconds: 60, idleTtlSeconds: 60 }),
    );

    expect(result.status).toBe("created");
    if (result.status !== "created") throw new Error("Session family was not created.");
    expect(result.session.idleExpiresAt).toBe(result.session.absoluteExpiresAt);
    expect(result.session.tokenExpiresAt).toBe(result.session.idleExpiresAt);
  });

  it("rejects missing and inactive users with one generic result and no writes", async () => {
    const inactiveUserId = await insertUser(false);
    const inactiveInput = createInput(inactiveUserId);
    const missingInput = createInput(randomUUID());

    await expect(repository.createSessionFamily(inactiveInput)).resolves.toEqual({
      status: "user_invalid",
    });
    await expect(repository.createSessionFamily(missingInput)).resolves.toEqual({
      status: "user_invalid",
    });
    expect(await countFamilies(inactiveInput.familyId)).toBe(0);
    expect(await countFamilies(missingInput.familyId)).toBe(0);
  });

  it("enforces the active-family maximum while excluding expired and revoked families", async () => {
    const userId = await insertUser();
    for (let index = 0; index < 9; index += 1) await insertFamily(userId);
    await insertFamily(userId, {
      absoluteOffsetSeconds: 7_200,
      createdOffsetSeconds: -7_200,
      idleOffsetSeconds: -60,
    });
    await insertFamily(userId, { revoked: true });
    const admitted = createInput(userId);
    const rejected = createInput(userId);

    await expect(repository.createSessionFamily(admitted)).resolves.toMatchObject({
      status: "created",
    });
    await expect(repository.createSessionFamily(rejected)).resolves.toEqual({
      status: "session_limit_reached",
    });
    expect(await countFamilies(rejected.familyId)).toBe(0);
  });

  it("rolls back the family when the token insert fails", async () => {
    const firstUserId = await insertUser();
    const duplicateHash = randomBytes(32);
    const first = createInput(firstUserId, { tokenHash: duplicateHash });
    await expect(repository.createSessionFamily(first)).resolves.toMatchObject({
      status: "created",
    });
    const secondUserId = await insertUser();
    const second = createInput(secondUserId, { tokenHash: duplicateHash });

    await expect(repository.createSessionFamily(second)).resolves.toEqual({
      status: "dependency_failure",
    });
    expect(await countFamilies(second.familyId)).toBe(0);
  });

  it.each([
    "authorization",
    "authorizationHeader",
    "cookie",
    "credential",
    "hmacKey",
    "hmacKeyMaterial",
    "pepper",
    "rawCredential",
    "rawToken",
    "refreshCredential",
    "token",
  ])("rejects unexpected credential field %s before any database access", async (field) => {
    const userId = await insertUser();
    const input = { ...createInput(userId), [field]: "TEST_ONLY_RAW_CREDENTIAL" };

    await expect(
      repository.createSessionFamily(input as unknown as CreateSessionFamilyInput),
    ).rejects.toBeInstanceOf(InvalidSessionRepositoryInputError);
    expect(await countFamilies(input.familyId)).toBe(0);
  });
});

describe("SessionRepository family validation", () => {
  it("validates only the matching active user, family, version, and lifetime", async () => {
    const userId = await insertUser();
    const otherUserId = await insertUser();
    const familyId = await insertFamily(userId, { version: 3 });

    await expect(
      repository.validateFamilyForAccessToken({ expectedVersion: 3, familyId, userId }),
    ).resolves.toEqual({ status: "valid" });
    await expect(
      repository.validateFamilyForAccessToken({
        expectedVersion: 3,
        familyId,
        userId: otherUserId,
      }),
    ).resolves.toEqual({ status: "invalid" });
    await expect(
      repository.validateFamilyForAccessToken({ expectedVersion: 2, familyId, userId }),
    ).resolves.toEqual({ status: "invalid" });
  });

  it("rejects revoked, idle-expired, absolute-expired, and inactive-user families", async () => {
    const activeUserId = await insertUser();
    const inactiveUserId = await insertUser(false);
    const revoked = await insertFamily(activeUserId, { revoked: true });
    const idleExpired = await insertFamily(activeUserId, {
      absoluteOffsetSeconds: 7_200,
      createdOffsetSeconds: -7_200,
      idleOffsetSeconds: -60,
    });
    const absoluteExpired = await insertFamily(activeUserId, {
      absoluteOffsetSeconds: -60,
      createdOffsetSeconds: -7_200,
      idleOffsetSeconds: -120,
    });
    const inactive = await insertFamily(inactiveUserId);

    const invalidFamilies: Array<readonly [string, string]> = [
      [revoked, activeUserId],
      [idleExpired, activeUserId],
      [absoluteExpired, activeUserId],
      [inactive, inactiveUserId],
    ];
    for (const [familyId, userId] of invalidFamilies) {
      await expect(
        repository.validateFamilyForAccessToken({ expectedVersion: 1, familyId, userId }),
      ).resolves.toEqual({ status: "invalid" });
    }
  });
});

describe("SessionRepository family revocation", () => {
  it("increments once and preserves the first timestamp and reason on repeated revocation", async () => {
    const userId = await insertUser();
    const familyId = await insertFamily(userId, { version: 4 });

    await expect(repository.revokeFamily({ familyId, reason: "manual_logout" })).resolves.toEqual({
      status: "revoked",
      transitioned: true,
      version: 5,
    });
    const first = await database.query<FamilyDatabaseRow>(
      `SELECT idle_expires_at, absolute_expires_at, revoked_at,
              revocation_reason, version
       FROM auth_session_families WHERE id = $1`,
      [familyId],
    );
    await expect(repository.revokeFamily({ familyId, reason: "admin_revoked" })).resolves.toEqual({
      status: "revoked",
      transitioned: false,
      version: 5,
    });
    const repeated = await database.query<FamilyDatabaseRow>(
      `SELECT idle_expires_at, absolute_expires_at, revoked_at,
              revocation_reason, version
       FROM auth_session_families WHERE id = $1`,
      [familyId],
    );

    expect(first.rows[0]?.revocation_reason).toBe("manual_logout");
    expect(first.rows[0]?.revoked_at).not.toBeNull();
    expect(repeated.rows[0]?.revocation_reason).toBe("manual_logout");
    expect(iso(repeated.rows[0]?.revoked_at ?? new Date(0))).toBe(
      iso(first.rows[0]?.revoked_at ?? new Date(1)),
    );
    expect(repeated.rows[0]?.version).toBe(5);
  });

  it("revokes every unrevoked family once and leaves prior revocations unchanged", async () => {
    const userId = await insertUser();
    const firstId = await insertFamily(userId, { version: 1 });
    const secondId = await insertFamily(userId, { version: 3 });
    const alreadyRevokedId = await insertFamily(userId, {
      reason: "admin_revoked",
      revoked: true,
      version: 7,
    });

    await expect(
      repository.revokeAllUserFamilies({ reason: "security_reset", userId }),
    ).resolves.toEqual({ revokedCount: 2, status: "revoked" });
    await expect(
      repository.revokeAllUserFamilies({ reason: "pin_reset", userId }),
    ).resolves.toEqual({ revokedCount: 0, status: "revoked" });

    const rows = await database.query<FamilyDatabaseRow & { id: string }>(
      `SELECT id, idle_expires_at, absolute_expires_at, revoked_at,
              revocation_reason, version
       FROM auth_session_families
       WHERE id = ANY($1::uuid[])
       ORDER BY id`,
      [[firstId, secondId, alreadyRevokedId]],
    );
    const byId = new Map(rows.rows.map((row) => [row.id, row]));
    expect(byId.get(firstId)).toMatchObject({
      revocation_reason: "security_reset",
      version: 2,
    });
    expect(byId.get(secondId)).toMatchObject({
      revocation_reason: "security_reset",
      version: 4,
    });
    expect(byId.get(alreadyRevokedId)).toMatchObject({
      revocation_reason: "admin_revoked",
      version: 7,
    });
  });

  it("supports a future user update and revoke-all in one transaction", async () => {
    const userId = await insertUser();
    const familyId = await insertFamily(userId);

    await database.transaction(async (transaction) => {
      await transaction.query("UPDATE users SET active = false WHERE id = $1", [userId]);
      await expect(
        repository.revokeAllUserFamiliesInTransaction(transaction, {
          reason: "user_deactivated",
          userId,
        }),
      ).resolves.toEqual({ revokedCount: 1, status: "revoked" });
    });

    await expect(
      repository.validateFamilyForAccessToken({ expectedVersion: 1, familyId, userId }),
    ).resolves.toEqual({ status: "invalid" });
    const family = await database.query<FamilyDatabaseRow>(
      `SELECT idle_expires_at, absolute_expires_at, revoked_at,
              revocation_reason, version
       FROM auth_session_families WHERE id = $1`,
      [familyId],
    );
    expect(family.rows[0]).toMatchObject({
      revocation_reason: "user_deactivated",
      version: 2,
    });
  });
});

describe("SessionRepository dependency classification", () => {
  it("returns dependency_failure when persistent storage is unavailable", async () => {
    const unavailable = new SessionRepository(
      new DatabaseService(new ConfigService({ DATA_STORE: "memory" })),
    );
    const userId = randomUUID();

    await expect(unavailable.createSessionFamily(createInput(userId))).resolves.toEqual({
      status: "dependency_failure",
    });
    await expect(
      unavailable.validateFamilyForAccessToken({
        expectedVersion: 1,
        familyId: randomUUID(),
        userId,
      }),
    ).resolves.toEqual({ status: "dependency_failure" });
    await expect(
      unavailable.revokeFamily({ familyId: randomUUID(), reason: "admin_revoked" }),
    ).resolves.toEqual({ status: "dependency_failure" });
  });
});
