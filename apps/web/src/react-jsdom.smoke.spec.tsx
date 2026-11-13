// @vitest-environment jsdom

import { StrictMode, act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";

it("mounts React effects, rerenders, and cleans up in StrictMode", async () => {
  const actEnvironment = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };
  const previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  const container = document.createElement("div");
  const effects: string[] = [];
  const cleanups: string[] = [];
  document.body.append(container);
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(container);

  function Probe({ label }: { label: string }): React.JSX.Element {
    useEffect(() => {
      effects.push(label);
      return () => {
        cleanups.push(label);
      };
    }, [label]);
    return <span>{label}</span>;
  }

  try {
    expect(window.document).toBe(document);
    await act(async () => {
      root.render(
        <StrictMode>
          <Probe label="first" />
        </StrictMode>,
      );
    });
    expect(container.textContent).toBe("first");
    expect(effects).toEqual(["first", "first"]);
    expect(cleanups).toEqual(["first"]);

    await act(async () => {
      root.render(
        <StrictMode>
          <Probe label="second" />
        </StrictMode>,
      );
    });
    expect(container.textContent).toBe("second");
    expect(effects).toEqual(["first", "first", "second"]);
    expect(cleanups).toEqual(["first", "first"]);

    await act(async () => root.unmount());
    expect(container.childElementCount).toBe(0);
    expect(cleanups).toEqual(["first", "first", "second"]);
  } finally {
    container.remove();
    if (previousActEnvironment === undefined) {
      delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    } else {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    }
  }
});
