import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

export interface MountedReact {
  container: HTMLDivElement;
  rerender(node: ReactNode): Promise<void>;
  unmount(): Promise<void>;
}

export function enableReactActEnvironment(): () => void {
  const actEnvironment = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };
  const previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    if (previous === undefined) {
      delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    } else {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  };
}

export async function flushReact(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

export async function runInAct(action: () => void | Promise<void>): Promise<void> {
  await act(async () => {
    await action();
  });
}

export async function mountReact(node: ReactNode): Promise<MountedReact> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let mounted = true;

  await act(async () => root.render(node));

  return {
    container,
    async rerender(nextNode) {
      if (!mounted) throw new Error("Cannot rerender an unmounted React root.");
      await act(async () => root.render(nextNode));
    },
    async unmount() {
      if (!mounted) return;
      mounted = false;
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

export async function dispatchClick(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

export async function dispatchEventInAct(target: EventTarget, event: Event): Promise<void> {
  await act(async () => {
    target.dispatchEvent(event);
  });
}

export async function advanceTimers(milliseconds: number): Promise<void> {
  await act(async () => {
    await import("vitest").then(({ vi }) => vi.advanceTimersByTimeAsync(milliseconds));
  });
}
