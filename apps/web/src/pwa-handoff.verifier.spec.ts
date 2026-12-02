import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, request } from "./pwa-handoff";

afterEach(() => { vi.useRealTimers(); });

describe("v23 worker handoff confirmation", () => {
  it("waits for the worker reply instead of treating a sent message as success", async () => {
    let reply: MessagePort | undefined;
    const worker = { postMessage: vi.fn((_message: unknown, [port]: Transferable[]) => {
      reply = port as MessagePort;
    }) };
    const message = request("attempt");
    const confirmed = vi.fn();
    const pending = ask(worker, message).then(confirmed);
    await Promise.resolve();
    expect(worker.postMessage).toHaveBeenCalledWith(message, [expect.any(MessagePort)]);
    expect(confirmed).not.toHaveBeenCalled();
    expect(reply).toBeDefined();
    try {
      reply!.postMessage(true);
      await pending;
      expect(confirmed).toHaveBeenCalledExactlyOnceWith(true);
    } finally {
      reply?.close();
    }
  });

  it("times out without confirmation and lets a separate attempt get its own response", async () => {
    vi.useFakeTimers();
    const silent = { postMessage: vi.fn((_message: unknown, [port]: Transferable[]) => {
      (port as MessagePort).close();
    }) };
    const pending = ask(silent, request("attempt"), 1800);
    await vi.advanceTimersByTimeAsync(1800);
    await expect(pending).resolves.toBeUndefined();
    vi.useRealTimers();

    const reachable = { postMessage: (_message: unknown, [port]: Transferable[]) => {
      const reply = port as MessagePort;
      reply.postMessage(true);
      reply.close();
    } };
    await expect(ask(reachable, request("attempt"))).resolves.toBe(true);
    expect(silent.postMessage).toHaveBeenCalledTimes(1);
  });

  it("never confirms a refused or failed send", async () => {
    const busy = { postMessage: (_message: unknown, [port]: Transferable[]) => {
      const reply = port as MessagePort;
      reply.postMessage(false);
      reply.close();
    } };
    const disconnected = { postMessage: () => { throw Error("offline"); } };
    await expect(ask(busy, request("attempt"))).resolves.toBe(false);
    await expect(ask(disconnected, request("attempt"))).resolves.toBeUndefined();
  });
});
