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

const recipients = vi.hoisted(() => ({
  selection: undefined as RecipientSelection | undefined,
  deliver: undefined as ((value: RecipientSelection | undefined) => void) | undefined,
}));
vi.mock("./RecipientSelector", async () => {
  const { useEffect } = await import("react");
  return {
    RecipientSelector({ onChange, revision }: {
      onChange: (selection: RecipientSelection | undefined) => void;
      revision: number;
    }) {
      useEffect(() => {
        recipients.deliver = onChange;
        onChange(recipients.selection);
        return () => { recipients.deliver = undefined; };
      }, [onChange, revision]);
      return null;
    },
  };
});

const subject = "Informare de test";
const body = "Mesaj păstrat până la confirmare";
const firstRecipient = "ad89d9a5-4e26-4289-9e4f-684c30c58451";
const secondRecipient = "b1fe9bd7-ee13-4c96-8e44-4ffd19b391f8";
const laterRecipient = "307d533a-e2ba-4ec1-a78b-409cfe9b30f0";
const priorFingerprint = "a".repeat(64);
const currentFingerprint = "b".repeat(64);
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

type Write = Extract<CommunicationWrite, { kind: "FIRST" | "ADDED" }>;
type Fault = "draftRejected" | "draftResponseLost" | "publishResponseLost" | "accessRevoked" | "recipientConflict";

async function openComposer(recipientIds = [firstRecipient], all = false, fault?: Fault, kind: Write["kind"] = "FIRST") {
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
    fingerprint: priorFingerprint,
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
      if (payload.kind === "FIRST" && !drafts.has(id))
        return Response.json({ message: "Not Found" }, { status: 404 });
      if (fault === "accessRevoked") return Response.json({ message: "Acces revocat" }, { status: 403 });
      if (payload.recipients.criteria.all && !payload.recipients.confirmedAll)
        return Response.json({ message: "Confirmă destinatarii." }, { status: 400 });
      if (fault === "recipientConflict" && payload.recipients.fingerprint !== currentFingerprint) {
        recipients.selection = undefined;
        return Response.json({ message: "Lista destinatarilor s-a schimbat. Verifică lista actualizată." }, { status: 409 });
      }
      if (payload.kind === "ADDED") expect(payload.confirmedHistory).toBe(true);
      else expect(payload.media.every((key: string) => media.has(key))).toBe(true);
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
    <CommunicationComposer id={id} userId={userId} token="synthetic" kind={kind} onSent={onSent} />,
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
  if (kind === "FIRST") {
    await fill(title, subject);
    await fill(message, body);
  }
  async function setPreview(preview: RecipientSelection | undefined) {
    await runInAct(() => {
      recipients.selection = preview;
      recipients.deliver!(preview);
    });
  }
  return { button, calls, writes, drafts, published, savedReceipts, title, message, attach, onSent, view, setPreview };
}

it.each([
  { name: "one recipient", people: [firstRecipient], all: false, label: "Trimite" },
  { name: "multiple recipients", people: [firstRecipient, secondRecipient], all: false, label: "Trimite către 2 destinatari" },
  { name: "all active recipients", people: [firstRecipient, secondRecipient], all: true, label: "Trimite către 2 destinatari" },
  { name: "all with one eligible recipient", people: [firstRecipient], all: true, label: "Trimite către 1 destinatar" },
])("creates one draft and publishes text with one click for $name", async ({ people, all, label }) => {
  const c = await openComposer(people, all);
  expect(c.calls).toEqual([]);
  expect(c.button(label)).toBeDefined();
  await dispatchClick(c.button(label));
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.button("Confirmă trimiterea")).toBeUndefined();
  expect(c.writes).toEqual([expect.objectContaining({
    kind: "FIRST", subject, body, media: [],
    recipients: {
      criteria: recipients.selection!.criteria,
      fingerprint: priorFingerprint,
      confirmedAll: all,
    },
  })]);
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
});

