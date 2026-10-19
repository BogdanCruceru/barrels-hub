// @vitest-environment jsdom

import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { RequestsPage } from "./RequestsPage";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact,
  type MountedReact } from "./test/mounted-react";

const api = vi.hoisted(() => ({
  assignRequest: vi.fn(), decideAssignment: vi.fn(), getMe: vi.fn(),
  listRequestAssignmentDivisionOptions: vi.fn(), listRequestAssignmentEligibleAssignees: vi.fn(),
  listInbox: vi.fn(), listManagerNotifications: vi.fn(), listTasks: vi.fn(), listJustificationNotifications: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...api }));
vi.mock("./attachments/AttachmentPanel", () => ({ AttachmentPanel: () => null }));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const divisionId = "20000000-0000-4000-8000-000000000001";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58e1";
const principal: AuthPrincipal = { userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
  displayName: "Synthetic Executive", roles: ["EXECUTIVE_MANAGER"], locationIds: [locationId] };
const request: WorkRequestDto = {
  id: requestId, code: "BR-DEADLINE", kind: "PROBLEM_REPORT", status: "AWAITING_TRIAGE",
  title: "Synthetic request", description: "Synthetic request", locationId,
  reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
  createdAt: "2026-10-03T07:00:00.000Z", updatedAt: "2026-10-03T07:00:00.000Z",
};
let mounted: MountedReact | undefined;
let restoreAct: (() => void) | undefined;

beforeEach(() => {
  restoreAct = enableReactActEnvironment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-03T10:12:00"));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, media: "", onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn() })));
  for (const mock of Object.values(api)) mock.mockReset();
  localStorage.clear();
  saveStoredAuthSession(localStorage, { principal, token: "test-token" });
  api.getMe.mockResolvedValue(principal);
  api.listRequestAssignmentDivisionOptions.mockResolvedValue([{ divisionId, code: "TECHNICAL", name: "Tehnic" }]);
  api.listRequestAssignmentEligibleAssignees.mockResolvedValue([{ userId: assigneeId, displayName: "Eligible operator" }]);
  api.listTasks.mockResolvedValue([]);
  api.listManagerNotifications.mockResolvedValue([]);
  api.listJustificationNotifications.mockResolvedValue([]);
  api.assignRequest.mockResolvedValue(undefined);
  api.decideAssignment.mockResolvedValue(undefined);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  restoreAct?.();
});

function button(panel: ParentNode, text: string): HTMLButtonElement {
  const result = Array.from(panel.querySelectorAll("button")).find(node => node.textContent?.trim() === text);
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Missing button ${text}`);
  return result;
}
async function select(panel: HTMLElement, label: string, value: string) {
  const node = Array.from(panel.querySelectorAll("label")).find(node => node.textContent?.trimStart().startsWith(label))?.querySelector("select");
  if (!(node instanceof HTMLSelectElement)) throw new Error(`Missing select ${label}`);
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(node, value);
  await dispatchEventInAct(node, new Event("change", { bubbles: true }));
  await flushReact();
}
async function chooseDeadline(input: HTMLInputElement, hour: string, minute: string) {
  await dispatchClick(input);
  await flushReact();
  const popup = document.querySelector(".ant-picker-dropdown");
  const date = popup?.querySelector('td[title="2026-10-03"]');
  if (!(date instanceof HTMLElement)) throw new Error("Missing current local date");
  await dispatchClick(date);
  const columns = popup!.querySelectorAll(".ant-picker-time-panel-column");
  for (const [index, value] of [hour, minute].entries()) {
    const option = Array.from(columns.item(index).querySelectorAll("li")).find(node => node.textContent?.trim() === value);
    if (!(option instanceof HTMLElement)) throw new Error(`Missing time ${value}`);
    await dispatchClick(option);
  }
  await dispatchClick(button(popup!, "OK"));
  await flushReact();
}

describe("Request assignment past-deadline feedback with the shared picker", () => {
  it.each(["direct", "proposal", "change-proposal"] as const)("explains past deadlines and preserves valid %s assignment", async mode => {
    api.listInbox.mockResolvedValue([mode === "direct" ? request : { ...request, assignmentProposal: {
      id: "proposal", proposedAssigneeId: assigneeId, proposedAssigneeName: "Eligible operator",
      proposedAt: request.createdAt, proposedById: request.reporterId, status: "PENDING",
    } }]);
    mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] },
      createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true }))));
    for (let index = 0; index < 6; index += 1) await flushReact();
    const panel = mounted.container.querySelector(`#request-${requestId} .assignment-panel`);
    if (!(panel instanceof HTMLElement)) throw new Error("Missing assignment panel");
    if (mode === "change-proposal") await dispatchClick(button(panel, "Modifică"));
    await select(panel, "Divizie responsabilă", divisionId);
    if (mode !== "proposal") await select(panel, mode === "direct" ? "Executant" : "Alt executant eligibil", assigneeId);
    const deadline = panel.querySelector(".ant-picker input");
    if (!(deadline instanceof HTMLInputElement)) throw new Error("Missing deadline");
    const errorId = `request-assignment-deadline-error-${requestId}`;
    const submit = button(panel, mode === "direct" ? "Atribuie direct" : mode === "proposal" ? "Aprobă atribuirea" : "Schimbă și atribuie");
    expect(deadline.value).toBe("");
    expect(panel.querySelector(`#${errorId}`)).toBeNull();
    expect(submit.disabled).toBe(true);
    await chooseDeadline(deadline, "08", "00");
    const error = panel.querySelector(`#${errorId}`);
    expect(error?.textContent).toBe("Termenul trebuie să fie în viitor.");
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.closest("label")?.contains(deadline)).toBe(true);
    expect(deadline.getAttribute("aria-invalid")).toBe("true");
    expect(deadline.getAttribute("aria-describedby")).toBe(errorId);
    expect(panel.querySelector(".ant-picker-status-error")).not.toBeNull();
    expect(submit.disabled).toBe(true);
    await dispatchClick(submit);
    expect(api.assignRequest).not.toHaveBeenCalled();
    expect(api.decideAssignment).not.toHaveBeenCalled();
    await chooseDeadline(deadline, "11", "05");
    expect(panel.querySelector(`#${errorId}`)).toBeNull();
    expect(deadline.getAttribute("aria-invalid")).not.toBe("true");
    expect(deadline.hasAttribute("aria-describedby")).toBe(false);
    expect(panel.querySelector(".ant-picker-status-error")).toBeNull();
    if (mode !== "proposal") {
      await select(panel, mode === "direct" ? "Executant" : "Alt executant eligibil", "");
      expect(submit.disabled).toBe(true);
      await select(panel, mode === "direct" ? "Executant" : "Alt executant eligibil", assigneeId);
    }
    expect(submit.disabled).toBe(false);
    await dispatchClick(submit);
    await flushReact();
    const dueAt = new Date("2026-10-03T11:05").toISOString();
    if (mode === "direct") {
      expect(api.assignRequest).toHaveBeenCalledExactlyOnceWith("test-token", requestId, { assigneeId, dueAt, responsibleDivisionId: divisionId });
      expect(api.decideAssignment).not.toHaveBeenCalled();
    } else {
      expect(api.decideAssignment).toHaveBeenCalledExactlyOnceWith("test-token", requestId, {
        action: mode === "proposal" ? "APPROVE" : "CHANGE", dueAt, responsibleDivisionId: divisionId,
        ...(mode === "change-proposal" ? { assigneeId } : {}),
      });
      expect(api.assignRequest).not.toHaveBeenCalled();
    }
  });
});
