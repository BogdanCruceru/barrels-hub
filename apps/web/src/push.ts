import type { PushSubscriptionInput } from "@barrels/contracts";
import { getPushConfiguration, savePushSubscription } from "./api";

function base64UrlToArrayBuffer(value: string): ArrayBuffer {
  const normalized = `${value.replace(/-/g, "+").replace(/_/g, "/")}${"=".repeat(
    (4 - (value.length % 4)) % 4,
  )}`;
  const binary = window.atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function toPushSubscriptionInput(subscription: PushSubscription): PushSubscriptionInput {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.auth || !json.keys.p256dh) {
    throw new Error("Telefonul nu a furnizat un abonament valid pentru notificări.");
  }
  return {
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: { auth: json.keys.auth, p256dh: json.keys.p256dh },
  };
}

export async function subscribeDeviceToPush(token: string): Promise<void> {
  const configuration = await getPushConfiguration(token);
  if (!configuration.enabled || !configuration.publicKey) {
    throw new Error("Notificările push nu sunt încă pregătite pe server.");
  }
  if (!("serviceWorker" in navigator)) {
    throw new Error("Browserul acestui telefon nu suportă notificări push.");
  }

  const registration = await navigator.serviceWorker.ready;
  if (!("pushManager" in registration)) {
    throw new Error("Browserul acestui telefon nu suportă abonarea la notificări push.");
  }
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      applicationServerKey: base64UrlToArrayBuffer(configuration.publicKey),
      userVisibleOnly: true,
    }));
  await savePushSubscription(token, toPushSubscriptionInput(subscription));
}

export async function syncExistingPushSubscription(token: string): Promise<boolean> {
  if (
    !("Notification" in window) ||
    Notification.permission !== "granted" ||
    !("serviceWorker" in navigator)
  ) {
    return false;
  }

  const registration = await navigator.serviceWorker.ready;
  if (!("pushManager" in registration)) return false;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return false;

  await savePushSubscription(token, toPushSubscriptionInput(subscription));
  return true;
}
