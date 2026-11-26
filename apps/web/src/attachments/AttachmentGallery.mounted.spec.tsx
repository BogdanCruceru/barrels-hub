// @vitest-environment jsdom

import type { AttachmentDto } from "@barrels/contracts";
import { createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { AttachmentGallery, resetInFlightSignedDownloadsForTests } from "./AttachmentGallery";

const apiMocks = vi.hoisted(() => ({
  getAttachmentDownload: vi.fn(),
  supportsPhotos: vi.fn(() => false),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  supportsConversationPhotos: apiMocks.supportsPhotos,
}));

const availableAttachment: AttachmentDto = {
  availableAt: "2026-08-23T00:00:00.000Z",
  caption: "Synthetic evidence",
  createdAt: "2026-08-23T00:00:00.000Z",
  declaredMimeType: "image/jpeg",
  declaredSizeBytes: 1024,
  height: 600,
  id: "f019ac4d-9de6-4af1-942d-f651c4aa2108",
  normalizedMimeType: "image/jpeg",
  normalizedSizeBytes: 900,
  role: "REPORT",
  status: "AVAILABLE",
  updatedAt: "2026-08-23T00:00:00.000Z",
  uploadedByUserId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
  width: 800,
  workRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
};

function gallery(): React.JSX.Element {
  return createElement(
    StrictMode,
    null,
    createElement(AttachmentGallery, {
      attachments: [availableAttachment],
      token: "test-token",
    }),
  );
}

describe("AttachmentGallery mounted signed-download lifecycle", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    apiMocks.supportsPhotos.mockReturnValue(false);
    restoreActEnvironment = enableReactActEnvironment();
    apiMocks.getAttachmentDownload.mockReset();
    resetInFlightSignedDownloadsForTests();
    errorSpy = vi.spyOn(console, "error");
    warnSpy = vi.spyOn(console, "warn");
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    const unexpectedErrors = [...errorSpy.mock.calls];
    const unexpectedWarnings = [...warnSpy.mock.calls];
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    resetInFlightSignedDownloadsForTests();
    restoreActEnvironment?.();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });


  it("defers a historical full-size image until the viewer is opened on v22", async () => {
    apiMocks.supportsPhotos.mockReturnValue(true);
    const delegated = vi.fn().mockResolvedValue({expiresInSeconds:60,url:"http://127.0.0.1/synthetic-photo"});
    const mounted = await mountReact(<AttachmentGallery attachments={[availableAttachment]} downloadResolver={delegated} downloadScope="task-source-report:one" token="test-token" />);
    mountedRoots.push(mounted);
    const open = mounted.container.querySelector("button")!;
    expect(open.textContent).toBe("Deschide imaginea");
    expect(mounted.container.querySelector("img")).toBeNull();
    expect(delegated).not.toHaveBeenCalled();
    await dispatchClick(open);
    await flushReact();
    expect(delegated.mock.calls).toEqual([["test-token",availableAttachment.id]]);
    expect(apiMocks.getAttachmentDownload).not.toHaveBeenCalled();
  });

  it("bounds real StrictMode, rerender, and native image-error issuance", async () => {
    const storageUrlA = "https://storage.example/signed-a";
    const storageUrlB = "https://storage.example/signed-b";
    apiMocks.getAttachmentDownload
      .mockResolvedValueOnce({ expiresInSeconds: 60, url: storageUrlA })
      .mockResolvedValueOnce({ expiresInSeconds: 60, url: storageUrlB });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const mounted = await mountReact(gallery());
    mountedRoots.push(mounted);
    await flushReact();
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledTimes(1);
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledWith(
      "test-token",
      availableAttachment.id,
    );
    let image = mounted.container.querySelector("img");
    expect(image?.getAttribute("src")).toBe(storageUrlA);
    expect(fetchSpy).not.toHaveBeenCalled();

    await mounted.rerender(gallery());
    await flushReact();
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledTimes(1);

    image = mounted.container.querySelector("img");
    if (!image) throw new Error("Mounted attachment image is missing.");
    await dispatchEventInAct(image, new Event("error", { bubbles: true }));
    await flushReact();
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledTimes(2);
    image = mounted.container.querySelector("img");
    expect(image?.getAttribute("src")).toBe(storageUrlB);
    expect(fetchSpy).not.toHaveBeenCalled();

    if (!image) throw new Error("Refreshed attachment image is missing.");
    await dispatchEventInAct(image, new Event("error", { bubbles: true }));
    await flushReact();
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledTimes(2);

    await mounted.rerender(gallery());
    await flushReact();
    expect(apiMocks.getAttachmentDownload).toHaveBeenCalledTimes(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rechecks an expired photo on opening and clears both images if the source denies renewal", async () => {
    const url = "http://127.0.0.1/fixture-expiring";
    const delegated = vi.fn().mockResolvedValueOnce({ expiresInSeconds: 60, url }).mockRejectedValueOnce(new Error("denied"));
    const clock = vi.spyOn(Date, "now");
    const start = Date.now();
    const mounted = await mountReact(<AttachmentGallery attachments={[availableAttachment]} downloadResolver={delegated} downloadScope="task-source-report:one" token="test-token" />);
    mountedRoots.push(mounted);
    const button = mounted.container.querySelector("button")!;
    expect(button.querySelector("img")?.getAttribute("src")).toBe(url);
    clock.mockReturnValue(start + 61_000);
    await dispatchClick(button);
    await flushReact();
    expect(delegated.mock.calls).toEqual([["test-token", availableAttachment.id], ["test-token", availableAttachment.id]]);
    expect(apiMocks.getAttachmentDownload).not.toHaveBeenCalled();
    expect(document.querySelector(`img[src="${url}"]`)).toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Imaginea nu poate fi afișată");
    expect(mounted.container.querySelector(".attachment-image-error")).not.toBeNull();
    expect(JSON.stringify(history.state)).not.toContain(url);
  });

  it("discards a delayed signed response when the account or delegated task changes", async () => {
    let finish!: (value: { url: string; expiresInSeconds: number }) => void;
    const delayed = new Promise<{ url: string; expiresInSeconds: number }>(resolve => { finish = resolve; });
    const delegated = vi.fn().mockReturnValueOnce(delayed).mockRejectedValueOnce(new Error("denied"));
    const show = (token: string, scope: string) => <AttachmentGallery attachments={[availableAttachment]}
      downloadResolver={delegated} downloadScope={scope} token={token} />;
    const mounted = await mountReact(show("first-account", "task-source-report:one"));
    mountedRoots.push(mounted);
    await mounted.rerender(show("second-account", "task-source-report:two"));
    finish({ url: "http://127.0.0.1/previous-account", expiresInSeconds: 60 });
    await flushReact();
    expect(mounted.container.querySelector("img,button")).toBeNull();
    expect(mounted.container.querySelector(".attachment-image-error")).not.toBeNull();
    expect(delegated).toHaveBeenCalledTimes(2);
    expect(apiMocks.getAttachmentDownload).not.toHaveBeenCalled();
  });

  it("signs visible thumbnails and only the selected offscreen photo when navigating", async () => {
    const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: typeof observers[number]) { observers.push(callback); }
      observe() {}
      disconnect() {}
    });
    const ids = ["visible", "offscreen", "unvisited"];
    const photos = ids.map(id => ({ ...availableAttachment, id, caption: id }));
    apiMocks.getAttachmentDownload.mockImplementation((_token, id) => Promise.resolve({ expiresInSeconds: 60, url: `http://127.0.0.1/${id}` }));
    const mounted = await mountReact(<AttachmentGallery attachments={photos} token="test-token" />);
    mountedRoots.push(mounted);
    expect(apiMocks.getAttachmentDownload).not.toHaveBeenCalled();
    await runInAct(() => observers[0]!([{ isIntersecting: true }]));
    await dispatchClick(mounted.container.querySelector("button")!);
    await flushReact();
    expect(apiMocks.getAttachmentDownload.mock.calls).toEqual([["test-token", "visible"]]);
    const next = document.querySelector<HTMLButtonElement>(".ant-image-preview-switch-next")!;
    await dispatchClick(next);
    await flushReact();
    expect(apiMocks.getAttachmentDownload.mock.calls).toEqual([["test-token", "visible"], ["test-token", "offscreen"]]);
    expect(document.querySelector('[role="dialog"] img')?.getAttribute("src")).toBe("http://127.0.0.1/offscreen");
    await mounted.rerender(<AttachmentGallery attachments={[]} token="test-token" />);
    expect(document.querySelector('[role="dialog"] img')).toBeNull();
  });
});
