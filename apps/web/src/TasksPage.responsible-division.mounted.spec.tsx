// @vitest-environment jsdom

import type {
  AdminTaskResponsibleDivisionOptionsDto,
  AdminTaskResponsibleDivisionResultDto,
  AuthPrincipal,
  TaskDto,
  TaskStatus,
} from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAttachmentFeatureAvailabilityForTests } from "./attachments/attachment-feature-state";
import { AuthProvider, useAuth } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { TasksPage } from "./TasksPage";
import { ApiError } from "./api";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  decideTaskResumePlan: vi.fn(),
  clarifyBlockedTask: vi.fn(),
  getAttachmentDownload: vi.fn(),
  getMe: vi.fn(),
  getTaskResponsibleDivisionOptions: vi.fn(),
  getTaskResumePlan: vi.fn(),
  getTaskSourceReportAttachmentDownload: vi.fn(),
  initiateTaskAttachment: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
  listTaskAttachments: vi.fn(),
  listTaskBlockageHistory: vi.fn(),
  listTaskOperationalHistory: vi.fn(),
  listTaskSourceReportAttachments: vi.fn(),
  listTasks: vi.fn(),
  reassignTask: vi.fn(),
  reconcileTaskReassignment: vi.fn(),
  scheduleTaskBlockageReview: vi.fn(),
  setTaskResponsibleDivision: vi.fn(),
  transitionTask: vi.fn(),
}));

vi.mock("./reassignment-recovery-store", () => import("./reassignment-recovery-store.test-fixture"));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  checkReleaseCompatibility: async () => true,
  getReleaseCompatibility: () => "ready",
  subscribeReleaseCompatibility: () => () => {},
  decideTaskResumePlan: apiMocks.decideTaskResumePlan,
  clarifyBlockedTask: apiMocks.clarifyBlockedTask,
  getAttachmentDownload: apiMocks.getAttachmentDownload,
  getMe: apiMocks.getMe,
  getTaskResponsibleDivisionOptions: apiMocks.getTaskResponsibleDivisionOptions,
  getTaskResumePlan: apiMocks.getTaskResumePlan,
  getTaskSourceReportAttachmentDownload: apiMocks.getTaskSourceReportAttachmentDownload,
  initiateTaskAttachment: apiMocks.initiateTaskAttachment,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listTaskAttachments: apiMocks.listTaskAttachments,
  listTaskBlockageHistory: apiMocks.listTaskBlockageHistory,
  listTaskOperationalHistory: apiMocks.listTaskOperationalHistory,
  listTaskSourceReportAttachments: apiMocks.listTaskSourceReportAttachments,
  listTasks: apiMocks.listTasks,
  reassignTask: apiMocks.reassignTask,
  reconcileTaskReassignment: apiMocks.reconcileTaskReassignment,
  scheduleTaskBlockageReview: apiMocks.scheduleTaskBlockageReview,
  setTaskResponsibleDivision: apiMocks.setTaskResponsibleDivision,
  transitionTask: apiMocks.transitionTask,
}));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const secondTaskId = "ba7fc747-7a9e-456b-924c-a1d7652fb48c";
const foodId = "20000000-0000-4000-8000-000000000001";
const barId = "20000000-0000-4000-8000-000000000002";
const executive: AuthPrincipal = {
  displayName: "Synthetic Executive",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};
const baseTask: TaskDto = {
  assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
  assigneeName: "Synthetic Staff",
  blockedReviewAt: null,
  code: "BT-TEST-001",
  createdAt: "2026-08-23T00:00:00.000Z",
  description: "Synthetic task for responsible Division verification.",
  dueAt: "2030-08-23T00:00:00.000Z",
  id: taskId,
  locationId,
  seenAt: "2026-08-23T00:00:00.000Z",
  sourceRequestCode: "BR-TEST-001",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  status: "ASSIGNED",
  title: "Synthetic task",
  updatedAt: "2026-08-23T00:00:00.000Z",
};

const foodOption = { code: "FOOD", divisionId: foodId, name: "Bucătărie / Food" };
const barOption = { code: "BAR", divisionId: barId, name: "Bar & Beverages" };

function optionsFor(
  currentTaskId: string,
  overrides: Partial<AdminTaskResponsibleDivisionOptionsDto> = {},
): AdminTaskResponsibleDivisionOptionsDto {
  return {
    currentResponsibleDivision: null,
    locationId,
    options: [foodOption, barOption],
    taskId: currentTaskId,
    ...overrides,
  };
}

function exactButton(container: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === label,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button is missing.`);
  return button;
}

function taskCard(container: HTMLElement, currentTaskId = taskId): HTMLElement {
  const card = container.querySelector(`#task-${currentTaskId}`);
  if (!(card instanceof HTMLElement)) throw new Error("Task card is missing.");
  return card;
}

