import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { type RefreshHmacKeyring, SessionConfig, type SessionPolicy } from "./session.config";

export const INVALID_SESSION_ACTIVATION_CONFIGURATION = "invalid_session_activation_configuration";

export class InvalidSessionActivationConfigurationError extends Error {
  readonly code = INVALID_SESSION_ACTIVATION_CONFIGURATION;

  constructor() {
    super(INVALID_SESSION_ACTIVATION_CONFIGURATION);
    this.name = "InvalidSessionActivationConfigurationError";
  }
}

interface DisabledActivationState {
  mode: "disabled";
}

interface EnabledActivationState {
  accessJwtSecret: Buffer;
  accessTtlSeconds: number;
  allowedOrigins: ReadonlySet<string>;
  hmacKeyring: RefreshHmacKeyring;
  mode: "enabled";
  policy: SessionPolicy;
}

type ActivationState = DisabledActivationState | EnabledActivationState;

function invalidActivation(): never {
  throw new InvalidSessionActivationConfigurationError();
}

function parseMode(value: unknown): "disabled" | "enabled" {
  if (value === undefined || value === null || value === "" || value === "disabled") {
    return "disabled";
  }
  if (value === "enabled") return "enabled";
  return invalidActivation();
}

function localHttpAllowed(environment: unknown): boolean {
  return environment === "development" || environment === "test";
}

function isLoopback(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1"
  );
}

function normalizeOrigin(rawOrigin: string, allowLocalHttp: boolean): string {
  if (
    !rawOrigin ||
    rawOrigin === "null" ||
    rawOrigin === "*" ||
    !/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]+\/?$/u.test(rawOrigin)
  ) {
    return invalidActivation();
  }

  let url: URL;
  try {
    url = new URL(rawOrigin);
  } catch {
    return invalidActivation();
  }

  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(allowLocalHttp && url.protocol === "http:" && isLoopback(url.hostname)))
  ) {
    return invalidActivation();
  }
  return url.origin;
}

function parseAllowedOrigins(value: unknown, allowLocalHttp: boolean): ReadonlySet<string> {
  if (typeof value !== "string" || !value) return invalidActivation();
  const rawOrigins = value.split(",");
  if (rawOrigins.length === 0) return invalidActivation();

  const origins = new Set<string>();
  for (const rawOrigin of rawOrigins) {
    const normalized = normalizeOrigin(rawOrigin.trim(), allowLocalHttp);
    if (origins.has(normalized)) return invalidActivation();
    origins.add(normalized);
  }
  if (origins.size === 0) return invalidActivation();
  return origins;
}

@Injectable()
export class SessionActivation {
  readonly #state: ActivationState;

  constructor(config: ConfigService, sessionConfig: SessionConfig) {
    const mode = parseMode(config.get<unknown>("AUTH_RENEWABLE_SESSIONS_MODE"));
    if (mode === "disabled") {
      this.#state = { mode };
      return;
    }

    try {
      const accessJwtSecret = sessionConfig.renewableAccessJwtSecret;
      const accessTtlSeconds = sessionConfig.renewableAccessTtlSeconds;
      const allowedOrigins = parseAllowedOrigins(
        config.get<unknown>("AUTH_RENEWABLE_ALLOWED_ORIGINS"),
        localHttpAllowed(config.get<unknown>("NODE_ENV")),
      );
      const hmacKeyring = sessionConfig.hmacKeyring;
      const policy = sessionConfig.requiredPolicy;

      this.#state = {
        accessJwtSecret,
        accessTtlSeconds,
        allowedOrigins,
        hmacKeyring,
        mode,
        policy,
      };
    } catch {
      invalidActivation();
    }
  }

  get mode(): "disabled" | "enabled" {
    return this.#state.mode;
  }

  get accessTtlSeconds(): number | undefined {
    return this.#state.mode === "enabled" ? this.#state.accessTtlSeconds : undefined;
  }

  accessJwtSecret(): Buffer | undefined {
    return this.#state.mode === "enabled" ? Buffer.from(this.#state.accessJwtSecret) : undefined;
  }

  isAllowedOrigin(origin: unknown): boolean {
    return (
      this.#state.mode === "enabled" &&
      typeof origin === "string" &&
      this.#state.allowedOrigins.has(origin)
    );
  }
}
