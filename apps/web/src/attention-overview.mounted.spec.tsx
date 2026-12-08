// @vitest-environment jsdom
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { RequestsPage } from "./RequestsPage";
import { InformationReadControls, useTaskAccessData } from "./attention-overview";
import {
  defaultTaskFilters,
  filterAndSortTasks,
  parseTaskFilters,
  serializeTaskFilters,
} from "./task-filters";
import type { AttentionOverviewDto, TaskDto } from "@barrels/contracts";
import {
  mountReact,
  flushReact,
  advanceTimers,
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  type MountedReact,
} from "./test/mounted-react";
const api = vi.hoisted(() => ({
  getAttentionOverview: vi.fn(),
  supportsCommunications: vi.fn(),
  markInformationRead: vi.fn(),
  listInbox: vi.fn(),
  listManagerNotifications: vi.fn(),
  listTasks: vi.fn(),
  listJustificationNotifications: vi.fn(),
  listTaskAssignmentNotifications: vi.fn(),
  markManagerNotificationRead: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...api }));
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "synthetic",
    principal: { userId: "actor", roles: ["EXECUTIVE_MANAGER"], locationIds: ["location"] },
  }),
}));
const id = "11111111-1111-4111-8111-111111111111",
  noticeId = "22222222-2222-4222-8222-222222222222";
const stamp = "2026-10-26T10:00:00Z";
const task = {
  id,
  code: "BT-SYNTHETIC",
  title: "Synthetic task",
  description: "Synthetic",
  assigneeId: "other",
  locationId: "location",
  status: "BLOCKED",
  createdAt: stamp,
  updatedAt: stamp,
  blockedReviewAt: null,
} as TaskDto;
const notice = {
  id: noticeId,
  taskId: id,
  type: "TASK_BLOCKED",
  taskCode: "BT-SYNTHETIC",
  title: task.title,
  message: "Synthetic message",
  createdAt: stamp,
  locationId: "location",
  read: true,
  taskStatus: "BLOCKED",
};
let overview: AttentionOverviewDto, mounted: MountedReact | undefined, restore: () => void;
beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.resetAllMocks();
  overview = {
    taskActions: [],
    tasks: [
      {
        task,
        priority: 1,
        reasons: ["Decizie asupra blocajului"],
        actions: ["Decizie asupra blocajului"],
        managerial: true,
        workloadReasons: ["blocked"],
        justificationActions: [],
      },
    ],
    entries: [{ kind: "manager", id: noticeId, taskId: id, action: true, read: true }],
    actionCount: 1,
    unreadInformationCount: 0,
  };
  api.supportsCommunications.mockReturnValue(false);
  api.getAttentionOverview.mockImplementation(async () => structuredClone(overview));
  api.markInformationRead.mockImplementation(async (_token, items) => ({
    results: items.map((i: any) => ({ ...i, status: "read" })),
  }));
  api.listInbox.mockResolvedValue([]);
  api.listManagerNotifications.mockResolvedValue([notice]);
  api.listTasks.mockResolvedValue([]);
  api.listJustificationNotifications.mockResolvedValue([]);
  api.listTaskAssignmentNotifications.mockResolvedValue([]);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  restore();
});
const button = (name: string) => {
  const b = Array.from(mounted!.container.querySelectorAll("button")).find(
    (b) => b.textContent === name,
  );
  if (!b) throw Error(`Missing ${name}`);
  return b;
};
describe("scoped in-flight task access", () => {
  function probe() {
    const replies: Array<(value: string) => void> = [];
    const load = vi.fn((_token: string) => new Promise<string>(resolve => replies.push(resolve)));
    let access!: ReturnType<typeof useTaskAccessData<string>>;
    function View({ scope }: { scope: string }) {
      access = useTaskAccessData("same-session", load, scope);
      return <output>{access.data}</output>;
    }
    return { load, replies, View, read: () => access.read() };
  }

  it("reuses the current pending read and starts a fresh read after it settles", async () => {
    const { load, replies, View, read } = probe();
    mounted = await mountReact(<View scope="location-a" />);
    await flushReact();
    const first = read();
    const second = read();
    await flushReact();
    expect(load).toHaveBeenCalledTimes(1);
    replies[0]!("shared");
    await expect(Promise.all([first, second])).resolves.toEqual(["shared", "shared"]);
    await flushReact();
    const fresh = read();
    await flushReact();
    expect(load).toHaveBeenCalledTimes(2);
    replies[1]!("fresh");
    await expect(fresh).resolves.toBe("fresh");
    await flushReact();
  });

  it("drops the previous permission scope even when the session token is unchanged", async () => {
    const { load, replies, View, read } = probe();
    mounted = await mountReact(<View scope="location-a" />);
    await flushReact();
    const stale = expect(read()).rejects.toThrow("Accesul se reverifică");
    await mounted.rerender(<View scope="location-b" />);
    await flushReact();
    expect(load).toHaveBeenCalledTimes(2);
    const fresh = read();
    replies[1]!("current");
    await expect(fresh).resolves.toBe("current");
    replies[0]!("late");
    await stale;
    await flushReact();
    expect(mounted.container.textContent).toBe("current");
  });

  it("keeps only one follow-up when a revocation hint reaches an in-flight read", async () => {
    const { load, replies, View, read } = probe();
    mounted = await mountReact(<View scope="location-a" />);
    await flushReact();
    const stale = expect(read()).rejects.toThrow("Accesul se reverifică");
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expect(load).toHaveBeenCalledTimes(1);
    replies[0]!("revoked");
    await stale;
    await flushReact();
    expect(mounted.container.textContent).toBe("");
    expect(load).toHaveBeenCalledTimes(2);
    replies[1]!("");
    await flushReact();
  });
});

