import { type AuthPrincipal, type LoginResult, loginSchema } from "@barrels/contracts";
import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AuditService } from "../audit/audit.service";
import { IdentityService } from "./identity.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly jwt: JwtService,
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
    let tokenPrincipal: AuthPrincipal;
    try {
      tokenPrincipal = this.jwt.verify<AuthPrincipal>(token);
    } catch {
      return null;
    }

    const current = await this.identity.findDirectoryUser(tokenPrincipal.userId);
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