function divisionPanel(card: ParentNode): HTMLElement {
  const panel = card.querySelector(".responsible-division-panel");
  if (!(panel instanceof HTMLElement)) throw new Error("Responsible Division panel is missing.");
  return panel;
}

function divisionToggle(panel: ParentNode): HTMLButtonElement {
  return panel.querySelector<HTMLButtonElement>(".responsible-division-toggle")!;
}

function divisionMenuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(".responsible-division-menu [role='menuitem']")];
}
function divisionOption(label: string): HTMLElement {
  const option = divisionMenuItems().find(item => item.textContent?.trim() === label);
  if (!option) throw new Error(`Division menu option "${label}" is missing.`);
  return option;
}
async function changeSelect(select: HTMLSelectElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  if (!setter) throw new Error("Select value setter is missing.");
  setter.call(select, value);
  await dispatchEventInAct(select, new Event("change", { bubbles: true }));
  await flushReact();
}
function deadlinePopup(): HTMLElement {
  const popup = document.querySelector(".ant-picker-dropdown");
  if (!(popup instanceof HTMLElement)) throw new Error("Deadline picker popup is missing.");
  return popup;
}
async function chooseDeadline(form: ParentNode, date: string, hour: string, minute: string): Promise<void> {
  const label = Array.from(form.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes("Data termenului"),
  );
  const input = label?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) throw new Error("Deadline input is missing.");
  await dispatchClick(input);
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

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

