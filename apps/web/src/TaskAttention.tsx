import { InformationReadButton } from "./attention-overview";
import { Button, Input, Select } from "antd";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BackButton } from "./app-navigation";
import type { ManagerialWorkloadItemDto, TaskAssignmentNotificationDto } from "@barrels/contracts";
import { listManagerialWorkload } from "./api";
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

const assignmentLabels = {
  TASK_ASSIGNED: "Task atribuit",
  TASK_UNACKNOWLEDGED_REMINDER: "Task nepreluat după 5 minute",
  TASK_ACKNOWLEDGED: "Task preluat",
  TASK_STARTED: "Lucrul a început",
} as const;

export function TaskAssignmentNotice({
  item, token, read, showRead, busy, opening = false, onOpen,
}: {
  item: TaskAssignmentNotificationDto;
  token: string;
  read: boolean;
  showRead: boolean;
  busy: boolean;
  opening?: boolean;
  onOpen(): void;
}): React.JSX.Element {
  return (
    <article className={`request-card inbox-item attention-card ${read ? "read" : "unread"}`} aria-label={assignmentLabels[item.type]}>
      <div className="request-meta"><span>{item.task.code}</span><span>{item.task.locationName}</span></div>
      <h3>{item.task.title}</h3>
      <p>{assignmentLabels[item.type]} · {new Date(item.createdAt).toLocaleString("ro-RO")}</p>
      <p className="attention-status">{taskStatusLabels[item.task.status]}</p>
      <TaskSummary task={item.task} />
      <p>{read ? "Citită" : "Necitită"}</p>
      {showRead ? <InformationReadButton token={token} item={{ kind: "assignment", id: item.id }} /> : null}
      <Button aria-busy={opening} disabled={busy} onClick={onOpen}>Deschide taskul</Button>
      {opening ? <span className="muted" role="status">Se deschide notificarea…</span> : null}
    </article>
  );
}

export function TaskAttention({ token }: { token: string }): React.JSX.Element {
  const [state, setState] = useState<{
    token: string;
    items: ManagerialWorkloadItemDto[];
    error: boolean;
    loaded: boolean;
  }>({ token, items: [], error: false, loaded: false });
  const route = useLocation();
  const navigate = useNavigate();
  const filtersState: { query?: string; location?: string; category?: string } = route.state?.workloadFilters ?? {};
  const { query = "", location = "", category = "all" } = filtersState;
  function setFilters(next: typeof filtersState) {
    void navigate({ pathname: route.pathname, search: route.search }, {
      replace: true, preventScrollReset: true, state: { workloadFilters: next },
    });
  }
  const epoch = useRef(0);
  useEffect(() => {
    ++epoch.current;
    let active = true,
      sequence = 0;
    const refresh = async () => {
      const version = ++sequence;
      try {
        const items = await listManagerialWorkload(token);
        if (active && version === sequence) {
          setState({ token, items, error: false, loaded: true });
        }
      } catch {
        if (active && version === sequence) {
          setState({ token, items: [], error: true, loaded: true });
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
  }, [token]);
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
      (category === "all" || item.reasons.includes(category as keyof typeof labels)),
  );
  async function open(item: ManagerialWorkloadItemDto) {
    const version = epoch.current;
    try {
      const fresh = await listManagerialWorkload(token);
      if (version !== epoch.current) return;
      if (!fresh.some(row => row.task.id === item.task.id)) throw new Error();
      navigate(`/tasks?taskId=${encodeURIComponent(item.task.id)}`);
    } catch {
      if (version === epoch.current) {
        setState({ token, items: [], error: true, loaded: true });
      }
    }
  }
  return (
    <section
      className="task-attention"
      aria-label="Workload managerial"
      style={{ minWidth: 0, overflowWrap: "anywhere" }}
    >
      <h2>Necesită intervenție</h2>
      {state.loaded && !state.error ? <p className="list-result-count" role="status">{shown.length} {shown.length === 1 ? "task" : "taskuri"}</p> : null}
      <div className="attention-filters">
          <Input
            aria-label="Caută în Workload"
            placeholder="Caută taskul"
            value={query}
            onChange={(e) => setFilters({ ...filtersState, query: e.target.value })}
            style={{ width: "100%" }}
          />
          <details className="secondary-details">
          <summary>Filtre{location || category !== "all" ? ` (${Number(Boolean(location)) + Number(category !== "all")})` : ""}</summary>
          <div className="attention-filter-options">
          <Select
            aria-label="Locație Workload"
            value={location}
            onChange={(value) => setFilters({ ...filtersState, location: value })}
            style={{ width: "100%" }}
            options={[
              { value: "", label: "Toate locațiile" },
              ...options.locations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
          <Select
            aria-label="Categorie Workload"
            value={category}
            onChange={(value) => setFilters({ ...filtersState, category: value })}
            style={{ width: "100%" }}
            options={[
              { value: "all", label: "Toate situațiile" },
              ...Object.entries(labels).map(([value, label]) => ({ value, label })),
            ]}
          />
          </div>
          </details>
          {query || location || category !== "all" ? <Button onClick={() => setFilters({})}>Resetează filtrele</Button> : null}
      </div>
      {state.error ? (
        <p role="alert">Datele nu pot fi verificate. Informațiile anterioare au fost ascunse.</p>
      ) : null}
      {!state.loaded ? (
        <p>Se încarcă…</p>
      ) : !state.error && !shown.length ? (
        <p>Nu există situații care necesită intervenție pentru filtrele curente.</p>
      ) : null}
      {shown.map((item) => (
        <article
          className="request-card attention-card"
          key={item.task.id}
          style={{ minWidth: 0, overflowWrap: "anywhere" }}
        >
          <div className="request-meta"><span>{item.task.code}</span><span>{item.task.locationName}</span></div>
          <h3>{item.task.title}</h3>
          <ul className="attention-reasons" aria-label="Motive de intervenție">
            {item.reasons.map(reason => <li key={reason}>{labels[reason]}</li>)}
          </ul>
          <p className="attention-status">{taskStatusLabels[item.task.status]}</p>
          <TaskSummary task={item.task} />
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
      <div className="page-title"><BackButton /><h1>Workload managerial</h1></div>
      {auth.token ? <TaskAttention key={auth.token} token={auth.token} /> : null}
    </section>
  );
}
