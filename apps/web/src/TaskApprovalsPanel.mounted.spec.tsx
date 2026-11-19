// @vitest-environment jsdom
import type {
  AuthPrincipal,
  LinkedApprovalDto,
  TaskAssignmentAssigneeOptionDto,
  TaskDto,
} from "@barrels/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { TaskApprovalsPanel, LinkedApprovalInboxActions, approvalProgress } from "./TaskApprovalsPanel";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  mountReact,
  type MountedReact,
  runInAct,
} from "./test/mounted-react";

const api = vi.hoisted(() => ({
  listTaskApprovals: vi.fn(),
  getTaskApprovalOptions: vi.fn(),
  getTaskApprovalDecisionOptions: vi.fn(),
  createTaskApproval: vi.fn(),
  supersedeTaskApproval: vi.fn(),
  decideTaskApproval: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...api }));
describe("Phase D revision UX", () => {
  it("shows own linked approval without decision buttons", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, reporter: { id: principal.userId, displayName: "Synthetic" } }]);
    await render();
    expect(mounted.container.textContent).toContain("Nu poți aproba sau respinge propria cerere.");
    expect([...mounted.container.querySelectorAll("button")].some(b => ["Aprobă", "Respinge"].includes(b.textContent ?? ""))).toBe(false);
  });
  it("current rejection opens one compact prefilled form with inherited read-only routing", async()=>{
    api.listTaskApprovals.mockResolvedValue([{...approval,status:"REJECTED",fulfillmentDivision:division}]);
    await render();await dispatchClick(button("Revizuiește solicitarea"));
    expect(control<HTMLInputElement>("Titlu").value).toBe(approval.title);
    expect(control<HTMLTextAreaElement>("Descriere").value).toBe(approval.description);
    expect(control<HTMLTextAreaElement>("Ce trebuie aprobat").value).toBe(approval.requestedDecision);
    const form=mounted.container.querySelector('form[aria-label="Revizuire aprobare"]')!;
    expect(form.querySelectorAll("select,input[type=checkbox]")).toHaveLength(0);
    expect(form.querySelectorAll("input,textarea")).toHaveLength(3);
    expect(form.textContent).toContain("Executive");expect(form.textContent).toContain(division.name);
    expect(form.querySelector(".approval-form-grid")).not.toBeNull();
    await dispatchClick(button("Anulează"));expect(mounted.container.querySelector("form")).toBeNull();
  });
  it("submits only editable fields, reloads and preserves history even if refresh fails", async()=>{
    api.listTaskApprovals.mockResolvedValue([{...approval,status:"REJECTED"}]);
    await render();await dispatchClick(button("Revizuiește solicitarea"));await fill("Titlu","Revised title");
    api.listTaskApprovals.mockRejectedValue(new Error("Offline"));
    await submit();await flushReact();
    expect(api.supersedeTaskApproval).toHaveBeenCalledWith("test",task.id,approval.id,
      {title:"Revised title",description:approval.description,requestedDecision:approval.requestedDecision},expect.any(String));
    expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
    expect(mounted.container.textContent).toContain("Respinsă — înlocuită");
    expect(mounted.container.textContent).toContain("Revizie curentă — În așteptare");
    expect(mounted.container.textContent).toContain("Operația a reușit");
    expect([...mounted.container.querySelectorAll("button")].some(b=>b.textContent==="Revizuiește solicitarea")).toBe(false);
  });
  it("historical rejection is not a blocking obligation and has no revision action",async()=>{
    api.listTaskApprovals.mockResolvedValue([{...approval,status:"REJECTED",supersededByApprovalId:"next"},
      {...approval,id:"next",status:"APPROVED",supersedesApprovalId:approval.id}]);
    await render();expect(mounted.container.textContent).toContain("0 blocante");
    expect(mounted.container.textContent).not.toContain("Revizuiește solicitarea");
    expect(mounted.container.textContent).not.toContain("Taskul nu poate fi finalizat");
  });
  it("double submit is suppressed and Task switch ignores stale revision response",async()=>{
    const pending=deferred<LinkedApprovalDto>();api.supersedeTaskApproval.mockReturnValue(pending.promise);
    api.listTaskApprovals.mockResolvedValue([{...approval,status:"REJECTED"}]);await render();
    await dispatchClick(button("Revizuiește solicitarea"));await submit();await submit();
    expect(api.supersedeTaskApproval).toHaveBeenCalledTimes(1);
    api.listTaskApprovals.mockResolvedValue([]);
    await mounted.rerender(<TaskApprovalsPanel task={{...task,id:"task-b"}} principal={principal} token="test" />);
    await runInAct(()=>pending.resolve({...approval,id:"revision",supersedesApprovalId:approval.id}));
    expect(mounted.container.textContent).not.toContain("BH-A");expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
  });
  it("retry retains idempotency for identical input and conflict never invents a successor",async()=>{
    api.listTaskApprovals.mockResolvedValue([{...approval,status:"REJECTED"}]);
    api.supersedeTaskApproval.mockRejectedValue(new Error("Offline"));await render();
    await dispatchClick(button("Revizuiește solicitarea"));await submit();await submit();
    expect(api.supersedeTaskApproval.mock.calls[0]?.[4]).toBe(api.supersedeTaskApproval.mock.calls[1]?.[4]);
    expect(mounted.container.textContent).not.toContain("Respinsă — înlocuită");
  });
});

