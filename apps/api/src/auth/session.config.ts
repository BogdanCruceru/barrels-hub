import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export const MAX_REFRESH_HMAC_KEY_VERSION = 32_767;
export const MINIMUM_REFRESH_HMAC_KEY_BYTES = 32;
export const MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES = 32;

export const DEFAULT_REFRESH_IDLE_TTL_SECONDS = 604_800;
export const DEFAULT_REFRESH_ABSOLUTE_TTL_SECONDS = 2_592_000;
export const DEFAULT_REFRESH_GRACE_SECONDS = 30;
export const DEFAULT_SESSION_MAX_ACTIVE_FAMILIES = 10;

export const INVALID_REFRESH_CONFIGURATION = "invalid_refresh_configuration";

export class InvalidRefreshConfigurationError extends Error {
  readonly code = INVALID_REFRESH_CONFIGURATION;

  constructor() {
    super(INVALID_REFRESH_CONFIGURATION);
    this.name = "InvalidRefreshConfigurationError";
  }
}

export interface SessionPolicy {
  absoluteTtlSeconds: number;
  cleanupBatchSize?: number;
  graceSeconds: number;
  historyRetentionDays?: number;
  idleTtlSeconds: number;
  maxActiveFamilies: number;
}

interface ParsedJsonString {
  nextIndex: number;
  raw: string;
  value: string;
}

function invalidConfiguration(): never {
  throw new InvalidRefreshConfigurationError();
}

function skipWhitespace(value: string, startIndex: number): number {
  let index = startIndex;
  while (/[\t\n\r ]/u.test(value[index] ?? "")) index += 1;
  return index;
}

function parseJsonString(value: string, startIndex: number): ParsedJsonString {
  if (value[startIndex] !== '"') return invalidConfiguration();
  let escaped = false;
  for (let index = startIndex + 1; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      const raw = value.slice(startIndex, index + 1);
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "string") return invalidConfiguration();
        return { nextIndex: index + 1, raw, value: parsed };
      } catch {
        return invalidConfiguration();
      }
    }
  }
  return invalidConfiguration();
}

function parseKeyEntries(raw: string): Array<readonly [string, string]> {
  let index = skipWhitespace(raw, 0);
  if (raw[index] !== "{") return invalidConfiguration();
  index = skipWhitespace(raw, index + 1);

  const entries: Array<readonly [string, string]> = [];
  const seenKeys = new Set<string>();
  if (raw[index] === "}") {
    index = skipWhitespace(raw, index + 1);
    if (index !== raw.length) return invalidConfiguration();
    return entries;
  }

  while (index < raw.length) {
    const key = parseJsonString(raw, index);
    if (key.raw !== JSON.stringify(key.value) || seenKeys.has(key.value)) {
      return invalidConfiguration();
    }
    seenKeys.add(key.value);
    index = skipWhitespace(raw, key.nextIndex);
    if (raw[index] !== ":") return invalidConfiguration();

    index = skipWhitespace(raw, index + 1);
    const secret = parseJsonString(raw, index);
    if (secret.raw !== JSON.stringify(secret.value)) return invalidConfiguration();
    entries.push([key.value, secret.value]);

    index = skipWhitespace(raw, secret.nextIndex);
    if (raw[index] === "}") {
      index = skipWhitespace(raw, index + 1);
      if (index !== raw.length) return invalidConfiguration();
      return entries;
    }
    if (raw[index] !== ",") return invalidConfiguration();
    index = skipWhitespace(raw, index + 1);
  }

  return invalidConfiguration();
}

function parseKeyVersion(value: string | undefined): number {
  if (!value || !/^[1-9]\d{0,4}$/u.test(value)) return invalidConfiguration();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_REFRESH_HMAC_KEY_VERSION) {
    return invalidConfiguration();
  }
  return parsed;
}

function decodeSecret(
  value: string | undefined,
  minimumBytes = MINIMUM_REFRESH_HMAC_KEY_BYTES,
): Buffer {
  if (!value || !/^[A-Za-z0-9_-]+$/u.test(value)) return invalidConfiguration();
  const decoded = Buffer.from(value, "base64url");
  if (decoded.length < minimumBytes || decoded.toString("base64url") !== value) {
    return invalidConfiguration();
  }
  return decoded;
}

export class RefreshHmacKeyring {
  readonly currentVersion: number;
  readonly #keys: ReadonlyMap<number, Buffer>;

