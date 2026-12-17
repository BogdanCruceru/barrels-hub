import {
  maxActivePushSubscriptionsPerUser,
  type PushConfigurationDto,
  type PushSubscriptionInput,
  type PushSubscriptionResultDto,
  type PushSubscriptionStatusDto,
} from "@barrels/contracts";
import {
  getPushConfiguration,
  getPushSubscriptionStatus,
  pushRegistrationConflict,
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
  options?: { applicationServerKey?: ArrayBuffer | null };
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
  register(token: string, input: PushSubscriptionInput): Promise<PushSubscriptionResultDto>;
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

class UnusableSubscription extends Error {
  constructor(readonly reason: "expired" | "key") {
    super("Push subscription unavailable");
  }
}

function subscriptionIssue(subscription: BrowserPushSubscription, publicKey: string) {
  if (subscription.expirationTime !== null && subscription.expirationTime <= Date.now()) {
    return new UnusableSubscription("expired");
  }
  const key = subscription.options?.applicationServerKey;
  if (key) {
    const actual = new Uint8Array(key);
    const expected = vapidPublicKeyToBytes(publicKey);
    if (actual.length !== expected.length || actual.some((byte, i) => byte !== expected[i])) {
      return new UnusableSubscription("key");
    }
  }
  return undefined;
}

export function pushActivationMessage(error: unknown): string {
  const conflict = pushRegistrationConflict(error);
  if (conflict === "limit") {
    return `Ai atins limita de ${maxActivePushSubscriptionsPerUser} abonamente active pentru acest cont. Pentru a activa notificările aici, trebuie eliberat un loc.`;
  }
  if (conflict === "gone") {
    return "Abonamentul pentru notificări al acestui browser nu mai este valabil. Contactează administratorul.";
  }
  if (conflict === "ownership") {
    return "Abonamentul pentru notificări al acestui browser aparține altui cont. Verifică dacă folosești contul corect.";
  }
  if (error instanceof UnusableSubscription) {
    return error.reason === "expired"
      ? "Abonamentul pentru notificări al acestui browser a expirat. Contactează administratorul."
      : "Abonamentul pentru notificări al acestui browser nu mai corespunde configurației aplicației. Contactează administratorul.";
  }
  return "Activarea notificărilor nu este confirmată. Verifică permisiunea din browser și conexiunea, apoi reîncearcă.";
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
  if (!subscription || subscriptionIssue(subscription, configuration.vapidPublicKey)) return "available";
  const status = await api.status(token, { endpoint: subscription.endpoint });
  return status.active === true ? "active" : "available";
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
  const issue = subscriptionIssue(subscription, configuration.vapidPublicKey);
  if (issue) throw issue;
  const result = await api.register(token, serializedSubscription(subscription));
  if (result?.active !== true) throw new Error("Push registration not confirmed");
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
