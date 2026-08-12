import type { AuthPrincipal, LoginInput, LoginResult } from "@barrels/contracts";
import { Injectable, UnauthorizedException } from "@nestjs/common";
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

  async login(input: LoginInput): Promise<LoginResult> {
    const principal = await this.identity.authenticate(
      input.identifier,
      input.method,
      input.secret,
    );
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
    const tokenPrincipal = this.jwt.verify<AuthPrincipal>(token);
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
