import type { AuthPrincipal } from "@barrels/contracts";

export interface AuthSession {
  principal: AuthPrincipal;
  token: string;
}

export interface AuthStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
  setItem(key: string, value: string): void;
}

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

export async function restoreStoredAuthSession(
  storage: AuthStorage,
  getMe: (token: string) => Promise<AuthPrincipal>,
): Promise<AuthSession | null> {
  const token = storage.getItem(tokenKey);
  if (!token) {
    clearStoredAuthSession(storage);
    return null;
  }

  try {
    const principal = await getMe(token);
    const session = { principal, token };
    saveStoredAuthSession(storage, session);
    return session;
  } catch {
    clearStoredAuthSession(storage);
    return null;
  }
}
