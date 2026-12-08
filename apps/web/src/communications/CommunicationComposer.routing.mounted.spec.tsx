// @vitest-environment jsdom
import type { CommunicationWrite } from "@barrels/contracts";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { App } from "../App";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, mountReact, runInAct } from "../test/mounted-react";

type First = Extract<CommunicationWrite, { kind: "FIRST" }>;
const fixture = vi.hoisted(() => ({
  drafts: new Set<string>(),
  published: new Map<string, First>(),
  sequence: [] as string[],
}));

vi.mock("../auth", () => ({
  useAuth: () => ({
    principal: { displayName: "Synthetic Manager", locationIds: [], roles: ["EXECUTIVE_MANAGER"], userId: "qa-manager" },
    status: "authenticated",
    token: "synthetic",
  }),
}));

vi.mock("../AppShell", async () => {
  const { Outlet } = await import("react-router-dom");
  const { AppBackNavigation } = await import("../app-navigation");
  return { AppShell: () => <AppBackNavigation manager><Outlet /></AppBackNavigation> };
});

vi.mock("../api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../api")>(),
  supportsCommunications: () => true,
  canWriteCommunications: () => true,
  communicationApi: async (_token: string, path: string, payload?: unknown) => {
    if (path.startsWith("?archived=")) return [];
    const [, id, action] = path.split("/");
    if (id && action === "draft") {
      expect(fixture.drafts.has(id)).toBe(false);
      fixture.drafts.add(id);
      fixture.sequence.push(id + "/draft");
      return { id };
    }
    if (id && action === "messages") {
      expect(fixture.drafts.has(id)).toBe(true);
      expect(fixture.published.has(id)).toBe(false);
      fixture.published.set(id, payload as First);
      fixture.sequence.push(id + "/messages");
      return { id, seq: 1 };
    }
    throw new Error("Unplanned request: " + path);
  },
}));

vi.mock("./RecipientSelector", async () => {
  const { useEffect } = await import("react");
  const selection = {
    criteria: { all: true, people: [], roles: [], locations: [], divisions: [] },
    total: 2,
    fingerprint: "a".repeat(64),
  };
  return {
    RecipientSelector({ onChange }: { onChange: (value: typeof selection) => void }) {
      useEffect(() => onChange(selection), [onChange]);
      return null;
    },
  };
});

vi.mock("./CommunicationThread", async () => {
  const { BackButton } = await import("../app-navigation");
  return { CommunicationThread: ({ id }: { id: string }) => (
    <section>
      <output aria-label="Published ID">{id}</output>
      <BackButton />
    </section>
  ) };
});

it("publishes two consecutive notices with a single click each and different draft IDs", async () => {
  const restore = enableReactActEnvironment();
  const view = await mountReact(<MemoryRouter initialEntries={["/communications"]}><App /></MemoryRouter>);
  try {
    async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
      await dispatchEventInAct(field, new Event("input", { bubbles: true }));
    }
    async function sendNotice(subject: string) {
      await runInAct(() => view.container.querySelector<HTMLAnchorElement>('a[href="/communications/new"]')!.click());
      await fill(view.container.querySelector<HTMLInputElement>('input[aria-label="Subiect"]')!, subject);
      await fill(view.container.querySelector<HTMLTextAreaElement>("textarea")!, "Text pentru " + subject);
      const send = view.container.querySelector<HTMLButtonElement>(".communication-send-actions .primary")!;
      expect(send.textContent).toBe("Trimite către 2 destinatari");
      await dispatchClick(send);
      const id = view.container.querySelector('[aria-label="Published ID"]')?.textContent;
      expect(id).toMatch(/^[a-f0-9-]{36}$/);
      return id!;
    }

    const first = await sendNotice("Prima informare");
    await dispatchClick(view.container.querySelector('[aria-label="Înapoi"]')!);
    const second = await sendNotice("A doua informare");
    expect(second).not.toBe(first);
    expect(fixture.sequence).toEqual([first + "/draft", first + "/messages", second + "/draft", second + "/messages"]);
    expect([...fixture.published.values()]).toEqual([
      expect.objectContaining({ subject: "Prima informare", recipients: expect.objectContaining({ confirmedAll: true }) }),
      expect.objectContaining({ subject: "A doua informare", recipients: expect.objectContaining({ confirmedAll: true }) }),
    ]);
  } finally {
    await view.unmount();
    restore();
  }
});
