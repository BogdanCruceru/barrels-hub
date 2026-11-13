import type { AttachmentDto } from "@barrels/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import {
  disableAttachmentFeatureIfUnavailable,
  getAttachmentFeatureAvailability,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";
import {
  AttachmentAutoRefreshController,
  type AttachmentAutoRefreshSnapshot,
  AttachmentRequestFence,
  runFencedAttachmentRequest,
} from "./attachment-panel-lifecycle";
import { ATTACHMENT_MAX_POLLING_MS } from "./attachment-ui-policy";

class TestWindowTarget extends EventTarget {
  online = true;
  private intervalSequence = 0;
  private readonly intervals = new Map<number, () => void>();

  clearInterval(intervalId: number): void {
    this.intervals.delete(intervalId);
  }

  setInterval(handler: () => void): number {
    this.intervalSequence += 1;
    this.intervals.set(this.intervalSequence, handler);
    return this.intervalSequence;
  }

  activeIntervalCount(): number {
    return this.intervals.size;
  }

  tickIntervals(): void {
    for (const handler of [...this.intervals.values()]) handler();
  }
}

class TestDocumentTarget extends EventTarget {
  visible = true;
}

function createLifecycleHarness(
  overrides: Partial<AttachmentAutoRefreshSnapshot> = {},
  initialNow = 1_000_000,
): {
  controller: AttachmentAutoRefreshController;
  documentTarget: TestDocumentTarget;
  expirePolling: ReturnType<typeof vi.fn>;
  refresh: ReturnType<typeof vi.fn>;
  setNow(next: number): void;
  snapshot: AttachmentAutoRefreshSnapshot;
  windowTarget: TestWindowTarget;
} {
  let now = initialNow;
  const snapshot: AttachmentAutoRefreshSnapshot = {
    expanded: true,
    online: true,
    pending: true,
    pollingExpired: false,
    pollingStartedAt: initialNow,
    visible: true,
    ...overrides,
  };
  const windowTarget = new TestWindowTarget();
  const documentTarget = new TestDocumentTarget();
  windowTarget.online = snapshot.online;
  documentTarget.visible = snapshot.visible;
  const refresh = vi.fn();
  const expirePolling = vi.fn(() => {
    snapshot.pollingExpired = true;
  });
  const controller = new AttachmentAutoRefreshController({
    expirePolling,
    now: () => now,
    readOnline: () => windowTarget.online,
    readSnapshot: () => snapshot,
    readVisible: () => documentTarget.visible,
    refresh,
    setOnline: (next) => {
      snapshot.online = next;
    },
    setVisible: (next) => {
      snapshot.visible = next;
    },
  });
  controller.mount(documentTarget, windowTarget);
  return {
    controller,
    documentTarget,
    expirePolling,
    refresh,
    setNow(next) {
      now = next;
    },
    snapshot,
    windowTarget,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve(value) {
      resolvePromise?.(value);
    },
  };
}

function resume(
  harness: ReturnType<typeof createLifecycleHarness>,
  event: "online" | "visibilitychange",
): void {
  if (event === "online") {
    harness.windowTarget.online = true;
    harness.windowTarget.dispatchEvent(new Event("online"));
    return;
  }
  harness.documentTarget.visible = true;
  harness.documentTarget.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => resetAttachmentFeatureAvailabilityForTests());

