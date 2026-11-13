import { type AuthPrincipal, roleCodes } from "@barrels/contracts";
import { ApiError } from "./api";

export interface AuthSession {
  principal: AuthPrincipal;
  token: string;
}

export interface AuthStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
  setItem(key: string, value: string): void;
}

export type AuthStatus =
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "temporarily_unavailable";

export type AuthUnavailableReason =
  | "network"
  | "verification_unavailable"
  | "forbidden"
  | "unexpected";

export type AuthSessionRestoration =
  | { session: AuthSession; status: "authenticated" }
  | { status: "unauthenticated" }
  | { reason: AuthUnavailableReason; status: "temporarily_unavailable" };

export const tokenKey = "barrels.accessToken";
export const principalKey = "barrels.principal";

export function clearStoredAuthSession(storage: AuthStorage): void {
  storage.removeItem(tokenKey);
  storage.removeItem(principalKey);
}

export function saveStoredAuthSession(storage: AuthStorage, session: AuthSession): void {
  storage.setItem(tokenKey, session.token);
  storage.setItem(principalKey, JSON.stringify(session.principal));
}

const validRoles = new Set<string>(roleCodes);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isAuthPrincipal(value: unknown): value is AuthPrincipal {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.userId === "string" &&
    candidate.userId.length > 0 &&
    typeof candidate.displayName === "string" &&
    candidate.displayName.length > 0 &&
    isStringArray(candidate.locationIds) &&
    isStringArray(candidate.roles) &&
    candidate.roles.length > 0 &&
    candidate.roles.every((role) => validRoles.has(role))
  );
}

export function authUnavailableReason(error: unknown): AuthUnavailableReason {
  if (error instanceof TypeError) return "network";
  if (!(error instanceof ApiError)) return "unexpected";
  if (error.status === 403) return "forbidden";
  if (error.status === 503 && error.stableCode === "auth_verification_unavailable") {
    return "verification_unavailable";
  }
  return "unexpected";
}

export async function restoreStoredAuthSession(
  storage: AuthStorage,
  getMe: (token: string) => Promise<AuthPrincipal>,
): Promise<AuthSessionRestoration> {
  const token = storage.getItem(tokenKey);
  if (!token) {
    clearStoredAuthSession(storage);
    return { status: "unauthenticated" };
  }

  try {
    const principal = await getMe(token);
    if (!isAuthPrincipal(principal)) {
      return { reason: "unexpected", status: "temporarily_unavailable" };
    }
    const session = { principal, token };
    saveStoredAuthSession(storage, session);
    return { session, status: "authenticated" };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && error.stableCode === "auth_invalid") {
      clearStoredAuthSession(storage);
      return { status: "unauthenticated" };
    }
    return { reason: authUnavailableReason(error), status: "temporarily_unavailable" };
  }
}

export async function restoreRenewableAuthSession(
  storage: AuthStorage,
  refresh: () => Promise<string>,
  getMe: (token: string) => Promise<AuthPrincipal>,
): Promise<AuthSessionRestoration> {
  if (storage.getItem(tokenKey)) {
    const legacyRestoration = await restoreStoredAuthSession(storage, getMe);
    if (legacyRestoration.status !== "unauthenticated") return legacyRestoration;
  }

  let token: string;
  try {
    token = await refresh();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && error.stableCode === "auth_invalid") {
      clearStoredAuthSession(storage);
      return { status: "unauthenticated" };
    }
    return {
      reason: authUnavailableReason(error),
      status: "temporarily_unavailable",
    };
  }

  try {
    const principal = await getMe(token);
    if (!isAuthPrincipal(principal)) {
      return { reason: "unexpected", status: "temporarily_unavailable" };
    }
    clearStoredAuthSession(storage);
    return { session: { principal, token }, status: "authenticated" };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && error.stableCode === "auth_invalid") {
      clearStoredAuthSession(storage);
      return { status: "unauthenticated" };
    }
    return {
      reason: authUnavailableReason(error),
      status: "temporarily_unavailable",
    };
  }
}
