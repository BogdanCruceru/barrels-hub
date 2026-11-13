import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { RenewableAuthClient } from "./renewable-auth-client";
import {
  type RenewableAuthChannel,
  RenewableAuthCoordinator,
  type RenewableAuthLockManager,
  RenewableAuthSessionInvalidatedError,
} from "./renewable-auth-coordinator";

const firstSessionId = "11111111-1111-4111-8111-111111111111";
const secondSessionId = "22222222-2222-4222-8222-222222222222";

function accessToken(sessionId: string, marker: string): string {
  const payload = btoa(JSON.stringify({ marker, sid: sessionId }))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `header.${payload}.signature`;
}

const firstToken = accessToken(firstSessionId, "first");
const secondToken = accessToken(firstSessionId, "second");
const newSessionToken = accessToken(secondSessionId, "new-session");

class TestChannel implements RenewableAuthChannel {
  readonly listeners = new Set<(event: { data: unknown }) => void>();

  constructor(readonly bus: TestChannelBus) {}

  addEventListener(_type: "message", listener: (event: { data: unknown }) => void): void {
    this.listeners.add(listener);
  }

  close(): void {
    this.bus.channels.delete(this);
    this.listeners.clear();
  }

  postMessage(message: unknown): void {
    this.bus.broadcast(message, this);
  }

  removeEventListener(_type: "message", listener: (event: { data: unknown }) => void): void {
    this.listeners.delete(listener);
  }

  deliver(message: unknown): void {
    for (const listener of this.listeners) listener({ data: message });
  }
}

class TestChannelBus {
  readonly channels = new Set<TestChannel>();

  constructor(readonly deliveryDelayMs = 0) {}

  open(): TestChannel {
    const channel = new TestChannel(this);
    this.channels.add(channel);
    return channel;
  }

  broadcast(message: unknown, sender?: TestChannel): void {
    for (const channel of this.channels) {
      if (channel === sender) continue;
      if (this.deliveryDelayMs > 0) {
        setTimeout(() => channel.deliver(message), this.deliveryDelayMs);
      } else {
        channel.deliver(message);
      }
    }
  }
}

class TestLockManager implements RenewableAuthLockManager {
  #tail: Promise<void> = Promise.resolve();

