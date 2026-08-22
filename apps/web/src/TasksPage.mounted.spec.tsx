// @vitest-environment jsdom

import type { AttachmentDto, AuthPrincipal, TaskDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { resetAttachmentFeatureAvailabilityForTests } from "./attachments/attachment-feature-state";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { TasksPage } from "./TasksPage";
import {
  dispatchClick,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  getAttachmentDownload: vi.fn(),
  getMe: vi.fn(),
  listTaskAttachments: vi.fn(),
  listTasks: vi.fn(),
  transitionTask: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  getMe: apiMocks.getMe,
  listTaskAttachments: apiMocks.listTaskAttachments,
  listTasks: apiMocks.listTasks,
  transitionTask: apiMocks.transitionTask,
}));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const principal: AuthPrincipal = {
  displayName: "Synthetic Staff",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};
const task: TaskDto = {
  assigneeId: principal.userId,
  assigneeName: principal.displayName,
  code: "BT-TEST-001",
  createdAt: "2026-08-23T00:00:00.000Z",
  description: "Synthetic task for mounted UI verification.",
  dueAt: "2030-08-23T00:00:00.000Z",
  id: taskId,
  locationId,
  seenAt: "2026-08-23T00:00:00.000Z",
  sourceRequestCode: "BR-TEST-001",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  startedAt: "2026-08-23T00:00:00.000Z",
  status: "IN_PROGRESS",
  title: "Synthetic mounted task",
  updatedAt: "2026-08-23T00:00:00.000Z",
};

function availableAttachment(role: "PROGRESS" | "RESOLUTION", id: string): AttachmentDto {
  return {
    availableAt: "2026-08-23T00:00:00.000Z",
    createdAt: "2026-08-23T00:00:00.000Z",
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 1024,
    height: 600,
    id,
    normalizedMimeType: "image/jpeg",
    normalizedSizeBytes: 900,
    role,
    status: "AVAILABLE",
    taskId,
    updatedAt: "2026-08-23T00:00:00.000Z",
    uploadedByUserId: principal.userId,
    width: 800,
  };
}

function photoButton(container: HTMLElement): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.startsWith("Fotografii"),
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error("Photo button is missing.");
  return button;
}

describe("TasksPage mounted attachment integration", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.listTasks.mockResolvedValue([task]);
    apiMocks.transitionTask.mockResolvedValue(task);
    apiMocks.getAttachmentDownload.mockImplementation((_token: string, attachmentId: string) =>
      Promise.resolve({
        expiresInSeconds: 60,
        url: `https://storage.example/${attachmentId}`,
      }),
    );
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
    localStorage.clear();
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountTasks(): Promise<MountedReact> {
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/tasks"] },
        createElement(AuthProvider, null, createElement(TasksPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await flushReact();
    return mounted;
  }

  it("renders existing actions and public PROGRESS/RESOLUTION photo groups", async () => {
    apiMocks.listTaskAttachments.mockResolvedValue([
      availableAttachment("PROGRESS", "f019ac4d-9de6-4af1-942d-f651c4aa2108"),
      availableAttachment("RESOLUTION", "b7a88bcb-8296-4a79-85ef-6152f68f5379"),
    ]);
    const mounted = await mountTasks();

    expect(mounted.container.textContent).toContain(task.title);
    expect(mounted.container.textContent).toContain("Marchează rezolvat");
    expect(apiMocks.listTaskAttachments).not.toHaveBeenCalled();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Fotografii din intervenție");
    expect(mounted.container.textContent).toContain("Dovezi de rezolvare");
    expect(mounted.container.textContent).toContain("Marchează rezolvat");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
  });

  it("keeps task actions mounted after the exact attachment-disabled failure", async () => {
    apiMocks.listTaskAttachments.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mountTasks();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain(task.title);
    expect(mounted.container.textContent).toContain("Marchează rezolvat");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    const buttonLabels = Array.from(mounted.container.querySelectorAll("button"), (button) =>
      button.textContent?.trim(),
    );
    expect(buttonLabels).not.toContain("Încarcă fotografie");
    expect(buttonLabels).not.toContain("Șterge fotografia");
    expect(buttonLabels).not.toContain("Anulează fotografia");
  });
});
