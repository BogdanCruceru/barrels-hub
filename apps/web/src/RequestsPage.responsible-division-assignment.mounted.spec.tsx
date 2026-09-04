// @vitest-environment jsdom

import type { AuthPrincipal, DirectoryUserDto, WorkRequestDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { RequestsPage } from "./RequestsPage";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  assignRequest: vi.fn(),
  decideAssignment: vi.fn(),
  getMe: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentDivisionOptions: vi.fn(),
  listInbox: vi.fn(),
  listManagerNotifications: vi.fn(),
  listTasks: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  assignRequest: apiMocks.assignRequest,
  decideAssignment: apiMocks.decideAssignment,
  getMe: apiMocks.getMe,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listInbox: apiMocks.listInbox,
  listManagerNotifications: apiMocks.listManagerNotifications,
  listTasks: apiMocks.listTasks,
}));

vi.mock("./attachments/AttachmentPanel", () => ({
  AttachmentPanel: () => createElement("div", null, "Fotografii test"),
}));

const locationA = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const locationB = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const requestA = "84f652d3-12c0-4e31-8373-1a4785fb58e1";
const requestB = "84f652d3-12c0-4e31-8373-1a4785fb58e2";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
const divisionA = "20000000-0000-4000-8000-000000000001";
const divisionB = "20000000-0000-4000-8000-000000000002";
const manager: AuthPrincipal = {
  displayName: "Synthetic Manager",
  locationIds: [locationA, locationB],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};
const assignee: DirectoryUserDto = {
  displayName: "Synthetic Operator",
  id: assigneeId,
  locationIds: [locationA, locationB],
  roles: ["STAFF"],
};

function assignmentRequest(id: string, locationId: string): WorkRequestDto {
  return {
    code: `BR-${id.slice(-2)}`,
    createdAt: "2026-09-04T00:00:00.000Z",
    description: "Synthetic request",
    id,
    kind: "PROBLEM_REPORT",
    locationId,
    reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
    status: "AWAITING_TRIAGE",
    title: `Request ${id.slice(-2)}`,
    updatedAt: "2026-09-04T00:00:00.000Z",
  };
}