describe("AttachmentPanel request fencing", () => {
  it("ignores a late success after another interaction disables attachments", async () => {
    const fence = new AttachmentRequestFence();
    fence.mount();
    const result = deferred<AttachmentDto[]>();
    const onSuccess = vi.fn();
    const request = runFencedAttachmentRequest({
      fence,
      isApplicable: () => getAttachmentFeatureAvailability() !== "disabled",
      onComplete: vi.fn(),
      onError: vi.fn(),
      onStart: vi.fn(),
      onSuccess,
      request: () => result.promise,
    });

    expect(
      disableAttachmentFeatureIfUnavailable(
        new ApiError("Unavailable", 503, "attachments_unavailable"),
      ),
    ).toBe(true);
    result.resolve([]);
    await request;

    expect(onSuccess).not.toHaveBeenCalled();
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
  });

  it("ignores stale completion after collapse or unmount", async () => {
    const fence = new AttachmentRequestFence();
    fence.mount();
    const result = deferred<AttachmentDto[]>();
    const onComplete = vi.fn();
    const onSuccess = vi.fn();
    const request = runFencedAttachmentRequest({
      fence,
      isApplicable: () => true,
      onComplete,
      onError: vi.fn(),
      onStart: vi.fn(),
      onSuccess,
      request: () => result.promise,
    });

    fence.invalidate();
    fence.unmount();
    result.resolve([]);
    await request;

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe("AttachmentPanel mounted auto-refresh lifecycle", () => {
  it.each([
    ["online", { online: false, visible: true }],
    ["visibilitychange", { online: true, visible: false }],
  ] as const)("does not refresh disabled attachments on %s resume", (event, state) => {
    disableAttachmentFeatureIfUnavailable(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const harness = createLifecycleHarness(state);

    resume(harness, event);

    expect(harness.refresh).not.toHaveBeenCalled();
    expect(harness.windowTarget.activeIntervalCount()).toBe(0);
    harness.controller.unmount();
  });

  it.each([
    ["online", { expanded: false, online: false, visible: true }],
    ["visibilitychange", { expanded: false, online: true, visible: false }],
  ] as const)("does not refresh a collapsed panel on %s resume", (event, state) => {
    const harness = createLifecycleHarness(state);

    resume(harness, event);

    expect(harness.refresh).not.toHaveBeenCalled();
    expect(harness.windowTarget.activeIntervalCount()).toBe(0);
    harness.controller.unmount();
  });

  it.each([
    ["online", { online: false, visible: true }],
    ["visibilitychange", { online: true, visible: false }],
  ] as const)("does not refresh after the polling deadline on %s resume", (event, state) => {
    const harness = createLifecycleHarness(state);
    harness.setNow(1_000_000 + ATTACHMENT_MAX_POLLING_MS);

    resume(harness, event);

    expect(harness.refresh).not.toHaveBeenCalled();
    expect(harness.expirePolling).toHaveBeenCalledTimes(1);
    expect(harness.windowTarget.activeIntervalCount()).toBe(0);
    harness.controller.unmount();
  });

  it("refreshes exactly once when eligible processing returns to foreground", () => {
    const harness = createLifecycleHarness({ visible: false });

    harness.documentTarget.visible = true;
    harness.documentTarget.dispatchEvent(new Event("visibilitychange"));
    harness.documentTarget.dispatchEvent(new Event("visibilitychange"));

    expect(harness.refresh).toHaveBeenCalledTimes(1);
    expect(harness.windowTarget.activeIntervalCount()).toBe(1);
    harness.controller.unmount();
  });

  it("maintains one interval and removes interval and listeners on unmount", () => {
    const harness = createLifecycleHarness();
    harness.controller.syncPolling();
    harness.controller.syncPolling();
    expect(harness.windowTarget.activeIntervalCount()).toBe(1);

    harness.windowTarget.tickIntervals();
    expect(harness.refresh).toHaveBeenCalledTimes(1);
    harness.controller.unmount();
    expect(harness.windowTarget.activeIntervalCount()).toBe(0);

    harness.snapshot.online = false;
    harness.windowTarget.online = true;
    harness.windowTarget.dispatchEvent(new Event("online"));
    harness.snapshot.visible = false;
    harness.documentTarget.visible = true;
    harness.documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not poll terminal attachment state", () => {
    const harness = createLifecycleHarness({ pending: false });
    harness.controller.syncPolling();
    harness.windowTarget.tickIntervals();
    expect(harness.refresh).not.toHaveBeenCalled();
    expect(harness.windowTarget.activeIntervalCount()).toBe(0);
    harness.controller.unmount();
  });
});