it.each([
  { kinds: ["PHOTO"], people: [firstRecipient], all: false, label: "Trimite" },
  { kinds: ["PDF"], people: [firstRecipient, secondRecipient], all: false, label: "Trimite către 2 destinatari" },
  { kinds: ["PHOTO", "PDF"], people: [firstRecipient, secondRecipient], all: true, label: "Trimite către 2 destinatari" },
] as const)(
  "reuses the draft for $kinds and publishes with one click",
  async ({ kinds, people, all, label }) => {
    const c = await openComposer([...people], all);
    for (const kind of kinds) await c.attach(kind);
    expect(c.calls).toEqual(["/draft", ...kinds.map(() => "/media")]);
    expect(c.onSent).not.toHaveBeenCalled();
    await dispatchClick(c.button(label));
    expect(c.calls).toEqual(["/draft", ...kinds.map(() => "/media"), "/messages"]);
    expect(c.writes).toEqual([expect.objectContaining({
      kind: "FIRST",
      media: kinds.map(() => expect.any(String)),
      recipients: expect.objectContaining({ confirmedAll: all, fingerprint: priorFingerprint }),
    })]);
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

it("reconciles a lost broadcast publication response without another POST", async () => {
  const c = await openComposer([firstRecipient, secondRecipient], true, "publishResponseLost");
  await dispatchClick(c.button("Trimite către 2 destinatari"));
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

it.each([
  { all: false, people: [firstRecipient], label: "Trimite" },
  { all: true, people: [firstRecipient, secondRecipient], label: "Trimite către 2 destinatari" },
])("serializes two clicks before React disables $label", async ({ all, people, label }) => {
  const c = await openComposer(people, all);
  const send = c.button(label);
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

it("disables sending until a recipient preview is validated", async () => {
  const c = await openComposer([firstRecipient, secondRecipient], true);
  await c.setPreview(undefined);
  expect(c.button("Trimite").disabled).toBe(true);
  await dispatchClick(c.button("Trimite"));
  expect(c.calls).toEqual([]);
  await c.setPreview({
    criteria: { all: true, people: [], roles: [], locations: [], divisions: [] },
    total: 0,
    fingerprint: priorFingerprint,
  });
  expect(c.button("Trimite către 0 destinatari").disabled).toBe(true);
});

it.each([
  { people: [firstRecipient, laterRecipient], all: false, label: "Trimite către 2 destinatari" },
  { people: [firstRecipient], all: true, label: "Trimite către 1 destinatar" },
])("requires a fresh click after the recipient fingerprint changes (all=$all)", async ({ people, all, label }) => {
  const c = await openComposer([firstRecipient, secondRecipient], all, "recipientConflict");
  await dispatchClick(c.button("Trimite către 2 destinatari"));
  expect(c.calls).toEqual(["/draft", "/messages"]);
  expect(c.view.container.querySelector('[role="alert"]')?.textContent).toContain("Lista destinatarilor s-a schimbat");
  expect(c.button("Trimite").disabled).toBe(true);
  expect(c.message.value).toBe(body);
  expect(c.title.value).toBe(subject);
  expect(c.published.size).toBe(0);
  expect(c.onSent).not.toHaveBeenCalled();
  expect(pwaOperations.uncertainWrite).toBe(false);

  const update = {
    criteria: { all, people: all ? [] : people, roles: [], locations: [], divisions: [] },
    total: people.length,
    fingerprint: currentFingerprint,
  };
  await c.setPreview(update);
  expect(c.button(label).disabled).toBe(false);
  expect(c.calls).toEqual(["/draft", "/messages"]);
  await dispatchClick(c.button(label));
  expect(c.calls).toEqual(["/draft", "/messages", "/messages"]);
  expect(c.writes.map(write => write.recipients.fingerprint)).toEqual([priorFingerprint, currentFingerprint]);
  expect(c.writes[1]!.recipients).toEqual({ criteria: update.criteria, fingerprint: currentFingerprint, confirmedAll: all });
  expect(c.published.size).toBe(1);
  expect(c.onSent).toHaveBeenCalledOnce();
});

it("still requires a separate confirmation to add participants with history access", async () => {
  const c = await openComposer([firstRecipient, secondRecipient], true, undefined, "ADDED");
  await dispatchClick(c.button("Adaugă participanți"));
  expect(c.calls).toEqual([]);
  expect(c.view.container.querySelector('[role="status"]')?.textContent).toContain("întregul istoric");
  await dispatchClick(c.button("Confirmă adăugarea"));
  expect(c.calls).toEqual(["/messages"]);
  expect(c.writes).toEqual([expect.objectContaining({
    kind: "ADDED",
    confirmedHistory: true,
    recipients: expect.objectContaining({ confirmedAll: true, fingerprint: priorFingerprint }),
  })]);
  expect(c.onSent).toHaveBeenCalledOnce();
});
