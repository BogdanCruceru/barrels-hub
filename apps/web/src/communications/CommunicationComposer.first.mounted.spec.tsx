// @vitest-environment jsdom
import type { CommunicationWrite } from "@barrels/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { pwaOperations } from "../pwa-update-safety";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { CommunicationComposer } from "./CommunicationComposer";
import type { RecipientSelection } from "./RecipientSelector";

const recipients = vi.hoisted(() => ({ selection: undefined as RecipientSelection | undefined }));
vi.mock("./RecipientSelector", async () => {
  const { useEffect } = await import("react");
  return {
    RecipientSelector({ onChange }: { onChange: (selection: RecipientSelection | undefined) => void }) {
      useEffect(() => onChange(recipients.selection), [onChange]);
      return null;
    },
  };
});

const subject = "Informare de test";
const body = "Mesaj păstrat până la confirmare";
const firstRecipient = "ad89d9a5-4e26-4289-9e4f-684c30c58451";
const secondRecipient = "b1fe9bd7-ee13-4c96-8e44-4ffd19b391f8";
const files = {
  PHOTO: { accept: "image/*", name: "photo.jpg", type: "image/jpeg" },
  PDF: { accept: "application/pdf,.pdf", name: "document.pdf", type: "application/pdf" },
};
let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
});

type Write = Extract<CommunicationWrite, { kind: "FIRST" }>;
type Fault = "draftRejected" | "draftResponseLost" | "publishResponseLost" | "accessRevoked";

async function openComposer(recipientIds = [firstRecipient], all = false, fault?: Fault) {
  const id = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const onSent = vi.fn();
  const calls: string[] = [];
  const writes: Write[] = [];
  const drafts = new Set<string>();
  const media = new Set<string>();
  const published = new Map<string, Write>();
  const savedReceipts = new Map<string, string>();
  let failureSent = false;
  recipients.selection = {
    criteria: { all, people: all ? [] : recipientIds, roles: [], locations: [], divisions: [] },
    total: recipientIds.length,
    fingerprint: "recipient-preview",
  };
  vi.stubGlobal("localStorage", {
    setItem: (key: string, value: string) => savedReceipts.set(key, value),
    removeItem: (key: string) => savedReceipts.delete(key),
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    const root = "/api/v1/communications/" + id;
    expect(path.startsWith(root + "/")).toBe(true);
    const route = path.slice(root.length);
    const payload = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push(route);
    if (route === "/draft") {
      expect(init?.method).toBe("POST");
      if (fault === "draftRejected" && !failureSent) {
        failureSent = true;
        return Response.json({ message: "Acces interzis" }, { status: 403 });
      }
      drafts.add(id);
      if (fault === "draftResponseLost" && !failureSent) {
        failureSent = true;
        throw new TypeError("Răspuns ciornă pierdut");
      }
      return Response.json({ id }, { status: 201 });
    }
    if (route === "/media" && drafts.has(id)) {
      media.add(payload.id);
      return Response.json({ ready: true }, { status: 201 });
    }
    if (route.endsWith("/cancel")) {
      expect(media.delete(route.split("/")[2]!)).toBe(true);
      return Response.json({ cancelled: true }, { status: 201 });
    }
    if (route.startsWith("/receipts/")) {
      expect(init?.method).toBe("GET");
      return Response.json({ committed: published.has(route.split("/").at(-1)!) });
    }
    if (route === "/messages") {
      expect(init?.method).toBe("POST");
      writes.push(payload);
      if (!drafts.has(id)) return Response.json({ message: "Not Found" }, { status: 404 });
      if (fault === "accessRevoked") return Response.json({ message: "Acces revocat" }, { status: 403 });
      expect(payload.media.every((key: string) => media.has(key))).toBe(true);
      published.set(payload.operationId, payload);
      if (fault === "publishResponseLost" && !failureSent) {
        failureSent = true;
        throw new TypeError("Răspuns publicare pierdut");
      }
      return Response.json({ id: "message", seq: 1 }, { status: 201 });
    }
    throw new Error("Rută neașteptată în test: " + route);
  });
  const restore = enableReactActEnvironment();
  const view = await mountReact(
    <CommunicationComposer id={id} userId={userId} token="synthetic" kind="FIRST" onSent={onSent} />,
  );
  dispose = async () => {
    await view.unmount();
    restore();
  };
  const button = (label: string) =>
    [...view.container.querySelectorAll("button")].find((item) => item.textContent?.trim() === label)!;
  const message = view.container.querySelector("textarea")!;
  const title = view.container.querySelector<HTMLInputElement>('input[aria-label="Subiect"]')!;
  async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    await dispatchEventInAct(field, new Event("input", { bubbles: true }));
  }
  async function attach(kind: keyof typeof files) {
    await dispatchClick(view.container.querySelector('button[aria-label="Atașează fișiere"]')!);
    const file = files[kind];
    const input = view.container.querySelector(`input[accept="${file.accept}"]`)!;
    Object.defineProperty(input, "files", { value: [new File(["fixture"], file.name, { type: file.type })] });
    await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  }
  await fill(title, subject);
  await fill(message, body);
  return { button, calls, writes, drafts, published, savedReceipts, title, message, attach, onSent, view };
}

