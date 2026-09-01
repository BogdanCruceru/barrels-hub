import { type AuthPrincipal, type LoginResult, loginSchema } from "@barrels/contracts";
import { BadRequestException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "./identity.service";
import { RenewableAccessTokenService } from "./renewable-access-token.service";
import { SessionActivation } from "./session.activation";
import { SessionService } from "./session.service";
import { serializeRefreshCookie } from "./session-http.policy";

export const AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE = "auth_verification_dependency_unavailable";

export class AuthVerificationDependencyUnavailableError extends Error {
  readonly code = AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE;

  constructor() {
    super(AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE);
    this.name = "AuthVerificationDependencyUnavailableError";
  }
}

export interface RenewableSessionAuthentication {
  familyId: string;
  familyVersion: number;
  kind: "renewable";
  userId: string;
}

export type AuthenticatedToken =
  | { kind: "legacy"; principal: AuthPrincipal }
  | {
      kind: "renewable";
      principal: AuthPrincipal;
      session: RenewableSessionAuthentication;
    };

export type RenewableLoginResult =
  | {
      accessToken: string;
      principal: AuthPrincipal;
      refreshCookie: string;
      status: "created";
    }
  | { status: "invalid" }
  | { status: "session_limit_reached" }
  | { status: "dependency_failure" }
  | { status: "unavailable" };

export type RenewableRefreshResult =
  | {
      accessToken: string;
      refreshCookie: string;
      status: "rotated";
    }
  | { status: "refresh_conflict" }
  | { status: "confirmed_reuse" }
  | { status: "invalid" }
  | { status: "dependency_failure" }
  | { status: "unavailable" };

interface LoginCredentials {
  pin: string;
  username: string;
}

function legacyUserId(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const claims = value as Record<string, unknown>;
  if (Object.hasOwn(claims, "sid") || Object.hasOwn(claims, "sv")) return undefined;
  return typeof claims.userId === "string" ? claims.userId : undefined;
}

function parseLoginCredentials(rawInput: unknown): LoginCredentials {
  const parsed = loginSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new BadRequestException({
      error: "validation_failed",
      fields: parsed.error.flatten().fieldErrors,
    });
  }
  return parsed.data;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly jwt: JwtService,
    private readonly renewableAccessTokens: RenewableAccessTokenService,
    private readonly sessions: SessionService,
    private readonly activation: SessionActivation,
  ) {}

  async login(rawInput: unknown): Promise<LoginResult> {
    const credentials = parseLoginCredentials(rawInput);
    const principal = await this.identity.authenticate(credentials.username, credentials.pin);
    if (!principal) throw new UnauthorizedException("Date de autentificare invalide.");

    await this.recordSuccessfulLogin(principal);

    return {
      accessToken: this.jwt.sign(principal),
      principal,
    };
  }

  async loginRenewable(rawInput: unknown): Promise<RenewableLoginResult> {
    if (!this.renewableAccessTokens.issuanceAvailable()) return { status: "unavailable" };
    const credentials = parseLoginCredentials(rawInput);

    let principal: AuthPrincipal | null;
    try {
      principal = await this.identity.authenticate(credentials.username, credentials.pin);
    } catch {
      return { status: "dependency_failure" };
    }
    if (!principal) return { status: "invalid" };
    if (!this.activation.renewableLoginAllowed(principal.userId)) {
      return { status: "unavailable" };
    }

    try {
      await this.recordSuccessfulLogin(principal);
    } catch {
      return { status: "dependency_failure" };
    }

    const created = await this.sessions.createSessionFamily(principal.userId);
    if (created.status === "user_invalid") return { status: "invalid" };
    if (created.status !== "created") return created;

    try {
      const issued = this.renewableAccessTokens.issueRenewableAccessToken({
        familyId: created.session.familyId,
        familyVersion: created.session.version,
        userId: created.session.userId,
      });
      if (issued.status === "issued") {
        return {
          accessToken: issued.accessToken,
          principal,
          refreshCookie: serializeRefreshCookie(created.refreshCredential, {
            absoluteExpiresAt: created.session.absoluteExpiresAt,
            idleExpiresAt: created.session.idleExpiresAt,
            now: created.session.tokenCreatedAt,
            tokenExpiresAt: created.session.tokenExpiresAt,
          }),
          status: "created",
        };
      }
    } catch {
      // Startup validation makes this exceptional; compensation below closes the new family.
    }

    const compensation = await this.sessions.revokeFamily(
      created.session.familyId,
      "security_reset",
    );
    if (compensation.status !== "revoked") {
      this.logger.error("Renewable session compensation failed.");
    }
    return { status: "dependency_failure" };
  }

  async refreshRenewable(rawCredential: unknown): Promise<RenewableRefreshResult> {
    if (!this.renewableAccessTokens.issuanceAvailable()) return { status: "unavailable" };
    const rotated = await this.sessions.rotateRefreshCredential(rawCredential);
    if (rotated.status !== "rotated") return rotated;

    // Rotation is committed here. Until encrypted successor replay exists, a lost successful
    // response can require reauthentication; no avoidable database read belongs after this point.
    try {
      const issued = this.renewableAccessTokens.issueRenewableAccessToken({
        familyId: rotated.rotation.familyId,
        familyVersion: rotated.rotation.version,
        userId: rotated.rotation.userId,
      });
      if (issued.status === "issued") {
        return {
          accessToken: issued.accessToken,
          refreshCookie: serializeRefreshCookie(rotated.refreshCredential, {
            absoluteExpiresAt: rotated.rotation.absoluteExpiresAt,
            idleExpiresAt: rotated.rotation.idleExpiresAt,
            now: rotated.rotation.successorTokenCreatedAt,
            tokenExpiresAt: rotated.rotation.successorTokenExpiresAt,
          }),
          status: "rotated",
        };
      }
    } catch {
      // The committed successor cannot be reconstructed without the deferred replay envelope.
    }
    return { status: "dependency_failure" };
  }

  async authenticateToken(token: string): Promise<AuthenticatedToken | null> {
    let userId: string | undefined;
    let renewableSession: RenewableSessionAuthentication | undefined;
    const verificationPath = this.renewableAccessTokens.verificationPath(token);
    if (verificationPath === "invalid") return null;
    if (verificationPath === "renewable") {
      const renewable = await this.renewableAccessTokens.verifyRenewableAccessToken(token);
      if (renewable.status === "dependency_failure") {
        throw new AuthVerificationDependencyUnavailableError();
      }
      if (renewable.status !== "valid") return null;
      userId = renewable.userId;
      renewableSession = {
        familyId: renewable.familyId,
        familyVersion: renewable.familyVersion,
        kind: "renewable",
        userId: renewable.userId,
      };
    } else {
      let legacyClaims: unknown;
      try {
        legacyClaims = this.jwt.verify(token, { algorithms: ["HS256"] });
      } catch {
        return null;
      }
      userId = legacyUserId(legacyClaims);
      if (!userId) return null;
    }

    const current = await this.identity.findDirectoryUser(userId);
    if (!current) return null;
    const principal: AuthPrincipal = {
      displayName: current.displayName,
      locationIds: current.locationIds,
      roles: current.roles,
      userId: current.id,
    };
    return renewableSession
      ? { kind: "renewable", principal, session: renewableSession }
      : { kind: "legacy", principal };
  }

  async verify(token: string): Promise<AuthPrincipal | null> {
    return (await this.authenticateToken(token))?.principal ?? null;
  }

  private async recordSuccessfulLogin(principal: AuthPrincipal): Promise<void> {
    await this.audit.record({
      action: "auth.login_succeeded",
      actorId: principal.userId,
      resourceId: principal.userId,
      resourceType: "user",
    });
  }
}
