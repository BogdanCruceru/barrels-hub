import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { IdentityService } from "./identity.service";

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
  providers: [AuthService, IdentityService, JwtAuthGuard],
})
export class AuthModule {}
