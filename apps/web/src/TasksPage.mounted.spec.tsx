// @vitest-environment jsdom

import type {
  AttachmentDto,
  AuthPrincipal,
  TaskDto,
  TaskResumePlanDto,
} from "@barrels/contracts";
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
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  decideTaskResumePlan: vi.fn(),
  getAttachmentDownload: vi.fn(),
  getTaskResponsibleDivisionOptions: vi.fn(),
  getTaskResumePlan: vi.fn(),
  getTaskSourceReportAttachmentDownload: vi.fn(),
  getMe: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  listAssignableUsers: vi.fn(),
  listTaskAttachments: vi.fn(),
  listTaskBlockageHistory: vi.fn(),
  listTaskSourceReportAttachments: vi.fn(),
  listTasks: vi.fn(),
  reassignTask: vi.fn(),
  scheduleTaskBlockageReview: vi.fn(),
  setTaskResponsibleDivision: vi.fn(),
  transitionTask: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  decideTaskResumePlan: apiMocks.decideTaskResumePlan,
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  getTaskResponsibleDivisionOptions: apiMocks.getTaskResponsibleDivisionOptions,
  getTaskResumePlan: apiMocks.getTaskResumePlan,
  getTaskSourceReportAttachmentDownload: apiMocks.getTaskSourceReportAttachmentDownload,
  getMe: apiMocks.getMe,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listTaskAttachments: apiMocks.listTaskAttachments,
  listTaskBlockageHistory: apiMocks.listTaskBlockageHistory,
  listTaskSourceReportAttachments: apiMocks.listTaskSourceReportAttachments,
  listTasks: apiMocks.listTasks,
  reassignTask: apiMocks.reassignTask,
  scheduleTaskBlockageReview: apiMocks.scheduleTaskBlockageReview,
  setTaskResponsibleDivision: apiMocks.setTaskResponsibleDivision,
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
  blockedReviewAt: null,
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

