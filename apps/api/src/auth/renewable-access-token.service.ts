import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { SessionActivation } from "./session.activation";
import { SessionService } from "./session.service";

export const RENEWABLE_ACCESS_TOKEN_KID = "barrels-renewable-access-v1";
export const RENEWABLE_ACCESS_TOKEN_TYPE = "barrels-renewable-access+jwt";
export const RENEWABLE_ACCESS_TOKEN_ISSUER = "barrels-hub-api";
export const RENEWABLE_ACCESS_TOKEN_AUDIENCE = "barrels-hub-renewable-session";
export const INVALID_RENEWABLE_ACCESS_TOKEN_INPUT = "invalid_renewable_access_token_input";

export interface IssueRenewableAccessTokenInput {
  familyId: string;
  familyVersion: number;
  userId: string;
}

export type IssueRenewableAccessTokenResult =
  | { accessToken: string; status: "issued" }
  | { status: "unavailable" };

export type VerifyRenewableAccessTokenResult =
  | { familyId: string; familyVersion: number; status: "valid"; userId: string }
  | { status: "invalid" }
  | { status: "dependency_failure" };

export type AccessTokenVerificationPath = "invalid" | "legacy" | "renewable";

export class InvalidRenewableAccessTokenInputError extends Error {
  readonly code = INVALID_RENEWABLE_ACCESS_TOKEN_INPUT;

  constructor() {
    super(INVALID_RENEWABLE_ACCESS_TOKEN_INPUT);
    this.name = "InvalidRenewableAccessTokenInputError";
  }
}

interface RenewableAccessTokenClaims {
  aud: string;
  exp: number;
  iat: number;
  iss: string;
  jti: string;
  sid: string;
  sub: string;
  sv: number;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const base64UrlPattern = /^[A-Za-z0-9_-]+$/u;
const maximumJoseHeaderLength = 4_096;
const issuanceFields = ["familyId", "familyVersion", "userId"] as const;

function invalidInput(): never {
  throw new InvalidRenewableAccessTokenInputError();
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function snapshotIssuanceInput(
  input: IssueRenewableAccessTokenInput,
): IssueRenewableAccessTokenInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalidInput();
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) invalidInput();
  const allowedFields = new Set<string>(issuanceFields);
  if (
    Reflect.ownKeys(input).some(
      (field) => typeof field !== "string" || !allowedFields.has(field),
    ) ||
    !isUuid(input.userId) ||
    !isUuid(input.familyId) ||
    !isPositiveSafeInteger(input.familyVersion)
  ) {
    invalidInput();
  }
  return {
    familyId: input.familyId,
    familyVersion: input.familyVersion,
    userId: input.userId,
  };
}

