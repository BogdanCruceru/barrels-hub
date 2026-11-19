// @vitest-environment jsdom

import type { AttachmentDto } from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import {
  advanceTimers,
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { AttachmentPanel } from "./AttachmentPanel";
import {
  getAttachmentFeatureAvailability,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";
import { ATTACHMENT_MAX_POLLING_MS, ATTACHMENT_POLL_INTERVAL_MS } from "./attachment-ui-policy";

const apiMocks = vi.hoisted(() => ({
  listRequestAttachments: vi.fn(),
  listTaskAttachments: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  listRequestAttachments: apiMocks.listRequestAttachments,
  listTaskAttachments: apiMocks.listTaskAttachments,
}));

const requestA = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const requestB = "c87592a5-89d1-4dc4-bdf2-015fa46c249a";
const initialTime = new Date("2026-08-23T00:00:00.000Z");

function attachment(status: AttachmentDto["status"]): AttachmentDto {
  return {
    createdAt: initialTime.toISOString(),
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 1024,
    id: "f019ac4d-9de6-4af1-942d-f651c4aa2108",
    role: "REPORT",
    status,
    updatedAt: initialTime.toISOString(),
    uploadedByUserId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
    workRequestId: requestA,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: (value) => resolvePromise?.(value) };
}

function panel(targetId = requestA): React.JSX.Element {
  return createElement(AttachmentPanel, {
    targetId,
    targetType: "request",
    token: "test-token",
  });
}

function photoButton(container: HTMLElement, index = 0): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll("button")).filter((button) =>
    button.textContent?.startsWith("Fotografii"),
  );
  const button = buttons[index];
  if (!(button instanceof HTMLButtonElement)) throw new Error("Photo button is missing.");
  return button;
}

function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
}

function setVisibility(visibilityState: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: visibilityState,
  });
}

