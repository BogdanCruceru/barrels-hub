// @vitest-environment jsdom
import type { AuthPrincipal, LinkedApprovalDto, TaskDto } from "@barrels/contracts";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminCloseTask, ApiError } from "./api";
import { TasksPage } from "./TasksPage";
import { advanceTimers, dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, type MountedReact } from "./test/mounted-react";

// Only identity is injected. TasksPage, ApprovalPanel and the API client are real.
const identity = vi.hoisted(() => ({ principal: null as AuthPrincipal | null, token: "synthetic-test-token" }));
vi.mock("./auth", () => ({ useAuth: () => identity }));

const task: TaskDto = {
  id: "task-t", code: "BT-TEST", title: "Readable synthetic Task", description: "Sensitive Task detail",
  locationId: "location", locationCode: "TEST", locationName: "Synthetic location",
  responsibleDivisionId: null, assigneeId: "other-assignee", assigneeName: "Synthetic assignee",
  sourceRequestId: "source", sourceRequestCode: "BR-TEST", status: "ASSIGNED", blockedReviewAt: null,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const approval: LinkedApprovalDto = {
  id: "approval", code: "BA-TEST", sourceTaskId: task.id, locationId: task.locationId,
  title: "Sensitive approval", description: "Private approval detail", requestedDecision: "Synthetic decision",
  status: "SUBMITTED", approvalAuthorityType: "EXECUTIVE", approvalDivision: null, fulfillmentDivision: null,
  blocksCompletion: true, reporter: { id: "reporter", displayName: "Synthetic reporter" },
  createdAt: task.createdAt, decidedById: null, decidedAt: null, decisionReason: null,
  supersedesApprovalId: null, fulfillmentTask: null,
};

let mounted: MountedReact | undefined;
let restore: () => void;
let tasks: TaskDto[];
let historyResult: "populated" | "empty" | "error";
let approvalDenied: boolean;
let listFailure: boolean;
let calls: string[];
let unexpected: string[];
let listPending: Promise<Response> | undefined;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const count = (path: string) => calls.filter(call => call === path).length;
const listPath = "/requests/tasks";
const markSeenPath = `${listPath}/unrelated/transition`;
const approvalsPath = `/requests/tasks/${task.id}/approvals`;
const historyPath = `/requests/tasks/${task.id}/operational-history`;
const correctionInstruction = "Sensitive correction instruction";

beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.useFakeTimers();
  tasks = [task]; historyResult = "populated"; approvalDenied = true; listFailure = false; listPending = undefined;
  calls = []; unexpected = [];
  identity.token = "synthetic-test-token";
  identity.principal = { userId: "reporter", displayName: "Synthetic reporter", roles: ["STAFF"], locationIds: ["location"] };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname.replace(/^\/api\/v1/, "");
    calls.push(path);
    // Fail boundedly even if a regression reintroduces the former request loop.
    if (count(path) > 12) return json({ message: "Unexpected request loop" }, 500);
    if (path === "/attention-overview") return json({ taskActions: [], tasks: [], entries: [], actionCount: 0, unreadInformationCount: 0 });
    if (path === "/health/ready") return json({status:"ready",protocols:{reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"}});
    if (path === "/requests/task-filter-options") return json({ locations: [], divisions: [] });
    if (path === "/attention-overview") return json({ tasks: [], taskActions: [], entries: [], actionCount: 0, unreadInformationCount: 0 });
    if (path === `/requests/tasks/${task.id}/conversation`) return json({}, 404);
    if (path === listPath) return listPending ?? (listFailure ? json({ message: "Task access unavailable" }, 403) : json(tasks));
    if (path === markSeenPath && init?.method === "POST" && JSON.parse(String(init.body)).action === "MARK_SEEN") {
      return json({ error: "task_write_forbidden" }, 403);
    }
    if (path === approvalsPath) return approvalDenied ? json({ error: "linked_approval_forbidden" }, 403) : json([approval]);
    if (path === historyPath) {
      if (historyResult === "error") return json({ error: "unavailable" }, 503);
      return json(historyResult === "empty" ? [] : [
        { action: "RESOLUTION_CORRECTION", actorName: "Synthetic manager", instructionText: correctionInstruction, createdAt: task.updatedAt },
      ]);
    }
    if (path === `/requests/tasks/${task.id}/unacknowledged-justifications`) return json({ assignmentCycleId: null, canCreate: false, requests: [] });
    if (path === `/requests/tasks/${task.id}/admin-close` && init?.method === "POST") return json({ error: "task_write_forbidden" }, 403);
    if (path === `/requests/tasks/${task.id}/resume-plan`) return json({ canDecide: false, state: "NONE" });
    if (path.startsWith("/attachments/") || path.endsWith("/blockage-history")) return json([]);
    unexpected.push(path);
    return json({ message: "Unexpected HTTP request" }, 500);
  }));
});
afterEach(async () => {
  await mounted?.unmount(); mounted = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals(); restore();
  expect(unexpected).toEqual([]);
});
function taskPage() {
  return <MemoryRouter initialEntries={[`/tasks?taskId=${task.id}`]}><TasksPage /></MemoryRouter>;
}
async function render() {
  mounted = await mountReact(taskPage());
  await flushReact();
  return mounted;
}
function expectTask(page: MountedReact) {
  expect(page.container.textContent).toContain(task.title);
  expect(page.container.textContent).toContain(task.description);
  expect(page.container.textContent).toContain(correctionInstruction);
  expect(page.container.querySelector(".task-approvals")).not.toBeNull();
}