  constructor(keysJson: string | undefined, currentVersion: string | undefined) {
    if (!keysJson) invalidConfiguration();
    const entries = parseKeyEntries(keysJson);
    if (entries.length === 0) invalidConfiguration();

    const keys = new Map<number, Buffer>();
    for (const [rawVersion, rawSecret] of entries) {
      const version = parseKeyVersion(rawVersion);
      if (keys.has(version)) invalidConfiguration();
      keys.set(version, decodeSecret(rawSecret));
    }

    this.currentVersion = parseKeyVersion(currentVersion);
    if (!keys.has(this.currentVersion)) invalidConfiguration();
    this.#keys = keys;
  }

  keyForVersion(version: number): Buffer | undefined {
    const key = this.#keys.get(version);
    return key ? Buffer.from(key) : undefined;
  }
}

function positiveInteger(
  value: string | undefined,
  fallback: number | undefined,
): number | undefined {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/u.test(value)) return invalidConfiguration();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return invalidConfiguration();
  return parsed;
}

function requiredPositiveInteger(value: string | undefined): number {
  const parsed = positiveInteger(value, undefined);
  if (parsed === undefined) return invalidConfiguration();
  return parsed;
}

@Injectable()
export class SessionConfig {
  readonly #config: ConfigService;

  constructor(config: ConfigService) {
    this.#config = config;
  }

  get hmacKeyring(): RefreshHmacKeyring {
    return new RefreshHmacKeyring(
      this.#config.get<string>("AUTH_REFRESH_HMAC_KEYS_JSON"),
      this.#config.get<string>("AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION"),
    );
  }

  get renewableAccessJwtSecret(): Buffer {
    return decodeSecret(
      this.#config.get<string>("AUTH_RENEWABLE_ACCESS_JWT_SECRET"),
      MINIMUM_RENEWABLE_ACCESS_JWT_SECRET_BYTES,
    );
  }

  get renewableAccessTtlSeconds(): number {
    return requiredPositiveInteger(this.#config.get<string>("AUTH_RENEWABLE_ACCESS_TTL_SECONDS"));
  }

  get requiredPolicy(): SessionPolicy {
    return this.#parsePolicy(false);
  }

  get policy(): SessionPolicy {
    return this.#parsePolicy(true);
  }

  #parsePolicy(useDormantDefaults: boolean): SessionPolicy {
    const idleTtlSeconds = positiveInteger(
      this.#config.get<string>("AUTH_REFRESH_IDLE_TTL_SECONDS"),
      useDormantDefaults ? DEFAULT_REFRESH_IDLE_TTL_SECONDS : undefined,
    );
    const absoluteTtlSeconds = positiveInteger(
      this.#config.get<string>("AUTH_REFRESH_ABSOLUTE_TTL_SECONDS"),
      useDormantDefaults ? DEFAULT_REFRESH_ABSOLUTE_TTL_SECONDS : undefined,
    );
    const graceSeconds = positiveInteger(
      this.#config.get<string>("AUTH_REFRESH_GRACE_SECONDS"),
      useDormantDefaults ? DEFAULT_REFRESH_GRACE_SECONDS : undefined,
    );
    const maxActiveFamilies = positiveInteger(
      this.#config.get<string>("AUTH_SESSION_MAX_ACTIVE_FAMILIES"),
      useDormantDefaults ? DEFAULT_SESSION_MAX_ACTIVE_FAMILIES : undefined,
    );
    const historyRetentionDays = positiveInteger(
      this.#config.get<string>("AUTH_SESSION_HISTORY_RETENTION_DAYS"),
      undefined,
    );
    const cleanupBatchSize = positiveInteger(
      this.#config.get<string>("AUTH_SESSION_CLEANUP_BATCH_SIZE"),
      undefined,
    );

    if (
      idleTtlSeconds === undefined ||
      absoluteTtlSeconds === undefined ||
      graceSeconds === undefined ||
      maxActiveFamilies === undefined ||
      idleTtlSeconds > absoluteTtlSeconds ||
      graceSeconds > idleTtlSeconds
    ) {
      return invalidConfiguration();
    }

    return {
      absoluteTtlSeconds,
      cleanupBatchSize,
      graceSeconds,
      historyRetentionDays,
      idleTtlSeconds,
      maxActiveFamilies,
    };
  }
}