it.each([
  { name: "one recipient", people: [firstRecipient], all: false },
  { name: "multiple recipients", people: [firstRecipient, secondRecipient], all: false },
  { name: "all active recipients", people: [firstRecipient, secondRecipient], all: true },
])("creates one draft and publishes text for $name", async ({ people, all }) => {
  const c = await openComposer(people, all);
  expect(c.calls).toEqual([]);
  await dispatchClick(c.button("Trimite"));
  if (all) {
    expect(c.calls).toEqual([]);
    expect(c.view.container.querySelector('[role="status"]')?.textContent).toContain("întreaga companie");
    await dispatchClick(c.button("Confirmă trimiterea"));
  }
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.writes).toEqual([expect.objectContaining({
    kind: "FIRST", subject, body, media: [],
    recipients: expect.objectContaining({ criteria: recipients.selection!.criteria, confirmedAll: all }),
  })]);
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
});

it.each([{ kinds: ["PHOTO"] }, { kinds: ["PDF"] }, { kinds: ["PHOTO", "PDF"] }] as const)(
  "reuses the draft for prepared $kinds",
  async ({ kinds }) => {
    const c = await openComposer();
    for (const kind of kinds) await c.attach(kind);
    expect(c.calls).toEqual(["/draft", ...kinds.map(() => "/media")]);
    expect(c.onSent).not.toHaveBeenCalled();
    await dispatchClick(c.button("Trimite"));
    expect(c.calls).toEqual(["/draft", ...kinds.map(() => "/media"), "/messages"]);
    expect(c.writes).toHaveLength(1);
    expect(c.writes[0]!.media).toHaveLength(kinds.length);
    expect(c.onSent).toHaveBeenCalledOnce();
  },
);

it("uses the existing draft after cancelling the last attachment", async () => {
  const c = await openComposer();
  await c.attach("PDF");
  await dispatchClick(c.button("Elimină"));
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual(["/draft", "/media", expect.stringMatching(/\/cancel$/), "/messages"]);
  expect(c.writes).toEqual([expect.objectContaining({ body, media: [] })]);
  expect(c.onSent).toHaveBeenCalledOnce();
});

it.each(["draftRejected", "draftResponseLost"] as const)("retries a draft after %s", async (fault) => {
  const c = await openComposer(undefined, false, fault);
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual(["/draft"]);
  expect(c.drafts.size).toBe(fault === "draftResponseLost" ? 1 : 0);
  expect(c.onSent).not.toHaveBeenCalled();
  expect(c.title.value).toBe(subject);
  expect(c.message.value).toBe(body);
  expect(pwaOperations.uncertainWrite).toBe(fault === "draftResponseLost");
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual(["/draft", "/draft", "/messages"]);
  expect(c.drafts.size).toBe(1);
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
  expect(pwaOperations.uncertainWrite).toBe(false);
});

it("reconciles a lost FIRST publication response without another POST", async () => {
  const c = await openComposer(undefined, false, "publishResponseLost");
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.message.value).toBe(body);
  expect(c.savedReceipts.size).toBe(1);
  expect(c.onSent).not.toHaveBeenCalled();
  expect(pwaOperations.uncertainWrite).toBe(true);
  await dispatchClick(c.button("Verifică și reîncearcă"));
  expect(c.calls).toEqual(["/draft", "/messages", "/receipts/" + c.writes[0]!.operationId]);
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
  expect(c.savedReceipts.size).toBe(0);
  expect(pwaOperations.uncertainWrite).toBe(false);
});

it("serializes two clicks before React disables the send button", async () => {
  const c = await openComposer();
  const send = c.button("Trimite");
  await runInAct(() => {
    send.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    send.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.writes).toHaveLength(1);
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
});

it("keeps the text and shows access revocation without reporting success", async () => {
  const c = await openComposer(undefined, false, "accessRevoked");
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.view.container.querySelector('[role="alert"]')?.textContent).toBe("Acces revocat");
  expect(c.message.value).toBe(body);
  expect(c.published.size).toBe(0);
  expect(c.onSent).not.toHaveBeenCalled();
  expect(c.savedReceipts.size).toBe(0);
});
