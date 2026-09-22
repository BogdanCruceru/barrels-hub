// @vitest-environment jsdom

import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskDeadlinePicker, type TaskDeadlineParts } from "./TaskDeadlinePicker";
import {
  dispatchClick,
  enableReactActEnvironment,
  flushReact,
  mountReact,
  type MountedReact,
} from "./test/mounted-react";

const initialDeadline: TaskDeadlineParts = {
  date: "2030-09-03",
  hour: "17",
  minute: "00",
};

const emptyDeadline: TaskDeadlineParts = { date: "", hour: "", minute: "00" };
const parentUpdatedDeadline: TaskDeadlineParts = {
  date: "2030-09-04",
  hour: "18",
  minute: "10",
};

function Harness({
  initial = initialDeadline,
  minuteStep = 5,
}: {
  initial?: TaskDeadlineParts;
  minuteStep?: 1 | 5;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  const [confirmed, setConfirmed] = useState("");
  const [confirmCount, setConfirmCount] = useState(0);

  return createElement(
    "div",
    null,
    createElement(TaskDeadlinePicker, {
      minuteStep,
      onClear: () => {
        setValue(emptyDeadline);
        setConfirmed("");
      },
      onConfirm: (nextValue) => {
        setValue(nextValue);
        setConfirmed(JSON.stringify(nextValue));
        setConfirmCount((count) => count + 1);
      },
      value,
    }),
    createElement("output", { "data-testid": "confirmed" }, confirmed),
    createElement("output", { "data-testid": "confirm-count" }, String(confirmCount)),
    createElement("output", { "data-testid": "deadline" }, JSON.stringify(value)),
  );
}

function ParentValueHarness(): React.JSX.Element {
  const [value, setValue] = useState(initialDeadline);

  return createElement(
    "div",
    null,
    createElement(TaskDeadlinePicker, {
      onClear: () => setValue(emptyDeadline),
      onConfirm: setValue,
      value,
    }),
    createElement(
      "button",
      { "data-testid": "parent-change", onClick: () => setValue(parentUpdatedDeadline) },
      "Change parent deadline",
    ),
    createElement("output", { "data-testid": "deadline" }, JSON.stringify(value)),
  );
}

function popup(): HTMLElement {
  const element = document.querySelector(".ant-picker-dropdown");
  if (!(element instanceof HTMLElement)) throw new Error("DatePicker popup is missing.");
  return element;
}

function timeColumn(index: number): HTMLElement {
  const column = popup().querySelectorAll(".ant-picker-time-panel-column").item(index);
  if (!(column instanceof HTMLElement)) throw new Error(`Time column ${index} is missing.`);
  return column;
}

function timeCell(column: HTMLElement, value: string): HTMLLIElement {
  const cell = Array.from(column.querySelectorAll("li")).find(
    (candidate) => candidate.textContent?.trim() === value,
  );
  if (!(cell instanceof HTMLLIElement)) throw new Error(`Time cell ${value} is missing.`);
  return cell;
}

function timeLabels(): string[] {
  return Array.from(
    popup().querySelectorAll(".assignment-deadline-time-label"),
    (label) => label.textContent?.trim() ?? "",
  );
}

describe("TaskDeadlinePicker", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    vi.stubGlobal("ResizeObserver", class {
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: false,
        media: "",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      })),
      writable: true,
    });
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    document.body.querySelectorAll(".ant-picker-dropdown").forEach((element) => element.remove());
    vi.unstubAllGlobals();
    restoreActEnvironment?.();
  });

  it("uses 5-minute increments and commits only after explicit confirmation", async () => {
    const mounted = await mountReact(createElement(Harness));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    await dispatchClick(input);
    await flushReact();

    expect(timeLabels()).toEqual(["Oră", "Min."]);
    const minuteValues = Array.from(timeColumn(1).querySelectorAll("li"), (cell) =>
      cell.textContent?.trim(),
    );
    expect(minuteValues).toEqual(["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"]);
    expect(minuteValues).not.toContain("01");

    const dateCell = popup().querySelector('td[title="2030-09-04"]');
    if (!(dateCell instanceof HTMLTableCellElement)) throw new Error("Date cell is missing.");
    await dispatchClick(dateCell);
    await dispatchClick(timeCell(timeColumn(0), "18"));
    await dispatchClick(timeCell(timeColumn(1), "25"));
    await flushReact();
    expect(mounted.container.querySelector("output")?.textContent).toBe("");
    expect(mounted.container.querySelector('[data-testid="confirm-count"]')?.textContent).toBe("0");

    const ok = popup().querySelector(".ant-picker-ok button");
    if (!(ok instanceof HTMLButtonElement)) throw new Error("DatePicker confirmation button is missing.");
    await dispatchClick(ok);
    await flushReact();

    expect(mounted.container.querySelector("output")?.textContent).toBe(
      JSON.stringify({ date: "2030-09-04", hour: "18", minute: "25" }),
    );
    expect(mounted.container.querySelector('[data-testid="confirm-count"]')?.textContent).toBe("1");
    expect(input.value).toBe("04.09.2030 18:25");
  });

  it("keeps all minute values available for the review scheduler mode", async () => {
    const mounted = await mountReact(createElement(Harness, { minuteStep: 1 }));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    await dispatchClick(input);
    await flushReact();

    expect(timeLabels()).toEqual(["Oră", "Min."]);
    const minuteValues = Array.from(timeColumn(1).querySelectorAll("li"), (cell) =>
      cell.textContent?.trim(),
    );
    expect(minuteValues).toHaveLength(60);
    expect(minuteValues[0]).toBe("00");
    expect(minuteValues[59]).toBe("59");
  });

  it("starts a new deadline at minute 00", async () => {
    const mounted = await mountReact(createElement(Harness, { initial: emptyDeadline }));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    await dispatchClick(input);
    await flushReact();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const title = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    const dateCell = popup().querySelector(`td[title="${title}"]`);
    if (!(dateCell instanceof HTMLTableCellElement)) throw new Error("Tomorrow date cell is missing.");
    await dispatchClick(dateCell);
    const ok = popup().querySelector(".ant-picker-ok button");
    if (!(ok instanceof HTMLButtonElement)) throw new Error("DatePicker confirmation button is missing.");
    await dispatchClick(ok);
    await flushReact();

    expect(mounted.container.querySelector('[data-testid="deadline"]')?.textContent).toContain(
      '"minute":"00"',
    );
  });

  it("keeps an unconfirmed change out of the committed parent state", async () => {
    const mounted = await mountReact(createElement(Harness));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    await dispatchClick(input);
    await flushReact();
    await dispatchClick(timeCell(timeColumn(1), "35"));
    await flushReact();

    expect(mounted.container.querySelector("output")?.textContent).toBe("");
    expect(mounted.container.querySelector('[data-testid="confirm-count"]')?.textContent).toBe("0");
    expect(mounted.container.querySelector('[data-testid="deadline"]')?.textContent).toBe(
      JSON.stringify(initialDeadline),
    );
    expect(input.value).toBe("03.09.2030 17:35");
  });

  it("clears the deadline and preserves the empty-date/minute-00 reset", async () => {
    const mounted = await mountReact(createElement(Harness));
    mountedRoots.push(mounted);

    const clear = mounted.container.querySelector(".ant-picker-clear");
    if (!(clear instanceof HTMLElement)) throw new Error("DatePicker clear control is missing.");
    await dispatchClick(clear);
    await flushReact();
    expect(mounted.container.querySelector("output")?.textContent).toBe("");
    expect(mounted.container.querySelector('[data-testid="confirm-count"]')?.textContent).toBe("0");
    expect(mounted.container.querySelector('[data-testid="deadline"]')?.textContent).toBe(
      JSON.stringify(emptyDeadline),
    );
    const clearedInput = mounted.container.querySelector("input");
    if (!(clearedInput instanceof HTMLInputElement)) throw new Error("Cleared deadline input is missing.");
    expect(clearedInput.value).toBe("");
  });

  it("reflects a later parent deadline change without retaining an obsolete draft", async () => {
    const mounted = await mountReact(createElement(ParentValueHarness));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    await dispatchClick(input);
    await flushReact();
    await dispatchClick(timeCell(timeColumn(1), "35"));
    await flushReact();

    const parentChange = mounted.container.querySelector('[data-testid="parent-change"]');
    if (!(parentChange instanceof HTMLButtonElement)) throw new Error("Parent change control is missing.");
    await dispatchClick(parentChange);
    await flushReact();

    expect(mounted.container.querySelector('[data-testid="deadline"]')?.textContent).toBe(
      JSON.stringify(parentUpdatedDeadline),
    );
    const updatedInput = mounted.container.querySelector("input");
    if (!(updatedInput instanceof HTMLInputElement)) throw new Error("Updated deadline input is missing.");
    expect(updatedInput.value).toBe("04.09.2030 18:10");

    await dispatchClick(updatedInput);
    await flushReact();
    expect(document.querySelector(".ant-picker-dropdown")).not.toBeNull();
    expect(updatedInput.value).toBe("04.09.2030 18:10");
  });

  it("keeps exact existing values when they are displayed, without rounding them", async () => {
    const nonGrid: TaskDeadlineParts = { date: "2030-09-03", hour: "18", minute: "13" };
    const mounted = await mountReact(createElement(Harness, { initial: nonGrid }));
    mountedRoots.push(mounted);
    const input = mounted.container.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");

    expect(input.value).toBe("03.09.2030 18:13");
    await dispatchClick(input);
    await flushReact();
    expect(input.value).toBe("03.09.2030 18:13");
  });
});
