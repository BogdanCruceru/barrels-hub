import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { RenewableAuthClient } from "./renewable-auth-client";
import { RenewableAuthCoordinator } from "./renewable-auth-coordinator";

afterEach(() => vi.unstubAllGlobals());

function dependencies() {
  return {
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
  };
}

function isolatedCoordinator(): RenewableAuthCoordinator {
  return new RenewableAuthCoordinator({
    channel: null,
    conflictWaitMs: 1,
    locks: null,
    senderId: crypto.randomUUID(),
  });
}

function clientWith(
  api: ReturnType<typeof dependencies>,
  coordinator = isolatedCoordinator(),
): RenewableAuthClient {
  return new RenewableAuthClient(api, { coordinator });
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
    const client = clientWith(api);

    await expect(client.login({ pin: "2468", username: "staff.pub" })).resolves.toEqual(result);
    expect(client.token).toBe("renewable-token");
  });

  it("propagates a pilot cohort rejection without retaining a token or retrying login", async () => {
    const api = dependencies();
    api.login.mockRejectedValue(
      new ApiError("Renewable unavailable", 404, "renewable_sessions_unavailable"),
    );
    const client = clientWith(api);

    await expect(client.login({ pin: "2468", username: "staff.pub" })).rejects.toMatchObject({
      stableCode: "renewable_sessions_unavailable",
      status: 404,
    });
    expect(api.login).toHaveBeenCalledOnce();
    expect(client.token).toBeNull();
  });

  it("single-flights concurrent local refreshes", async () => {
    const api = dependencies();
    let resolveRefresh: ((value: { accessToken: string }) => void) | undefined;
    api.refresh.mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const client = clientWith(api);

    const first = client.bootstrap();
    const second = client.bootstrap();
    expect(api.refresh).toHaveBeenCalledTimes(1);

    resolveRefresh?.({ accessToken: "fresh-token" });
    await expect(Promise.all([first, second])).resolves.toEqual(["fresh-token", "fresh-token"]);
    expect(client.token).toBe("fresh-token");
  });

  it("propagates a real HTTP refresh conflict without retry or legacy downgrade", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "auth_refresh_conflict" }), {
          headers: { "Content-Type": "application/json" },
          status: 409,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: "fresh-after-conflict" }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = new RenewableAuthClient(undefined, { coordinator: isolatedCoordinator() });
    client.adoptToken("current-access-token");

    const conflict = await client.bootstrap().catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(ApiError);
    expect(conflict).toMatchObject({
      stableCode: "auth_refresh_conflict",
      status: 409,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/auth/refresh");
    expect(client.token).toBe("current-access-token");

    await expect(client.bootstrap()).resolves.toBe("fresh-after-conflict");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/auth/refresh");
    expect(client.token).toBe("fresh-after-conflict");
  });

  it("starts a new HTTP refresh after a failed single-flight attempt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "auth_verification_unavailable" }), {
          headers: { "Content-Type": "application/json" },
          status: 503,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: "recovered-token" }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = new RenewableAuthClient(undefined, { coordinator: isolatedCoordinator() });

    const unavailable = await client.bootstrap().catch((error: unknown) => error);
    expect(unavailable).toBeInstanceOf(ApiError);
    expect(unavailable).toMatchObject({
      stableCode: "auth_verification_unavailable",
      status: 503,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(client.bootstrap()).resolves.toBe("recovered-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(client.token).toBe("recovered-token");
  });

  it("reuses the current token for a delayed rejection of an older token", async () => {
    const api = dependencies();
    api.refresh.mockResolvedValue({ accessToken: "fresh-token" });
    const client = clientWith(api);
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
    const client = clientWith(api);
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
    const client = clientWith(api);
    await client.bootstrap();

    await expect(client.logout()).rejects.toThrow("temporary failure");
    expect(client.token).toBe("current-token");
  });
});
