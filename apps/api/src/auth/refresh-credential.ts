import { createHmac, randomBytes } from "node:crypto";
import { MAX_REFRESH_HMAC_KEY_VERSION, RefreshHmacKeyring } from "./session.config";

export const REFRESH_CREDENTIAL_FORMAT_VERSION = "rt1";
export const REFRESH_CREDENTIAL_RANDOM_BYTES = 32;
export const REFRESH_CREDENTIAL_RANDOM_LENGTH = 43;
export const INVALID_REFRESH_CREDENTIAL = "invalid_refresh_credential";

export class InvalidRefreshCredentialError extends Error {
  readonly code = INVALID_REFRESH_CREDENTIAL;

  constructor() {
    super(INVALID_REFRESH_CREDENTIAL);
    this.name = "InvalidRefreshCredentialError";
  }
}

export interface RefreshCredentialHash {
  tokenHash: Buffer;
  tokenHashKeyVersion: number;
}

export interface GeneratedRefreshCredential extends RefreshCredentialHash {
  credential: string;
}

export interface ParsedRefreshCredential {
  tokenHashKeyVersion: number;
}

function invalidCredential(): never {
  throw new InvalidRefreshCredentialError();
}

function hashCredential(credential: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(credential, "utf8").digest();
}

export function parseRefreshCredential(rawCredential: unknown): ParsedRefreshCredential {
  if (typeof rawCredential !== "string") return invalidCredential();
  const match = /^rt1\.k([1-9]\d{0,4})\.([A-Za-z0-9_-]{43})$/u.exec(rawCredential);
  if (!match) return invalidCredential();

  const rawKeyVersion = match[1];
  const randomPart = match[2];
  if (!rawKeyVersion || !randomPart) return invalidCredential();
  const keyVersion = Number(rawKeyVersion);
  if (!Number.isSafeInteger(keyVersion) || keyVersion > MAX_REFRESH_HMAC_KEY_VERSION) {
    return invalidCredential();
  }

  const decoded = Buffer.from(randomPart, "base64url");
  if (
    decoded.length !== REFRESH_CREDENTIAL_RANDOM_BYTES ||
    decoded.toString("base64url") !== randomPart
  ) {
    return invalidCredential();
  }

  return { tokenHashKeyVersion: keyVersion };
}

export function generateRefreshCredential(keyring: RefreshHmacKeyring): GeneratedRefreshCredential {
  const tokenHashKeyVersion = keyring.currentVersion;
  const key = keyring.keyForVersion(tokenHashKeyVersion);
  if (!key) return invalidCredential();
  const randomPart = randomBytes(REFRESH_CREDENTIAL_RANDOM_BYTES).toString("base64url");
  const credential = `${REFRESH_CREDENTIAL_FORMAT_VERSION}.k${tokenHashKeyVersion}.${randomPart}`;
  return {
    credential,
    tokenHash: hashCredential(credential, key),
    tokenHashKeyVersion,
  };
}

export function parseAndHashPresentedRefreshCredential(
  rawCredential: unknown,
  keyring: RefreshHmacKeyring,
): RefreshCredentialHash {
  const parsed = parseRefreshCredential(rawCredential);
  const key = keyring.keyForVersion(parsed.tokenHashKeyVersion);
  if (!key || typeof rawCredential !== "string") return invalidCredential();
  return {
    tokenHash: hashCredential(rawCredential, key),
    tokenHashKeyVersion: parsed.tokenHashKeyVersion,
  };
}
