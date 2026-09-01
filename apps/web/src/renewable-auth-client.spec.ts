import { describe, expect, it, vi } from "vitest";
import { RenewableAuthClient } from "./renewable-auth-client";

function dependencies() {
  return {
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
  };
}

describe("RenewableAuthClient", () => {
  it("keeps the access token in memory after marked login", async () => {
    const api = dependencies();
    const result = {
      accessToken: "renewable-token",
      principal: {
        displayName: "Staff",
        locationIds: [],
        roles: ["STAFF" as const],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
    };
    api.login.mockResolvedValue(result);
    const client = new RenewableAuthClient(api);

    await expect(client.login({ pin: "2468", username: "staff.pub" })).resolves.toEqual(result);
    expect(client.token).toBe("renewable-token");
  });

  it("single-flights concurrent local refreshes", async () => {
    const api = dependencies();
    let resolveRefresh: ((value: { accessToken: string }) => void) | undefined;
    api.refresh.mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const client = new RenewableAuthClient(api);

    const first = client.bootstrap();
    const second = client.bootstrap();
    expect(api.refresh).toHaveBeenCalledTimes(1);

    resolveRefresh?.({ accessToken: "fresh-token" });
    await expect(Promise.all([first, second])).resolves.toEqual(["fresh-token", "fresh-token"]);
    expect(client.token).toBe("fresh-token");
  });

  it("reuses the current token for a delayed rejection of an older token", async () => {
    const api = dependencies();
    api.refresh.mockResolvedValue({ accessToken: "fresh-token" });
    const client = new RenewableAuthClient(api);
    await client.bootstrap();

    await expect(client.renewRejectedToken("older-token")).resolves.toBe("fresh-token");
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  it("waits for local refresh before current-device logout and clears only after success", async () => {
    const api = dependencies();
    let resolveRefresh: ((value: { accessToken: string }) => void) | undefined;
    api.refresh.mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const client = new RenewableAuthClient(api);
    const refresh = client.bootstrap();
    const logout = client.logout();

    expect(api.logout).not.toHaveBeenCalled();
    resolveRefresh?.({ accessToken: "fresh-token" });
    await refresh;
    await logout;

    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(client.token).toBeNull();
  });

  it("retains the in-memory token when logout is not confirmed", async () => {
    const api = dependencies();
    api.refresh.mockResolvedValue({ accessToken: "current-token" });
    api.logout.mockRejectedValue(new Error("temporary failure"));
    const client = new RenewableAuthClient(api);
    await client.bootstrap();

    await expect(client.logout()).rejects.toThrow("temporary failure");
    expect(client.token).toBe("current-token");
  });
});