const principal: AuthPrincipal = {
  userId: "actor",
  displayName: "Actor",
  roles: ["EXECUTIVE_MANAGER"],
  locationIds: ["location"],
};
const task: TaskDto = {
  id: "task-a",
  code: "BT-A",
  title: "Task",
  description: "Description",
  locationId: "location",
  assigneeId: "actor",
  assigneeName: "Actor",
  sourceRequestId: "request",
  sourceRequestCode: "BH-R",
  status: "IN_PROGRESS",
  acknowledgedAt: "2026-01-01T00:00:00Z",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  blockedReviewAt: null,
};
const division = { id: "division", code: "FOOD", name: "Bucătărie / Food" };
const approval: LinkedApprovalDto = {
  id: "approval",
  code: "BH-A",
  title: "Test approval",
  description: "Description",
  requestedDecision: "Decision",
  sourceTaskId: task.id,
  locationId: task.locationId,
  approvalAuthorityType: "EXECUTIVE",
  approvalDivision: null,
  fulfillmentDivision: null,
  blocksCompletion: true,
  status: "SUBMITTED",
  reporter: { id: "requester", displayName: "Synthetic requester" },
  createdAt: task.createdAt,
  decidedAt: null,
  decidedById: null,
  decisionReason: null,
  supersedesApprovalId: null,
  fulfillmentTask: null,
};
let mounted: MountedReact;
let restore: () => void;
beforeEach(() => {
  restore = enableReactActEnvironment();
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
  vi.resetAllMocks();
  api.listTaskApprovals.mockResolvedValue([]);
  api.getTaskApprovalDecisionOptions.mockResolvedValue({
    divisions: [{ divisionId: division.id, code: division.code, name: division.name }],
    assignees: [{ userId: "actor", displayName: "Actor" }],
  });
  api.getTaskApprovalOptions.mockResolvedValue([
    { divisionId: division.id, code: division.code, name: division.name },
  ]);
  api.createTaskApproval.mockResolvedValue(approval);
  api.supersedeTaskApproval.mockResolvedValue({ ...approval, id: "revision", supersedesApprovalId: approval.id });
  api.decideTaskApproval.mockResolvedValue({ ...approval, status: "APPROVED" });
  api.listAssignmentEligibleAssignees.mockResolvedValue([
    { userId: "actor", displayName: "Actor", roles: ["EXECUTIVE_MANAGER"] },
  ]);
});
afterEach(async () => {
  await mounted?.unmount();
  vi.unstubAllGlobals();
  restore();
  vi.useRealTimers();
});
async function render(user = principal, current = task) {
  mounted = await mountReact(<TaskApprovalsPanel task={current} principal={user} token="test" />);
  await flushReact();
}
function button(text: string) {
  const b = [...mounted.container.querySelectorAll("button")].find((b) => b.textContent === text);
  if (!b) throw new Error(`Missing button ${text}`);
  return b;
}
function control<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
  label: string,
): T {
  const node = [...mounted.container.querySelectorAll("label")]
    .find((n) => n.textContent?.startsWith(label))
    ?.querySelector("input,textarea,select");
  if (!node) throw new Error(`Missing ${label}`);
  return node as T;
}
async function fill(label: string, value: string) {
  const node = control(label);
  const prototype =
    node instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : node instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
  await dispatchEventInAct(
    node,
    new Event(node instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
}
function deadlinePopup(): HTMLElement {
  const popup = document.querySelector(".ant-picker-dropdown");
  if (!(popup instanceof HTMLElement)) throw new Error("Deadline picker popup is missing.");
  return popup;
}
function nextYearDeadlineDate(): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
async function chooseDeadline(label: string, date: string, hour: string, minute: string): Promise<void> {
  const input = control<HTMLInputElement>(label);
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
  const selectTime = async (columnIndex: number, value: string) => {
    const column = columns.item(columnIndex);
    const cell = Array.from(column?.querySelectorAll("li") ?? []).find(
      (candidate) => candidate.textContent?.trim() === value,
    );
    if (!(cell instanceof HTMLLIElement)) throw new Error(`Time cell ${value} is missing.`);
    await dispatchClick(cell);
  };
  await selectTime(0, hour);
  await selectTime(1, minute);
  const ok = deadlinePopup().querySelector(".ant-picker-ok button");
  if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation button is missing.");
  await dispatchClick(ok);
  await flushReact();
}
async function submit() {
  await dispatchEventInAct(
    mounted.container.querySelector("form")!,
    new Event("submit", { bubbles: true, cancelable: true }),
  );
}
async function openCreate() {
  await dispatchClick(button("Solicită aprobare"));
  await flushReact();
  await fill("Titlu", "Approval title");
  await fill("Descriere", "Description");
  await fill("Ce trebuie aprobat", "Decision");
}

describe("Approval-created Task deadline feedback", () => {
  it.each(["legacy", "executive-task", "executive-inbox"] as const)(
    "explains a past deadline and preserves a valid %s approval workflow",
    async (workflow) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-03T10:12:00"));
      const executiveFirst = workflow !== "legacy";
      const current: LinkedApprovalDto = executiveFirst
        ? { ...approval, linkedApprovalWorkflow: "EXECUTIVE_FIRST" }
        : { ...approval, fulfillmentDivision: division };
      api.listTaskApprovals.mockResolvedValue([current]);
      if (workflow === "executive-inbox") {
        mounted = await mountReact(<LinkedApprovalInboxActions approval={current} token="test" onSaved={vi.fn()} />);
      } else await render();
      await dispatchClick(button("Aprobă"));
      await flushReact();
      if (executiveFirst) {
        await dispatchClick(control("Trimite spre o divizie"));
        await flushReact();
        await fill("Divizie", division.id);
        await flushReact();
      }
      const errorId = `approval-task-deadline-error-${approval.id}`;
      const deadline = control<HTMLInputElement>("Data termenului");
      expect(deadline.value).toBe("");
      expect(mounted.container.querySelector(`#${errorId}`)).toBeNull();
      await fill("Executant", "actor");
      await chooseDeadline("Data termenului", "2026-10-03", "08", "00");
      expect(mounted.container.querySelector(`#${errorId}`)?.textContent).toBe("Termenul trebuie să fie în viitor.");
      expect(deadline.getAttribute("aria-invalid")).toBe("true");
      expect(deadline.getAttribute("aria-describedby")).toBe(errorId);
      expect(mounted.container.querySelector(".ant-picker-status-error")).not.toBeNull();
      expect(button("Confirmă aprobarea").disabled).toBe(true);
      await submit();
      expect(api.decideTaskApproval).not.toHaveBeenCalled();
      await fill("Executant", "");
      await chooseDeadline("Data termenului", "2026-10-03", "11", "05");
      expect(mounted.container.querySelector(`#${errorId}`)).toBeNull();
      expect(deadline.hasAttribute("aria-describedby")).toBe(false);
      expect(deadline.getAttribute("aria-invalid")).not.toBe("true");
      expect(mounted.container.querySelector(".ant-picker-status-error")).toBeNull();
      expect(button("Confirmă aprobarea").disabled).toBe(true);
      await fill("Executant", "actor");
      expect(button("Confirmă aprobarea").disabled).toBe(false);
      await submit();
      expect(api.decideTaskApproval).toHaveBeenCalledExactlyOnceWith("test", task.id, approval.id, {
        decision: "APPROVE",
        ...(executiveFirst ? { fulfillmentDivisionId: division.id } : {}),
        fulfillmentAssigneeId: "actor",
        fulfillmentDueAt: new Date("2026-10-03T11:05").toISOString(),
      });
    },
  );
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("Task approvals UI", () => {
  it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("hides creation without explicit takeover in %s", async status => {
    await render(principal, { ...task, status, acknowledgedAt: undefined });
    expect(api.listTaskApprovals).toHaveBeenCalledWith("test", task.id);
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).toBeNull();
    expect(mounted.container.textContent).not.toContain("Nu există aprobări");
    expect(mounted.container.textContent).not.toContain("Reîncarcă aprobările");
    expect(mounted.container.textContent).not.toContain("Solicită aprobare");
    expect(api.createTaskApproval).not.toHaveBeenCalled();
  });
  it.each(["ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("allows only the acknowledged current assignee in %s", async status => {
    await render(principal, { ...task, status });
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).not.toBeNull();
    expect(mounted.container.textContent).not.toContain("Nu există aprobări pentru acest task.");
    expect(mounted.container.textContent).not.toContain("Reîncarcă aprobările");
    expect(button("Solicită aprobare")).toBeDefined();
    await mounted.rerender(<TaskApprovalsPanel task={{ ...task, status, assigneeId: "other" }} principal={principal} token="test" />);
    expect(mounted.container.textContent).not.toContain("Solicită aprobare");
  });
  it.each(["RESOLVED", "ADMIN_CLOSED"] as const)("hides creation in terminal %s despite old acknowledgement", async status => {
    await render(principal, { ...task, status });
    expect(mounted.container.textContent).not.toContain("Solicită aprobare");
  });

  it("labels the approval request submit button Solicită aprobare", async () => {
    await render();
    await openCreate();
    expect(mounted.container.querySelector('form button[type="submit"]')?.textContent).toBe("Solicită aprobare");
    expect(mounted.container.textContent).not.toContain("Trimite aprobarea");
  });

  it("preserves readable historical approvals before takeover", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "APPROVED" }]);
    await render(principal, { ...task, status: "ASSIGNED", acknowledgedAt: undefined });
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).not.toBeNull();
    expect(mounted.container.textContent).toContain(`${approval.code} — ${approval.title}`);
    expect(mounted.container.textContent).toContain("Aprobată — condiție îndeplinită");
    await dispatchClick(button("Detalii"));
    expect(mounted.container.textContent).toContain(`Ce trebuie aprobat: ${approval.requestedDecision}`);
    expect(mounted.container.textContent).not.toContain("Solicită aprobare");
  });

  it("preserves pre-takeover load errors and retry instead of treating failure as an empty history", async () => {
    api.listTaskApprovals.mockRejectedValueOnce(new Error("Offline"));
    await render(principal, { ...task, status: "ASSIGNED", acknowledgedAt: undefined });
    expect(mounted.container.querySelector('[role="alert"]')).not.toBeNull();
    await dispatchClick(button("Reîncarcă aprobările"));
    await flushReact();
    expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).toBeNull();
  });

  it("offers the approval action after confirmed takeover without an empty listing", async () => {
    await render(principal, { ...task, status: "ASSIGNED", acknowledgedAt: undefined });
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).toBeNull();
    await mounted.rerender(<TaskApprovalsPanel task={{ ...task, status: "ACKNOWLEDGED" }} principal={principal} token="test" />);
    expect(mounted.container.textContent).not.toContain("Nu există aprobări pentru acest task.");
    expect(button("Solicită aprobare")).toBeDefined();
  });

  describe.each(["task", "inbox"] as const)("Executive decision from %s", surface => {
    async function openDecision(mode = "Aprobă") {
      const current: LinkedApprovalDto = { ...approval, linkedApprovalWorkflow: "EXECUTIVE_FIRST" };
      api.listTaskApprovals.mockResolvedValue([current]);
      if (surface === "task") await render();
      else mounted = await mountReact(<LinkedApprovalInboxActions approval={current} token="test" onSaved={vi.fn()} />);
      await dispatchClick(button(mode));
      await flushReact();
    }
    it("approves explicitly without follow-up and no child fields", async () => {
      await openDecision();
      expect(control<HTMLInputElement>("Fără acțiune ulterioară").checked).toBe(true);
      expect(mounted.container.querySelector("form select")).toBeNull();
      await submit();
      expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
        decision: "APPROVE", fulfillmentDivisionId: null,
      });
    });
    it("selectable option labels keep one native radio selected and reveal only the chosen follow-up fields", async () => {
      await openDecision();
      const none = control<HTMLInputElement>("Fără acțiune ulterioară");
      const divisionChoice = control<HTMLInputElement>("Trimite spre o divizie");
      expect(none.type).toBe("radio");
      expect(divisionChoice.name).toBe(none.name);
      expect([none.checked, divisionChoice.checked]).toEqual([true, false]);
      divisionChoice.focus();
      expect(document.activeElement).toBe(divisionChoice);
      await dispatchClick(divisionChoice.closest("label")!); await flushReact();
      expect([none.checked, divisionChoice.checked]).toEqual([false, true]);
      expect(control("Divizie")).toBeDefined();
      expect(control("Executant")).toBeDefined();
      expect(control("Data termenului")).toBeDefined();
      await dispatchClick(none.closest("label")!); await flushReact();
      expect([none.checked, divisionChoice.checked]).toEqual([true, false]);
      expect(mounted.container.querySelector(".approval-fulfillment-fields")).toBeNull();
      await submit();
      expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
        decision: "APPROVE", fulfillmentDivisionId: null,
      });
    });
    it("loads dynamic decision-authorized divisions, then executors, and requires a future deadline", async () => {
      const custom = { divisionId: "custom", code: "INTERNAL_CUSTOM", name: "Divizie nouă / Custom" };
      api.getTaskApprovalDecisionOptions.mockResolvedValue({ divisions: [custom], assignees: [{ userId: "actor", displayName: "Actor" }] });
      await openDecision();
      await dispatchClick(control("Trimite spre o divizie"));
      await flushReact();
      expect(button("Confirmă aprobarea").disabled).toBe(true);
      expect(control<HTMLSelectElement>("Divizie").options[1]?.textContent).toBe(custom.name);
      expect(mounted.container.textContent).not.toContain(custom.code);
      await fill("Divizie", custom.divisionId);
      expect(api.getTaskApprovalDecisionOptions).toHaveBeenLastCalledWith("test", task.id, approval.id, custom.divisionId);
      await fill("Executant", "actor");
      expect(button("Confirmă aprobarea").disabled).toBe(true);
      await chooseDeadline("Data termenului", nextYearDeadlineDate(), "10", "35");
      await submit();
      expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
        decision: "APPROVE", fulfillmentDivisionId: custom.divisionId, fulfillmentAssigneeId: "actor",
        fulfillmentDueAt: new Date(`${nextYearDeadlineDate()}T10:35`).toISOString(),
      });
      expect(api.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    });
    it("changing Division clears executor and ignores the late previous Division response", async () => {
      const options = [{ divisionId: "a", code: "A", name: "Divizia A" }, { divisionId: "b", code: "B", name: "Divizia B" }];
      const old = deferred<{ divisions: typeof options; assignees: { userId: string; displayName: string }[] }>();
      api.getTaskApprovalDecisionOptions.mockImplementation((_token, _task, _approval, id) => id === "a" ? old.promise : Promise.resolve({
        divisions: options, assignees: id === "b" ? [{ userId: "b-user", displayName: "Current executor" }] : [],
      }));
      await openDecision(); await dispatchClick(control("Trimite spre o divizie")); await flushReact();
      await fill("Divizie", "a"); await fill("Divizie", "b");
      expect(control("Executant").value).toBe("");
      await runInAct(() => old.resolve({ divisions: options, assignees: [{ userId: "old", displayName: "STALE" }] }));
      expect(mounted.container.textContent).not.toContain("STALE");
      expect(control<HTMLSelectElement>("Executant").options[1]?.textContent).toBe("Current executor");
    });
    it("fails closed on decision catalog errors and supports retry", async () => {
      api.getTaskApprovalDecisionOptions.mockRejectedValueOnce(new ApiError("private", 403));
      await openDecision(); await dispatchClick(control("Trimite spre o divizie")); await flushReact();
      expect(button("Confirmă aprobarea").disabled).toBe(true);
      expect(mounted.container.textContent).toContain("Nu ai permisiunea");
      expect(mounted.container.textContent).not.toContain("private");
      await dispatchClick(button("Reîncarcă diviziile")); await flushReact();
      expect(control<HTMLSelectElement>("Divizie").options).toHaveLength(2);
    });
    it("reject requires a reason and has no follow-up controls or payload", async () => {
      await openDecision("Respinge");
      expect(mounted.container.querySelector("form select, form input")).toBeNull();
      expect(button("Confirmă respingerea").disabled).toBe(true);
      await fill("Motivul deciziei", "Needs revision"); await submit();
      expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
        decision: "REJECT", decisionReason: "Needs revision",
      });
      expect(api.getTaskApprovalDecisionOptions).not.toHaveBeenCalled();
    });
  });

  it("retains the same focused decision input across characters 1–4 and submit enablement", async () => {
    await render();
    await openCreate();
    await fill("Ce trebuie aprobat", "");
    const input = control<HTMLInputElement>("Ce trebuie aprobat");
    input.focus();
    for (const value of ["a", "ab", "abc", "abcd"]) {
      await fill("Ce trebuie aprobat", value);
      expect(button("Solicită aprobare").disabled).toBe(value.length < 3);
      expect(control("Ce trebuie aprobat")).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(value);
    }
  });

  it("requester has only description fields and blocking choice, with fixed compatibility routing", async () => {
    await render(); await openCreate();
    expect(mounted.container.querySelectorAll("form select")).toHaveLength(0);
    expect(mounted.container.textContent).not.toContain("Cine aprobă");
    expect(mounted.container.textContent).not.toContain("După aprobare necesită");
    expect(mounted.container.querySelectorAll("form input, form textarea")).toHaveLength(4);
    await submit();
    expect(api.createTaskApproval).toHaveBeenCalledWith("test", task.id, expect.objectContaining({
      approvalAuthorityType: "EXECUTIVE", approvalDivisionId: null, fulfillmentDivisionId: null,
    }), expect.any(String));
    expect(api.getTaskApprovalOptions).not.toHaveBeenCalled();
  });
  it("uses catalog names in historical division summaries and inherited revision routing", async () => {
    const historical = { id: "historical-division", code: "INTERNAL_HISTORY", name: "Divizie istorică" };
    api.listTaskApprovals.mockResolvedValue([{
      ...approval, status: "REJECTED", approvalAuthorityType: "DIVISION",
      approvalDivision: historical, fulfillmentDivision: historical,
    }]);
    await render();
    expect(mounted.container.textContent).toContain(`Divizie: ${historical.name}`);
    expect(mounted.container.textContent).toContain(`Acțiune după aprobare: ${historical.name}`);
    await dispatchClick(button("Revizuiește solicitarea"));
    expect(mounted.container.querySelector("form")?.textContent)
      .toContain(`Rutare moștenită, nemodificabilă: ${historical.name}`);
    expect(mounted.container.textContent).not.toContain(historical.code);
  });

  it("starts compact with collapsed details and no create/decision/date controls", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    await render();
    expect(mounted.container.querySelector("form")).toBeNull();
    expect(mounted.container.querySelector('input[type="date"]')).toBeNull();
    expect(mounted.container.querySelector(".approval-status")?.textContent).toContain(
      "În așteptare",
    );
    expect(mounted.container.textContent).toContain("1 în așteptare · 1 blocante");
    expect(mounted.container.textContent).toContain("Acțiune după aprobare: Bucătărie / Food");
    expect(button("Detalii").getAttribute("aria-expanded")).toBe("false");
    expect(mounted.container.textContent).not.toContain("Ce trebuie aprobat: Decision");
    expect(api.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(api.getTaskApprovalOptions).not.toHaveBeenCalled();
    await dispatchClick(button("Detalii"));
    expect(button("Detalii").getAttribute("aria-expanded")).toBe("true");
    expect(mounted.container.textContent).toContain("Ce trebuie aprobat: Decision");
    expect(mounted.container.querySelector(".approval-details")?.id).toBe(
      button("Detalii").getAttribute("aria-controls"),
    );
    await dispatchClick(button("Detalii"));
    expect(mounted.container.querySelector(".approval-details")).toBeNull();
    expect(mounted.container.querySelector("form")).toBeNull();
  });
  it("cancel approve resets all temporary fields without a mutation; reject has only reason", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    await render();
    await dispatchClick(button("Aprobă"));
    expect(mounted.container.querySelector(".approval-fulfillment-fields")).not.toBeNull();
    await fill("Executant", "actor");
    await chooseDeadline("Data termenului", nextYearDeadlineDate(), "10", "35");
    await fill("Motivul deciziei", "Temporary reason");
    await dispatchClick(button("Anulează"));
    expect(mounted.container.querySelector("form")).toBeNull();
    await dispatchClick(button("Aprobă"));
    expect(control("Executant").value).toBe("");
    expect(control("Data termenului").value).toBe("");
    expect(control("Motivul deciziei").value).toBe("");
    await dispatchClick(button("Anulează"));
    await dispatchClick(button("Respinge"));
    expect(mounted.container.querySelectorAll("form label")).toHaveLength(2);
    expect(control<HTMLTextAreaElement>("Motivul deciziei").required).toBe(true);
    expect(control<HTMLTextAreaElement>("Comentariu / Instrucțiuni pentru solicitant (opțional)").required).toBe(false);
    expect(mounted.container.querySelector("select, input")).toBeNull();
    expect(button("Confirmă respingerea").disabled).toBe(true);
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
  });
  it("create cancel resets fields and only one relevant form can be open across approvals", async () => {
    api.listTaskApprovals.mockResolvedValue([
      approval,
      { ...approval, id: "second", code: "BH-B" },
    ]);
    await render();
    await openCreate();
    await fill("Titlu", "Cancelled draft");
    await dispatchClick(button("Anulează"));
    expect(mounted.container.querySelector("form")).toBeNull();
    await dispatchClick(button("Solicită aprobare"));
    expect(control("Titlu").value).toBe("");
    expect(mounted.container.querySelector("form select")).toBeNull();
    await dispatchClick(button("Aprobă"));
    expect(mounted.container.querySelectorAll("form")).toHaveLength(1);
    expect(mounted.container.querySelector('form[aria-label="Solicită aprobare"]')).toBeNull();
    await dispatchClick(button("Respinge")); // second approval
    expect(mounted.container.querySelectorAll("form")).toHaveLength(1);
    expect(mounted.container.querySelector("form")?.closest("article")?.textContent).toContain(
      "BH-B",
    );
    expect(button("Confirmă respingerea")).toBeDefined();
    await dispatchClick(button("Solicită aprobare"));
    expect(mounted.container.querySelectorAll("form")).toHaveLength(1);
    expect(mounted.container.querySelector('form[aria-label="Decizie aprobare"]')).toBeNull();
    expect(api.createTaskApproval).not.toHaveBeenCalled();
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
  });
  it("pending decision cannot be cancelled or replaced by another form; success closes and reloads", async () => {
    api.listTaskApprovals.mockResolvedValue([
      approval,
      { ...approval, id: "second", code: "BH-B" },
    ]);
    await render();
    await dispatchClick(button("Aprobă"));
    const pending = deferred<LinkedApprovalDto>();
    api.decideTaskApproval.mockReturnValueOnce(pending.promise);
    await submit();
    expect(button("Solicită aprobare").disabled).toBe(true);
    expect(button("Aprobă").disabled).toBe(true);
    expect(button("Respinge").disabled).toBe(true);
    expect(button("Anulează").matches(":disabled")).toBe(true);
    await submit();
    expect(api.decideTaskApproval).toHaveBeenCalledTimes(1);
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "APPROVED" }]);
    await runInAct(() => pending.resolve({ ...approval, status: "APPROVED" }));
    expect(mounted.container.querySelector("form")).toBeNull();
    expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
    expect(button("Solicită aprobare").disabled).toBe(false);
  });
  it("cancelled eligible response cannot populate a reopened approve panel", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    const old = deferred<TaskAssignmentAssigneeOptionDto[]>();
    api.listAssignmentEligibleAssignees.mockReturnValueOnce(old.promise);
    await render();
    await dispatchClick(button("Aprobă"));
    await dispatchClick(button("Anulează"));
    await dispatchClick(button("Aprobă"));
    await runInAct(() => old.resolve([{ userId: "old", displayName: "STALE" }]));
    expect(mounted.container.textContent).not.toContain("STALE");
    expect(control<HTMLSelectElement>("Executant").options).toHaveLength(2);
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
  });
  it("task switch discards the requester draft without fetching obsolete routing options", async () => {
    await render(); await openCreate();
    await mounted.rerender(<TaskApprovalsPanel task={{ ...task, id: "task-b" }} principal={principal} token="test" />);
    await dispatchClick(button("Solicită aprobare"));
    expect(control("Titlu").value).toBe("");
    expect(control("Ce trebuie aprobat").value).toBe("");
    expect(api.getTaskApprovalOptions).not.toHaveBeenCalled();
  });
  it("renders the create form without an empty listing or editable canonical Location or source Task", async () => {
    await render({ ...principal, roles: ["TECHNICAL"] });
    await openCreate();
    expect(mounted.container.textContent).not.toContain("Nu există aprobări");
    expect(control<HTMLInputElement>("Necesară pentru finalizarea taskului").checked).toBe(true);
    expect(
      mounted.container.querySelector('[name="locationId"], [name="sourceTaskId"]'),
    ).toBeNull();
    expect(api.getTaskApprovalOptions).not.toHaveBeenCalled();
    expect(
      [...mounted.container.querySelectorAll("label")].some((l) =>
        l.textContent?.startsWith("Locație"),
      ),
    ).toBe(false);
  });
  it("creates Executive approval with optional fulfillment absent and reloads/reset form", async () => {
    await render();
    await openCreate();
    api.listTaskApprovals.mockResolvedValue([approval]);
    await submit();
    expect(api.createTaskApproval).toHaveBeenCalledWith(
      "test",
      task.id,
      {
        title: "Approval title",
        description: "Description",
        requestedDecision: "Decision",
        approvalAuthorityType: "EXECUTIVE",
        approvalDivisionId: null,
        fulfillmentDivisionId: null,
        blocksCompletion: true,
      },
      expect.any(String),
    );
    expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
    expect(mounted.container.querySelector("form")).toBeNull();
    expect(mounted.container.textContent).toContain("BH-A");
  });
  it("requester can explicitly choose nonblocking without influencing routing", async () => {
    await render(); await openCreate();
    await dispatchClick(control("Necesară pentru finalizarea taskului"));
    await submit();
    expect(api.createTaskApproval.mock.calls[0]![2]).toMatchObject({
      approvalAuthorityType: "EXECUTIVE", approvalDivisionId: null, fulfillmentDivisionId: null, blocksCompletion: false,
    });
  });
  it("guards double submit, retries same payload with same key, and displays safe errors", async () => {
    const pending = deferred<LinkedApprovalDto>();
    api.createTaskApproval.mockReturnValueOnce(pending.promise);
    await render();
    await openCreate();
    await submit();
    await submit();
    expect(api.createTaskApproval).toHaveBeenCalledTimes(1);
    await runInAct(() => pending.resolve(approval));
    await dispatchClick(button("Solicită aprobare"));
    await fill("Titlu", "Approval title");
    await fill("Descriere", "Description");
    await fill("Ce trebuie aprobat", "Decision");
    api.createTaskApproval.mockRejectedValue(new ApiError("private details", 409));
    await submit();
    await submit();
    expect(api.createTaskApproval.mock.calls[1]![3]).toBe(api.createTaskApproval.mock.calls[2]![3]);
    expect(mounted.container.textContent).toContain("Starea sau opțiunile");
    expect(mounted.container.textContent).not.toContain("private details");
  });
  it("requester creation no longer depends on a division catalog read", async () => {
    api.getTaskApprovalOptions.mockRejectedValue(new ApiError("secret", 403));
    await render(); await openCreate();
    expect(button("Solicită aprobare").disabled).toBe(false);
    expect(api.getTaskApprovalOptions).not.toHaveBeenCalled();
    expect(mounted.container.textContent).not.toContain("secret");
  });
  it("takeover conflict explains the failure and requests authoritative Task revalidation", async () => {
    const refresh = vi.fn();
    window.addEventListener("barrels:task-access-revalidate", refresh);
    try {
      api.createTaskApproval.mockRejectedValue(new ApiError("private", 409, "linked_approval_takeover_required"));
      await render(); await openCreate(); await submit();
      expect(mounted.container.textContent).toContain("Confirmă preluarea taskului înainte de a solicita aprobarea.");
      expect(mounted.container.textContent).not.toContain("private");
      expect(control("Ce trebuie aprobat").value).toBe("Decision");
      expect(refresh).toHaveBeenCalledOnce();
    } finally { window.removeEventListener("barrels:task-access-revalidate", refresh); }
  });
  it("list loading/error retry and unauthorized role has no create or decision controls", async () => {
    api.listTaskApprovals.mockRejectedValueOnce(new Error("network"));
    await render({ ...principal, userId: "other", roles: ["TECHNICAL"] });
    expect(mounted.container.textContent).toContain("Cererea nu a putut");
    await dispatchClick(button("Reîncarcă aprobările"));
    expect(mounted.container.querySelector('section[aria-label="Aprobări"]')).toBeNull();
    expect(mounted.container.textContent).not.toContain("Solicită aprobare");
  });
  it.each([
    ["SUBMITTED", null, true, "În așteptare", true],
    ["IN_REVIEW", null, true, "În așteptare", true],
    ["REJECTED", null, true, "Respinsă — blochează finalizarea", true],
    ["APPROVED", null, false, "Aprobată — condiție îndeplinită", false],
    ["APPROVED", "ASSIGNED", true, "Aprobată — acțiune în curs", true],
    ["APPROVED", "RESOLVED", true, "În așteptarea verificării", true],
    ["APPROVED", "ADMIN_CLOSED", true, "Neîndeplinită", true],
  ] as const)(
    "renders gate semantics %s %s",
    async (status, childStatus, fulfillment, label, blocked) => {
      const a: LinkedApprovalDto = {
        ...approval,
        status,
        fulfillmentDivision: fulfillment ? division : null,
        fulfillmentTask: childStatus
          ? { id: "child", code: "BT-CHILD", status: childStatus, managerDecision: null }
          : null,
      };
      api.listTaskApprovals.mockResolvedValue([a]);
      await render();
      expect(mounted.container.textContent).toContain(label);
      expect(mounted.container.textContent?.includes("Taskul nu poate fi finalizat")).toBe(blocked);
      if (childStatus) {
        expect(mounted.container.textContent).not.toContain("BT-CHILD");
        await dispatchClick(button("Detalii"));
        expect(mounted.container.textContent).toContain("BT-CHILD");
      }
    },
  );
  it("shows canonical approved state, decision metadata and verified fulfillment; nonblocking rejection doesn't claim gate", async () => {
    const a: LinkedApprovalDto = {
      ...approval,
      status: "APPROVED",
      fulfillmentDivision: division,
      decidedById: "actor",
      decidedAt: task.updatedAt,
      decisionReason: "Approved reason",
      fulfillmentTask: {
        id: "child",
        code: "BT-CHILD",
        status: "RESOLVED",
        managerDecision: "CLOSED",
      },
    };
    api.listTaskApprovals.mockResolvedValue([a]);
    await render();
    expect(mounted.container.textContent).toContain("Status: APPROVED");
    expect(mounted.container.textContent).toContain("Îndeplinită");
    expect(mounted.container.textContent).not.toContain("Approved reason");
    await dispatchClick(button("Detalii"));
    expect(mounted.container.textContent).toContain("Approved reason");
    expect(mounted.container.textContent).not.toContain("Taskul nu poate fi finalizat");
    expect(approvalProgress({ ...approval, status: "REJECTED", blocksCompletion: false })).toBe(
      "Respinsă",
    );
  });
  it("approves without fulfillment using no assignee fields, with canonical reload", async () => {
    api.listTaskApprovals.mockResolvedValue([approval]);
    await render();
    await fill("Comentariu / Instrucțiuni pentru solicitant (opțional)", "Instrucțiune sintetică");
    await dispatchClick(button("Aprobă"));
    await fill("Motivul deciziei", "Optional");
    expect(control<HTMLTextAreaElement>("Comentariu / Instrucțiuni pentru solicitant (opțional)").value).toBe("Instrucțiune sintetică");
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "APPROVED" }]);
    await submit();
    expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
      decision: "APPROVE",
      decisionReason: "Optional",
      decisionComment: "Instrucțiune sintetică",
    });
    expect(api.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain("Status: APPROVED");
  });
  it("reject requires reason; cancel submits nothing; rejection reload stays blocking", async () => {
    api.listTaskApprovals.mockResolvedValue([approval]);
    await render();
    await dispatchClick(button("Respinge"));
    await submit();
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
    await dispatchClick(button("Anulează"));
    await dispatchClick(button("Respinge"));
    await fill("Motivul deciziei", "Denied");
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "REJECTED" }]);
    await submit();
    expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
      decision: "REJECT",
      decisionReason: "Denied",
    });
    expect(mounted.container.textContent).toContain("Respinsă — blochează finalizarea");
  });
  it("fulfillment uses exact canonical Location/Division and selected eligible user + future minute precision", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    await render();
    await dispatchClick(button("Aprobă"));
    expect(api.listAssignmentEligibleAssignees).toHaveBeenCalledWith(
      "test",
      "location",
      "division",
    );
    expect(button("Confirmă aprobarea").disabled).toBe(true);
    await fill("Executant", "actor");
    await chooseDeadline("Data termenului", nextYearDeadlineDate(), "10", "35");
    await submit();
    expect(api.decideTaskApproval.mock.calls[0]![3]).toEqual({
      decision: "APPROVE",
      fulfillmentAssigneeId: "actor",
      fulfillmentDueAt: new Date(`${nextYearDeadlineDate()}T10:35`).toISOString(),
    });
  });
  it("eligibility failure has no fallback and 403 decision hides internals", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    api.listAssignmentEligibleAssignees.mockRejectedValue(new Error("private"));
    await render();
    await dispatchClick(button("Aprobă"));
    expect(button("Confirmă aprobarea").disabled).toBe(true);
    await submit();
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
    await dispatchClick(button("Anulează"));
    await dispatchClick(button("Respinge"));
    await fill("Motivul deciziei", "Reason");
    api.decideTaskApproval.mockRejectedValue(new ApiError("scope secret", 403));
    await submit();
    expect(mounted.container.textContent).toContain(
      "Nu ai permisiunea necesară pentru această aprobare.",
    );
    expect(mounted.container.textContent).not.toContain("scope secret");
  });
  it("mutation success + refresh failure keeps returned DTO and accurate message", async () => {
    api.listTaskApprovals.mockResolvedValue([approval]);
    await render();
    await dispatchClick(button("Aprobă"));
    api.listTaskApprovals.mockRejectedValue(new Error("network"));
    await submit();
    expect(mounted.container.textContent).toContain("Status: APPROVED");
    expect(mounted.container.textContent).toContain("Operația a reușit, dar lista");
    expect(mounted.container.textContent).not.toContain("Taskul nu poate fi finalizat");
  });
  it("Task A → B ignores stale approval response", async () => {
    const old = deferred<LinkedApprovalDto[]>();
    api.listTaskApprovals.mockReturnValueOnce(old.promise);
    await render();
    expect(mounted.container.textContent).toContain("Se încarcă aprobările");
    await mounted.rerender(
      <TaskApprovalsPanel task={{ ...task, id: "task-b" }} principal={principal} token="test" />,
    );
    await runInAct(() => old.resolve([approval]));
    expect(mounted.container.textContent).not.toContain("BH-A");
    expect(api.listTaskApprovals).toHaveBeenLastCalledWith("test", "task-b");
  });
  it("old eligible-assignee response cannot replace new fulfillment context", async () => {
    const old = deferred<TaskAssignmentAssigneeOptionDto[]>();
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    api.listAssignmentEligibleAssignees.mockReturnValueOnce(old.promise);
    await render();
    await dispatchClick(button("Aprobă"));
    api.listTaskApprovals.mockResolvedValue([
      { ...approval, fulfillmentDivision: { ...division, id: "new-division" } },
    ]);
    await dispatchClick(button("Reîncarcă aprobările"));
    await dispatchClick(button("Aprobă"));
    await runInAct(() => old.resolve([{ userId: "old", displayName: "OLD USER" }]));
    expect(api.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith(
      "test",
      "location",
      "new-division",
    );
    expect(mounted.container.textContent).not.toContain("OLD USER");
  });
  it("rejects past due date and duplicate decision submits", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    await render();
    await dispatchClick(button("Aprobă"));
    await fill("Executant", "actor");
    await submit();
    await submit();
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
    await chooseDeadline("Data termenului", nextYearDeadlineDate(), "10", "00");
    const pending = deferred<LinkedApprovalDto>();
    api.decideTaskApproval.mockReturnValueOnce(pending.promise);
    await submit();
    await submit();
    expect(api.decideTaskApproval).toHaveBeenCalledTimes(1);
    await runInAct(() =>
      pending.resolve({
        ...approval,
        status: "APPROVED",
        fulfillmentDivision: division,
        fulfillmentTask: {
          id: "child",
          code: "BT-CANONICAL",
          status: "ASSIGNED",
          managerDecision: null,
        },
      }),
    );
  });
  it("late mutation result for Task A cannot appear in Task B", async () => {
    const pending = deferred<LinkedApprovalDto>();
    api.createTaskApproval.mockReturnValueOnce(pending.promise);
    await render();
    await openCreate();
    await submit();
    await mounted.rerender(
      <TaskApprovalsPanel task={{ ...task, id: "task-b" }} principal={principal} token="test" />,
    );
    await runInAct(() => pending.resolve(approval));
    expect(mounted.container.textContent).not.toContain("BH-A");
    expect(api.listTaskApprovals).toHaveBeenCalledTimes(2);
  });
  it("older refresh cannot overwrite successful canonical decision", async () => {
    api.listTaskApprovals.mockResolvedValue([approval]);
    await render();
    await dispatchClick(button("Aprobă"));
    const old = deferred<LinkedApprovalDto[]>();
    api.listTaskApprovals.mockReturnValueOnce(old.promise);
    await dispatchClick(button("Reîncarcă aprobările"));
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "APPROVED" }]);
    await submit();
    await runInAct(() => old.resolve([approval]));
    expect(mounted.container.textContent).toContain("Status: APPROVED");
    expect(mounted.container.textContent).not.toContain("Status: SUBMITTED");
  });
  it("uses stacked cards/contained form and wrapping action group with long divisions", async () => {
    api.listTaskApprovals.mockResolvedValue([
      {
        ...approval,
        approvalAuthorityType: "DIVISION",
        approvalDivision: { ...division, name: "Long division ".repeat(30) },
      },
    ]);
    await render({ ...principal, roles: ["DIVISION_MANAGER"] });
    expect(mounted.container.querySelectorAll(".approval-card")).toHaveLength(1);
    expect(mounted.container.querySelector(".approval-buttons")).not.toBeNull();
    await dispatchClick(button("Aprobă"));
    expect(mounted.container.querySelector(".approval-form fieldset")).not.toBeNull();
    expect(mounted.container.querySelector("table")).toBeNull();
    expect(mounted.container.textContent).not.toContain("notificat");
    expect(mounted.container.textContent).not.toContain("Înlocuiește");
  });
});
