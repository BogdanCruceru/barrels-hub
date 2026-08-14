import type { AuthPrincipal } from "@barrels/contracts";
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { AuthService } from "./auth.service";

export interface AuthenticatedRequest extends Request {
  principal: AuthPrincipal;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) {
      throw new UnauthorizedException("Sesiunea nu este validă.");
    }

    try {
      const principal = await this.auth.verify(token);
      if (!principal) throw new UnauthorizedException();
      request.principal = principal;
      return true;
    } catch {
      throw new UnauthorizedException("Sesiunea nu este validă.");
    }
  }
}
