import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AttachmentDto, AttachmentStatus } from "@barrels/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import {
  AttachmentGallery,
  getAttachmentDownloadForDisplay,
  resetInFlightSignedDownloadsForTests,
  SignedAttachmentImageController,
  SignedAttachmentImageView,
} from "./AttachmentGallery";
import { AttachmentPanel } from "./AttachmentPanel";
import {
  disableAttachmentFeatureIfUnavailable,
  getAttachmentFeatureAvailability,
  isAttachmentsUnavailable,
  markAttachmentFeatureAvailable,
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";
import {
  attachmentNeedsDownload,
  canRefreshSignedDownload,
  groupAttachmentsByRole,
  groupTaskAttachmentsByCategory,
  shouldPollAttachments,
} from "./attachment-ui-policy";

function attachment(status: AttachmentStatus, overrides: Partial<AttachmentDto> = {}): AttachmentDto {
  return {
    createdAt: "2026-08-22T10:00:00.000Z",
    declaredMimeType: "image/heic",
    declaredSizeBytes: 1200,
    id: `c87592a5-89d1-4dc4-bdf2-015fa46c24${status.length}`,
    role: "REPORT",
    status,
    updatedAt: "2026-08-22T10:00:01.000Z",
    uploadedByUserId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
    workRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
    ...overrides,
  };
}

const getAttachmentDownloadMock = vi.hoisted(() => vi.fn());

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  getAttachmentDownload: getAttachmentDownloadMock,
}));

afterEach(() => {
  resetAttachmentFeatureAvailabilityForTests();
  resetInFlightSignedDownloadsForTests();
  getAttachmentDownloadMock.mockReset();
});

