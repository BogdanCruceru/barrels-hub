import type { AuthPrincipal } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import {
  type AuthStorage,
  clearStoredAuthSession,
  principalKey,
  restoreRenewableAuthSession,
  restoreStoredAuthSession,
  saveStoredAuthSession,
  tokenKey,
} from "./auth-session";

class MemoryStorage implements AuthStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const principal: AuthPrincipal = {
  displayName: "Staff Barrels Pub",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

function storedSession(storage: AuthStorage, token = "retained-token"): void {
  saveStoredAuthSession(storage, { principal, token });
}

describe("stored auth session", () => {
  it("stores a successful login session", () => {
    const storage = new MemoryStorage();

    saveStoredAuthSession(storage, { principal, token: "valid-token" });

    expect(storage.getItem(tokenKey)).toBe("valid-token");
    expect(JSON.parse(storage.getItem(principalKey) ?? "null")).toEqual(principal);
  });

  it("clears the session on logout", () => {
    const storage = new MemoryStorage();
    storedSession(storage, "valid-token");

    clearStoredAuthSession(storage);

    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("removes an orphaned principal when no token is stored", async () => {
    const storage = new MemoryStorage();
    storage.setItem(principalKey, JSON.stringify(principal));
    const getMe = vi.fn();

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      status: "unauthenticated",
    });
    expect(getMe).not.toHaveBeenCalled();
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("keeps a valid saved token only after /me confirms a structurally valid principal", async () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, {
      principal: { ...principal, displayName: "Nume vechi" },
      token: "valid-token",
    });
    const getMe = vi.fn().mockResolvedValue(principal);

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      session: { principal, token: "valid-token" },
      status: "authenticated",
    });
    expect(JSON.parse(storage.getItem(principalKey) ?? "null")).toEqual(principal);
  });

  it("clears both keys only for a 401 auth_invalid response", async () => {
    const storage = new MemoryStorage();
    storedSession(storage);
    const getMe = vi
      .fn()
      .mockRejectedValue(new ApiError("Sesiunea nu este validă.", 401, "auth_invalid"));

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      status: "unauthenticated",
    });
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it.each([
    [new TypeError("Failed to fetch"), "network"],
    [new ApiError("Forbidden", 403), "forbidden"],
    [new ApiError("Server error", 500), "unexpected"],
    [
      new ApiError(
        "Verificarea sesiunii nu este disponibilă temporar.",
        503,
        "auth_verification_unavailable",
      ),
      "verification_unavailable",
    ],
    [new ApiError("Unauthorized proxy response", 401), "unexpected"],
  ] as const)("preserves credentials and fails closed for %s", async (error, reason) => {
    const storage = new MemoryStorage();
    storedSession(storage);
    const getMe = vi.fn().mockRejectedValue(error);

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      reason,
      status: "temporarily_unavailable",
    });
    expect(storage.getItem(tokenKey)).toBe("retained-token");
    expect(JSON.parse(storage.getItem(principalKey) ?? "null")).toEqual(principal);
  });

  it("preserves credentials and fails closed for a malformed successful /me response", async () => {
    const storage = new MemoryStorage();
    storedSession(storage);
    const getMe = vi.fn().mockResolvedValue({ displayName: "Incomplete" });

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      reason: "unexpected",
      status: "temporarily_unavailable",
    });
    expect(storage.getItem(tokenKey)).toBe("retained-token");
    expect(storage.getItem(principalKey)).not.toBeNull();
  });

  it("reuses the retained token when a temporary failure is retried successfully", async () => {
    const storage = new MemoryStorage();
    storedSession(storage);
    const getMe = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(principal);

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toMatchObject({
      status: "temporarily_unavailable",
    });
    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toMatchObject({
      session: { token: "retained-token" },
      status: "authenticated",
    });
    expect(getMe).toHaveBeenNthCalledWith(1, "retained-token");
    expect(getMe).toHaveBeenNthCalledWith(2, "retained-token");
  });

  it("clears the retained token when retry positively establishes auth_invalid", async () => {
    const storage = new MemoryStorage();
    storedSession(storage);
    const getMe = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new ApiError("Invalid", 401, "auth_invalid"));

    await restoreStoredAuthSession(storage, getMe);
    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      status: "unauthenticated",
    });
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });
});

describe("renewable auth restoration", () => {
  it("bootstraps from the HttpOnly-backed refresh flow and removes legacy persistence", async () => {
    const storage = new MemoryStorage();
    storage.setItem(principalKey, JSON.stringify(principal));
    const refresh = vi.fn().mockResolvedValue("renewable-token");
    const getMe = vi.fn().mockResolvedValue(principal);

    await expect(restoreRenewableAuthSession(storage, refresh, getMe)).resolves.toEqual({
      session: { principal, token: "renewable-token" },
      status: "authenticated",
    });
    expect(getMe).toHaveBeenCalledWith("renewable-token");
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("migrates an existing verified legacy session before attempting refresh", async () => {
    const storage = new MemoryStorage();
    storedSession(storage, "legacy-token");
    const refresh = vi.fn();
    const getMe = vi.fn().mockResolvedValue(principal);

    await expect(restoreRenewableAuthSession(storage, refresh, getMe)).resolves.toEqual({
      session: { principal, token: "legacy-token" },
      status: "authenticated",
    });
    expect(getMe).toHaveBeenCalledWith("legacy-token");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("continues to renewable bootstrap after a stored legacy token is confirmed invalid", async () => {
    const storage = new MemoryStorage();
    storedSession(storage, "invalid-legacy-token");
    const refresh = vi.fn().mockResolvedValue("renewable-token");
    const getMe = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("Invalid", 401, "auth_invalid"))
      .mockResolvedValueOnce(principal);

    await expect(restoreRenewableAuthSession(storage, refresh, getMe)).resolves.toEqual({
      session: { principal, token: "renewable-token" },
      status: "authenticated",
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(getMe).toHaveBeenNthCalledWith(2, "renewable-token");
  });

  it("does not downgrade after the renewable server rejects its browser credential", async () => {
    const storage = new MemoryStorage();
    const refresh = vi.fn().mockRejectedValue(new ApiError("Invalid", 401, "auth_invalid"));
    const getMe = vi.fn();

    await expect(restoreRenewableAuthSession(storage, refresh, getMe)).resolves.toEqual({
      status: "unauthenticated",
    });
    expect(getMe).not.toHaveBeenCalled();
  });

  it.each([
    [new TypeError("Failed to fetch"), "network"],
    [new ApiError("Unavailable", 503, "auth_verification_unavailable"), "verification_unavailable"],
    [new ApiError("Dormant server", 404, "renewable_sessions_unavailable"), "unexpected"],
  ] as const)(
    "fails closed without falling back on an indeterminate refresh error",
    async (error, reason) => {
      const storage = new MemoryStorage();
      storage.setItem(principalKey, JSON.stringify(principal));
      const getMe = vi.fn();

      await expect(
        restoreRenewableAuthSession(storage, vi.fn().mockRejectedValue(error), getMe),
      ).resolves.toEqual({ reason, status: "temporarily_unavailable" });
      expect(getMe).not.toHaveBeenCalled();
      expect(storage.getItem(principalKey)).not.toBeNull();
    },
  );
});
