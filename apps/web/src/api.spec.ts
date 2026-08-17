import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getManagerNotificationSummary,
  getTaskSummary,
  listLocations,
  login,
  setUnauthorizedHandler,
} from "./api";
import {
  clearStoredAuthSession,
  principalKey,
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

function unauthorizedResponse(): Response {
  return new Response(JSON.stringify({ message: "Sesiunea nu este validă." }), {
    headers: { "Content-Type": "application/json" },
    status: 401,
  });
}

afterEach(() => {
  setUnauthorizedHandler(undefined);
  vi.unstubAllGlobals();
});

describe("global API 401 handling", () => {
  it("invalidates the stored frontend session after an authenticated 401", async () => {
    const storage = new MemoryStorage();
    saveStoredAuthSession(storage, {
      principal: {
        displayName: "Staff Barrels Pub",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
      token: "expired-token",
    });
    const invalidate = vi.fn(() => clearStoredAuthSession(storage));
    setUnauthorizedHandler(invalidate);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(unauthorizedResponse()));

    await expect(listLocations("expired-token")).rejects.toThrow("Sesiunea nu este validă.");
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storage.getItem(principalKey)).toBeNull();
  });

  it("handles concurrent polling 401 responses once for the same token", async () => {
    const invalidate = vi.fn();
    setUnauthorizedHandler(invalidate);
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(unauthorizedResponse()));
    vi.stubGlobal("fetch", fetchMock);

    const results = await Promise.allSettled([
      getTaskSummary("expired-token"),
      getManagerNotificationSummary("expired-token"),
    ]);

    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});

describe("login API contract", () => {
  it("sends only username and PIN", async () => {
    const result = {
      accessToken: "test-token",
      principal: {
        displayName: "Staff Barrels Pub",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(result), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(login({ pin: "2468", username: "staff.pub" })).resolves.toEqual(result);
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({ pin: "2468", username: "staff.pub" });
  });
});