describe("AttachmentGallery read-only rendering", () => {
  it("renders an accessible empty state", () => {
    const html = renderToStaticMarkup(
      createElement(AttachmentGallery, { attachments: [], token: "test-token" }),
    );
    expect(html).toContain("Nu există fotografii.");
  });

  it.each([
    ["PROCESSING", "Se procesează"],
    ["REJECTED", "Fotografie respinsă"],
    ["FAILED", "Procesarea nu a reușit"],
  ] as const)("renders %s as safe status text", (status, label) => {
    const html = renderToStaticMarkup(
      createElement(AttachmentGallery, {
        attachments: [attachment(status)],
        token: "test-token",
      }),
    );
    expect(html).toContain(label);
  });

  it("groups task photographs by PROGRESS and RESOLUTION role", () => {
    const groups = groupAttachmentsByRole([
      attachment("AVAILABLE", { role: "PROGRESS", taskId: crypto.randomUUID(), workRequestId: undefined }),
      attachment("AVAILABLE", { role: "RESOLUTION", taskId: crypto.randomUUID(), workRequestId: undefined }),
    ]);
    expect(groups.map((group) => group.role)).toEqual(["PROGRESS", "RESOLUTION"]);
  });

  it("classifies blockage evidence once and keeps legacy PROGRESS separate", () => {
    const ordinary = attachment("AVAILABLE", {
      role: "PROGRESS",
      taskId: crypto.randomUUID(),
      workRequestId: undefined,
    });
    const blockage = attachment("AVAILABLE", {
      id: crypto.randomUUID(),
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
      taskId: ordinary.taskId,
      workRequestId: undefined,
    });
    const resolution = attachment("AVAILABLE", {
      id: crypto.randomUUID(),
      role: "RESOLUTION",
      taskId: ordinary.taskId,
      workRequestId: undefined,
    });
    const groups = groupTaskAttachmentsByCategory([ordinary, blockage, resolution]);

    expect(groups.map((group) => group.category)).toEqual([
      "PROGRESS",
      "BLOCKAGE_EVIDENCE",
      "RESOLUTION",
    ]);
    expect(groups.flatMap((group) => group.attachments.map((item) => item.id))).toEqual([
      ordinary.id,
      blockage.id,
      resolution.id,
    ]);
  });

  it("requests a signed download only for AVAILABLE", () => {
    expect(attachmentNeedsDownload(attachment("AVAILABLE"))).toBe(true);
    for (const status of ["INITIATED", "UPLOADED", "PROCESSING", "REJECTED", "FAILED"] as const) {
      expect(attachmentNeedsDownload(attachment(status))).toBe(false);
    }
  });

  it("renders the Storage URL only as a no-referrer image without an authenticated fetch path", () => {
    const html = renderToStaticMarkup(
      createElement(SignedAttachmentImageView, {
        alt: "Fotografie sintetică",
        onError: () => undefined,
        url: "https://storage.example/synthetic-signed-download",
      }),
    );
    const source = readFileSync(
      fileURLToPath(new URL("./AttachmentGallery.tsx", import.meta.url)),
      "utf8",
    );

    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('src="https://storage.example/synthetic-signed-download"');
    expect(source).not.toContain("fetch(");
    expect(source).not.toContain("Authorization");
    expect(source).not.toContain("localStorage");
    expect(source).not.toContain("sessionStorage");
  });

  it("bounds an expired signed URL refresh to one attempt", () => {
    expect(canRefreshSignedDownload(0)).toBe(true);
    expect(canRefreshSignedDownload(1)).toBe(false);
    expect(canRefreshSignedDownload(2)).toBe(false);
  });

  it("coalesces only an unresolved signed-download request for a display attempt", async () => {
    let resolveDownload: ((value: { expiresInSeconds: 60; url: string }) => void) | undefined;
    const pending = new Promise<{ expiresInSeconds: 60; url: string }>((resolve) => {
      resolveDownload = resolve;
    });
    getAttachmentDownloadMock.mockReturnValue(pending);

    const first = getAttachmentDownloadForDisplay("test-token", "attachment-id");
    const strictModeReplay = getAttachmentDownloadForDisplay("test-token", "attachment-id");
    expect(first).toBe(strictModeReplay);
    expect(getAttachmentDownloadMock).toHaveBeenCalledTimes(1);

    resolveDownload?.({
      expiresInSeconds: 60,
      url: "https://storage.example/synthetic-signed-download",
    });
    await pending;
    await Promise.resolve();

    getAttachmentDownloadMock.mockResolvedValue({
      expiresInSeconds: 60,
      url: "https://storage.example/refreshed-signed-download",
    });
    await getAttachmentDownloadForDisplay("test-token", "attachment-id");
    expect(getAttachmentDownloadMock).toHaveBeenCalledTimes(2);
  });

  it("bounds the mounted image lifecycle across StrictMode replay and image errors", async () => {
    let resolveInitial: ((value: { expiresInSeconds: 60; url: string }) => void) | undefined;
    const initial = new Promise<{ expiresInSeconds: 60; url: string }>((resolve) => {
      resolveInitial = resolve;
    });
    getAttachmentDownloadMock.mockReturnValueOnce(initial).mockResolvedValueOnce({
      expiresInSeconds: 60,
      url: "https://storage.example/refreshed-signed-download",
    });
    const setError = vi.fn();
    const setUrl = vi.fn();
    const controller = new SignedAttachmentImageController({
      attachmentId: "attachment-id",
      setError,
      setUrl,
      token: "test-token",
    });

    controller.mount();
    controller.unmount();
    controller.mount();
    controller.mount();
    expect(getAttachmentDownloadMock).toHaveBeenCalledTimes(1);

    resolveInitial?.({
      expiresInSeconds: 60,
      url: "https://storage.example/initial-signed-download",
    });
    await initial;
    await Promise.resolve();
    expect(setUrl).toHaveBeenCalledWith("https://storage.example/initial-signed-download");

    const expired = "https://storage.example/initial-signed-download";
    controller.imageError(expired);
    controller.imageError(expired);
    await Promise.resolve();
    expect(getAttachmentDownloadMock).toHaveBeenCalledTimes(2);
    expect(setUrl).toHaveBeenCalledWith("https://storage.example/refreshed-signed-download");

    controller.imageError(expired);
    expect(setError).toHaveBeenLastCalledWith(false);
    controller.imageError();
    expect(getAttachmentDownloadMock).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenLastCalledWith(true);
  });

  it("does not apply a delayed signed-download result after unmount", async () => {
    let resolveDownload: ((value: { expiresInSeconds: 60; url: string }) => void) | undefined;
    const pending = new Promise<{ expiresInSeconds: 60; url: string }>((resolve) => {
      resolveDownload = resolve;
    });
    getAttachmentDownloadMock.mockReturnValue(pending);
    const setUrl = vi.fn();
    const controller = new SignedAttachmentImageController({
      attachmentId: "attachment-id",
      setError: vi.fn(),
      setUrl,
      token: "test-token",
    });
    controller.mount();
    controller.unmount();
    setUrl.mockClear();

    resolveDownload?.({
      expiresInSeconds: 60,
      url: "https://storage.example/delayed-signed-download",
    });
    await pending;
    await Promise.resolve();
    expect(setUrl).not.toHaveBeenCalled();
  });

  it("does not expect or render internal attachment fields", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./AttachmentGallery.tsx", import.meta.url)),
      "utf8",
    );
    for (const internalField of [
      "staging_object_key",
      "object_key",
      "sha256",
      "idempotency_key",
      "processing_attempt",
    ]) {
      expect(source).not.toContain(internalField);
    }
  });
});

