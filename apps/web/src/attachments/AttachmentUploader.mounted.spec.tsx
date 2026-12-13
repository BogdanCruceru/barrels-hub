// @vitest-environment jsdom

import type { AttachmentDto, InitiateAttachmentResponseDto } from "@barrels/contracts";
import { createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "../test/mounted-react";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  getAttachmentFeatureAvailability,
  markAttachmentFeatureAvailable,
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";

const apiMocks = vi.hoisted(() => ({
  cancelAttachment: vi.fn(),
  finalizeAttachment: vi.fn(),
  initiateRequestAttachment: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  supportsAttachmentDocuments: vi.fn(() => false),
}));
const uploadMocks = vi.hoisted(() => ({ uploadFileToSignedUrl: vi.fn() }));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  cancelAttachment: apiMocks.cancelAttachment,
  finalizeAttachment: apiMocks.finalizeAttachment,
  initiateRequestAttachment: apiMocks.initiateRequestAttachment,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  supportsAttachmentDocuments: apiMocks.supportsAttachmentDocuments,
}));
vi.mock("./attachment-upload", () => ({
  uploadFileToSignedUrl: uploadMocks.uploadFileToSignedUrl,
}));

const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const now = "2026-08-23T00:00:00.000Z";

function attachment(id: string, status: AttachmentDto["status"]): AttachmentDto {
  return {
    createdAt: now,
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 4,
    id,
    role: "REPORT",
    status,
    updatedAt: now,
    uploadedByUserId: userId,
    workRequestId: requestId,
  };
}

function initiated(id = crypto.randomUUID()): InitiateAttachmentResponseDto {
  return {
    attachment: attachment(id, "INITIATED"),
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  reject(error: unknown): void;
  resolve(value: T): void;
} {
  let rejectPromise: ((error: unknown) => void) | undefined;
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    rejectPromise = reject;
    resolvePromise = resolve;
  });
  return {
    promise,
    reject: (error) => rejectPromise?.(error),
    resolve: (value) => resolvePromise?.(value),
  };
}

