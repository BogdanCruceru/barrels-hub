import type { TaskDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { activeTaskFilterCount, defaultTaskFilters, filterAndSortTasks, matchesTaskDeadline, matchesTaskStatus, parseTaskFilters, serializeTaskFilters, taskFilterOptions, type TaskFilters, type TaskFilterStatus } from "./task-filters";

const now = Date.parse("2026-09-07T12:00:00Z");
const base: TaskDto = {
  id: "internal-id", code: "BT-123", sourceRequestId: "source-uuid", sourceRequestCode: "BR-456",
  title: "Înlocuire Țeavă", description: "Repară ușa bucătăriei", locationId: "loc-a", locationName: "Barrels Pub",
  responsibleDivisionId: "div-a", responsibleDivisionName: "Tehnic", assigneeId: "user-a", assigneeName: "Ana",
  status: "IN_PROGRESS", acknowledgedAt: "2026-09-06T09:00:00Z", blockedReviewAt: null,
  createdAt: "2026-09-01T09:00:00Z", updatedAt: "2026-09-07T09:00:00Z", dueAt: "2026-09-07T15:00:00Z",
};
const other: TaskDto = { ...base, id: "other", locationId: "loc-b", locationName: "Nava", responsibleDivisionId: null, assigneeId: "user-b", assigneeName: "Ion", status: "BLOCKED" };
const select = (patch: Partial<TaskFilters>, tasks = [base, other]) => filterAndSortTasks(tasks, { ...defaultTaskFilters(), ...patch }, now).map(task => task.id);

describe("Task filter predicates", () => {
  it("unions dynamic zero-Task catalog options with historical Task values and prefers current business names", () => {
    const catalog = {
      locations: [{ id: "zero-location", name: "Synthetic corner" }, { id: base.locationId, name: "Renamed location" }],
      divisions: [{ id: "zero-division", name: "Synthetic team" }, { id: "another-division", name: "Another team" }],
    };
    const options = taskFilterOptions([base, other], catalog);
    expect(options.locations).toContainEqual({ id: "zero-location", name: "Synthetic corner" });
    expect(options.locations).toContainEqual({ id: base.locationId, name: "Renamed location" });
    expect(options.locations).toContainEqual({ id: other.locationId, name: "Nava" });
    expect(options.divisions).toEqual(expect.arrayContaining([...catalog.divisions, { id: "div-a", name: "Tehnic" }]));
    expect(options.assignees).toEqual(taskFilterOptions([base, other]).assignees);
    expect(parseTaskFilters(new URLSearchParams("loc=zero-location&div=zero-division"), options)).toMatchObject({ loc: ["zero-location"], div: ["zero-division"] });
    expect(select({ loc: ["zero-location"] })).toEqual([]);
    expect(select({ div: ["zero-division"] })).toEqual([]);
  });
  it.each(["inlocuire teava", "ÎNLOCUIRE", "usa bucatariei", "bt-123", "BR-456"])("searches normalized public content: %s", q => {
    expect(select({ q }, [base])).toEqual([base.id]);
  });
  it.each(["internal-id", "source-uuid", "loc-a", "Tehnic"])("does not search internal IDs or organization fields: %s", q => {
    expect(select({ q }, [base])).toEqual([]);
  });
  it("combines locations and divisions with OR, categories and assignee with AND", () => {
    expect(select({ loc: ["loc-a", "loc-b"] })).toHaveLength(2);
    expect(select({ div: ["div-a", "unassigned"] })).toHaveLength(2);
    expect(select({ loc: ["loc-b"], div: ["unassigned"], who: "user-b", st: ["working", "blocked"] })).toEqual([other.id]);
    expect(select({ loc: ["loc-a"], div: ["unassigned"] })).toEqual([]);
    expect(select({ who: "user-a" })).toEqual([base.id]);
    expect(select({ q: "unmatched", who: "user-a" })).toEqual([]);
  });
  it.each(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"] as const)("takeover remains explicit in %s", status => {
    expect(matchesTaskStatus({ ...base, status, acknowledgedAt: undefined }, "waiting")).toBe(true);
    expect(matchesTaskStatus({ ...base, status }, "waiting")).toBe(false);
  });
  it.each([
    ["taken", "ACKNOWLEDGED", undefined], ["working", "IN_PROGRESS", undefined], ["blocked", "BLOCKED", undefined],
    ["verification", "RESOLVED", undefined], ["verified", "RESOLVED", "CLOSED"], ["closed", "ADMIN_CLOSED", undefined],
  ] as const)("maps %s to canonical lifecycle state", (filter, status, managerDecision) => {
    const task = { ...base, status, managerDecision };
    expect(matchesTaskStatus(task, filter)).toBe(true);
    expect(matchesTaskStatus(task, "waiting")).toBe(false);
    expect(matchesTaskStatus({ ...task, status: "ASSIGNED" }, filter)).toBe(false);
  });
  it("distinguishes verification and administrative closure and rejects invalid acknowledgement", () => {
    expect(matchesTaskStatus({ ...base, status: "RESOLVED", managerDecision: "CLOSED" }, "verification")).toBe(false);
    expect(matchesTaskStatus({ ...base, status: "RESOLVED" }, "verified")).toBe(false);
    expect(matchesTaskStatus({ ...base, status: "ACKNOWLEDGED", acknowledgedAt: "bad" }, "taken")).toBe(false);
    expect(matchesTaskStatus({ ...base, status: "ADMIN_CLOSED", acknowledgedAt: undefined }, "waiting")).toBe(false);
  });
  it("status OR produces each task once even when predicates overlap", () => {
    expect(select({ st: ["waiting", "working"] }, [{ ...base, acknowledgedAt: undefined }])).toEqual([base.id]);
  });
  it("uses only canonical identity for Task type, not an approval-like title", () => {
    const normal = { ...base, title: "Executare aprobare: normal" };
    const child = { ...other, title: "Ordinary title", fulfillmentApprovalId: "approval" };
    expect(select({ type: "normal" }, [normal, child])).toEqual([normal.id]);
    expect(select({ type: "fulfillment" }, [normal, child])).toEqual([child.id]);
  });
  it("derives stable option lists from all authorized data with no technical codes", () => {
    const tasks = [base, { ...base, id: "duplicate" }, { ...other, responsibleDivisionCode: "SECRET_CODE" }];
    const options = taskFilterOptions(tasks);
    expect(options.locations.map(option => option.name)).toEqual(["Barrels Pub", "Nava"]);
    expect(options.divisions).toContainEqual({ id: "unassigned", name: "Neatribuită" });
    expect(options.assignees.map(option => option.id)).toEqual(["user-a", "user-b"]);
    expect(JSON.stringify(options)).not.toContain("SECRET_CODE");
    select({ loc: ["loc-a"] }, tasks);
    expect(taskFilterOptions(tasks)).toEqual(options);
  });
});

