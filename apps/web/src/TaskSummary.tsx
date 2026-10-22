import type { TaskDto, TaskStatus } from "@barrels/contracts";

export const taskStatusLabels: Record<TaskStatus, string> = {
  ACKNOWLEDGED: "Preluat",
  ASSIGNED: "Așteaptă preluarea",
  BLOCKED: "Blocat",
  IN_PROGRESS: "În lucru",
  RESOLVED: "Rezolvat",
  ADMIN_CLOSED: "Închis",
};

/** Presentation only. Eligibility, deadlines and visible Tasks remain server-owned. */
export function TaskSummary({ task }: { task: TaskDto }): React.JSX.Element {
  return <dl className="task-summary" aria-label="Rezumatul taskului">
    <div><dt>Responsabil</dt><dd>{task.assigneeName}</dd></div>
    <div><dt>Termen</dt><dd>{task.dueAt
      ? <time dateTime={task.dueAt}>{new Date(task.dueAt).toLocaleString("ro-RO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time>
      : "Termen nestabilit"}</dd></div>
  </dl>;
}
