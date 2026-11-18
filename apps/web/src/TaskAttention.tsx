import type { AttentionOverviewDto } from "@barrels/contracts";
import { InformationReadButton } from "./attention-overview";
import { Button, Input, Select } from "antd";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ManagerialWorkloadItemDto, TaskAssignmentNotificationDto } from "@barrels/contracts";
import { listManagerialWorkload, listTaskAssignmentNotifications } from "./api";
import { watchTaskAccess } from "./task-access-refresh";
import { defaultTaskFilters, filterAndSortTasks, taskFilterOptions } from "./task-filters";
import { useAuth } from "./auth";
import { TaskSummary, taskStatusLabels } from "./TaskSummary";

const labels = {
  unacknowledged: "Nepreluat după 5 minute",
  manual: "Solicitare de justificare activă",
  blocked: "Blocaj activ",
  overdue: "Termen depășit",
  review: "Justificare de analizat",
  verification: "Rezolvare de verificat",
  clarification: "Clarificare de soluționat",
  resume: "Plan de reluare de revizuit",
};
type Item = ManagerialWorkloadItemDto | TaskAssignmentNotificationDto;

const assignmentLabels = {
  TASK_ASSIGNED: "Task atribuit",
  TASK_UNACKNOWLEDGED_REMINDER: "Task nepreluat după 5 minute",
  TASK_ACKNOWLEDGED: "Task preluat",
} as const;

