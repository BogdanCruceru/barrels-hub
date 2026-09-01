import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  generateRefreshCredential,
  parseAndHashPresentedRefreshCredential,
} from "./refresh-credential";
import { type RefreshHmacKeyring, SessionConfig } from "./session.config";
import {
  type CreatedSessionFamily,
  type RevokeAllUserFamiliesResult,
  type RevokeFamilyByRefreshCredentialResult,
  type RevokeSessionFamilyResult,
  type RotatedRefreshCredential,
  SessionRepository,
  type SessionRevocationReason,
  type ValidateSessionFamilyResult,
} from "./session.repository";

export type CreateSessionResult =
  | { refreshCredential: string; session: CreatedSessionFamily; status: "created" }
  | { status: "user_invalid" }
  | { status: "session_limit_reached" }
  | { status: "dependency_failure" };

export type RotateSessionResult =
  | { refreshCredential: string; rotation: RotatedRefreshCredential; status: "rotated" }
  | { status: "refresh_conflict" }
  | { status: "confirmed_reuse" }
  | { status: "invalid" }
  | { status: "dependency_failure" };

export type LogoutCurrentSessionResult = RevokeFamilyByRefreshCredentialResult;

@Injectable()
export class SessionService {
  readonly #config: SessionConfig;
  readonly #repository: SessionRepository;

  constructor(config: SessionConfig, repository: SessionRepository) {
    this.#config = config;
    this.#repository = repository;
  }

  async createSessionFamily(userId: string): Promise<CreateSessionResult> {
    try {
      const policy = this.#config.policy;
      const generated = generateRefreshCredential(this.#config.hmacKeyring);
      const result = await this.#repository.createSessionFamily({
        absoluteTtlSeconds: policy.absoluteTtlSeconds,
        familyId: randomUUID(),
        idleTtlSeconds: policy.idleTtlSeconds,
        maxActiveFamilies: policy.maxActiveFamilies,
        tokenHash: generated.tokenHash,
        tokenHashKeyVersion: generated.tokenHashKeyVersion,
        tokenId: randomUUID(),
        userId,
      });
      if (result.status !== "created") return result;
      return {
        refreshCredential: generated.credential,
        session: result.session,
        status: "created",
      };
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async rotateRefreshCredential(rawCredential: unknown): Promise<RotateSessionResult> {
    let keyring: RefreshHmacKeyring;
    try {
      keyring = this.#config.hmacKeyring;
    } catch {
      return { status: "dependency_failure" };
    }

    let presented: ReturnType<typeof parseAndHashPresentedRefreshCredential>;
    try {
      presented = parseAndHashPresentedRefreshCredential(rawCredential, keyring);
    } catch {
      return { status: "invalid" };
    }

    try {
      const policy = this.#config.policy;
      const successor = generateRefreshCredential(keyring);
      const result = await this.#repository.rotateRefreshCredential({
        graceSeconds: policy.graceSeconds,
        idleTtlSeconds: policy.idleTtlSeconds,
        presentedTokenHash: presented.tokenHash,
        presentedTokenHashKeyVersion: presented.tokenHashKeyVersion,
        successorTokenHash: successor.tokenHash,
        successorTokenHashKeyVersion: successor.tokenHashKeyVersion,
        successorTokenId: randomUUID(),
      });
      if (result.status !== "rotated") return result;
      return {
        refreshCredential: successor.credential,
        rotation: result.rotation,
        status: "rotated",
      };
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async revokeFamily(
    familyId: string,
    reason: SessionRevocationReason,
  ): Promise<RevokeSessionFamilyResult> {
    try {
      return await this.#repository.revokeFamily({ familyId, reason });
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async logoutCurrentSession(rawCredential: unknown): Promise<LogoutCurrentSessionResult> {
    let keyring: RefreshHmacKeyring;
    try {
      keyring = this.#config.hmacKeyring;
    } catch {
      return { status: "dependency_failure" };
    }

    let presented: ReturnType<typeof parseAndHashPresentedRefreshCredential>;
    try {
      presented = parseAndHashPresentedRefreshCredential(rawCredential, keyring);
    } catch {
      return { status: "invalid" };
    }

    try {
      return await this.#repository.revokeFamilyByRefreshCredential({
        reason: "manual_logout",
        tokenHash: presented.tokenHash,
        tokenHashKeyVersion: presented.tokenHashKeyVersion,
      });
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async revokeAllUserFamilies(
    userId: string,
    reason: SessionRevocationReason,
  ): Promise<RevokeAllUserFamiliesResult> {
    try {
      return await this.#repository.revokeAllUserFamilies({ reason, userId });
    } catch {
      return { status: "dependency_failure" };
    }
  }

  async validateFamilyForAccessToken(
    userId: string,
    familyId: string,
    expectedVersion: number,
  ): Promise<ValidateSessionFamilyResult> {
    try {
      return await this.#repository.validateFamilyForAccessToken({
        expectedVersion,
        familyId,
        userId,
      });
    } catch {
      return { status: "dependency_failure" };
    }
  }
}
