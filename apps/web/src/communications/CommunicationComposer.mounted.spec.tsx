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

it.each([422, 503])("keeps the message and handles a PDF finish response of %i", async (status) => {
  const restore = enableReactActEnvironment();
  const sent = vi.fn();
  const reservations: {id: string; filename: string}[] = [];
  const published: {body: string; media: string[]}[] = [];
  let checks = 0, cancels = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/media")) {
      const item = JSON.parse(String(init?.body));
      reservations.push(item);
      return Response.json({ready: item.filename === "first.pdf", url: "https://upload.invalid/test"});
    }
    if (url.endsWith("/finish")) {
      if (++checks === 1) return Response.json({error: status === 422 ? "pdf_rejected" : "unavailable",
        message: status === 422 ? "PDF criptat." : "Verificare temporar indisponibilă."}, {status});
      return Response.json({});
    }
    if (url.endsWith("/cancel")) cancels++;
    if (url.endsWith("/messages")) published.push(JSON.parse(String(init?.body)));
    return Response.json({});
  }));
  const view = await mountReact(<CommunicationComposer id={crypto.randomUUID()} token="test"
    userId={crypto.randomUUID()} kind="REPLY" onSent={sent}/>);
  const button = (text: string) => [...view.container.querySelectorAll("button")].find(b => b.textContent?.includes(text))!;
  try {
    const message = view.container.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(message, "Proba de mesaj");
    await dispatchEventInAct(message, new Event("input", {bubbles: true}));
    await dispatchClick(button("Atașează"));
    const field = view.container.querySelector<HTMLInputElement>('input[accept="application/pdf,.pdf"]')!;
    Object.defineProperty(field, "files", {value: ["first.pdf","second.pdf"].map(n => new File(["sample"], n))});
    await dispatchEventInAct(field, new Event("change", {bubbles:true}));
    expect(published).toEqual([expect.objectContaining({ body: "", media: [reservations[0]!.id] })]);
    expect(message.value).toBe("Proba de mesaj");
    const row = view.container.querySelectorAll(".communication-draft-file")[0]!;
    if (status === 422) {
      expect(row.textContent).toMatch(/PDF criptat.*Elimină/);
      expect(row.textContent).not.toMatch(/reîncearcă/i);
      await dispatchClick(row.querySelector("button")!);
      expect(view.container.querySelectorAll(".communication-draft-file")).toHaveLength(0);
    } else {
      expect(row.textContent).toMatch(/reîncearcă/i);
      await dispatchClick(button("Reîncearcă"));
      expect(published[1]).toMatchObject({ body: "", media: [reservations[1]!.id] });
      expect(message.value).toBe("Proba de mesaj");
    }
    await dispatchClick(button("Trimite"));
    expect(published).toHaveLength(status === 422 ? 2 : 3);
    expect(published.at(-1)).toMatchObject({body:"Proba de mesaj", media: []});
    expect(reservations.filter(r => r.filename === "first.pdf")).toHaveLength(1);
    expect(checks).toBe(status === 422 ? 1 : 2);
    if (status === 503) expect(reservations[1]!.id).toBe(reservations[2]!.id);
    expect(cancels).toBe(status === 422 ? 1 : 0);
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(sent).toHaveBeenCalledTimes(status === 422 ? 2 : 3);
  } finally { await view.unmount(); vi.unstubAllGlobals(); restore(); }
});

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
it.each([true, false])("verifies the attachment publication receipt before retrying (committed=%s)", async committed => {
  const restore = enableReactActEnvironment();
  const sent = vi.fn();
  const sequence: string[] = [];
  const posts: string[] = [];
  const id = crypto.randomUUID();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.endsWith("/media")) return Response.json({ ready: true });
    if (path.includes("/receipts/")) {
      sequence.push("receipt");
      return Response.json({ committed });
    }
    if (path.endsWith("/messages")) {
      sequence.push("publish");
      posts.push(String(init?.body));
      if (posts.length === 1) throw new TypeError("synthetic response lost");
    }
    return Response.json({});
  }));
  const mounted = await mountReact(<CommunicationComposer id={id} token="synthetic"
    userId={crypto.randomUUID()} kind="REPLY" onSent={sent} />);
  const button = (name: string) => [...mounted.container.querySelectorAll("button")].find(node => node.textContent?.includes(name))!;
  try {
    await dispatchClick(button("Atașează"));
    const field = mounted.container.querySelector<HTMLInputElement>('input[accept="application/pdf,.pdf"]')!;
    Object.defineProperty(field, "files", { value: [new File(["fixture"], "document.pdf", { type: "application/pdf" })] });
    await dispatchEventInAct(field, new Event("change", { bubbles: true }));
    expect(sequence).toEqual(["publish"]);
    expect(sent).not.toHaveBeenCalled();
    expect(pwaOperations.uncertainWrite).toBe(true);
    expect(() => assertPwaUpdateSafe(document, true)).toThrow();
    await dispatchClick(button("Verifică și reîncearcă"));
    expect(sequence).toEqual(committed ? ["publish", "receipt"] : ["publish", "receipt", "publish"]);
    expect(new Set(posts).size).toBe(1);
    expect(JSON.parse(posts[0]!).body).toBe("");
    expect(sent).toHaveBeenCalledOnce();
    expect(pwaOperations.uncertainWrite).toBe(false);
  } finally { await mounted.unmount(); vi.unstubAllGlobals(); restore(); }
});
