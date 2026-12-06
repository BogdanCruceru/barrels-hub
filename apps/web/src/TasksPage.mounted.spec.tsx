// @vitest-environment jsdom

import type {
  AttachmentDto,
  AttentionOverviewDto,
  AuthPrincipal,
  TaskDto,
  TaskFilterCatalogDto,
  TaskResumePlanDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { taskStatuses } from "@barrels/contracts";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { resetAttachmentFeatureAvailabilityForTests } from "./attachments/attachment-feature-state";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { TasksPage } from "./TasksPage";
import {
  advanceTimers,
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  runInAct,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  getAttentionOverview: vi.fn<() => Promise<AttentionOverviewDto>>(),
  getTaskFollowUpOptions: vi.fn(),
  getTaskConversation: vi.fn(),
  getTaskFilterOptions: vi.fn(),
  listTaskApprovals: vi.fn(),
  getTaskApprovalOptions: vi.fn(),
  adminCloseTask: vi.fn(),
  clarifyBlockedTask: vi.fn(),
  decideTaskResumePlan: vi.fn(),
  getAttachmentDownload: vi.fn(),
  getTaskResponsibleDivisionOptions: vi.fn(),
  getTaskResumePlan: vi.fn(),
  getTaskSourceReportAttachmentDownload: vi.fn(),
  getMe: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
  listTaskAttachments: vi.fn(),
  listTaskBlockageHistory: vi.fn(),
  listTaskOperationalHistory: vi.fn(),
  listTaskJustifications: vi.fn(),
  listTaskSourceReportAttachments: vi.fn(),
  listTasks: vi.fn(),
  reassignTask: vi.fn(),
  reconcileTaskReassignment: vi.fn(),
  scheduleTaskBlockageReview: vi.fn(),
  setTaskResponsibleDivision: vi.fn(),
  transitionTask: vi.fn(),
  verifyTaskResolution: vi.fn(),
}));

vi.mock("./reassignment-recovery-store", () => import("./reassignment-recovery-store.test-fixture"));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getAttentionOverview: apiMocks.getAttentionOverview,
  checkReleaseCompatibility: async () => true,
  getReleaseCompatibility: () => "ready",
  supportsTaskTimeline: () => false,
  subscribeReleaseCompatibility: () => () => {},
  getTaskFollowUpOptions: apiMocks.getTaskFollowUpOptions,
  getTaskConversation: apiMocks.getTaskConversation,
  getTaskFilterOptions: apiMocks.getTaskFilterOptions,
  listTaskApprovals: apiMocks.listTaskApprovals,
  getTaskApprovalOptions: apiMocks.getTaskApprovalOptions,
  adminCloseTask: apiMocks.adminCloseTask,
  clarifyBlockedTask: apiMocks.clarifyBlockedTask,
  decideTaskResumePlan: apiMocks.decideTaskResumePlan,
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  getTaskResponsibleDivisionOptions: apiMocks.getTaskResponsibleDivisionOptions,
  getTaskResumePlan: apiMocks.getTaskResumePlan,
  getTaskSourceReportAttachmentDownload: apiMocks.getTaskSourceReportAttachmentDownload,
  getMe: apiMocks.getMe,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listTaskAttachments: apiMocks.listTaskAttachments,
  listTaskBlockageHistory: apiMocks.listTaskBlockageHistory,
  listTaskOperationalHistory: apiMocks.listTaskOperationalHistory,
  listTaskJustifications: apiMocks.listTaskJustifications,
  listTaskSourceReportAttachments: apiMocks.listTaskSourceReportAttachments,
  listTasks: apiMocks.listTasks,
  reassignTask: apiMocks.reassignTask,
  reconcileTaskReassignment: apiMocks.reconcileTaskReassignment,
  scheduleTaskBlockageReview: apiMocks.scheduleTaskBlockageReview,
  setTaskResponsibleDivision: apiMocks.setTaskResponsibleDivision,
  transitionTask: apiMocks.transitionTask,
  verifyTaskResolution: apiMocks.verifyTaskResolution,
}));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const technicalId = "20000000-0000-4000-8000-000000000003";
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
  locationCode: "BP",
  locationName: "Barrels Pub",
  responsibleDivisionId: technicalId,
  responsibleDivisionCode: "TECHNICAL",
  responsibleDivisionName: "Întreținere / Tehnic",
  seenAt: "2026-08-23T00:00:00.000Z",
  sourceRequestCode: "BR-TEST-001",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  startedAt: "2026-08-23T00:00:00.000Z",
  acknowledgedAt: "2026-08-23T00:00:00.000Z",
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
function deadlineInput(form: ParentNode, labelText: string): HTMLInputElement {
  const label = Array.from(form.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(labelText),
  );
  const input = label?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) throw new Error(`${labelText} input is missing.`);
  return input;
}
function deadlinePopup(): HTMLElement {
  const popup = document.querySelector(".ant-picker-dropdown");
  if (!(popup instanceof HTMLElement)) throw new Error("Deadline picker popup is missing.");
  return popup;
}
async function chooseDeadline(
  form: ParentNode,
  labelText: string,
  date: string,
  hour: string,
  minute: string,
): Promise<void> {
  await dispatchClick(deadlineInput(form, labelText));
  await flushReact();
  await chooseOpenDeadline(date, hour, minute);
}
async function chooseOpenDeadline(date: string, hour: string, minute: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const cell = deadlinePopup().querySelector(`td[title="${date}"]`);
    if (cell instanceof HTMLTableCellElement) {
      await dispatchClick(cell);
      break;
    }
    const next = deadlinePopup().querySelector(".ant-picker-header-next-btn");
    if (!(next instanceof HTMLElement)) throw new Error(`Date cell ${date} is missing.`);
    await dispatchClick(next);
    await flushReact();
  }
  const columns = deadlinePopup().querySelectorAll(".ant-picker-time-panel-column");
  for (const [index, value] of [[0, hour], [1, minute]] as const) {
    const cell = Array.from(columns.item(index)?.querySelectorAll("li") ?? []).find(
      (candidate) => candidate.textContent?.trim() === value,
    );
    if (!(cell instanceof HTMLLIElement)) throw new Error(`Time cell ${value} is missing.`);
    await dispatchClick(cell);
  }
  const ok = deadlinePopup().querySelector(".ant-picker-ok button");
  if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation button is missing.");
  await dispatchClick(ok);
  await flushReact();
}
async function chooseDeadlineDate(form: ParentNode, labelText: string, date: string): Promise<void> {
  await dispatchClick(deadlineInput(form, labelText));
  await flushReact();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const cell = deadlinePopup().querySelector(`td[title="${date}"]`);
    if (cell instanceof HTMLTableCellElement) {
      await dispatchClick(cell);
      break;
    }
    const next = deadlinePopup().querySelector(".ant-picker-header-next-btn");
    if (!(next instanceof HTMLElement)) throw new Error(`Date cell ${date} is missing.`);
    await dispatchClick(next);
    await flushReact();
  }
  const ok = deadlinePopup().querySelector(".ant-picker-ok button");
  if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation button is missing.");
  await dispatchClick(ok);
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

function FilterNavigationProbe() {
  const location = useLocation(), navigate = useNavigate(), navigationType = useNavigationType();
  return <div>
    <output data-testid="filter-url">{location.search}</output>
    <output data-testid="navigation-type">{navigationType}</output>
    <button onClick={() => navigate(-1)}>Test Back</button>
    <button onClick={() => navigate(1)}>Test Forward</button>
  </div>;
}

