import type { AuthPrincipal, LoginResult } from "@barrels/contracts";
import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { IsIn, IsString, MinLength } from "class-validator";
import { JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CurrentPrincipal } from "./current-principal.decorator";

class LoginDto {
  @IsString()
  identifier!: string;

  @IsIn(["EMAIL", "PIN"])
  method!: "EMAIL" | "PIN";

  @IsString()
  @MinLength(4)
  secret!: string;
}

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("auth/login")
  login(@Body() input: LoginDto): Promise<LoginResult> {
    return this.auth.login(input);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentPrincipal() principal: AuthPrincipal): AuthPrincipal {
    return principal;
  }
}
