// @vitest-environment jsdom
import type {
  AuthPrincipal,
  LinkedApprovalDto,
  TaskAssignmentAssigneeOptionDto,
  TaskDto,
} from "@barrels/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { TaskApprovalsPanel, approvalProgress } from "./TaskApprovalsPanel";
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
  createTaskApproval: vi.fn(),
  decideTaskApproval: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...api }));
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
  status: "ASSIGNED",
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
  reporter: { id: "actor", displayName: "Actor" },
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
  vi.resetAllMocks();
  api.listTaskApprovals.mockResolvedValue([]);
  api.getTaskApprovalOptions.mockResolvedValue([
    { divisionId: division.id, code: division.code, name: division.name },
  ]);
  api.createTaskApproval.mockResolvedValue(approval);
  api.decideTaskApproval.mockResolvedValue({ ...approval, status: "APPROVED" });
  api.listAssignmentEligibleAssignees.mockResolvedValue([
    { userId: "actor", displayName: "Actor", roles: ["EXECUTIVE_MANAGER"] },
  ]);
});
afterEach(async () => {
  await mounted?.unmount();
  restore();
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
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("Task approvals UI", () => {
  it("renders section, empty state and no editable canonical Location or source Task", async () => {
    await render({ ...principal, roles: ["TECHNICAL"] });
    await openCreate();
    expect(mounted.container.textContent).toContain("Nu există aprobări");
    expect(control<HTMLInputElement>("Necesară pentru finalizarea taskului").checked).toBe(true);
    expect(
      mounted.container.querySelector('[name="locationId"], [name="sourceTaskId"]'),
    ).toBeNull();
    expect(api.getTaskApprovalOptions).toHaveBeenCalledWith("test", task.id);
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
  it("requires Division selection, supports fulfillment and explicit nonblocking", async () => {
    await render();
    await openCreate();
    await fill("Cine aprobă", "DIVISION");
    expect(button("Trimite aprobarea").disabled).toBe(true);
    await fill("Divizia care aprobă", division.id);
    await fill("După aprobare", division.id);
    await dispatchClick(control("Necesară pentru finalizarea taskului"));
    await submit();
    expect(api.createTaskApproval.mock.calls[0]![2]).toMatchObject({
      approvalAuthorityType: "DIVISION",
      approvalDivisionId: division.id,
      fulfillmentDivisionId: division.id,
      blocksCompletion: false,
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
  it("options error fails closed and retries without admin data", async () => {
    api.getTaskApprovalOptions.mockRejectedValueOnce(new ApiError("secret", 403));
    await render();
    await openCreate();
    expect(button("Trimite aprobarea").disabled).toBe(true);
    expect(mounted.container.textContent).toContain("Nu ai permisiunea");
    await dispatchClick(button("Reîncarcă diviziile"));
    expect(button("Trimite aprobarea").disabled).toBe(false);
  });
  it("list loading/error retry and unauthorized role has no create or decision controls", async () => {
    api.listTaskApprovals.mockRejectedValueOnce(new Error("network"));
    await render({ ...principal, userId: "other", roles: ["TECHNICAL"] });
    expect(mounted.container.textContent).toContain("Cererea nu a putut");
    await dispatchClick(button("Reîncarcă aprobările"));
    expect(mounted.container.textContent).toContain("Nu există aprobări");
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
      if (childStatus) expect(mounted.container.textContent).toContain("BT-CHILD");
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
    expect(mounted.container.textContent).toContain("Approved reason");
    expect(mounted.container.textContent).not.toContain("Taskul nu poate fi finalizat");
    expect(approvalProgress({ ...approval, status: "REJECTED", blocksCompletion: false })).toBe(
      "Respinsă",
    );
  });
  it("approves without fulfillment using no assignee fields, with canonical reload", async () => {
    api.listTaskApprovals.mockResolvedValue([approval]);
    await render();
    await dispatchClick(button("Aprobă"));
    await fill("Motivul deciziei", "Optional");
    api.listTaskApprovals.mockResolvedValue([{ ...approval, status: "APPROVED" }]);
    await submit();
    expect(api.decideTaskApproval).toHaveBeenCalledWith("test", task.id, approval.id, {
      decision: "APPROVE",
      decisionReason: "Optional",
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
    expect(button("Confirmă decizia").disabled).toBe(true);
    await fill("Executant", "actor");
    await fill("Data termenului", "2099-01-01");
    await fill("Ora", "10");
    await fill("Minute", "35");
    await submit();
    expect(api.decideTaskApproval.mock.calls[0]![3]).toEqual({
      decision: "APPROVE",
      fulfillmentAssigneeId: "actor",
      fulfillmentDueAt: new Date("2099-01-01T10:35").toISOString(),
    });
  });
  it("eligibility failure has no fallback and 403 decision hides internals", async () => {
    api.listTaskApprovals.mockResolvedValue([{ ...approval, fulfillmentDivision: division }]);
    api.listAssignmentEligibleAssignees.mockRejectedValue(new Error("private"));
    await render();
    await dispatchClick(button("Aprobă"));
    expect(button("Confirmă decizia").disabled).toBe(true);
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
    await fill("Data termenului", "2000-01-01");
    await fill("Ora", "10");
    await submit();
    expect(api.decideTaskApproval).not.toHaveBeenCalled();
    await fill("Data termenului", "2099-01-01");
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