export function TaskAttention({
  token,
  workload = false,
  onCount,
  overview,
}: {
  token: string;
  workload?: boolean;
  overview?: AttentionOverviewDto;
  onCount?: (count: number | null) => void;
}): React.JSX.Element | null {
  const [state, setState] = useState<{
    token: string;
    items: Item[];
    error: boolean;
    loaded: boolean;
  }>({ token, items: [], error: false, loaded: false });
  const [query, setQuery] = useState(""),
    [location, setLocation] = useState(""),
    [category, setCategory] = useState("all");
  const navigate = useNavigate();
  const epoch = useRef(0);
  const load = () =>
    workload ? listManagerialWorkload(token) : listTaskAssignmentNotifications(token);
  useEffect(() => {
    ++epoch.current;
    onCount?.(null);
    let active = true,
      sequence = 0;
    const refresh = async () => {
      const version = ++sequence;
      try {
        const items = await (workload
          ? listManagerialWorkload(token)
          : listTaskAssignmentNotifications(token));
        if (active && version === sequence) {
          setState({ token, items, error: false, loaded: true });
          onCount?.(items.length);
        }
      } catch {
        if (active && version === sequence) {
          setState({ token, items: [], error: true, loaded: true });
          onCount?.(null);
        }
      }
    };
    void refresh();
    const stop = watchTaskAccess(() => void refresh());
    return () => {
      active = false;
      ++sequence;
      ++epoch.current;
      stop();
    };
  }, [token, workload, onCount]);
  const items = state.token === token ? state.items : [];
  const options = taskFilterOptions(items.map((item) => item.task));
  const filters = { ...defaultTaskFilters(), q: query, loc: location ? [location] : [] };
  const matching = new Set(
    filterAndSortTasks(
      items.map((item) => item.task),
      filters,
      Date.now(),
    ).map((task) => task.id),
  );
  const shown = items.filter(
    (item) =>
      matching.has(item.task.id) &&
      (!workload ||
        category === "all" ||
        ("reasons" in item && item.reasons.includes(category as keyof typeof labels))),
  );
  async function open(item: Item) {
    const version = epoch.current;
    try {
      const fresh = await load();
      if (version !== epoch.current) return;
      if (
        !fresh.some(
          (row) =>
            row.task.id === item.task.id &&
            (!("id" in item) || ("id" in row && row.id === item.id)),
        )
      )
        throw new Error();
      navigate(`/tasks?taskId=${encodeURIComponent(item.task.id)}`);
    } catch {
      if (version === epoch.current) {
        setState({ token, items: [], error: true, loaded: true });
        onCount?.(null);
      }
    }
  }
  if (!workload && !items.length && !state.error) return null;
  return (
    <section
      className="task-attention"
      aria-label={workload ? "Workload managerial" : "Notificări de atribuire"}
      style={{ minWidth: 0, overflowWrap: "anywhere" }}
    >
      <h2>{workload ? "Necesită intervenție" : "Atribuiri și preluări"}</h2>
      {workload && state.loaded && !state.error ? <p className="list-result-count" role="status">{shown.length} {shown.length === 1 ? "task" : "taskuri"}</p> : null}
      {workload ? (
        <div className="attention-filters">
          <Input
            aria-label="Caută în Workload"
            placeholder="Caută taskul"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: "100%" }}
          />
          <details className="secondary-details">
          <summary>Filtre{location || category !== "all" ? ` (${Number(Boolean(location)) + Number(category !== "all")})` : ""}</summary>
          <div className="attention-filter-options">
          <Select
            aria-label="Locație Workload"
            value={location}
            onChange={setLocation}
            style={{ width: "100%" }}
            options={[
              { value: "", label: "Toate locațiile" },
              ...options.locations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
          <Select
            aria-label="Categorie Workload"
            value={category}
            onChange={setCategory}
            style={{ width: "100%" }}
            options={[
              { value: "all", label: "Toate situațiile" },
              ...Object.entries(labels).map(([value, label]) => ({ value, label })),
            ]}
          />
          </div>
          </details>
          {query || location || category !== "all" ? <Button onClick={() => {setQuery("");setLocation("");setCategory("all");}}>Resetează filtrele</Button> : null}
        </div>
      ) : null}
      {state.error ? (
        <p role="alert">Datele nu pot fi verificate. Informațiile anterioare au fost ascunse.</p>
      ) : null}
      {!state.loaded ? (
        <p>Se încarcă…</p>
      ) : !state.error && !shown.length ? (
        <p>
          {workload
            ? "Nu există situații care necesită intervenție pentru filtrele curente."
            : "Nu există notificări disponibile."}
        </p>
      ) : null}
      {shown.map((item) => (
        <article
          className="request-card attention-card"
          key={"id" in item ? item.id : item.task.id}
          style={{ minWidth: 0, overflowWrap: "anywhere" }}
        >
          <div className="request-meta"><span>{item.task.code}</span><span>{item.task.locationName}</span></div>
          <h3>{item.task.title}</h3>
          {"reasons" in item ? (
            <ul className="attention-reasons" aria-label="Motive de intervenție">{item.reasons.map((reason) => <li key={reason}>{labels[reason]}</li>)}</ul>
          ) : (
            <p>
              {assignmentLabels[item.type]} ·{" "}
              {new Date(item.createdAt).toLocaleString("ro-RO")}
            </p>
          )}
          <p className="attention-status">{taskStatusLabels[item.task.status]}</p>
          <TaskSummary task={item.task} />
          {!workload && "id" in item && overview ? <p>{overview.entries.find(e=>e.kind==="assignment"&&e.id===item.id)?.read ? "Citită" : "Necitită"}</p> : null}
          {!workload && "id" in item && overview && !overview.entries.find(e=>e.kind==="assignment"&&e.id===item.id)?.read ? <InformationReadButton token={token} item={{kind:"assignment",id:item.id}}/> : null}
          <Button type="default" onClick={() => void open(item)}>Deschide taskul</Button>
        </article>
      ))}
    </section>
  );
}

export function ManagerialWorkloadPage(): React.JSX.Element {
  const auth = useAuth();
  return (
    <section className="workload-page">
      <h1>Workload managerial</h1>
      {auth.token ? <TaskAttention key={auth.token} token={auth.token} workload /> : null}
    </section>
  );
}
