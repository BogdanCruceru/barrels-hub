import { afterEach, describe, expect, it, vi } from "vitest";
import { savePushSubscription } from "./api";

describe("API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts a successful response without a JSON body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      savePushSubscription("test-token", {
        endpoint: "https://push.example.test/subscription",
        keys: {
          auth: "a".repeat(16),
          p256dh: "p".repeat(32),
        },
      }),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
