import type { PushPayload } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import webPush from "web-push";
import { isValidVapidPublicKey } from "./push.service";
import type { PushProviderResult, PushSender, StoredPushSubscription } from "./push-delivery.types";

interface VapidDetails {
  privateKey: string;
  publicKey: string;
  subject: string;
}

function validSubject(value: string): boolean {
  if (value.startsWith("mailto:")) return /^mailto:[^\s@]+@[^\s@]+$/.test(value);
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validPrivateKey(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, "base64url").length === 32;
}

@Injectable()
export class WebPushSender implements PushSender {
  constructor(private readonly config: ConfigService) {}

  assertConfigured(): void {
    this.vapidDetails();
  }

  async send(
    subscription: StoredPushSubscription,
    payload: PushPayload,
    ttlSeconds: number,
    timeoutMs?: number,
  ): Promise<PushProviderResult> {
    const details = this.vapidDetails();
    const result = await webPush.sendNotification(
      {
        endpoint: subscription.endpoint,
        expirationTime: subscription.expirationTime
          ? new Date(subscription.expirationTime).getTime()
          : null,
        keys: { auth: subscription.auth, p256dh: subscription.p256dh },
      },
      JSON.stringify(payload),
      {
        TTL: ttlSeconds,
        ...(timeoutMs ? { timeout: timeoutMs } : {}),
        urgency: "high",
        vapidDetails: {
          privateKey: details.privateKey,
          publicKey: details.publicKey,
          subject: details.subject,
        },
      },
    );
    return { statusCode: result.statusCode };
  }

  private vapidDetails(): VapidDetails {
    const publicKey = this.config.get<string>("VAPID_PUBLIC_KEY", "").trim();
    const privateKey = this.config.get<string>("VAPID_PRIVATE_KEY", "").trim();
    const subject = this.config.get<string>("VAPID_SUBJECT", "").trim();
    if (
      !isValidVapidPublicKey(publicKey) ||
      !validPrivateKey(privateKey) ||
      !validSubject(subject)
    ) {
      throw new Error("Configurația server-side VAPID nu este validă.");
    }
    return { privateKey, publicKey, subject };
  }
}
