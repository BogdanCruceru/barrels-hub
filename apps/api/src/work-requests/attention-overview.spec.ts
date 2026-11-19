import type { AuthPrincipal, TaskDto } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import { type JustificationFact, classifyTaskAttention } from "./task-attention.service";
import { AttentionOverviewService, parseInformationSelection } from "./attention-overview.service";

const user = "11111111-1111-4111-8111-111111111111",
  id = "22222222-2222-4222-8222-222222222222",
  requestId = "33333333-3333-4333-8333-333333333333";
const actor: AuthPrincipal = {
  userId: user,
  displayName: "Synthetic",
  roles: ["EXECUTIVE_MANAGER"],
  locationIds: ["location"],
};
const task = {
  id,
  assigneeId: user,
  locationId: "location",
  status: "ADMIN_CLOSED",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
} as TaskDto;
const pending: JustificationFact = {
  id: requestId,
  state: "PENDING",
  recipient: user,
  response: null,
  tailId: null,
  tailKind: null,
  tailActor: null,
};
const facts = { managerial: true, canWrite: true, assignedAt: "2026-01-01", requests: [pending] };
const classify = (t = task, f = facts, a = actor) =>
  classifyTaskAttention(t, a, f, Date.parse("2026-10-26"));
describe("one canonical Task attention classification", () => {
  it("administrative closure makes a PENDING unacknowledged request historical without modifying it", () => {
    const before = structuredClone(pending),
      state = classify();
    expect(state.priority).toBe(5);
    expect(state.actions).toEqual([]);
    expect(state.workloadReasons).toEqual([]);
    expect(pending).toEqual(before);
  });
  it("retains independently actionable clarification/review after administrative closure", () => {
    const review = { ...pending, state: "COMPLETED", response: requestId };
    expect(classify(task, { ...facts, requests: [review] }).actions).toContain(
      "Analizează justificarea",
    );
    expect(
      classify(task, {
        ...facts,
        requests: [{ ...review, tailId: id, tailKind: "CLARIFICATION_REQUESTED" }],
      }).actions,
    ).toContain("Răspunde clarificării");
  });
  it("a read-only manager is monitoring, never given write authority", () => {
    const s = classify({ ...task, status: "BLOCKED" }, { ...facts, canWrite: false, requests: [] });
    expect(s.priority).toBe(3);
    expect(s.actions).toEqual([]);
  });
  it("personal waiting and overdue Tasks outrank ordinary active Tasks without duplicating them", () => {
    const s = classify(
      { ...task, status: "ASSIGNED", dueAt: "2026-01-01" },
      { ...facts, canWrite: false, managerial: false, requests: [] },
      { ...actor, roles: ["TECHNICAL"] },
    );
    expect(s.priority).toBe(2);
    expect(s.reasons).toContain("De preluat");
    expect(s.reasons).toContain("Termen depășit");
  });
  it("waits five minutes before proposing justification to the assigning author unless overdue", () => {
    const waiting: TaskDto = { ...task, status: "ASSIGNED", assigneeId: id };
    const assignment = { ...facts, requests: [], assigningActorId: actor.userId, assignedAt: "2026-10-26T00:00:00Z" };
    const withinGrace = Date.parse("2026-10-26T00:04:59Z");
    expect(classifyTaskAttention(waiting, actor, assignment, withinGrace).actions).not.toContain("Solicită justificare");
    expect(classifyTaskAttention(waiting, actor, assignment, withinGrace + 1000).actions).toContain("Solicită justificare");
    expect(classifyTaskAttention({ ...waiting, dueAt: "2026-10-26T00:03:00Z" }, actor, assignment, withinGrace).actions)
      .toContain("Solicită justificare");
    expect(classifyTaskAttention(waiting, { ...actor, userId: requestId }, assignment, withinGrace).actions)
      .toContain("Solicită justificare");
  });
  it("verification requires authority and prevents non-Executive self review", () => {
    const t = { ...task, status: "RESOLVED" as const, managerDecision: undefined };
    expect(
      classify(t, { ...facts, requests: [] }, { ...actor, roles: ["DIVISION_MANAGER"] }).actions,
    ).not.toContain("Verifică rezolvarea");
    expect(classify(t, { ...facts, requests: [] }).actions).toContain("Verifică rezolvarea");
  });
  it("a current resume plan is actionable only with the existing assignment authority", () => {
    const f = { ...facts, requests: [], resumeAwaiting: true };
    expect(classify({ ...task, status: "ASSIGNED" }, f).actions).toContain("Revizuiește planul");
    expect(classify(task, f).actions).not.toContain("Revizuiește planul");
    expect(
      classify({ ...task, status: "ASSIGNED" }, f, { ...actor, roles: ["TECHNICAL"] }).actions,
    ).not.toContain("Revizuiește planul");
  });
  it("only the latest clarification operation is actionable", () => {
    const s = classify(task, {
      ...facts,
      requests: [
        {
          ...pending,
          state: "COMPLETED",
          response: requestId,
          tailKind: "CLARIFICATION_REQUESTED",
          tailId: id,
        },
      ],
    });
    expect(s.justificationActions).toEqual([id]);
  });
});
function harness() {
  const requests = {
    listManagerNotifications: vi.fn(async () => [
      { id, taskId: id, type: "TASK_ADMIN_CLOSED", read: false },
    ]),
    listInbox: vi.fn(async () => []),
    markManagerNotificationRead: vi.fn(async () => ({})),
    markDecisionRead: vi.fn(async () => ({})),
  };
  const justifications = {
    inbox: vi.fn(async () => [
      { id: requestId, taskId: id, type: "JUSTIFICATION_REQUESTED", state: "PENDING", read: false },
    ]),
    markNotificationRead: vi.fn(async () => ({})),
  };
  const attention = { states: vi.fn(async () => [classify()]), inbox: vi.fn(async () => []) };
  const database = { query: vi.fn(async () => ({ rows: [] })) };
  const service = new AttentionOverviewService(
    attention as never,
    justifications as never,
    requests as never,
    {} as never,
    database as never,
  );
  return { service, attention, justifications, requests, database };
}
describe("Inbox classification, identity and bounded bulk read", () => {
  it("projects a manager justification action without any notification or own assignment", async () => {
    const h = harness();
    h.requests.listManagerNotifications.mockResolvedValue([]);
    h.justifications.inbox.mockResolvedValue([]);
    const waiting = { ...task, assigneeId: "another-executor", status: "ASSIGNED" as const };
    const state = classify(waiting, { ...facts, requests: [] });
    h.attention.states.mockResolvedValue([state]);
    const s = await h.service.overview(actor);
    expect(s.actionCount).toBe(1);
    expect(s.entries).toEqual([]);
    expect(s.taskActions).toEqual([state]);
    expect(s.taskActions[0]!.actions).toContain("Solicită justificare");
  });
  it("keeps one badge key/card source across assignment, state changes and revoked visibility", async () => {
    const h = harness();
    h.requests.listManagerNotifications.mockResolvedValue([]);
    h.justifications.inbox.mockResolvedValue([]);
    const waiting = { ...task, status: "ASSIGNED" as const };
    const f = { ...facts, managerial: false, canWrite: false, requests: [] };
    h.attention.states.mockResolvedValue([classify(waiting, f)]);
    let s = await h.service.overview(actor);
    expect(s.actionCount).toBe(1);
    expect(s.taskActions.map((s) => s.task.id)).toEqual([id]);
    h.attention.states.mockResolvedValue([
      classify({ ...waiting, status: "ACKNOWLEDGED", acknowledgedAt: "2026-10-26" }, f),
    ]);
    s = await h.service.overview(actor);
    expect(s.actionCount).toBe(0);
    expect(s.taskActions).toEqual([]);
    h.attention.states.mockResolvedValue([
      classify({ ...waiting, assigneeId: "another-executor" }, f),
    ]);
    s = await h.service.overview(actor);
    expect(s.actionCount).toBe(0);
    expect(s.taskActions).toEqual([]);
    h.attention.states.mockResolvedValue([]);
    s = await h.service.overview(actor);
    expect(s.actionCount).toBe(0);
    expect(s.taskActions).toEqual([]);
  });

  it("closed notices are unread information, not actions", async () => {
    const h = harness(),
      s = await h.service.overview(actor);
    expect(s.actionCount).toBe(0);
    expect(s.unreadInformationCount).toBe(2);
  });
  it("counts a Task once across its action and multiple notification types, regardless of read state", async () => {
    const h = harness();
    h.attention.states.mockResolvedValue([
      {
        ...classify(),
        priority: 1,
        actions: ["Răspunde justificării"],
        justificationActions: [requestId],
      },
    ]);
    const s = await h.service.overview(actor);
    expect(s.actionCount).toBe(1);
    expect(s.taskActions).toEqual([]);
    expect(s.entries.find((e) => e.kind === "justification")?.action).toBe(true);
    h.justifications.inbox.mockResolvedValue([
      { id: requestId, taskId: id, type: "JUSTIFICATION_REQUESTED", state: "PENDING", read: true },
    ]);
    expect((await h.service.overview(actor)).actionCount).toBe(1);
  });
  it("marks eligible information using the authenticated actor; unknown/foreign IDs are skipped", async () => {
    const h = harness();
    const result = await h.service.markInformationRead(
      {
        items: [
          { kind: "manager", id },
          { kind: "manager", id: requestId },
        ],
      },
      actor,
    );
    expect(result.results.map((r) => r.status)).toEqual(["read", "skipped"]);
    expect(h.requests.markManagerNotificationRead).toHaveBeenCalledWith(id, actor);
  });
  it("does not mark an action even when the browser submits it", async () => {
    const h = harness();
    h.attention.states.mockResolvedValue([
      {
        ...classify(),
        priority: 1,
        actions: ["Răspunde justificării"],
        justificationActions: [requestId],
      },
    ]);
    expect(
      (
        await h.service.markInformationRead(
          { items: [{ kind: "justification", id: requestId }] },
          actor,
        )
      ).results[0]?.status,
    ).toBe("skipped");
    expect(h.justifications.markNotificationRead).not.toHaveBeenCalled();
  });
  it("rejects userId injection and oversized/invalid selections; deduplicates retry input", () => {
    expect(() =>
      parseInformationSelection({ userId: user, items: [{ kind: "manager", id }] }),
    ).toThrow();
    expect(() =>
      parseInformationSelection({
        items: Array.from({ length: 101 }, () => ({ kind: "manager", id })),
      }),
    ).toThrow();
    expect(() =>
      parseInformationSelection({ items: [{ kind: "manager", id: "invalid" }] }),
    ).toThrow();
    expect(
      parseInformationSelection({
        items: [
          { kind: "manager", id },
          { kind: "manager", id },
        ],
      }),
    ).toHaveLength(1);
  });
  it("isolates failures and never includes later arrivals outside the explicit selection", async () => {
    const h = harness();
    h.requests.markManagerNotificationRead.mockRejectedValue(
      new Error("Synthetic transport failure"),
    );
    const result = await h.service.markInformationRead(
      {
        items: [
          { kind: "manager", id },
          { kind: "justification", id: requestId },
        ],
      },
      actor,
    );
    expect(result.results.map((r) => r.status)).toEqual(["failed", "read"]);
    expect(h.justifications.markNotificationRead).toHaveBeenCalledTimes(1);
  });
  it("retries of read information do not write again", async () => {
    const h = harness();
    h.requests.listManagerNotifications.mockResolvedValue([
      { id, taskId: id, type: "TASK_ADMIN_CLOSED", read: true },
    ]);
    await Promise.all([
      h.service.markInformationRead({ items: [{ kind: "manager", id }] }, actor),
      h.service.markInformationRead({ items: [{ kind: "manager", id }] }, actor),
    ]);
    expect(h.requests.markManagerNotificationRead).not.toHaveBeenCalled();
  });
});
