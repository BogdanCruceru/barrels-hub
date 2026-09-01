import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { MAX_REFRESH_HMAC_KEY_VERSION } from "./session.config";

export const SESSION_REPOSITORY_INPUT_INVALID = "session_repository_input_invalid";

export class InvalidSessionRepositoryInputError extends Error {
  readonly code = SESSION_REPOSITORY_INPUT_INVALID;

  constructor() {
    super(SESSION_REPOSITORY_INPUT_INVALID);
    this.name = "InvalidSessionRepositoryInputError";
  }
}

export const sessionRevocationReasons = [
  "user_deactivated",
  "pin_reset",
  "role_changed",
  "location_changed",
  "manual_logout",
  "admin_revoked",
  "refresh_reuse",
  "security_reset",
] as const;

export type SessionRevocationReason = (typeof sessionRevocationReasons)[number];

export interface CreateSessionFamilyInput {
  absoluteTtlSeconds: number;
  familyId: string;
  idleTtlSeconds: number;
  maxActiveFamilies: number;
  tokenHash: Buffer;
  tokenHashKeyVersion: number;
  tokenId: string;
  userId: string;
}

export interface CreatedSessionFamily {
  absoluteExpiresAt: string;
  createdAt: string;
  familyId: string;
  idleExpiresAt: string;
  lastUsedAt: string;
  tokenCreatedAt: string;
  tokenExpiresAt: string;
  tokenHashKeyVersion: number;
  tokenId: string;
  userId: string;
  version: number;
}

export type CreateSessionFamilyResult =
  | { session: CreatedSessionFamily; status: "created" }
  | { status: "user_invalid" }
  | { status: "session_limit_reached" }
  | { status: "dependency_failure" };

export interface ValidateSessionFamilyInput {
  expectedVersion: number;
  familyId: string;
  userId: string;
}

export type ValidateSessionFamilyResult =
  | { status: "valid" }
  | { status: "invalid" }
  | { status: "dependency_failure" };

export interface RevokeSessionFamilyInput {
  familyId: string;
  reason: SessionRevocationReason;
}

export type RevokeSessionFamilyResult =
  | { status: "revoked"; transitioned: boolean; version: number }
  | { status: "not_found" }
  | { status: "dependency_failure" };

export interface RevokeAllUserFamiliesInput {
  reason: SessionRevocationReason;
  userId: string;
}

export type RevokeAllUserFamiliesTransactionResult =
  | { revokedCount: number; status: "revoked" }
  | { status: "user_invalid" };

export type RevokeAllUserFamiliesResult =
  | RevokeAllUserFamiliesTransactionResult
  | { status: "dependency_failure" };

interface UserRow extends QueryResultRow {
  active: boolean;
  id: string;
}

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface TimestampRow extends QueryResultRow {
  value: Date | string;
}

interface FamilyRow extends QueryResultRow {
  absolute_expires_at: Date | string;
  created_at: Date | string;
  id: string;
  idle_expires_at: Date | string;
  last_used_at: Date | string;
  revoked_at: Date | string | null;
  version: number;
}

interface TokenRow extends QueryResultRow {
  created_at: Date | string;
  expires_at: Date | string;
  id: string;
}

interface VersionRow extends QueryResultRow {
  version: number;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const createInputFields = [
  "absoluteTtlSeconds",
  "familyId",
  "idleTtlSeconds",
  "maxActiveFamilies",
  "tokenHash",
  "tokenHashKeyVersion",
  "tokenId",
  "userId",
] as const;
const validateInputFields = ["expectedVersion", "familyId", "userId"] as const;
const revokeFamilyInputFields = ["familyId", "reason"] as const;
const revokeAllInputFields = ["reason", "userId"] as const;

function invalidInput(): never {
  throw new InvalidSessionRepositoryInputError();
}

function assertUuid(value: string): void {
  if (!uuidPattern.test(value)) invalidInput();
}

function assertPositiveInteger(value: number, maximum = Number.MAX_SAFE_INTEGER): void {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) invalidInput();
}

function assertRevocationReason(value: string): asserts value is SessionRevocationReason {
  if (!(sessionRevocationReasons as readonly string[]).includes(value)) invalidInput();
}

