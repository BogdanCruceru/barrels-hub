import type { PushSubscriptionInput } from "@barrels/contracts";
import { getPushConfiguration, savePushSubscription, testPushNotification } from "./api";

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

function keysMatch(actual: ArrayBuffer | null, expected: ArrayBuffer): boolean {
  if (!actual || actual.byteLength !== expected.byteLength) return false;
  const actualBytes = new Uint8Array(actual);
  const expectedBytes = new Uint8Array(expected);
  return actualBytes.every((value, index) => value === expectedBytes[index]);
}

async function getCompatibleSubscription(
  registration: ServiceWorkerRegistration,
  publicKey: string,
  renew: boolean,
): Promise<PushSubscription> {
  const applicationServerKey = base64UrlToArrayBuffer(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  const hasMatchingKey = subscription
    ? keysMatch(subscription.options.applicationServerKey, applicationServerKey)
    : false;

  if (subscription && (renew || !hasMatchingKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }

  return (
    subscription ??
    registration.pushManager.subscribe({
      applicationServerKey,
      userVisibleOnly: true,
    })
  );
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
  const subscription = await getCompatibleSubscription(registration, configuration.publicKey, true);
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
  const configuration = await getPushConfiguration(token);
  if (!configuration.enabled || !configuration.publicKey) return false;
  const existing = await registration.pushManager.getSubscription();
  if (!existing) return false;
  const subscription = await getCompatibleSubscription(
    registration,
    configuration.publicKey,
    false,
  );

  await savePushSubscription(token, toPushSubscriptionInput(subscription));
  return true;
}

export async function testDevicePushNotification(token: string) {
  if (!("serviceWorker" in navigator)) return { failed: 0, sent: 0, subscriptions: 0 };
  const registration = await navigator.serviceWorker.ready;
  if (!("pushManager" in registration)) return { failed: 0, sent: 0, subscriptions: 0 };
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return { failed: 0, sent: 0, subscriptions: 0 };
  return testPushNotification(token, { endpoint: subscription.endpoint });
}
