import type { ManagerNotificationSummaryDto, TaskSummaryDto } from "@barrels/contracts";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getManagerNotificationSummary, getTaskSummary, listAdminLocations, listTasks } from "./api";
import { useAuth } from "./auth";
import { PushNotificationsCard } from "./PushNotificationsCard";
import { InstallAppButton } from "./pwa";
import { SetupGuidance } from "./SetupGuidance";

export function HomePage(): React.JSX.Element {
  const auth = useAuth();
  const userId = auth.principal?.userId;
  const executive = auth.principal?.roles.includes("EXECUTIVE_MANAGER") === true;
  const catalogContext = `${auth.token ?? ""}:${userId ?? ""}:${executive}`;
  const [catalogState, setCatalogState] = useState<{ context: string; state: "empty" | "populated" | "error" }>();
  const [catalogRetry, setCatalogRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setCatalogState(undefined);
    if (auth.token && executive) {
      void listAdminLocations(auth.token).then(
        (locations) => { if (current) setCatalogState({ context: catalogContext, state: locations.length ? "populated" : "empty" }); },
        () => { if (current) setCatalogState({ context: catalogContext, state: "error" }); },
      );
    }
    return () => { current = false; };
  }, [auth.token, executive, catalogContext, catalogRetry]);
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [singleActiveTaskId, setSingleActiveTaskId] = useState<string | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);

  useEffect(() => {
    if (!auth.token || !userId) return;
    const token = auth.token;
    const load = (): void => {
      void getTaskSummary(token).then(setTaskSummary, () => undefined);
      void listTasks(token).then(
        (tasks) => {
          const activeTasks = tasks.filter(
            (task) =>
              task.assigneeId === userId &&
              task.status !== "RESOLVED" &&
              task.status !== "ADMIN_CLOSED",
          );
          setSingleActiveTaskId(activeTasks.length === 1 ? (activeTasks[0]?.id ?? null) : null);
        },
        () => setSingleActiveTaskId(null),
      );
      void getManagerNotificationSummary(token).then(setNotificationSummary, () => undefined);
    };
    load();
    const intervalId = window.setInterval(load, 15_000);
    return () => window.clearInterval(intervalId);
  }, [auth.token, userId]);

  return (
    <section>
      <p className="eyebrow">BUN VENIT</p>
      <h1>Ce ai nevoie să faci?</h1>
      {auth.principal?.roles.some(role=>["EXECUTIVE_MANAGER","LOCATION_MANAGER","DIVISION_MANAGER"].includes(role))
        ? <Link to="/workload">Workload managerial — situații care necesită intervenție</Link> : null}
      <p className="muted">Locațiile tale: {auth.principal?.locationIds.length ?? 0}</p>
      {executive && catalogState?.context === catalogContext && catalogState.state === "empty" ? (
        <SetupGuidance title="Configurează organizația">
          <p>Începe cu prima locație, apoi adaugă diviziile și echipa.</p>
          <Link className="primary compact" to="/admin/organization">Creează prima locație</Link>
        </SetupGuidance>
      ) : null}
      {executive && catalogState?.context === catalogContext && catalogState.state === "error" ? (
        <div className="setup-guidance" role="status">
          <p>Organizarea nu a putut fi verificată.</p>
          <button className="secondary compact" type="button" onClick={() => setCatalogRetry((value) => value + 1)}>Încearcă din nou</button>
        </div>
      ) : null}
      <InstallAppButton />
      {auth.token ? <PushNotificationsCard token={auth.token} /> : null}
      {notificationSummary?.unread ? (
        <Link className="manager-alert" to="/inbox">
          <div>
            <span className="eyebrow">NOTIFICĂRI MANAGEMENT</span>
            <strong>
              Ai {notificationSummary.unread}{" "}
              {notificationSummary.unread === 1 ? "notificare nouă" : "notificări noi"}
            </strong>
            <small>
              {notificationSummary.blocked}{" "}
              {notificationSummary.blocked === 1 ? "blocaj" : "blocaje"} ·{" "}
              {notificationSummary.resumed}{" "}
              {notificationSummary.resumed === 1 ? "reluare" : "reluări"} ·{" "}
              {notificationSummary.resolved}{" "}
              {notificationSummary.resolved === 1 ? "rezolvare" : "rezolvări"} ·{" "}
              {notificationSummary.adminClosed}{" "}
              {notificationSummary.adminClosed === 1 ? "închidere" : "închideri"}
            </small>
          </div>
          <span className="task-alert-arrow">Deschide inboxul →</span>
        </Link>
      ) : null}
      {(taskSummary?.blockedActive ?? 0) > 0 ? (
        <Link className="manager-alert" to="/tasks">
          <div>
            <span className="eyebrow">BLOCAJE ACTIVE</span>
            <strong>
              {taskSummary?.blockedNeedsDecision ?? 0} necesită decizie de management
            </strong>
            <small>
              {taskSummary?.blockedActive ?? 0} active · valorile nu depind de citirea Inboxului
            </small>
          </div>
          <span className="task-alert-arrow">Revizuiește blocajele →</span>
        </Link>
      ) : null}
      {taskSummary?.active ? (
        <Link
          className="task-alert"
          to={
            taskSummary.active === 1 && singleActiveTaskId
              ? `/tasks?taskId=${singleActiveTaskId}`
              : "/tasks"
          }
        >
          <div>
            <span className="eyebrow">TASKURI ACTIVE</span>
            <strong>
              Ai {taskSummary.active} {taskSummary.active === 1 ? "task activ" : "taskuri active"}
            </strong>
            <small>
              {taskSummary.overdue
                ? `${taskSummary.overdue} cu termen depășit · declară blocajul`
                : `${taskSummary.inProgress} în lucru · ${taskSummary.blocked} blocate`}
            </small>
          </div>
          <span className="task-alert-arrow">
            {taskSummary.active === 1 && singleActiveTaskId
              ? "Deschide taskul →"
              : "Vezi taskurile →"}
          </span>
        </Link>
      ) : null}
      <div className="action-grid">
        <Link className="action-card problem" to="/new?kind=PROBLEM_REPORT">
          <span>01</span>
          <strong>Raportează o problemă</strong>
          <small>Defecțiuni, incidente și neconformități</small>
        </Link>
        <Link className="action-card approval" to="/new?kind=APPROVAL_REQUEST">
          <span>02</span>
          <strong>Solicită o aprobare</strong>
          <small>Obține o decizie urmărită și auditată</small>
        </Link>
        <Link className="action-card suggestion" to="/new?kind=SUGGESTION">
          <span>03</span>
          <strong>Trimite o sugestie</strong>
          <small>Propune o idee pentru echipă sau locație</small>
        </Link>
      </div>
    </section>
  );
}
