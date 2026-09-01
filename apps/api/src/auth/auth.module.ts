import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { IdentityService } from "./identity.service";
import { RenewableAccessTokenService } from "./renewable-access-token.service";
import { SessionActivation } from "./session.activation";
import { SessionConfig } from "./session.config";
import { SessionRepository } from "./session.repository";
import { SessionService } from "./session.service";

@Module({
  controllers: [AuthController],
  exports: [AuthService, IdentityService, JwtAuthGuard],
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>(
          "JWT_SECRET",
          "barrels-hub-development-secret-change-before-production",
        ),
        signOptions: { expiresIn: "2h" },
      }),
    }),
  ],
  providers: [
    AuthService,
    IdentityService,
    JwtAuthGuard,
    RenewableAccessTokenService,
    SessionActivation,
    SessionConfig,
    SessionRepository,
    SessionService,
  ],
})
export class AuthModule {}
