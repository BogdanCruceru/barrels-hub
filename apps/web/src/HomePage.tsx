import type { ManagerNotificationSummaryDto, TaskSummaryDto } from "@barrels/contracts";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getManagerNotificationSummary, getTaskSummary } from "./api";
import { useAuth } from "./auth";
import { InstallAppButton } from "./pwa";
import { PushNotificationsCard } from "./PushNotificationsCard";

export function HomePage(): React.JSX.Element {
  const auth = useAuth();
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);

  useEffect(() => {
    if (!auth.token) return;
    const token = auth.token;
    const load = (): void => {
      void getTaskSummary(token).then(setTaskSummary, () => undefined);
      void getManagerNotificationSummary(token).then(setNotificationSummary, () => undefined);
    };
    load();
    const intervalId = window.setInterval(load, 15_000);
    return () => window.clearInterval(intervalId);
  }, [auth.token]);

  return (
    <section>
      <p className="eyebrow">BUN VENIT</p>
      <h1>Ce ai nevoie să faci?</h1>
      <p className="muted">Locațiile tale: {auth.principal?.locationIds.length ?? 0}</p>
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
              {notificationSummary.resolved}{" "}
              {notificationSummary.resolved === 1 ? "rezolvare" : "rezolvări"} ·{" "}
              {notificationSummary.adminClosed}{" "}
              {notificationSummary.adminClosed === 1 ? "închidere" : "închideri"}
            </small>
          </div>
          <span className="task-alert-arrow">Deschide inboxul →</span>
        </Link>
      ) : null}
      {taskSummary?.active ? (
        <Link className="task-alert" to="/tasks">
          <div>
            <span className="eyebrow">TASKURI DE EXECUTAT</span>
            <strong>
              Ai {taskSummary.active} {taskSummary.active === 1 ? "task activ" : "taskuri active"}
            </strong>
            <small>
              {taskSummary.overdue
                ? `${taskSummary.overdue} cu termen depășit · declară blocajul`
                : taskSummary.unread
                ? `${taskSummary.unread} ${taskSummary.unread === 1 ? "nou" : "noi"} · deschide lista și confirmă preluarea`
                : `${taskSummary.inProgress} în lucru · ${taskSummary.blocked} blocate`}
            </small>
          </div>
          <span className="task-alert-arrow">Vezi taskurile →</span>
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
