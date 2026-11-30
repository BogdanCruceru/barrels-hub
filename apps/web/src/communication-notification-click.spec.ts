import { expect, it, vi } from "vitest";

it("routes a worker click to the exact conversation in an existing or newly opened window", async () => {
  const origin = "https://app.example", target = "/communications/c9a32e6c-f82e-4e94-b818-0a06c0480cb2";
  const events = new EventTarget();
  const clients = { matchAll: vi.fn(), openWindow: vi.fn() };
  vi.stubGlobal("self", { __WB_MANIFEST: [] });
  vi.stubGlobal("location", { origin });
  vi.stubGlobal("clients", clients);
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  const click = async (url: string) => {
    let completed: Promise<unknown> | undefined;
    events.dispatchEvent(Object.assign(new Event("notificationclick"), {
      notification: { data: { url }, close: vi.fn() },
      waitUntil: (work: Promise<unknown>) => { completed = work; },
    }));
    await completed;
  };
  try {
    await import("./sw");
    clients.matchAll.mockResolvedValue([]);
    await click(target);
    expect(clients.openWindow).toHaveBeenCalledExactlyOnceWith(target);
    clients.openWindow.mockClear();
    const peer = {
      url: origin + "/", focus: vi.fn(), postMessage: vi.fn((_message, ports: MessagePort[]) => {
        ports[0]!.postMessage(true);
        ports[0]!.close();
      }),
    };
    clients.matchAll.mockResolvedValue([peer]);
    await click(target);
    expect(peer.focus).toHaveBeenCalledOnce();
    expect(peer.postMessage).toHaveBeenCalledWith({ action: "barrels-open-notification", url: target }, expect.any(Array));
    const exact = { ...peer, url: origin + target, focus: vi.fn(), postMessage: vi.fn(peer.postMessage.getMockImplementation()!) };
    clients.matchAll.mockResolvedValue([peer, exact]);
    await click(target);
    expect(exact.focus).toHaveBeenCalledOnce();
    expect(exact.postMessage).toHaveBeenCalledWith({ action: "barrels-open-notification", url: target }, expect.any(Array));
    await click("https://outside.example" + target);
    expect(clients.openWindow).not.toHaveBeenCalled();
    expect(clients.matchAll).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});