describe("AttachmentPanel mounted React lifecycle", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let originalOnlineDescriptor: PropertyDescriptor | undefined;
  let originalVisibilityDescriptor: PropertyDescriptor | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    originalOnlineDescriptor = Object.getOwnPropertyDescriptor(navigator, "onLine");
    originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
    setNavigatorOnline(true);
    setVisibility("visible");
    vi.useFakeTimers();
    vi.setSystemTime(initialTime);
    apiMocks.listRequestAttachments.mockReset();
    apiMocks.listTaskAttachments.mockReset();
    resetAttachmentFeatureAvailabilityForTests();
    errorSpy = vi.spyOn(console, "error");
    warnSpy = vi.spyOn(console, "warn");
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    const unexpectedErrors = [...errorSpy.mock.calls];
    const unexpectedWarnings = [...warnSpy.mock.calls];
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    vi.useRealTimers();
    resetAttachmentFeatureAvailabilityForTests();
    if (originalOnlineDescriptor) {
      Object.defineProperty(navigator, "onLine", originalOnlineDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "onLine");
    }
    if (originalVisibilityDescriptor) {
      Object.defineProperty(document, "visibilityState", originalVisibilityDescriptor);
    }
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountPanel(targetId = requestA): Promise<MountedReact> {
    const mounted = await mountReact(panel(targetId));
    mountedRoots.push(mounted);
    return mounted;
  }

  it("loads only after expand, polls pending attachments, and stops for terminal state", async () => {
    apiMocks.listRequestAttachments
      .mockResolvedValueOnce([attachment("PROCESSING")])
      .mockResolvedValueOnce([{ ...attachment("AVAILABLE"), normalizedMimeType: "image/jpeg" }]);
    const mounted = await mountPanel();

    expect(apiMocks.listRequestAttachments).not.toHaveBeenCalled();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
    expect(photoButton(mounted.container).textContent).toBe("Fotografii (0)");

    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);
    expect(photoButton(mounted.container).textContent).toBe("Fotografii (1)");

    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 3);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);
  });

  it("blocks online, visibility, and timer refresh after the exact disabled response", async () => {
    setNavigatorOnline(false);
    setVisibility("hidden");
    apiMocks.listRequestAttachments.mockRejectedValueOnce(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
    expect(mounted.container.textContent).toContain("Fotografii (0)");
    expect(mounted.container.textContent).toContain("Fotografiile nu sunt disponibile momentan.");

    setNavigatorOnline(true);
    await dispatchEventInAct(window, new Event("online"));
    setVisibility("visible");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 3);

    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
  });

  it("blocks resume events and polling after collapse through the real button", async () => {
    apiMocks.listRequestAttachments.mockResolvedValue([attachment("PROCESSING")]);
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);

    await dispatchClick(photoButton(mounted.container));
    setNavigatorOnline(false);
    await dispatchEventInAct(window, new Event("offline"));
    setVisibility("hidden");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    setNavigatorOnline(true);
    await dispatchEventInAct(window, new Event("online"));
    setVisibility("visible");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 3);

    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
  });

  it("does not resume automatic work after the polling deadline", async () => {
    apiMocks.listRequestAttachments.mockResolvedValue([attachment("PROCESSING")]);
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);

    vi.setSystemTime(initialTime.getTime() + ATTACHMENT_MAX_POLLING_MS);
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
    setNavigatorOnline(false);
    await dispatchEventInAct(window, new Event("offline"));
    setNavigatorOnline(true);
    await dispatchEventInAct(window, new Event("online"));
    setVisibility("hidden");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    setVisibility("visible");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 2);

    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
  });

  it("removes mounted effects and ignores a deferred completion after unmount", async () => {
    const pendingPoll = deferred<AttachmentDto[]>();
    apiMocks.listRequestAttachments
      .mockResolvedValueOnce([attachment("PROCESSING")])
      .mockReturnValueOnce(pendingPoll.promise);
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);

    await mounted.unmount();
    pendingPoll.resolve([attachment("AVAILABLE")]);
    await flushReact();
    setNavigatorOnline(false);
    window.dispatchEvent(new Event("offline"));
    setNavigatorOnline(true);
    window.dispatchEvent(new Event("online"));
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 2);

    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);
  });

  it("keeps disabled sticky when another mounted panel resolves successfully late", async () => {
    const lateSuccess = deferred<AttachmentDto[]>();
    apiMocks.listRequestAttachments.mockImplementation((_token: string, targetId: string) => {
      if (targetId === requestA) return lateSuccess.promise;
      return Promise.reject(new ApiError("Unavailable", 503, "attachments_unavailable"));
    });
    const mounted = await mountReact(createElement("div", null, panel(requestA), panel(requestB)));
    mountedRoots.push(mounted);
    const [buttonA, buttonB] = Array.from(mounted.container.querySelectorAll("button"));
    if (!buttonA || !buttonB) throw new Error("Mounted photo buttons are missing.");

    await dispatchClick(buttonA);
    await dispatchClick(buttonB);
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);
    expect(getAttachmentFeatureAvailability()).toBe("disabled");

    await runInAct(async () => {
      lateSuccess.resolve([attachment("PROCESSING")]);
      await lateSuccess.promise;
    });
    await dispatchEventInAct(window, new Event("online"));
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 2);

    expect(getAttachmentFeatureAvailability()).toBe("disabled");
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);
  });

  it("refreshes exactly once when hidden processing returns visible", async () => {
    apiMocks.listRequestAttachments.mockResolvedValue([attachment("PROCESSING")]);
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    setVisibility("hidden");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 3);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);

    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(3);
  });

  it("refreshes exactly once when offline processing returns online", async () => {
    apiMocks.listRequestAttachments.mockResolvedValue([attachment("PROCESSING")]);
    const mounted = await mountPanel();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    setNavigatorOnline(false);
    await dispatchEventInAct(window, new Event("offline"));
    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS * 3);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);

    setNavigatorOnline(true);
    await dispatchEventInAct(window, new Event("online"));
    await dispatchEventInAct(window, new Event("online"));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(2);

    await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(3);
  });
});
