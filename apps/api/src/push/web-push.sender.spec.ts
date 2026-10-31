import { createECDH, randomBytes } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPushSubscription } from "./push-delivery.types";
import { WebPushSender } from "./web-push.sender";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", () => ({
  default: { sendNotification },
}));

const publicKey = createECDH("prime256v1").generateKeys().toString("base64url");
const privateKey = randomBytes(32).toString("base64url");
const subscription: StoredPushSubscription = {
  active: true,
  auth: randomBytes(16).toString("base64url"),
  endpoint: "https://push.example/device",
  expirationTime: null,
  id: "subscription-id",
  p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
};
const payload = {
  eventId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
  taskId: "67838862-429b-4c0c-a4c2-f6767fc57b82",
  type: "TASK_ASSIGNED",
  url: "/tasks?taskId=67838862-429b-4c0c-a4c2-f6767fc57b82",
  v: 1,
} as const;

describe("WebPushSender", () => {
  beforeEach(() => sendNotification.mockReset());

  it("passes a socket timeout for lock-coordinated cycle notifications", async () => {
    sendNotification.mockResolvedValue({ statusCode: 201 });
    const sender = new WebPushSender(new ConfigService({VAPID_PUBLIC_KEY:publicKey,VAPID_PRIVATE_KEY:privateKey,VAPID_SUBJECT:"mailto:synthetic@example.invalid"}));
    await sender.send(subscription,payload,300,10000);
    expect(sendNotification.mock.calls[0]![2]).toMatchObject({timeout:10000});
  });

  it("uses server-only VAPID configuration and sends the minimal payload", async () => {
    sendNotification.mockResolvedValue({ statusCode: 201 });
    const sender = new WebPushSender(
      new ConfigService({
        VAPID_PRIVATE_KEY: privateKey,
        VAPID_PUBLIC_KEY: publicKey,
        VAPID_SUBJECT: "mailto:push@barrels.example",
      }),
    );

    expect(() => sender.assertConfigured()).not.toThrow();
    await expect(sender.send(subscription, payload, 300)).resolves.toEqual({ statusCode: 201 });
    expect(sendNotification).toHaveBeenCalledWith(
      {
        endpoint: subscription.endpoint,
        expirationTime: null,
        keys: { auth: subscription.auth, p256dh: subscription.p256dh },
      },
      JSON.stringify(payload),
      {
        TTL: 300,
        urgency: "high",
        vapidDetails: {
          privateKey,
          publicKey,
          subject: "mailto:push@barrels.example",
        },
      },
    );
    expect(JSON.stringify(payload)).not.toContain(privateKey);
  });

  it.each([
    {},
    {
      VAPID_PRIVATE_KEY: "short",
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_SUBJECT: "mailto:push@barrels.example",
    },
    {
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_PUBLIC_KEY: "invalid",
      VAPID_SUBJECT: "mailto:push@barrels.example",
    },
    { VAPID_PRIVATE_KEY: privateKey, VAPID_PUBLIC_KEY: publicKey, VAPID_SUBJECT: "javascript:bad" },
  ])("fails closed for incomplete or invalid VAPID settings", (values) => {
    const sender = new WebPushSender(new ConfigService(values));
    expect(() => sender.assertConfigured()).toThrow(
      "Configurația server-side VAPID nu este validă.",
    );
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
