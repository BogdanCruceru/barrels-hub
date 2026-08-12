import type { ManagerNotificationSummaryDto, TaskSummaryDto } from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { getManagerNotificationSummary, getTaskSummary } from "./api";
import { useAuth } from "./auth";
import {
  getNotificationPermission,
  notifyAboutNewItems,
  requestNotificationPermission,
  updateAppBadge,
} from "./notifications";

export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const isAdminPage = location.pathname.startsWith("/admin");
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [notificationPermission, setNotificationPermission] = useState(getNotificationPermission);
  const lastUnreadNotificationCount = useRef<number | null>(null);

  useEffect(() => {
    if (!auth.token) return;
    const load = async (): Promise<void> => {
      try {
        const [nextTaskSummary, nextNotificationSummary] = await Promise.all([
          getTaskSummary(auth.token ?? ""),
          getManagerNotificationSummary(auth.token ?? ""),
        ]);
        setTaskSummary(nextTaskSummary);
        setNotificationSummary(nextNotificationSummary);
        void updateAppBadge(nextNotificationSummary.unread);

        const previousUnread = lastUnreadNotificationCount.current;
        lastUnreadNotificationCount.current = nextNotificationSummary.unread;
        if (previousUnread !== null && nextNotificationSummary.unread > previousUnread) {
          void notifyAboutNewItems(
            nextNotificationSummary.unread - previousUnread,
            nextNotificationSummary.unread,
          );
        }
      } catch {
        // Individual pages surface actionable API errors; navigation remains usable meanwhile.
      }
    };
    void load();
    const intervalId = window.setInterval(() => void load(), 15_000);
    const reload = (): void => void load();
    window.addEventListener("barrels:tasks-changed", reload);
    window.addEventListener("barrels:notifications-changed", reload);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("barrels:tasks-changed", reload);
      window.removeEventListener("barrels:notifications-changed", reload);
    };
  }, [auth.token, location.pathname]);

  async function enableNotifications(): Promise<void> {
    const permission = await requestNotificationPermission();
    setNotificationPermission(permission);
  }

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
          {notificationPermission === "default" ? (
            <button className="ghost" onClick={() => void enableNotifications()} type="button">
              Activează alertele
            </button>
          ) : null}
          {auth.principal?.roles.includes("EXECUTIVE_MANAGER") ? (
            <NavLink className="ghost admin-link" to={isAdminPage ? "/" : "/admin/users"}>
              {isAdminPage ? "Înapoi acasă" : "Administrare"}
            </NavLink>
          ) : null}
          <button className="ghost" onClick={auth.logout} type="button">
            Deconectează-te
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
      {!isAdminPage ? <nav className="bottom-nav" aria-label="Navigație principală">
        <NavLink to="/">Acasă</NavLink>
        <NavLink to="/new">Creează</NavLink>
        <NavLink to="/requests">Cereri</NavLink>
        <NavLink to="/tasks">
          Taskuri
          {taskSummary?.active ? <span className="task-badge">{taskSummary.active}</span> : null}
        </NavLink>
        <NavLink to="/inbox">
          Inbox
          {notificationSummary?.unread ? (
            <span className="notification-badge">{notificationSummary.unread}</span>
          ) : null}
        </NavLink>
      </nav> : null}
    </div>
  );
}