function assertOnlyFields(input: object, allowedFields: readonly string[]): void {
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) invalidInput();

  const allowed = new Set(allowedFields);
  if (Reflect.ownKeys(input).some((field) => typeof field !== "string" || !allowed.has(field))) {
    invalidInput();
  }
}

function assertCreateInput(input: CreateSessionFamilyInput): void {
  assertOnlyFields(input, createInputFields);
  assertUuid(input.familyId);
  assertUuid(input.tokenId);
  assertUuid(input.userId);
  assertPositiveInteger(input.absoluteTtlSeconds);
  assertPositiveInteger(input.idleTtlSeconds);
  assertPositiveInteger(input.maxActiveFamilies);
  assertPositiveInteger(input.tokenHashKeyVersion, MAX_REFRESH_HMAC_KEY_VERSION);
  if (!Buffer.isBuffer(input.tokenHash) || input.tokenHash.length !== 32) invalidInput();
  if (input.idleTtlSeconds > input.absoluteTtlSeconds) invalidInput();
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function repositoryInvariant(): never {
  throw new Error("session_repository_invariant");
}

@Injectable()
export class SessionRepository {
  constructor(private readonly database: DatabaseService) {}

  async createSessionFamily(input: CreateSessionFamilyInput): Promise<CreateSessionFamilyResult> {
    assertCreateInput(input);
    const tokenHash = Buffer.from(input.tokenHash);

    try {
      return await this.database.transaction(async (transaction) => {
        const userResult = await transaction.query<UserRow>(
          "SELECT id, active FROM users WHERE id = $1 FOR UPDATE",
          [input.userId],
        );
        const user = userResult.rows[0];
        if (!user?.active) return { status: "user_invalid" };

        const clockResult = await transaction.query<TimestampRow>(
          "SELECT clock_timestamp() AS value",
        );
        const databaseNow = clockResult.rows[0]?.value;
        if (!databaseNow) return repositoryInvariant();

        const activeResult = await transaction.query<CountRow>(
          `SELECT count(*) AS count
           FROM auth_session_families
           WHERE user_id = $1
             AND revoked_at IS NULL
             AND idle_expires_at > $2
             AND absolute_expires_at > $2`,
          [input.userId, databaseNow],
        );
        if (Number(activeResult.rows[0]?.count ?? 0) >= input.maxActiveFamilies) {
          return { status: "session_limit_reached" };
        }

        const familyResult = await transaction.query<FamilyRow>(
          `INSERT INTO auth_session_families
             (id, user_id, created_at, last_used_at, idle_expires_at,
              absolute_expires_at, version)
           VALUES (
             $1, $2, $3, $3,
             LEAST(
               $3::timestamptz + ($4 * interval '1 second'),
               $3::timestamptz + ($5 * interval '1 second')
             ),
             $3::timestamptz + ($5 * interval '1 second'),
             1
           )
           RETURNING id, created_at, last_used_at, idle_expires_at,
                     absolute_expires_at, revoked_at, version`,
          [
            input.familyId,
            input.userId,
            databaseNow,
            input.idleTtlSeconds,
            input.absoluteTtlSeconds,
          ],
        );
        const family = familyResult.rows[0];
        if (!family) return repositoryInvariant();

        const tokenResult = await transaction.query<TokenRow>(
          `INSERT INTO auth_refresh_tokens
             (id, family_id, token_hash, token_hash_key_version,
              created_at, expires_at, generation)
           VALUES ($1, $2, $3, $4, $5, $6, 1)
           RETURNING id, created_at, expires_at`,
          [
            input.tokenId,
            input.familyId,
            tokenHash,
            input.tokenHashKeyVersion,
            family.created_at,
            family.idle_expires_at,
          ],
        );
        const token = tokenResult.rows[0];
        if (!token) return repositoryInvariant();

        return {
          session: {
            absoluteExpiresAt: iso(family.absolute_expires_at),
            createdAt: iso(family.created_at),
            familyId: family.id,
            idleExpiresAt: iso(family.idle_expires_at),
            lastUsedAt: iso(family.last_used_at),
            tokenCreatedAt: iso(token.created_at),
            tokenExpiresAt: iso(token.expires_at),
            tokenHashKeyVersion: input.tokenHashKeyVersion,
            tokenId: token.id,
            userId: input.userId,
            version: family.version,
          },
          status: "created",
        };
      });
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async validateFamilyForAccessToken(
    input: ValidateSessionFamilyInput,
  ): Promise<ValidateSessionFamilyResult> {
    assertOnlyFields(input, validateInputFields);
    assertUuid(input.familyId);
    assertUuid(input.userId);
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion <= 0) {
      return { status: "invalid" };
    }

    try {
      const result = await this.database.query(
        `SELECT family.id
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1
           AND family.user_id = $2
           AND family.version = $3
           AND family.revoked_at IS NULL
           AND family.idle_expires_at > clock_timestamp()
           AND family.absolute_expires_at > clock_timestamp()
           AND app_user.active = true`,
        [input.familyId, input.userId, input.expectedVersion],
      );
      return result.rows[0] ? { status: "valid" } : { status: "invalid" };
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async revokeFamily(input: RevokeSessionFamilyInput): Promise<RevokeSessionFamilyResult> {
    assertOnlyFields(input, revokeFamilyInputFields);
    assertUuid(input.familyId);
    assertRevocationReason(input.reason);

    try {
      return await this.database.transaction(async (transaction) => {
        const familyResult = await transaction.query<FamilyRow>(
          `SELECT id, created_at, last_used_at, idle_expires_at,
                  absolute_expires_at, revoked_at, version
           FROM auth_session_families
           WHERE id = $1
           FOR UPDATE`,
          [input.familyId],
        );
        const family = familyResult.rows[0];
        if (!family) return { status: "not_found" };
        if (family.revoked_at) {
          return { status: "revoked", transitioned: false, version: family.version };
        }

        const clockResult = await transaction.query<TimestampRow>(
          "SELECT clock_timestamp() AS value",
        );
        const databaseNow = clockResult.rows[0]?.value;
        if (!databaseNow) return repositoryInvariant();
        const updateResult = await transaction.query<VersionRow>(
          `UPDATE auth_session_families
           SET revoked_at = $2, revocation_reason = $3, version = version + 1
           WHERE id = $1 AND revoked_at IS NULL
           RETURNING version`,
          [input.familyId, databaseNow, input.reason],
        );
        const updated = updateResult.rows[0];
        if (!updated) return repositoryInvariant();
        return { status: "revoked", transitioned: true, version: updated.version };
      });
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async revokeAllUserFamilies(
    input: RevokeAllUserFamiliesInput,
  ): Promise<RevokeAllUserFamiliesResult> {
    assertOnlyFields(input, revokeAllInputFields);
    assertUuid(input.userId);
    assertRevocationReason(input.reason);

    try {
      return await this.database.transaction((transaction) =>
        this.revokeAllUserFamiliesInTransaction(transaction, input),
      );
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async revokeAllUserFamiliesInTransaction(
    transaction: DatabaseTransaction,
    input: RevokeAllUserFamiliesInput,
  ): Promise<RevokeAllUserFamiliesTransactionResult> {
    assertOnlyFields(input, revokeAllInputFields);
    assertUuid(input.userId);
    assertRevocationReason(input.reason);

    const userResult = await transaction.query<UserRow>(
      "SELECT id, active FROM users WHERE id = $1 FOR UPDATE",
      [input.userId],
    );
    if (!userResult.rows[0]) return { status: "user_invalid" };

    const clockResult = await transaction.query<TimestampRow>("SELECT clock_timestamp() AS value");
    const databaseNow = clockResult.rows[0]?.value;
    if (!databaseNow) return repositoryInvariant();
    const result = await transaction.query(
      `UPDATE auth_session_families
       SET revoked_at = $2, revocation_reason = $3, version = version + 1
       WHERE user_id = $1 AND revoked_at IS NULL
       RETURNING id`,
      [input.userId, databaseNow, input.reason],
    );
    return { revokedCount: result.rows.length, status: "revoked" };
  }
}
