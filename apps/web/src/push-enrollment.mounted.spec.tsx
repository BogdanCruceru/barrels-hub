// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushNotificationsCard } from "./PushNotificationsCard";
import { setTokenRenewalHandler } from "./api";
import { pwaOperations } from "./pwa-update-safety";
import { dispatchClick, enableReactActEnvironment, flushReact, mountReact, type MountedReact } from "./test/mounted-react";

let mounted: MountedReact | undefined;
let restore: () => void;

beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  restore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = () => mounted!.container.querySelector("button")!;
const alert = () => mounted!.container.querySelector('[role="alert"]')?.textContent;

async function enroll(response: () => Promise<Response>) {
  const subscription = {
    endpoint: "https://push.example.invalid/fixture",
    expirationTime: null,
    toJSON: () => ({ keys: { auth: "synthetic", p256dh: "synthetic" } }),
    unsubscribe: vi.fn(),
  };
  const pushManager = {
    getSubscription: vi.fn(async () => subscription),
    subscribe: vi.fn(),
  };
  const worker = { pushManager };
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("PushManager", Object);
  vi.stubGlobal("navigator", {
    serviceWorker: { getRegistration: async () => worker, ready: Promise.resolve(worker) },
  });
  const register = vi.fn(response);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/push/configuration")) return Response.json({ enabled: true, vapidPublicKey: "BAAA" });
    if (url.endsWith("/push/subscriptions/status")) return Response.json({ active: false });
    if (url.endsWith("/push/subscriptions") && init.method === "POST") return register();
    throw new Error("Unexpected request");
  }));
  mounted = await mountReact(<PushNotificationsCard token="synthetic" />);
  await dispatchClick(button());
  await flushReact();
  expect(pushManager.subscribe).not.toHaveBeenCalled();
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
  return register;
}

describe("Push activation with the HTTP adapter and an existing browser subscription", () => {
  it.each([
    ["Ai atins limita de dispozitive cu notificări active.", "limita de 20 abonamente active"],
    ["Subscripția Web Push nu mai este valabilă.", "nu mai este valabil"],
    ["Subscripția este deja asociată altui cont.", "altui cont"],
  ])("reports a definitive conflict without blocking the next PWA update: %s", async (message, expected) => {
    const register = await enroll(async () => Response.json({ message, error: "Conflict", statusCode: 409 }, { status: 409 }));
    expect(alert()).toContain(expected);
    expect(alert()).not.toContain("conexiunea");
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(register).toHaveBeenCalledOnce();
    expect(button().disabled).toBe(false);
  });

  it("replays registration once on session renewal, without a second browser subscription", async () => {
    const renew = vi.fn(async () => "renewed");
    const dispose = setTokenRenewalHandler(renew);
    try {
      let calls = 0;
      const register = await enroll(async () => ++calls === 1
        ? Response.json({ error: "auth_invalid" }, { status: 401 })
        : Response.json({ active: true }, { status: 201 }));
      expect(renew).toHaveBeenCalledOnce();
      expect(register).toHaveBeenCalledTimes(2);
      expect(mounted!.container.textContent).toBe("");
    } finally { dispose(); }
  });

  it("keeps an explicit retry and does not display arbitrary conflict text", async () => {
    const register = await enroll(async () => Response.json({ message: "private diagnostic" }, { status: 409 }));
    expect(alert()).not.toContain("private diagnostic");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("private diagnostic");
    expect(pwaOperations.uncertainWrite).toBe(true);
    register.mockResolvedValueOnce(Response.json({ active: true }));
    await dispatchClick(button());
    expect(mounted!.container.textContent).toBe("");
    expect(pwaOperations.uncertainWrite).toBe(true);
  });
});
