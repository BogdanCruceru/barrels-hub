// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { dispatchClick, enableReactActEnvironment, mountReact } from "../test/mounted-react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { PushNavigation } from "../PushNavigation";
import { assertPwaUpdateSafe } from "../pwa-update-safety";
import { CommunicationAlerts } from "./CommunicationAlerts";
import { claimCommunicationSignal } from "./communication-signal";
import { communicationAudioReady, playCommunicationTone } from "./communication-tone";

vi.mock("./communication-signal", () => ({ claimCommunicationSignal: vi.fn() }));
vi.mock("./communication-tone", () => ({
  prepareCommunicationAudio: vi.fn(),
  communicationAudioReady: vi.fn(() => false),
  playCommunicationTone: vi.fn(),
}));

it("presents a new message once in an audio-enabled visible window beside another session", async () => {
  const restore = enableReactActEnvironment();
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const enabled = vi.mocked(communicationAudioReady).mockReturnValue(true);
  const claim = vi.mocked(claimCommunicationSignal).mockResolvedValue("first");
  const at = (second: number) => new Date(2026, 0, 1, 10, 0, second).toISOString();
  const signal = { id: "incoming", key: "incoming", conversationId: "thread", at: at(2) };
  const view = await mountReact(<CommunicationAlerts checkedAt={at(1)} />);
  try {
    enabled.mockReturnValue(false);
    await view.rerender(<CommunicationAlerts signal={signal} checkedAt={at(3)} />);
    expect(claim).not.toHaveBeenCalled();
    enabled.mockReturnValue(true);
    await view.rerender(<CommunicationAlerts signal={signal} checkedAt={at(4)} />);
    expect(playCommunicationTone).toHaveBeenCalledOnce();
    expect(view.container.textContent).toBe("Mesaj nou în Informări");
    hasFocus.mockReturnValue(true);
    await view.rerender(<CommunicationAlerts signal={signal} checkedAt={at(5)} />);
    expect(playCommunicationTone).toHaveBeenCalledOnce();
    // Bulk read can finish between two shell polls, before the next signal has been presented.
    await view.rerender(<CommunicationAlerts signal={{ ...signal, id: "acknowledged", at: at(6), alreadyRead: true }} checkedAt={at(7)} />);
    expect(playCommunicationTone).toHaveBeenCalledOnce();
    expect(claim).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new CustomEvent("barrels:communications-changed", { detail: { visibleMessageId: "live" } }));
    await view.rerender(<CommunicationAlerts signal={{ ...signal, id: "live", key: "live", at: at(8), alreadyRead: true }} checkedAt={at(9)} />);
    expect(playCommunicationTone).toHaveBeenCalledTimes(2);
  } finally {
    await view.unmount();
    vi.clearAllMocks();
    enabled.mockReturnValue(false);
    vi.restoreAllMocks();
    restore();
  }
});

it("opens only the clicked conversation and keeps a draft until navigation is safe", async () => {
  const restore = enableReactActEnvironment();
  vi.stubGlobal("localStorage", { length: 0 });
  vi.stubGlobal("sessionStorage", { length: 0 });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.mocked(claimCommunicationSignal).mockResolvedValue("first");
  const target = "a4f355cc-ed7a-4aad-9778-4551b86e4e75";
  const start = "2026-01-01T12:00:00Z", later = "2026-01-01T12:00:02Z";
  function Route() { return <output>{useLocation().pathname}</output>; }
  const render = (incoming: boolean, draft: boolean) => <MemoryRouter initialEntries={["/"]}>
    <PushNavigation/><Route/>{draft && <textarea defaultValue="Ciornă"/>}
    <CommunicationAlerts checkedAt={incoming ? later : start} signal={incoming ? {
      id: "single", key: "single", conversationId: target, at: later,
    } : null}/>
  </MemoryRouter>;
  const view = await mountReact(render(false, true));
  try {
    await view.rerender(render(true, true));
    expect(view.container.querySelector("output")?.textContent).toBe("/");
    await dispatchClick(view.container.querySelector(".communication-toast")!);
    expect(view.container.querySelector("textarea")?.value).toBe("Ciornă");
    expect(view.container.querySelector("output")?.textContent).toBe("/");
    await view.rerender(render(true, false));
    expect(() => assertPwaUpdateSafe()).not.toThrow();
    await dispatchClick(view.container.querySelector("aside button")!);
    expect(view.container.querySelector("output")?.textContent).toBe("/communications/" + target);
  } finally {
    await view.unmount();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    restore();
  }
});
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
