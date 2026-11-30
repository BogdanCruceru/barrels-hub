// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { CommunicationComposer } from "./CommunicationComposer";
import { assertPwaUpdateSafe, pwaOperations } from "../pwa-update-safety";
import {
  mountReact,
  enableReactActEnvironment,
  dispatchClick,
  dispatchEventInAct,
} from "../test/mounted-react";

it("retains an uncertain upload until explicit cancellation succeeds and leaves the empty composer safe", async () => {
  const restoreAct = enableReactActEnvironment();
  const paths: string[] = [];
  let cancels = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      paths.push(path);
      if (path.endsWith("/media"))
        return Response.json({ ready: false, url: "https://upload.invalid/lab" });
      if (path.endsWith("/cancel"))
        return ++cancels === 1
          ? Response.json({ message: "retry" }, { status: 503 })
          : Response.json({ cancelled: true });
      throw new TypeError("synthetic network loss");
    }),
  );
  const sent = vi.fn();
  const mounted = await mountReact(
    <CommunicationComposer
      id={crypto.randomUUID()}
      token="synthetic"
      userId={crypto.randomUUID()}
      kind="REPLY"
      onSent={sent}
    />,
  );
  const button = (name: string) =>
    [...mounted.container.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;
  try {
    await dispatchClick(button("Atașează"));
    const field = mounted.container.querySelector<HTMLInputElement>(
      'input[accept="application/pdf,.pdf"]',
    )!;
    Object.defineProperty(field, "files", {
      value: [new File(["fixture"], "file.pdf", { type: "application/pdf" })],
    });
    await dispatchEventInAct(field, new Event("change", { bubbles: true }));
    await dispatchClick(button("Trimite"));
    expect(pwaOperations.uncertainWrite).toBe(true);
    await dispatchClick(button("Elimină"));
    expect(button("Elimină")).toBeDefined();
    expect(() => assertPwaUpdateSafe(document, true)).toThrow();
    await dispatchClick(button("Elimină"));
    expect(button("Elimină")).toBeUndefined();
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(() => assertPwaUpdateSafe(document, true)).not.toThrow();
    expect(sent).not.toHaveBeenCalled();
    expect(paths.filter((p) => p.endsWith("/cancel"))).toHaveLength(2);
  } finally {
    await mounted.unmount();
    restoreAct();
    vi.unstubAllGlobals();
  }
});