describe("Task read / purpose authority boundary through real HTTP client", () => {
  it.each(["STAFF", "LOCATION_MANAGER"] as const)("%s Task reader stays stable with approval list 403", async role => {
    identity.principal = { ...identity.principal!, roles: [role] };
    const page = await render();
    expectTask(page);
    const panel = page.container.querySelector(".task-approvals");
    expect(page.container.textContent).toContain("Nu ai permisiunea necesară pentru această aprobare.");
    expect(page.container.textContent).not.toContain(approval.title);
    expect(count(listPath)).toBe(1);
    expect(count(approvalsPath)).toBe(1);
    await advanceTimers(30_000);
    expectTask(page);
    expect(page.container.querySelector(".task-approvals")).toBe(panel);
    expect(count(listPath)).toBe(3); // initial + two scheduled visibility checks
    expect(count(approvalsPath)).toBe(1);
  });

  it("a Task write 403 stays local and does not invalidate readable Task detail", async () => {
    const page = await render();
    const panel = page.container.querySelector(".task-approvals");
    await expect(adminCloseTask("synthetic-test-token", task.id, { closureReason: "Synthetic denied action" }))
      .rejects.toBeInstanceOf(ApiError);
    await flushReact();
    expectTask(page);
    expect(page.container.querySelector(".task-approvals")).toBe(panel);
    expect(count(listPath)).toBe(1);
    expect(count(approvalsPath)).toBe(1);
  });

  it("a revalidation hint preserves detail until authoritative Task removal, then clears nested sensitive state", async () => {
    approvalDenied = false;
    const page = await render();
    expect(page.container.textContent).toContain(approval.title);
    let finish!: (response: Response) => void;
    listPending = new Promise<Response>(resolve => { finish = resolve; });
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expectTask(page); // A hint alone must not remove/remount the selected Task.
    finish(json([]));
    await flushReact();
    expect(page.container.textContent).not.toContain(task.title);
    expect(page.container.textContent).not.toContain(task.description);
    expect(page.container.textContent).not.toContain(correctionInstruction);
    expect(page.container.textContent).not.toContain(approval.title);
    expect(page.container.querySelector(".task-approvals")).toBeNull();
    expect(page.container.querySelector(".tasks-page > [role='alert']")?.textContent).toContain("nu mai ai acces");
    expect(page.container.querySelector(".app-back-button")?.getAttribute("aria-label")).toBe("Înapoi");
    expect(page.container.textContent).not.toContain("Nu există taskuri vizibile.");
    expect(count(approvalsPath)).toBe(1);
  });

  it("keeps only the selected Task when MARK_SEEN on another Task is denied", async () => {
    tasks = [{ ...task, id: "unrelated", title: "Unrelated Task", assigneeId: identity.principal!.userId }, task];
    const page = await render();
    expect(count(markSeenPath)).toBe(1);
    expectTask(page);
    expect(page.container.querySelectorAll(".task-card")).toHaveLength(1);
    expect(page.container.textContent).not.toContain("Unrelated Task");
  });

  it("preserves detail while a renewed session for the same actor verifies access", async () => {
    const page = await render();
    const selected = page.container.querySelector(".focused-task");
    let finish!: (response: Response) => void;
    listPending = new Promise<Response>(resolve => { finish = resolve; });
    identity.principal = { ...identity.principal! };
    identity.token = "synthetic-renewed-token";
    await page.rerender(taskPage());
    expect(page.container.querySelector(".focused-task")).toBe(selected);
    expect(count(listPath)).toBe(2);
    finish(json([task]));
    await flushReact();
    expectTask(page);
    expect(page.container.querySelector(".focused-task")).toBe(selected);
  });

  it("discards selected details when the actor's visible scope changes", async () => {
    const page = await render();
    let finish!: (response: Response) => void;
    listPending = new Promise<Response>(resolve => { finish = resolve; });
    identity.principal = { ...identity.principal!, locationIds: [] };
    await page.rerender(taskPage());
    expect(page.container.querySelector(".focused-task")).toBeNull();
    expect(page.container.textContent).not.toContain(task.description);
    finish(json([]));
    await flushReact();
    expect(page.container.textContent).toContain("nu mai ai acces");
  });

  it.each(["empty", "error"] as const)("keeps operational history closed out of the page for a %s response", async result => {
    historyResult = result;
    const page = await render();
    expect(count(historyPath)).toBe(1);
    expect(Array.from(page.container.querySelectorAll("summary")).map(summary => summary.textContent))
      .not.toContain("Istoric operațional");
    const message = "Istoricul operațional nu a putut fi încărcat.";
    expect(page.container.textContent?.includes(message)).toBe(result === "error");
  });

  it("authoritative Task list failure fails closed", async () => {
    const page = await render();
    listFailure = true;
    await dispatchEventInAct(window, new Event("focus"));
    await flushReact();
    expect(page.container.textContent).not.toContain(task.description);
    expect(page.container.textContent).not.toContain(correctionInstruction);
    expect(page.container.querySelector(".task-approvals")).toBeNull();
    expect(count(listPath)).toBe(2);
  });

  it("approval revalidation denial clears only cached approval data", async () => {
    approvalDenied = false;
    const page = await render();
    expect(page.container.textContent).toContain(approval.title);
    approvalDenied = true;
    const button = [...page.container.querySelectorAll("button")].find(b => b.textContent?.includes("Reîncarcă aprobările"));
    expect(button).toBeDefined();
    await dispatchClick(button!);
    expectTask(page);
    expect(page.container.textContent).not.toContain(approval.title);
    expect(page.container.textContent).toContain("Nu ai permisiunea necesară pentru această aprobare.");
    expect(count(listPath)).toBe(1);
    expect(count(approvalsPath)).toBe(2);
  });
});
