// @vitest-environment jsdom
import { useRef } from "react";
import { it, expect, vi } from "vitest";
import { advanceTimers, enableReactActEnvironment, mountReact } from "../test/mounted-react";
import { contiguousRead, useVisibleRead, visibleMessage } from "./useVisibleRead";

it("requires continuous coverage of a tall message and contiguous message numbers", () => {
  expect(visibleMessage(1000, 650, 1000, 350, 0)).toEqual({ seen: false, covered: 0 });
  const start = visibleMessage(1000, 0, 350, 350, 0);
  const middle = visibleMessage(1000, 348, 698, 350, start.covered);
  expect(visibleMessage(1000, 680, 1000, 350, middle.covered).seen).toBe(true);
  expect(contiguousRead(7, new Set([8, 10, 11]))).toBe(8);
});

it("acknowledges only exposed foreground rows, batches them, waits for gaps and does not overlap writes", async () => {
  const cleanup = enableReactActEnvironment();
  vi.useFakeTimers();
  let hidden = true,
    focused = true,
    cover = false,
    offset = 1,
    release!: () => void;
  const descriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  const hiddenDescriptor = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: (_x: number, y: number) =>
      cover
        ? document.body
        : document.querySelector('[data-message-seq="' + (offset + Math.floor(y / 50)) + '"]'),
  });
  const rect = (top: number, height: number) => ({
    left: 0,
    right: 200,
    width: 200,
    top,
    bottom: top + height,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === "OL"
      ? rect(0, 100)
      : rect((Number(this.dataset.messageSeq) - offset) * 50, 50);
  });
  const send = vi.fn(async (_seq: number) => {
    await new Promise<void>((done) => {
      release = done;
    });
  });
  const rows = [1, 2, 3, 4];
  function Chat({ enabled = true }: { enabled?: boolean }) {
    const list = useRef<HTMLOListElement>(null);
    useVisibleRead(list, 0, rows, enabled, send);
    return (
      <ol ref={list}>
        {rows.map((i) => (
          <li key={i} data-message-seq={i}>
            {i}
          </li>
        ))}
      </ol>
    );
  }
  const view = await mountReact(<Chat />);
  const inspect = async () => {
    window.dispatchEvent(new Event("scroll"));
    await advanceTimers(220);
  };
  try {
    await inspect();
    expect(send).not.toHaveBeenCalled();
    hidden = false;
    focused = false;
    await inspect();
    expect(send).not.toHaveBeenCalled();
    focused = true;
    cover = true;
    await inspect();
    expect(send).not.toHaveBeenCalled();
    cover = false;
    offset = 3;
    await inspect();
    expect(send).not.toHaveBeenCalled();
    offset = 1;
    await view.rerender(<Chat enabled={false} />);
    await inspect();
    expect(send).not.toHaveBeenCalled();
    await view.rerender(<Chat />);
    await inspect();
    expect(send.mock.calls).toEqual([[4]]);
    await inspect();
    expect(send).toHaveBeenCalledTimes(1);
    release();
    await advanceTimers(300);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    await view.unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    cleanup();
    if (descriptor) Object.defineProperty(document, "elementFromPoint", descriptor);
    else Reflect.deleteProperty(document, "elementFromPoint");
    if (hiddenDescriptor) Object.defineProperty(document, "hidden", hiddenDescriptor);
    else Reflect.deleteProperty(document, "hidden");
  }
});
