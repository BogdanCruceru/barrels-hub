// @vitest-environment jsdom

import type {
  AttachmentDto,
  AttachmentRole,
  AuthPrincipal,
  InitiateAttachmentResponseDto,
  TaskDto,
} from "@barrels/contracts";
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
import { AttachmentPanel } from "./AttachmentPanel";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  markAttachmentFeatureAvailable,
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";
import { canUploadProgressForTask, canUploadResolutionForTask } from "./attachment-upload-state";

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
  role: AttachmentRole = "RESOLUTION",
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

function initiated(
  id: string,
  role: "PROGRESS" | "RESOLUTION" = "RESOLUTION",
  targetTaskId = taskA,
): InitiateAttachmentResponseDto {
  return {
    attachment: attachment(id, "INITIATED", role, targetTaskId),
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

function uploader(targetTaskId = taskA): React.JSX.Element {
  return createElement(AttachmentUploader, {
    attachmentRole: "RESOLUTION",
    attachments: [],
    refreshAttachments: vi.fn().mockResolvedValue(undefined),
    taskId: targetTaskId,
    token: "test-token",
    visible: true,
  });
}

function taskPanel(currentTask: TaskDto): React.JSX.Element {
  return createElement(AttachmentPanel, {
    allowTaskProgressUpload: canUploadProgressForTask(principal, currentTask),
    allowTaskResolutionUpload: canUploadResolutionForTask(principal, currentTask),
    groupByRole: true,
    targetId: currentTask.id,
    targetType: "task",
    token: "test-token",
  });
}

function photoButton(container: HTMLElement): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.startsWith("Fotografii"),
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error("Photo button is missing.");
  return result;
}

function uploaderSection(container: HTMLElement, role: "PROGRESS" | "RESOLUTION"): HTMLElement {
  const label = role === "RESOLUTION" ? "Adaugă fotografie rezolvare" : "Adaugă fotografie progres";
  const result = container.querySelector(`section[aria-label="${label}"]`);
  if (!(result instanceof HTMLElement)) throw new Error(`${role} uploader is missing.`);
  return result;
}

async function selectFiles(
  container: HTMLElement,
  role: "PROGRESS" | "RESOLUTION",
  files: File[],
): Promise<void> {
  const input = uploaderSection(container, role).querySelector(
    'input[aria-label="Alege fotografii din galerie"]',
  );
  if (!(input instanceof HTMLInputElement)) throw new Error("Gallery input is missing.");
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  await flushReact();
}

describe("AttachmentUploader mounted task RESOLUTION flow", () => {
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

  async function mountExpandedPanel(currentTask = task): Promise<MountedReact> {
    const mounted = await mount(taskPanel(currentTask));
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    return mounted;
  }

  it("runs one secure RESOLUTION happy path under StrictMode", async () => {
    const itemId = "00000000-0000-4000-8000-000000000201";
    const attachmentId = "00000000-0000-4000-8000-000000000202";
    const randomUuid = vi.spyOn(crypto, "randomUUID").mockReturnValue(itemId);
    apiMocks.initiateTaskAttachment.mockResolvedValue(initiated(attachmentId));
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(attachmentId, "UPLOADED"));
    const mounted = await mount(createElement(StrictMode, null, uploader()));

    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["jpeg"], "synthetic.jpg", { type: "image/jpeg" }),
    ]);
    const xhr = ControlledXMLHttpRequest.instances[0];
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
      role: "RESOLUTION",
    });
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Fotografie rezolvare");
  });

  it.each([
    ["IN_PROGRESS", undefined, true],
    ["RESOLVED", undefined, true],
    ["RESOLVED", "CLOSED", false],
    ["ASSIGNED", undefined, false],
    ["ACKNOWLEDGED", undefined, false],
    ["BLOCKED", undefined, false],
    ["ADMIN_CLOSED", undefined, false],
  ] as const)(
    "mounts RESOLUTION for %s / %s only when eligible",
    async (status, managerDecision, expected) => {
      const mounted = await mountExpandedPanel({ ...task, managerDecision, status });
      expect(mounted.container.textContent.includes("Fotografie rezolvare")).toBe(expected);
    },
  );

  it.each([
    [
      "manager",
      {
        ...principal,
        roles: ["EXECUTIVE_MANAGER"] as AuthPrincipal["roles"],
        userId: crypto.randomUUID(),
      },
    ],
    ["former assignee", { ...principal, userId: crypto.randomUUID() }],
    ["cross-location", { ...principal, locationIds: [] }],
  ])("does not widen RESOLUTION visibility to %s", async (_label, currentPrincipal) => {
    const mounted = await mount(
      createElement(AttachmentPanel, {
        allowTaskResolutionUpload: canUploadResolutionForTask(currentPrincipal, task),
        targetId: task.id,
        targetType: "task",
        token: "test-token",
      }),
    );
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(mounted.container.textContent).not.toContain("Fotografie rezolvare");
  });

  it("keeps an eligible RESOLUTION pipeline across IN_PROGRESS to RESOLVED", async () => {
    const attachmentId = "00000000-0000-4000-8000-000000000210";
    apiMocks.initiateTaskAttachment.mockResolvedValue(initiated(attachmentId));
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(attachmentId, "UPLOADED"));
    const mounted = await mountExpandedPanel();
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "resolution.jpg", { type: "image/jpeg" }),
    ]);
    const xhr = ControlledXMLHttpRequest.instances[0];

    await mounted.rerender(taskPanel({ ...task, status: "RESOLVED" }));
    await flushReact();
    expect(xhr?.abortCalls).toBe(0);
    expect(mounted.container.textContent).toContain("Fotografie rezolvare");
    expect(mounted.container.textContent).not.toContain("Fotografie progres");
    await runInAct(() => xhr?.complete());
    await flushReact();
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "administrative close",
      { ...task, managerDecision: "CLOSED" as const, status: "RESOLVED" as const },
    ],
    ["reassignment", { ...task, assigneeId: crypto.randomUUID() }],
  ])("aborts RESOLUTION work on %s without another side effect", async (_label, changedTask) => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000220"),
    );
    const mounted = await mountExpandedPanel();
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);

    await mounted.rerender(taskPanel(changedTask));
    await flushReact();
    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
    expect(mounted.container.textContent).not.toContain("Fotografie rezolvare");
  });

  it("does not start PUT when administrative close invalidates a pending initiate", async () => {
    let resolveInitiate: ((value: InitiateAttachmentResponseDto) => void) | undefined;
    apiMocks.initiateTaskAttachment.mockReturnValue(
      new Promise<InitiateAttachmentResponseDto>((resolve) => {
        resolveInitiate = resolve;
      }),
    );
    const mounted = await mountExpandedPanel();
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
    ]);

    await mounted.rerender(taskPanel({ ...task, managerDecision: "CLOSED", status: "RESOLVED" }));
    await runInAct(() => resolveInitiate?.(initiated("00000000-0000-4000-8000-000000000225")));
    await flushReact();
    expect(ControlledXMLHttpRequest.instances).toHaveLength(0);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it("never carries an old RESOLUTION file to a new task", async () => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000230"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "task-a.jpg", { type: "image/jpeg" }),
    ]);
    const xhr = ControlledXMLHttpRequest.instances[0];
    await mounted.rerender(uploader(taskB));
    await flushReact();
    expect(xhr?.abortCalls).toBe(1);
    expect(apiMocks.initiateTaskAttachment.mock.calls.map((call) => call[1])).toEqual([taskA]);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
  });

  it.each(["PROGRESS", "REPORT"] as const)(
    "never turns a selected RESOLUTION file into %s",
    async (nextRole) => {
      apiMocks.initiateTaskAttachment.mockResolvedValue(
        initiated("00000000-0000-4000-8000-000000000231"),
      );
      const mounted = await mount();
      await selectFiles(mounted.container, "RESOLUTION", [
        new File(["a"], "resolution.jpg", { type: "image/jpeg" }),
      ]);
      const xhr = ControlledXMLHttpRequest.instances[0];

      await mounted.rerender(
        nextRole === "PROGRESS"
          ? createElement(AttachmentUploader, {
              attachmentRole: "PROGRESS",
              attachments: [],
              refreshAttachments: vi.fn().mockResolvedValue(undefined),
              taskId: taskA,
              token: "test-token",
              visible: true,
            })
          : createElement(AttachmentUploader, {
              attachments: [],
              refreshAttachments: vi.fn().mockResolvedValue(undefined),
              requestId: task.sourceRequestId,
              token: "test-token",
              visible: true,
            }),
      );
      await flushReact();

      expect(xhr?.abortCalls).toBe(1);
      expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
      expect(apiMocks.initiateTaskAttachment.mock.calls[0]?.[2].role).toBe("RESOLUTION");
      expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
      expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    },
  );

  it("keeps PROGRESS and RESOLUTION roles distinct under one max-two coordinator", async () => {
    let sequence = 0;
    apiMocks.initiateTaskAttachment.mockImplementation(
      async (_token: string, _taskId: string, input: { role: "PROGRESS" | "RESOLUTION" }) => {
        sequence += 1;
        return initiated(
          `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
          input.role,
        );
      },
    );
    apiMocks.finalizeAttachment.mockImplementation(async (_token: string, attachmentId: string) =>
      attachment(attachmentId, "UPLOADED"),
    );
    const mounted = await mountExpandedPanel();
    expect(mounted.container.querySelectorAll(".attachment-capacity")).toHaveLength(1);
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "resolution-one.jpg", { type: "image/jpeg" }),
      new File(["b"], "resolution-two.jpg", { type: "image/jpeg" }),
    ]);
    await selectFiles(mounted.container, "PROGRESS", [
      new File(["c"], "progress-one.jpg", { type: "image/jpeg" }),
      new File(["d"], "progress-two.jpg", { type: "image/jpeg" }),
    ]);

    expect(ControlledXMLHttpRequest.instances).toHaveLength(2);
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
    expect(apiMocks.initiateTaskAttachment.mock.calls.map((call) => call[2].role)).toEqual([
      "RESOLUTION",
      "RESOLUTION",
    ]);
    await runInAct(() => ControlledXMLHttpRequest.instances[0]?.complete());
    await flushReact();
    await flushReact();
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
    expect(apiMocks.initiateTaskAttachment.mock.calls[2]?.[2].role).toBe("PROGRESS");
  });

  it("shares local max-10 reservations between PROGRESS and RESOLUTION", async () => {
    apiMocks.listTaskAttachments.mockResolvedValue(
      Array.from({ length: 9 }, (_, index) =>
        attachment(
          `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          "AVAILABLE",
          index % 2 === 0 ? "PROGRESS" : "RESOLUTION",
        ),
      ),
    );
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000235", "PROGRESS"),
    );
    const mounted = await mountExpandedPanel();
    await selectFiles(mounted.container, "PROGRESS", [
      new File(["a"], "last-slot.jpg", { type: "image/jpeg" }),
    ]);

    const resolutionInput = uploaderSection(mounted.container, "RESOLUTION").querySelector(
      'input[aria-label="Alege fotografii din galerie"]',
    );
    expect(resolutionInput).toBeInstanceOf(HTMLInputElement);
    expect((resolutionInput as HTMLInputElement).disabled).toBe(true);
    expect(mounted.container.querySelectorAll(".attachment-capacity")).toHaveLength(1);
    expect(mounted.container.textContent).toContain("0 din 10 locuri disponibile");
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
  });

  it("counts both server roles against the single task maximum", async () => {
    apiMocks.listTaskAttachments.mockResolvedValue(
      Array.from({ length: 10 }, (_, index) =>
        attachment(
          `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          "AVAILABLE",
          index % 2 === 0 ? "PROGRESS" : "RESOLUTION",
        ),
      ),
    );
    const mounted = await mountExpandedPanel();
    for (const role of ["PROGRESS", "RESOLUTION"] as const) {
      const input = uploaderSection(mounted.container, role).querySelector(
        'input[aria-label="Alege fotografii din galerie"]',
      );
      expect(input).toBeInstanceOf(HTMLInputElement);
      expect((input as HTMLInputElement).disabled).toBe(true);
    }
    expect(mounted.container.querySelectorAll(".attachment-capacity")).toHaveLength(1);
    expect(mounted.container.textContent).toContain("0 din 10 locuri disponibile");
  });

  it("aborts active and queued RESOLUTION work on feature disable", async () => {
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated("00000000-0000-4000-8000-000000000240"),
    );
    const mounted = await mount();
    await selectFiles(mounted.container, "RESOLUTION", [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
      new File(["c"], "three.jpg", { type: "image/jpeg" }),
    ]);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);
    await runInAct(() => markAttachmentFeatureDisabled());
    await flushReact();
    expect(ControlledXMLHttpRequest.instances.map((xhr) => xhr.abortCalls)).toEqual([1, 1]);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });
});
