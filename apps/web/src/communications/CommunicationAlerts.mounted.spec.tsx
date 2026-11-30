// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { enableReactActEnvironment, mountReact } from "../test/mounted-react";
import { CommunicationAlerts } from "./CommunicationAlerts";
import { claimCommunicationSignal } from "./communication-signal";
import { playCommunicationTone } from "./communication-tone";

vi.mock("./communication-signal", () => ({ claimCommunicationSignal: vi.fn() }));
vi.mock("./communication-tone", () => ({
  prepareCommunicationAudio: vi.fn(),
  playCommunicationTone: vi.fn(),
}));

it("shares the Push group with the worker and avoids replay on mount, repeat, or worker-first delivery", async () => {
  const restore = enableReactActEnvironment();
  const at = (second: number) => new Date(2026, 0, 1, 12, 0, second).toISOString();
  const sample = (i: number) => ({
    id: "message-" + i,
    key: "group-" + i,
    conversationId: "sample",
    at: at(i),
  });
  const claim = vi.mocked(claimCommunicationSignal);
  const present = vi.fn(async () => {});
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.stubGlobal("Notification", { permission: "granted" });
  const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => ({}) },
        showNotification: present,
      }),
    },
  });
  const view = await mountReact(<CommunicationAlerts signal={sample(1)} checkedAt={at(3)} />);
  try {
    expect(claim).not.toHaveBeenCalled();
    claim.mockResolvedValueOnce("first");
    await view.rerender(<CommunicationAlerts signal={sample(4)} checkedAt={at(5)} />);
    expect(claim).toHaveBeenCalledWith("group-4", expect.any(Function));
    expect(present).toHaveBeenCalledOnce();
    expect(present.mock.calls[0]).toEqual([
      expect.any(String),
      expect.objectContaining({
        body: "Mesaj nou",
        tag: "communication-sample",
        data: { url: "/communications/sample" },
      }),
    ]);
    await view.rerender(<CommunicationAlerts signal={sample(4)} checkedAt={at(6)} />);
    claim.mockResolvedValueOnce("duplicate");
    await view.rerender(<CommunicationAlerts signal={sample(7)} checkedAt={at(8)} />);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(present).toHaveBeenCalledOnce();
    expect(playCommunicationTone).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("");
  } finally {
    await view.unmount();
    if (original) Object.defineProperty(navigator, "serviceWorker", original);
    else Reflect.deleteProperty(navigator, "serviceWorker");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    restore();
  }
});
