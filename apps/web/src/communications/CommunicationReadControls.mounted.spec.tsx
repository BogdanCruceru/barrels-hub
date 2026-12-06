// @vitest-environment jsdom
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { CommunicationReadControls } from "./CommunicationReadControls";
import { communicationApi } from "../api";
import { type ShellCounters, useShellCounters } from "../attention-overview";
import { advanceTimers, dispatchClick, enableReactActEnvironment, mountReact } from "../test/mounted-react";

vi.mock("../api", () => ({
  communicationApi: vi.fn(), canWriteCommunications: () => true,
  subscribeReleaseCompatibility: () => () => {},
}));
vi.mock("../attention-overview", () => ({ useShellCounters: vi.fn() }));
vi.mock("antd", () => ({
  Modal: ({ open, onOk, children }: { open: boolean; onOk(): void; children: ReactNode }) =>
    open && <div role="dialog">{children}<button onClick={onOk}>Confirmă</button></div>,
}));

const bulkButton = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>(".communication-read-control > button");
function snapshot(unread: number | undefined, hidden = false): ShellCounters {
  return { communicationUnread: unread, communicationHiddenUnread: hidden,
    taskSummary: null, notificationSummary: null, singleActiveTaskId: null };
}
beforeEach(() => {
  vi.mocked(communicationApi).mockReset();
  vi.mocked(useShellCounters).mockReset();
});

it("mounts the bulk action only for confirmed unread conversations and reinserts it on new arrivals", async () => {
  const restore = enableReactActEnvironment();
  vi.mocked(useShellCounters).mockReturnValue(null);
  const view = await mountReact(<CommunicationReadControls token="synthetic" />);
  try {
    expect(view.container.querySelector(".communication-read-control")).toBeNull();
    for (const unread of [undefined, 0, 1, 3, 0, 1]) {
      vi.mocked(useShellCounters).mockReturnValue(snapshot(unread));
      await view.rerender(<CommunicationReadControls token="synthetic" />);
      const button = bulkButton(view.container);
      if (unread && unread > 0) expect(button?.disabled).toBe(false);
      else expect(view.container.querySelector(".communication-read-control")).toBeNull();
    }
    expect(communicationApi).not.toHaveBeenCalled();
  } finally {
    await view.unmount();
    restore();
  }
});

it("keeps a pending verification and its error visible across counter refreshes", async () => {
  const restore = enableReactActEnvironment();
  vi.mocked(useShellCounters).mockReturnValue(snapshot(1));
  let reject!: (reason: Error) => void;
  vi.mocked(communicationApi).mockReturnValueOnce(new Promise<never>((_, fail) => { reject = fail; }));
  const view = await mountReact(<CommunicationReadControls token="synthetic" />);
  try {
    await dispatchClick(bulkButton(view.container)!);
    vi.mocked(useShellCounters).mockReturnValue(null);
    await view.rerender(<CommunicationReadControls token="synthetic" />);
    const pending = bulkButton(view.container)!;
    expect(pending.disabled).toBe(true);
    await dispatchClick(pending);
    expect(communicationApi).toHaveBeenCalledTimes(1);
    reject(new Error("Synthetic transport failure"));
    vi.mocked(useShellCounters).mockReturnValue(snapshot(0));
    await view.rerender(<CommunicationReadControls token="synthetic" />);
    expect(bulkButton(view.container)).toBeNull();
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain("nu au putut fi verificate");
    expect(view.container.textContent).not.toContain("a fost salvată");
  } finally {
    await view.unmount();
    restore();
  }
});

it("confirms hidden unreads and retries the same snapshot independently of operational notices", async () => {
  const restore = enableReactActEnvironment();
  const counters = snapshot(0, true);
  vi.mocked(useShellCounters).mockReturnValue(counters);
  const thresholds = [{ id: "one", through: 4 }, { id: "two", through: 2 }];
  const api = vi.mocked(communicationApi).mockResolvedValueOnce(thresholds)
    .mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ saved: true });
  const operational = vi.fn();
  window.addEventListener("barrels:notifications-changed", operational);
  const view = await mountReact(<CommunicationReadControls token="synthetic" />);
  try {
    const button = view.container.querySelector("button")!;
    expect(button.disabled).toBe(false);
    await dispatchClick(button);
    expect(api).toHaveBeenCalledExactlyOnceWith("synthetic", "/read-selection");
    expect(view.container.querySelector('[role="dialog"]')?.textContent).toMatch(/arhivate.*notificările oprite/);
    const confirm = view.container.querySelector('[role="dialog"] button')!;
    await dispatchClick(confirm);
    expect(view.container.textContent).toContain("Poți reîncerca");
    vi.mocked(useShellCounters).mockReturnValue(snapshot(0));
    await view.rerender(<CommunicationReadControls token="synthetic" />);
    expect(bulkButton(view.container)).toBeNull();
    expect(view.container.querySelector('[role="dialog"]')?.textContent).toContain("Poți reîncerca");
    await dispatchClick(confirm);
    expect(api.mock.calls.slice(1).map(c => c.slice(0, 3))).toEqual([
      ["synthetic", "/read-selection", { threads: thresholds }],
      ["synthetic", "/read-selection", { threads: thresholds }],
    ]);
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    expect(bulkButton(view.container)).toBeNull();
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain("a fost salvată");
    expect(operational).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("barrels:notifications-changed", operational);
    await view.unmount();
    restore();
  }
});

it("releases the Inbox feedback space after success and keeps errors available", async () => {
  const restore = enableReactActEnvironment();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.mocked(useShellCounters).mockReturnValue(snapshot(1));
  vi.mocked(communicationApi).mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce([{ id: "thread", through: 2 }]).mockResolvedValueOnce({ saved: true });
  const control = <CommunicationReadControls dismissSuccess token="synthetic" />;
  const view = await mountReact(control);
  try {
    await dispatchClick(bulkButton(view.container)!);
    await advanceTimers(8000);
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain("nu au putut fi verificate");
    await dispatchClick(bulkButton(view.container)!);
    await dispatchClick(view.container.querySelector('[role="dialog"] button')!);
    vi.mocked(useShellCounters).mockReturnValue(snapshot(0));
    await view.rerender(control);
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain("a fost salvată");
    await advanceTimers(8000);
    expect(view.container.querySelector(".communication-read-control")).toBeNull();
  } finally {
    await view.unmount();
    vi.useRealTimers();
    restore();
  }
});