function exactButton(container: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button is missing.`);
  return button;
}

function actionForm(container: ParentNode, heading: string): HTMLElement {
  const title = Array.from(container.querySelectorAll("h3")).find(
    (candidate) => candidate.textContent?.trim() === heading,
  );
  const form = title?.closest(".task-actions");
  if (!(form instanceof HTMLElement)) throw new Error(`${heading} form is missing.`);
  return form;
}

function resolutionTextarea(container: ParentNode): HTMLTextAreaElement {
  const textarea = Array.from(container.querySelectorAll("textarea")).find((candidate) =>
    candidate.closest("label")?.textContent?.includes("Cum ai rezolvat problema?"),
  );
  if (!(textarea instanceof HTMLTextAreaElement)) {
    throw new Error("Resolution notes field is missing.");
  }
  return textarea;
}

async function changeValue(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const prototype =
    element instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) throw new Error("The form control value setter is missing.");
  setter.call(element, value);
  await dispatchEventInAct(element, new Event("change", { bubbles: true }));
  await flushReact();
}

function taskCard(container: HTMLElement, currentTaskId = taskId): HTMLElement {
  const card = container.querySelector(`#task-${currentTaskId}`);
  if (!(card instanceof HTMLElement)) throw new Error("Task card is missing.");
  return card;
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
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
    apiMocks.getTaskResponsibleDivisionOptions.mockImplementation(
      (_token: string, currentTaskId: string) =>
        Promise.resolve({
          currentResponsibleDivision: null,
          locationId,
          options: [],
          taskId: currentTaskId,
        }),
    );
    apiMocks.getTaskResumePlan.mockResolvedValue({ canDecide: false, state: "NONE" });
    apiMocks.listAssignableUsers.mockResolvedValue([]);
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.listTasks.mockResolvedValue([task]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([]);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue([]);
    apiMocks.reassignTask.mockResolvedValue(task);
    apiMocks.scheduleTaskBlockageReview.mockResolvedValue(task);
    apiMocks.setTaskResponsibleDivision.mockImplementation(
      (_token: string, currentTaskId: string, input: { responsibleDivisionId: string }) =>
        Promise.resolve({
          responsibleDivisionCode: "OPS",
          responsibleDivisionId: input.responsibleDivisionId,
          responsibleDivisionName: "Operațiuni",
          taskId: currentTaskId,
        }),
    );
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

  async function mountTasks(
    currentPrincipal: AuthPrincipal = principal,
    currentTasks: TaskDto[] = [task],
    initialEntry = "/tasks",
  ): Promise<MountedReact> {
    saveStoredAuthSession(localStorage, { principal: currentPrincipal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(currentPrincipal);
    apiMocks.listTasks.mockResolvedValue(currentTasks);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(AuthProvider, null, createElement(TasksPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await flushReact();
    return mounted;
  }

  async function openMountedTask(
    mounted: MountedReact,
    currentTaskId = taskId,
  ): Promise<HTMLElement> {
    const card = taskCard(mounted.container, currentTaskId);
    await dispatchClick(exactButton(card, "Deschide taskul"));
    await flushReact();
    return taskCard(mounted.container, currentTaskId);
  }

  it("opens only the selected task and keeps photos inside its details", async () => {
    const secondTask = {
      ...task,
      code: "BT-TEST-002",
      id: "ba7fc747-7a9e-456b-924c-a1d7652fb48c",
      title: "Second synthetic task",
    };
    const mounted = await mountTasks(principal, [task, secondTask]);

    expect(mounted.container.querySelectorAll("button")).toHaveLength(2);
    expect(
      Array.from(mounted.container.querySelectorAll("button"), (button) => button.textContent),
    ).toEqual(["Deschide taskul", "Deschide taskul"]);
    expect(mounted.container.textContent).not.toContain("Fotografii");

    const openedCard = await openMountedTask(mounted, secondTask.id);

    expect(openedCard.classList.contains("focused-task")).toBe(true);
    expect(photoButton(openedCard).textContent).toBe("Fotografii");
    expect(taskCard(mounted.container).classList.contains("focused-task")).toBe(false);
    expect(taskCard(mounted.container).textContent).not.toContain("Fotografii");
    expect(exactButton(taskCard(mounted.container), "Deschide taskul")).toBeInstanceOf(
      HTMLButtonElement,
    );
  });

  it("opens and focuses the exact task selected through the taskId query", async () => {
    const secondTask = {
      ...task,
      code: "BT-TEST-002",
      id: "ba7fc747-7a9e-456b-924c-a1d7652fb48c",
      title: "Second synthetic task",
    };
    const mounted = await mountTasks(
      principal,
      [task, secondTask],
      `/tasks?taskId=${secondTask.id}`,
    );

    expect(taskCard(mounted.container, secondTask.id).classList.contains("focused-task")).toBe(true);
    expect(taskCard(mounted.container, secondTask.id).textContent).toContain(secondTask.description);
    expect(taskCard(mounted.container).classList.contains("focused-task")).toBe(false);
  });

  it("prefills the exact awaiting resume plan and hides ordinary reassignment", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const resumedTask: TaskDto = {
      ...task,
      assigneeId: principal.userId,
      assigneeName: principal.displayName,
      dueAt: "2030-08-23T10:07:00.000Z",
      status: "IN_PROGRESS",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const replacement = {
      displayName: "Replacement Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
    } as const;
    apiMocks.getTaskResumePlan.mockResolvedValue({
      canDecide: true,
      resumeNotificationId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      snapshot: {
        assigneeId: resumedTask.assigneeId,
        assigneeName: resumedTask.assigneeName,
        dueAt: resumedTask.dueAt,
        resumedAt: resumedTask.updatedAt,
        taskUpdatedAt: resumedTask.updatedAt,
      },
      state: "AWAITING",
    });
    apiMocks.listAssignableUsers.mockResolvedValue([replacement]);

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    await flushReact();
    const card = taskCard(mounted.container);
    const form = card.querySelector(".resume-plan-actions");
    if (!(form instanceof HTMLElement)) throw new Error("Resume-plan form is missing.");
    const selects = form.querySelectorAll("select");
    const assigneeSelect = selects[0];
    const minuteSelect = selects[2];
    if (!(assigneeSelect instanceof HTMLSelectElement)) throw new Error("Assignee is missing.");
    if (!(minuteSelect instanceof HTMLSelectElement)) throw new Error("Minute is missing.");

    expect(assigneeSelect.value).toBe(resumedTask.assigneeId);
    expect(assigneeSelect.textContent).toContain(`${resumedTask.assigneeName} (inactiv)`);
    expect(minuteSelect.value).toBe("07");
    expect(Array.from(minuteSelect.options, (option) => option.value)).toContain("07");
    expect(exactButton(form, "Confirmă planul")).toBeInstanceOf(HTMLButtonElement);
    expect(card.textContent).not.toContain("Reatribuie taskul");

    await changeValue(assigneeSelect, replacement.id);
    expect(exactButton(form, "Salvează modificările")).toBeInstanceOf(HTMLButtonElement);
  });

  it("invalidates a cached plan before rendering a newer task version", async () => {
    const manager: AuthPrincipal = {
      ...principal,
      displayName: "Synthetic Executive",
      roles: ["EXECUTIVE_MANAGER"],
    };
    const blockedTask: TaskDto = {
      ...task,
      assigneeId: manager.userId,
      assigneeName: manager.displayName,
      blockedAt: "2026-08-29T09:00:00.000Z",
      blockReason: "Awaiting a replacement part.",
      status: "BLOCKED",
      updatedAt: "2026-08-29T09:00:00.000Z",
    };
    const resumedDueAt = "2030-08-24T12:00:00.000Z";
    const resumedTask: TaskDto = {
      ...blockedTask,
      blockedAt: undefined,
      blockReason: undefined,
      dueAt: resumedDueAt,
      status: "IN_PROGRESS",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const currentPlan = deferred<TaskResumePlanDto>();
    let mounted: MountedReact | undefined;
    let ordinaryReassignmentVisibleWhenCurrentPlanRequested: boolean | undefined;
    apiMocks.getTaskResumePlan
      .mockResolvedValueOnce({ canDecide: false, state: "NONE" })
      .mockImplementationOnce(() => {
        ordinaryReassignmentVisibleWhenCurrentPlanRequested = Boolean(
          mounted?.container.textContent?.includes("Reatribuie taskul"),
        );
        return currentPlan.promise;
      });
    apiMocks.transitionTask.mockResolvedValue(resumedTask);

    mounted = await mountTasks(manager, [blockedTask], `/tasks?taskId=${taskId}`);
    let card = taskCard(mounted.container);
    expect(card.textContent).toContain("Reatribuie taskul");
    expect(card.textContent).toContain("Închide task blocat");
    await dispatchClick(exactButton(card, "Reia lucrul"));
    const resumeForm = card.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    const dateInput = resumeForm.querySelector('input[type="date"]');
    const timeSelects = resumeForm.querySelectorAll("select");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Resume date input is missing.");
    if (
      !(timeSelects[0] instanceof HTMLSelectElement) ||
      !(timeSelects[1] instanceof HTMLSelectElement)
    ) {
      throw new Error("Resume time inputs are missing.");
    }
    await changeValue(dateInput, "2030-08-24");
    await changeValue(timeSelects[0], "12");
    expect(timeSelects[1].value).toBe("00");
    await dispatchClick(exactButton(resumeForm, "Confirmă reluarea"));
    await flushReact();

    card = taskCard(mounted.container);
    expect(ordinaryReassignmentVisibleWhenCurrentPlanRequested).toBe(false);
    expect(card.textContent).toContain("Se încarcă planul de reluare…");
    expect(card.textContent).not.toContain("Reatribuie taskul");
    expect(card.querySelector(".resume-plan-actions")).toBeNull();

    currentPlan.resolve({
      canDecide: true,
      resumeNotificationId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      snapshot: {
        assigneeId: resumedTask.assigneeId,
        assigneeName: resumedTask.assigneeName,
        dueAt: resumedDueAt,
        resumedAt: resumedTask.updatedAt,
        taskUpdatedAt: resumedTask.updatedAt,
      },
      state: "AWAITING",
    });
    await flushReact();

    card = taskCard(mounted.container);
    expect(card.querySelector(".resume-plan-actions")).toBeInstanceOf(HTMLElement);
    expect(card.textContent).toContain("Confirmă planul");
    expect(card.textContent).not.toContain("Reatribuie taskul");
  });

  it("does not expose reassignment while an ASSIGNED task resume plan is unresolved", async () => {
    const manager: AuthPrincipal = {
      ...principal,
      displayName: "Synthetic Executive",
      roles: ["EXECUTIVE_MANAGER"],
    };
    const plan = deferred<TaskResumePlanDto>();
    apiMocks.getTaskResumePlan.mockImplementationOnce(() => plan.promise);

    const mounted = await mountTasks(
      manager,
      [{ ...task, status: "ASSIGNED" }],
      `/tasks?taskId=${taskId}`,
    );
    let card = taskCard(mounted.container);
    expect(card.textContent).toContain("Se încarcă planul de reluare…");
    expect(card.textContent).not.toContain("Reatribuie taskul");

    plan.resolve({ canDecide: false, state: "NONE" });
    await flushReact();
    card = taskCard(mounted.container);
    expect(card.textContent).toContain("Reatribuie taskul");
  });

  it("ignores an old resume-plan response after the task advances to a newer version", async () => {
    const manager: AuthPrincipal = {
      ...principal,
      displayName: "Synthetic Executive",
      roles: ["EXECUTIVE_MANAGER"],
    };
    const blockedTask: TaskDto = {
      ...task,
      assigneeId: manager.userId,
      assigneeName: manager.displayName,
      blockedAt: "2026-08-29T09:00:00.000Z",
      blockReason: "Awaiting a replacement part.",
      status: "BLOCKED",
      updatedAt: "2026-08-29T09:00:00.000Z",
    };
    const resumedDueAt = "2030-08-24T12:00:00.000Z";
    const resumedTask: TaskDto = {
      ...blockedTask,
      blockedAt: undefined,
      blockReason: undefined,
      dueAt: resumedDueAt,
      status: "IN_PROGRESS",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const oldPlan = deferred<TaskResumePlanDto>();
    const currentPlan = deferred<TaskResumePlanDto>();
    apiMocks.getTaskResumePlan
      .mockImplementationOnce(() => oldPlan.promise)
      .mockImplementationOnce(() => currentPlan.promise);
    apiMocks.transitionTask.mockResolvedValue(resumedTask);

    const mounted = await mountTasks(manager, [blockedTask], `/tasks?taskId=${taskId}`);
    let card = taskCard(mounted.container);
    expect(card.textContent).toContain("Se încarcă planul de reluare…");
    expect(card.textContent).toContain("Reatribuie taskul");
    await dispatchClick(exactButton(card, "Reia lucrul"));
    const resumeForm = card.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    const dateInput = resumeForm.querySelector('input[type="date"]');
    const timeSelects = resumeForm.querySelectorAll("select");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Resume date input is missing.");
    if (
      !(timeSelects[0] instanceof HTMLSelectElement) ||
      !(timeSelects[1] instanceof HTMLSelectElement)
    ) {
      throw new Error("Resume time inputs are missing.");
    }
    await changeValue(dateInput, "2030-08-24");
    await changeValue(timeSelects[0], "12");
    expect(timeSelects[1].value).toBe("00");
    await dispatchClick(exactButton(resumeForm, "Confirmă reluarea"));
    await flushReact();

    oldPlan.resolve({ canDecide: false, state: "NONE" });
    await flushReact();
    card = taskCard(mounted.container);
    expect(card.textContent).toContain("Se încarcă planul de reluare…");
    expect(card.textContent).not.toContain("Reatribuie taskul");
    expect(card.querySelector(".resume-plan-actions")).toBeNull();

    currentPlan.resolve({
      canDecide: true,
      resumeNotificationId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      snapshot: {
        assigneeId: resumedTask.assigneeId,
        assigneeName: resumedTask.assigneeName,
        dueAt: resumedDueAt,
        resumedAt: resumedTask.updatedAt,
        taskUpdatedAt: resumedTask.updatedAt,
      },
      state: "AWAITING",
    });
    await flushReact();

    card = taskCard(mounted.container);
    expect(card.querySelector(".resume-plan-actions")).toBeInstanceOf(HTMLElement);
    expect(card.textContent).not.toContain("Reatribuie taskul");
  });

  it("preserves resume-plan edits when the assignee directory resolves late", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const resumedTask: TaskDto = {
      ...task,
      dueAt: "2030-08-23T10:07:00.000Z",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const replacement = {
      displayName: "Replacement Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
    } as const;
    const assignees = deferred<(typeof replacement)[]>();
    apiMocks.getTaskResumePlan.mockResolvedValue({
      canDecide: true,
      resumeNotificationId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      snapshot: {
        assigneeId: resumedTask.assigneeId,
        assigneeName: resumedTask.assigneeName,
        dueAt: resumedTask.dueAt,
        resumedAt: resumedTask.updatedAt,
        taskUpdatedAt: resumedTask.updatedAt,
      },
      state: "AWAITING",
    });
    apiMocks.listAssignableUsers.mockImplementationOnce(() => assignees.promise);

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    const form = taskCard(mounted.container).querySelector(".resume-plan-actions");
    if (!(form instanceof HTMLElement)) throw new Error("Resume-plan form is missing.");
    const assigneeSelect = form.querySelector("select");
    const dateInput = form.querySelector('input[type="date"]');
    const timeSelects = form.querySelectorAll("select");
    if (!(assigneeSelect instanceof HTMLSelectElement)) throw new Error("Assignee is missing.");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Deadline date is missing.");
    if (
      !(timeSelects[1] instanceof HTMLSelectElement) ||
      !(timeSelects[2] instanceof HTMLSelectElement)
    ) {
      throw new Error("Deadline time inputs are missing.");
    }
    await changeValue(dateInput, "2030-08-25");
    await changeValue(timeSelects[1], "13");
    await changeValue(timeSelects[2], "05");

    assignees.resolve([replacement]);
    await flushReact();

    expect(assigneeSelect.value).toBe(resumedTask.assigneeId);
    expect(Array.from(assigneeSelect.options, (option) => option.value)).toContain(replacement.id);
    expect(dateInput.value).toBe("2030-08-25");
    expect(timeSelects[1].value).toBe("13");
    expect(timeSelects[2].value).toBe("05");
    expect(exactButton(form, "Salvează modificările")).toBeInstanceOf(HTMLButtonElement);
  });

  it("disables confirmation when the unchanged resume deadline has expired", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const expiredDeadline = new Date(Date.now() - 60_000);
    expiredDeadline.setSeconds(0, 0);
    const expiredDueAt = expiredDeadline.toISOString();
    const resumedTask: TaskDto = {
      ...task,
      dueAt: expiredDueAt,
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    apiMocks.getTaskResumePlan.mockResolvedValue({
      canDecide: true,
      resumeNotificationId: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      snapshot: {
        assigneeId: resumedTask.assigneeId,
        assigneeName: resumedTask.assigneeName,
        dueAt: expiredDueAt,
        resumedAt: resumedTask.updatedAt,
        taskUpdatedAt: resumedTask.updatedAt,
      },
      state: "AWAITING",
    });

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    const card = taskCard(mounted.container);
    const confirm = exactButton(card, "Confirmă planul");

    expect(confirm.disabled).toBe(true);
    expect(card.textContent).toContain("Termenul trebuie să fie în viitor înainte de confirmare.");
    expect(card.textContent).not.toContain("Reatribuie taskul");
  });

  it("refetches task and resume-plan state after a 409 without a duplicate submit", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const resumedTask: TaskDto = {
      ...task,
      dueAt: "2030-08-23T10:07:00.000Z",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const resumeNotificationId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
    apiMocks.getTaskResumePlan
      .mockResolvedValueOnce({
        canDecide: true,
        resumeNotificationId,
        snapshot: {
          assigneeId: resumedTask.assigneeId,
          assigneeName: resumedTask.assigneeName,
          dueAt: resumedTask.dueAt,
          resumedAt: resumedTask.updatedAt,
          taskUpdatedAt: resumedTask.updatedAt,
        },
        state: "AWAITING",
      })
      .mockResolvedValueOnce({
        canDecide: false,
        resumeNotificationId,
        state: "SUPERSEDED",
      });
    let rejectDecision: ((reason: unknown) => void) | undefined;
    apiMocks.decideTaskResumePlan.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectDecision = reject;
        }),
    );

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    const confirm = exactButton(taskCard(mounted.container), "Confirmă planul");
    await dispatchClick(confirm);
    await dispatchClick(confirm);
    expect(apiMocks.decideTaskResumePlan).toHaveBeenCalledTimes(1);
    rejectDecision?.(new ApiError("resume plan conflict", 409, "resume_plan_conflict"));
    await flushReact();
    await flushReact();

    expect(apiMocks.listTasks).toHaveBeenCalledTimes(2);
    expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(2);
    expect(taskCard(mounted.container).textContent).toContain(
      "Planul s-a modificat între timp. Datele au fost reîncărcate.",
    );
    expect(taskCard(mounted.container).textContent).toContain(
      "Planul anterior de reluare nu mai este curent sau acționabil.",
    );
  });

  it("keeps ordinary reassignment hidden immediately after unchanged confirmation", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const resumedTask = {
      ...task,
      dueAt: "2030-08-23T10:07:00.000Z",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const resumeNotificationId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
    const snapshot = {
      assigneeId: resumedTask.assigneeId,
      assigneeName: resumedTask.assigneeName,
      dueAt: resumedTask.dueAt,
      resumedAt: resumedTask.updatedAt,
      taskUpdatedAt: resumedTask.updatedAt,
    };
    apiMocks.getTaskResumePlan.mockResolvedValue({
      canDecide: true,
      resumeNotificationId,
      snapshot,
      state: "AWAITING",
    });
    apiMocks.decideTaskResumePlan.mockResolvedValue({
      resumePlan: {
        canDecide: false,
        decision: {
          decidedAt: "2026-08-29T10:01:00.000Z",
          decidedById: manager.userId,
          decidedByName: manager.displayName,
          resultingAssigneeId: resumedTask.assigneeId,
          resultingAssigneeName: resumedTask.assigneeName,
          resultingDueAt: resumedTask.dueAt,
          resultingTaskUpdatedAt: resumedTask.updatedAt,
          status: "CONFIRMED",
        },
        resumeNotificationId,
        snapshot,
        state: "CONFIRMED",
      },
      task: resumedTask,
    });

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    await dispatchClick(exactButton(taskCard(mounted.container), "Confirmă planul"));
    await flushReact();
    const card = taskCard(mounted.container);

    expect(card.textContent).toContain("Plan confirmat");
    expect(card.textContent).not.toContain("Reatribuie taskul");
  });

  it("keeps ordinary reassignment hidden immediately after deadline-only modification", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const resumedTask = {
      ...task,
      dueAt: "2030-08-23T10:07:00.000Z",
      updatedAt: "2026-08-29T10:00:00.000Z",
    };
    const modifiedTask = {
      ...resumedTask,
      dueAt: "2030-08-24T10:07:00.000Z",
      updatedAt: "2026-08-29T10:01:00.000Z",
    };
    const resumeNotificationId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
    const snapshot = {
      assigneeId: resumedTask.assigneeId,
      assigneeName: resumedTask.assigneeName,
      dueAt: resumedTask.dueAt,
      resumedAt: resumedTask.updatedAt,
      taskUpdatedAt: resumedTask.updatedAt,
    };
    const awaitingPlan: TaskResumePlanDto = {
      canDecide: true,
      resumeNotificationId,
      snapshot,
      state: "AWAITING",
    };
    const modifiedPlan: TaskResumePlanDto = {
      canDecide: false,
      decision: {
        decidedAt: modifiedTask.updatedAt,
        decidedById: manager.userId,
        decidedByName: manager.displayName,
        resultingAssigneeId: modifiedTask.assigneeId,
        resultingAssigneeName: modifiedTask.assigneeName,
        resultingDueAt: modifiedTask.dueAt,
        resultingTaskUpdatedAt: modifiedTask.updatedAt,
        status: "MODIFIED",
      },
      resumeNotificationId,
      snapshot,
      state: "MODIFIED",
    };
    apiMocks.getTaskResumePlan.mockResolvedValueOnce(awaitingPlan).mockResolvedValue(modifiedPlan);
    apiMocks.decideTaskResumePlan.mockResolvedValue({
      resumePlan: modifiedPlan,
      task: modifiedTask,
    });

    const mounted = await mountTasks(manager, [resumedTask], `/tasks?taskId=${taskId}`);
    const form = taskCard(mounted.container).querySelector(".resume-plan-actions");
    if (!(form instanceof HTMLElement)) throw new Error("Resume-plan form is missing.");
    const dateInput = form.querySelector('input[type="date"]');
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Deadline date is missing.");
    await changeValue(dateInput, "2030-08-24");
    await dispatchClick(exactButton(form, "Salvează modificările"));
    await flushReact();
    const card = taskCard(mounted.container);

    expect(card.textContent).toContain("Plan modificat");
    expect(card.textContent).not.toContain("Reatribuie taskul");
  });

  it.each([
    ["CONFIRMED", "IN_PROGRESS", "Plan confirmat"],
    ["MODIFIED", "IN_PROGRESS", "Plan modificat"],
    ["MODIFIED", "ASSIGNED", "Plan modificat"],
  ] as const)(
    "hides ordinary reassignment for current resume-plan state %s on %s",
    async (state, status, informationalCopy) => {
      const manager: AuthPrincipal = {
        displayName: "Synthetic Executive",
        locationIds: [locationId],
        roles: ["EXECUTIVE_MANAGER"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
      };
      apiMocks.getTaskResumePlan.mockResolvedValue({ canDecide: false, state });

      const mounted = await mountTasks(manager, [{ ...task, status }], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);

      expect(card.textContent).toContain(informationalCopy);
      expect(card.textContent).not.toContain("Reatribuie taskul");
      expect(card.textContent).not.toContain("Confirmă planul");
    },
  );

  it.each(["SUPERSEDED", "NONE"] as const)(
    "restores ordinary reassignment controls for resume-plan state %s",
    async (state) => {
      const manager: AuthPrincipal = {
        displayName: "Synthetic Executive",
        locationIds: [locationId],
        roles: ["EXECUTIVE_MANAGER"],
        userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
      };
      apiMocks.getTaskResumePlan.mockResolvedValue({ canDecide: false, state });

      const mounted = await mountTasks(manager, [task], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);

      expect(card.textContent).toContain("Reatribuie taskul");
      expect(exactButton(card, "Reatribuie")).toBeInstanceOf(HTMLButtonElement);
      expect(card.textContent).not.toContain("Confirmă planul");
    },
  );

  it("defaults a new ordinary reassignment deadline to minute 00", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const replacement = {
      displayName: "Replacement Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
    } as const;
    const taskWithoutDeadline: TaskDto = { ...task, dueAt: undefined };
    const dueAt = new Date("2030-09-03T18:00").toISOString();
    apiMocks.listAssignableUsers.mockResolvedValue([replacement]);
    apiMocks.reassignTask.mockResolvedValue({
      ...taskWithoutDeadline,
      assigneeId: replacement.id,
      assigneeName: replacement.displayName,
      dueAt,
    });
    const mounted = await mountTasks(
      manager,
      [taskWithoutDeadline],
      `/tasks?taskId=${taskId}`,
    );
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const date = form.querySelector('input[type="date"]');
    const selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Reassignment date is missing.");
    if (
      !(selects[0] instanceof HTMLSelectElement) ||
      !(selects[1] instanceof HTMLSelectElement) ||
      !(selects[2] instanceof HTMLSelectElement)
    ) {
      throw new Error("Reassignment controls are missing.");
    }
    const submit = exactButton(form, "Reatribuie");
    expect(selects[2].value).toBe("00");
    expect(submit.disabled).toBe(true);
    await changeValue(selects[0], replacement.id);
    await changeValue(date, "2030-09-03");
    expect(submit.disabled).toBe(true);
    await changeValue(selects[1], "18");
    expect(submit.disabled).toBe(false);
    await dispatchClick(submit);
    await flushReact();

    expect(apiMocks.reassignTask).toHaveBeenCalledWith("test-token", taskId, {
      assigneeId: replacement.id,
      dueAt,
    });
  });

  it("preserves an existing non-grid minute in ordinary reassignment", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const replacement = {
      displayName: "Replacement Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
    } as const;
    const dueAt = new Date("2030-09-03T18:13").toISOString();
    const currentTask: TaskDto = { ...task, dueAt };
    apiMocks.listAssignableUsers.mockResolvedValue([replacement]);
    apiMocks.reassignTask.mockResolvedValue({
      ...currentTask,
      assigneeId: replacement.id,
      assigneeName: replacement.displayName,
    });
    const mounted = await mountTasks(manager, [currentTask], `/tasks?taskId=${taskId}`);
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const date = form.querySelector('input[type="date"]');
    const selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Reassignment date is missing.");
    if (
      !(selects[0] instanceof HTMLSelectElement) ||
      !(selects[1] instanceof HTMLSelectElement) ||
      !(selects[2] instanceof HTMLSelectElement)
    ) {
      throw new Error("Reassignment controls are missing.");
    }
    expect(date.value).toBe("2030-09-03");
    expect(selects[1].value).toBe("18");
    expect(selects[2].value).toBe("13");
    expect(Array.from(selects[2].options, (option) => option.value)).toContain("13");
    await changeValue(selects[0], replacement.id);
    await dispatchClick(exactButton(form, "Reatribuie"));
    await flushReact();

    expect(apiMocks.reassignTask).toHaveBeenCalledWith("test-token", taskId, {
      assigneeId: replacement.id,
      dueAt,
    });
  });

  it("shows an overdue exact reassignment minute without making it valid", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const replacement = {
      displayName: "Replacement Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
    } as const;
    const overdueTask: TaskDto = { ...task, dueAt: new Date("2020-09-03T18:13").toISOString() };
    apiMocks.listAssignableUsers.mockResolvedValue([replacement]);
    const mounted = await mountTasks(manager, [overdueTask], `/tasks?taskId=${taskId}`);
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const date = form.querySelector('input[type="date"]');
    const selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Reassignment date is missing.");
    if (
      !(selects[0] instanceof HTMLSelectElement) ||
      !(selects[1] instanceof HTMLSelectElement) ||
      !(selects[2] instanceof HTMLSelectElement)
    ) {
      throw new Error("Reassignment controls are missing.");
    }
    expect(date.value).toBe("2020-09-03");
    expect(selects[1].value).toBe("18");
    expect(selects[2].value).toBe("13");
    expect(Array.from(selects[2].options, (option) => option.value)).toContain("13");
    await changeValue(selects[0], replacement.id);
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
    await changeValue(date, "2030-09-03");
    expect(exactButton(form, "Reatribuie").disabled).toBe(false);
  });

  it.each([
    ["IN_PROGRESS", "task-card-in-progress"],
    ["BLOCKED", "task-card-blocked"],
    ["ADMIN_CLOSED", "task-card-closed"],
    ["RESOLVED", "task-card-resolved"],
  ] as const)(
    "uses semantic card styling and neutral navigation for %s",
    async (status, cssClass) => {
      const mounted = await mountTasks(principal, [{ ...task, status }]);
      const card = taskCard(mounted.container);
      expect(card.classList.contains(cssClass)).toBe(true);
      if (status === "BLOCKED") {
        expect(card.classList.contains("task-card-resolved")).toBe(false);
      }
      const openButton = exactButton(card, "Deschide taskul");
      expect(openButton.classList.contains("secondary")).toBe(true);
      expect(openButton.classList.contains("primary")).toBe(false);

      await dispatchClick(openButton);
      await flushReact();

      expect(taskCard(mounted.container).classList.contains("focused-task")).toBe(true);
    },
  );

  it("promotes the current blockage panel above general Photos and keeps resume work after it", async () => {
    const blockedAt = "2026-08-23T01:00:00.000Z";
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa de schimb.",
      blockedAt,
      status: "BLOCKED",
    };
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([
      {
        attachments: [],
        blockedAt,
        id: "a4ae51a8-4ab6-4bfc-a4ba-1f7f3e54a103",
        reason: blockedTask.blockReason,
      },
    ]);
    apiMocks.transitionTask.mockResolvedValue({
      ...blockedTask,
      dueAt: new Date("2030-08-24T12:00").toISOString(),
      status: "IN_PROGRESS",
      updatedAt: "2026-08-23T02:00:00.000Z",
    });
    const mounted = await mountTasks(principal, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    await flushReact();

    const blockagePanel = openedCard.querySelector('section[aria-label="Blocaj curent"]');
    if (!(blockagePanel instanceof HTMLElement)) throw new Error("Blockage panel is missing.");
    expect(blockagePanel.textContent).toContain("Blocaj");
    expect(blockagePanel.textContent).toContain("Motivul blocajului:");
    expect(blockagePanel.textContent).toContain(blockedTask.blockReason);
    expect(blockagePanel.textContent).toContain("Fotografie pentru justificarea blocajului");
    expect(blockagePanel.textContent).toContain("Fă fotografie");
    expect(blockagePanel.textContent).toContain("Alege din galerie");
    expect(blockagePanel.querySelector('input[aria-label="Fă fotografie"]')).toBeInstanceOf(
      HTMLInputElement,
    );
    expect(
      blockagePanel.querySelector('input[aria-label="Alege fotografii din galerie"]'),
    ).toBeInstanceOf(HTMLInputElement);

    const photosToggle = photoButton(openedCard);
    const taskStatus = openedCard.querySelector(".task-status");
    if (!(taskStatus instanceof HTMLElement)) throw new Error("Task status is missing.");
    expect(taskStatus.textContent).toBe("Blocat");
    expect(
      taskStatus.compareDocumentPosition(blockagePanel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      blockagePanel.compareDocumentPosition(photosToggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      blockagePanel.compareDocumentPosition(exactButton(openedCard, "Reia lucrul")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await dispatchClick(photosToggle);
    await flushReact();
    const generalPhotos = openedCard.querySelector(".attachment-panel-content");
    if (!(generalPhotos instanceof HTMLElement)) throw new Error("General Photos are missing.");
    expect(
      blockagePanel.compareDocumentPosition(generalPhotos) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(openedCard.querySelectorAll(".task-blockage-current")).toHaveLength(1);

    await dispatchClick(photoButton(openedCard));
    await flushReact();
    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();
    expect(openedCard.querySelector('section[aria-label="Blocaj curent"]')).toBeInstanceOf(
      HTMLElement,
    );

    await dispatchClick(exactButton(openedCard, "Reia lucrul"));
    await flushReact();
    expect(openedCard.textContent).toContain("Stabilește noul termen estimat de finalizare.");
    const resumeForm = openedCard.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    const dateInput = resumeForm.querySelector('input[type="date"]');
    const selects = resumeForm.querySelectorAll("select");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Resume date input is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Resume time inputs are missing.");
    }
    const confirm = exactButton(resumeForm, "Confirmă reluarea");
    expect(confirm.disabled).toBe(true);
    await changeValue(dateInput, "2030-08-24");
    await changeValue(selects[0], "12");
    expect(selects[1].value).toBe("00");
    expect(selects[1].required).toBe(false);
    expect(confirm.disabled).toBe(false);
    await dispatchClick(confirm);
    await flushReact();
    const expectedDueAt = new Date("2030-08-24T12:00").toISOString();
    expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, {
      action: "RESUME",
      dueAt: expectedDueAt,
    });
    expect(taskCard(mounted.container).classList.contains("task-card-in-progress")).toBe(true);
    expect(taskCard(mounted.container).textContent).toContain(
      new Date(expectedDueAt).toLocaleString("ro-RO"),
    );
    expect(taskCard(mounted.container).textContent).not.toContain("Termen depășit");
  });

  it("resets a completed RESUME form to a fresh minute 00", async () => {
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa de schimb.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      status: "BLOCKED",
    };
    apiMocks.transitionTask.mockResolvedValue({
      ...blockedTask,
      updatedAt: "2026-08-23T02:00:00.000Z",
    });
    const mounted = await mountTasks(principal, [blockedTask]);
    let openedCard = await openMountedTask(mounted);
    await dispatchClick(exactButton(openedCard, "Reia lucrul"));
    let form = openedCard.querySelector(".task-action-section .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    let date = form.querySelector('input[type="date"]');
    let selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Resume date input is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Resume time inputs are missing.");
    }
    expect(selects[1].value).toBe("00");
    await changeValue(date, "2030-09-03");
    await changeValue(selects[0], "18");
    await dispatchClick(exactButton(form, "Confirmă reluarea"));
    await flushReact();

    openedCard = taskCard(mounted.container);
    expect(openedCard.querySelector(".task-action-section .task-blockage-form")).toBeNull();
    await dispatchClick(exactButton(openedCard, "Reia lucrul"));
    form = openedCard.querySelector(".task-action-section .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Reset resume form is missing.");
    date = form.querySelector('input[type="date"]');
    selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Reset resume date is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Reset resume time inputs are missing.");
    }
    expect(date.value).toBe("");
    expect(selects[0].value).toBe("");
    expect(selects[1].value).toBe("00");
  });

  it("lets an authorized manager reschedule a blocked review with exact CAS fields", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa de schimb.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      blockedReviewAt: new Date("2030-08-24T12:17").toISOString(),
      status: "BLOCKED",
    };
    const updatedTask: TaskDto = {
      ...blockedTask,
      blockedReviewAt: new Date("2031-09-25T13:47").toISOString(),
      updatedAt: "2026-08-23T02:00:00.000Z",
    };
    apiMocks.scheduleTaskBlockageReview.mockResolvedValue(updatedTask);
    const mounted = await mountTasks(manager, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    expect(openedCard.textContent).toContain("Termen de execuție");
    expect(openedCard.textContent).toContain("Revizuire blocaj");

    await dispatchClick(exactButton(openedCard, "Menține blocat"));
    await flushReact();
    const form = openedCard.querySelector(".blockage-review-actions .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Blockage review form is missing.");
    const dateInput = form.querySelector('input[type="date"]');
    const selects = form.querySelectorAll("select");
    const note = form.querySelector("textarea");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Review date is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Review time is missing.");
    }
    if (!(note instanceof HTMLTextAreaElement)) throw new Error("Review note is missing.");
    expect(dateInput.value).toBe("2030-08-24");
    expect(selects[0].value).toBe("12");
    expect(selects[1].value).toBe("17");
    await changeValue(dateInput, "2031-09-25");
    await changeValue(selects[0], "13");
    await changeValue(selects[1], "47");
    const noteSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    noteSetter?.call(note, "Reverificare după livrare.");
    await dispatchEventInAct(note, new Event("change", { bubbles: true }));
    await dispatchClick(exactButton(form, "Programează reverificarea"));
    await flushReact();

    expect(apiMocks.scheduleTaskBlockageReview).toHaveBeenCalledWith("test-token", taskId, {
      expectedBlockedAt: blockedTask.blockedAt,
      expectedBlockedReviewAt: blockedTask.blockedReviewAt,
      expectedTaskUpdatedAt: blockedTask.updatedAt,
      note: "Reverificare după livrare.",
      reviewAt: new Date("2031-09-25T13:47").toISOString(),
    });
    expect(taskCard(mounted.container).textContent).toContain(
      new Date(updatedTask.blockedReviewAt ?? "").toLocaleString("ro-RO"),
    );
  });

  it("defaults a new blockage review to minute 00 without minute interaction", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      blockedReviewAt: null,
      status: "BLOCKED",
    };
    const reviewAt = new Date("2030-09-03T18:00").toISOString();
    apiMocks.scheduleTaskBlockageReview.mockResolvedValue({ ...blockedTask, blockedReviewAt: reviewAt });
    const mounted = await mountTasks(manager, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    await dispatchClick(exactButton(openedCard, "Menține blocat"));
    await flushReact();
    const form = openedCard.querySelector(".blockage-review-actions .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Blockage review form is missing.");
    const date = form.querySelector('input[type="date"]');
    const selects = form.querySelectorAll("select");
    if (!(date instanceof HTMLInputElement)) throw new Error("Review date is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Review time is missing.");
    }
    expect(selects[1].value).toBe("00");
    expect(selects[1].required).toBe(false);
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await changeValue(date, "2020-09-03");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await changeValue(selects[0], "18");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await changeValue(date, "2030-09-03");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(false);
    await dispatchClick(exactButton(form, "Programează reverificarea"));
    await flushReact();

    expect(apiMocks.scheduleTaskBlockageReview).toHaveBeenCalledWith("test-token", taskId, {
      expectedBlockedAt: blockedTask.blockedAt,
      expectedBlockedReviewAt: null,
      expectedTaskUpdatedAt: blockedTask.updatedAt,
      note: undefined,
      reviewAt,
    });
  });

  it.each([
    [null, "Necesită revizuire"],
    [new Date(Date.now() - 1_000).toISOString(), "Necesită reevaluare"],
  ] as const)("shows the current blocked review state %s", async (reviewAt, label) => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      blockedReviewAt: reviewAt,
      status: "BLOCKED",
    };
    const mounted = await mountTasks(manager, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    expect(openedCard.textContent).toContain(label);
    expect(exactButton(openedCard, "Menține blocat")).toBeInstanceOf(HTMLButtonElement);
  });

  it("shows a 409 stale-state message and refetches the selected task", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept piesa.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      blockedReviewAt: new Date("2030-08-24T12:17").toISOString(),
      status: "BLOCKED",
    };
    apiMocks.scheduleTaskBlockageReview.mockRejectedValue(
      new ApiError("stale blockage review", 409, "blockage_review_conflict"),
    );
    const mounted = await mountTasks(manager, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    await dispatchClick(exactButton(openedCard, "Menține blocat"));
    await flushReact();
    const form = openedCard.querySelector(".blockage-review-actions .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Blockage review form is missing.");
    await dispatchClick(exactButton(form, "Programează reverificarea"));
    await flushReact();
    await flushReact();
    expect(openedCard.textContent).toContain(
      "Blocajul s-a schimbat între timp. Datele au fost reîncărcate.",
    );
    expect(apiMocks.listTasks).toHaveBeenCalledTimes(2);
  });

  it("hides keep-blocked controls for a rolling-deployment legacy TaskDto", async () => {
    const manager: AuthPrincipal = {
      displayName: "Synthetic Executive",
      locationIds: [locationId],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    };
    const legacyTask = {
      ...task,
      blockReason: "Legacy blockage",
      blockedAt: "2026-08-23T01:00:00.000Z",
      status: "BLOCKED",
    } as Record<string, unknown>;
    delete legacyTask.blockedReviewAt;
    const mounted = await mountTasks(manager, [legacyTask as unknown as TaskDto]);
    const openedCard = await openMountedTask(mounted);
    expect(
      Array.from(openedCard.querySelectorAll("button"), (button) => button.textContent?.trim()),
    ).not.toContain("Menține blocat");
  });

  it("rejects a past resume deadline in the UI and guards Confirm from duplicate submission", async () => {
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Aștept o piesă.",
      blockedAt: "2026-08-23T01:00:00.000Z",
      dueAt: "2020-08-23T00:00:00.000Z",
      status: "BLOCKED",
    };
    let resolveTransition: ((value: TaskDto) => void) | undefined;
    apiMocks.transitionTask.mockImplementation(
      () =>
        new Promise<TaskDto>((resolve) => {
          resolveTransition = resolve;
        }),
    );
    const mounted = await mountTasks(principal, [blockedTask]);
    const openedCard = await openMountedTask(mounted);
    await dispatchClick(exactButton(openedCard, "Reia lucrul"));
    await flushReact();
    const resumeForm = openedCard.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    const dateInput = resumeForm.querySelector('input[type="date"]');
    const selects = resumeForm.querySelectorAll("select");
    if (!(dateInput instanceof HTMLInputElement)) throw new Error("Resume date input is missing.");
    if (!(selects[0] instanceof HTMLSelectElement) || !(selects[1] instanceof HTMLSelectElement)) {
      throw new Error("Resume time inputs are missing.");
    }
    await changeValue(dateInput, "2020-08-24");
    await changeValue(selects[0], "12");
    expect(selects[1].value).toBe("00");
    const confirm = exactButton(resumeForm, "Confirmă reluarea");
    expect(confirm.disabled).toBe(true);
    expect(resumeForm.textContent).toContain("Noul termen trebuie să fie în viitor.");
    expect(apiMocks.transitionTask).not.toHaveBeenCalled();

    await changeValue(dateInput, "2030-08-24");
    await dispatchClick(confirm);
    await dispatchClick(confirm);
    expect(apiMocks.transitionTask).toHaveBeenCalledTimes(1);
    expect(confirm.disabled).toBe(true);
    resolveTransition?.({
      ...blockedTask,
      dueAt: new Date("2030-08-24T12:00").toISOString(),
      status: "IN_PROGRESS",
      updatedAt: "2026-08-23T02:00:00.000Z",
    });
    await flushReact();
  });

  it("keeps the overdue blockage action visible independently from Photos", async () => {
    const overdueTask: TaskDto = {
      ...task,
      dueAt: "2020-08-23T00:00:00.000Z",
      status: "IN_PROGRESS",
    };
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    const mounted = await mountTasks(principal, [overdueTask]);
    const openedCard = await openMountedTask(mounted);

    expect(openedCard.textContent).toContain("Termen depășit");
    expect(exactButton(openedCard, "Raportează un blocaj")).toBeInstanceOf(HTMLButtonElement);
    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();

    await dispatchClick(photoButton(openedCard));
    await flushReact();
    expect(exactButton(openedCard, "Raportează un blocaj")).toBeInstanceOf(HTMLButtonElement);

    await dispatchClick(photoButton(openedCard));
    await flushReact();
    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();
    expect(exactButton(openedCard, "Raportează un blocaj")).toBeInstanceOf(HTMLButtonElement);
  });

  it("keeps the same task open and updates its state after Începe lucrul", async () => {
    const acknowledgedTask: TaskDto = {
      ...task,
      status: "ACKNOWLEDGED",
    };
    const inProgressTask: TaskDto = {
      ...acknowledgedTask,
      startedAt: "2026-08-23T01:00:00.000Z",
      status: "IN_PROGRESS",
      updatedAt: "2026-08-23T01:00:00.000Z",
    };
    apiMocks.transitionTask.mockResolvedValue(inProgressTask);
    const mounted = await mountTasks(principal, [acknowledgedTask]);
    const openedCard = await openMountedTask(mounted);

    expect(openedCard.classList.contains("focused-task")).toBe(true);
    expect(exactButton(openedCard, "Începe lucrul")).toBeInstanceOf(HTMLButtonElement);
    await dispatchClick(exactButton(openedCard, "Începe lucrul"));
    await flushReact();

    expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, {
      action: "START",
    });
    const updatedCard = taskCard(mounted.container);
    expect(updatedCard.classList.contains("focused-task")).toBe(true);
    expect(updatedCard.textContent).toContain("În lucru");
    expect(updatedCard.textContent).not.toContain("Începe lucrul");
    expect(photoButton(updatedCard)).toBeInstanceOf(HTMLButtonElement);
    expect(updatedCard.textContent).toContain(task.description);
  });

  it("keeps direct completion stable while Fotografii opens and closes", async () => {
    apiMocks.listTaskAttachments.mockResolvedValue([
      availableAttachment("PROGRESS", "f019ac4d-9de6-4af1-942d-f651c4aa2108"),
      availableAttachment("RESOLUTION", "b7a88bcb-8296-4a79-85ef-6152f68f5379"),
    ]);
    const mounted = await mountTasks();

    expect(mounted.container.textContent).toContain(task.title);
    expect(apiMocks.listTaskAttachments).not.toHaveBeenCalled();
    const openedCard = await openMountedTask(mounted);
    const blockageAction = exactButton(openedCard, "Raportează un blocaj");
    const resolutionForm = openedCard.querySelector(".resolution-section");
    if (!(resolutionForm instanceof HTMLElement)) throw new Error("Resolution form is missing.");
    const resolutionNotes = resolutionTextarea(openedCard);
    const resolveButton = exactButton(openedCard, "Marchează rezolvat");
    const photosToggle = photoButton(openedCard);

    expect(openedCard.textContent).toContain("Finalizează lucrarea");
    expect(openedCard.querySelectorAll(".resolution-section")).toHaveLength(1);
    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();
    expect(apiMocks.listTaskAttachments).not.toHaveBeenCalled();
    expect(
      blockageAction.compareDocumentPosition(resolutionForm) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      resolutionForm.compareDocumentPosition(photosToggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const note = "Am înlocuit piesa și am verificat funcționarea.";
    await changeValue(resolutionNotes, note);
    expect(resolveButton.disabled).toBe(false);

    await dispatchClick(photosToggle);
    await flushReact();

    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
    const progressSection = openedCard.querySelector(
      'section[aria-label="Adaugă fotografie progres"]',
    );
    const resolutionSection = openedCard.querySelector(
      'section[aria-label="Adaugă fotografie rezolvare"]',
    );
    expect(progressSection?.querySelectorAll('ul[aria-label="Progres"] li')).toHaveLength(1);
    expect(
      resolutionSection?.querySelectorAll('ul[aria-label="Dovezi de rezolvare"] li'),
    ).toHaveLength(1);
    expect(openedCard.querySelector(".resolution-section")).toBe(resolutionForm);
    expect(resolutionTextarea(openedCard)).toBe(resolutionNotes);
    expect(resolutionNotes.value).toBe(note);
    expect(openedCard.querySelectorAll(".resolution-section")).toHaveLength(1);
    expect(
      resolutionSection && resolutionNotes
        ? resolutionNotes.compareDocumentPosition(resolutionSection) &
            Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();
    expect(openedCard.querySelectorAll('input[type="file"]')).toHaveLength(4);
    expect(apiMocks.listTaskSourceReportAttachments).toHaveBeenCalledTimes(1);

    await dispatchClick(photoButton(openedCard));
    await flushReact();

    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();
    expect(openedCard.querySelector('section[aria-label="Adaugă fotografie progres"]')).toBeNull();
    expect(
      openedCard.querySelector('section[aria-label="Adaugă fotografie rezolvare"]'),
    ).toBeNull();
    expect(openedCard.querySelector(".resolution-section")).toBe(resolutionForm);
    expect(openedCard.querySelectorAll(".resolution-section")).toHaveLength(1);
    expect(resolutionTextarea(openedCard)).toBe(resolutionNotes);
    expect(resolutionNotes.value).toBe(note);
    expect(exactButton(openedCard, "Marchează rezolvat")).toBe(resolveButton);
  });

  it("resolves an IN_PROGRESS task without opening Fotografii", async () => {
    const note = "Am remediat cauza și am testat instalația.";
    apiMocks.transitionTask.mockResolvedValue({
      ...task,
      resolutionNotes: note,
      resolvedAt: "2026-08-23T02:00:00.000Z",
      status: "RESOLVED",
      updatedAt: "2026-08-23T02:00:00.000Z",
    });
    const mounted = await mountTasks();
    const openedCard = await openMountedTask(mounted);

    expect(openedCard.querySelector(".attachment-panel-content")).toBeNull();
    expect(apiMocks.listTaskAttachments).not.toHaveBeenCalled();
    await changeValue(resolutionTextarea(openedCard), note);
    await dispatchClick(exactButton(openedCard, "Marchează rezolvat"));
    await flushReact();

    expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, {
      action: "RESOLVE",
      note,
    });
    expect(apiMocks.listTaskAttachments).not.toHaveBeenCalled();
    expect(taskCard(mounted.container).textContent).toContain(`Rezolvare raportată: ${note}`);
    expect(taskCard(mounted.container).querySelector(".resolution-section")).toBeNull();
  });

  it.each([
    [
      "manager",
      {
        ...principal,
        roles: ["EXECUTIVE_MANAGER"] as AuthPrincipal["roles"],
        userId: crypto.randomUUID(),
      },
      task,
      false,
    ],
    ["former assignee", { ...principal, userId: crypto.randomUUID() }, task, false],
    ["cross-location", { ...principal, locationIds: [] }, task, true],
  ])(
    "keeps %s task access view-only",
    async (_label, currentPrincipal, currentTask, canReportBlockage) => {
      apiMocks.listTaskAttachments.mockResolvedValue([]);
      const mounted = await mountTasks(currentPrincipal, [currentTask]);
      await openMountedTask(mounted);
      const canResolve = currentPrincipal.userId === currentTask.assigneeId;
      expect(mounted.container.textContent?.includes("Raportează un blocaj")).toBe(
        canReportBlockage,
      );
      expect(mounted.container.textContent?.includes("Finalizează lucrarea")).toBe(canResolve);
      expect(mounted.container.querySelectorAll(".resolution-section")).toHaveLength(
        canResolve ? 1 : 0,
      );
      await dispatchClick(photoButton(mounted.container));
      await flushReact();

      expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
      expect(apiMocks.listTaskSourceReportAttachments).not.toHaveBeenCalled();
      expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
      expect(mounted.container.textContent).not.toContain("Fotografie progres");
      expect(mounted.container.textContent).not.toContain("Fotografie rezolvare");
    },
  );

  it.each([
    ["ASSIGNED", false, false, false],
    ["ACKNOWLEDGED", false, false, false],
    ["IN_PROGRESS", true, true, false],
    ["BLOCKED", true, false, true],
    ["RESOLVED", false, true, false],
    ["ADMIN_CLOSED", false, false, false],
  ] as const)(
    "applies mounted task upload policies for %s",
    async (status, progress, resolution, blockage) => {
      apiMocks.listTaskAttachments.mockResolvedValue([]);
      const blockedAt = "2026-08-23T01:00:00.000Z";
      if (blockage) {
        apiMocks.listTaskBlockageHistory.mockResolvedValue([
          {
            attachments: [],
            blockedAt,
            id: "a4ae51a8-4ab6-4bfc-a4ba-1f7f3e54a101",
            reason: "Synthetic blockage",
          },
        ]);
      }
      const mounted = await mountTasks(principal, [
        {
          ...task,
          blockReason: blockage ? "Synthetic blockage" : undefined,
          blockedAt: blockage ? blockedAt : undefined,
          status,
        },
      ]);
      await openMountedTask(mounted);
      expect(mounted.container.querySelectorAll(".resolution-section")).toHaveLength(
        status === "IN_PROGRESS" ? 1 : 0,
      );
      expect(mounted.container.textContent.includes("Finalizează lucrarea")).toBe(
        status === "IN_PROGRESS",
      );
      await dispatchClick(photoButton(mounted.container));
      await flushReact();

      expect(mounted.container.textContent.includes("Fotografie progres")).toBe(progress);
      expect(mounted.container.textContent.includes("Fotografie rezolvare")).toBe(resolution);
      expect(
        mounted.container.textContent.includes("Fotografie pentru justificarea blocajului"),
      ).toBe(blockage);
      expect(mounted.container.textContent?.includes("Raportează un blocaj")).toBe(
        status === "ACKNOWLEDGED" || status === "IN_PROGRESS",
      );
      await mounted.unmount();
      mountedRoots.splice(mountedRoots.indexOf(mounted), 1);
    },
  );

  it("keeps RESOLUTION evidence contextual after manager close without upload controls", async () => {
    apiMocks.listTaskAttachments.mockResolvedValue([
      availableAttachment("RESOLUTION", "b7a88bcb-8296-4a79-85ef-6152f68f5379"),
    ]);
    const mounted = await mountTasks(principal, [
      { ...task, managerDecision: "CLOSED", status: "RESOLVED" },
    ]);
    await openMountedTask(mounted);
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    const resolutionSection = mounted.container.querySelector(
      'section[aria-label="Adaugă fotografie rezolvare"]',
    );
    expect(resolutionSection).toBeInstanceOf(HTMLElement);
    expect(
      resolutionSection?.querySelectorAll('ul[aria-label="Dovezi de rezolvare"] li'),
    ).toHaveLength(1);
    expect(resolutionSection?.querySelector('input[type="file"]')).toBeNull();
  });

  it("keeps task actions mounted after the exact attachment-disabled failure", async () => {
    apiMocks.listTaskAttachments.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    const mounted = await mountTasks();
    await openMountedTask(mounted);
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

  it("keeps a successful BLOCK independent when optional blockage photo initiation fails", async () => {
    const blockedTask: TaskDto = {
      ...task,
      blockReason: "Synthetic blockage",
      blockedAt: "2026-08-23T01:00:00.000Z",
      status: "BLOCKED",
    };
    apiMocks.transitionTask.mockResolvedValue(blockedTask);
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.initiateTaskAttachment.mockRejectedValue(new TypeError("synthetic network failure"));
    const mounted = await mountTasks();
    await openMountedTask(mounted);
    const addBlockageButton = Array.from(mounted.container.querySelectorAll("button")).find(
      (candidate) => candidate.textContent?.trim() === "Raportează un blocaj",
    );
    if (!(addBlockageButton instanceof HTMLButtonElement)) {
      throw new Error("Add blockage action is missing.");
    }
    await dispatchClick(addBlockageButton);
    await flushReact();
    const textarea = Array.from(mounted.container.querySelectorAll("textarea")).find((candidate) =>
      candidate.previousSibling?.textContent?.includes("Motivul blocajului"),
    );
    if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("Block reason is missing.");
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(textarea, "Synthetic blockage");
    await dispatchEventInAct(textarea, new Event("input", { bubbles: true }));
    const blockButton = Array.from(mounted.container.querySelectorAll("button")).find(
      (candidate) => candidate.textContent?.trim() === "Raportează blocaj",
    );
    if (!(blockButton instanceof HTMLButtonElement)) throw new Error("Block action is missing.");
    expect(blockButton.disabled).toBe(false);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([
      {
        attachments: [],
        blockedAt: blockedTask.blockedAt,
        id: "a4ae51a8-4ab6-4bfc-a4ba-1f7f3e54a102",
        reason: blockedTask.blockReason,
      },
    ]);
    await dispatchClick(blockButton);
    await flushReact();

    expect(apiMocks.transitionTask).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Reia lucrul");
    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    const blockageSection = mounted.container.querySelector(
      'section[aria-label="Adaugă fotografie pentru justificarea blocajului"]',
    );
    const input = blockageSection?.querySelector(
      'input[aria-label="Alege fotografii din galerie"]',
    );
    if (!(input instanceof HTMLInputElement)) throw new Error("Blockage picker is missing.");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["x"], "blockage.jpg", { type: "image/jpeg" })],
    });
    await dispatchEventInAct(input, new Event("change", { bubbles: true }));
    await flushReact();

    expect(apiMocks.initiateTaskAttachment).toHaveBeenCalledTimes(1);
    expect(apiMocks.transitionTask).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Reia lucrul");
    expect(mounted.container.textContent).toContain(
      "Taskul a fost blocat, dar fotografia nu a fost încărcată.",
    );
  });
});
