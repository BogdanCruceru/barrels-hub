import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PushNotificationEnrollmentView,
  pushNotificationCopy,
} from "./PushNotificationsCard";
import {
  activatePushNotifications,
  deactivatePushNotifications,
  loadPushNotificationState,
  unsubscribePushOnExplicitLogout,
  vapidPublicKeyToBytes,
  type PushBrowserEnvironment,
  type PushEnrollmentApi,
} from "./push-notifications";

const endpoint = "https://push.example.com/device-one";
const publicKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, index) => index)]).toString(
  "base64url",
);

function setup(options: {
  permission?: NotificationPermission;
  subscribed?: boolean;
  supported?: boolean;
} = {}) {
  let permission = options.permission ?? "default";
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const subscription = {
    endpoint,
    expirationTime: null,
    toJSON: () => ({
      keys: {
        auth: Buffer.alloc(16, 2).toString("base64url"),
        p256dh: Buffer.alloc(65, 4).toString("base64url"),
      },
    }),
    unsubscribe,
  };
  const getSubscription = vi
    .fn()
    .mockResolvedValue(options.subscribed === false ? null : subscription);
  const subscribe = vi.fn().mockResolvedValue(subscription);
  const registration = { pushManager: { getSubscription, subscribe } };
  const requestPermission = vi.fn(async () => {
    permission = "granted";
    return permission;
  });
  const environment: PushBrowserEnvironment = {
    getRegistration: vi.fn().mockResolvedValue(registration),
    isSupported: () => options.supported ?? true,
    permission: () => permission,
    ready: vi.fn().mockResolvedValue(registration),
    requestPermission,
  };
  const api: PushEnrollmentApi = {
    configuration: vi.fn().mockResolvedValue({ enabled: true, vapidPublicKey: publicKey }),
    register: vi.fn().mockResolvedValue({ active: true }),
    remove: vi.fn().mockResolvedValue({ active: false }),
    status: vi.fn().mockResolvedValue({ active: true }),
  };
  return {
    api,
    environment,
    getSubscription,
    requestPermission,
    subscribe,
    subscription,
    unsubscribe,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

function renderEnrollment(
  state: "active" | "available" | "denied" | "disabled" | "loading" | "unsupported",
) {
  return renderToStaticMarkup(
    createElement(PushNotificationEnrollmentView, {
      error: "",
      onActivate: () => undefined,
      pending: false,
      state,
    }),
  );
}

describe("push enrollment UX", () => {
  it("renders only the activation action while enrollment is available", () => {
    const markup = renderEnrollment("available");
    expect(markup).toContain(pushNotificationCopy.activate);
    expect(markup).toContain("<button");
    expect(markup).not.toContain("<p");
    expect(markup).not.toContain("Notificări pentru termene");
    expect(markup).not.toContain("Notificări active pe acest dispozitiv");
    expect(markup).not.toContain("Dezactivează notificările");
  });

  it("renders nothing after enrollment becomes active", () => {
    expect(renderEnrollment("active")).toBe("");
  });

  it.each(["loading", "denied", "disabled", "unsupported"] as const)(
    "renders no status card for %s state",
    (state) => {
      expect(renderEnrollment(state)).toBe("");
    },
  );

  it("does not request permission when the server feature is disabled", async () => {
    const context = setup();
    vi.mocked(context.api.configuration).mockResolvedValue({
      enabled: false,
      vapidPublicKey: null,
    });
    await expect(
      loadPushNotificationState("token", context.api, context.environment),
    ).resolves.toBe("disabled");
    expect(context.requestPermission).not.toHaveBeenCalled();
  });

  it("exposes the activation action in the default permission state", async () => {
    const context = setup({ permission: "default" });
    await expect(
      loadPushNotificationState("token", context.api, context.environment),
    ).resolves.toBe("available");
    expect(pushNotificationCopy.activate).toBe("Activează notificările");
    expect(context.requestPermission).not.toHaveBeenCalled();
  });

  it("requests permission only as a consequence of activation", async () => {
    const context = setup({ permission: "default", subscribed: false });
    await loadPushNotificationState("token", context.api, context.environment);
    expect(context.requestPermission).not.toHaveBeenCalled();
    await activatePushNotifications("token", context.api, context.environment);
    expect(context.requestPermission).toHaveBeenCalledTimes(1);
  });

  it("does not repeat the browser prompt after permission was denied", async () => {
    const context = setup({ permission: "denied" });
    await expect(
      activatePushNotifications("token", context.api, context.environment),
    ).resolves.toBe("denied");
    expect(context.requestPermission).not.toHaveBeenCalled();
  });

  it("creates a browser subscription and synchronizes it with the backend", async () => {
    const context = setup({ permission: "granted", subscribed: false });
    await expect(
      activatePushNotifications("token", context.api, context.environment),
    ).resolves.toBe("active");
    expect(context.subscribe).toHaveBeenCalledWith({
      applicationServerKey: expect.any(Uint8Array),
      userVisibleOnly: true,
    });
    expect(context.api.register).toHaveBeenCalledWith(
      "token",
      expect.objectContaining({ endpoint, expirationTime: null }),
    );
  });

  it("reuses an existing browser subscription instead of creating a duplicate", async () => {
    const context = setup({ permission: "granted", subscribed: true });
    await activatePushNotifications("token", context.api, context.environment);
    expect(context.subscribe).not.toHaveBeenCalled();
    expect(context.api.register).toHaveBeenCalledTimes(1);
  });

  it.each([false, undefined, "true"])("does not accept an unconfirmed registration (%s)", async (active) => {
    const context = setup({ permission: "granted" });
    vi.mocked(context.api.register).mockResolvedValueOnce({ active } as { active: boolean });
    await expect(activatePushNotifications("token", context.api, context.environment)).rejects.toThrow();
    expect(context.unsubscribe).not.toHaveBeenCalled();
  });

  it("preserves an expired browser subscription without claiming successful registration", async () => {
    const context = setup({ permission: "granted" });
    Object.assign(context.subscription, { expirationTime: Date.now() - 1 });
    await expect(loadPushNotificationState("token", context.api, context.environment)).resolves.toBe("available");
    await expect(activatePushNotifications("token", context.api, context.environment)).rejects.toThrow();
    expect(context.unsubscribe).not.toHaveBeenCalled();
    expect(context.api.register).not.toHaveBeenCalled();
  });

  it("does not reuse a subscription bound to another application server key", async () => {
    const context = setup({ permission: "granted" });
    Object.assign(context.subscription, { options: { applicationServerKey: new Uint8Array([4, 1]).buffer } });
    await expect(loadPushNotificationState("token", context.api, context.environment)).resolves.toBe("available");
    await expect(activatePushNotifications("token", context.api, context.environment)).rejects.toThrow();
    expect(context.api.register).not.toHaveBeenCalled();
    expect(context.unsubscribe).not.toHaveBeenCalled();
  });

  it("reuses the same subscription after a network interruption, app update and retry", async () => {
    const context = setup({ permission: "granted" });
    Object.assign(context.subscription, { options: { applicationServerKey: vapidPublicKeyToBytes(publicKey).buffer } });
    vi.mocked(context.api.register).mockRejectedValueOnce(new TypeError("offline"));
    await expect(activatePushNotifications("token", context.api, context.environment)).rejects.toThrow();
    vi.mocked(context.api.status).mockResolvedValueOnce({ active: false });
    await expect(loadPushNotificationState("token", context.api, context.environment)).resolves.toBe("available");
    await expect(activatePushNotifications("token", context.api, context.environment)).resolves.toBe("active");
    await expect(loadPushNotificationState("token", context.api, context.environment)).resolves.toBe("active");
    expect(context.api.register).toHaveBeenCalledTimes(2);
    expect(context.subscribe).not.toHaveBeenCalled();
    expect(context.unsubscribe).not.toHaveBeenCalled();
  });

  it("works outside standalone mode because support is capability based", async () => {
    const context = setup({ permission: "default", supported: true });
    await expect(
      loadPushNotificationState("token", context.api, context.environment),
    ).resolves.toBe("available");
  });

  it("reports unsupported without disrupting the application", async () => {
    const context = setup({ supported: false });
    await expect(
      loadPushNotificationState("token", context.api, context.environment),
    ).resolves.toBe("unsupported");
  });

  it("disables the backend record before unsubscribing the browser", async () => {
    const context = setup({ permission: "granted" });
    await expect(
      deactivatePushNotifications("token", context.api, context.environment),
    ).resolves.toBe("available");
    expect(context.api.remove).toHaveBeenCalledWith("token", { endpoint });
    expect(context.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("continues explicit logout cleanup when backend unsubscribe fails", async () => {
    const context = setup({ permission: "granted" });
    vi.mocked(context.api.remove).mockRejectedValue(new Error("offline"));
    await expect(
      unsubscribePushOnExplicitLogout("token", context.api, context.environment, 10),
    ).resolves.toBeUndefined();
    expect(context.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("converts a base64url VAPID key to the expected byte array", () => {
    expect([...vapidPublicKeyToBytes(Buffer.from([4, 250, 255, 0]).toString("base64url"))]).toEqual([
      4, 250, 255, 0,
    ]);
  });
});