function readUnverifiedJoseHeader(token: string): Readonly<Record<string, unknown>> | undefined {
  const headerSegment = token.split(".", 1)[0];
  if (
    !headerSegment ||
    headerSegment.length > maximumJoseHeaderLength ||
    !base64UrlPattern.test(headerSegment)
  ) {
    return undefined;
  }

  let decoded: Buffer;
  try {
    decoded = Buffer.from(headerSegment, "base64url");
  } catch {
    return undefined;
  }
  if (decoded.toString("base64url") !== headerSegment) return undefined;

  try {
    const parsed: unknown = JSON.parse(decoded.toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  } catch {
    return undefined;
  }
}

function validClaims(
  value: unknown,
  configuredTtlSeconds: number,
): value is RenewableAccessTokenClaims {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const claims = value as Partial<RenewableAccessTokenClaims>;
  const nowSeconds = Math.floor(Date.now() / 1_000);
  return (
    isUuid(claims.sub) &&
    isUuid(claims.sid) &&
    isPositiveSafeInteger(claims.sv) &&
    isUuid(claims.jti) &&
    isPositiveSafeInteger(claims.iat) &&
    isPositiveSafeInteger(claims.exp) &&
    claims.iat <= nowSeconds &&
    claims.exp - claims.iat === configuredTtlSeconds &&
    claims.iss === RENEWABLE_ACCESS_TOKEN_ISSUER &&
    claims.aud === RENEWABLE_ACCESS_TOKEN_AUDIENCE
  );
}

@Injectable()
export class RenewableAccessTokenService {
  readonly #activation: SessionActivation;
  readonly #jwt = new JwtService();
  readonly #sessions: SessionService;

  constructor(activation: SessionActivation, sessions: SessionService) {
    this.#activation = activation;
    this.#sessions = sessions;
  }

  verificationPath(token: string): AccessTokenVerificationPath {
    const header = readUnverifiedJoseHeader(token);
    if (header?.alg !== "HS256") return "invalid";
    if (header.kid === RENEWABLE_ACCESS_TOKEN_KID || header.typ === RENEWABLE_ACCESS_TOKEN_TYPE) {
      return "renewable";
    }
    if (Object.hasOwn(header, "kid") || (header.typ !== undefined && header.typ !== "JWT")) {
      return "invalid";
    }
    return "legacy";
  }

  looksRenewable(token: string): boolean {
    return this.verificationPath(token) === "renewable";
  }

  issuanceAvailable(): boolean {
    return (
      this.#activation.mode !== "disabled" &&
      this.#activation.accessTtlSeconds !== undefined &&
      this.#activation.accessJwtSecret() !== undefined
    );
  }

  issueRenewableAccessToken(
    rawInput: IssueRenewableAccessTokenInput,
  ): IssueRenewableAccessTokenResult {
    if (this.#activation.mode === "disabled") return { status: "unavailable" };
    const input = snapshotIssuanceInput(rawInput);
    const secret = this.#activation.accessJwtSecret();
    const expiresIn = this.#activation.accessTtlSeconds;
    if (!secret || expiresIn === undefined) return { status: "unavailable" };

    return {
      accessToken: this.#jwt.sign(
        { sid: input.familyId, sv: input.familyVersion },
        {
          algorithm: "HS256",
          audience: RENEWABLE_ACCESS_TOKEN_AUDIENCE,
          expiresIn,
          header: {
            alg: "HS256",
            kid: RENEWABLE_ACCESS_TOKEN_KID,
            typ: RENEWABLE_ACCESS_TOKEN_TYPE,
          },
          issuer: RENEWABLE_ACCESS_TOKEN_ISSUER,
          jwtid: randomUUID(),
          secret,
          subject: input.userId,
        },
      ),
      status: "issued",
    };
  }

  async verifyRenewableAccessToken(token: string): Promise<VerifyRenewableAccessTokenResult> {
    if (this.#activation.mode === "disabled") return { status: "invalid" };
    const secret = this.#activation.accessJwtSecret();
    const configuredTtlSeconds = this.#activation.accessTtlSeconds;
    if (!secret || configuredTtlSeconds === undefined) return { status: "invalid" };

    const header = readUnverifiedJoseHeader(token);
    let claims: unknown;
    try {
      claims = this.#jwt.verify(token, {
        algorithms: ["HS256"],
        audience: RENEWABLE_ACCESS_TOKEN_AUDIENCE,
        issuer: RENEWABLE_ACCESS_TOKEN_ISSUER,
        secret,
      });
    } catch {
      return { status: "invalid" };
    }

    if (
      header?.alg !== "HS256" ||
      header.kid !== RENEWABLE_ACCESS_TOKEN_KID ||
      header.typ !== RENEWABLE_ACCESS_TOKEN_TYPE ||
      !validClaims(claims, configuredTtlSeconds)
    ) {
      return { status: "invalid" };
    }

    try {
      const family = await this.#sessions.validateFamilyForAccessToken(
        claims.sub,
        claims.sid,
        claims.sv,
      );
      if (family.status === "dependency_failure") return { status: "dependency_failure" };
      return family.status === "valid"
        ? {
            familyId: claims.sid,
            familyVersion: claims.sv,
            status: "valid",
            userId: claims.sub,
          }
        : { status: "invalid" };
    } catch {
      return { status: "dependency_failure" };
    }
  }
}
