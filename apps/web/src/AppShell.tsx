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
import {
  subscribeDeviceToPush,
  syncExistingPushSubscription,
  testDevicePushNotification,
} from "./push";

export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const isAdminPage = location.pathname.startsWith("/admin");
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [notificationPermission, setNotificationPermission] = useState(getNotificationPermission);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const [pushPending, setPushPending] = useState(false);
  const lastUnreadNotificationCount = useRef<number | null>(null);

  useEffect(() => {
    setPushEnabled(false);
    if (!auth.token || notificationPermission !== "granted") return;

    let cancelled = false;
    void syncExistingPushSubscription(auth.token)
      .then((enabled) => {
        if (!cancelled) setPushEnabled(enabled);
      })
      .catch(() => {
        // Butonul rămâne disponibil pentru reîncercare manuală.
      });

    return () => {
      cancelled = true;
    };
  }, [auth.token, notificationPermission]);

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
        const unreadTotal = nextTaskSummary.unread + nextNotificationSummary.unread;
        void updateAppBadge(unreadTotal);

        const previousUnread = lastUnreadNotificationCount.current;
        lastUnreadNotificationCount.current = unreadTotal;
        if (!pushEnabled && previousUnread !== null && unreadTotal > previousUnread) {
          void notifyAboutNewItems(unreadTotal - previousUnread, unreadTotal);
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
  }, [auth.token, location.pathname, pushEnabled]);

  async function enableNotifications(): Promise<void> {
    setPushPending(true);
    setPushMessage("");
    try {
      const permission = await requestNotificationPermission();
      setNotificationPermission(permission);
      if (permission !== "granted") {
        setPushMessage("Permisiunea pentru notificări nu a fost acordată.");
        return;
      }
      if (!auth.token) return;
      await subscribeDeviceToPush(auth.token);
      setPushEnabled(true);
      setPushMessage("Alertele push sunt active pe acest telefon.");
    } catch (caught) {
      setPushMessage(
        caught instanceof Error ? caught.message : "Alertele push nu au putut fi activate.",
      );
    } finally {
      setPushPending(false);
    }
  }

  async function testNotifications(): Promise<void> {
    if (!auth.token) return;
    setPushPending(true);
    setPushMessage("");
    try {
      const result = await testDevicePushNotification(auth.token);
      if (result.sent > 0) {
        setPushMessage("Alerta de test a fost trimisă către acest cont.");
      } else if (result.subscriptions === 0) {
        setPushEnabled(false);
        setPushMessage("Telefonul nu este abonat. Activează din nou alertele.");
      } else {
        setPushEnabled(false);
        setPushMessage("Serviciul push a refuzat alerta. Activează din nou alertele.");
      }
    } catch (caught) {
      setPushMessage(caught instanceof Error ? caught.message : "Testul alertelor a eșuat.");
    } finally {
      setPushPending(false);
    }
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
          {notificationPermission !== "denied" && !pushEnabled ? (
            <button
              className="ghost"
              disabled={pushPending}
              onClick={() => void enableNotifications()}
              type="button"
            >
              {pushPending ? "Se activează…" : "Activează alertele"}
            </button>
          ) : null}
          {pushEnabled ? (
            <button
              className="ghost"
              disabled={pushPending}
              onClick={() => void testNotifications()}
              type="button"
            >
              Testează alertele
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
      {pushMessage ? (
        <p className="push-message" role="status">
          {pushMessage}
        </p>
      ) : null}
      <main className="content">
        <Outlet />
      </main>
      {!isAdminPage ? (
        <nav className="bottom-nav" aria-label="Navigație principală">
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
        </nav>
      ) : null}
    </div>
  );
}
