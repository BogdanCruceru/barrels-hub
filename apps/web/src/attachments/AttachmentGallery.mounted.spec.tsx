// @vitest-environment jsdom

import type { AttachmentDto } from "@barrels/contracts";
import { createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "../test/mounted-react";
import { AttachmentGallery, resetInFlightSignedDownloadsForTests } from "./AttachmentGallery";

const apiMocks = vi.hoisted(() => ({
  getAttachmentDownload: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  getAttachmentDownload: apiMocks.getAttachmentDownload,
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
});
