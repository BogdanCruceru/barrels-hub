import type { ManagerialWorkloadItemDto, TaskDto } from "@barrels/contracts";
import { isTaskOverdue, matchesTaskDeadline } from "../task-filters";

export type Row = ManagerialWorkloadItemDto;
export const personal = (tasks: TaskDto[], userId: string): Row[] =>
  tasks.filter(t => t.assigneeId === userId && t.status !== "ADMIN_CLOSED" && t.status !== "RESOLVED")
    .map(task => ({task,reasons:[]}));

const due = (t: TaskDto) => t.dueAt && Number.isFinite(Date.parse(t.dueAt)) ? Date.parse(t.dueAt) : Infinity;
export function agenda(items: Row[], manager: boolean, now: number) {
  const unique = new Map<string,Row>();
  for (const {task, reasons} of items) {
    unique.set(task.id,{task,reasons:[...new Set([...(unique.get(task.id)?.reasons ?? []),...reasons])]});
  }
  const rows = [...unique.values()].sort((a,b) => due(a.task)-due(b.task) || a.task.id.localeCompare(b.task.id));
  const overdue = rows.filter(r => manager ? r.reasons.includes("overdue") : isTaskOverdue(r.task,now));
  const blocked = rows.filter(r => r.reasons.includes("blocked"));
  const verification = rows.filter(r => r.reasons.includes("verification"));
  const working = rows.filter(r => r.task.status === "IN_PROGRESS");
  const upcoming = rows.filter(({task}) => !["RESOLVED","ADMIN_CLOSED"].includes(task.status)
    && due(task)>=now && matchesTaskDeadline(task,"today",now));
  const priority = manager ? blocked[0] ?? overdue[0] ?? verification[0] ?? rows[0] : overdue[0] ?? rows[0];
  return {rows,priority,blocked,overdue,verification,working,upcoming};
}
