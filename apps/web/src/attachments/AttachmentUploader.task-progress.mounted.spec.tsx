// @vitest-environment jsdom

import type {
  AttachmentDto,
  AuthPrincipal,
  InitiateAttachmentResponseDto,
  TaskDto,
} from "@barrels/contracts";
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
import { AttachmentPanel } from "./AttachmentPanel";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  markAttachmentFeatureAvailable,
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";
import { canUploadProgressForTask } from "./attachment-upload-state";

const apiMocks = vi.hoisted(() => ({
  cancelAttachment: vi.fn(),
  finalizeAttachment: vi.fn(),
  initiateRequestAttachment: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  listRequestAttachments: vi.fn(),
  listTaskAttachments: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  cancelAttachment: apiMocks.cancelAttachment,
  finalizeAttachment: apiMocks.finalizeAttachment,
  initiateRequestAttachment: apiMocks.initiateRequestAttachment,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  listRequestAttachments: apiMocks.listRequestAttachments,
  listTaskAttachments: apiMocks.listTaskAttachments,
}));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const taskA = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const taskB = "0fe92e90-19c9-4117-a386-eaaae80ecad9";
const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const now = "2026-08-23T00:00:00.000Z";
const principal: AuthPrincipal = {
  displayName: "Synthetic Staff",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId,
};
const task: TaskDto = {
  assigneeId: userId,
  assigneeName: principal.displayName,
  blockedReviewAt: null,
  code: "BT-TEST-001",
  createdAt: now,
  description: "Synthetic task",
  id: taskA,
  locationId,
  sourceRequestCode: "BR-TEST-001",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  status: "IN_PROGRESS",
  title: "Synthetic task",
  updatedAt: now,
};

class ControlledXMLHttpRequest extends EventTarget {
  static active = 0;
  static instances: ControlledXMLHttpRequest[] = [];
  static maximumActive = 0;

  readonly headers = new Map<string, string>();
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

  setRequestHeader(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }

  private finish(): void {
    if (!this.sent) return;
    this.sent = false;
    ControlledXMLHttpRequest.active -= 1;
  }
}

function attachment(
  id: string,
  status: AttachmentDto["status"],
  role: "PROGRESS" | "RESOLUTION" = "PROGRESS",
  taskId = taskA,
): AttachmentDto {
  return {
    createdAt: now,
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 4,
    id,
    role,
    status,
    taskId,
    updatedAt: now,
    uploadedByUserId: userId,
  };
}

function initiated(id: string, targetTaskId = taskA): InitiateAttachmentResponseDto {
  return {
    attachment: attachment(id, "INITIATED", "PROGRESS", targetTaskId),
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

function uploader(
  targetTaskId = taskA,
  attachments: readonly AttachmentDto[] = [],
  callbacks: {
    onTaskPolicyError?: () => Promise<void>;
    refreshAttachments?: () => Promise<void>;
  } = {},
): React.JSX.Element {
  return createElement(AttachmentUploader, {
    attachmentRole: "PROGRESS",
    attachments,
    onTaskPolicyError: callbacks.onTaskPolicyError,
    refreshAttachments: callbacks.refreshAttachments ?? vi.fn().mockResolvedValue(undefined),
    taskId: targetTaskId,
    token: "test-token",
    visible: true,
  });
}

function progressPanel(currentTask: TaskDto): React.JSX.Element {
  return createElement(AttachmentPanel, {
    allowTaskProgressUpload: canUploadProgressForTask(principal, currentTask),
    groupByRole: true,
    targetId: currentTask.id,
    targetType: "task",
    token: "test-token",
  });
}

function galleryInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[aria-label="Alege fotografii din galerie"]');
  if (!(input instanceof HTMLInputElement)) throw new Error("Gallery input is missing.");
  return input;
}

function photoButton(container: HTMLElement): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.startsWith("Fotografii"),
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error("Photo button is missing.");
  return result;
}

async function selectFiles(container: HTMLElement, files: File[]): Promise<void> {
  const input = galleryInput(container);
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  await flushReact();
}

