// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type {
  ManagerialWorkloadItemDto,
  TaskAssignmentNotificationDto,
  TaskDto,
} from "@barrels/contracts";
import { TaskAttention } from "./TaskAttention";
import { RequestsPage } from "./RequestsPage";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  mountReact,
  runInAct,
  type MountedReact,
} from "./test/mounted-react";
const api = vi.hoisted(() => ({
  listManagerialWorkload: vi.fn(),
  listTaskAssignmentNotifications: vi.fn(),
  listInbox: vi.fn(),
  listManagerNotifications: vi.fn(),
  listJustificationNotifications: vi.fn(),
  getAttentionOverview: vi.fn(),
}));
vi.mock("./api", async importOriginal => ({ ...(await importOriginal<typeof import("./api")>()), ...api }));
vi.mock("./auth", () => ({
  useAuth: () => ({ token: "synthetic", principal: { userId: "actor", roles: ["STAFF"], locationIds: ["location"] } }),
}));
const task: TaskDto = {
  id: "task",
  code: "BT-SYNTHETIC",
  title: "Synthetic <script>title</script>",
  description: "Synthetic",
  assigneeId: "actor",
  assigneeName: "Synthetic",
  locationId: "location",
  locationName: "Synthetic location",
  sourceRequestId: "request",
  sourceRequestCode: "BH-SYNTHETIC",
  status: "ASSIGNED",
  blockedReviewAt: null,
  createdAt: "2026-10-20T10:00:00Z",
  updatedAt: "2026-10-20T10:00:00Z",
};
const item: ManagerialWorkloadItemDto = { task, reasons: ["unacknowledged", "overdue"] };
const notice: TaskAssignmentNotificationDto = {
  id: "notice",
  task,
  type: "TASK_UNACKNOWLEDGED_REMINDER",
  createdAt: task.createdAt,
};
let mounted: MountedReact | undefined, reset: () => void;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  reset = enableReactActEnvironment();
  api.listManagerialWorkload.mockResolvedValue([item]);
  api.listTaskAssignmentNotifications.mockResolvedValue([notice]);
  api.listInbox.mockResolvedValue([]);
  api.listManagerNotifications.mockResolvedValue([]);
  api.listJustificationNotifications.mockResolvedValue([]);
  api.getAttentionOverview.mockResolvedValue({ tasks: [], taskActions: [], entries: [], actionCount: 0, unreadInformationCount: 0 });
  window.matchMedia = vi
    .fn()
    .mockImplementation(() => ({
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  reset();
  vi.unstubAllGlobals();
});
function Destination() {
  const location = useLocation();
  return (
    <p>
      {location.pathname}
      {location.search}
    </p>
  );
}
function page(workload = true, token = "synthetic") {
  return (
    <MemoryRouter>
      <Routes>
        <Route path="/" element={workload ? <TaskAttention token={token} /> : <RequestsPage inbox />} />
        <Route path="/tasks" element={<Destination />} />
      </Routes>
    </MemoryRouter>
  );
}
async function render(workload = true) {
  mounted = await mountReact(page(workload));
  await flushReact();
}
describe("authorized attention views", () => {
  it("renders one workload card with several reasons and safely wraps mobile text", async () => {
    await render();
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(1);
    expect([...mounted!.container.querySelectorAll('.attention-reasons li')].map(li=>li.textContent)).toEqual(["Nepreluat după 5 minute", "Termen depășit"]);
    expect(mounted!.container.querySelector("script")).toBeNull();
    expect(mounted!.container.querySelector("article")!.style.overflowWrap).toBe("anywhere");
  });
  it("shows the empty workload state", async () => {
    api.listManagerialWorkload.mockResolvedValue([]);
    await render();
    expect(mounted!.container.textContent).toContain("Nu există situații");
  });
  it("keeps workload filters folded with active state visible and can reset a no-result search",async()=>{
    await render();
    const details=mounted!.container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('[aria-label="Categorie Workload"]')).not.toBeNull();
    const search=mounted!.container.querySelector('input[aria-label="Caută în Workload"]')!;
    await runInAct(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'not-present');
      search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(mounted!.container.querySelectorAll('article')).toHaveLength(0);
    const resetButton=[...mounted!.container.querySelectorAll('button')].find(b=>b.textContent==='Resetează filtrele')!;
    await dispatchClick(resetButton);
    expect(mounted!.container.querySelectorAll('article')).toHaveLength(1);
  });
  it("filters by the existing Task search semantics", async () => {
    await render();
    const input = mounted!.container.querySelector('input[aria-label="Caută în Workload"]')!;
    await runInAct(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "absent",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(0);
  });
  it("renders persistent assignment and reminder as separate events", async () => {
    api.listTaskAssignmentNotifications.mockResolvedValue([
      { ...notice, id: "assigned", type: "TASK_ASSIGNED" },
      notice,
    ]);
    await render(false);
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(2);
  });
  it("filters by attention category without duplicating a Task", async () => {
    await render();
    const select = mounted!.container.querySelector('[aria-label="Categorie Workload"]')!;
    await dispatchEventInAct(
      select.querySelector("input") ?? select,
      new MouseEvent("mousedown", { bubbles: true }),
    );
    await flushReact();
    const option = [...document.querySelectorAll(".ant-select-item-option")].find(
      (element) => element.textContent === "Blocaj activ",
    );
    expect(option).toBeDefined();
    await dispatchClick(option!);
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(0);
  });
  it("reloads from backend after remount", async () => {
    await render(false);
    await mounted!.unmount();
    await render(false);
    expect(api.listTaskAssignmentNotifications).toHaveBeenCalledTimes(2);
    expect(mounted!.container.textContent).toContain("Task nepreluat după 5 minute");
  });
  it("clears private cards after revocation or unavailable authorization", async () => {
    await render();
    api.listManagerialWorkload.mockRejectedValue(new Error("denied"));
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(0);
    expect(mounted!.container.textContent).toContain("Datele nu pot fi verificate");
  });
  it("rechecks current authorization before following a notification", async () => {
    await render(false);
    api.listTaskAssignmentNotifications.mockResolvedValue([]);
    await dispatchClick([...mounted!.container.querySelectorAll("button")].find(item => item.textContent === "Deschide taskul")!);
    expect(mounted!.container.textContent).not.toContain("/tasks?taskId=");
    expect(mounted!.container.querySelectorAll("article")).toHaveLength(0);
  });
  it("navigates authorized events to the canonical Task", async () => {
    await render(false);
    await dispatchClick([...mounted!.container.querySelectorAll("button")].find(item => item.textContent === "Deschide taskul")!);
    expect(mounted!.container.textContent).toBe("/tasks?taskId=task");
  });
});
