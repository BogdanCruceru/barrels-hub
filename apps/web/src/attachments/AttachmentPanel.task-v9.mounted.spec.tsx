// @vitest-environment jsdom

import type {
  AttachmentDto,
  AttachmentPurpose,
  AttachmentRole,
  InitiateAttachmentResponseDto,
  TaskBlockageEpisodeDto,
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
import {
  markAttachmentFeatureDisabled,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachment-feature-state";

const apiMocks = vi.hoisted(() => ({
  cancelAttachment: vi.fn(),
  finalizeAttachment: vi.fn(),
  getAttachmentDownload: vi.fn(),
  getTaskSourceReportAttachmentDownload: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  listRequestAttachments: vi.fn(),
  listTaskAttachments: vi.fn(),
  listTaskBlockageHistory: vi.fn(),
  listTaskSourceReportAttachments: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  cancelAttachment: apiMocks.cancelAttachment,
  finalizeAttachment: apiMocks.finalizeAttachment,
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  getTaskSourceReportAttachmentDownload: apiMocks.getTaskSourceReportAttachmentDownload,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  listRequestAttachments: apiMocks.listRequestAttachments,
  listTaskAttachments: apiMocks.listTaskAttachments,
  listTaskBlockageHistory: apiMocks.listTaskBlockageHistory,
  listTaskSourceReportAttachments: apiMocks.listTaskSourceReportAttachments,
}));

const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const now = "2026-08-23T00:00:00.000Z";

function attachment(
  id: string,
  role: AttachmentRole,
  purpose?: AttachmentPurpose,
  target: "request" | "task" = "task",
): AttachmentDto {
  return {
    availableAt: now,
    createdAt: now,
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 4,
    height: 120,
    id,
    normalizedMimeType: "image/jpeg",
    normalizedSizeBytes: 4,
    purpose,
    role,
    status: "AVAILABLE",
    taskId: target === "task" ? taskId : undefined,
    updatedAt: now,
    uploadedByUserId: userId,
    width: 160,
    workRequestId: target === "request" ? requestId : undefined,
  };
}

function initiated(
  id: string,
  role: "PROGRESS" | "RESOLUTION",
  purpose?: AttachmentPurpose,
): InitiateAttachmentResponseDto {
  return {
    attachment: {
      ...attachment(id, role, purpose),
      availableAt: undefined,
      status: "INITIATED",
    },
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

class ControlledXMLHttpRequest extends EventTarget {
  static active = 0;
  static instances: ControlledXMLHttpRequest[] = [];
  static maximumActive = 0;

  readonly headers = new Map<string, string>();
  readonly upload = new EventTarget();
  abortCalls = 0;
  status = 0;
  timeout = 0;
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

  open(): void {}

  send(): void {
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

interface PanelOptions {
  blockedAt?: string;
  blockage?: boolean;
  blockageAttachments?: AttachmentDto[];
  lifecycle?: boolean;
  progress?: boolean;
  resolution?: boolean;
  source?: boolean;
}

function panel(options: PanelOptions = {}): React.JSX.Element {
  return createElement(AttachmentPanel, {
    allowTaskBlockageUpload: options.blockage,
    allowTaskProgressUpload: options.progress,
    allowTaskResolutionUpload: options.resolution,
    allowTaskSourceReportRead: options.source,
    allowTaskUploadLifecycleContinuation: options.lifecycle,
    groupByRole: true,
    taskBlockedAt: options.blockedAt ?? (options.blockage || options.lifecycle ? now : undefined),
    targetId: taskId,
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

function uploaderSection(container: HTMLElement, label: string): HTMLElement {
  const result = container.querySelector(`section[aria-label="${label}"]`);
  if (!(result instanceof HTMLElement)) throw new Error(`${label} uploader is missing.`);
  return result;
}

async function selectFiles(container: HTMLElement, label: string, files: File[]): Promise<void> {
  const input = uploaderSection(container, label).querySelector(
    'input[aria-label="Alege fotografii din galerie"]',
  );
  if (!(input instanceof HTMLInputElement)) throw new Error("Gallery input is missing.");
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  await flushReact();
  await flushReact();
  await flushReact();
}

async function waitForXhrCount(expected: number): Promise<void> {
  await vi.waitFor(() => expect(ControlledXMLHttpRequest.instances).toHaveLength(expected));
}

describe("AttachmentPanel mounted V9 task photo model", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([]);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue([]);
    apiMocks.getAttachmentDownload.mockImplementation((_token: string, id: string) =>
      Promise.resolve({ expiresInSeconds: 60, url: `https://storage.invalid/native/${id}` }),
    );
    apiMocks.getTaskSourceReportAttachmentDownload.mockImplementation(
      (_token: string, _taskId: string, id: string) =>
        Promise.resolve({ expiresInSeconds: 60, url: `https://storage.invalid/source/${id}` }),
    );
    apiMocks.finalizeAttachment.mockImplementation((_token: string, id: string) =>
      Promise.resolve(attachment(id, "PROGRESS")),
    );
    ControlledXMLHttpRequest.active = 0;
    ControlledXMLHttpRequest.instances = [];
    ControlledXMLHttpRequest.maximumActive = 0;
    vi.stubGlobal("XMLHttpRequest", ControlledXMLHttpRequest);
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:synthetic-preview");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    resetAttachmentFeatureAvailabilityForTests();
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountExpanded(options: PanelOptions, strict = false): Promise<MountedReact> {
    if (options.blockage) {
      apiMocks.listTaskBlockageHistory.mockResolvedValue([
        {
          attachments: options.blockageAttachments ?? [],
          blockedAt: options.blockedAt ?? now,
          id: "00000000-0000-4000-8000-000000000099",
          reason: "Synthetic blockage",
        },
      ]);
    }
    const node = panel(options);
    const mounted = await mountReact(strict ? createElement(StrictMode, null, node) : node);
    mountedRoots.push(mounted);
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    await flushReact();
    return mounted;
  }

  it("renders source REPORT through its task route and splits task-native categories once", async () => {
    const ordinary = attachment("00000000-0000-4000-8000-000000000001", "PROGRESS");
    const blockage = attachment(
      "00000000-0000-4000-8000-000000000002",
      "PROGRESS",
      "BLOCKAGE_EVIDENCE",
    );
    const resolution = attachment("00000000-0000-4000-8000-000000000003", "RESOLUTION");
    const source = [
      attachment("00000000-0000-4000-8000-000000000004", "REPORT", undefined, "request"),
      attachment("00000000-0000-4000-8000-000000000005", "REPORT", undefined, "request"),
    ];
    apiMocks.listTaskAttachments.mockResolvedValue([ordinary, blockage, resolution]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([
      {
        attachments: [blockage],
        blockedAt: "2026-08-23T01:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000010",
        reason: "Aștept accesul furnizorului.",
      } satisfies TaskBlockageEpisodeDto,
    ]);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue(source);

    const mounted = await mountExpanded({ progress: true, source: true });

    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledWith("test-token", taskId);
    expect(photoButton(mounted.container).textContent).toBe("Fotografii (5)");
    const progressSection = uploaderSection(mounted.container, "Adaugă fotografie progres");
    const resolutionSection = uploaderSection(mounted.container, "Adaugă fotografie rezolvare");
    expect(progressSection.querySelectorAll('ul[aria-label="Progres"] li')).toHaveLength(1);
    expect(
      mounted.container.querySelectorAll(
        '.task-blockage-episode ul[aria-label="Justificare blocaj"] li',
      ),
    ).toHaveLength(1);
    expect(
      resolutionSection.querySelectorAll('ul[aria-label="Dovezi de rezolvare"] li'),
    ).toHaveLength(1);
    expect(progressSection.textContent).toContain("7 din 10 locuri disponibile");
    expect(progressSection.querySelectorAll('input[type="file"]')).toHaveLength(2);
    expect(
      mounted.container.querySelector(".attachment-panel-content > .attachment-gallery"),
    ).toBeNull();
    expect(
      Array.from(mounted.container.querySelectorAll("h4")).filter(
        (heading) => heading.textContent === "Progres",
      ),
    ).toHaveLength(0);
    const sourceSection = mounted.container.querySelector(".task-source-report-attachments");
    if (!(sourceSection instanceof HTMLElement)) throw new Error("Source section is missing.");
    expect(
      sourceSection.compareDocumentPosition(progressSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(sourceSection?.querySelectorAll("li")).toHaveLength(2);
    expect(sourceSection?.querySelector('input[type="file"]')).toBeNull();
    expect(apiMocks.getTaskSourceReportAttachmentDownload).toHaveBeenCalledTimes(2);
    expect(apiMocks.getTaskSourceReportAttachmentDownload).toHaveBeenCalledWith(
      "test-token",
      taskId,
      source[0]?.id,
    );
  });

  it("renders multiple blockage episodes with exact evidence and no detached blockage gallery", async () => {
    const first = attachment(
      "00000000-0000-4000-8000-000000000021",
      "PROGRESS",
      "BLOCKAGE_EVIDENCE",
    );
    const second = attachment(
      "00000000-0000-4000-8000-000000000022",
      "PROGRESS",
      "BLOCKAGE_EVIDENCE",
    );
    apiMocks.listTaskAttachments.mockResolvedValue([first, second]);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue([
      attachment("00000000-0000-4000-8000-000000000023", "REPORT", undefined, "request"),
    ]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([
      {
        attachments: [first],
        blockedAt: "2026-08-23T01:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000031",
        reason: "Primul motiv.",
      },
      {
        attachments: [second],
        blockedAt: "2026-08-23T02:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000032",
        reason: "Al doilea motiv.",
      },
    ] satisfies TaskBlockageEpisodeDto[]);

    const mounted = await mountExpanded({ progress: true, resolution: true, source: true });
    const episodes = mounted.container.querySelectorAll(".task-blockage-episode");
    const sourceSection = mounted.container.querySelector(".task-source-report-attachments");
    const progressSection = uploaderSection(mounted.container, "Adaugă fotografie progres");
    const resolutionSection = uploaderSection(mounted.container, "Adaugă fotografie rezolvare");
    const firstEpisode = episodes.item(0);
    const secondEpisode = episodes.item(1);
    if (!(sourceSection instanceof HTMLElement) || !firstEpisode || !secondEpisode) {
      throw new Error("Contextual task photo sections are missing.");
    }

    expect(episodes).toHaveLength(2);
    expect(episodes[0]?.textContent).toContain("Primul motiv.");
    expect(episodes[0]?.querySelectorAll("li")).toHaveLength(1);
    expect(episodes[1]?.textContent).toContain("Al doilea motiv.");
    expect(episodes[1]?.querySelectorAll("li")).toHaveLength(1);
    expect(
      sourceSection.compareDocumentPosition(progressSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      progressSection.compareDocumentPosition(firstEpisode) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      secondEpisode.compareDocumentPosition(resolutionSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      mounted.container.querySelector(
        '.attachment-panel-content > section[aria-label="Adaugă fotografie pentru justificarea blocajului"]',
      ),
    ).toBeNull();
    expect(
      Array.from(mounted.container.querySelectorAll("h4")).filter(
        (heading) => heading.textContent === "Justificare blocaj",
      ),
    ).toHaveLength(0);
  });

  it("handles no source photos and denied source reads without breaking task controls", async () => {
    const empty = await mountExpanded({ progress: true, source: true });
    expect(empty.container.querySelector(".task-source-report-attachments")?.textContent).toContain(
      "Nu există fotografii.",
    );
    expect(empty.container.textContent?.match(/Nu există fotografii\./g)).toHaveLength(1);
    expect(photoButton(empty.container).textContent).toBe("Fotografii (0)");
    await empty.unmount();
    mountedRoots.splice(mountedRoots.indexOf(empty), 1);

    apiMocks.listTaskSourceReportAttachments.mockRejectedValue(
      new ApiError("Denied", 404, "attachment_not_found"),
    );
    const denied = await mountExpanded({ progress: true, source: true });
    expect(photoButton(denied.container).textContent).toBe("Fotografii (număr indisponibil)");
    expect(denied.container.textContent).toContain(
      "Fotografiile sesizării nu sunt disponibile momentan.",
    );
    expect(
      denied.container.querySelector('section[aria-label="Adaugă fotografie progres"]'),
    ).toBeInstanceOf(HTMLElement);
  });

  it("never requests source REPORT for a non-assignee and clears former-assignee state", async () => {
    const source = attachment(
      "00000000-0000-4000-8000-000000000006",
      "REPORT",
      undefined,
      "request",
    );
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue([source]);
    const mounted = await mountExpanded({ source: true });
    expect(mounted.container.querySelector(".task-source-report-attachments li")).not.toBeNull();

    await mounted.rerender(panel({ source: false }));
    await flushReact();
    expect(mounted.container.querySelector(".task-source-report-attachments")).toBeNull();
    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledTimes(1);

    const nonAssignee = await mountExpanded({ source: false });
    expect(nonAssignee.container.querySelector(".task-source-report-attachments")).toBeNull();
    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledTimes(1);
  });

  it("stops source reads after the exact disabled response without a retry storm", async () => {
    apiMocks.listTaskSourceReportAttachments.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mountExpanded({ progress: true, source: true });
    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Fotografiile nu sunt disponibile momentan.");
    expect(photoButton(mounted.container).textContent).toBe("Fotografii (număr indisponibil)");
    await runInAct(() => {
      window.dispatchEvent(new Event("online"));
    });
    await flushReact();
    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledTimes(1);
  });

  it("runs one immutable blockage upload under StrictMode", async () => {
    const identity = "00000000-0000-4000-8000-000000000007";
    vi.spyOn(crypto, "randomUUID").mockReturnValue(identity);
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated(identity, "PROGRESS", "BLOCKAGE_EVIDENCE"),
    );
    apiMocks.finalizeAttachment.mockResolvedValue(
      attachment(identity, "PROGRESS", "BLOCKAGE_EVIDENCE"),
    );
    const mounted = await mountExpanded({ blockage: true, lifecycle: true, progress: true }, true);

    await selectFiles(mounted.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["x"], "blockage.jpg", { type: "image/jpeg" }),
    ]);
    expect(crypto.randomUUID).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateTaskAttachment.mock.calls[0]?.[2]).toMatchObject({
      idempotencyKey: identity,
      purpose: "BLOCKAGE_EVIDENCE",
      role: "PROGRESS",
    });
    expect(apiMocks.initiateTaskAttachment.mock.calls[0]?.[2]).not.toHaveProperty(
      "blockageStartedAt",
    );
    await waitForXhrCount(1);
    await runInAct(() => ControlledXMLHttpRequest.instances[0]?.complete());
    await flushReact();
    await flushReact();
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);
  });

  it("shares one max-two scheduler across PROGRESS, blockage, and RESOLUTION", async () => {
    let sequence = 10;
    apiMocks.initiateTaskAttachment.mockImplementation(
      async (
        _token: string,
        _taskId: string,
        input: { purpose?: AttachmentPurpose; role: "PROGRESS" | "RESOLUTION" },
      ) => {
        sequence += 1;
        return initiated(
          `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
          input.role,
          input.purpose,
        );
      },
    );
    const mounted = await mountExpanded({
      blockage: true,
      lifecycle: true,
      progress: true,
      resolution: true,
    });
    await selectFiles(mounted.container, "Adaugă fotografie progres", [
      new File(["p"], "progress.jpg", { type: "image/jpeg" }),
    ]);
    await selectFiles(mounted.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["b"], "blockage.jpg", { type: "image/jpeg" }),
    ]);
    await selectFiles(mounted.container, "Adaugă fotografie rezolvare", [
      new File(["r"], "resolution.jpg", { type: "image/jpeg" }),
    ]);

    await waitForXhrCount(2);
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
    await runInAct(() => ControlledXMLHttpRequest.instances[0]?.complete());
    await flushReact();
    await flushReact();
    await waitForXhrCount(3);
    expect(ControlledXMLHttpRequest.maximumActive).toBe(2);
    const inputs = apiMocks.initiateTaskAttachment.mock.calls.map((call) => call[2]);
    expect(inputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ purpose: undefined, role: "PROGRESS" }),
        expect.objectContaining({ purpose: "BLOCKAGE_EVIDENCE", role: "PROGRESS" }),
        expect.objectContaining({ purpose: undefined, role: "RESOLUTION" }),
      ]),
    );
  });

  it("counts only ten task-native attachments while four source REPORT remain visible", async () => {
    const native = [
      ...Array.from({ length: 3 }, (_, index) =>
        attachment(`00000000-0000-4000-8000-0000000001${index}`, "PROGRESS"),
      ),
      ...Array.from({ length: 2 }, (_, index) =>
        attachment(`00000000-0000-4000-8000-0000000002${index}`, "PROGRESS", "BLOCKAGE_EVIDENCE"),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        attachment(`00000000-0000-4000-8000-0000000003${index}`, "RESOLUTION"),
      ),
    ];
    const source = Array.from({ length: 4 }, (_, index) =>
      attachment(`00000000-0000-4000-8000-0000000004${index}`, "REPORT", undefined, "request"),
    );
    apiMocks.listTaskAttachments.mockResolvedValue(native);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue(source);
    const mounted = await mountExpanded({
      blockage: true,
      blockageAttachments: native.filter((candidate) => candidate.purpose === "BLOCKAGE_EVIDENCE"),
      lifecycle: true,
      progress: true,
      resolution: true,
      source: true,
    });

    expect(mounted.container.textContent).toContain("0 din 10 locuri disponibile");
    expect(mounted.container.querySelectorAll(".attachment-capacity")).toHaveLength(1);
    for (const input of mounted.container.querySelectorAll<HTMLInputElement>(
      'input[type="file"]',
    )) {
      expect(input.disabled).toBe(true);
    }
    expect(mounted.container.querySelectorAll(".attachment-role-group li")).toHaveLength(14);
    expect(mounted.container.querySelectorAll(".task-source-report-attachments li")).toHaveLength(
      4,
    );
    expect(apiMocks.initiateTaskAttachment).not.toHaveBeenCalled();
  });

  it("continues an existing blockage identity after RESUME but aborts it on reassignment", async () => {
    const firstId = "00000000-0000-4000-8000-000000000050";
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated(firstId, "PROGRESS", "BLOCKAGE_EVIDENCE"),
    );
    const resumed = await mountExpanded({ blockage: true, lifecycle: true });
    await selectFiles(resumed.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["x"], "resume-race.jpg", { type: "image/jpeg" }),
    ]);
    await waitForXhrCount(1);
    await resumed.rerender(panel({ lifecycle: true, progress: true }));
    await flushReact();
    expect(
      resumed.container.querySelector(
        'section[aria-label="Adaugă fotografie pentru justificarea blocajului"] input[type="file"]',
      ),
    ).toBeNull();
    expect(ControlledXMLHttpRequest.instances[0]?.abortCalls).toBe(0);
    await runInAct(() => ControlledXMLHttpRequest.instances[0]?.complete());
    await flushReact();
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).toHaveBeenCalledTimes(1);

    const secondId = "00000000-0000-4000-8000-000000000051";
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated(secondId, "PROGRESS", "BLOCKAGE_EVIDENCE"),
    );
    const reassigned = await mountExpanded({ blockage: true, lifecycle: true });
    await selectFiles(reassigned.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["x"], "reassigned.jpg", { type: "image/jpeg" }),
    ]);
    const active = ControlledXMLHttpRequest.instances.at(-1);
    await reassigned.rerender(panel({ lifecycle: false }));
    await flushReact();
    expect(active?.abortCalls).toBe(1);
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it("does not initiate a queued blockage selection after RESUME", async () => {
    let sequence = 70;
    apiMocks.initiateTaskAttachment.mockImplementation(async () => {
      sequence += 1;
      return initiated(
        `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
        "PROGRESS",
        "BLOCKAGE_EVIDENCE",
      );
    });
    const mounted = await mountExpanded({ blockage: true, lifecycle: true });
    await selectFiles(mounted.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["a"], "active-one.jpg", { type: "image/jpeg" }),
      new File(["b"], "active-two.jpg", { type: "image/jpeg" }),
      new File(["c"], "queued.jpg", { type: "image/jpeg" }),
    ]);
    await waitForXhrCount(2);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);

    await mounted.rerender(panel({ lifecycle: true, progress: true }));
    await flushReact();
    await runInAct(() => {
      ControlledXMLHttpRequest.instances[0]?.complete();
      ControlledXMLHttpRequest.instances[1]?.complete();
    });
    await flushReact();
    await flushReact();

    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(2);
    expect(ControlledXMLHttpRequest.instances).toHaveLength(2);
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });

  it("aborts blockage XHR and creates no further work after the feature is disabled", async () => {
    const id = "00000000-0000-4000-8000-000000000060";
    apiMocks.initiateTaskAttachment.mockResolvedValue(
      initiated(id, "PROGRESS", "BLOCKAGE_EVIDENCE"),
    );
    const mounted = await mountExpanded({ blockage: true, lifecycle: true });
    await selectFiles(mounted.container, "Adaugă fotografie pentru justificarea blocajului", [
      new File(["x"], "disabled.jpg", { type: "image/jpeg" }),
    ]);
    await waitForXhrCount(1);
    const active = ControlledXMLHttpRequest.instances[0];
    await runInAct(() => markAttachmentFeatureDisabled());
    await flushReact();
    expect(active?.abortCalls).toBe(1);
    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.finalizeAttachment).not.toHaveBeenCalled();
    expect(apiMocks.cancelAttachment).not.toHaveBeenCalled();
  });
});