describe("TasksPage Responsible Division classification", () => {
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
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.reconcileTaskReassignment.mockImplementation((_token, _taskId, input) => Promise.resolve({operationId:input.operationId,state:"ABORTED"}));
    apiMocks.getMe.mockResolvedValue(executive);
    apiMocks.getTaskResponsibleDivisionOptions.mockImplementation(
      (_token: string, currentTaskId: string) => Promise.resolve(optionsFor(currentTaskId)),
    );
    apiMocks.getTaskResumePlan.mockResolvedValue({ canDecide: false, state: "NONE" });
    apiMocks.listAssignableUsers.mockResolvedValue([]);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([]);
    apiMocks.listTaskAttachments.mockResolvedValue([]);
    apiMocks.listTaskBlockageHistory.mockResolvedValue([]);
    apiMocks.listTaskOperationalHistory.mockResolvedValue([]);
    apiMocks.listTaskSourceReportAttachments.mockResolvedValue([]);
    apiMocks.listTasks.mockResolvedValue([baseTask]);
    apiMocks.reassignTask.mockResolvedValue(baseTask);
    apiMocks.scheduleTaskBlockageReview.mockResolvedValue(baseTask);
    apiMocks.transitionTask.mockResolvedValue(baseTask);
    apiMocks.setTaskResponsibleDivision.mockImplementation(
      (_token: string, currentTaskId: string, input: { responsibleDivisionId: string }) => {
        const option = input.responsibleDivisionId === foodId ? foodOption : barOption;
        return Promise.resolve({
          responsibleDivisionCode: option.code,
          responsibleDivisionId: option.divisionId,
          responsibleDivisionName: option.name,
          taskId: currentTaskId,
        });
      },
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
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountTasks(
    principal: AuthPrincipal = executive,
    tasks: TaskDto[] = [baseTask],
  ): Promise<MountedReact> {
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.listTasks.mockResolvedValue(tasks);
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

  async function openTask(mounted: MountedReact, currentTaskId = taskId): Promise<HTMLElement> {
    const card = taskCard(mounted.container, currentTaskId);
    await dispatchClick(exactButton(card, "Deschide taskul"));
    await flushReact();
    await flushReact();
    return taskCard(mounted.container, currentTaskId);
  }

  function prepareFoodClassification(): TaskDto {
    apiMocks.getTaskResponsibleDivisionOptions
      .mockResolvedValueOnce(optionsFor(taskId, {
        currentResponsibleDivision: { active: true, code: foodOption.code, id: foodId, name: foodOption.name },
      }))
      .mockResolvedValue(optionsFor(taskId, {
        currentResponsibleDivision: { active: true, code: barOption.code, id: barId, name: barOption.name },
      }));
    return {
      ...baseTask, responsibleDivisionId: foodId,
      responsibleDivisionCode: foodOption.code, responsibleDivisionName: foodOption.name,
    };
  }

  async function classifyBar(card: HTMLElement): Promise<void> {
    const panel = divisionPanel(card);
    await dispatchClick(divisionToggle(panel));
    await dispatchClick(divisionOption(barOption.name));
    await flushReact();
    await flushReact();
  }

  it("preserves reassignment identity and payload after uncertain failure and remount, then permits a new intentional action",async()=>{
    const current={...baseTask,responsibleDivisionId:foodId};
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([{userId:executive.userId,displayName:'Eligible executor'}]);
    apiMocks.reassignTask.mockRejectedValueOnce(new Error('Network response lost')).mockResolvedValue(current);
    const mounted=await mountTasks(executive,[current]);
    const card=await openTask(mounted),form=card.querySelector<HTMLElement>('.task-reassignment-actions')!;
    await changeSelect(form.querySelector('select')!,executive.userId);
    await chooseDeadline(form,'2031-09-03','18','00');
    await dispatchClick(exactButton(form,'Reatribuie'));await flushReact();
    expect(apiMocks.reassignTask).toHaveBeenCalledTimes(1);
    const original=structuredClone(apiMocks.reassignTask.mock.calls[0]![2]);
    expect(original.operationId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(form.querySelector('select')!.disabled).toBe(true);
    expect(sessionStorage.getItem(`barrels:reassignment:${executive.userId}:${taskId}`)).toContain(original.operationId);
    mountedRoots.splice(mountedRoots.indexOf(mounted),1);await mounted.unmount();
    const remounted=await mountTasks(executive,[current]),secondCard=await openTask(remounted);
    const retryForm=secondCard.querySelector<HTMLElement>('.task-reassignment-actions')!;
    expect(remounted.container.textContent).toContain('Reîncearcă aceeași reatribuire');
    await dispatchClick(exactButton(remounted.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(apiMocks.reassignTask.mock.calls[1]![2]).toEqual(original);
    expect(sessionStorage.getItem(`barrels:reassignment:${executive.userId}:${taskId}`)).toBeNull();
    await changeSelect(retryForm.querySelector('select')!,executive.userId);
    await chooseDeadline(retryForm,'2031-09-03','18','00');
    await dispatchClick(exactButton(retryForm,'Reatribuie'));await flushReact();
    expect(apiMocks.reassignTask.mock.calls[2]![2].operationId).not.toBe(original.operationId);
  });

  const recoveryButton='Verifică rezultatul / anulează dacă nu s-a executat';
  const recoveryKey=`barrels:reassignment:${executive.userId}:${taskId}`;
  function storePending(state?:'COMPLETED'|'ABORTED') {
    const operation={operationId:crypto.randomUUID(),assigneeId:executive.userId,dueAt:'2031-09-03T18:00:00.000Z',...(state?{state}:{})};
    sessionStorage.setItem(recoveryKey,JSON.stringify(operation));return operation;
  }

  it.each([404,405,503,'timeout'] as const)("actual Web transport never downgrades after %s and preserves UNKNOWN across remount",async failure=>{
    const actual=await vi.importActual<typeof import('./api')>('./api');
    apiMocks.reassignTask.mockImplementation(actual.reassignTask);
    apiMocks.reconcileTaskReassignment.mockImplementation(actual.reconcileTaskReassignment);
    const fetchMock=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
      if(init?.method!=='POST')throw new TypeError('Unconfigured mounted read');
      if(failure==='timeout')throw new TypeError('Synthetic timeout');
      return new Response(JSON.stringify({message:'Unsupported synthetic server'}),{status:failure});
    });
    const posts=()=>fetchMock.mock.calls.filter(([,init])=>init?.method==='POST') as Array<[string,RequestInit]>;
    vi.stubGlobal('fetch',fetchMock);
    const original=storePending(),current={...baseTask,status:'RESOLVED' as const};
    const first=await mountTasks(executive,[current]);
    await dispatchClick(exactButton(first.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(posts()).toHaveLength(1);
    if(failure===404||failure===405)expect(first.container.textContent).toContain('Reatribuirea nu poate fi verificată cu versiunea actuală. Datele sunt păstrate. Nu trimite una nouă.');
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
    mountedRoots.splice(mountedRoots.indexOf(first),1);await first.unmount();
    const second=await mountTasks(executive,[current]);
    expect(second.container.querySelector('.task-reassignment-actions')).toBeNull();
    await dispatchClick(exactButton(second.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(posts()).toHaveLength(2);
    const calls=posts();
    for(const [url,init] of calls) {
      expect(url).toMatch(new RegExp(`/requests/tasks/${taskId}/reassign-v19$`));
      expect(JSON.parse(init.body as string)).toMatchObject(original);
    }
    await dispatchClick(exactButton(second.container,recoveryButton));await flushReact();
    expect(posts()).toHaveLength(3);
    expect(posts()[2]![0]).toContain(`/reassignment-operations/${original.operationId}/reconcile`);
    expect(posts().some(([url])=>url.endsWith('/reassign'))).toBe(false);
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
  });

  it("actual v19 Web call discards replay snapshots and reloads the canonical Task",async()=>{
    const actual=await vi.importActual<typeof import('./api')>('./api');
    apiMocks.reassignTask.mockImplementation(actual.reassignTask);
    const fetchMock=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
      if(init?.method!=='POST')throw new TypeError('Unconfigured mounted read');
      return new Response(JSON.stringify({...baseTask,title:'Historical replay'}),{status:201});
    });
    vi.stubGlobal('fetch',fetchMock);
    const original=storePending(),canonical={...baseTask,title:'Canonical current Task',status:'RESOLVED' as const};
    const mounted=await mountTasks(executive,[canonical]);
    await dispatchClick(exactButton(mounted.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    const posts=fetchMock.mock.calls.filter(([,init])=>init?.method==='POST') as Array<[string,RequestInit]>;
    const [url,init]=posts[0]!;
    expect(url).toMatch(/\/reassign-v19$/);expect(JSON.parse(init.body as string)).toMatchObject(original);
    expect(posts).toHaveLength(1);
    expect(apiMocks.listTasks.mock.calls.length).toBeGreaterThan(1);
    expect(mounted.container.textContent).toContain('Canonical current Task');
    expect(mounted.container.textContent).not.toContain('Historical replay');
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("a late unmounted A response cannot remove a newer pending B identity",async()=>{
    const current={...baseTask,responsibleDivisionId:foodId};
    const lateA=deferred<TaskDto>(),pendingB=deferred<TaskDto>();
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([{userId:executive.userId,displayName:'Eligible'}]);
    apiMocks.reassignTask.mockReturnValueOnce(lateA.promise).mockResolvedValueOnce(current).mockReturnValueOnce(pendingB.promise);
    const first=await mountTasks(executive,[current]),firstCard=await openTask(first);
    const firstForm=firstCard.querySelector<HTMLElement>('.task-reassignment-actions')!;
    await changeSelect(firstForm.querySelector('select')!,executive.userId);
    await dispatchClick(exactButton(firstForm,'Reatribuie'));await flushReact();
    const operationA=JSON.parse(sessionStorage.getItem(recoveryKey)!);
    mountedRoots.splice(mountedRoots.indexOf(first),1);await first.unmount();
    const second=await mountTasks(executive,[current]);await openTask(second);
    await dispatchClick(exactButton(second.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
    const secondForm=taskCard(second.container).querySelector<HTMLElement>('.task-reassignment-actions')!;
    await changeSelect(secondForm.querySelector('select')!,executive.userId);
    await dispatchClick(exactButton(secondForm,'Reatribuie'));await flushReact();
    const operationB=JSON.parse(sessionStorage.getItem(recoveryKey)!);
    expect(operationB.operationId).not.toBe(operationA.operationId);
    const reads=apiMocks.listTasks.mock.calls.length;
    lateA.resolve(current);await flushReact();
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(operationB);
    expect(apiMocks.listTasks).toHaveBeenCalledTimes(reads);
    pendingB.resolve(current);await flushReact();
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("definitive rejection stays fenced until explicit ABORTED reconciliation and canonical refresh",async()=>{
    const current={...baseTask,responsibleDivisionId:foodId};
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([{userId:executive.userId,displayName:'Eligible'}]);
    apiMocks.reassignTask.mockRejectedValueOnce(new ApiError('Deadline expired',400));
    const mounted=await mountTasks(executive,[current]),card=await openTask(mounted);
    const form=card.querySelector<HTMLElement>('.task-reassignment-actions')!;
    await changeSelect(form.querySelector('select')!,executive.userId);
    await dispatchClick(exactButton(form,'Reatribuie'));await flushReact();
    const original=JSON.parse(sessionStorage.getItem(recoveryKey)!);
    expect(apiMocks.reassignTask).toHaveBeenCalledTimes(1);
    expect(form.querySelector('select')!.disabled).toBe(true);
    await dispatchClick(exactButton(mounted.container,recoveryButton));await flushReact();
    expect(apiMocks.reconcileTaskReassignment).toHaveBeenCalledWith('test-token',taskId,expect.objectContaining(original));
    expect(apiMocks.listTasks.mock.calls.length).toBeGreaterThan(1);
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
    expect(taskCard(mounted.container).querySelector<HTMLSelectElement>('.task-reassignment-actions select')!.disabled).toBe(false);
    expect(mounted.container.textContent).toContain('anulată în siguranță');
  });

  it.each(['BLOCKED','RESOLVED','ADMIN_CLOSED'] as const)("UNKNOWN and lost reconciliation response survive navigation with a hidden %s form",async status=>{
    const original=storePending(),current={...baseTask,status,responsibleDivisionId:foodId};
    apiMocks.reconcileTaskReassignment.mockRejectedValueOnce(new Error('Response timeout'))
      .mockResolvedValue({operationId:original.operationId,state:'ABORTED'});
    const first=await mountTasks(executive,[current]);
    expect(first.container.querySelector('.task-reassignment-actions')).toBeNull();
    await dispatchClick(exactButton(first.container,recoveryButton));await flushReact();
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
    mountedRoots.splice(mountedRoots.indexOf(first),1);await first.unmount();
    const second=await mountTasks(executive,[current]);
    expect(second.container.querySelector('.task-reassignment-actions')).toBeNull();
    await dispatchClick(exactButton(second.container,recoveryButton));await flushReact();
    expect(apiMocks.reconcileTaskReassignment.mock.calls.map(call=>call[2].operationId)).toEqual([original.operationId,original.operationId]);
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("lost-response replay refreshes canonical resolved state instead of applying its historical Task DTO",async()=>{
    const original=storePending(),current={...baseTask,title:'Canonical current title',status:'RESOLVED' as const,assigneeName:'Canonical executor',updatedAt:'2031-09-03T19:00:00.000Z'};
    apiMocks.reassignTask.mockResolvedValue({...baseTask,title:'Historical title',assigneeName:'Historical executor'});
    const mounted=await mountTasks(executive,[current]);
    await dispatchClick(exactButton(mounted.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(apiMocks.reassignTask).toHaveBeenCalledWith('test-token',taskId,expect.objectContaining(original));
    expect(taskCard(mounted.container).textContent).toContain('Canonical current title');
    expect(taskCard(mounted.container).textContent).not.toContain('Historical title');
    expect(taskCard(mounted.container).textContent).toContain('Rezolvat');
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("a late canonical read cannot overwrite newer authorized Task data or unlock a new intention",async()=>{
    const original=storePending(),late=deferred<TaskDto[]>(),newer={...baseTask,title:'Newer canonical title',status:'RESOLVED' as const};
    const mounted=await mountTasks(executive,[baseTask]);
    apiMocks.listTasks.mockReturnValueOnce(late.promise).mockResolvedValue([newer]);
    apiMocks.reconcileTaskReassignment.mockResolvedValue({operationId:original.operationId,state:'COMPLETED'});
    await dispatchClick(exactButton(mounted.container,recoveryButton));await flushReact();
    await dispatchEventInAct(window,new Event('barrels:task-access-revalidate'));await flushReact();
    late.resolve([baseTask]);await flushReact();
    expect(taskCard(mounted.container).textContent).toContain('Newer canonical title');
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toMatchObject({operationId:original.operationId,state:'COMPLETED'});
    await dispatchClick(exactButton(mounted.container,'Reîncarcă datele curente'));await flushReact();
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("revoked access retains UNKNOWN without leaking operation results or enabling a new submission",async()=>{
    const original=storePending();apiMocks.reconcileTaskReassignment.mockRejectedValue(new ApiError('Forbidden',403));
    const mounted=await mountTasks(executive,[]);
    await dispatchClick(exactButton(mounted.container,recoveryButton));await flushReact();
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
    expect(mounted.container.textContent).toContain('O reatribuire anterioară');
    expect(mounted.container.textContent).not.toContain(baseTask.title);
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
  });

  it("restored terminal hints are reauthorized by the server rather than trusted from browser storage",async()=>{
    const original=storePending('ABORTED');apiMocks.reconcileTaskReassignment.mockRejectedValue(new ApiError('Forbidden',403));
    const mounted=await mountTasks(executive,[]);
    await dispatchClick(exactButton(mounted.container,'Reîncarcă datele curente'));await flushReact();
    expect(apiMocks.reconcileTaskReassignment).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
  });

  it("token refresh permits the same pending identity without stale callbacks releasing a newer in-flight retry",async()=>{
    const original=storePending(),oldResponse=deferred<TaskDto>(),newResponse=deferred<TaskDto>();
    apiMocks.reassignTask.mockReturnValueOnce(oldResponse.promise).mockReturnValueOnce(newResponse.promise);
    function AccessReload(){const auth=useAuth();return createElement('button',{onClick:()=>void auth.reloadAccess()},'Reload access');}
    saveStoredAuthSession(localStorage,{principal:executive,token:'test-token'});
    const mounted=await mountReact(createElement(MemoryRouter,{initialEntries:['/tasks']},
      createElement(AuthProvider,null,createElement('div',null,createElement(AccessReload),createElement(TasksPage)))));
    mountedRoots.push(mounted);await flushReact();await flushReact();
    await dispatchClick(exactButton(mounted.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    saveStoredAuthSession(localStorage,{principal:executive,token:'renewed-token'});
    await dispatchClick(exactButton(mounted.container,'Reload access'));await flushReact();await flushReact();
    expect(exactButton(mounted.container,'Reîncearcă aceeași reatribuire').disabled).toBe(false);
    await dispatchClick(exactButton(mounted.container,'Reîncearcă aceeași reatribuire'));await flushReact();
    expect(apiMocks.reassignTask.mock.calls[1]).toEqual(['renewed-token',taskId,expect.objectContaining(original)]);
    oldResponse.resolve(baseTask);await flushReact();
    expect(exactButton(mounted.container,'Reîncearcă aceeași reatribuire').disabled).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(recoveryKey)!)).toEqual(original);
    newResponse.resolve(baseTask);await flushReact();
    expect(sessionStorage.getItem(recoveryKey)).toBeNull();
  });

  it("updates canonical read-only labels and ignores late Division A eligibility on the same Task", async () => {
    const currentTask = prepareFoodClassification();
    const first = deferred<{ userId: string; displayName: string }[]>();
    const second = deferred<{ userId: string; displayName: string }[]>();
    apiMocks.listAssignmentEligibleAssignees.mockImplementation(
      (_token: string, _location: string, divisionId: string) =>
        divisionId === foodId ? first.promise : second.promise,
    );
    const mounted = await mountTasks(executive, [currentTask]);
    const card = await openTask(mounted);
    const form = card.querySelector<HTMLElement>(".task-reassignment-actions")!;
    expect(card.querySelector(".task-context")?.textContent).toContain("Bucătărie / Food");
    expect(card.querySelector(".task-context")?.textContent).not.toContain("FOOD");
    expect(form.textContent).toContain("Se încarcă executanții eligibili");
    await classifyBar(card);
    expect(card.querySelector(".task-context")?.textContent).toContain("Bar & Beverages");
    expect(card.querySelector(".task-context")?.textContent).not.toContain("BAR");
    expect(card.querySelector(".task-reassignment-actions")).toBe(form);
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationId, foodId], ["test-token", locationId, barId],
    ]);
    second.resolve([{ userId: "bar-user", displayName: "Current Division B user" }]);
    await flushReact();
    await changeSelect(form.querySelector("select")!, "bar-user");
    expect(exactButton(form, "Reatribuie").disabled).toBe(false);
    first.resolve([{ userId: "food-user", displayName: "Stale Division A user" }]);
    await flushReact();
    expect(form.textContent).toContain("Current Division B user");
    expect(form.textContent).not.toContain("Stale Division A user");
    expect(form.querySelector("select")?.value).toBe("bar-user");
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
  });

  it("clears the selected A user on Division change and error, preserves due input, and retries B unselected", async () => {
    const currentTask = prepareFoodClassification();
    const commonUser = { userId: executive.userId, displayName: "Eligible in A and B" };
    apiMocks.listAssignmentEligibleAssignees
      .mockResolvedValueOnce([commonUser])
      .mockRejectedValueOnce(new Error("private backend failure"))
      .mockResolvedValueOnce([commonUser]);
    const mounted = await mountTasks(executive, [currentTask]);
    const card = await openTask(mounted);
    const form = card.querySelector<HTMLElement>(".task-reassignment-actions")!;
    const select = form.querySelector("select")!;
    await changeSelect(select, commonUser.userId);
    await chooseDeadline(form, "2031-09-03", "18", "00");
    expect(exactButton(form, "Reatribuie").disabled).toBe(false);
    await classifyBar(card);
    expect(card.querySelector(".task-reassignment-actions")).toBe(form);
    expect(select.value).toBe("");
    expect(select.disabled).toBe(true);
    expect(form.textContent).not.toContain(commonUser.displayName);
    expect(form.querySelector('[role="alert"]')?.textContent).toContain("nu au putut fi încărcați");
    expect(form.textContent).not.toContain("private backend");
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    await dispatchClick(exactButton(form, "Reatribuie"));
    await dispatchClick(exactButton(form, "Încearcă din nou"));
    await flushReact();
    expect(form.textContent).toContain(commonUser.displayName);
    expect(select.value).toBe("");
    const input = form.querySelector<HTMLInputElement>(".assignment-deadline-picker input");
    expect(input?.value).toBe("03.09.2031 18:00");
    expect(exactButton(form, "Reatribuie").disabled).toBe(true);
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith("test-token", locationId, barId);
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(apiMocks.reassignTask).not.toHaveBeenCalled();
  });

  it("loads options only when an Executive opens the Division selector", async () => {
    const secondTask = { ...baseTask, code: "BT-TEST-002", id: secondTaskId };
    const mounted = await mountTasks(executive, [baseTask, secondTask]);

    expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();

    const card = await openTask(mounted, secondTaskId);
    const panel = divisionPanel(card);
    expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();
    expect(divisionToggle(panel).textContent).toContain("Schimbă divizia");
    await dispatchClick(divisionToggle(panel));

    expect(apiMocks.getTaskResponsibleDivisionOptions).toHaveBeenCalledTimes(1);
    expect(apiMocks.getTaskResponsibleDivisionOptions).toHaveBeenCalledWith(
      "test-token",
      secondTaskId,
    );
    expect(divisionPanel(card).textContent).toContain("Nesetată");
    expect(divisionOption(foodOption.name)).toBeDefined();
    expect(panel.querySelector("select")).toBeNull();
    expect(mounted.container.querySelector(`#task-${taskId}`)).toBeNull();
  });

  it.each([
    ["DIVISION_MANAGER"],
    ["LOCATION_MANAGER"],
    ["STAFF"],
  ] as const)("hides classification controls from %s", async (role) => {
    const principal: AuthPrincipal = { ...executive, roles: [role] };
    const mounted = await mountTasks(principal);
    const card = await openTask(mounted);

    expect(card.querySelector(".responsible-division-panel")).toBeNull();
    expect(apiMocks.getTaskResponsibleDivisionOptions).not.toHaveBeenCalled();
  });

  it("displays an inactive current Division without making it selectable", async () => {
    apiMocks.getTaskResponsibleDivisionOptions.mockResolvedValue(
      optionsFor(taskId, {
        currentResponsibleDivision: {
          active: false,
          code: "OLD",
          id: "20000000-0000-4000-8000-000000000099",
          name: "Divizie istorică",
        },
        options: [foodOption],
      }),
    );
    const mounted = await mountTasks();
    const panel = divisionPanel(await openTask(mounted));

    await dispatchClick(divisionToggle(panel));
    expect(panel.textContent).toContain("Divizie istorică · Inactivă");
    expect(panel.textContent).not.toContain("OLD");
    expect(divisionMenuItems().map(option => option.textContent?.trim())).toEqual(["Bucătărie / Food"]);
    expect(panel.textContent).not.toContain("Neatribuită");
  });

  it("shows the configured empty state without offering a mutation", async () => {
    apiMocks.getTaskResponsibleDivisionOptions.mockResolvedValue(
      optionsFor(taskId, { options: [] }),
    );
    const mounted = await mountTasks();
    const panel = divisionPanel(await openTask(mounted));

    await dispatchClick(divisionToggle(panel));
    expect(divisionOption("Nu există o divizie activă configurată pentru această locație.").getAttribute("aria-disabled")).toBe("true");
    expect(panel.querySelector("select")).toBeNull();
    expect(apiMocks.setTaskResponsibleDivision).not.toHaveBeenCalled();
  });

  it("sets an unassigned Division once with only the selected ID", async () => {
    const mounted = await mountTasks();
    const card = await openTask(mounted);
    const panel = divisionPanel(card);

    await dispatchClick(divisionToggle(panel));
    await dispatchClick(divisionOption(foodOption.name));

    expect(apiMocks.setTaskResponsibleDivision).toHaveBeenCalledExactlyOnceWith("test-token", taskId, {
      responsibleDivisionId: foodId,
    });
    expect(apiMocks.getTaskResponsibleDivisionOptions).toHaveBeenCalledTimes(1);
    expect(divisionToggle(panel).getAttribute("aria-expanded")).toBe("false");
    expect(divisionPanel(card).textContent).toContain("Bucătărie / Food");
    expect(card.querySelector(".task-status")?.textContent).toBe("Așteaptă preluarea");
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledExactlyOnceWith(
      "test-token", locationId, foodId,
    );
  });

  it("saves B immediately, blocks duplicate and concurrent selections, and waits for API confirmation", async () => {
    const currentTask = prepareFoodClassification();
    apiMocks.getTaskResponsibleDivisionOptions.mockResolvedValue(optionsFor(taskId, {
      currentResponsibleDivision: { active: true, code: foodOption.code, id: foodId, name: foodOption.name },
    }));
    const saved = deferred<AdminTaskResponsibleDivisionResultDto>();
    apiMocks.setTaskResponsibleDivision.mockReturnValueOnce(saved.promise);
    const mounted = await mountTasks(executive, [currentTask]);
    const panel = divisionPanel(await openTask(mounted));

    await dispatchClick(divisionToggle(panel));
    await dispatchClick(divisionOption(foodOption.name));
    expect(apiMocks.setTaskResponsibleDivision).not.toHaveBeenCalled();
    await dispatchClick(divisionToggle(panel));
    const option = divisionOption(barOption.name);
    await runInAct(() => {
      option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(divisionToggle(panel).disabled).toBe(true);
    expect(panel.querySelector(".responsible-division-label")?.textContent).toBe(foodOption.name);
    expect(panel.querySelector('[role="status"]')?.textContent).toContain("Se salvează divizia");
    await dispatchClick(divisionToggle(panel));
    expect(apiMocks.setTaskResponsibleDivision).toHaveBeenCalledExactlyOnceWith("test-token", taskId, {
      responsibleDivisionId: barId,
    });

    saved.resolve({
      taskId, responsibleDivisionId: barId, responsibleDivisionCode: barOption.code,
      responsibleDivisionName: barOption.name,
    });
    await flushReact();
    expect(panel.querySelector(".responsible-division-label")?.textContent).toBe(barOption.name);
    expect(panel.querySelector("select")).toBeNull();
    expect(panel.textContent).not.toMatch(/Salvează|Confirmă/);
  });

  it("shows the last confirmed Division when the API rejects the selection", async () => {
    const currentTask = prepareFoodClassification();
    apiMocks.setTaskResponsibleDivision.mockRejectedValueOnce(new ApiError("Denied", 403));
    const mounted = await mountTasks(executive, [currentTask]);
    const panel = divisionPanel(await openTask(mounted));

    await dispatchClick(divisionToggle(panel));
    await dispatchClick(divisionOption(barOption.name));
    expect(panel.querySelector(".responsible-division-label")?.textContent).toBe(foodOption.name);
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain("Nu ai permisiunea");
    expect(divisionToggle(panel).disabled).toBe(false);
    await dispatchClick(divisionToggle(panel));
    expect(divisionOption(foodOption.name)).toBeDefined();
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalledWith("test-token", locationId, barId);
  });

  it.each([
    ["RESOLVED", "Rezolvat"],
    ["ADMIN_CLOSED", "Închis"],
  ] as const)("keeps %s Tasks classifiable without changing lifecycle", async (status, label) => {
    const terminalTask: TaskDto = {
      ...baseTask,
      closureReason: status === "ADMIN_CLOSED" ? "Închidere administrativă" : undefined,
      resolutionNotes: status === "RESOLVED" ? "Rezolvat verificat" : undefined,
      status: status as TaskStatus,
    };
    const mounted = await mountTasks(executive, [terminalTask]);
    const card = await openTask(mounted);
    const panel = divisionPanel(card);

    await dispatchClick(divisionToggle(panel));
    await dispatchClick(divisionOption(foodOption.name));
    await flushReact();
    await flushReact();

    expect(card.querySelector(".task-status")?.textContent).toBe(label);
    expect(card.textContent).not.toContain("Începe lucrul");
    expect(divisionPanel(card).textContent).toContain("Bucătărie / Food");
  });

  it("keeps Task B isolated when Task A options resolve last", async () => {
    const first = deferred<AdminTaskResponsibleDivisionOptionsDto>();
    const second = deferred<AdminTaskResponsibleDivisionOptionsDto>();
    const secondTask = { ...baseTask, code: "BT-TEST-002", id: secondTaskId };
    apiMocks.getTaskResponsibleDivisionOptions.mockImplementation(
      (_token: string, currentTaskId: string) =>
        currentTaskId === taskId ? first.promise : second.promise,
    );
    const mounted = await mountTasks(executive, [baseTask, secondTask]);

    const firstCard = await openTask(mounted, taskId);
    await dispatchClick(divisionToggle(divisionPanel(firstCard)));
    await dispatchClick(firstCard.querySelector('button[aria-label="Înapoi"]')!);
    const secondCard = await openTask(mounted, secondTaskId);
    await dispatchClick(divisionToggle(divisionPanel(secondCard)));
    second.resolve(
      optionsFor(secondTaskId, {
        currentResponsibleDivision: {
          active: true,
          code: "B",
          id: barId,
          name: "Divizia B",
        },
      }),
    );
    await flushReact();
    expect(divisionPanel(taskCard(mounted.container, secondTaskId)).textContent).toContain(
      "Divizia B",
    );

    first.resolve(
      optionsFor(taskId, {
        currentResponsibleDivision: {
          active: true,
          code: "A",
          id: foodId,
          name: "Divizia A",
        },
      }),
    );
    await flushReact();

    const visibleSecond = taskCard(mounted.container, secondTaskId);
    expect(visibleSecond.classList.contains("focused-task")).toBe(true);
    expect(divisionPanel(visibleSecond).textContent).toContain("Divizia B");
    expect(divisionPanel(visibleSecond).textContent).not.toContain("B —");
    expect(divisionPanel(visibleSecond).textContent).not.toContain("Divizia A");
  });
});
