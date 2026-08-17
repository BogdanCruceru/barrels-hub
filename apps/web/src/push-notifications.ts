import type {
  PushConfigurationDto,
  PushSubscriptionInput,
  PushSubscriptionStatusDto,
} from "@barrels/contracts";
import {
  getPushConfiguration,
  getPushSubscriptionStatus,
  registerPushSubscription,
  removePushSubscription,
} from "./api";

export type PushNotificationState =
  | "active"
  | "available"
  | "denied"
  | "disabled"
  | "unsupported";

interface BrowserPushSubscription {
  endpoint: string;
  expirationTime: number | null;
  toJSON(): {
    keys?: Record<string, string>;
  };
  unsubscribe(): Promise<boolean>;
}

interface BrowserPushManager {
  getSubscription(): Promise<BrowserPushSubscription | null>;
  subscribe(options: {
    applicationServerKey: Uint8Array<ArrayBuffer>;
    userVisibleOnly: true;
  }): Promise<BrowserPushSubscription>;
}

interface BrowserServiceWorkerRegistration {
  pushManager: BrowserPushManager;
}

export interface PushBrowserEnvironment {
  getRegistration(): Promise<BrowserServiceWorkerRegistration | null>;
  isSupported(): boolean;
  permission(): NotificationPermission;
  ready(): Promise<BrowserServiceWorkerRegistration>;
  requestPermission(): Promise<NotificationPermission>;
}

export interface PushEnrollmentApi {
  configuration(token: string): Promise<PushConfigurationDto>;
  register(token: string, input: PushSubscriptionInput): Promise<unknown>;
  remove(token: string, input: { endpoint: string }): Promise<unknown>;
  status(token: string, input: { endpoint: string }): Promise<PushSubscriptionStatusDto>;
}

const defaultApi: PushEnrollmentApi = {
  configuration: getPushConfiguration,
  register: registerPushSubscription,
  remove: removePushSubscription,
  status: getPushSubscriptionStatus,
};

function browserEnvironment(): PushBrowserEnvironment {
  return {
    getRegistration: async () =>
      (await navigator.serviceWorker.getRegistration()) as BrowserServiceWorkerRegistration | null,
    isSupported: () =>
      typeof window !== "undefined" &&
      window.isSecureContext &&
      "Notification" in window &&
      "serviceWorker" in navigator &&
      "PushManager" in window,
    permission: () => Notification.permission,
    ready: async () =>
      (await navigator.serviceWorker.ready) as BrowserServiceWorkerRegistration,
    requestPermission: () => Notification.requestPermission(),
  };
}

export function vapidPublicKeyToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  let decoded: string;
  try {
    decoded = atob(padded);
  } catch {
    throw new Error("Cheia publică pentru notificări nu este validă.");
  }
  if (!decoded.length) throw new Error("Cheia publică pentru notificări nu este validă.");
  const bytes = new Uint8Array(new ArrayBuffer(decoded.length));
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

function serializedSubscription(subscription: BrowserPushSubscription): PushSubscriptionInput {
  const keys = subscription.toJSON().keys;
  if (!keys?.p256dh || !keys.auth) {
    throw new Error("Browserul nu a furnizat cheile necesare pentru notificări.");
  }
  return {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime,
    keys: { auth: keys.auth, p256dh: keys.p256dh },
  };
}

export async function loadPushNotificationState(
  token: string,
  api: PushEnrollmentApi = defaultApi,
  environment: PushBrowserEnvironment = browserEnvironment(),
): Promise<PushNotificationState> {
  const configuration = await api.configuration(token);
  if (!configuration.enabled || !configuration.vapidPublicKey) return "disabled";
  if (!environment.isSupported()) return "unsupported";
  if (environment.permission() === "denied") return "denied";
  if (environment.permission() !== "granted") return "available";

  const registration = await environment.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return "available";
  const status = await api.status(token, { endpoint: subscription.endpoint });
  return status.active ? "active" : "available";
}

export async function activatePushNotifications(
  token: string,
  api: PushEnrollmentApi = defaultApi,
  environment: PushBrowserEnvironment = browserEnvironment(),
): Promise<PushNotificationState> {
  const configuration = await api.configuration(token);
  if (!configuration.enabled || !configuration.vapidPublicKey) return "disabled";
  if (!environment.isSupported()) return "unsupported";
  if (environment.permission() === "denied") return "denied";

  const permission =
    environment.permission() === "granted"
      ? "granted"
      : await environment.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "available";

  const registration = await environment.ready();
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      applicationServerKey: vapidPublicKeyToBytes(configuration.vapidPublicKey),
      userVisibleOnly: true,
    }));
  await api.register(token, serializedSubscription(subscription));
  return "active";
}

export async function deactivatePushNotifications(
  token: string,
  api: PushEnrollmentApi = defaultApi,
  environment: PushBrowserEnvironment = browserEnvironment(),
): Promise<PushNotificationState> {
  if (!environment.isSupported()) return "unsupported";
  const registration = await environment.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return "available";
  await api.remove(token, { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
  return "available";
}

async function settleWithin(task: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timeoutId = globalThis.setTimeout(resolve, timeoutMs);
  });
  await Promise.race([task.then(() => undefined, () => undefined), timeout]);
  if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
}

export async function unsubscribePushOnExplicitLogout(
  token: string,
  api: PushEnrollmentApi = defaultApi,
  environment: PushBrowserEnvironment = browserEnvironment(),
  timeoutMs = 1_000,
): Promise<void> {
  if (!environment.isSupported()) return;
  let subscription: BrowserPushSubscription | null = null;
  try {
    const registration = await environment.getRegistration();
    subscription = (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    return;
  }
  if (!subscription) return;

  await settleWithin(api.remove(token, { endpoint: subscription.endpoint }), timeoutMs);
  await settleWithin(subscription.unsubscribe(), timeoutMs);
}
