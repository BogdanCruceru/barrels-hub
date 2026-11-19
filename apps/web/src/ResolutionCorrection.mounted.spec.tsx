// @vitest-environment jsdom
import type { AuthPrincipal, ManagerNotificationDto, TaskConversationDto, TaskConversationMessageDto, TaskDto } from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { ResolutionVerification } from "./RequestsPage";
import { dispatchClick, enableReactActEnvironment, flushReact, mountReact, runInAct, type MountedReact } from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  verifyTaskResolution: vi.fn(), getTaskFollowUpOptions: vi.fn(), listTasks: vi.fn(), getTaskConversation: vi.fn(),
}));
vi.mock("./api", async original => ({ ...await original<typeof import("./api")>(), ...mocks }));

const principal: AuthPrincipal = { userId: "manager", displayName: "Manager", roles: ["LOCATION_MANAGER"], locationIds: ["location"] };
const resolutionAt = "2026-10-03T09:00:00.000Z";
const notification: ManagerNotificationDto = { id: "notification", taskId: "task", taskCode: "BT-1", requestId: "request", requestCode: "BR-1",
  assigneeId: "executor", assigneeName: "Executant", locationId: "location", taskStatus: "RESOLVED", taskUpdatedAt: resolutionAt,
  createdAt: resolutionAt, title: "Problemă", message: "Rezolvare", read: false, type: "TASK_RESOLVED" };
const task: TaskDto = { id: notification.taskId, code: notification.taskCode, title: notification.title, description: "Descriere",
  sourceRequestId: notification.requestId, sourceRequestCode: notification.requestCode, assigneeId: "executor", assigneeName: "Executant",
  locationId: notification.locationId, status: "RESOLVED", createdAt: "2026-10-01T09:00:00.000Z", updatedAt: resolutionAt, resolvedAt: resolutionAt, blockedReviewAt: null };
const own: TaskConversationMessageDto = { id: "own", authorId: principal.userId, authorName: principal.displayName,
  text: "Verifică etanșarea.\nRepetă proba.", sentAt: "2026-10-03T09:02:00.000Z" };
const page = (messages: TaskConversationMessageDto[], nextBefore: string | null = null): TaskConversationDto => ({ messages, nextBefore, unreadCount: 0 });
let mounted: MountedReact | undefined, restore: () => void;
const decided = vi.fn<(taskId: string, decision: "CLOSED" | "REOPENED") => void>();
const openConversation = vi.fn<() => void>();

beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, media: "", addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() })));
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] });
  mocks.listTasks.mockResolvedValue([task]);
  mocks.getTaskConversation.mockResolvedValue(page([own]));
  mocks.verifyTaskResolution.mockResolvedValue({ ...task, status: "IN_PROGRESS", managerDecision: "REOPENED" });
  decided.mockReset();
  openConversation.mockReset();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  restore();
});
function review(current = notification, viewer = principal) {
  return createElement(ResolutionVerification, { notification: current, principal: viewer, token: "test", onDecision: decided, onOpenConversation: openConversation });
}
function button(root: ParentNode, label: string): HTMLButtonElement {
  const element = [...root.querySelectorAll("button")].find(node => node.textContent?.trim() === label);
  if (!(element instanceof HTMLButtonElement)) throw new Error(`Missing button: ${label}`);
  return element;
}
function modal(): HTMLElement {
  const root = document.querySelector(".task-correction-modal");
  if (!(root instanceof HTMLElement)) throw new Error("Correction dialog is missing");
  return root;
}
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await flushReact();
}
async function open(): Promise<void> {
  await dispatchClick(button(mounted!.container, "Solicită corectare"));
  await settle();
}
async function choose(id = own.id): Promise<void> {
  const radio = [...modal().querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(input => input.value === id);
  if (!radio) throw new Error("Missing eligible message");
  await runInAct(() => radio.click());
  await settle();
}
async function confirm(): Promise<void> {
  await dispatchClick(button(modal(), "Confirmă redeschiderea"));
  await settle();
}

describe("Conversation-based resolution correction", () => {
  it("keeps Inbox confirm-close and its existing request unchanged", async () => {
    mocks.verifyTaskResolution.mockResolvedValue({ id: task.id, managerDecision: "CLOSED" });
    mounted = await mountReact(review());
    await dispatchClick(button(mounted.container, "Confirmă și închide"));
    await settle();
    expect(mocks.verifyTaskResolution).toHaveBeenCalledWith("test", task.id, { action: "CONFIRM_CLOSE", reason: undefined });
    expect(mocks.getTaskConversation).not.toHaveBeenCalled();
    expect(decided).toHaveBeenCalledWith(task.id, "CLOSED");
  });

  it("removes the separate instruction field and provides direct conversation access", async () => {
    mounted = await mountReact(review());
    expect(mounted.container.querySelector("textarea")).toBeNull();
    expect(mounted.container.textContent).not.toContain("Instrucțiune de corectare");
    await dispatchClick(button(mounted.container, "Deschide conversația"));
    expect(openConversation).toHaveBeenCalledTimes(1);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it.each([
    { scenario: "no message", messages: [] as TaskConversationMessageDto[] },
    { scenario: "only wrong-author or previous-cycle messages", messages: [
      { ...own, id: "executor", authorId: "executor", text: "Mesajul executantului" },
      { ...own, id: "old", sentAt: "2026-10-03T08:01:00.000Z", text: "O instrucțiune din ciclul anterior" },
      { ...own, id: "other", authorId: "other-manager", text: "Mesajul altui manager" },
      { ...own, id: "boundary", sentAt: resolutionAt, text: "Mesaj cu timestamp ambiguu" },
    ] },
  ])("explains an empty eligible list and never submits ($scenario)", async ({ messages }) => {
    mocks.getTaskConversation.mockResolvedValue(page(messages));
    mounted = await mountReact(review());
    await open();
    expect(modal().textContent).toContain("Nu există o instrucțiune eligibilă");
    expect(modal().querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    await dispatchClick(button(modal(), "Deschide conversația"));
    expect(openConversation).toHaveBeenCalledTimes(1);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("requires explicitly selecting the desired own current message, previews the exact reason and submits once", async () => {
    const laterOwn = { ...own, id: "later", text: "Mulțumesc, am văzut fotografia.", sentAt: "2026-10-03T09:03:00.000Z" };
    mocks.getTaskConversation.mockResolvedValue(page([
      { ...own, id: "old", sentAt: "2026-10-03T08:00:00.000Z", text: "VECHI" },
      own, laterOwn, { ...laterOwn, id: "executor", authorId: "executor", text: "EXECUTANT" },
    ]));
    mounted = await mountReact(review());
    await open();
    expect(modal().querySelectorAll('input[type="radio"]')).toHaveLength(2);
    expect(modal().querySelector('input[type="radio"]:checked')).toBeNull();
    expect(modal().textContent).not.toContain("VECHI");
    expect(modal().textContent).not.toContain("EXECUTANT");
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(button(mounted.container, "Confirmă și închide").disabled).toBe(true);
    await choose();
    expect(modal().querySelector(".task-correction-reason")?.textContent).toContain(own.text);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
    const submit = button(modal(), "Confirmă redeschiderea");
    await runInAct(() => { submit.click(); submit.click(); });
    await settle();
    expect(mocks.verifyTaskResolution).toHaveBeenCalledTimes(1);
    expect(mocks.verifyTaskResolution).toHaveBeenCalledWith("test", task.id, {
      action: "REOPEN", reason: own.text, expectedTaskUpdatedAt: task.updatedAt, idempotencyKey: expect.any(String),
    });
    expect(decided).toHaveBeenCalledWith(task.id, "REOPENED");
  });

  it("supports older eligible pages but stops at the resolution boundary", async () => {
    mocks.getTaskConversation.mockResolvedValueOnce(page([
      { ...own, id: "latest-executor", authorId: "executor", sentAt: "2026-10-03T09:03:00.000Z" },
    ], "cursor")).mockResolvedValueOnce(page([
      { ...own, id: "old", text: "Pagina veche", sentAt: "2026-10-03T08:00:00.000Z" }, own,
    ], "earlier"));
    mounted = await mountReact(review());
    await open();
    await dispatchClick(button(modal(), "Mesaje mai vechi"));
    await settle();
    expect(mocks.getTaskConversation.mock.calls[1]?.slice(0, 4)).toEqual(["test", task.id, true, "cursor"]);
    expect(modal().querySelectorAll('input[type="radio"]')).toHaveLength(1);
    expect(modal().querySelector('input[type="radio"]:checked')).toBeNull();
    expect(modal().textContent).not.toContain("Pagina veche");
    expect([...modal().querySelectorAll("button")].some(node => node.textContent === "Mesaje mai vechi")).toBe(false);
  });

  it("cancellation never opens the Task", async () => {
    mounted = await mountReact(review());
    await open(); await choose();
    await dispatchClick(button(modal(), "Anulează"));
    await settle();
    expect(document.querySelector(".task-correction-modal")).toBeNull();
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
    expect(decided).not.toHaveBeenCalled();
  });

  it.each([
    { scenario: "absent", tasks: [] }, { scenario: "in progress", tasks: [{ ...task, status: "IN_PROGRESS" }] },
    { scenario: "closed", tasks: [{ ...task, managerDecision: "CLOSED" }] },
    { scenario: "new version", tasks: [{ ...task, updatedAt: "2026-10-03T09:30:00.000Z" }] },
    { scenario: "missing resolution timestamp", tasks: [{ ...task, resolvedAt: undefined }] },
  ])("fails closed when the viewed resolution is no longer identifiable ($scenario)", async ({ tasks }) => {
    mocks.listTasks.mockResolvedValue(tasks);
    mounted = await mountReact(review());
    await open();
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(mocks.getTaskConversation).not.toHaveBeenCalled();
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("handles revoked conversation access on opening without showing text", async () => {
    mocks.getTaskConversation.mockRejectedValue(new ApiError("Nu mai ai acces.", 404));
    mounted = await mountReact(review());
    await open();
    expect(modal().textContent).toContain("nu mai ai acces");
    expect(modal().textContent).not.toContain(own.text);
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("rechecks chat access on confirmation and clears the selection on denial", async () => {
    mocks.getTaskConversation.mockResolvedValueOnce(page([own])).mockRejectedValueOnce(new ApiError("Nu mai ai acces.", 403));
    mounted = await mountReact(review());
    await open(); await choose(); await confirm();
    expect(modal().textContent).toContain("nu mai ai acces");
    expect(modal().textContent).not.toContain(own.text);
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("does not submit an old resolution after an intervening Task refresh", async () => {
    mounted = await mountReact(review());
    await open(); await choose();
    await mounted.rerender(review({ ...notification, taskUpdatedAt: "2026-10-03T09:05:00.000Z" }));
    await settle();
    expect(modal().textContent).toContain("nu mai este curentă");
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it("rechecks the captured version after a delayed access read", async () => {
    let complete!: (value: TaskConversationDto) => void;
    mocks.getTaskConversation.mockResolvedValueOnce(page([own]))
      .mockReturnValueOnce(new Promise<TaskConversationDto>(resolve => { complete = resolve; }));
    mounted = await mountReact(review());
    await open(); await choose();
    await dispatchClick(button(modal(), "Confirmă redeschiderea"));
    await mounted.rerender(review({ ...notification, taskUpdatedAt: "2026-10-03T09:10:00.000Z" }));
    await runInAct(() => complete(page([])));
    await settle();
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
    expect(modal().textContent).toContain("nu mai este curentă");
  });

  it("does not dispatch a correction after the viewer changes during access verification", async () => {
    let complete!: (value: TaskConversationDto) => void;
    mocks.getTaskConversation.mockResolvedValueOnce(page([own]))
      .mockReturnValueOnce(new Promise<TaskConversationDto>(resolve => { complete = resolve; }));
    mounted = await mountReact(review());
    await open(); await choose();
    await dispatchClick(button(modal(), "Confirmă redeschiderea"));
    await mounted.rerender(review(notification, { ...principal, userId: "new-manager" }));
    await runInAct(() => complete(page([])));
    await settle();
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
    expect(document.querySelector(".task-correction-modal")).toBeNull();
    expect(mounted.container.textContent).not.toContain(own.text);
  });

  it.each([
    { ...notification, id: "new-resolution-notification" },
    { ...notification, assigneeId: "new-assignee" },
  ])("discards the previous selection when the review or assignee changes (%j)", async next => {
    mounted = await mountReact(review());
    await open(); await choose();
    await mounted.rerender(review(next));
    await settle();
    expect(document.querySelector(".task-correction-modal")).toBeNull();
    expect(mocks.verifyTaskResolution).not.toHaveBeenCalled();
  });

  it.each([403, 404, 409])("does not report a successful correction when the authoritative verification fails (%i)", async status => {
    mocks.verifyTaskResolution.mockRejectedValueOnce(new ApiError("Decizie refuzată", status));
    mounted = await mountReact(review());
    await open(); await choose(); await confirm();
    expect(mocks.verifyTaskResolution).toHaveBeenCalledTimes(1);
    expect(decided).not.toHaveBeenCalled();
    expect(button(modal(), "Confirmă redeschiderea").disabled).toBe(true);
    expect(modal().querySelector(".task-correction-reason")).toBeNull();
  });

  it("retains the exact retry key and reason after an ambiguous response and refresh", async () => {
    mocks.verifyTaskResolution.mockRejectedValueOnce(new Error("Conexiune întreruptă"))
      .mockResolvedValueOnce({ id: task.id, managerDecision: "REOPENED" });
    mounted = await mountReact(review());
    await open(); await choose(); await confirm();
    expect(modal().textContent).toContain("Redeschiderea nu este confirmată");
    const first = mocks.verifyTaskResolution.mock.calls[0]![2];
    await mounted.rerender(review({ ...notification, taskUpdatedAt: "2026-10-03T09:01:00.000Z" }));
    await dispatchClick(button(modal(), "Reîncearcă aceeași corectare"));
    await settle();
    expect(mocks.verifyTaskResolution.mock.calls[1]![2]).toEqual(first);
    expect(first).toMatchObject({ action: "REOPEN", reason: own.text, expectedTaskUpdatedAt: task.updatedAt, idempotencyKey: expect.any(String) });
    expect(decided).toHaveBeenCalledWith(task.id, "REOPENED");
  });

  it("retains the same explicitly confirmed instruction after closing and reopening an uncertain dialog", async () => {
    mocks.verifyTaskResolution.mockRejectedValueOnce(new Error("Conexiune întreruptă"))
      .mockResolvedValueOnce({ id: task.id, managerDecision: "REOPENED" });
    mounted = await mountReact(review());
    await open(); await choose(); await confirm();
    const first = mocks.verifyTaskResolution.mock.calls[0]![2];
    await dispatchClick(button(modal(), "Anulează"));
    await settle();
    await open();
    expect(modal().querySelector(".task-correction-reason")?.textContent).toContain(own.text);
    expect(modal().querySelector('input[type="radio"]')).toBeNull();
    await dispatchClick(button(modal(), "Reîncearcă aceeași corectare"));
    await settle();
    expect(mocks.verifyTaskResolution.mock.calls[1]![2]).toEqual(first);
  });

  it("keeps self-REOPEN unavailable, including for Executive", async () => {
    mounted = await mountReact(review(notification, { ...principal, userId: "executor", roles: ["EXECUTIVE_MANAGER"] }));
    expect(mounted.container.textContent).not.toContain("Solicită corectare");
    expect(mounted.container.textContent).toContain("Confirmă și închide");
  });
});
