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

const DEVELOPMENT_JWT_SECRET = "barrels-hub-development-secret-change-before-production";
const MINIMUM_JWT_SECRET_BYTES = 32;

function containsControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
  });
}

export const INVALID_JWT_SECRET_CONFIGURATION = "invalid_jwt_secret_configuration";

export class InvalidJwtSecretConfigurationError extends Error {
  readonly code = INVALID_JWT_SECRET_CONFIGURATION;

  constructor() {
    super(INVALID_JWT_SECRET_CONFIGURATION);
    this.name = "InvalidJwtSecretConfigurationError";
  }
}

function invalidJwtSecret(): never {
  throw new InvalidJwtSecretConfigurationError();
}

export function resolveJwtSecret(config: ConfigService): string {
  const environment = config.get<unknown>("NODE_ENV");
  const configured = config.get<unknown>("JWT_SECRET");
  const developmentOrTest = environment === "development" || environment === "test";

  if (configured === undefined) {
    return developmentOrTest ? DEVELOPMENT_JWT_SECRET : invalidJwtSecret();
  }
  if (
    typeof configured !== "string" ||
    configured.length === 0 ||
    configured.trim() !== configured ||
    containsControlCharacter(configured) ||
    Buffer.byteLength(configured, "utf8") < MINIMUM_JWT_SECRET_BYTES ||
    (!developmentOrTest && configured === DEVELOPMENT_JWT_SECRET)
  ) {
    return invalidJwtSecret();
  }
  return configured;
}

@Module({
  controllers: [AuthController],
  exports: [AuthService, IdentityService, JwtAuthGuard],
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: resolveJwtSecret(config),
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
