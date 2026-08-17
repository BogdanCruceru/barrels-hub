import type { AuthPrincipal } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  clearStoredAuthSession,
  principalKey,
  restoreStoredAuthSession,
  saveStoredAuthSession,
  tokenKey,
  type AuthStorage,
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

describe("stored auth session", () => {
  it("stores a successful login session", () => {
    const storage = new MemoryStorage();

    saveStoredAuthSession(storage, { principal, token: "valid-token" });

    expect(storage.getItem(tokenKey)).toBe("valid-token");
    expect(JSON.parse(storage.getItem(principalKey) ?? "null")).toEqual(principal);
  });

  it("clears the session on logout", () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, { principal, token: "valid-token" });

    clearStoredAuthSession(storage);

    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("clears an invalid saved token when /me rejects it at startup", async () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, { principal, token: "expired-token" });
    const getMe = vi.fn().mockRejectedValue(new Error("Unauthorized"));

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toBeNull();
    expect(getMe).toHaveBeenCalledWith("expired-token");
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("keeps a valid saved token only after /me confirms the principal", async () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, { principal: { ...principal, displayName: "Nume vechi" }, token: "valid-token" });
    const getMe = vi.fn().mockResolvedValue(principal);

    await expect(restoreStoredAuthSession(storage, getMe)).resolves.toEqual({
      principal,
      token: "valid-token",
    });
    expect(JSON.parse(storage.getItem(principalKey) ?? "null")).toEqual(principal);
  });
});
