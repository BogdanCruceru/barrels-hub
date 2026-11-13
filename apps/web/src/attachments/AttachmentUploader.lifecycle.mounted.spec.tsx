// @vitest-environment jsdom

import type { AttachmentDto, InitiateAttachmentResponseDto } from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  markAttachmentFeatureAvailable,
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";

const apiMocks = vi.hoisted(() => ({
  cancelAttachment: vi.fn(),
  finalizeAttachment: vi.fn(),
  initiateRequestAttachment: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  cancelAttachment: apiMocks.cancelAttachment,
  finalizeAttachment: apiMocks.finalizeAttachment,
  initiateRequestAttachment: apiMocks.initiateRequestAttachment,
}));

const requestA = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const requestB = "84f652d3-12c0-4e31-8373-1a4785fb58f0";
const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const now = "2026-08-23T00:00:00.000Z";

class ControlledXMLHttpRequest extends EventTarget {
  static active = 0;
  static instances: ControlledXMLHttpRequest[] = [];
  static maximumActive = 0;

  readonly upload = new EventTarget();
  abortCalls = 0;
  body?: Document | XMLHttpRequestBodyInit | null;
  method?: string;
  status = 0;
  timeout = 0;
  url?: string;
  withCredentials = true;
  private sent = false;

  constructor() {
    super();
    ControlledXMLHttpRequest.instances.push(this);
  }

  abort(): void {
    this.abortCalls += 1;
    this.finish();
    this.dispatchEvent(new Event("abort"));
  }

  complete(status = 200): void {
    this.status = status;
    this.finish();
    this.dispatchEvent(new Event("load"));
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  send(body?: Document | XMLHttpRequestBodyInit | null): void {
    this.body = body;
    this.sent = true;
    ControlledXMLHttpRequest.active += 1;
    ControlledXMLHttpRequest.maximumActive = Math.max(
      ControlledXMLHttpRequest.maximumActive,
      ControlledXMLHttpRequest.active,
    );
  }

  setRequestHeader(): void {}

  private finish(): void {
    if (!this.sent) return;
    this.sent = false;
    ControlledXMLHttpRequest.active -= 1;
  }
}

function attachment(id: string, status: AttachmentDto["status"]): AttachmentDto {
  return {
    createdAt: now,
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 1,
    id,
    role: "REPORT",
    status,
    updatedAt: now,
    uploadedByUserId: userId,
    workRequestId: requestA,
  };
}

let responseSequence = 0;
function initiated(): InitiateAttachmentResponseDto {
  responseSequence += 1;
  const id = `00000000-0000-4000-8000-${String(responseSequence).padStart(12, "0")}`;
  return {
    attachment: attachment(id, "INITIATED"),
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

function uploader(targetRequestId = requestA): React.JSX.Element {
  return createElement(AttachmentUploader, {
    attachments: [],
    refreshAttachments: vi.fn().mockResolvedValue(undefined),
    requestId: targetRequestId,
    token: "test-token",
    visible: true,
  });
}

function galleryInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[aria-label="Alege fotografii din galerie"]');
  if (!(input instanceof HTMLInputElement)) throw new Error("Gallery input is missing.");
  return input;
}

async function selectFiles(container: HTMLElement, files: File[]): Promise<void> {
  const input = galleryInput(container);
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  await flushReact();
}

describe("AttachmentUploader mounted XHR lifecycle fencing", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.initiateRequestAttachment.mockImplementation(async () => initiated());
    ControlledXMLHttpRequest.active = 0;
    ControlledXMLHttpRequest.instances = [];
    ControlledXMLHttpRequest.maximumActive = 0;
    responseSequence = 0;
    resetAttachmentFeatureAvailabilityForTests();
    markAttachmentFeatureAvailable();
    vi.stubGlobal("XMLHttpRequest", ControlledXMLHttpRequest);
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:synthetic-preview"),
      revokeObjectURL: vi.fn(),
    });
    errorSpy = vi.spyOn(console, "error");
    warnSpy = vi.spyOn(console, "warn");
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    const unexpectedErrors = [...errorSpy.mock.calls];
    const unexpectedWarnings = [...warnSpy.mock.calls];
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mount(): Promise<MountedReact> {
    const mounted = await mountReact(uploader());
    mountedRoots.push(mounted);
    return mounted;
  }

  it("aborts both active XHRs and never starts the queued item after disable", async () => {
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(ControlledXMLHttpRequest.instances).toHaveLength(2);

    await runInAct(() => markAttachmentFeatureDisabled());
    await flushReact();

    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("does not finalize when disable wins between XHR success and continuation", async () => {
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    const xhr = ControlledXMLHttpRequest.instances[0];
    if (!xhr) throw new Error("Expected active XHR.");

    await runInAct(() => {
      xhr.complete();
      markAttachmentFeatureDisabled();
    });
    await flushReact();

    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("aborts request A before request B can start and keeps the global cap at two", async () => {
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);

    await mounted.rerender(uploader(requestB));
    await flushReact();
    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(
      apiMocks.initiateRequestAttachment.mock.calls.every((call) => call[1] === requestA),
    ).toBe(true);

    await selectFiles(mounted.container, [
      new File(["d"], "request-b.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(3);
    expect(apiMocks.initiateRequestAttachment.mock.calls[2]?.[1]).toBe(requestB);
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
  });

  it("aborts active XHRs and never starts queued work after unmount", async () => {
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);

    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    await flushReact();

    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });
});