describe("Europe/Bucharest deadline calendar boundaries", () => {
  it("matches the existing active overdue definition, including exact boundary and invalid dates", () => {
    for (const status of ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED", "RESOLVED", "ADMIN_CLOSED"] as const) {
      expect(matchesTaskDeadline({ ...base, status, dueAt: "2026-09-07T11:59:59Z" }, "overdue", now)).toBe(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"].includes(status));
    }
    expect(matchesTaskDeadline({ ...base, dueAt: new Date(now).toISOString() }, "overdue", now)).toBe(false);
    expect(matchesTaskDeadline({ ...base, dueAt: "bad" }, "overdue", now)).toBe(false);
  });
  it.each([
    ["today", "2026-09-06T21:00:00Z", true], ["today", "2026-09-07T20:59:59Z", true],
    ["today", "2026-09-07T21:00:00Z", false], ["tomorrow", "2026-09-07T21:00:00Z", true],
    ["tomorrow", "2026-09-08T21:00:00Z", false], ["week", "2026-09-13T20:59:59Z", true],
    ["week", "2026-09-13T21:00:00Z", false], ["week", "2026-09-06T20:59:59Z", false],
  ] as const)("%s at %s is %s", (filter, dueAt, expected) => {
    expect(matchesTaskDeadline({ ...base, dueAt, status: "RESOLVED" }, filter, now)).toBe(expected);
  });
  it.each([
    ["2026-03-28T22:30:00Z", "2026-03-29T20:59:59Z", "2026-03-29T21:00:00Z"],
    ["2026-10-24T21:30:00Z", "2026-10-25T21:59:59Z", "2026-10-25T22:00:00Z"],
  ])("handles DST calendar days starting at %s", (current, end, next) => {
    expect(matchesTaskDeadline({ ...base, dueAt: end }, "today", Date.parse(current))).toBe(true);
    expect(matchesTaskDeadline({ ...base, dueAt: next }, "today", Date.parse(current))).toBe(false);
    expect(matchesTaskDeadline({ ...base, dueAt: next }, "tomorrow", Date.parse(current))).toBe(true);
  });
  it("recognizes absent/null deadlines without classifying invalid dates as absent", () => {
    expect(matchesTaskDeadline({ ...base, dueAt: undefined }, "none", now)).toBe(true);
    expect(matchesTaskDeadline({ ...base, dueAt: null } as unknown as TaskDto, "none", now)).toBe(true);
    expect(matchesTaskDeadline({ ...base, dueAt: "bad" }, "none", now)).toBe(false);
    expect(matchesTaskDeadline({ ...base, dueAt: undefined }, "today", now)).toBe(false);
  });
});

describe("Task filter URL state", () => {
  const options = taskFilterOptions([base, other]);
  it("round-trips multi-values, preserves taskId and unrelated navigation, and resets only owned keys", () => {
    const filters: TaskFilters = { q: "Țeavă & ușă", loc: ["loc-a", "loc-b"], div: ["unassigned"], who: "user-a", st: ["blocked", "working"], due: "week", type: "normal", sort: "due" };
    const url = serializeTaskFilters(new URLSearchParams("taskId=internal-id&from=inbox"), filters);
    expect(parseTaskFilters(url, options, "user-a")).toEqual(filters);
    expect(url.get("taskId")).toBe(base.id);
    expect(serializeTaskFilters(url, defaultTaskFilters()).toString()).toBe("taskId=internal-id&from=inbox");
  });
  it("ignores unknown enums, stale organization/user IDs and duplicate values", () => {
    expect(parseTaskFilters(new URLSearchParams("loc=unauthorized&loc=loc-a&loc=loc-a&div=stale&who=stranger&st=blocked&st=__proto__&due=bad&type=bad&sort=bad"), options, "actor")).toEqual({ ...defaultTaskFilters(), loc: ["loc-a"], st: ["blocked"] });
  });
  it("supports Taskurile mele even when the actor has no assigned Tasks, without fetching users", () => {
    const state = parseTaskFilters(new URLSearchParams("who=actor"), options, "actor");
    expect(state.who).toBe("actor");
    expect(filterAndSortTasks([base, other], state, now)).toEqual([]);
  });
  it("parsing different history entries restores state without local persistence", () => {
    const before = serializeTaskFilters(new URLSearchParams(), { ...defaultTaskFilters(), q: "first" });
    const after = serializeTaskFilters(before, { ...defaultTaskFilters(), loc: ["loc-b"] });
    expect(parseTaskFilters(before, options).q).toBe("first");
    expect(parseTaskFilters(after, options).loc).toEqual(["loc-b"]);
    expect(parseTaskFilters(before, options).loc).toEqual([]);
  });
  it("counts active categories, excluding search and sort", () => {
    expect(activeTaskFilterCount({ ...defaultTaskFilters(), q: "phrase", sort: "due", loc: ["a", "b"], st: ["blocked", "working", "waiting"] as TaskFilterStatus[], due: "today" })).toBe(3);
  });
});

describe("Task sorting", () => {
  const tasks: TaskDto[] = [
    { ...base, id: "c", dueAt: undefined, createdAt: "2026-09-03T00:00:00Z" },
    { ...base, id: "b", dueAt: "2026-09-05T00:00:00Z", createdAt: "2026-09-02T00:00:00Z" },
    { ...base, id: "a", dueAt: "2026-09-04T00:00:00Z", createdAt: "2026-09-02T00:00:00Z" },
    { ...base, id: "d", dueAt: "2026-09-01T00:00:00Z", status: "BLOCKED" },
  ];
  it("preserves attention priority and promotes operational activity within the same priority and respects explicit sorts", () => {
    const rows: TaskDto[] = [
      { ...base, id: "old-closed", status: "ADMIN_CLOSED", createdAt: "2026-08-01T00:00:00Z", dueAt: "2026-08-02T00:00:00Z",
        updatedAt: "2026-09-07T11:00:00Z", closedAt: "2026-09-07T11:00:00Z" },
      { ...base, id: "action", status: "IN_PROGRESS", dueAt: "2026-09-10T00:00:00Z" },
      { ...base, id: "new-closed", status: "RESOLVED", managerDecision: "CLOSED", createdAt: "2026-09-02T00:00:00Z", dueAt: "2026-09-30T00:00:00Z",
        updatedAt: "2026-09-07T11:30:00Z", seenAt: "2026-09-07T11:30:00Z", verifiedAt: "2026-09-07T08:00:00Z" },
      { ...base, id: "active", status: "IN_PROGRESS", dueAt: "2026-09-08T00:00:00Z" },
      { ...base, id: "early-active", status: "IN_PROGRESS", dueAt: "2026-09-07T00:00:00Z" },
    ];
    const priorities = new Map(rows.map(row => [row.id, row.id === "action" ? 1 : 4]));
    expect(filterAndSortTasks(rows, defaultTaskFilters(), now, priorities).map(row => row.id))
      .toEqual(["action", "early-active", "active", "old-closed", "new-closed"]);
    const creationOrder = select({ sort: "newest" }, rows);
    expect(creationOrder.indexOf("new-closed")).toBeLessThan(creationOrder.indexOf("old-closed"));
    expect(select({ sort: "due" }, rows)).toEqual(["old-closed", "early-active", "active", "action", "new-closed"]);
  });

  it.each([
    ["newest", ["c", "a", "b", "d"]], ["oldest", ["d", "a", "b", "c"]],
    ["due", ["d", "a", "b", "c"]], ["overdue", ["a", "b", "c", "d"]],
  ] as const)("sorts %s deterministically without mutating authorized data", (sort, expected) => {
    expect(select({ sort }, tasks)).toEqual(expected);
    expect(tasks.map(task => task.id)).toEqual(["c", "b", "a", "d"]);
  });
});