describe("integrated action classification and information read UX", () => {
  it.each([0, 1, 3])("uses the backend counts and concise Romanian copy for %i items", async count => {
    overview = {...overview,actionCount:count,unreadInformationCount:count};
    mounted=await mountReact(<MemoryRouter initialEntries={["/inbox"]}><RequestsPage inbox/></MemoryRouter>);
    await flushReact();
    expect(mounted.container.querySelector(".inbox-section-summary > .muted")?.textContent).toBe(`${count} de rezolvat`);
    expect(mounted.container.querySelector(".information-read-toolbar .inbox-section-summary > p")?.textContent).toBe(`${count} ${count===1?"necitită":"necitite"}`);
    expect(mounted.container.textContent).not.toContain("Indicatorul din meniu");
    expect(mounted.container.textContent).not.toContain("Citirea nu rezolvă acțiunile");
    if (count === 0) expect(mounted.container.querySelector('.information-read-toolbar button')).toBeNull();
    else expect(button("Marchează toate informările ca citite").disabled).toBe(false);
    expect(mounted.container.textContent).not.toContain("Nu ai acțiuni restante.");
  });
  it("does not present an unavailable attention snapshot as zero outstanding actions", async()=>{
    api.getAttentionOverview.mockRejectedValue(new Error("Synthetic unavailable snapshot"));
    mounted=await mountReact(<MemoryRouter initialEntries={["/inbox"]}><RequestsPage inbox/></MemoryRouter>);
    await flushReact();
    expect(mounted.container.textContent).not.toContain("0 de rezolvat");
    expect(mounted.container.textContent).not.toContain("0 necitite");
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toContain("nu pot fi verificate");
  });

  it("keeps the conversation link on verified zero and an unavailable Inbox count", async () => {
    api.supportsCommunications.mockReturnValue(true);
    overview = { ...overview, communicationUnread: 0, communicationHiddenUnread: false };
    mounted = await mountReact(<MemoryRouter initialEntries={["/inbox"]}><RequestsPage inbox /></MemoryRouter>);
    await flushReact();
    const card = () => mounted!.container.querySelector(".inbox-communications")!;
    expect(card().querySelector('a[href="/communications"]')?.textContent).toContain("0 necitite");
    expect(card().querySelector("button")).toBeNull();

    api.getAttentionOverview.mockRejectedValue(new Error("Synthetic unavailable counter"));
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    await flushReact();
    expect(card().querySelector('a[href="/communications"]')?.textContent).toContain("Contor indisponibil");
    expect(card().querySelector("button")).toBeNull();
    expect(mounted.container.querySelector(".inbox-information-heading")?.textContent).toBe("Informări operaționale");
  });

  it("places general conversations before operational information and keeps its unread total separate", async () => {
    overview = { ...overview, communicationUnread: 2 };
    mounted = await mountReact(<MemoryRouter initialEntries={["/inbox"]}><RequestsPage inbox /></MemoryRouter>);
    await flushReact();
    const link = mounted.container.querySelector('a[href="/communications"]')!;
    const heading = mounted.container.querySelector(".inbox-information-heading")!;
    expect(link.textContent).toContain("2 necitite");
    expect(heading.textContent).toBe("Informări operaționale");
    expect(link.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the backend manager action even without a personal assignment or notice, and revalidates it", async () => {
    const waiting = { ...task, status: "ASSIGNED" as const };
    const state = {
      ...overview.tasks[0]!,
      task: waiting,
      reasons: ["Solicită justificare"],
      actions: ["Solicită justificare"],
    };
    overview = { ...overview, tasks: [state], taskActions: [state], entries: [] };
    api.listManagerNotifications.mockResolvedValue([]);
    mounted = await mountReact(
      <MemoryRouter initialEntries={["/inbox"]}>
        <RequestsPage inbox />
      </MemoryRouter>,
    );
    await flushReact();
    const card = () => mounted!.container.querySelector(".task-inbox-item");
    expect(overview.actionCount).toBe(1);
    expect(card()?.textContent).toContain("Solicită justificare");
    expect(card()?.querySelector("a")?.getAttribute("href")).toBe(`/tasks?taskId=${id}`);
    expect(
      card()!.compareDocumentPosition(
        Array.from(mounted!.container.querySelectorAll("h2")).find(
          (h) => h.textContent === "Informări",
        )!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(api.listTasks).not.toHaveBeenCalled();
    overview = {
      ...overview,
      taskActions: [],
      actionCount: 0,
      tasks: [
        {
          ...state,
          task: { ...waiting, status: "ACKNOWLEDGED" },
          priority: 4,
          actions: [],
          reasons: [],
        },
      ],
    };
    await dispatchEventInAct(window, new Event("barrels:tasks-changed"));
    await flushReact();
    expect(card()).toBeNull();
    const own = {
      ...state,
      task: { ...waiting, assigneeId: "actor" },
      priority: 2 as const,
      actions: [],
      reasons: ["De preluat"],
    };
    overview = { ...overview, tasks: [own], taskActions: [own], actionCount: 1 };
    await dispatchEventInAct(window, new Event("focus"));
    await flushReact();
    expect(card()?.textContent).toContain("De preluat");
    overview = { ...overview, tasks: [], taskActions: [], actionCount: 0 };
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    await flushReact();
    expect(card()).toBeNull();
  });

  it("read actions stay before Information; closed unread notices move to Information without navigation", async () => {
    mounted = await mountReact(
      <MemoryRouter initialEntries={["/inbox"]}>
        <RequestsPage inbox />
      </MemoryRouter>,
    );
    await flushReact();
    const card = () => mounted!.container.querySelector(".notification-card")!;
    const information = () =>
      Array.from(mounted!.container.querySelectorAll("h2")).find(
        (h) => h.textContent === "Informări",
      )!;
    expect(
      card().compareDocumentPosition(information()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(card().classList.contains("attention")).toBe(true);
    overview = {
      ...overview,
      actionCount: 0,
      unreadInformationCount: 1,
      entries: [{ kind: "manager", id: noticeId, taskId: id, action: false, read: false }],
    };
    await dispatchEventInAct(window, new Event("barrels:notifications-changed"));
    await flushReact();
    expect(
      information().compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(card().classList.contains("attention")).toBe(false);
    overview = {
      ...overview,
      unreadInformationCount: 0,
      entries: [{ kind: "manager", id: noticeId, taskId: id, action: false, read: true }],
    };
    await dispatchClick(button("Marchează ca citită"));
    await flushReact();
    expect(api.markInformationRead).toHaveBeenCalledWith("synthetic", [
      { kind: "manager", id: noticeId },
    ]);
    expect(api.markManagerNotificationRead).not.toHaveBeenCalled();
    expect(mounted!.container.querySelector("h1")?.textContent).toBe("Inbox");
  });
  it("bulk read freezes its selection, excludes actions and reports partial results", async () => {
    const later = "33333333-3333-4333-8333-333333333333";
    overview = {
      ...overview,
      unreadInformationCount: 2,
      entries: [
        { kind: "manager", id: noticeId, action: false, read: false },
        { kind: "justification", id: later, action: false, read: false },
        { kind: "assignment", id, action: true, read: false },
      ],
    };
    api.markInformationRead.mockImplementation(async (_token, items) => {
      overview.entries.push({ kind: "manager", id: "new-arrival", action: false, read: false });
      return {
        results: items.map((i: any, index: number) => ({
          ...i,
          status: index ? "failed" : "read",
        })),
      };
    });
    mounted = await mountReact(<InformationReadControls token="synthetic" overview={overview} />);
    await dispatchClick(button("Marchează toate informările ca citite"));
    await flushReact();
    expect(api.markInformationRead.mock.calls[0]![1]).toEqual([
      { kind: "manager", id: noticeId },
      { kind: "justification", id: later },
    ]);
    expect(mounted.container.querySelector('[role="status"]')?.textContent).toContain(
      "1 informare neconfirmată.",
    );
  });
  it("keeps operational bulk read pending and preserves a failure when the counter becomes unknown", async () => {
    overview = { ...overview, unreadInformationCount: 1,
      entries: [{ kind: "manager", id: noticeId, action: false, read: false }] };
    let reject!: (reason: Error) => void;
    api.markInformationRead.mockReturnValueOnce(new Promise<never>((_, fail) => { reject = fail; }));
    mounted = await mountReact(<InformationReadControls token="synthetic" overview={overview} />);
    await dispatchClick(button("Marchează toate informările ca citite"));
    await mounted.rerender(<InformationReadControls token="synthetic" />);
    const pending = button("Marchează toate informările ca citite");
    expect(pending.disabled).toBe(true);
    await dispatchClick(pending);
    expect(api.markInformationRead).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).not.toContain("0 necitite");
    reject(new Error("Synthetic transport failure"));
    await flushReact();
    expect(mounted.container.querySelector("button")).toBeNull();
    expect(mounted.container.querySelector('[role="status"]')?.textContent).toContain("1 informare neconfirmată.");
    expect(overview.entries[0]!.read).toBe(false);
  });

  it.each([[1, "1 informare marcată ca citită."], [3, "3 informări marcate ca citite."]])(
    "dismisses the confirmed bulk result for %i items after the feedback interval",
    async (count, success) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        overview = { ...overview, unreadInformationCount: count, entries: Array.from({ length: count },
          (_, index) => ({ kind: "manager", id: "qa-" + index, action: false, read: false })) };
        mounted = await mountReact(<InformationReadControls token="synthetic" overview={overview} />);
        await dispatchClick(button("Marchează toate informările ca citite"));
        await mounted.rerender(<InformationReadControls token="synthetic" overview={{ ...overview, unreadInformationCount: 0 }} />);
        const feedback = () => mounted!.container.querySelector('[role="status"]');
        expect(mounted.container.querySelector("button")).toBeNull();
        expect(feedback()?.textContent).toBe(success);
        await advanceTimers(7999);
        expect(feedback()?.textContent).toBe(success);
        await advanceTimers(1);
        expect(feedback()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("bulk read errors leave data available for retry and double clicks are coalesced", async () => {
    overview = {
      ...overview,
      unreadInformationCount: 1,
      entries: [{ kind: "manager", id: noticeId, action: false, read: false }],
    };
    api.markInformationRead.mockRejectedValue(new Error("Synthetic transport failure"));
    mounted = await mountReact(<InformationReadControls token="synthetic" overview={overview} />);
    await dispatchClick(button("Marchează toate informările ca citite"));
    await flushReact();
    expect(mounted.container.querySelector('[role="status"]')?.textContent).toContain(
      "neconfirmată",
    );
    expect(button("Marchează toate informările ca citite").disabled).toBe(false);
    expect(overview.entries[0]!.read).toBe(false);
  });
  it("prioritizes the full filtered dataset deterministically and preserves explicit manual sorting in URLs", () => {
    const a = { ...task, id: "a", createdAt: "2026-01-01", dueAt: undefined },
      b = { ...task, id: "b", createdAt: "2026-10-01", dueAt: undefined },
      c = { ...task, id: "c", createdAt: "2026-05-01", dueAt: undefined };
    const filters = defaultTaskFilters();
    expect(filters.sort).toBe("attention");
    expect(
      filterAndSortTasks(
        [b, c, a],
        filters,
        Date.now(),
        new Map([
          ["a", 1],
          ["b", 5],
          ["c", 2],
        ]),
      ).map((t) => t.id),
    ).toEqual(["a", "c", "b"]);
    const manual = { ...filters, sort: "newest" as const };
    const params = serializeTaskFilters(new URLSearchParams("taskId=focused"), manual);
    expect(params.get("sort")).toBe("newest");
    expect(params.get("taskId")).toBe("focused");
    expect(parseTaskFilters(params).sort).toBe("newest");
    expect(
      filterAndSortTasks([a, b, c], manual, Date.now(), new Map([["a", 1]])).map((t) => t.id),
    ).toEqual(["b", "c", "a"]);
  });
});