function uploader(
  attachments: readonly AttachmentDto[] = [],
  refreshAttachments = vi.fn().mockResolvedValue(undefined),
  visible = true,
  targetRequestId = requestId,
): React.JSX.Element {
  return createElement(AttachmentUploader, {
    attachments,
    refreshAttachments,
    requestId: targetRequestId,
    token: "test-token",
    visible,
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

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Button ${label} is missing.`);
  return result;
}

describe("AttachmentUploader mounted request REPORT flow", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    uploadMocks.uploadFileToSignedUrl.mockReset();
    resetAttachmentFeatureAvailabilityForTests();
    markAttachmentFeatureAvailable();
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

  async function mount(node = uploader()): Promise<MountedReact> {
    const mounted = await mountReact(node);
    mountedRoots.push(mounted);
    return mounted;
  }

  it("renders the single camera hint and explicit multiple gallery picker", async () => {
    const mounted = await mount();
    const camera = mounted.container.querySelector('input[aria-label="Fotografiază"]');
    const gallery = galleryInput(mounted.container);
    expect(camera).toBeInstanceOf(HTMLInputElement);
    expect(camera?.getAttribute("accept")).toBe("image/*");
    expect(camera?.getAttribute("capture")).toBe("environment");
    expect((camera as HTMLInputElement).multiple).toBe(false);
    expect(gallery.multiple).toBe(true);
    expect(gallery.accept).toContain(".heic");
    expect(gallery.accept).toContain("image/heif");
  });

  it("generates exactly one stable UUID identity per selected photograph", async () => {
    const randomUuid = vi
      .spyOn(crypto, "randomUUID")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000001")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000002");
    apiMocks.initiateRequestAttachment.mockReturnValue(new Promise(() => undefined));
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
    ]);

    expect(randomUuid).toHaveBeenCalledTimes(2);
    expect(
      apiMocks.initiateRequestAttachment.mock.calls.map((call) => call[2].idempotencyKey),
    ).toEqual(["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"]);
  });

  it.each(["request", "task"] as const)("stages mixed photo/PDF intake in a %s uploader until authorized", async (target) => {
    apiMocks.supportsAttachmentDocuments.mockReturnValue(true);
    const initiate = target === "request" ? apiMocks.initiateRequestAttachment : apiMocks.initiateTaskAttachment;
    initiate.mockReturnValue(new Promise(() => undefined));
    const initialFiles = [
      new File(["photo"], "image.jpg", { type: "image/jpeg" }),
      new File(["%PDF"], "manual.pdf", { type: "application/pdf" }),
    ];
    const refreshAttachments = vi.fn().mockResolvedValue(undefined);
    const targetProps = target === "request" ? { requestId } : { taskId: requestId, attachmentRole: "CONVERSATION" as const };
    const element = (startUploads: boolean) => createElement(StrictMode, null, createElement(AttachmentUploader, {
      ...targetProps, attachments: [], initialFiles, refreshAttachments, token: "test-token", startUploads, visible: true,
    }));
    const mounted = await mount(element(false));
    expect(mounted.container.querySelectorAll(".attachment-upload-item")).toHaveLength(2);
    expect(mounted.container.textContent).toContain("manual.pdf");
    expect(initiate).not.toHaveBeenCalled();
    await mounted.rerender(element(true));
    expect(initiate).toHaveBeenCalledTimes(2);
    expect(initiate.mock.calls.map(call => call[2])).toEqual(expect.arrayContaining([
      expect.objectContaining({ declaredMimeType: "image/jpeg" }),
      expect.objectContaining({ declaredMimeType: "application/pdf", pdfFilename: "manual.pdf" }),
    ]));
    expect(new Set(initiate.mock.calls.map(call => call[2].idempotencyKey)).size).toBe(2);
  });

  it("runs JPEG initiate, isolated PUT, finalize, progress, and server refresh", async () => {
    const response = initiated();
    const refresh = vi.fn().mockResolvedValue(undefined);
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockImplementation(async ({ onProgress }) => {
      onProgress?.({ loadedBytes: 2, percent: 50, totalBytes: 4 });
    });
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "UPLOADED"));
    const mounted = await mount(uploader([], refresh));

    await selectFiles(mounted.container, [
      new File(["jpeg"], "synthetic.jpg", { type: "image/jpeg" }),
    ]);
    await flushReact();
    await flushReact();

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledWith("test-token", response.attachment.id);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Încărcată, așteaptă procesarea");
    expect(
      mounted.container.querySelector('img[alt="Previzualizare fotografie selectată"]'),
    ).not.toBeNull();
  });

  it("accepts empty-MIME HEIC and renders an accessible neutral placeholder", async () => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockReturnValue(new Promise(() => undefined));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["heic"], "synthetic.heic")]);

    expect(apiMocks.initiateRequestAttachment.mock.calls[0]?.[2]).toMatchObject({
      declaredMimeType: "image/heic",
    });
    expect(mounted.container.textContent).toContain("Fotografie HEIC selectată");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    [new File([], "empty.jpg", { type: "image/jpeg" }), "Fotografia selectată este goală."],
    [
      new File([new Uint8Array(10_485_761)], "large.jpg", { type: "image/jpeg" }),
      "Fotografia depășește limita de 10 MB.",
    ],
  ])("blocks invalid local files before initiate", async (file, message) => {
    const mounted = await mount();
    await selectFiles(mounted.container, [file]);
    expect(mounted.container.textContent).toContain(message);
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
  });

  it("accounts for server slots and refuses an over-selection beyond max 10", async () => {
    const existing = Array.from({ length: 9 }, (_, index) =>
      attachment(`00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, "AVAILABLE"),
    );
    apiMocks.initiateRequestAttachment.mockResolvedValue(initiated());
    uploadMocks.uploadFileToSignedUrl.mockReturnValue(new Promise(() => undefined));
    const mounted = await mount(uploader(existing));
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
    ]);

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("limita de 10");
    expect(galleryInput(mounted.container).disabled).toBe(true);
  });

  it("caps active upload pipelines at two", async () => {
    let active = 0;
    let maximumActive = 0;
    const uploads: Array<ReturnType<typeof deferred<void>>> = [];
    apiMocks.initiateRequestAttachment.mockImplementation(async () => initiated());
    uploadMocks.uploadFileToSignedUrl.mockImplementation(() => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      const pending = deferred<void>();
      uploads.push(pending);
      return pending.promise.finally(() => {
        active -= 1;
      });
    });
    apiMocks.finalizeAttachment.mockImplementation(async (_token, id) =>
      attachment(id, "UPLOADED"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    await flushReact();
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(2);
    await runInAct(() => uploads[0]?.resolve());
    await flushReact();
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(3);
    expect(maximumActive).toBe(2);
    await runInAct(() => {
      for (const upload of uploads) upload.resolve();
    });
    await flushReact();
  });

  it("disables controls globally on the exact attachments_unavailable response", async () => {
    apiMocks.initiateRequestAttachment.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    expect(uploadMocks.uploadFileToSignedUrl).not.toHaveBeenCalled();
  });

  it("does not start Storage when an initiate resolves after global disable", async () => {
    const pending = deferred<InitiateAttachmentResponseDto>();
    apiMocks.initiateRequestAttachment.mockReturnValue(pending.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);

    await runInAct(() => markAttachmentFeatureDisabled());
    await runInAct(() => pending.resolve(initiated("00000000-0000-4000-8000-000000000010")));
    await flushReact();

    expect(uploadMocks.uploadFileToSignedUrl).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("aborts active uploads and leaves queued work stopped on global disable", async () => {
    let abortCount = 0;
    const uploads: Array<ReturnType<typeof deferred<void>>> = [];
    apiMocks.initiateRequestAttachment.mockImplementation(async () => initiated());
    uploadMocks.uploadFileToSignedUrl.mockImplementation(({ signal }) => {
      const pending = deferred<void>();
      uploads.push(pending);
      signal?.addEventListener(
        "abort",
        () => {
          abortCount += 1;
          pending.reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
      return pending.promise;
    });
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(2);

    await runInAct(() => markAttachmentFeatureDisabled());
    await flushReact();

    expect(abortCount).toBe(2);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(uploads).toHaveLength(2);
  });

  it("does not finalize when disabled after PUT completion", async () => {
    const upload = deferred<void>();
    apiMocks.initiateRequestAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000011"),
    );
    uploadMocks.uploadFileToSignedUrl.mockReturnValue(upload.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);

    await runInAct(() => {
      upload.resolve();
      markAttachmentFeatureDisabled();
    });
    await flushReact();

    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("invalidates active and queued files before changing request target", async () => {
    const requestB = "84f652d3-12c0-4e31-8373-1a4785fb58f0";
    let active = 0;
    let maximumActive = 0;
    let abortCount = 0;
    apiMocks.initiateRequestAttachment.mockImplementation(async () => initiated());
    uploadMocks.uploadFileToSignedUrl.mockImplementation(({ signal }) => {
      const pending = deferred<void>();
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      signal?.addEventListener(
        "abort",
        () => {
          abortCount += 1;
          active -= 1;
          pending.reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
      return pending.promise;
    });
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);

    await mounted.rerender(uploader([], undefined, true, requestB));
    await flushReact();
    expect(abortCount).toBe(2);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(
      apiMocks.initiateRequestAttachment.mock.calls.every((call) => call[1] === requestId),
    ).toBe(true);

    await selectFiles(mounted.container, [
      new File(["d"], "request-b.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(3);
    expect(apiMocks.initiateRequestAttachment.mock.calls[2]?.[1]).toBe(requestB);
    expect(maximumActive).toBe(2);
  });

  it("ignores a pending initiate response after request target changes", async () => {
    const requestB = "84f652d3-12c0-4e31-8373-1a4785fb58f1";
    const pending = deferred<InitiateAttachmentResponseDto>();
    apiMocks.initiateRequestAttachment.mockReturnValue(pending.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);

    await mounted.rerender(uploader([], undefined, true, requestB));
    await runInAct(() => pending.resolve(initiated("00000000-0000-4000-8000-000000000012")));
    await flushReact();

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment.mock.calls[0]?.[1]).toBe(requestId);
    expect(uploadMocks.uploadFileToSignedUrl).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("keeps one stable idempotency identity across rerender and controlled PUT recovery", async () => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl
      .mockRejectedValueOnce(new Error("synthetic network ambiguity"))
      .mockResolvedValueOnce(undefined);
    apiMocks.finalizeAttachment
      .mockRejectedValueOnce(new ApiError("Missing", 409, "staging_object_missing"))
      .mockResolvedValueOnce(attachment(response.attachment.id, "UPLOADED"));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await mounted.rerender(uploader());
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);

    await dispatchClick(button(mounted.container, "Încearcă din nou"));
    await flushReact();
    await flushReact();

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    const firstIdentity = apiMocks.initiateRequestAttachment.mock.calls[0]?.[2].idempotencyKey;
    const secondIdentity = apiMocks.initiateRequestAttachment.mock.calls[1]?.[2].idempotencyKey;
    expect(secondIdentity).toBe(firstIdentity);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(2);
  });

  it("preserves the active item and identity while the panel is hidden and shown", async () => {
    const pending = deferred<InitiateAttachmentResponseDto>();
    apiMocks.initiateRequestAttachment.mockReturnValue(pending.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    const idempotencyKey = apiMocks.initiateRequestAttachment.mock.calls[0]?.[2].idempotencyKey;

    await mounted.rerender(uploader([], undefined, false));
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await mounted.rerender(uploader([], undefined, true));
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment.mock.calls[0]?.[2].idempotencyKey).toBe(
      idempotencyKey,
    );
    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    await runInAct(() => pending.resolve(initiated()));
  });

  it("recovers finalize network ambiguity without another initiate or PUT", async () => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(attachment(response.attachment.id, "PROCESSING"));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await dispatchClick(button(mounted.container, "Încearcă din nou"));
    await flushReact();

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(2);
    expect(mounted.container.textContent).toContain("Se procesează");
  });

  it("reconciles an idempotent initiate replay already in PROCESSING without another PUT", async () => {
    const processing = attachment(crypto.randomUUID(), "PROCESSING");
    apiMocks.initiateRequestAttachment.mockResolvedValue({ attachment: processing });
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();

    expect(uploadMocks.uploadFileToSignedUrl).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain("Se procesează");
  });

  it("surfaces finalize transition conflict without creating a duplicate", async () => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment.mockRejectedValue(
      new ApiError("Conflict", 409, "attachment_transition_conflict"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();

    expect(mounted.container.textContent).toContain("Starea fotografiei s-a schimbat.");
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("disables upload controls when finalize returns exact attachments_unavailable", async () => {
    apiMocks.initiateRequestAttachment.mockResolvedValue(initiated());
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();

    expect(getAttachmentFeatureAvailability()).toBe("disabled");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
  });

  it("refreshes server capacity and shows the safe max-10 response", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    apiMocks.initiateRequestAttachment.mockRejectedValue(
      new ApiError("Limit", 409, "attachment_limit_reached"),
    );
    const mounted = await mount(uploader([], refresh));
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Limita de 10 atașamente a fost atinsă.");
  });

  it("runs one complete happy path under StrictMode and stays stable on rerender", async () => {
    const randomUuid = vi
      .spyOn(crypto, "randomUUID")
      .mockReturnValue("00000000-0000-4000-8000-000000000013");
    const response = initiated("00000000-0000-4000-8000-000000000014");
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "UPLOADED"));
    const mounted = await mount(createElement(StrictMode, null, uploader()));
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await flushReact();
    await mounted.rerender(createElement(StrictMode, null, uploader()));

    expect(randomUuid).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);
  });

  it("ignores an active initiate result after unmount without starting Storage", async () => {
    const pending = deferred<InitiateAttachmentResponseDto>();
    apiMocks.initiateRequestAttachment.mockReturnValue(pending.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    await runInAct(() => pending.resolve(initiated()));
    expect(uploadMocks.uploadFileToSignedUrl).not.toHaveBeenCalled();
  });

  it("stops staging recovery when the request target changes", async () => {
    const requestB = "84f652d3-12c0-4e31-8373-1a4785fb58f2";
    const response = initiated("00000000-0000-4000-8000-000000000015");
    const recoveryFinalize = deferred<AttachmentDto>();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(recoveryFinalize.promise);
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await dispatchClick(button(mounted.container, "Încearcă din nou"));

    await mounted.rerender(uploader([], undefined, true, requestB));
    await runInAct(() =>
      recoveryFinalize.reject(new ApiError("Missing", 409, "staging_object_missing")),
    );
    await flushReact();

    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
    expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("aborts active uploads and leaves queued work stopped on unmount", async () => {
    let abortCount = 0;
    apiMocks.initiateRequestAttachment.mockImplementation(async () => initiated());
    uploadMocks.uploadFileToSignedUrl.mockImplementation(({ signal }) => {
      const pending = deferred<void>();
      signal?.addEventListener(
        "abort",
        () => {
          abortCount += 1;
          pending.reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
      return pending.promise;
    });
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);

    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    await flushReact();

    expect(abortCount).toBe(2);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it.each([
    ["REJECTED", "Imaginea depășește limita de 20 MP."],
    ["FAILED", "Fotografia nu a putut fi procesată."],
  ] as const)("reconciles safe %s processing UX", async (status, expected) => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "UPLOADED"));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    const server = {
      ...attachment(response.attachment.id, status),
      failureCode: status === "REJECTED" ? "IMAGE_TOO_MANY_PIXELS" : "IMAGE_PROCESSING_FAILED",
    };
    await mounted.rerender(uploader([server]));
    expect(mounted.container.textContent).toContain(expected);
  });

  it.each(["PROCESSING", "AVAILABLE", "REJECTED"] as const)(
    "does not offer server cancel for %s",
    async (status) => {
      const response = initiated();
      apiMocks.initiateRequestAttachment.mockResolvedValue(response);
      uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
      apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "UPLOADED"));
      const mounted = await mount();
      await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
      await flushReact();
      await mounted.rerender(uploader([attachment(response.attachment.id, status)]));

      expect(
        Array.from(mounted.container.querySelectorAll("button")).some(
          (candidate) => candidate.textContent?.trim() === "Anulează încărcarea",
        ),
      ).toBe(false);
    },
  );

  it("offers controlled API cancel for FAILED", async () => {
    const response = initiated();
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "UPLOADED"));
    apiMocks.cancelAttachment.mockResolvedValue(attachment(response.attachment.id, "CANCELLED"));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await mounted.rerender(uploader([attachment(response.attachment.id, "FAILED")]));
    await dispatchClick(button(mounted.container, "Anulează încărcarea"));
    await flushReact();

    expect(apiMocks.cancelAttachment).toHaveBeenCalledWith("test-token", response.attachment.id);
    expect(mounted.container.textContent).not.toContain("Anulează încărcarea");
  });

  it("revokes local preview on removal and unmount", async () => {
    apiMocks.initiateRequestAttachment.mockRejectedValue(new TypeError("offline"));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    await flushReact();
    await dispatchClick(button(mounted.container, "Elimină selecția"));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:synthetic-preview");

    await selectFiles(mounted.container, [new File(["b"], "two.jpg", { type: "image/jpeg" })]);
    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
