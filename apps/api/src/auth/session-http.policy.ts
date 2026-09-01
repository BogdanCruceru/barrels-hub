import type { SessionActivation } from "./session.activation";

export const RENEWABLE_SESSION_HEADER_NAME = "X-Barrels-Session";
export const RENEWABLE_SESSION_HEADER_VALUE = "renewable-v1";
export const REFRESH_COOKIE_NAME = "__Host-barrels_refresh";
export const INVALID_SESSION_HTTP_VALUE = "invalid_session_http_value";

export type HeaderValue = string | readonly string[] | undefined;

export interface RenewableSessionRequestPolicyInput {
  contentType: HeaderValue;
  method: unknown;
  origin: HeaderValue;
  secFetchSite: HeaderValue;
  sessionHeader: HeaderValue;
}

export type RenewableSessionRequestPolicyResult =
  | { status: "allowed" }
  | {
      reason: "content_type" | "fetch_site" | "method" | "origin" | "session_header";
      status: "rejected";
    };

export interface RefreshCookieLifetime {
  absoluteExpiresAt: Date | string;
  idleExpiresAt: Date | string;
  now: Date | string;
  tokenExpiresAt: Date | string;
}

export type ParseRefreshCookieResult =
  | { status: "missing" }
  | { status: "invalid" }
  | { credential: RefreshCookieValue; status: "found" };

export class InvalidSessionHttpValueError extends Error {
  readonly code = INVALID_SESSION_HTTP_VALUE;

  constructor() {
    super(INVALID_SESSION_HTTP_VALUE);
    this.name = "InvalidSessionHttpValueError";
  }
}

export class RefreshCookieValue {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }
}

const jsonContentTypePattern = /^application\/json(?:\s*;\s*charset=utf-8)?$/iu;
const cookieNamePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u;
const cookieValuePattern = /^[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/u;
const refreshCookieValuePattern = /^[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/u;
const clearedCookieExpiry = "Thu, 01 Jan 1970 00:00:00 GMT";

function scalarHeader(value: HeaderValue): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function evaluateRenewableSessionRequest(
  input: RenewableSessionRequestPolicyInput,
  activation: Pick<SessionActivation, "isAllowedOrigin">,
): RenewableSessionRequestPolicyResult {
  if (input.method !== "POST") return { reason: "method", status: "rejected" };

  const origin = scalarHeader(input.origin);
  if (!origin || !activation.isAllowedOrigin(origin)) {
    return { reason: "origin", status: "rejected" };
  }

  if (scalarHeader(input.sessionHeader) !== RENEWABLE_SESSION_HEADER_VALUE) {
    return { reason: "session_header", status: "rejected" };
  }

  const contentType = scalarHeader(input.contentType);
  if (!contentType || !jsonContentTypePattern.test(contentType)) {
    return { reason: "content_type", status: "rejected" };
  }

  if (input.secFetchSite !== undefined && scalarHeader(input.secFetchSite) !== "same-origin") {
    return { reason: "fetch_site", status: "rejected" };
  }

  return { status: "allowed" };
}

function milliseconds(value: Date | string): number {
  const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(parsed)) throw new InvalidSessionHttpValueError();
  return parsed;
}

function cookieAttributes(maxAge: number, expires: string): string {
  return `Max-Age=${maxAge}; Expires=${expires}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function serializeRefreshCookie(
  rawCredential: string,
  lifetime: RefreshCookieLifetime,
): string {
  if (!refreshCookieValuePattern.test(rawCredential)) {
    throw new InvalidSessionHttpValueError();
  }

  const tokenExpiresAt = milliseconds(lifetime.tokenExpiresAt);
  const idleExpiresAt = milliseconds(lifetime.idleExpiresAt);
  const absoluteExpiresAt = milliseconds(lifetime.absoluteExpiresAt);
  const now = milliseconds(lifetime.now);
  if (tokenExpiresAt > idleExpiresAt || tokenExpiresAt > absoluteExpiresAt) {
    throw new InvalidSessionHttpValueError();
  }

  const maxAge = Math.max(0, Math.floor((tokenExpiresAt - now) / 1_000));
  const expires = new Date(tokenExpiresAt).toUTCString();
  return `${REFRESH_COOKIE_NAME}=${rawCredential}; ${cookieAttributes(maxAge, expires)}`;
}

export function serializeClearedRefreshCookie(): string {
  return `${REFRESH_COOKIE_NAME}=; ${cookieAttributes(0, clearedCookieExpiry)}`;
}

export function parseRefreshCookieHeader(cookieHeader: HeaderValue): ParseRefreshCookieResult {
  if (cookieHeader === undefined || cookieHeader === "") return { status: "missing" };
  if (typeof cookieHeader !== "string") return { status: "invalid" };

  let refreshValue: string | undefined;
  for (const segment of cookieHeader.split(";")) {
    const cookie = segment.trim();
    if (!cookie) return { status: "invalid" };
    const separator = cookie.indexOf("=");
    if (separator <= 0) return { status: "invalid" };

    const name = cookie.slice(0, separator);
    const value = cookie.slice(separator + 1);
    if (!cookieNamePattern.test(name) || !cookieValuePattern.test(value)) {
      return { status: "invalid" };
    }
    if (name !== REFRESH_COOKIE_NAME) continue;
    if (refreshValue !== undefined) return { status: "invalid" };
    refreshValue = value;
  }

  return refreshValue === undefined
    ? { status: "missing" }
    : { credential: new RefreshCookieValue(refreshValue), status: "found" };
}

export function renewableAuthResponseHeaders(): Readonly<Record<string, string>> {
  return Object.freeze({
    "Cache-Control": "no-store",
    Pragma: "no-cache",
  });
}