  request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(callback);
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

function dependencies() {
  return {
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
  };
}

function coordinatedClient(
  bus: TestChannelBus,
  api: ReturnType<typeof dependencies>,
  options: {
    conflictWaitMs?: number;
    lockHandoffWaitMs?: number;
    locks?: RenewableAuthLockManager | null;
    senderId: string;
  },
): RenewableAuthClient {
  return new RenewableAuthClient(api, {
    coordinator: new RenewableAuthCoordinator({
      channel: bus.open(),
      conflictWaitMs: options.conflictWaitMs,
      lockHandoffWaitMs: options.lockHandoffWaitMs,
      locks: options.locks,
      senderId: options.senderId,
    }),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("renewable cross-tab auth coordination", () => {
  it("serializes two tab refreshes and lets the waiter adopt the peer token", async () => {
    const bus = new TestChannelBus(1);
    const locks = new TestLockManager();
    const firstApi = dependencies();
    const secondApi = dependencies();
    firstApi.refresh.mockResolvedValue({ accessToken: firstToken });
    secondApi.refresh.mockResolvedValue({ accessToken: secondToken });
    const first = coordinatedClient(bus, firstApi, {
      lockHandoffWaitMs: 10,
      locks,
      senderId: "first-tab",
    });
    const second = coordinatedClient(bus, secondApi, {
      lockHandoffWaitMs: 10,
      locks,
      senderId: "second-tab",
    });

    await expect(Promise.all([first.bootstrap(), second.bootstrap()])).resolves.toEqual([
      firstToken,
      firstToken,
    ]);

    expect(firstApi.refresh).toHaveBeenCalledTimes(1);
    expect(secondApi.refresh).not.toHaveBeenCalled();
    expect(first.token).toBe(firstToken);
    expect(second.token).toBe(firstToken);
  });

  it("does not rotate again for a rejection carrying an older token", async () => {
    const bus = new TestChannelBus();
    const locks = new TestLockManager();
    const firstApi = dependencies();
    const secondApi = dependencies();
    firstApi.refresh.mockResolvedValue({ accessToken: firstToken });
    const first = coordinatedClient(bus, firstApi, { locks, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, { locks, senderId: "second-tab" });
    await Promise.all([first.bootstrap(), second.bootstrap()]);

    await expect(second.renewRejectedToken("older.access.token")).resolves.toBe(firstToken);
    expect(firstApi.refresh).toHaveBeenCalledTimes(1);
    expect(secondApi.refresh).not.toHaveBeenCalled();
  });

  it("recovers a concurrent 409 from a peer success without a duplicate retry", async () => {
    const bus = new TestChannelBus();
    const firstApi = dependencies();
    const secondApi = dependencies();
    let resolveFirst: ((result: { accessToken: string }) => void) | undefined;
    firstApi.refresh.mockReturnValue(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );
    secondApi.refresh.mockRejectedValue(new ApiError("Conflict", 409, "auth_refresh_conflict"));
    const first = coordinatedClient(bus, firstApi, { locks: null, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, {
      conflictWaitMs: 50,
      locks: null,
      senderId: "second-tab",
    });

    const winningRefresh = first.bootstrap();
    const conflictingRefresh = second.bootstrap();
    await Promise.resolve();
    resolveFirst?.({ accessToken: firstToken });

    await expect(Promise.all([winningRefresh, conflictingRefresh])).resolves.toEqual([
      firstToken,
      firstToken,
    ]);
    expect(firstApi.refresh).toHaveBeenCalledTimes(1);
    expect(secondApi.refresh).toHaveBeenCalledTimes(1);
  });

  it("bounds a 409 without peer recovery and permits a later fresh attempt", async () => {
    vi.useFakeTimers();
    const api = dependencies();
    const conflict = new ApiError("Conflict", 409, "auth_refresh_conflict");
    api.refresh.mockRejectedValueOnce(conflict).mockResolvedValueOnce({ accessToken: secondToken });
    const client = new RenewableAuthClient(api, {
      coordinator: new RenewableAuthCoordinator({
        channel: null,
        conflictWaitMs: 20,
        locks: null,
        senderId: "only-tab",
      }),
    });

    const first = client.bootstrap();
    const firstAssertion = expect(first).rejects.toBe(conflict);
    await vi.advanceTimersByTimeAsync(20);
    await firstAssertion;
    await expect(client.bootstrap()).resolves.toBe(secondToken);
    expect(api.refresh).toHaveBeenCalledTimes(2);
  });

  it("does not invalidate either tab on 503 and resets the local single-flight", async () => {
    const bus = new TestChannelBus();
    const firstApi = dependencies();
    const secondApi = dependencies();
    firstApi.refresh
      .mockRejectedValueOnce(new ApiError("Unavailable", 503, "auth_verification_unavailable"))
      .mockResolvedValueOnce({ accessToken: secondToken });
    const first = coordinatedClient(bus, firstApi, { locks: null, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, { locks: null, senderId: "second-tab" });
    first.adoptToken(firstToken);
    second.adoptToken(firstToken);

    await expect(first.bootstrap()).rejects.toMatchObject({ status: 503 });
    expect(first.token).toBe(firstToken);
    expect(second.token).toBe(firstToken);

    await expect(first.bootstrap()).resolves.toBe(secondToken);
    expect(firstApi.refresh).toHaveBeenCalledTimes(2);
  });

  it("broadcasts definitive 401 invalidation and clears peer memory", async () => {
    const bus = new TestChannelBus();
    const firstApi = dependencies();
    const secondApi = dependencies();
    firstApi.refresh.mockRejectedValue(new ApiError("Invalid", 401, "auth_invalid"));
    const first = coordinatedClient(bus, firstApi, { locks: null, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, { locks: null, senderId: "second-tab" });
    first.adoptToken(firstToken);
    second.adoptToken(firstToken);

    await expect(first.bootstrap()).rejects.toMatchObject({ status: 401 });
    expect(first.token).toBeNull();
    expect(second.token).toBeNull();
    expect(secondApi.refresh).not.toHaveBeenCalled();
  });

  it("broadcasts only a confirmed logout", async () => {
    const bus = new TestChannelBus();
    const locks = new TestLockManager();
    const firstApi = dependencies();
    const secondApi = dependencies();
    const first = coordinatedClient(bus, firstApi, { locks, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, { locks, senderId: "second-tab" });
    first.adoptToken(firstToken);
    second.adoptToken(firstToken);

    await first.logout();

    expect(first.token).toBeNull();
    expect(second.token).toBeNull();
    expect(firstApi.logout).toHaveBeenCalledTimes(1);
  });

  it("retains both tabs when logout cannot be confirmed", async () => {
    const bus = new TestChannelBus();
    const firstApi = dependencies();
    const secondApi = dependencies();
    firstApi.logout.mockRejectedValue(new Error("network failure"));
    const first = coordinatedClient(bus, firstApi, { locks: null, senderId: "first-tab" });
    const second = coordinatedClient(bus, secondApi, { locks: null, senderId: "second-tab" });
    first.adoptToken(firstToken);
    second.adoptToken(firstToken);

    await expect(first.logout()).rejects.toThrow("network failure");
    expect(first.token).toBe(firstToken);
    expect(second.token).toBe(firstToken);
  });

  it("rejects stale success messages after logout and reauthentication", async () => {
    const bus = new TestChannelBus();
    const api = dependencies();
    api.login.mockResolvedValue({
      accessToken: newSessionToken,
      principal: {
        displayName: "Synthetic Staff",
        locationIds: [],
        roles: ["STAFF"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      },
    });
    const client = coordinatedClient(bus, api, { locks: null, senderId: "current-tab" });
    bus.broadcast({
      accessToken: firstToken,
      generation: 1,
      senderId: "peer-tab",
      type: "refresh_succeeded",
      version: 1,
    });
    expect(client.token).toBe(firstToken);

    bus.broadcast({
      generation: 2,
      senderId: "peer-tab",
      sessionId: firstSessionId,
      type: "session_invalidated",
      version: 1,
    });
    await client.login({ pin: "2468", username: "staff.pub" });
    bus.broadcast({
      accessToken: firstToken,
      generation: 3,
      senderId: "peer-tab",
      type: "refresh_succeeded",
      version: 1,
    });
    bus.broadcast({
      accessToken: firstToken,
      generation: 1,
      senderId: "different-peer",
      type: "refresh_succeeded",
      version: 1,
    });

    expect(client.token).toBe(newSessionToken);
  });

  it("does not resurrect a refresh that finishes after peer invalidation", async () => {
    const bus = new TestChannelBus();
    const api = dependencies();
    let resolveRefresh: ((result: { accessToken: string }) => void) | undefined;
    api.refresh.mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const client = coordinatedClient(bus, api, { locks: null, senderId: "current-tab" });
    client.adoptToken(firstToken);

    const refresh = client.bootstrap();
    bus.broadcast({
      generation: 1,
      senderId: "peer-tab",
      sessionId: firstSessionId,
      type: "session_invalidated",
      version: 1,
    });
    resolveRefresh?.({ accessToken: secondToken });

    await expect(refresh).rejects.toBeInstanceOf(RenewableAuthSessionInvalidatedError);
    expect(client.token).toBeNull();
  });

  it("ignores malformed and unexpected channel messages", () => {
    const bus = new TestChannelBus();
    const client = coordinatedClient(bus, dependencies(), {
      locks: null,
      senderId: "current-tab",
    });

    bus.broadcast({ accessToken: "not-a-jwt", type: "refresh_succeeded", version: 1 });
    bus.broadcast({
      accessToken: firstToken,
      extra: true,
      generation: 1,
      senderId: "peer-tab",
      type: "refresh_succeeded",
      version: 1,
    });
    bus.broadcast("session_invalidated");

    expect(client.token).toBeNull();
  });

  it("falls back to same-tab single-flight when browser coordination APIs are absent", async () => {
    const api = dependencies();
    api.refresh.mockResolvedValue({ accessToken: firstToken });
    const client = new RenewableAuthClient(api, {
      coordinator: new RenewableAuthCoordinator({
        channel: null,
        locks: null,
        senderId: "unsupported-browser-tab",
      }),
    });

    await expect(Promise.all([client.bootstrap(), client.bootstrap()])).resolves.toEqual([
      firstToken,
      firstToken,
    ]);
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });
});
