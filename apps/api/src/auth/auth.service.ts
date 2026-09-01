import { type AuthPrincipal, type LoginResult, loginSchema } from "@barrels/contracts";
import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "./identity.service";
import { RenewableAccessTokenService } from "./renewable-access-token.service";

export const AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE = "auth_verification_dependency_unavailable";

export class AuthVerificationDependencyUnavailableError extends Error {
  readonly code = AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE;

  constructor() {
    super(AUTH_VERIFICATION_DEPENDENCY_UNAVAILABLE);
    this.name = "AuthVerificationDependencyUnavailableError";
  }
}

function legacyUserId(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const claims = value as Record<string, unknown>;
  if (Object.hasOwn(claims, "sid") || Object.hasOwn(claims, "sv")) return undefined;
  return typeof claims.userId === "string" ? claims.userId : undefined;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly jwt: JwtService,
    private readonly renewableAccessTokens: RenewableAccessTokenService,
  ) {}

  async login(rawInput: unknown): Promise<LoginResult> {
    const parsed = loginSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "validation_failed",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const principal = await this.identity.authenticate(parsed.data.username, parsed.data.pin);
    if (!principal) throw new UnauthorizedException("Date de autentificare invalide.");

    await this.audit.record({
      action: "auth.login_succeeded",
      actorId: principal.userId,
      resourceId: principal.userId,
      resourceType: "user",
    });

    return {
      accessToken: this.jwt.sign(principal),
      principal,
    };
  }

  async verify(token: string): Promise<AuthPrincipal | null> {
    let userId: string | undefined;
    const verificationPath = this.renewableAccessTokens.verificationPath(token);
    if (verificationPath === "invalid") return null;
    if (verificationPath === "renewable") {
      const renewable = await this.renewableAccessTokens.verifyRenewableAccessToken(token);
      if (renewable.status === "dependency_failure") {
        throw new AuthVerificationDependencyUnavailableError();
      }
      if (renewable.status !== "valid") return null;
      userId = renewable.userId;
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
    return current
      ? {
          displayName: current.displayName,
          locationIds: current.locationIds,
          roles: current.roles,
          userId: current.id,
        }
      : null;
  }
}
