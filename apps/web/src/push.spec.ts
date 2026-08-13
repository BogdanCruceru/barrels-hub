import { afterEach, describe, expect, it, vi } from "vitest";
import { savePushSubscription } from "./api";
import { syncExistingPushSubscription } from "./push";

vi.mock("./api", () => ({
  getPushConfiguration: vi.fn(),
  savePushSubscription: vi.fn(),
}));

describe("push subscriptions", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("reassigns an existing browser subscription to the signed-in user", async () => {
    const subscription = {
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
    vi.stubGlobal("window", { Notification: notificationApi });
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        ready: Promise.resolve({ pushManager: { getSubscription } }),
      },
    });

    await expect(syncExistingPushSubscription("staff-token")).resolves.toBe(true);

    expect(getSubscription).toHaveBeenCalledOnce();
    expect(savePushSubscription).toHaveBeenCalledWith(
      "staff-token",
      expect.objectContaining({ endpoint: "https://push.example.test/subscription" }),
    );
  });
});
