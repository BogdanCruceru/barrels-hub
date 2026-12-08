// @vitest-environment jsdom
import type { CommunicationWrite } from "@barrels/contracts";
import { expect, it, vi } from "vitest";
import {
  advanceTimers,
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { CommunicationComposer } from "./CommunicationComposer";

it.each([
  { name: "same-count recipient replacement", paginated: false },
  { name: "recipient count drops below the current page", paginated: true },
])("opens the refreshed list and requires a new click when $name", async ({ paginated }) => {
  const id = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const onSent = vi.fn();
  const original = [
    { id: crypto.randomUUID(), name: "Destinatar QA A" },
    { id: crypto.randomUUID(), name: "Destinatar QA B" },
    ...Array.from({ length: paginated ? 29 : 0 }, (_, index) => ({
      id: crypto.randomUUID(), name: "Destinatar QA " + String(index + 1),
    })),
  ];
  const updated = [
    original[0]!,
    { id: crypto.randomUUID(), name: "Destinatar QA C" },
  ];
  let eligible = original;
  const oldFingerprint = "a".repeat(64);
  const newFingerprint = "b".repeat(64);
  const outbound: Extract<CommunicationWrite, { kind: "FIRST" }>[] = [];
  let draft = false;
  const previewOffsets: number[] = [];

  vi.useFakeTimers();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://localhost");
    if (pathname.endsWith("/catalog")) return Response.json({ locations: [], divisions: [] });
    if (pathname.endsWith("/directory")) return Response.json(eligible);
    if (pathname.endsWith("/preview")) {
      const { criteria, offset } = JSON.parse(String(init?.body));
      if (!criteria.all) return Response.json({ total: 0, people: [], fingerprint: oldFingerprint });
      previewOffsets.push(offset);
      return Response.json({
        total: eligible.length,
        people: eligible.slice(offset, offset + 30),
        fingerprint: eligible === original ? oldFingerprint : newFingerprint,
      });
    }
    if (pathname.endsWith(id + "/draft")) {
      expect(draft).toBe(false);
      draft = true;
      return Response.json({ id }, { status: 201 });
    }
    if (pathname.endsWith(id + "/messages")) {
      const write = JSON.parse(String(init?.body));
      if (!draft) return Response.json({ message: "Not Found" }, { status: 404 });
      outbound.push(write);
      if (write.recipients.fingerprint !== newFingerprint) {
        return Response.json({ message: "Lista destinatarilor s-a schimbat. Verifică lista actualizată." },
          { status: 409 });
      }
      return Response.json({ id: "qa-message", seq: 1 }, { status: 201 });
    }
    throw new Error("Unplanned communications request: " + pathname);
  });
  const restore = enableReactActEnvironment();
  const view = await mountReact(
    <CommunicationComposer token="synthetic" id={id} userId={userId} kind="FIRST" onSent={onSent} />,
  );
  const composer = view.container;
  const primary = () => composer.querySelector<HTMLButtonElement>(".communication-send-actions .primary")!;
  const disclosure = () => composer.querySelector<HTMLButtonElement>(".communication-recipients > button[aria-expanded]")!;
  const recipients = () => Array.from(composer.querySelectorAll(".communication-recipient-list li"), item => item.textContent);
  const title = composer.querySelector<HTMLInputElement>('input[aria-label="Subiect"]')!;
  const message = composer.querySelector<HTMLTextAreaElement>("textarea")!;
  async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    await dispatchEventInAct(field, new Event("input", { bubbles: true }));
  }
  try {
    await fill(title, "Subiect de test");
    await fill(message, "Textul trebuie păstrat");
    await runInAct(() => composer.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await advanceTimers(200);
    expect(primary().textContent).toBe("Trimite către " + original.length + " destinatari");
    expect(disclosure().getAttribute("aria-expanded")).toBe("false");
    expect(recipients()).toEqual([]);
    expect(previewOffsets).toEqual([0]);
    if (paginated) {
      await dispatchClick(disclosure());
      const next = Array.from(composer.querySelectorAll("button")).find(item => item.textContent === "Mai departe")!;
      await dispatchClick(next);
      await advanceTimers(200);
      expect(recipients()).toEqual([original.at(-1)!.name]);
    }

    eligible = updated;
    await dispatchClick(primary());
    expect(outbound).toHaveLength(1);
    expect(outbound[0]!.recipients).toMatchObject({ fingerprint: oldFingerprint, confirmedAll: true });
    expect(primary().disabled).toBe(true);
    expect(message.value).toBe("Textul trebuie păstrat");
    expect(onSent).not.toHaveBeenCalled();
    await advanceTimers(200);
    expect(previewOffsets).toEqual(paginated ? [0, 30, 0] : [0, 0]);
    expect(disclosure().getAttribute("aria-expanded")).toBe("true");
    expect(recipients()).toEqual(updated.map(person => person.name));
    expect(primary().textContent).toBe("Trimite către 2 destinatari");
    expect(outbound).toHaveLength(1);

    await dispatchClick(primary());
    expect(outbound).toHaveLength(2);
    expect(outbound[1]!.recipients).toMatchObject({ fingerprint: newFingerprint, confirmedAll: true });
    expect(onSent).toHaveBeenCalledOnce();
  } finally {
    await view.unmount();
    restore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
