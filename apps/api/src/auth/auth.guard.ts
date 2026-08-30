import type { AuthPrincipal } from "@barrels/contracts";
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { AuthService } from "./auth.service";

export interface AuthenticatedRequest extends Request {
  principal: AuthPrincipal;
}

function authenticationInvalid(): UnauthorizedException {
  return new UnauthorizedException({
    error: "auth_invalid",
    message: "Sesiunea nu este validă.",
  });
}

function authenticationVerificationUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    error: "auth_verification_unavailable",
    message: "Verificarea sesiunii nu este disponibilă temporar.",
  });
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) {
      throw authenticationInvalid();
    }

    let principal: AuthPrincipal | null;
    try {
      principal = await this.auth.verify(token);
    } catch {
      this.logger.error("Authentication verification dependency unavailable.");
      throw authenticationVerificationUnavailable();
    }

    if (!principal) throw authenticationInvalid();
    request.principal = principal;
    return true;
  }
}
