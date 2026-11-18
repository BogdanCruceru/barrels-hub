import type { TaskDto, TaskFilterCatalogDto } from "@barrels/contracts";

export const statusChoices = {
  waiting: "Așteaptă preluarea", taken: "Preluat", working: "În lucru", blocked: "Blocat",
  verification: "În așteptarea verificării", verified: "Închis — verificat", closed: "Închis administrativ",
} as const;
export const deadlineChoices = { all: "Toate", overdue: "Întârziate", today: "Azi", tomorrow: "Mâine", week: "Următoarele 7 zile", none: "Fără termen" } as const;
export const typeChoices = { all: "Toate", normal: "Task normal", fulfillment: "Punere în aplicare aprobare" } as const;
export const sortChoices = { attention: "Necesită atenție", newest: "Cele mai noi", due: "Termen apropiat", overdue: "Cele mai întârziate", oldest: "Cele mai vechi" } as const;
export const unassignedDivision = "unassigned";
export type TaskFilterStatus = keyof typeof statusChoices;
export interface TaskFilters {
  q: string;
  loc: string[];
  div: string[];
  who: string;
  st: TaskFilterStatus[];
  due: keyof typeof deadlineChoices;
  type: keyof typeof typeChoices;
  sort: keyof typeof sortChoices;
}
export interface FilterOption { id: string; name: string }
export interface TaskFilterOptions { locations: FilterOption[]; divisions: FilterOption[]; assignees: FilterOption[] }
export function defaultTaskFilters(): TaskFilters {
  return { q: "", loc: [], div: [], who: "", st: [], due: "all", type: "all", sort: "attention" };
}
const unique = (values: string[]) => [...new Set(values)];
function choice<T extends Record<string, string>>(choices: T, value: string | null, fallback: keyof T): keyof T {
  return value && Object.hasOwn(choices, value) ? value as keyof T : fallback;
}
// IDs are checked against the complete authorized response, never used to request more data.
export function parseTaskFilters(params: URLSearchParams, options?: TaskFilterOptions, actorId = ""): TaskFilters {
  const allowed = (key: string, values?: FilterOption[]) => unique(params.getAll(key))
    .filter(id => id.length > 0 && (!values || values.some(option => option.id === id)));
  const who = params.get("who") ?? "";
  return {
    q: params.get("q") ?? "", loc: allowed("loc", options?.locations), div: allowed("div", options?.divisions),
    who: !options || who === actorId || options.assignees.some(option => option.id === who) ? who : "",
    st: unique(params.getAll("st")).filter(value => Object.hasOwn(statusChoices, value)) as TaskFilterStatus[],
    due: choice(deadlineChoices, params.get("due"), "all"),
    type: choice(typeChoices, params.get("type"), "all"),
    sort: choice(sortChoices, params.get("sort"), "attention"),
  };
}
export function serializeTaskFilters(current: URLSearchParams, filters: TaskFilters): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of Object.keys(defaultTaskFilters())) next.delete(key);
  if (filters.q) next.set("q", filters.q);
  for (const key of ["loc", "div", "st"] as const) for (const value of unique(filters[key])) next.append(key, value);
  if (filters.who) next.set("who", filters.who);
  if (filters.due !== "all") next.set("due", filters.due);
  if (filters.type !== "all") next.set("type", filters.type);
  if (filters.sort !== "attention") next.set("sort", filters.sort);
  return next;
}
export function taskFilterOptions(tasks: readonly TaskDto[], catalog?: TaskFilterCatalogDto): TaskFilterOptions {
  const locations = new Map<string, string>(), divisions = new Map<string, string>(), assignees = new Map<string, string>();
  for (const task of tasks) {
    locations.set(task.locationId, task.locationName || "Locație indisponibilă");
    divisions.set(task.responsibleDivisionId ?? unassignedDivision, task.responsibleDivisionId ? task.responsibleDivisionName || "Divizie indisponibilă" : "Neatribuită");
    assignees.set(task.assigneeId, task.assigneeName || "Responsabil indisponibil");
  }
  // Keep authorized historical values, with current catalog names taking precedence.
  for (const location of catalog?.locations ?? []) locations.set(location.id, location.name);
  for (const division of catalog?.divisions ?? []) divisions.set(division.id, division.name);
  const sorted = (map: Map<string, string>) => [...map].map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ro") || a.id.localeCompare(b.id));
  return { locations: sorted(locations), divisions: sorted(divisions), assignees: sorted(assignees) };
}
// Search public content only. Internal UUIDs and organization codes are deliberately excluded.
export const normalizeTaskSearch = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("ro");
export function matchesTaskStatus(task: TaskDto, status: TaskFilterStatus): boolean {
  switch (status) {
    case "waiting": return !task.acknowledgedAt && ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status);
    case "taken": return task.status === "ACKNOWLEDGED" && Boolean(task.acknowledgedAt) && Number.isFinite(Date.parse(task.acknowledgedAt!));
    case "working": return task.status === "IN_PROGRESS";
    case "blocked": return task.status === "BLOCKED";
    case "verification": return task.status === "RESOLVED" && task.managerDecision !== "CLOSED";
    case "verified": return task.status === "RESOLVED" && task.managerDecision === "CLOSED";
    case "closed": return task.status === "ADMIN_CLOSED";
  }
}
export function isTaskOverdue(task: Pick<TaskDto, "dueAt" | "status">, now = Date.now()): boolean {
  return Boolean(task.dueAt) && !["BLOCKED", "RESOLVED", "ADMIN_CLOSED"].includes(task.status)
    && Number.isFinite(Date.parse(task.dueAt!)) && Date.parse(task.dueAt!) < now;
}
const bucharestCalendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest", year: "numeric", month: "2-digit", day: "2-digit" });
// Calendar ordinals, not elapsed 24-hour windows: correct across Bucharest DST transitions.
function bucharestDay(instant: number): number {
  const parts = bucharestCalendar.formatToParts(instant);
  const part = (type: string) => Number(parts.find(value => value.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day")) / 86_400_000;
}
export function matchesTaskDeadline(task: TaskDto, deadline: TaskFilters["due"], now: number): boolean {
  if (deadline === "all") return true;
  if (deadline === "none") return task.dueAt == null;
  if (deadline === "overdue") return isTaskOverdue(task, now);
  const instant = Date.parse(task.dueAt ?? "");
  if (!Number.isFinite(instant)) return false;
  const delta = bucharestDay(instant) - bucharestDay(now);
  return deadline === "today" ? delta === 0 : deadline === "tomorrow" ? delta === 1 : delta >= 0 && delta <= 6;
}
export function filterAndSortTasks(tasks: readonly TaskDto[], filters: TaskFilters, now: number, priorities?: ReadonlyMap<string, number>): TaskDto[] {
  const phrase = normalizeTaskSearch(filters.q.trim());
  const result = tasks.filter(task =>
    (!phrase || [task.title, task.description, task.code, task.sourceRequestCode].some(value => normalizeTaskSearch(value).includes(phrase))) &&
    (!filters.loc.length || filters.loc.includes(task.locationId)) &&
    (!filters.div.length || filters.div.includes(task.responsibleDivisionId ?? unassignedDivision)) &&
    (!filters.who || filters.who === task.assigneeId) &&
    (!filters.st.length || filters.st.some(status => matchesTaskStatus(task, status))) &&
    matchesTaskDeadline(task, filters.due, now) &&
    (filters.type === "all" || Boolean(task.fulfillmentApprovalId) === (filters.type === "fulfillment")));
  const due = (task: TaskDto) => Number.isFinite(Date.parse(task.dueAt ?? "")) ? Date.parse(task.dueAt!) : Infinity;
  const newest = (a: TaskDto, b: TaskDto) => b.createdAt.localeCompare(a.createdAt);
  const activityTime = (task: TaskDto): number => {
    const updatedAt = Date.parse(task.updatedAt);
    // MARK_SEEN updates the record, but merely opening Taskuri is not operational activity.
    if (Number.isFinite(updatedAt) && updatedAt !== Date.parse(task.seenAt ?? "")) return updatedAt;
    return Math.max(...[
      task.createdAt, task.acknowledgedAt, task.startedAt, task.blockedAt, task.resolvedAt,
      task.closedAt, task.reopenedAt, task.verifiedAt,
    ].map(value => Date.parse(value ?? "") || 0));
  };
  return result.sort((a, b) => {
    let order = 0;
    if (filters.sort === "attention") {
      order = (priorities?.get(a.id) ?? 4) - (priorities?.get(b.id) ?? 4);
      if (order) return order;
      const aClosed = matchesTaskStatus(a, "closed") || matchesTaskStatus(a, "verified");
      const bClosed = matchesTaskStatus(b, "closed") || matchesTaskStatus(b, "verified");
      order = Number(aClosed) - Number(bClosed);
      if (!order && !aClosed && priorities) order = due(a) - due(b);
      if (!order) order = activityTime(b) - activityTime(a) || newest(a, b);
    }
    else if (filters.sort === "due") order = due(a) - due(b);
    else if (filters.sort === "overdue") {
      order = Number(isTaskOverdue(b, now)) - Number(isTaskOverdue(a, now));
      if (!order && isTaskOverdue(a, now)) order = due(a) - due(b);
      if (!order) order = newest(a, b);
    } else order = filters.sort === "oldest" ? -newest(a, b) : newest(a, b);
    return order || a.id.localeCompare(b.id);
  });
}
// Search has its own always-visible field; sorting is not a filter category.
export function activeTaskFilterCount(filters: TaskFilters): number {
  return [filters.loc.length > 0, filters.div.length > 0, Boolean(filters.who), filters.st.length > 0, filters.due !== "all", filters.type !== "all"].filter(Boolean).length;
}