function pendingProposal(item: WorkRequestDto): WorkRequestDto {
  return {
    ...item,
    assignmentProposal: {
      id: "5b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
      proposedAssigneeId: assigneeId,
      proposedAssigneeName: assignee.displayName,
      proposedAt: "2026-09-04T00:30:00.000Z",
      proposedById: item.reporterId,
      reason: "Synthetic recommendation",
      status: "PENDING",
    },
  };
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function exactButton(container: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${text} button is missing.`);
  return button;
}

function labelSelect(container: ParentNode, text: string): HTMLSelectElement {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(text),
  );
  const select = label?.querySelector("select");
  if (!(select instanceof HTMLSelectElement)) throw new Error(`${text} select is missing.`);
  return select;
}

async function changeValue(control: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype =
    control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(control, new Event("change", { bubbles: true }));
  await flushReact();
}

describe("RequestsPage new Task Responsible Division assignment", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    saveStoredAuthSession(localStorage, { principal: manager, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(manager);
    apiMocks.listAssignableUsers.mockResolvedValue([assignee]);
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "TECHNICAL", divisionId: divisionA, name: "Întreținere / Tehnic" },
    ]);
    apiMocks.listManagerNotifications.mockResolvedValue([]);
    apiMocks.listTasks.mockResolvedValue([]);
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    localStorage.clear();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
  });

  async function mountPage(
    items: WorkRequestDto[],
    principal: AuthPrincipal = manager,
  ): Promise<MountedReact> {
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.listInbox.mockResolvedValue(items);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    for (let index = 0; index < 6; index += 1) await flushReact();
    return mounted;
  }

  it("caches options by Location while preserving Division Manager assignment access", async () => {
    const divisionManager: AuthPrincipal = { ...manager, roles: ["DIVISION_MANAGER"] };
    const mounted = await mountPage(
      [assignmentRequest(requestA, locationA), assignmentRequest(requestB, locationA)],
      divisionManager,
    );

    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledTimes(1);
    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledWith("test-token", locationA);
    expect(mounted.container.querySelectorAll(".assignment-panel")).toHaveLength(2);
    expect(mounted.container.textContent).toContain("TECHNICAL — Întreținere / Tehnic");
  });

  it("keeps late Division responses bound to the correct request and Location", async () => {
    const oldResponse = deferred<Array<{ code: string; divisionId: string; name: string }>>();
    const currentResponse = deferred<Array<{ code: string; divisionId: string; name: string }>>();
    apiMocks.listAssignmentDivisionOptions.mockImplementation(
      (_token: string, locationId: string) =>
        locationId === locationA ? oldResponse.promise : currentResponse.promise,
    );
    const mounted = await mountPage([
      assignmentRequest(requestA, locationA),
      assignmentRequest(requestB, locationB),
    ]);
    const articleA = mounted.container.querySelector(`#request-${requestA}`);
    const articleB = mounted.container.querySelector(`#request-${requestB}`);
    if (!(articleA instanceof HTMLElement) || !(articleB instanceof HTMLElement)) {
      throw new Error("Request cards are missing.");
    }

    currentResponse.resolve([{ code: "FOOD", divisionId: divisionB, name: "Current B" }]);
    await flushReact();
    expect(articleB.textContent).toContain("FOOD — Current B");
    expect(articleA.textContent).not.toContain("Current B");

    oldResponse.resolve([{ code: "TECHNICAL", divisionId: divisionA, name: "Late A" }]);
    await flushReact();
    expect(articleA.textContent).toContain("TECHNICAL — Late A");
    expect(articleB.textContent).not.toContain("Late A");
  });

  it("keeps REJECT independent from Division selection and omits it from the payload", async () => {
    const item = pendingProposal(assignmentRequest(requestA, locationA));
    apiMocks.decideAssignment.mockResolvedValue(item);
    const mounted = await mountPage([item]);
    const panel = mounted.container.querySelector(".assignment-panel");
    if (!(panel instanceof HTMLElement)) throw new Error("Assignment panel is missing.");
    const textarea = panel.querySelector("textarea");
    if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("Reject reason is missing.");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      textarea,
      "Nu se aprobă.",
    );
    await dispatchEventInAct(textarea, new Event("input", { bubbles: true }));
    await dispatchClick(exactButton(panel, "Respinge recomandarea"));
    await flushReact();

    expect(apiMocks.decideAssignment).toHaveBeenCalledWith("test-token", requestA, {
      action: "REJECT",
      reason: "Nu se aprobă.",
    });
    expect(JSON.stringify(apiMocks.decideAssignment.mock.calls[0]?.[2])).not.toContain(
      "responsibleDivisionId",
    );
  });

  it("blocks empty and failed option states with safe messages", async () => {
    apiMocks.listAssignmentDivisionOptions.mockResolvedValueOnce([]);
    const empty = await mountPage([assignmentRequest(requestA, locationA)]);
    expect(empty.container.textContent).toContain(
      "Nu există o divizie activă configurată pentru această locație.",
    );
    expect(exactButton(empty.container, "Atribuie direct").disabled).toBe(true);

    apiMocks.listAssignmentDivisionOptions.mockRejectedValueOnce(new Error("raw failure"));
    const failed = await mountPage([assignmentRequest(requestB, locationB)]);
    expect(failed.container.textContent).toContain(
      "Diviziile disponibile nu au putut fi încărcate. Încearcă din nou.",
    );
    expect(failed.container.textContent).not.toContain("raw failure");
    expect(exactButton(failed.container, "Atribuie direct").disabled).toBe(true);
  });

  it("clears and reloads a Division rejected by backend active-state validation", async () => {
    apiMocks.assignRequest.mockRejectedValue(
      new ApiError("raw domain detail", 409, "responsible_division_mapping_inactive"),
    );
    const mounted = await mountPage([assignmentRequest(requestA, locationA)]);
    const panel = mounted.container.querySelector(".assignment-panel");
    if (!(panel instanceof HTMLElement)) throw new Error("Assignment panel is missing.");
    const date = panel.querySelector('input[type="date"]');
    if (!(date instanceof HTMLInputElement)) throw new Error("Deadline date is missing.");
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(panel, "Atribuie responsabil"), assigneeId);
    await changeValue(date, "2030-09-03");
    await changeValue(labelSelect(panel, "Ora"), "18");
    await dispatchClick(exactButton(panel, "Atribuie direct"));
    await flushReact();
    await flushReact();

    expect(panel.textContent).toContain(
      "Divizia selectată nu mai este disponibilă pentru această locație. Reîncarcă opțiunile și încearcă din nou.",
    );
    expect(labelSelect(panel, "Divizie responsabilă").value).toBe("");
    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledTimes(2);
  });
});
