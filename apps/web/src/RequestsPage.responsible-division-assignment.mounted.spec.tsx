// @vitest-environment jsdom

import type { AuthPrincipal, DirectoryUserDto, WorkRequestDto } from "@barrels/contracts";
import { createElement, type ChangeEvent } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { RequestsPage } from "./RequestsPage";
import type { TaskDeadlineParts } from "./TaskDeadlinePicker";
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
  listAssignmentEligibleAssignees: vi.fn(),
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
  listRequestAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listInbox: apiMocks.listInbox,
  listManagerNotifications: apiMocks.listManagerNotifications,
  listTasks: apiMocks.listTasks,
}));

vi.mock("./TaskDeadlinePicker", () => {
  function MockTaskDeadlinePicker({
    disabled,
    onClear,
    onConfirm,
    value,
  }: {
    disabled?: boolean;
    onClear(): void;
    onConfirm(value: TaskDeadlineParts): void;
    value: TaskDeadlineParts;
  }): React.JSX.Element {
    function update(event: ChangeEvent<HTMLInputElement>): void {
      const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(event.currentTarget.value);
      if (!match) throw new Error("Malformed deadline test value.");
      const [, date, hour, minute] = match;
      if (date === undefined || hour === undefined || minute === undefined) {
        throw new Error("Deadline test value is missing a required capture group.");
      }
      onConfirm({ date, hour, minute });
    }

    return createElement(
      "div",
      { className: "assignment-deadline-picker", "data-minute": value.minute },
      createElement("input", {
        "aria-label": "Termen",
        disabled,
        onChange: update,
        value: value.date ? `${value.date} ${value.hour}:${value.minute}` : "",
      }),
      createElement("button", { disabled, onClick: onClear, type: "button" }, "Curăță termenul"),
    );
  }

  return { TaskDeadlinePicker: MockTaskDeadlinePicker };
});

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
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { displayName: assignee.displayName, userId: assigneeId },
    ]);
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

  function panelFor(container: HTMLElement, id = requestA): HTMLElement {
    const panel = container.querySelector(`#request-${id} .assignment-panel`);
    if (!(panel instanceof HTMLElement)) throw new Error("Assignment panel is missing.");
    return panel;
  }

  async function fillDeadline(panel: HTMLElement): Promise<void> {
    const deadline = panel.querySelector('.assignment-deadline-picker input[aria-label="Termen"]');
    if (!(deadline instanceof HTMLInputElement)) throw new Error("Deadline picker is missing.");
    await changeValue(deadline, "2030-09-03 18:00");
  }

  function twoDivisions(): void {
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "DINING", divisionId: divisionA, name: "Sala de mese" },
      { code: "TECHNICAL", divisionId: divisionB, name: "Întreținere / Tehnic" },
    ]);
  }

  it("loads eligible users only after Division and submits the exact request-scoped direct pair", async () => {
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "INTERNAL_CUSTOM", divisionId: divisionA, name: "Divizie nouă / Custom" },
    ]);
    const item = assignmentRequest(requestA, locationA);
    apiMocks.assignRequest.mockResolvedValue(item);
    const { container } = await mountPage([item]);
    const panel = panelFor(container);
    expect(Array.from(labelSelect(panel, "Divizie responsabilă").options).slice(1)
      .map((option) => [option.value, option.textContent]))
      .toEqual([[divisionA, "Divizie nouă / Custom"]]);
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(labelSelect(panel, "Executant").disabled).toBe(true);
    const labels = Array.from(panel.querySelectorAll("label"), (label) =>
      label.childNodes[0]?.textContent?.trim(),
    );
    expect(labels.indexOf("Divizie responsabilă")).toBeLessThan(labels.indexOf("Executant"));
    expect(labels.indexOf("Executant")).toBeLessThan(labels.indexOf("Termen"));
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledWith(
      "test-token",
      locationA,
      divisionA,
    );
    await changeValue(labelSelect(panel, "Executant"), assigneeId);
    await fillDeadline(panel);
    await dispatchClick(exactButton(panel, "Atribuie direct"));
    await flushReact();
    expect(apiMocks.assignRequest).toHaveBeenCalledWith("test-token", requestA, {
      assigneeId,
      responsibleDivisionId: divisionA,
      dueAt: new Date("2030-09-03T18:00").toISOString(),
    });
  });

  it("APPROVE keeps the proposed assignee read-only and never sends assigneeId", async () => {
    const item = pendingProposal(assignmentRequest(requestA, locationA));
    apiMocks.decideAssignment.mockResolvedValue(item);
    const { container } = await mountPage([item]);
    const panel = panelFor(container);
    expect(
      Array.from(panel.querySelectorAll("select option")).some(
        (option) => (option as HTMLOptionElement).value === assigneeId,
      ),
    ).toBe(false);
    expect(panel.querySelector(".proposal-summary")?.textContent).toContain(assignee.displayName);
    await fillDeadline(panel);
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(true);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(false);
    await dispatchClick(exactButton(panel, "Aprobă atribuirea"));
    await flushReact();
    expect(apiMocks.decideAssignment).toHaveBeenCalledTimes(1);
    expect(apiMocks.decideAssignment).toHaveBeenCalledWith("test-token", requestA, {
      action: "APPROVE",
      responsibleDivisionId: divisionA,
      dueAt: new Date("2030-09-03T18:00").toISOString(),
    });
    expect(apiMocks.decideAssignment.mock.calls[0]?.[2]).not.toHaveProperty("assigneeId");
  });

  it("blocks APPROVE with zero submit when the proposed assignee is not eligible", async () => {
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: manager.userId, displayName: manager.displayName },
    ]);
    const { container } = await mountPage([
      pendingProposal(assignmentRequest(requestA, locationA)),
    ]);
    const panel = panelFor(container);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await fillDeadline(panel);
    expect(panel.textContent).toContain(
      "Executantul propus nu este eligibil pentru divizia selectată. Folosește «Modifică» pentru a alege alt executant.",
    );
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(true);
    await dispatchClick(exactButton(panel, "Aprobă atribuirea"));
    expect(apiMocks.decideAssignment).not.toHaveBeenCalled();
    expect(apiMocks.assignRequest).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
  });

  it("recalculates proposed-assignee eligibility when Division changes and ignores the late old list", async () => {
    twoDivisions();
    const old = deferred<Array<{ userId: string; displayName: string }>>();
    const current = deferred<Array<{ userId: string; displayName: string }>>();
    apiMocks.listAssignmentEligibleAssignees.mockImplementation(
      (_token: string, _location: string, division: string) =>
        division === divisionA ? old.promise : current.promise,
    );
    const { container } = await mountPage([
      pendingProposal(assignmentRequest(requestA, locationA)),
    ]);
    const panel = panelFor(container);
    await fillDeadline(panel);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionB);
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(true);
    current.resolve([{ userId: manager.userId, displayName: manager.displayName }]);
    await flushReact();
    old.resolve([{ userId: assigneeId, displayName: assignee.displayName }]);
    await flushReact();
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(true);
    expect(panel.textContent).toContain("Executantul propus nu este eligibil");
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(false);
    expect(panel.textContent).not.toContain("Executantul propus nu este eligibil");
    expect(apiMocks.decideAssignment).not.toHaveBeenCalled();
  });

  it("CHANGE selects a different eligible assignee and submits only the final Division pair", async () => {
    twoDivisions();
    const item = pendingProposal(assignmentRequest(requestA, locationA));
    apiMocks.decideAssignment.mockResolvedValue(item);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: manager.userId, displayName: manager.displayName },
    ]);
    const { container } = await mountPage([item]);
    const panel = panelFor(container);
    await dispatchClick(exactButton(panel, "Modifică"));
    const labels = Array.from(panel.querySelectorAll("label"), (label) => label.textContent);
    expect(labels.findIndex((label) => label?.includes("Divizie responsabilă"))).toBeLessThan(
      labels.findIndex((label) => label?.includes("Alt executant eligibil")),
    );
    expect(labels.findIndex((label) => label?.includes("Alt executant eligibil"))).toBeLessThan(
      labels.findIndex((label) => label?.includes("Termen")),
    );
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(panel, "Alt executant eligibil"), manager.userId);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionB);
    expect(labelSelect(panel, "Alt executant eligibil").value).toBe("");
    await fillDeadline(panel);
    expect(exactButton(panel, "Schimbă și atribuie").disabled).toBe(true);
    await changeValue(labelSelect(panel, "Alt executant eligibil"), manager.userId);
    expect(labelSelect(panel, "Divizie responsabilă").value).toBe(divisionB);
    await dispatchClick(exactButton(panel, "Schimbă și atribuie"));
    await flushReact();
    expect(apiMocks.decideAssignment).toHaveBeenCalledWith("test-token", requestA, {
      action: "CHANGE",
      assigneeId: manager.userId,
      responsibleDivisionId: divisionB,
      dueAt: new Date("2030-09-03T18:00").toISOString(),
    });
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationA, divisionA],
      ["test-token", locationA, divisionB],
    ]);
  });

  it("direct assignment clears its assignee on Division change and never reuses old options", async () => {
    twoDivisions();
    const next = deferred<Array<{ userId: string; displayName: string }>>();
    apiMocks.listAssignmentEligibleAssignees
      .mockResolvedValueOnce([{ userId: assigneeId, displayName: "Dining operator" }])
      .mockReturnValueOnce(next.promise);
    const { container } = await mountPage([assignmentRequest(requestA, locationA)]);
    const panel = panelFor(container);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(panel, "Executant"), assigneeId);
    await fillDeadline(panel);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionB);
    expect(labelSelect(panel, "Executant").value).toBe("");
    expect(labelSelect(panel, "Executant").disabled).toBe(true);
    expect(panel.textContent).not.toContain("Dining operator");
    expect(exactButton(panel, "Atribuie direct").disabled).toBe(true);
    next.resolve([{ userId: assigneeId, displayName: "Technical operator" }]);
    await flushReact();
    expect(labelSelect(panel, "Executant").value).toBe("");
    expect(panel.textContent).toContain("Technical operator");
    expect(apiMocks.assignRequest).not.toHaveBeenCalled();
  });

  it("isolates eligible options between Request cards and discards an old Division response", async () => {
    twoDivisions();
    const old = deferred<Array<{ userId: string; displayName: string }>>();
    const current = deferred<Array<{ userId: string; displayName: string }>>();
    const other = deferred<Array<{ userId: string; displayName: string }>>();
    apiMocks.listAssignmentEligibleAssignees.mockImplementation(
      (_token: string, location: string, division: string) =>
        location === locationB
          ? other.promise
          : division === divisionA
            ? old.promise
            : current.promise,
    );
    const { container } = await mountPage([
      assignmentRequest(requestA, locationA),
      assignmentRequest(requestB, locationB),
    ]);
    const firstPanel = panelFor(container);
    const secondPanel = panelFor(container, requestB);
    await changeValue(labelSelect(firstPanel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(secondPanel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(firstPanel, "Divizie responsabilă"), divisionB);
    other.resolve([{ userId: assigneeId, displayName: "Other Request" }]);
    current.resolve([{ userId: manager.userId, displayName: "Current Request" }]);
    await flushReact();
    old.resolve([{ userId: assigneeId, displayName: "Stale Request" }]);
    await flushReact();
    expect(firstPanel.textContent).toContain("Current Request");
    expect(firstPanel.textContent).not.toContain("Other Request");
    expect(firstPanel.textContent).not.toContain("Stale Request");
    expect(secondPanel.textContent).toContain("Other Request");
    expect(secondPanel.textContent).not.toContain("Current Request");
    expect(secondPanel.textContent).not.toContain("Stale Request");
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationA, divisionA],
      ["test-token", locationB, divisionA],
      ["test-token", locationA, divisionB],
    ]);
  });

  it.each(["direct", "approve", "change"] as const)(
    "blocks %s on an empty eligible list with no fallback",
    async (mode) => {
      apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([]);
      const item = assignmentRequest(requestA, locationA);
      const { container } = await mountPage([mode === "direct" ? item : pendingProposal(item)]);
      const panel = panelFor(container);
      if (mode === "change") await dispatchClick(exactButton(panel, "Modifică"));
      await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
      await fillDeadline(panel);
      expect(panel.textContent).toContain(
        "Nu există utilizatori eligibili configurați pentru această divizie.",
      );
      const button = exactButton(
        panel,
        mode === "direct"
          ? "Atribuie direct"
          : mode === "approve"
            ? "Aprobă atribuirea"
            : "Schimbă și atribuie",
      );
      expect(button.disabled).toBe(true);
      await dispatchClick(button);
      expect(apiMocks.assignRequest).not.toHaveBeenCalled();
      expect(apiMocks.decideAssignment).not.toHaveBeenCalled();
      expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    },
  );

  it("safely retries a failed eligible load in the current Request scope", async () => {
    apiMocks.listAssignmentEligibleAssignees
      .mockRejectedValueOnce(new Error("raw private detail"))
      .mockResolvedValueOnce([{ userId: assigneeId, displayName: assignee.displayName }]);
    const { container } = await mountPage([assignmentRequest(requestB, locationB)]);
    const panel = panelFor(container, requestB);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    expect(panel.textContent).toContain(
      "Executanții eligibili nu au putut fi încărcați. Încearcă din nou.",
    );
    expect(panel.textContent).not.toContain("raw private detail");
    expect(exactButton(panel, "Atribuie direct").disabled).toBe(true);
    await dispatchClick(exactButton(panel, "Reîncarcă executanții"));
    await flushReact();
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationB, divisionA],
      ["test-token", locationB, divisionA],
    ]);
    expect(labelSelect(panel, "Executant").value).toBe("");
    expect(panel.textContent).toContain(assignee.displayName);
  });

  it.each(["direct", "approve", "change"] as const)(
    "handles a backend %s eligibility conflict, clears stale state and keeps Division",
    async (mode) => {
      const error = new ApiError("raw conflict", 409, "assignee_not_eligible_for_division");
      apiMocks.assignRequest.mockRejectedValue(error);
      apiMocks.decideAssignment.mockRejectedValue(error);
      apiMocks.listAssignmentEligibleAssignees
        .mockResolvedValueOnce([{ userId: assigneeId, displayName: assignee.displayName }])
        .mockResolvedValueOnce([]);
      const item = assignmentRequest(requestA, locationA);
      const { container } = await mountPage([mode === "direct" ? item : pendingProposal(item)]);
      const panel = panelFor(container);
      if (mode === "change") await dispatchClick(exactButton(panel, "Modifică"));
      await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
      if (mode !== "approve")
        await changeValue(
          labelSelect(panel, mode === "direct" ? "Executant" : "Alt executant eligibil"),
          assigneeId,
        );
      await fillDeadline(panel);
      const buttonLabel =
        mode === "direct"
          ? "Atribuie direct"
          : mode === "approve"
            ? "Aprobă atribuirea"
            : "Schimbă și atribuie";
      await dispatchClick(exactButton(panel, buttonLabel));
      await flushReact();
      expect(panel.textContent).toContain(
        "Executantul selectat nu mai este eligibil pentru această divizie. Reîncarcă lista și alege din nou.",
      );
      expect(panel.textContent).not.toContain("raw conflict");
      expect(labelSelect(panel, "Divizie responsabilă").value).toBe(divisionA);
      if (mode !== "approve")
        expect(
          labelSelect(panel, mode === "direct" ? "Executant" : "Alt executant eligibil").value,
        ).toBe("");
      expect(exactButton(panel, buttonLabel).disabled).toBe(true);
      expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledTimes(2);
      expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith(
        "test-token",
        locationA,
        divisionA,
      );
      expect(apiMocks.listInbox).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps duplicate submit and all assignment controls blocked during a mutation", async () => {
    const item = pendingProposal(assignmentRequest(requestA, locationA));
    const saving = deferred<WorkRequestDto>();
    apiMocks.decideAssignment.mockReturnValue(saving.promise);
    const { container } = await mountPage([item]);
    const panel = panelFor(container);
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await fillDeadline(panel);
    await dispatchClick(exactButton(panel, "Aprobă atribuirea"));
    expect(exactButton(panel, "Aprobă atribuirea").disabled).toBe(true);
    expect(exactButton(panel, "Modifică").disabled).toBe(true);
    expect(labelSelect(panel, "Divizie responsabilă").disabled).toBe(true);
    await dispatchClick(exactButton(panel, "Aprobă atribuirea"));
    expect(apiMocks.decideAssignment).toHaveBeenCalledTimes(1);
    saving.resolve(item);
    await flushReact();
  });

  it("keeps each authorized membership hint scoped to its request within the same Location", async () => {
    apiMocks.listAssignmentDivisionOptions.mockImplementation(
      async (_token: string, _locationId: string, requestId: string) => [
        { code: "DINING", divisionId: divisionA, name: "Sala de mese", preferred: requestId === requestA },
        { code: "TECHNICAL", divisionId: divisionB, name: "Întreținere / Tehnic", preferred: requestId === requestB },
      ],
    );
    const divisionManager: AuthPrincipal = { ...manager, roles: ["LOCATION_MANAGER"] };
    const mounted = await mountPage(
      [assignmentRequest(requestA, locationA), assignmentRequest(requestB, locationA)],
      divisionManager,
    );

    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledTimes(2);
    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledWith("test-token", locationA, requestA);
    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledWith("test-token", locationA, requestB);
    expect(labelSelect(mounted.container.querySelector(`#request-${requestA}`)!, "Divizie responsabilă").value).toBe(divisionA);
    expect(labelSelect(mounted.container.querySelector(`#request-${requestB}`)!, "Divizie responsabilă").value).toBe(divisionB);
    expect(apiMocks.assignRequest).not.toHaveBeenCalled();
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
    expect(articleB.textContent).toContain("Current B");
    expect(articleA.textContent).not.toContain("Current B");

    oldResponse.resolve([{ code: "TECHNICAL", divisionId: divisionA, name: "Late A" }]);
    await flushReact();
    expect(articleA.textContent).toContain("Late A");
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
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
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
    const deadline = panel.querySelector('.assignment-deadline-picker input[aria-label="Termen"]');
    if (!(deadline instanceof HTMLInputElement)) throw new Error("Deadline picker is missing.");
    await changeValue(labelSelect(panel, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(panel, "Executant"), assigneeId);
    await changeValue(deadline, "2030-09-03 18:00");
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
