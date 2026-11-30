// @vitest-environment jsdom
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { CommunicationReadControls } from "./CommunicationReadControls";
import { communicationApi } from "../api";
import { useShellCounters } from "../attention-overview";
import { dispatchClick, enableReactActEnvironment, mountReact } from "../test/mounted-react";

vi.mock("../api", () => ({
  communicationApi: vi.fn(), canWriteCommunications: () => true,
  subscribeReleaseCompatibility: () => () => {},
}));
vi.mock("../attention-overview", () => ({ useShellCounters: vi.fn() }));
vi.mock("antd", () => ({
  Modal: ({ open, onOk, children }: { open: boolean; onOk(): void; children: ReactNode }) =>
    open && <div role="dialog">{children}<button onClick={onOk}>Confirmă</button></div>,
}));

it("confirms hidden unreads and retries the same snapshot independently of operational notices", async () => {
  const restore = enableReactActEnvironment();
  const counters = { communicationUnread: 0, communicationHiddenUnread: true,
    taskSummary: null, notificationSummary: null, singleActiveTaskId: null };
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
    await dispatchClick(confirm);
    expect(api.mock.calls.slice(1).map(c => c.slice(0, 3))).toEqual([
      ["synthetic", "/read-selection", { threads: thresholds }],
      ["synthetic", "/read-selection", { threads: thresholds }],
    ]);
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    vi.mocked(useShellCounters).mockReturnValue({ ...counters, communicationHiddenUnread: false });
    await view.rerender(<CommunicationReadControls token="synthetic" />);
    expect(button.disabled).toBe(true);
    expect(operational).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("barrels:notifications-changed", operational);
    await view.unmount();
    restore();
  }
});