describe("TasksPage mounted attachment integration", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    vi.stubGlobal("ResizeObserver", class {
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        addEventListener: vi.fn(), addListener: vi.fn(), matches: false, media: "",
        removeEventListener: vi.fn(), removeListener: vi.fn(),
      })),
      writable: true,
    });
    localStorage.clear();
    sessionStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.reconcileTaskReassignment.mockImplementation((_token, _taskId, input) => Promise.resolve({operationId:input.operationId,state:"ABORTED"}));
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] });
    apiMocks.getTaskConversation.mockRejectedValue(new ApiError("Conversation unavailable", 404));
    apiMocks.getTaskFilterOptions.mockResolvedValue({ locations: [], divisions: [] });
    apiMocks.listTaskApprovals.mockResolvedValue([]);
    apiMocks.getAttentionOverview.mockResolvedValue({
      tasks: [], taskActions: [], entries: [], actionCount: 0, unreadInformationCount: 0,
    });
    apiMocks.getTaskApprovalOptions.mockResolvedValue([]);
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
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([]);
    apiMocks.adminCloseTask.mockResolvedValue({ ...task, status: "ADMIN_CLOSED" });
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.listTasks.mockResolvedValue([task]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([]);
    apiMocks.listTaskOperationalHistory.mockResolvedValue([]);
    apiMocks.listTaskJustifications.mockResolvedValue({ assignmentCycleId: null, canCreate: false, requests: [] });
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
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountTasks(
    currentPrincipal: AuthPrincipal = principal,
    currentTasks: TaskDto[] = [task],
    initialEntry = "/tasks",
    filterNavigation = false,
  ): Promise<MountedReact> {
    saveStoredAuthSession(localStorage, { principal: currentPrincipal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(currentPrincipal);
    apiMocks.listTasks.mockResolvedValue(currentTasks);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: filterNavigation ? ["/tasks?sort=oldest", initialEntry] : [initialEntry] },
        createElement(AuthProvider, null, createElement(TasksPage), filterNavigation ? createElement(FilterNavigationProbe) : null),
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

  async function returnToTaskList(mounted: MountedReact) {
    await dispatchClick(mounted.container.querySelector('button[aria-label="Înapoi"]')!);
    await flushReact();
    expect(mounted.container.querySelector(".focused-task")).toBeNull();
  }

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER"] as const)("shows the existing resolved review actions for %s without BLOCKED controls", async role => {
    const viewer: AuthPrincipal = { ...principal, roles: [role] };
    const resolved: TaskDto = { ...task, assigneeId: "another-executor", status: "RESOLVED", resolutionNotes: "Rezolvare originală" };
    apiMocks.getTaskConversation.mockResolvedValue({ messages: [], nextBefore: null, unreadCount: 0 });
    const mounted = await mountTasks(viewer, [resolved], `/tasks?taskId=${taskId}`);
    expect(exactButton(mounted.container, "Confirmă și închide").disabled).toBe(false);
    expect(exactButton(mounted.container, "Solicită corectare").disabled).toBe(false);
    const actions = mounted.container.querySelector(".resolution-correction-actions");
    expect([...actions!.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Confirmă și închide", "Solicită corectare"]);
    expect(mounted.container.querySelector(".verification-panel")?.textContent).not.toContain("Deschide conversația");
    expect(mounted.container.querySelector('section[aria-label="Conversație"] button[aria-haspopup="dialog"]')).not.toBeNull();
    expect(mounted.container.querySelector(".resolution-note strong")?.textContent).toBe(resolved.resolutionNotes);
    expect(mounted.container.querySelector(".verification-panel textarea")).toBeNull();
    expect(mounted.container.querySelector('[aria-label="Clarificare managerială"]')).toBeNull();
    expect(mounted.container.textContent).not.toContain("Trimite clarificarea");
  });

  it.each(taskStatuses)("displays the same title and description only once for %s", async status => {
    const item = { ...task, status, title: "Verifică presiunea", description: "  Verifică\n\tpresiunea  " };
    const mounted = await mountTasks(principal, [item], `/tasks?taskId=${item.id}`);
    expect(mounted.container.querySelector(".task-card h2")?.textContent).toBe(item.title);
    expect(mounted.container.querySelector(".task-detail-description")).toBeNull();
  });

  it.each(["Verifică Presiunea", "Verifica presiunea", "Verifică presiunea.", "Verifică presiunea\n" + "detalii ".repeat(80)])(
    "preserves the original text of a distinct task description", async description => {
      const item = { ...task, title: "Verifică presiunea", description };
      const mounted = await mountTasks(principal, [item], `/tasks?taskId=${item.id}`);
      expect(mounted.container.querySelector(".task-detail-description")?.textContent).toBe(description);
    },
  );

  it("returns from the conversation to the same Task on browser Back", async () => {
    // jsdom does not resolve the Ant textarea's CSS variables for autosizing.
    const computed = window.getComputedStyle.bind(window);
    const metrics = document.createElement("textarea").style;
    metrics.cssText = "box-sizing: border-box; padding: 4px; border: 1px solid; line-height: 20px";
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element instanceof HTMLTextAreaElement ? metrics : computed(element, pseudo));
    apiMocks.getTaskConversation.mockResolvedValue({ messages: [], nextBefore: null, unreadCount: 0 });
    const search = `?sort=oldest&taskId=${taskId}`;
    const mounted = await mountTasks(principal, [task], "/tasks" + search, true);
    await dispatchClick(mounted.container.querySelector(".task-conversation-preview")!);
    const address = mounted.container.querySelector('[data-testid="filter-url"]')!;
    expect(address.textContent).toContain("conversation=1");
    expect(document.querySelector(".task-conversation-modal [role], .task-conversation-modal textarea")).not.toBeNull();
    await dispatchClick(exactButton(mounted.container, "Test Back"));
    await flushReact();
    expect(address.textContent).toBe(search);
    expect(mounted.container.querySelector(".task-conversation-preview")).not.toBeNull();
    expect(apiMocks.getTaskConversation.mock.lastCall?.slice(0, 4)).toEqual(["test-token", taskId, false, undefined]);
  });

  it("shows deadline and assignee on closed cards without expanding secondary details", async () => {
    const mounted = await mountTasks();
    const card = mounted.container.querySelector('article.task-card')!;
    expect(card.querySelector('[aria-label="Rezumatul taskului"]')?.textContent).toContain(task.assigneeName);
    expect(card.querySelector('time')?.getAttribute('datetime')).toBe(task.dueAt);
    expect(card.textContent).not.toContain(task.description);
    expect(card.textContent).not.toContain(`Sursă: ${task.sourceRequestCode}`);
    expect(card.querySelector('.task-status')?.textContent).toBe('În lucru');
    await dispatchClick(exactButton(card,'Deschide taskul'));
    expect(card.textContent).toContain(task.description);
  });

  it("places takeover before photos and keeps complete operational history folded", async () => {
    apiMocks.listTaskOperationalHistory.mockResolvedValue([{
      action: "CONTINUE", actorName: "Manager", instructionText: "Instrucțiune sintetică",
      createdAt: task.updatedAt,
    }]);
    const own = {...task,status:'ASSIGNED' as const,acknowledgedAt:undefined,startedAt:undefined};
    const mounted = await mountTasks(principal,[own],`/tasks?taskId=${task.id}`);
    const ack = exactButton(mounted.container,'Confirmă preluarea');
    const photos = photoButton(mounted.container);
    expect(ack.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const history = [...mounted.container.querySelectorAll('details')].find(d=>d.querySelector('summary')?.textContent==='Istoric operațional')!;
    expect(history.open).toBe(false);
    expect(history.querySelector('[aria-label="Istoric operațional"]')).not.toBeNull();
    expect(apiMocks.listTaskOperationalHistory).toHaveBeenCalled();
  });

  it("confirms resolution from Task detail using the existing endpoint and updates the Task", async () => {
    const viewer: AuthPrincipal = { ...principal, roles: ["LOCATION_MANAGER"] };
    const resolved: TaskDto = { ...task, assigneeId: "another-executor", status: "RESOLVED" };
    const closed: TaskDto = { ...resolved, managerDecision: "CLOSED", updatedAt: "2026-10-03T11:00:00Z" };
    apiMocks.verifyTaskResolution.mockResolvedValue(closed);
    const mounted = await mountTasks(viewer, [resolved], `/tasks?taskId=${taskId}`);
    await dispatchClick(exactButton(mounted.container, "Confirmă și închide"));
    await flushReact();
    expect(apiMocks.verifyTaskResolution).toHaveBeenCalledWith("test-token", taskId, { action: "CONFIRM_CLOSE", reason: undefined });
    expect(mounted.container.textContent).toContain("Managerul a confirmat rezolvarea");
    expect(mounted.container.textContent).not.toContain("Solicită corectare");
  });

  it("sends correction from Task detail and reads durable correction history after refresh", async () => {
    const viewer: AuthPrincipal = { ...principal, roles: ["LOCATION_MANAGER"] };
    const resolved: TaskDto = { ...task, assigneeId: "another-executor", status: "RESOLVED", resolvedAt: task.updatedAt, resolutionNotes: "Rezolvare originală" };
    const corrected: TaskDto = { ...resolved, status: "IN_PROGRESS", managerDecision: "REOPENED", reopenReason: "Verifică etanșarea.", updatedAt: "2026-10-03T11:00:00Z" };
    apiMocks.getTaskConversation.mockResolvedValue({ messages: [{ id: "correction-message", authorId: viewer.userId,
      authorName: viewer.displayName, sentAt: "2026-08-23T00:05:00Z", text: corrected.reopenReason }], unreadCount: 0, nextBefore: null });
    apiMocks.verifyTaskResolution.mockImplementation(async () => {
      apiMocks.listTaskOperationalHistory.mockResolvedValue([{ action: "RESOLUTION_CORRECTION", actorName: viewer.displayName,
        instructionText: corrected.reopenReason, createdAt: corrected.updatedAt }]);
      return corrected;
    });
    const mounted = await mountTasks(viewer, [resolved], `/tasks?taskId=${taskId}`);
    const panel = mounted.container.querySelector(".verification-panel")!;
    expect(panel.querySelector("textarea")).toBeNull();
    await dispatchClick(exactButton(panel, "Solicită corectare"));
    await flushReact(); await flushReact();
    const dialog = document.querySelector(".task-correction-modal")!;
    expect(exactButton(dialog, "Confirmă redeschiderea").disabled).toBe(true);
    await runInAct(() => dialog.querySelector<HTMLInputElement>('input[type="radio"]')!.click());
    await flushReact();
    expect(dialog.querySelector(".task-correction-reason")?.textContent).toContain(corrected.reopenReason);
    await dispatchClick(exactButton(dialog, "Confirmă redeschiderea"));
    await flushReact();
    expect(apiMocks.verifyTaskResolution).toHaveBeenCalledWith("test-token", taskId, expect.objectContaining({ action: "REOPEN", reason: corrected.reopenReason,
      expectedTaskUpdatedAt: resolved.updatedAt, idempotencyKey: expect.any(String) }));
    expect(mounted.container.textContent).toContain("Corectare solicitată");
    expect(mounted.container.textContent).toContain(corrected.reopenReason);
    await mounted.unmount();
    const refreshed = await mountTasks(viewer, [corrected], `/tasks?taskId=${taskId}`);
    expect(refreshed.container.textContent).toContain("Corectare solicitată");
    expect(refreshed.container.textContent).toContain(corrected.reopenReason);
  });

  it.each([
    { ...principal, roles: ["STAFF"] },
    { ...principal, roles: ["ACCOUNTING"] },
    { ...principal, roles: ["EXECUTIVE_MANAGER"], locationIds: [] },
    { ...principal, roles: ["LOCATION_MANAGER"], locationIds: ["other-location"] },
  ] as AuthPrincipal[])("does not show resolved review without the existing role and Location access (%j)", async viewer => {
    const mounted = await mountTasks(viewer, [{ ...task, assigneeId: "another-executor", status: "RESOLVED" }], `/tasks?taskId=${taskId}`);
    expect(mounted.container.querySelector(".verification-panel")).toBeNull();
    expect(apiMocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER"] as const)("preserves self-review restrictions in Task detail for %s", async role => {
    const mounted = await mountTasks({ ...principal, roles: [role] }, [{ ...task, status: "RESOLVED" }], `/tasks?taskId=${taskId}`);
    expect(mounted.container.textContent).not.toContain("Solicită corectare");
    expect(mounted.container.textContent.includes("Confirmă și închide")).toBe(role === "EXECUTIVE_MANAGER");
    expect(apiMocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("shows correction history to a Location Manager without clarification-write controls after refresh", async () => {
    apiMocks.listTaskOperationalHistory.mockResolvedValue([{ action: "RESOLUTION_CORRECTION", actorName: "Manager",
      instructionText: "Verifică etanșarea.", createdAt: task.updatedAt }]);
    const viewer: AuthPrincipal = { ...principal, roles: ["LOCATION_MANAGER"] };
    const mounted = await mountTasks(viewer);
    await openMountedTask(mounted);
    await flushReact();
    expect(mounted.container.textContent).toContain("Corectare solicitată");
    expect(mounted.container.textContent).toContain("Verifică etanșarea.");
    expect(mounted.container.querySelector('[aria-label="Clarificare managerială"]')).toBeNull();
    await mounted.unmount();
    const refreshed = await mountTasks(viewer);
    await openMountedTask(refreshed);
    await flushReact();
    expect(refreshed.container.textContent).toContain("Verifică etanșarea.");
  });

  describe("local Task filters", () => {
    const second: TaskDto = { ...task, id: "second", code: "BT-SECOND", title: "Ușă blocată", locationId: "loc-b", locationName: "Nava",
      responsibleDivisionId: null, responsibleDivisionName: null, responsibleDivisionCode: "INTERNAL_SECRET",
      assigneeId: "other-user", assigneeName: "Ion", status: "BLOCKED", createdAt: "2026-08-24T00:00:00Z" };
    const third: TaskDto = { ...task, id: "third", code: "BT-THIRD", title: "Approved action", fulfillmentApprovalId: "approval",
      status: "ASSIGNED", acknowledgedAt: undefined, dueAt: undefined, createdAt: "2026-08-25T00:00:00Z" };
    const rows = [third, second, task];
    beforeEach(() => {
      const priorities: AttentionOverviewDto["tasks"] = [second, third, task].map((row, index) => ({
        task: row, priority: index === 0 ? 1 : index === 1 ? 2 : 4,
        reasons: [], actions: [], managerial: false, workloadReasons: [], justificationActions: [],
      }));
      apiMocks.getAttentionOverview.mockResolvedValue({
        tasks: priorities, taskActions: [], entries: [], actionCount: 0, unreadInformationCount: 0,
      });
    });
    const ids = (page: MountedReact) => [...page.container.querySelectorAll(".task-card")].map(card => card.id.replace("task-", ""));
    const field = (page: MountedReact, label: string) => [...page.container.querySelectorAll(".task-filters label")]
      .find(node => node.firstChild?.textContent === label)!.querySelector<HTMLInputElement | HTMLSelectElement>("input,select")!;
    async function check(page: MountedReact, group: string, label: string) {
      const section = [...page.container.querySelectorAll(".task-filter-panel fieldset")].find(node => node.querySelector("legend")?.textContent === group)!;
      const input = [...section.querySelectorAll("label")].find(node => node.textContent === label)!.querySelector("input")!;
      await dispatchClick(input);
    }
    const url = (page: MountedReact) => new URLSearchParams(page.container.querySelector('[data-testid="filter-url"]')!.textContent!);

    const catalog: TaskFilterCatalogDto = {
      locations: [{ id: "zero-location", name: "Synthetic corner" }],
      divisions: [{ id: "zero-team", name: "Synthetic service" }, { id: "zero-team-two", name: "Synthetic operations" }],
    };

    it("shows dynamic zero-Task options alongside historical values and removes only the requested helper texts", async () => {
      apiMocks.getTaskFilterOptions.mockResolvedValue(catalog);
      const page = await mountTasks(principal, rows);
      await dispatchClick(exactButton(page.container, "Filtre"));
      const panel = page.container.querySelector(".task-filter-panel")!;
      for (const label of ["Synthetic corner", "Synthetic service", "Synthetic operations", "Barrels Pub", "Nava", "Întreținere / Tehnic"]) expect(panel.textContent).toContain(label);
      expect(panel.textContent).not.toContain("INTERNAL_SECRET");
      expect(page.container.textContent).not.toContain("Un task poate fi în lucru sau blocat și să aștepte încă preluarea explicită.");
      expect(page.container.textContent).not.toContain("Zilele sunt calculate în fusul Europe/Bucharest. Următoarele 7 zile includ azi și următoarele șase zile.");
      await check(page, "Locație", "Nava");
      expect(ids(page)).toEqual(["second"]);
      await check(page, "Locație", "Nava");
      await check(page, "Divizie", "Întreținere / Tehnic");
      expect(ids(page)).toEqual(["third", task.id]);
      for (const label of ["Synthetic corner", "Synthetic service", "Synthetic operations"]) expect(panel.textContent).toContain(label);
      expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
      expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();
    });

    it.each([["Locație", "Synthetic corner", "loc", "zero-location"], ["Divizie", "Synthetic service", "div", "zero-team"]])(
      "selects a valid zero-Task %s without error or losing stable options", async (group, label, key, id) => {
        apiMocks.getTaskFilterOptions.mockResolvedValue(catalog);
        const page = await mountTasks(principal, rows, "/tasks", true);
        await dispatchClick(exactButton(page.container, "Filtre"));
        await check(page, group, label);
        expect(ids(page)).toEqual([]);
        expect(url(page).get(key)).toBe(id);
        expect(page.container.textContent).toContain("Nu există taskuri care corespund filtrelor selectate.");
        expect(page.container.querySelector('[role="alert"]')).toBeNull();
        expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Synthetic operations");
        await dispatchClick(exactButton(page.container, "Resetează filtrele"));
        expect(ids(page)).toEqual(["second", "third", task.id]);
      },
    );

    it("retains a zero-Task URL selection while the catalog loads and after it resolves", async () => {
      const pending = deferred<TaskFilterCatalogDto>();
      apiMocks.getTaskFilterOptions.mockReturnValue(pending.promise);
      const page = await mountTasks(principal, rows, "/tasks?loc=zero-location", true);
      expect(ids(page)).toEqual([]);
      pending.resolve(catalog); await flushReact();
      expect(ids(page)).toEqual([]);
      expect(url(page).get("loc")).toBe("zero-location");
      expect(page.container.querySelector('[aria-label="Elimină filtrul Synthetic corner"]')).not.toBeNull();
    });

    it("offers retry on catalog failure while preserving historical options and the selected URL", async () => {
      apiMocks.getTaskFilterOptions.mockRejectedValue(new Error("Synthetic catalog outage"));
      const page = await mountTasks(principal, rows, "/tasks?loc=zero-location", true);
      expect(ids(page)).toEqual([]);
      expect(page.container.querySelector('[role="alert"]')?.textContent).toContain("Opțiunile de filtrare nu au putut fi încărcate.");
      expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Nava");
      apiMocks.getTaskFilterOptions.mockResolvedValue(catalog);
      await dispatchClick(exactButton(page.container, "Reîncarcă opțiunile")); await flushReact();
      expect(page.container.querySelector('[role="alert"]')).toBeNull();
      expect(ids(page)).toEqual([]);
      expect(url(page).get("loc")).toBe("zero-location");
      expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Synthetic corner");
    });

    it("refreshes catalog access and ignores an older response after a newer revocation", async () => {
      apiMocks.getTaskFilterOptions.mockResolvedValue(catalog);
      const page = await mountTasks(principal, rows);
      await dispatchClick(exactButton(page.container, "Filtre"));
      expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Synthetic corner");
      const stale = deferred<TaskFilterCatalogDto>();
      apiMocks.getTaskFilterOptions.mockReturnValueOnce(stale.promise).mockResolvedValue({ locations: [], divisions: [] });
      await dispatchEventInAct(window, new Event("focus"));
      await dispatchEventInAct(window, new Event("barrels:task-access-revalidate")); await flushReact();
      expect(page.container.querySelector(".task-filter-panel")?.textContent).not.toContain("Synthetic corner");
      stale.resolve(catalog); await flushReact();
      expect(page.container.querySelector(".task-filter-panel")?.textContent).not.toContain("Synthetic corner");
      expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Nava");
      expect(ids(page)).toEqual(["second", "third", task.id]);
    });

    it("shows all authorized tasks by default without directory/detail fetches and searches public text locally", async () => {
      const page = await mountTasks(principal, rows);
      expect(ids(page)).toEqual(["second", "third", task.id]);
      await changeValue(field(page, "Căutare"), "USA BLOCATA");
      expect(ids(page)).toEqual(["second"]);
      expect(apiMocks.listTasks).toHaveBeenCalledTimes(1);
      for (const mock of [apiMocks.listAssignableUsers, apiMocks.listAssignmentEligibleAssignees, apiMocks.getTaskResponsibleDivisionOptions, apiMocks.listTaskApprovals, apiMocks.listTaskAttachments, apiMocks.listTaskBlockageHistory]) expect(mock).not.toHaveBeenCalled();
    });

    it("uses location and division OR, cross-category AND, and stable complete options", async () => {
      const page = await mountTasks(principal, rows);
      await dispatchClick(exactButton(page.container, "Filtre"));
      await check(page, "Locație", "Barrels Pub");
      expect(ids(page)).toEqual(["third", task.id]);
      expect(page.container.querySelector(".task-filter-panel")?.textContent).toContain("Nava");
      await check(page, "Divizie", "Neatribuită");
      expect(ids(page)).toEqual([]);
      await check(page, "Locație", "Nava");
      expect(ids(page)).toEqual(["second"]);
      await check(page, "Divizie", "Întreținere / Tehnic");
      expect(ids(page)).toHaveLength(3);
      expect(page.container.querySelector(".task-filters")?.textContent).not.toContain("INTERNAL_SECRET");
      expect(exactButton(page.container, "Filtre (2)")).toBeDefined();
    });

    it("filters Responsabil, Taskurile mele, and multiple statuses with OR", async () => {
      const page = await mountTasks(principal, rows);
      await changeValue(field(page, "Responsabil"), "other-user");
      expect(ids(page)).toEqual(["second"]);
      await changeValue(field(page, "Responsabil"), principal.userId);
      expect(ids(page)).toEqual(["third", task.id]);
      await changeValue(field(page, "Responsabil"), "");
      await check(page, "Status", "Blocat");
      await check(page, "Status", "În lucru");
      expect(ids(page)).toEqual(["second", task.id]);
      expect(exactButton(page.container, "Filtre (1)")).toBeDefined();
    });

    it("filters deadline and canonical Task type, removes one chip and resets search/categories/sort", async () => {
      const page = await mountTasks(principal, rows);
      await changeValue(field(page, "Termen"), "none");
      await changeValue(field(page, "Tip task"), "fulfillment");
      expect(ids(page)).toEqual(["third"]);
      const chip = page.container.querySelector('[aria-label="Elimină filtrul Fără termen"]')!;
      await dispatchClick(chip);
      expect(field(page, "Termen").value).toBe("all");
      expect(field(page, "Tip task").value).toBe("fulfillment");
      await changeValue(field(page, "Sortare"), "oldest");
      await changeValue(field(page, "Căutare"), "Approved");
      await dispatchClick(exactButton(page.container, "Resetează filtrele"));
      expect(ids(page)).toEqual(["second", "third", task.id]);
      expect(field(page, "Sortare").value).toBe("attention");
      await changeValue(field(page, "Sortare"), "newest");
      expect(ids(page)).toEqual(["third", "second", task.id]);
      expect(field(page, "Căutare").value).toBe("");
      expect(exactButton(page.container, "Filtre")).toBeDefined();
    });

    it("distinguishes filtered empty from no authorized tasks", async () => {
      const page = await mountTasks(principal, rows);
      await changeValue(field(page, "Căutare"), "missing phrase");
      expect(page.container.textContent).toContain("Nu există taskuri care corespund filtrelor selectate.");
      expect(page.container.textContent).not.toContain("Nu există taskuri vizibile.");
      expect(exactButton(page.container, "Resetează filtrele")).toBeDefined();
      apiMocks.listTasks.mockResolvedValue([]);
      await dispatchEventInAct(window, new Event("focus")); await flushReact();
      expect(page.container.textContent).toContain("Nu există taskuri vizibile.");
      expect(page.container.textContent).not.toContain("Nu există taskuri care corespund filtrelor selectate.");
    });

    it("replaces search history, preserves filters when opening detail and restores Back/Forward state", async () => {
      const page = await mountTasks(principal, rows, "/tasks", true);
      await changeValue(field(page, "Căutare"), "Synthetic");
      await changeValue(field(page, "Căutare"), "Synthetic mounted");
      expect(page.container.querySelector('[data-testid="navigation-type"]')?.textContent).toBe("REPLACE");
      await dispatchClick(exactButton(page.container, "Test Back"));
      expect(field(page, "Căutare").value).toBe("");
      expect(field(page, "Sortare").value).toBe("oldest");
      await dispatchClick(exactButton(page.container, "Test Forward"));
      expect(field(page, "Căutare").value).toBe("Synthetic mounted");
      await openMountedTask(page);
      expect(url(page).get("q")).toBe("Synthetic mounted");
      expect(url(page).get("taskId")).toBe(task.id);
      await dispatchClick(exactButton(page.container, "Test Back"));
      expect(url(page).has("taskId")).toBe(false);
      expect(field(page, "Căutare").value).toBe("Synthetic mounted");
    });

    it("preserves an authorized outside-filter detail, draft and focus through polling and removes it only on authoritative revocation", async () => {
      vi.useFakeTimers();
      const page = await mountTasks(principal, rows, `/tasks?taskId=${task.id}&loc=loc-b`, true);
      expect(ids(page)).toContain(task.id);
      expect(page.container.textContent).toContain("Taskul deschis nu corespunde filtrelor curente.");
      const card = taskCard(page.container), draft = resolutionTextarea(card);
      await changeValue(draft, "Preserved implementation draft"); draft.focus(); draft.setSelectionRange(2, 5);
      apiMocks.listTasks.mockResolvedValue(rows.map(row => ({ ...row, updatedAt: "2026-09-08T00:00:00Z" })));
      await advanceTimers(15_000); await flushReact();
      expect(taskCard(page.container)).toBe(card);
      expect(resolutionTextarea(card)).toBe(draft);
      expect(draft.value).toBe("Preserved implementation draft");
      expect(document.activeElement).toBe(draft);
      expect([draft.selectionStart, draft.selectionEnd]).toEqual([2, 5]);
      expect(url(page).getAll("loc")).toEqual(["loc-b"]);
      apiMocks.listTasks.mockResolvedValue([second]);
      await advanceTimers(15_000); await flushReact();
      expect(ids(page)).toEqual([]);
      expect(page.container.querySelector(".tasks-page > [role='alert']")?.textContent).toContain("nu mai ai acces");
      expect(page.container.textContent).not.toContain("Preserved implementation draft");
      await dispatchClick(page.container.querySelector('button[aria-label="Înapoi"]')!);
      expect(ids(page)).toEqual(["second"]);
      expect(apiMocks.listTasks).toHaveBeenCalledTimes(3);
    });

    it("ignores stale URL options without broader fetches and keeps initial MARK_SEEN independent of filtering", async () => {
      apiMocks.transitionTask.mockImplementation((_token, id) => Promise.resolve({ ...rows.find(row => row.id === id)!, seenAt: "2026-09-07T00:00:00Z" }));
      const page = await mountTasks(principal, rows.map(row => ({ ...row, seenAt: undefined })), "/tasks?loc=unauthorized&div=missing&who=stranger&st=bad&type=bad&q=Ușa");
      expect(ids(page)).toEqual(["second"]);
      expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", task.id, { action: "MARK_SEEN" });
      expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", third.id, { action: "MARK_SEEN" });
      expect(apiMocks.transitionTask).not.toHaveBeenCalledWith("test-token", second.id, expect.anything());
      expect(apiMocks.listTasks).toHaveBeenCalledTimes(1);
      expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    });
  });

  describe("canonical approval fulfillment execution", () => {
    const child: TaskDto = { ...task, fulfillmentApprovalId: task.sourceRequestId,
      title: "Approved action with no special title prefix" };
    const manager: AuthPrincipal = { ...principal, roles: ["EXECUTIVE_MANAGER"] };

    it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("before takeover in %s shows takeover and history without generic actions even for an assigned manager", async status => {
      const current = { ...child, status, acknowledgedAt: undefined, dueAt: "2020-01-01T00:00:00Z" };
      const mounted = await mountTasks(manager, [current], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      expect(exactButton(card, "Confirmă preluarea")).toBeDefined();
      for (const label of ["Solicită aprobare", "Raportează un blocaj", "Fotografii", "Reatribuie taskul", "Aplică aprobarea", "Finalizează lucrarea", "Reia lucrul", "Închide administrativ"]) {
        expect(card.textContent).not.toContain(label);
      }
      expect(apiMocks.listTaskApprovals).not.toHaveBeenCalled();
      expect(card.querySelector("textarea, input[type=file]")).toBeNull();
    });

    it.each(["ACKNOWLEDGED", "IN_PROGRESS"] as const)("after takeover in %s exposes implementation and blockage with the existing resolution payload", async status => {
      const current = { ...child, status };
      const mounted = await mountTasks(manager, [current], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      expect(exactButton(card, "Raportează un blocaj")).toBeDefined();
      expect(card.textContent).toContain("Aplică aprobarea");
      expect(card.textContent).toContain("Ce ai făcut pentru a pune în aplicare aprobarea?");
      for (const label of ["Solicită aprobare", "Fotografii", "Reatribuie taskul", "Începe lucrul", "Finalizează lucrarea", "Marchează rezolvat"]) {
        expect(card.textContent).not.toContain(label);
      }
      const field = card.querySelector<HTMLTextAreaElement>(".resolution-section textarea")!;
      expect(field.placeholder).toBe("Descrie acțiunea realizată pentru punerea în aplicare a aprobării");
      expect(exactButton(card, "Trimite spre verificare").disabled).toBe(true);
      await changeValue(field, "Applied the approved change");
      apiMocks.transitionTask.mockResolvedValue({ ...current, status: "RESOLVED", resolutionNotes: field.value });
      await dispatchClick(exactButton(card, "Trimite spre verificare"));
      expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, { action: "RESOLVE", note: "Applied the approved change" });
      expect(card.textContent).toContain("Rezolvare raportată: Applied the approved change");
      expect(card.textContent).not.toContain("Managerul a confirmat rezolvarea");
    });

    it("keeps the implementation draft on failed submission and preserves focus through a refresh", async () => {
      const mounted = await mountTasks(principal, [child], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      const field = card.querySelector<HTMLTextAreaElement>(".resolution-section textarea")!;
      await changeValue(field, "Execution draft"); field.focus(); field.setSelectionRange(2, 5);
      await dispatchEventInAct(window, new Event("focus")); await flushReact();
      expect(card.querySelector(".resolution-section textarea")).toBe(field);
      expect(document.activeElement).toBe(field);
      expect([field.selectionStart, field.selectionEnd]).toEqual([2, 5]);
      apiMocks.transitionTask.mockRejectedValue(new ApiError("Reîncearcă", 409));
      await dispatchClick(exactButton(card, "Trimite spre verificare"));
      expect(field.value).toBe("Execution draft");
      expect(exactButton(card, "Trimite spre verificare").disabled).toBe(false);
    });

    it("reports a blockage after takeover using the existing action and reason", async () => {
      const mounted = await mountTasks(principal, [child], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      await dispatchClick(exactButton(card, "Raportează un blocaj"));
      await changeValue(card.querySelector<HTMLTextAreaElement>(".task-blockage-form textarea")!, "Waiting for access");
      apiMocks.transitionTask.mockResolvedValue({ ...child, status: "BLOCKED", blockReason: "Waiting for access" });
      await dispatchClick(exactButton(card, "Raportează blocaj"));
      expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, { action: "BLOCK", note: "Waiting for access" });
      expect(exactButton(card, "Reia lucrul")).toBeDefined();
    });

    it("preserves read-only historical attachments without offering uploads", async () => {
      apiMocks.listTaskAttachments.mockResolvedValue([availableAttachment("PROGRESS", "historical-progress")]);
      const mounted = await mountTasks(principal, [child], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      await dispatchClick(exactButton(card, "Atașamente istorice (1)")); await flushReact();
      expect(apiMocks.listTaskAttachments).toHaveBeenCalledWith("test-token", taskId);
      expect(card.querySelector(".attachment-gallery")).not.toBeNull();
      expect(card.querySelector("input[type=file]")).toBeNull();
      expect(apiMocks.initiateTaskAttachment).not.toHaveBeenCalled();
    });

    it("the same approval-like title without canonical linkage retains normal Task and management controls", async () => {
      const normal = { ...task, title: "Executare aprobare: ordinary operational task" };
      const mounted = await mountTasks(manager, [normal], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      for (const label of ["Solicită aprobare", "Fotografii", "Raportează un blocaj", "Finalizează lucrarea", "Cum ai rezolvat problema?", "Marchează rezolvat", "Reatribuie taskul"]) {
        expect(card.textContent).toContain(label);
      }
      expect(card.textContent).not.toContain("Aplică aprobarea");
    });

    it("retains the separate management recovery controls for a manager who is not the child executor", async () => {
      const mounted = await mountTasks(manager, [{ ...child, assigneeId: "another-executor" }], `/tasks?taskId=${taskId}`);
      expect(taskCard(mounted.container).textContent).toContain("Reatribuie taskul");
    });
  });

  it.each(["focus", "barrels:task-access-revalidate"])("removes cached list/detail on revoked access: %s", async event => {
    const mounted = await mountTasks(principal, [task], `/tasks?taskId=${taskId}`);
    expect(mounted.container.textContent).toContain(task.title);
    apiMocks.listTasks.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event(event));
    await flushReact();
    expect(mounted.container.textContent).not.toContain(task.title);
    expect(mounted.container.textContent).not.toContain(task.description);
    expect(apiMocks.adminCloseTask).not.toHaveBeenCalled();
  });

  it("failed revalidation clears sensitive cached detail", async () => {
    const mounted = await mountTasks(principal, [task], `/tasks?taskId=${taskId}`);
    apiMocks.listTasks.mockRejectedValue(new ApiError("Task indisponibil", 403));
    await dispatchEventInAct(window, new Event("focus"));
    await flushReact();
    expect(mounted.container.textContent).not.toContain(task.title);
    expect(mounted.container.textContent).toContain("Taskul selectat nu mai este disponibil sau nu mai ai acces la el.");
  });

  it("out-of-order refresh cannot restore a Task after access was revoked", async () => {
    const mounted = await mountTasks(principal, [task], `/tasks?taskId=${taskId}`);
    let resolveOld!: (tasks: TaskDto[]) => void;
    apiMocks.listTasks.mockImplementationOnce(() => new Promise<TaskDto[]>(resolve => { resolveOld = resolve; }));
    await dispatchEventInAct(window, new Event("focus"));
    apiMocks.listTasks.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    await flushReact();
    resolveOld([task]);
    await flushReact();
    expect(mounted.container.textContent).not.toContain(task.title);
  });

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "STAFF"] as const)(
    "shows canonical Task context independently of %s classification permission",
    async (role) => {
      const currentTask = { ...task, locationCode: "RN", locationName: "Restaurant Nava" };
      const mounted = await mountTasks({ ...principal, roles: [role] }, [currentTask]);
      const card = await openMountedTask(mounted);
      const context = card.querySelector(".task-context");
      const terms = [...context!.querySelectorAll("dt")];
      expect(terms.map(term => term.textContent)).toEqual([
        "Locație", expect.stringContaining(role === "EXECUTIVE_MANAGER" ? "Schimbă divizia" : "Divizie responsabilă"),
        "Responsabil", "Termen",
      ]);
      expect(context?.textContent).toContain("RN — Restaurant Nava");
      expect(context?.textContent).toContain("Întreținere / Tehnic");
      expect(context?.textContent).not.toContain("TECHNICAL");
      expect(context?.querySelector("select")).toBeNull();
      expect(context?.querySelector("button")?.getAttribute("aria-expanded"))
        .toBe(role === "EXECUTIVE_MANAGER" ? "false" : undefined);
      expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();
    },
  );

  it("shows unset Division and a safe Location ID fallback without inventing labels", async () => {
    const mounted = await mountTasks(principal, [{
      ...task, locationCode: null, locationName: null, responsibleDivisionId: null,
      responsibleDivisionCode: null, responsibleDivisionName: null,
    }]);
    const card = await openMountedTask(mounted);
    expect(card.querySelector(".task-context")?.textContent).toContain(locationId);
    expect(card.querySelector(".task-context")?.textContent).toContain("Nesetată");
    expect(card.querySelector(".task-context")?.textContent).not.toContain("Barrels Pub");
    expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();
  });

  it("uses only exact Location + Division eligibility and permits returned manager/self choices", async () => {
    const manager: AuthPrincipal = { ...principal, roles: ["DIVISION_MANAGER"] };
    const eligible = [
      { userId: manager.userId, displayName: "Eligible manager/self" },
      { userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106", displayName: "Eligible operator" },
    ] as const;
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue(eligible);
    apiMocks.listAssignableUsers.mockResolvedValue([
      { id: "generic-only", displayName: "Generic location user", roles: ["STAFF"], locationIds: [locationId] },
    ]);
    apiMocks.reassignTask.mockResolvedValue({ ...task, assigneeName: eligible[0].displayName });
    const mounted = await mountTasks(manager);
    const form = actionForm(await openMountedTask(mounted), "Reatribuie taskul");
    const select = form.querySelector("select")!;
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledWith("test-token", locationId, technicalId);
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(Array.from(select.options, (option) => option.value)).toEqual(["", ...eligible.map((user) => user.userId)]);
    expect(form.textContent).not.toContain("Generic location user");
    expect(form.textContent).not.toContain("Divizie disponibilă");
    await changeValue(select, manager.userId);
    await dispatchClick(exactButton(form, "Reatribuie"));
    await flushReact();
    expect(apiMocks.reassignTask).toHaveBeenCalledExactlyOnceWith("test-token", taskId, { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      assigneeId: manager.userId, dueAt: task.dueAt,
    });
  });

  it("blocks NULL Division reassignment without eligible or generic traffic", async () => {
    const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] }, [{
      ...task, responsibleDivisionId: null,
    }]);
    const card = await openMountedTask(mounted);
    const form = actionForm(card, "Reatribuie taskul");
    expect(form.textContent).toContain("Setează mai întâi Divizia responsabilă");
    expect(form.textContent).toContain("utilizator autorizat");
    expect(form.querySelector("select")?.disabled).toBe(true);
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(form, "Reatribuie"));
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
    expect(card.querySelector(".responsible-division-panel")).toBeNull();
  });

  it("shows loading then empty eligibility without falling back", async () => {
    const response = deferred<[]>();
    apiMocks.listAssignmentEligibleAssignees.mockReturnValue(response.promise);
    const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] });
    const form = actionForm(await openMountedTask(mounted), "Reatribuie taskul");
    expect(form.textContent).toContain("Se încarcă executanții eligibili");
    expect(form.querySelector("select")?.disabled).toBe(true);
    response.resolve([]);
    await flushReact();
    expect(form.textContent).toContain("Nu există executanți eligibili pentru această locație și divizie.");
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
  });

  it("shows a safe eligible-list error and retries the exact context without fallback", async () => {
    const eligible = { userId: principal.userId, displayName: "Eligible retry user" };
    apiMocks.listAssignmentEligibleAssignees
      .mockRejectedValueOnce(new Error("SQL private failure"))
      .mockResolvedValueOnce([eligible]);
    const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] });
    const form = actionForm(await openMountedTask(mounted), "Reatribuie taskul");
    expect(form.querySelector('[role="alert"]')?.textContent).toContain("nu au putut fi încărcați");
    expect(form.textContent).not.toContain("SQL");
    expect(form.querySelector("select")?.value).toBe("");
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(form, "Încearcă din nou"));
    await flushReact();
    expect(form.textContent).toContain(eligible.displayName);
    expect(form.querySelector("select")?.value).toBe("");
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationId, technicalId], ["test-token", locationId, technicalId],
    ]);
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
  });

  it("isolates eligibility and selection across Tasks with different Locations", async () => {
    const secondTask = {
      ...task, id: "ba7fc747-7a9e-456b-924c-a1d7652fb48c", code: "BT-TEST-002",
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
    };
    const first = deferred<{ userId: string; displayName: string }[]>();
    const second = deferred<{ userId: string; displayName: string }[]>();
    apiMocks.listAssignmentEligibleAssignees
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockResolvedValue([{ userId: principal.userId, displayName: "Current A" }]);
    const mounted = await mountTasks({
      ...principal, roles: ["DIVISION_MANAGER"], locationIds: [locationId, secondTask.locationId],
    }, [task, secondTask]);
    await openMountedTask(mounted);
    await returnToTaskList(mounted);
    const secondCard = await openMountedTask(mounted, secondTask.id);
    const secondForm = actionForm(secondCard, "Reatribuie taskul");
    second.resolve([{ userId: principal.userId, displayName: "Current B" }]);
    await flushReact();
    await changeValue(secondForm.querySelector("select")!, principal.userId);
    first.resolve([{ userId: "stale-a", displayName: "Stale A" }]);
    await flushReact();
    expect(secondForm.textContent).toContain("Current B");
    expect(secondForm.textContent).not.toContain("Stale A");
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenNthCalledWith(
      2, "test-token", secondTask.locationId, technicalId,
    );
    await returnToTaskList(mounted);
    const firstForm = actionForm(await openMountedTask(mounted), "Reatribuie taskul");
    expect(firstForm.querySelector("select")?.value).toBe("");
    expect(firstForm.textContent).not.toContain("Current B");
    expect(exactButton(firstForm, "Reatribuie").disabled).toBe(true);
  });

  it.each([
    ["ASSIGNED", true], ["BLOCKED", true], ["ACKNOWLEDGED", false],
    ["IN_PROGRESS", false], ["RESOLVED", false], ["ADMIN_CLOSED", false],
  ] as const)("admin-close visibility for %s is %s", async (status, visible) => {
    const mounted = await mountTasks({ ...principal, roles: ["EXECUTIVE_MANAGER"] }, [{ ...task, status }]);
    const card = await openMountedTask(mounted);
    expect(Boolean(card.querySelector(".admin-close-actions"))).toBe(visible);
    if (visible) expect(exactButton(card, "Închide administrativ").disabled).toBe(false);
    expect(apiMocks.adminCloseTask).not.toHaveBeenCalled();
  });

  it.each([
    ["EXECUTIVE_MANAGER", true], ["DIVISION_MANAGER", true], ["LOCATION_MANAGER", false],
    ["DEPARTMENT_MANAGER", false], ["STAFF", false], ["TECHNICAL", false],
  ] as const)("preserves %s management authority without membership-based grants", async (role, allowed) => {
    const mounted = await mountTasks({ ...principal, roles: [role] }, [{ ...task, status: "ASSIGNED" }]);
    const card = await openMountedTask(mounted);
    expect(Boolean(card.querySelector(".admin-close-actions"))).toBe(allowed);
    expect(Boolean(card.querySelector(".task-reassignment-actions"))).toBe(allowed);
    expect(card.querySelector(".manager-clarification-panel")).toBeNull();
  });

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"] as const)(
    "denies %s management controls outside authorized Locations", async (role) => {
      const mounted = await mountTasks({ ...principal, roles: [role], locationIds: [] }, [{ ...task, status: "ASSIGNED" }]);
      const card = await openMountedTask(mounted);
      expect(card.querySelector(".admin-close-actions, .task-reassignment-actions")).toBeNull();
      expect(card.querySelector(".manager-clarification-panel")).toBeNull();
      expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    },
  );

  it("requires a trimmed 1..2000 character close reason and cancels without submitting", async () => {
    const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] }, [{ ...task, status: "ASSIGNED" }]);
    const card = await openMountedTask(mounted);
    const form = card.querySelector<HTMLElement>(".admin-close-actions")!;
    expect(form.querySelector("textarea")).toBeNull();
    await dispatchClick(exactButton(form, "Închide administrativ"));
    expect(form.textContent).toContain("fără a-l marca drept rezolvat");
    const reason = form.querySelector("textarea")!;
    expect(reason.maxLength).toBe(2000);
    const submit = exactButton(form, "Confirmă închiderea");
    expect(submit.disabled).toBe(true);
    for (const invalid of ["   \n ", "x".repeat(2001)]) {
      await changeValue(reason, invalid);
      expect(submit.disabled).toBe(true);
      await dispatchClick(submit);
    }
    await changeValue(reason, "x".repeat(2000));
    expect(submit.disabled).toBe(false);
    await dispatchClick(exactButton(form, "Anulează"));
    expect(form.querySelector("textarea")).toBeNull();
    await dispatchClick(exactButton(form, "Închide administrativ"));
    expect(form.querySelector("textarea")?.value).toBe("");
    expect(exactButton(form, "Confirmă închiderea").disabled).toBe(true);
    expect(apiMocks.adminCloseTask).not.toHaveBeenCalled();
  });

  it.each(["ASSIGNED", "BLOCKED"] as const)(
    "submits %s admin-close once and applies the returned terminal Task without RESOLVED semantics", async (status) => {
      const response = deferred<TaskDto>();
      apiMocks.adminCloseTask.mockReturnValue(response.promise);
      const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] }, [{ ...task, status }]);
      const card = await openMountedTask(mounted);
      const form = card.querySelector<HTMLElement>(".admin-close-actions")!;
      await dispatchClick(exactButton(form, "Închide administrativ"));
      await changeValue(form.querySelector("textarea")!, "  Motiv sintetic  ");
      const submit = exactButton(form, "Confirmă închiderea");
      await dispatchClick(submit);
      expect(submit.disabled).toBe(true);
      expect(exactButton(form, "Anulează").disabled).toBe(true);
      expect(form.querySelector("textarea")?.disabled).toBe(true);
      await dispatchClick(submit);
      expect(apiMocks.adminCloseTask).toHaveBeenCalledExactlyOnceWith("test-token", taskId, {
        closureReason: "Motiv sintetic",
      });
      response.resolve({ ...task, status: "ADMIN_CLOSED", closureReason: "Motiv confirmat de server" });
      await flushReact();
      expect(card.querySelector(".task-status")?.textContent).toBe("Închis");
      expect(card.textContent).toContain("Motiv confirmat de server");
      expect(card.querySelector(".admin-close-actions, .task-reassignment-actions")).toBeNull();
      const labels = Array.from(card.querySelectorAll("button"), (button) => button.textContent?.trim());
      expect(labels).not.toContain("Preia taskul");
      expect(labels).not.toContain("Începe lucrul");
      expect(card.querySelector(".task-status")?.textContent).not.toBe("Rezolvat");
      expect(apiMocks.transitionTask).not.toHaveBeenCalled();
      expect(apiMocks.reassignTask).not.toHaveBeenCalled();
    },
  );

  it.each([
    [409, "Taskul a fost modificat între timp"],
    [403, "Nu ai permisiunea"],
    [404, "Taskul nu mai este disponibil"],
    [400, "Verifică datele introduse"],
    [500, "Taskul nu a putut fi închis"],
  ] as const)("shows safe admin-close %s errors without fabricating success", async (status, message) => {
    apiMocks.adminCloseTask.mockRejectedValue(new ApiError("SQL updated_at internal stack", status));
    const mounted = await mountTasks({ ...principal, roles: ["DIVISION_MANAGER"] }, [{ ...task, status: "ASSIGNED" }]);
    const card = await openMountedTask(mounted);
    const form = card.querySelector<HTMLElement>(".admin-close-actions")!;
    await dispatchClick(exactButton(form, "Închide administrativ"));
    await changeValue(form.querySelector("textarea")!, "Motiv sintetic");
    await dispatchClick(exactButton(form, "Confirmă închiderea"));
    await flushReact();
    expect(form.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(form.textContent).not.toContain("SQL");
    expect(form.textContent).not.toContain("updated_at");
    expect(form.textContent).not.toContain("internal stack");
    expect(card.querySelector(".task-status")?.textContent).toBe("Așteaptă preluarea");
    expect(exactButton(form, "Confirmă închiderea").disabled).toBe(false);
    expect(form.querySelector("textarea")?.value).toBe("Motiv sintetic");
  });

  it("admin-close gate error stays friendly without changing parent Task", async () => {
    apiMocks.adminCloseTask.mockRejectedValue(new ApiError("Internal gate", 409, "task_approval_gate_blocked"));
    const mounted = await mountTasks({ ...principal, roles: ["EXECUTIVE_MANAGER"] }, [{ ...task, status: "ASSIGNED" }]);
    const card = await openMountedTask(mounted);
    expect(card.querySelector('section[aria-label="Aprobări"]')).toBeNull();
    const form = card.querySelector<HTMLElement>(".admin-close-actions")!;
    await dispatchClick(exactButton(form, "Închide administrativ"));
    await changeValue(form.querySelector("textarea")!, "Motiv sintetic");
    await dispatchClick(exactButton(form, "Confirmă închiderea"));
    expect(form.textContent).toContain("Taskul nu poate fi finalizat până când aprobările obligatorii sunt soluționate.");
    expect(card.querySelector(".task-status")?.textContent).toBe("Așteaptă preluarea");
  });

  it("opens only the selected task and keeps photos inside its details", async () => {
    const secondTask = {
      ...task,
      code: "BT-TEST-002",
      id: "ba7fc747-7a9e-456b-924c-a1d7652fb48c",
      title: "Second synthetic task",
    };
    const mounted = await mountTasks(principal, [task, secondTask]);

    expect(mounted.container.querySelectorAll(".task-card button")).toHaveLength(2);
    expect(
      Array.from(mounted.container.querySelectorAll(".task-card button"), (button) => button.textContent),
    ).toEqual(["Deschide taskul", "Deschide taskul"]);
    expect(mounted.container.textContent).not.toContain("Fotografii");

    const openedCard = await openMountedTask(mounted, secondTask.id);

    expect(openedCard.classList.contains("focused-task")).toBe(true);
    expect(photoButton(openedCard).textContent).toBe("Fotografii (0)");
    expect([...mounted.container.querySelectorAll(".task-card")]).toEqual([openedCard]);
    await returnToTaskList(mounted);
    expect(mounted.container.querySelectorAll(".task-card")).toHaveLength(2);
    expect(mounted.container.textContent).not.toContain("Fotografii");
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
    expect(document.activeElement).toBe(taskCard(mounted.container, secondTask.id));
    expect(taskCard(mounted.container, secondTask.id).textContent).toContain(secondTask.description);
    expect([...mounted.container.querySelectorAll(".task-card")]).toEqual([taskCard(mounted.container, secondTask.id)]);
  });

  it("focuses each explicit task selection, including returning to a previously opened task", async () => {
    const secondTask = { ...task, id: "second-task", code: "BT-TEST-002" };
    const mounted = await mountTasks(principal, [task, secondTask]);
    const firstCard = await openMountedTask(mounted);
    expect(document.activeElement).toBe(firstCard);
    await returnToTaskList(mounted);
    const secondCard = await openMountedTask(mounted, secondTask.id);
    expect(document.activeElement).toBe(secondCard);
    await returnToTaskList(mounted);
    const reopened = await openMountedTask(mounted);
    expect(reopened.id).toBe(firstCard.id);
    expect(document.activeElement).toBe(reopened);
  });

  it.each(["ASSIGNED", "IN_PROGRESS", "BLOCKED"] as const)("explicit takeover makes the current %s assignment approval-eligible", async status => {
    const current = { ...task, status, acknowledgedAt: undefined };
    const mounted = await mountTasks(principal, [current], `/tasks?taskId=${taskId}`);
    const card = taskCard(mounted.container);
    expect(card.textContent).not.toContain("Solicită aprobare");
    apiMocks.transitionTask.mockResolvedValue({ ...current, acknowledgedAt: "2026-09-07T10:00:00.000Z",
      status: status === "ASSIGNED" ? "ACKNOWLEDGED" : status });
    await dispatchClick(exactButton(card, "Confirmă preluarea"));
    expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, { action: "ACKNOWLEDGE" });
    expect(exactButton(card, "Solicită aprobare")).toBeDefined();
    expect(card.textContent).not.toContain("Confirmă preluarea");
  });

  it.each(["equivalent", "updatedAt", "approval reload"] as const)(
    "preserves approval draft focus, node and selection during %s refresh",
    async (refresh) => {
      vi.useFakeTimers();
      if (refresh === "approval reload") {
        apiMocks.listTaskApprovals.mockResolvedValue([{
          id: "synthetic-approved", code: "AP-QA", title: "Aprobare existentă", status: "APPROVED",
          reporter: { id: principal.userId, displayName: principal.displayName },
          approvalAuthorityType: "EXECUTIVE", blocksCompletion: false, createdAt: task.updatedAt,
        }]);
      }
      const mounted = await mountTasks(principal, [task], `/tasks?taskId=${taskId}`);
      const card = taskCard(mounted.container);
      await dispatchClick(exactButton(card, "Solicită aprobare"));
      await flushReact();
      const field = () => Array.from(card.querySelectorAll("label"))
        .find((label) => label.textContent?.startsWith("Ce trebuie aprobat"))!
        .querySelector("input")!;
      const input = field();
      input.focus();
      await changeValue(input, "Draft approval decision");
      input.setSelectionRange(6, 14);
      const focusCard = vi.spyOn(card, "focus");
      const taskReads = apiMocks.listTasks.mock.calls.length;
      const approvalReads = apiMocks.listTaskApprovals.mock.calls.length;

      if (refresh === "approval reload") {
        await dispatchClick(exactButton(card, "Reîncarcă aprobările"));
      } else {
        apiMocks.listTasks.mockResolvedValue([{
          ...task,
          updatedAt: refresh === "updatedAt" ? "2026-08-24T00:00:00.000Z" : task.updatedAt,
        }]);
        await advanceTimers(15_000);
        expect(apiMocks.listTasks).toHaveBeenCalledTimes(taskReads + 1);
      }
      await flushReact();
      if (refresh !== "equivalent") {
        expect(apiMocks.listTaskApprovals).toHaveBeenCalledTimes(approvalReads + 1);
      }
      expect(field()).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe("Draft approval decision");
      expect([input.selectionStart, input.selectionEnd]).toEqual([6, 14]);
      expect(focusCard).not.toHaveBeenCalled();
    },
  );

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
    if (!(assigneeSelect instanceof HTMLSelectElement)) throw new Error("Assignee is missing.");

    expect(assigneeSelect.value).toBe(resumedTask.assigneeId);
    expect(assigneeSelect.textContent).toContain(`${resumedTask.assigneeName} (inactiv)`);
    const currentDeadline = new Date(resumedTask.dueAt!);
    const expectedDeadline = `${String(currentDeadline.getDate()).padStart(2, "0")}.${String(currentDeadline.getMonth() + 1).padStart(2, "0")}.${currentDeadline.getFullYear()} ${String(currentDeadline.getHours()).padStart(2, "0")}:${String(currentDeadline.getMinutes()).padStart(2, "0")}`;
    expect(deadlineInput(form, "Data termenului").value).toBe(expectedDeadline);
    expect(exactButton(form, "Confirmă planul")).toBeInstanceOf(HTMLButtonElement);
    expect(card.textContent).not.toContain("Reatribuie taskul");

    await changeValue(assigneeSelect, replacement.id);
    expect(exactButton(form, "Salvează modificările")).toBeInstanceOf(HTMLButtonElement);
  });

  it("submits a manager continuation with the current Task version and shows durable history", async () => {
    const manager: AuthPrincipal = { ...principal, displayName: "Synthetic Executive", roles: ["EXECUTIVE_MANAGER"] };
    const blockedTask: TaskDto = { ...task, assigneeId: "other-assignee", assigneeName: "Other assignee",
      blockReason: "Awaiting a replacement part.", blockedAt: "2026-08-29T09:00:00.000Z", status: "BLOCKED",
      dueAt: new Date("2030-09-03T08:00").toISOString(),
      updatedAt: "2026-08-29T09:00:00.000Z" };
    apiMocks.listTaskOperationalHistory.mockResolvedValue([
      { action: "CONTINUE", actorName: manager.displayName, createdAt: blockedTask.updatedAt, instructionText: "Continue after the part arrives." },
    ]);
    apiMocks.clarifyBlockedTask.mockRejectedValueOnce(new Error("Synthetic ambiguous response")).mockResolvedValue({ ...blockedTask, blockedReviewAt: null, status: "IN_PROGRESS",
      updatedAt: "2026-08-29T10:00:00.000Z" });
    const mounted = await mountTasks(manager, [blockedTask], `/tasks?taskId=${taskId}`);
    const panel = actionForm(taskCard(mounted.container), "Clarificare managerială");
    const instruction = panel.querySelector("textarea");
    if (!(instruction instanceof HTMLTextAreaElement)) throw new Error("Clarification field is missing.");
    await changeValue(instruction, "Continue after the part arrives.");
    expect(panel.querySelectorAll("textarea")).toHaveLength(1);
    expect(panel.textContent).toContain("Continuă cu același executant");
    expect(panel.textContent).toContain("Reatribuie altui executant");
    expect(panel.textContent).not.toContain("Autorizația se verifică");
    expect(panel.textContent).not.toContain("Termenul actual a expirat.");
    expect(taskCard(mounted.container).textContent).not.toContain("Reatribuie taskul");
    await dispatchClick(exactButton(panel, "Trimite clarificarea"));
    await flushReact();
    expect(panel.textContent).toContain("Clarificarea nu a putut fi salvată. Încearcă din nou.");
    await dispatchClick(exactButton(panel, "Trimite clarificarea"));
    await flushReact();
    expect(apiMocks.clarifyBlockedTask.mock.calls[1]![2]).toEqual(apiMocks.clarifyBlockedTask.mock.calls[0]![2]);
    expect(apiMocks.clarifyBlockedTask).toHaveBeenCalledWith("test-token", taskId, expect.objectContaining({
      action: "CONTINUE", clarification: "Continue after the part arrives.", expectedTaskUpdatedAt: blockedTask.updatedAt,
      idempotencyKey: expect.any(String),
    }));
    expect(taskCard(mounted.container).textContent).toContain("Continue after the part arrives.");
    expect(apiMocks.clarifyBlockedTask.mock.calls[0]![2]).not.toHaveProperty("dueAt");
  });

  it("requires a future deadline for overdue continuation and clears inline feedback immediately", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T10:12:00"));
    const manager: AuthPrincipal = { ...principal, roles: ["EXECUTIVE_MANAGER"] };
    const blockedTask: TaskDto = { ...task, status: "BLOCKED", assigneeId: "other", assigneeName: "Current executor",
      dueAt: new Date("2026-10-03T08:00").toISOString() };
    const dueAt = new Date("2026-10-03T11:05").toISOString();
    apiMocks.clarifyBlockedTask.mockResolvedValue({ ...blockedTask, dueAt, status: "IN_PROGRESS", updatedAt: "2026-10-03T09:06:00Z" });
    const mounted = await mountTasks(manager, [blockedTask], `/tasks?taskId=${taskId}`);
    const panel = actionForm(taskCard(mounted.container), "Clarificare managerială");
    await changeValue(panel.querySelector("textarea")!, "Check the part and continue");
    expect(panel.textContent).toContain("Current executor");
    expect(panel.textContent).toContain("Termenul actual a expirat. Alege un termen nou pentru a continua taskul.");
    expect(exactButton(panel, "Trimite clarificarea").disabled).toBe(true);
    await dispatchClick(exactButton(panel, "Trimite clarificarea"));
    expect(apiMocks.clarifyBlockedTask).not.toHaveBeenCalled();
    await chooseDeadline(panel, "Termen nou", "2026-10-03", "08", "00");
    const errorId = `task-clarification-continue-deadline-error-${taskId}`;
    expect(panel.querySelector(`#${errorId}`)?.textContent).toBe("Termenul trebuie să fie în viitor.");
    expect(deadlineInput(panel, "Termen nou").getAttribute("aria-invalid")).toBe("true");
    expect(exactButton(panel, "Trimite clarificarea").disabled).toBe(true);
    await chooseDeadline(panel, "Termen nou", "2026-10-03", "11", "05");
    expect(panel.querySelector(`#${errorId}`)).toBeNull();
    expect(exactButton(panel, "Trimite clarificarea").disabled).toBe(false);
    await dispatchClick(exactButton(panel, "Trimite clarificarea"));
    expect(apiMocks.clarifyBlockedTask).toHaveBeenCalledWith("test-token", taskId, expect.objectContaining({ action: "CONTINUE", dueAt }));
    expect(apiMocks.clarifyBlockedTask.mock.calls[0]![2]).not.toHaveProperty("assigneeId");
  });

  it("explains a past clarification reassignment deadline without changing continuation or eligibility", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T10:12:00"));
    const manager: AuthPrincipal = { ...principal, roles: ["EXECUTIVE_MANAGER"] };
    const replacement = { userId: "replacement", displayName: "Eligible replacement" };
    const blockedTask: TaskDto = { ...task, status: "BLOCKED", assigneeId: "other", blockReason: "Awaiting a part",
      dueAt: new Date("2026-10-03T11:00").toISOString() };
    const futureDueAt = new Date("2026-10-03T11:05").toISOString();
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([replacement]);
    apiMocks.clarifyBlockedTask.mockResolvedValue({ ...blockedTask, status: "IN_PROGRESS", dueAt: futureDueAt });
    const mounted = await mountTasks(manager, [blockedTask], `/tasks?taskId=${taskId}`);
    const panel = actionForm(taskCard(mounted.container), "Clarificare managerială");
    const errorId = `task-clarification-deadline-error-${taskId}`;
    const deadline = deadlineInput(panel, "Data termenului pentru reatribuire");
    const instruction = panel.querySelector("textarea");
    if (!(instruction instanceof HTMLTextAreaElement)) throw new Error("Clarification field is missing.");
    await changeValue(instruction, "Work instruction");
    const assignee = panel.querySelector('input[role="combobox"]');
    if (!(assignee instanceof HTMLInputElement)) throw new Error("Clarification assignee is missing.");
    await dispatchEventInAct(assignee, new MouseEvent("mousedown", { bubbles: true }));
    await flushReact();
    const option = Array.from(document.querySelectorAll(".ant-select-item-option"))
      .find((candidate) => candidate.textContent?.trim() === replacement.displayName);
    if (!(option instanceof HTMLElement)) throw new Error("Eligible clarification assignee is missing.");
    await dispatchClick(option);
    await flushReact();
    expect(exactButton(panel, "Clarifică și reatribuie").disabled).toBe(false);
    await chooseDeadline(panel, "Data termenului pentru reatribuire", "2026-10-03", "08", "00");
    expect(panel.querySelector(`#${errorId}`)?.textContent).toBe("Termenul trebuie să fie în viitor.");
    expect(deadline.getAttribute("aria-invalid")).toBe("true");
    expect(deadline.getAttribute("aria-describedby")).toBe(errorId);
    expect(panel.querySelector(".ant-picker-status-error")).not.toBeNull();
    expect(exactButton(panel, "Clarifică și reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(panel, "Clarifică și reatribuie"));
    expect(apiMocks.clarifyBlockedTask).not.toHaveBeenCalled();

    expect(exactButton(panel, "Trimite clarificarea").disabled).toBe(false);
    await chooseDeadline(panel, "Data termenului pentru reatribuire", "2026-10-03", "11", "05");
    expect(panel.querySelector(`#${errorId}`)).toBeNull();
    expect(deadline.hasAttribute("aria-describedby")).toBe(false);
    expect(deadline.getAttribute("aria-invalid")).not.toBe("true");
    expect(panel.querySelector(".ant-picker-status-error")).toBeNull();
    await changeValue(instruction, "");
    expect(exactButton(panel, "Clarifică și reatribuie").disabled).toBe(true);
    await changeValue(instruction, "Work instruction");
    expect(exactButton(panel, "Clarifică și reatribuie").disabled).toBe(false);
    await dispatchClick(exactButton(panel, "Clarifică și reatribuie"));
    await flushReact();
    expect(apiMocks.clarifyBlockedTask).toHaveBeenCalledExactlyOnceWith("test-token", taskId, expect.objectContaining({
      action: "REASSIGN", assigneeId: replacement.userId, dueAt: futureDueAt, clarification: "Work instruction",
      expectedTaskUpdatedAt: blockedTask.updatedAt, idempotencyKey: expect.any(String),
    }));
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
    expect(card.textContent).not.toContain("Reatribuie taskul");
    expect(card.textContent).toContain("Reatribuie altui executant");
    expect(card.textContent).toContain("Închide administrativ");
    await dispatchClick(exactButton(card, "Reia lucrul"));
    const resumeForm = card.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    await chooseDeadline(resumeForm, "Data noului termen", "2030-08-24", "12", "00");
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
    expect(card.textContent).not.toContain("Reatribuie taskul");
    expect(card.textContent).toContain("Reatribuie altui executant");
    await dispatchClick(exactButton(card, "Reia lucrul"));
    const resumeForm = card.querySelector(".task-action-section .task-blockage-form");
    if (!(resumeForm instanceof HTMLElement)) throw new Error("Resume deadline form is missing.");
    await chooseDeadline(resumeForm, "Data noului termen", "2030-08-24", "12", "00");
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
    if (!(assigneeSelect instanceof HTMLSelectElement)) throw new Error("Assignee is missing.");
    await chooseDeadline(form, "Data termenului", "2030-08-25", "13", "05");

    assignees.resolve([replacement]);
    await flushReact();

    expect(assigneeSelect.value).toBe(resumedTask.assigneeId);
    expect(Array.from(assigneeSelect.options, (option) => option.value)).toContain(replacement.id);
    expect(deadlineInput(form, "Data termenului").value).toBe("25.08.2030 13:05");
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

  async function prepareResumeRecovery(extraTasks: TaskDto[] = []) {
    const manager: AuthPrincipal = { ...principal, userId: "synthetic-manager", roles: ["EXECUTIVE_MANAGER"] };
    const resumedTask: TaskDto = { ...task, dueAt: "2030-08-23T10:07:00.000Z" };
    const plan: TaskResumePlanDto = {
      canDecide: true, state: "AWAITING", resumeNotificationId: "synthetic-notification",
      snapshot: { assigneeId: resumedTask.assigneeId, assigneeName: resumedTask.assigneeName,
        dueAt: resumedTask.dueAt!, resumedAt: resumedTask.updatedAt, taskUpdatedAt: resumedTask.updatedAt },
    };
    apiMocks.getTaskResumePlan.mockResolvedValue(plan);
    apiMocks.decideTaskResumePlan.mockRejectedValue(new ApiError("Stale plan", 409));
    const mounted = await mountTasks(manager, [resumedTask, ...extraTasks], `/tasks?taskId=${taskId}`);
    return { mounted, resumedTask, plan, recover: async () => {
      await dispatchClick(exactButton(taskCard(mounted.container), "Confirmă planul"));
      await flushReact();
    } };
  }

  it.each([403, 404, "network"] as const)("409 recovery keeps authorized Task when resume-plan fails: %s", async failure => {
    const { mounted, resumedTask, recover } = await prepareResumeRecovery();
    const card = taskCard(mounted.container);
    const approvals = card.querySelector(".task-approvals");
    const oldDenial = vi.fn();
    window.addEventListener("barrels:task-access-denied", oldDenial);
    try {
      apiMocks.listTasks.mockResolvedValue([{ ...resumedTask }]);
      apiMocks.getTaskResumePlan.mockRejectedValue(failure === "network" ? new Error("Offline") : new ApiError("Denied", failure));
      await recover();
      expect(taskCard(mounted.container)).toBe(card);
      expect(card.textContent).toContain(resumedTask.title);
      expect(card.textContent).toContain(resumedTask.description);
      expect(card.querySelector(".task-approvals")).toBe(approvals);
      expect(card.querySelector(".resume-plan-actions")).toBeNull();
      expect(card.textContent).toContain(failure === "network" ? "Planul de reluare nu a putut fi încărcat" : "Planul de reluare nu este disponibil");
      expect(apiMocks.listTasks).toHaveBeenCalledTimes(2);
      expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(2);
      expect(apiMocks.decideTaskResumePlan).toHaveBeenCalledTimes(1);
      expect(oldDenial).not.toHaveBeenCalled();
    } finally { window.removeEventListener("barrels:task-access-denied", oldDenial); }
  });

  it("409 recovery clears truly absent Task and skips resume-plan", async () => {
    const { mounted, recover } = await prepareResumeRecovery();
    apiMocks.listTasks.mockResolvedValue([]);
    await recover();
    expect(mounted.container.textContent).not.toContain(task.description);
    expect(mounted.container.querySelector(".task-approvals")).toBeNull();
    expect(mounted.container.querySelector(".resume-plan-actions")).toBeNull();
    expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(1);
  });

  it.each(["network", 503] as const)("409 recovery list failure %s preserves last confirmed Tasks", async failure => {
    const { mounted, recover } = await prepareResumeRecovery();
    const card = taskCard(mounted.container);
    apiMocks.listTasks.mockRejectedValue(failure === "network" ? new Error("Offline") : new ApiError("Unavailable", failure));
    await recover();
    expect(taskCard(mounted.container)).toBe(card);
    expect(card.textContent).toContain(task.description);
    expect(mounted.container.textContent).toContain("Taskurile nu au putut fi reîncărcate");
    expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(1);
  });

  it("background list transport failure preserves confirmed Task but never restores a removed Task", async () => {
    const { mounted } = await prepareResumeRecovery();
    apiMocks.listTasks.mockRejectedValue(new Error("Offline"));
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.textContent).toContain(task.description);
    apiMocks.listTasks.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    apiMocks.listTasks.mockRejectedValue(new Error("Offline again"));
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.textContent).not.toContain(task.description);
  });

  it("older manual recovery list cannot undo a newer authoritative removal", async () => {
    const { mounted, resumedTask, recover } = await prepareResumeRecovery();
    const oldList = deferred<TaskDto[]>();
    apiMocks.listTasks.mockImplementationOnce(() => oldList.promise);
    await recover();
    apiMocks.listTasks.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    oldList.resolve([resumedTask]); await flushReact();
    expect(mounted.container.textContent).not.toContain(task.description);
    expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(1);
  });

  it("older manual resume-plan cannot restore cache after authoritative removal", async () => {
    const { mounted, resumedTask, plan, recover } = await prepareResumeRecovery();
    const oldPlan = deferred<TaskResumePlanDto>();
    apiMocks.listTasks.mockResolvedValue([{ ...resumedTask }]);
    apiMocks.getTaskResumePlan.mockImplementationOnce(() => oldPlan.promise);
    await recover();
    expect(apiMocks.getTaskResumePlan).toHaveBeenCalledTimes(2);
    apiMocks.listTasks.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    oldPlan.resolve(plan); await flushReact();
    expect(mounted.container.textContent).not.toContain(task.description);
    expect(mounted.container.querySelector(".resume-plan-actions")).toBeNull();
    // A later independent grant must load fresh plan data, not resurrect this cache.
    const freshPlan = deferred<TaskResumePlanDto>();
    apiMocks.getTaskResumePlan.mockImplementationOnce(() => freshPlan.promise);
    apiMocks.listTasks.mockResolvedValue([{ ...resumedTask }]);
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.querySelector(".resume-plan-actions")).toBeNull();
    freshPlan.resolve({ canDecide: false, state: "NONE" }); await flushReact();
  });

  it.each(["list", "plan"] as const)("switching A to B ignores A recovery %s", async phase => {
    const taskB = { ...task, id: "synthetic-b", title: "Task B", description: "Detail B" };
    const { mounted, resumedTask, plan, recover } = await prepareResumeRecovery([taskB]);
    const oldList = deferred<TaskDto[]>();
    const oldPlan = deferred<TaskResumePlanDto>();
    if (phase === "list") apiMocks.listTasks.mockImplementationOnce(() => oldList.promise);
    else {
      apiMocks.listTasks.mockResolvedValue([{ ...resumedTask }, taskB]);
      apiMocks.getTaskResumePlan.mockImplementationOnce(() => oldPlan.promise);
    }
    await recover();
    apiMocks.getTaskResumePlan.mockResolvedValue({ canDecide: false, state: "NONE" });
    await returnToTaskList(mounted);
    const bCard = await openMountedTask(mounted, taskB.id);
    const bPanel = bCard.querySelector(".task-approvals");
    if (phase === "list") oldList.resolve([resumedTask]); else oldPlan.resolve(plan);
    await flushReact();
    expect(taskCard(mounted.container, taskB.id)).toBe(bCard);
    expect(bCard.querySelector(".task-approvals")).toBe(bPanel);
    expect(bCard.textContent).toContain("Detail B");
    expect(bCard.querySelector(".resume-plan-actions")).toBeNull();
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
    await chooseDeadlineDate(form, "Data termenului", "2030-08-24");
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
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: replacement.id, displayName: replacement.displayName },
    ]);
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
    const selects = form.querySelectorAll("select");
    if (!(selects[0] instanceof HTMLSelectElement)) throw new Error("Reassignment assignee is missing.");
    const submit = exactButton(form, "Reatribuie");
    expect(deadlineInput(form, "Data termenului").value).toBe("");
    expect(form.querySelector('[role="alert"]')).toBeNull();
    expect(deadlineInput(form, "Data termenului").getAttribute("aria-invalid")).not.toBe("true");
    expect(submit.disabled).toBe(true);
    await changeValue(selects[0], replacement.id);
    await chooseDeadline(form, "Data termenului", "2030-09-03", "18", "00");
    expect(submit.disabled).toBe(false);
    await dispatchClick(submit);
    await flushReact();

    expect(apiMocks.reassignTask).toHaveBeenCalledWith("test-token", taskId, { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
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
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: replacement.id, displayName: replacement.displayName },
    ]);
    apiMocks.reassignTask.mockResolvedValue({
      ...currentTask,
      assigneeId: replacement.id,
      assigneeName: replacement.displayName,
    });
    const mounted = await mountTasks(manager, [currentTask], `/tasks?taskId=${taskId}`);
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const selects = form.querySelectorAll("select");
    if (!(selects[0] instanceof HTMLSelectElement)) throw new Error("Reassignment assignee is missing.");
    expect(deadlineInput(form, "Data termenului").value).toBe("03.09.2030 18:13");
    await changeValue(selects[0], replacement.id);
    await dispatchClick(exactButton(form, "Reatribuie"));
    await flushReact();

    expect(apiMocks.reassignTask).toHaveBeenCalledWith("test-token", taskId, { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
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
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: replacement.id, displayName: replacement.displayName },
    ]);
    const mounted = await mountTasks(manager, [overdueTask], `/tasks?taskId=${taskId}`);
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const selects = form.querySelectorAll("select");
    if (!(selects[0] instanceof HTMLSelectElement)) throw new Error("Reassignment assignee is missing.");
    expect(deadlineInput(form, "Data termenului").value).toBe("03.09.2020 18:13");
    const deadline = deadlineInput(form, "Data termenului");
    const errorId = `task-reassignment-deadline-error-${taskId}`;
    const error = form.querySelector(`#${errorId}`);
    expect(error?.textContent).toBe("Termenul trebuie să fie în viitor.");
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.closest("label")?.contains(deadline)).toBe(true);
    expect(deadline.getAttribute("aria-invalid")).toBe("true");
    expect(deadline.getAttribute("aria-describedby")).toBe(errorId);
    expect(form.querySelector(".ant-picker-status-error")).not.toBeNull();
    await changeValue(selects[0], replacement.id);
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(form, "Reatribuie"));
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
    await chooseDeadlineDate(form, "Data termenului", "2030-09-03");
    expect(form.querySelector(`#${errorId}`)).toBeNull();
    expect(deadline.getAttribute("aria-invalid")).not.toBe("true");
    expect(deadline.hasAttribute("aria-describedby")).toBe(false);
    expect(form.querySelector(".ant-picker-status-error")).toBeNull();
    expect(exactButton(form, "Reatribuie").disabled).toBe(false);
  });

  it("explains a selected past same-day reassignment deadline and clears it for a future local time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T10:12:00"));
    const manager: AuthPrincipal = {
      ...principal,
      roles: ["EXECUTIVE_MANAGER"],
    };
    const replacement = { userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106", displayName: "Replacement Operator" };
    const currentTask: TaskDto = { ...task, dueAt: new Date("2026-10-03T11:00").toISOString() };
    const futureDueAt = new Date("2026-10-03T11:05").toISOString();
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([replacement]);
    apiMocks.reassignTask.mockResolvedValue({ ...currentTask, assigneeId: replacement.userId, dueAt: futureDueAt });
    const mounted = await mountTasks(manager, [currentTask], `/tasks?taskId=${taskId}`);
    const form = actionForm(taskCard(mounted.container), "Reatribuie taskul");
    const select = form.querySelector("select");
    if (!(select instanceof HTMLSelectElement)) throw new Error("Reassignment assignee is missing.");
    const errorId = `task-reassignment-deadline-error-${taskId}`;
    await chooseDeadline(form, "Data termenului", "2026-10-03", "08", "00");
    expect(form.querySelector(`#${errorId}`)?.textContent).toBe("Termenul trebuie să fie în viitor.");
    await changeValue(select, replacement.userId);
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(form, "Reatribuie"));
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();

    await changeValue(select, "");
    await chooseDeadline(form, "Data termenului", "2026-10-03", "11", "05");
    expect(form.querySelector(`#${errorId}`)).toBeNull();
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await changeValue(select, replacement.userId);
    expect(exactButton(form, "Reatribuie").disabled).toBe(false);
    await dispatchClick(exactButton(form, "Reatribuie"));
    await flushReact();
    expect(apiMocks.reassignTask).toHaveBeenCalledExactlyOnceWith("test-token", taskId, { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      assigneeId: replacement.userId,
      dueAt: futureDueAt,
    });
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
    const confirm = exactButton(resumeForm, "Confirmă reluarea");
    expect(confirm.disabled).toBe(true);
    await chooseDeadline(resumeForm, "Data noului termen", "2030-08-24", "12", "00");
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
    expect(deadlineInput(form, "Data noului termen").value).toBe("");
    await chooseDeadline(form, "Data noului termen", "2030-09-03", "18", "00");
    await dispatchClick(exactButton(form, "Confirmă reluarea"));
    await flushReact();

    openedCard = taskCard(mounted.container);
    expect(openedCard.querySelector(".task-action-section .task-blockage-form")).toBeNull();
    await dispatchClick(exactButton(openedCard, "Reia lucrul"));
    form = openedCard.querySelector(".task-action-section .task-blockage-form");
    if (!(form instanceof HTMLElement)) throw new Error("Reset resume form is missing.");
    expect(deadlineInput(form, "Data noului termen").value).toBe("");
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
    const dateInput = deadlineInput(form, "Data reverificării");
    const note = form.querySelector("textarea");
    if (!(note instanceof HTMLTextAreaElement)) throw new Error("Review note is missing.");
    expect(dateInput.value).toBe("24.08.2030 12:17");
    await dispatchClick(dateInput);
    await flushReact();
    const minuteValues = Array.from(
      deadlinePopup().querySelectorAll(".ant-picker-time-panel-column").item(1)?.querySelectorAll("li") ?? [],
      (cell) => cell.textContent?.trim(),
    );
    expect(minuteValues).toHaveLength(60);
    expect(minuteValues).toContain("00");
    expect(minuteValues).toContain("17");
    expect(minuteValues).toContain("47");
    await chooseOpenDeadline("2031-09-25", "13", "47");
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
    const date = deadlineInput(form, "Data reverificării");
    expect(date.value).toBe("");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await dispatchClick(date);
    await flushReact();
    const pastCell = deadlinePopup().querySelector("td.ant-picker-cell-disabled");
    if (!(pastCell instanceof HTMLTableCellElement)) throw new Error("Past review date is missing.");
    await dispatchClick(pastCell);
    await flushReact();
    expect(date.value).toBe("");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await chooseOpenDeadline("2030-09-03", "18", "00");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(false);
    const clear = form.querySelector(".ant-picker-clear");
    if (!(clear instanceof HTMLElement)) throw new Error("Review clear control is missing.");
    await dispatchClick(clear);
    await flushReact();
    expect(date.value).toBe("");
    expect(exactButton(form, "Programează reverificarea").disabled).toBe(true);
    await chooseDeadline(form, "Data reverificării", "2030-09-03", "18", "00");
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

  it("requires a future resume deadline and guards Confirm from duplicate submission", async () => {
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
    const confirm = exactButton(resumeForm, "Confirmă reluarea");
    expect(confirm.disabled).toBe(true);
    expect(apiMocks.transitionTask).not.toHaveBeenCalled();

    await chooseDeadline(resumeForm, "Data noului termen", "2030-08-24", "12", "00");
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
    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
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

    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(2);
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
    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
    await changeValue(resolutionTextarea(openedCard), note);
    await dispatchClick(exactButton(openedCard, "Marchează rezolvat"));
    await flushReact();

    expect(apiMocks.transitionTask).toHaveBeenCalledWith("test-token", taskId, {
      action: "RESOLVE",
      note,
    });
    expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(1);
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

      expect(apiMocks.listTaskAttachments).toHaveBeenCalledTimes(2);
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