describe("attachment feature availability", () => {
  it("disables only on the exact stable 503", () => {
    const exact = new ApiError("Unavailable", 503, "attachments_unavailable");
    expect(isAttachmentsUnavailable(exact)).toBe(true);
    for (const error of [
      new ApiError("Unavailable", 503),
      new ApiError("Unavailable", 503, "attachment_storage_unavailable"),
      new ApiError("Unauthorized", 401, "attachments_unavailable"),
      new ApiError("Forbidden", 403, "attachments_unavailable"),
      new ApiError("Not found", 404, "attachments_unavailable"),
      new ApiError("Failure", 500, "attachments_unavailable"),
      new TypeError("Failed to fetch"),
      new Error("Malformed response"),
    ]) {
      expect(isAttachmentsUnavailable(error)).toBe(false);
      expect(disableAttachmentFeatureIfUnavailable(error)).toBe(false);
      expect(getAttachmentFeatureAvailability()).toBe("unknown");
    }
    expect(disableAttachmentFeatureIfUnavailable(exact)).toBe(true);
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
  });

  it("keeps disabled sticky after a later availability signal", () => {
    markAttachmentFeatureAvailable();
    expect(getAttachmentFeatureAvailability()).toBe("enabled");
    markAttachmentFeatureDisabled();
    markAttachmentFeatureAvailable();
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
  });

  it("shows the unavailable status without an image or an opening control when photos are disabled", () => {
    markAttachmentFeatureDisabled();
    expect(getAttachmentFeatureAvailability()).toBe("disabled");
    const html = renderToStaticMarkup(
      createElement(AttachmentPanel, {
        targetId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
        targetType: "request",
        token: "test-token",
      }),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("Fotografiile nu sunt disponibile momentan.");
    expect(html).not.toMatch(/<img\b|<button\b/);
    expect(getAttachmentDownloadMock).not.toHaveBeenCalled();
  });
});

describe("attachment polling policy", () => {
  const pending = [attachment("PROCESSING")];

  it("polls only visible, online, expanded pending galleries", () => {
    expect(
      shouldPollAttachments({
        attachments: pending,
        availability: "enabled",
        expanded: true,
        online: true,
        pollingExpired: false,
        visible: true,
      }),
    ).toBe(true);
  });

  it("pauses hidden/offline and stops for terminal or disabled galleries", () => {
    const base = {
      attachments: pending,
      availability: "enabled" as const,
      expanded: true,
      online: true,
      pollingExpired: false,
      visible: true,
    };
    expect(shouldPollAttachments({ ...base, visible: false })).toBe(false);
    expect(shouldPollAttachments({ ...base, online: false })).toBe(false);
    expect(shouldPollAttachments({ ...base, pollingExpired: true })).toBe(false);
    expect(shouldPollAttachments({ ...base, availability: "disabled" })).toBe(false);
    expect(shouldPollAttachments({ ...base, attachments: [attachment("AVAILABLE")] })).toBe(false);
  });
});
