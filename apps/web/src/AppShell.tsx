import type { ManagerNotificationSummaryDto, TaskSummaryDto } from "@barrels/contracts";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { getManagerNotificationSummary, getTaskSummary, listInbox } from "./api";
import { useAuth } from "./auth";

export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [requestAttentionCount, setRequestAttentionCount] = useState(0);
  const inboxSignalCount =
    (taskSummary?.assigned ?? 0) +
    (notificationSummary?.unread ?? 0) +
    requestAttentionCount;

  useEffect(() => {
    if (!auth.token) return;
    const load = (): void => {
      void getTaskSummary(auth.token ?? "").then(setTaskSummary, () => undefined);
      void getManagerNotificationSummary(auth.token ?? "").then(
        setNotificationSummary,
        () => undefined,
      );
      void listInbox(auth.token ?? "").then(
        (requests) =>
          setRequestAttentionCount(
            requests.filter(
              (request) =>
                request.status === "SUBMITTED" &&
                (request.kind === "APPROVAL_REQUEST" || request.kind === "SUGGESTION"),
            ).length,
          ),
        () => undefined,
      );
    };
    load();
    const intervalId = window.setInterval(load, 15_000);
    window.addEventListener("barrels:tasks-changed", load);
    window.addEventListener("barrels:notifications-changed", load);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("barrels:tasks-changed", load);
      window.removeEventListener("barrels:notifications-changed", load);
    };
  }, [auth.token, location.pathname]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <img className="topbar-logo" src="/barrels-logo-white.png" alt="Barrels Pub" />
          <div>
            <p className="eyebrow">OPERATIONS HUB</p>
            <strong>{auth.principal?.displayName}</strong>
          </div>
        </div>
        <div className="topbar-actions">
          {auth.principal?.roles.includes("EXECUTIVE_MANAGER") ? (
            <NavLink className="ghost admin-link" to="/admin/users">
              Administrare
            </NavLink>
          ) : null}
          <button className="ghost" onClick={() => void auth.logout()} type="button">
            Ieșire
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Navigație principală">
        <NavLink to="/">Acasă</NavLink>
        <NavLink to="/new">Creează</NavLink>
        <NavLink to="/requests">Cereri</NavLink>
        <NavLink to="/tasks">
          Taskuri
          {taskSummary?.active ? (
            <span
              className={`task-badge ${taskSummary.overdue ? "overdue" : ""}`}
              title={
                taskSummary.overdue
                  ? `${taskSummary.overdue} taskuri cu termen depășit`
                  : `${taskSummary.active} taskuri active`
              }
            >
              {taskSummary.active}
            </span>
          ) : null}
        </NavLink>
        <NavLink to="/inbox">
          Inbox
          {inboxSignalCount ? <span className="notification-badge">{inboxSignalCount}</span> : null}
        </NavLink>
      </nav>
    </div>
  );
}