describe("AttachmentUploader mounted task PROGRESS flow", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    ControlledXMLHttpRequest.active = 0;
    ControlledXMLHttpRequest.instances = [];
    ControlledXMLHttpRequest.maximumActive = 0;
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

  async function mount(node = uploader()): Promise<MountedReact> {
    const mounted = await mountReact(node);
    mountedRoots.push(mounted);
    return mounted;
  }

  it("runs one secure PROGRESS happy path under StrictMode", async () => {
    const itemId = "00000000-0000-4000-8000-000000000101";
    const attachmentId = "00000000-0000-4000-8000-000000000102";
    const randomUuid = vi.spyOn(crypto, "randomUUID").mockReturnValue(itemId);
    apiMocks.initiateTaskAttachment.mockResolvedValue(initiated(attachmentId));
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(attachmentId, "UPLOADED"));
    const refreshAttachments = vi.fn().mockResolvedValue(undefined);
    const mounted = await mount(
      createElement(StrictMode, null, uploader(taskA, [], { refreshAttachments })),
    );

    await selectFiles(mounted.container, [
      new File(["jpeg"], "synthetic.jpg", { type: "image/jpeg" }),
    ]);
    const xhr = ControlledXMLHttpRequest.instances[0];
    expect(xhr).toBeDefined();
    expect(xhr?.method).toBe("PUT");
    expect(xhr?.withCredentials).toBe(false);
    expect(xhr?.headers.has("authorization")).toBe(false);
    await runInAct(() => xhr?.complete());
    await flushReact();
    await flushReact();

    expect(randomUuid).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledWith("test-token", taskA, {
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 4,
      idempotencyKey: itemId,
      role: "PROGRESS",
    });
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);
    expect(refreshAttachments).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Fotografie progres");
  });

  it("accepts empty-MIME HEIC and blocks files over 10 MB before task initiate", async () => {
    apiMocks.initiateTaskAttachment.mockReturnValue(new Promise(() => undefined));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["heic"], "synthetic.heic")]);
    expect(apiMocks.initiateTaskAttachment.mock.calls[0]?.[2]).toMatchObject({
      declaredMimeType: "image/heic",
      role: "PROGRESS",
    });
    expect(mounted.container.textContent).toContain("Fotografie HEIC selectată");

    await selectFiles(mounted.container, [
      new File([new Uint8Array(10_485_761)], "large.jpg", { type: "image/jpeg" }),
    ]);
    expect(mounted.container.textContent).toContain("Fotografia depășește limita de 10 MB.");
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
  });

  it("counts PROGRESS and RESOLUTION together against the task maximum of 10", async () => {
    const existing = Array.from({ length: 9 }, (_, index) =>
      attachment(
        `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        "AVAILABLE",
        index % 2 === 0 ? "PROGRESS" : "RESOLUTION",
      ),
    );
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000110"),
    );
    const mounted = await mount(uploader(taskA, existing));
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
    ]);

    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("limita de 10");
    expect(galleryInput(mounted.container).disabled).toBe(true);
  });

  it("caps task uploads at two and stops active and queued work on feature disable", async () => {
    let sequence = 0;
    apiMocks.initiateTaskAttachment.mockImplementation(async () => {
      sequence += 1;
      return initiated(`00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`);
    });
    const mounted = await mount();
    await selectFiles(mounted.container, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);

    expect(ControlledXMLHttpRequest.instances).toHaveLength(2);
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
    await runInAct(() => markAttachmentFeatureDisabled());
    await flushReact();
    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it("invalidates an old file before a new task target can start", async () => {
    apiMocks.initiateTaskAttachment
      .mockResolvedValueOnce(initiated("00000000-0000-4000-8000-000000000120", taskA))
      .mockResolvedValueOnce(initiated("00000000-0000-4000-8000-000000000121", taskB));
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "task-a.jpg", { type: "image/jpeg" })]);
    const oldXhr = ControlledXMLHttpRequest.instances[0];

    await mounted.rerender(uploader(taskB));
    await flushReact();
    expect(oldXhr?.abortCalls).toBe(1);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();

    await selectFiles(mounted.container, [new File(["b"], "task-b.jpg", { type: "image/jpeg" })]);
    expect(apiMocks.initiateTaskAttachment.mock.calls.map((call) => call[1])).toEqual([
      taskA,
      taskB,
    ]);
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it("cannot carry an old PROGRESS file into a request REPORT target", async () => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000125"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "task.jpg", { type: "image/jpeg" })]);
    const oldXhr = ControlledXMLHttpRequest.instances[0];

    await mounted.rerender(
      createElement(AttachmentUploader, {
        attachments: [],
        refreshAttachments: vi.fn().mockResolvedValue(undefined),
        requestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
        token: "test-token",
        visible: true,
      }),
    );
    await flushReact();

    expect(oldXhr?.abortCalls).toBe(1);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it.each([
    ["reassignment", { ...task, assigneeId: crypto.randomUUID() }],
    ["terminal status", { ...task, status: "RESOLVED" as const }],
  ])("aborts active PUT on %s eligibility invalidation", async (_label, changedTask) => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000130"),
    );
    const mounted = await mount(progressPanel(task));
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    const xhr = ControlledXMLHttpRequest.instances[0];

    await mounted.rerender(progressPanel(changedTask));
    await flushReact();
    expect(xhr?.abortCalls).toBe(1);
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it.each([
    ["forbidden", 403, undefined],
    ["target change", 404, "target_not_found"],
    ["transition conflict", 409, "attachment_transition_conflict"],
  ] as const)(
    "shows a neutral non-retryable task-change error for %s and reconciles both views",
    async (_label, status, stableCode) => {
      const refreshAttachments = vi.fn().mockResolvedValue(undefined);
      const refreshTask = vi.fn().mockResolvedValue(undefined);
      apiMocks.initiateTaskAttachment.mockRejectedValue(
        new ApiError("sensitive authorization detail", status, stableCode),
      );
      const mounted = await mount(
        uploader(taskA, [], { onTaskPolicyError: refreshTask, refreshAttachments }),
      );
      await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
      await flushReact();

      expect(mounted.container.textContent).toContain(
        "Taskul s-a modificat. Actualizează și încearcă din nou.",
      );
      expect(mounted.container.textContent).not.toContain("sensitive authorization detail");
      expect(mounted.container.textContent).not.toContain("Încearcă din nou");
      expect(refreshAttachments).toHaveBeenCalledTimes(1);
      expect(refreshTask).toHaveBeenCalledTimes(1);
      expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
      expect(ControlledXMLHttpRequest.instances).toHaveLength(0);
    },
  );

  it("aborts active task Storage work on unmount without finalize", async () => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000140"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, [new File(["a"], "one.jpg", { type: "image/jpeg" })]);
    const xhr = ControlledXMLHttpRequest.instances[0];
    await mounted.unmount();
    mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    await flushReact();

    expect(xhr?.abortCalls).toBe(1);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });
});
