import { afterEach, describe, expect, it, vi } from "vitest";
import { getPushConfiguration, savePushSubscription } from "./api";
import { subscribeDeviceToPush, syncExistingPushSubscription } from "./push";

vi.mock("./api", () => ({
  getPushConfiguration: vi.fn(),
  savePushSubscription: vi.fn(),
  testPushNotification: vi.fn(),
}));

describe("push subscriptions", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("reassigns an existing browser subscription to the signed-in user", async () => {
    vi.mocked(getPushConfiguration).mockResolvedValue({ enabled: true, publicKey: "AQID" });
    const subscription = {
      options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
      toJSON: () => ({
        endpoint: "https://push.example.test/subscription",
        expirationTime: null,
        keys: {
          auth: "a".repeat(16),
          p256dh: "p".repeat(32),
        },
      }),
    };
    const getSubscription = vi.fn().mockResolvedValue(subscription);
    const notificationApi = { permission: "granted" };
    vi.stubGlobal("window", { Notification: notificationApi, atob: globalThis.atob });
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        ready: Promise.resolve({ pushManager: { getSubscription, subscribe: vi.fn() } }),
      },
    });

    await expect(syncExistingPushSubscription("staff-token")).resolves.toBe(true);

    expect(getSubscription).toHaveBeenCalledOnce();
    expect(savePushSubscription).toHaveBeenCalledWith(
      "staff-token",
      expect.objectContaining({ endpoint: "https://push.example.test/subscription" }),
    );
  });

  it("restores a missing subscription when notification permission is already granted", async () => {
    vi.mocked(getPushConfiguration).mockResolvedValue({ enabled: true, publicKey: "AQID" });
    const restoredSubscription = {
      toJSON: () => ({
        endpoint: "https://push.example.test/restored",
        expirationTime: null,
        keys: { auth: "a".repeat(16), p256dh: "p".repeat(32) },
      }),
    };
    const getSubscription = vi.fn().mockResolvedValue(null);
    const subscribe = vi.fn().mockResolvedValue(restoredSubscription);
    const notificationApi = { permission: "granted" };
    vi.stubGlobal("window", { Notification: notificationApi, atob: globalThis.atob });
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        ready: Promise.resolve({ pushManager: { getSubscription, subscribe } }),
      },
    });

    await expect(syncExistingPushSubscription("staff-token")).resolves.toBe(true);

    expect(subscribe).toHaveBeenCalledWith({
      applicationServerKey: new Uint8Array([1, 2, 3]).buffer,
      userVisibleOnly: true,
    });
    expect(savePushSubscription).toHaveBeenCalledWith(
      "staff-token",
      expect.objectContaining({ endpoint: "https://push.example.test/restored" }),
    );
  });

  it("renews the browser subscription when alerts are activated manually", async () => {
    vi.mocked(getPushConfiguration).mockResolvedValue({ enabled: true, publicKey: "AQID" });
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const currentSubscription = {
      options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
      unsubscribe,
    };
    const renewedSubscription = {
      toJSON: () => ({
        endpoint: "https://push.example.test/renewed",
        expirationTime: null,
        keys: { auth: "a".repeat(16), p256dh: "p".repeat(32) },
      }),
    };
    const subscribe = vi.fn().mockResolvedValue(renewedSubscription);
    vi.stubGlobal("window", { atob: globalThis.atob });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(currentSubscription),
            subscribe,
          },
        }),
      },
    });

    await subscribeDeviceToPush("staff-token");

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledOnce();
    expect(savePushSubscription).toHaveBeenCalledWith(
      "staff-token",
      expect.objectContaining({ endpoint: "https://push.example.test/renewed" }),
    );
  });
});
