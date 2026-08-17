import type { AuthPrincipal, LoginResult } from "@barrels/contracts";
import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CurrentPrincipal } from "./current-principal.decorator";

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("auth/login")
  login(@Body() input: unknown): Promise<LoginResult> {
    return this.auth.login(input);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentPrincipal() principal: AuthPrincipal): AuthPrincipal {
    return principal;
  }
}
