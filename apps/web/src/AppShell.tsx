import type {
  ManagerNotificationSummaryDto,
  TaskSummaryDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { getManagerNotificationSummary, getTaskSummary, listInbox } from "./api";
import { useAuth } from "./auth";
import { watchTaskAccess } from "./task-access-refresh";

function requiresInboxAttention(request: WorkRequestDto): boolean {
  if (request.sourceTaskId && ["SUBMITTED", "IN_REVIEW"].includes(request.status)) return true;
  if (
    !request.decisionReadAt &&
    ((request.kind === "APPROVAL_REQUEST" &&
      (request.status === "APPROVED" || request.status === "REJECTED")) ||
      (request.kind === "SUGGESTION" &&
        (request.status === "ACCEPTED" || request.status === "REJECTED")))
  ) {
    return true;
  }
  if (request.kind === "PROBLEM_REPORT") {
    return (
      request.status === "AWAITING_TRIAGE" ||
      (request.status === "AWAITING_ASSIGNMENT_APPROVAL" &&
        request.assignmentProposal?.status === "PENDING")
    );
  }
  return (
    request.status === "SUBMITTED" &&
    (request.kind === "APPROVAL_REQUEST" || request.kind === "SUGGESTION")
  );
}

export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [requestAttentionCount, setRequestAttentionCount] = useState(0);
  const inboxSignalCount =
    (taskSummary?.assigned ?? 0) + (notificationSummary?.unread ?? 0) + requestAttentionCount;

  // biome-ignore lint/correctness/useExhaustiveDependencies: Route changes deliberately refresh shell counters.
  useEffect(() => {
    if (!auth.token) return;
    let active = true;
    let requestSequence = 0;
    setRequestAttentionCount(0);
    const invalidate = (): void => {
      ++requestSequence;
      setTaskSummary(null);
      setNotificationSummary(null);
    };
    invalidate();
    const load = (): void => {
      const currentRequest = ++requestSequence;
      void getTaskSummary(auth.token ?? "").then(
        value => { if (active && currentRequest === requestSequence) setTaskSummary(value); },
        () => { if (active && currentRequest === requestSequence) setTaskSummary(null); },
      );
      void getManagerNotificationSummary(auth.token ?? "").then(
        value => { if (active && currentRequest === requestSequence) setNotificationSummary(value); },
        () => { if (active && currentRequest === requestSequence) setNotificationSummary(null); },
      );
      void listInbox(auth.token ?? "").then(
        (requests) => { if (active && currentRequest === requestSequence) setRequestAttentionCount(requests.filter(requiresInboxAttention).length); },
        () => { if (active && currentRequest === requestSequence) setRequestAttentionCount(0); },
      );
    };
    load();
    const stop = watchTaskAccess(load);
    window.addEventListener("barrels:notifications-changed", load);
    return () => {
      active = false;
      stop();
      window.removeEventListener("barrels:notifications-changed", load);
    };
  }, [auth.token, location.pathname]);

  useEffect(() => {
    if (!adminMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && !adminMenuRef.current?.contains(event.target)) {
        setAdminMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setAdminMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [adminMenuOpen]);

  const logout = async (): Promise<void> => {
    setLogoutError(null);
    try {
      await auth.logout();
    } catch {
      setLogoutError("Deconectarea nu a putut fi confirmată. Încearcă din nou.");
    }
  };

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
            <>
              <div className="desktop-admin-actions">
                <nav aria-label="Administrare" className="admin-navigation">
                  <NavLink className="ghost admin-link" to="/admin/users">
                    Utilizatori
                  </NavLink>
                  <NavLink className="ghost admin-link" to="/admin/organization">
                    Organizare
                  </NavLink>
                  <NavLink className="ghost admin-link" to="/admin/reports">
                    Rapoarte
                  </NavLink>
                </nav>
                <button className="ghost" onClick={() => void logout()} type="button">
                  Ieșire
                </button>
              </div>
              <div className="mobile-admin-menu" ref={adminMenuRef}>
                <button
                  aria-controls="mobile-admin-menu-items"
                  aria-expanded={adminMenuOpen}
                  aria-haspopup="menu"
                  className="ghost mobile-admin-menu-trigger"
                  onClick={() => setAdminMenuOpen((open) => !open)}
                  type="button"
                >
                  Administrativ
                </button>
                {adminMenuOpen ? (
                  <div
                    aria-label="Meniu administrativ"
                    className="mobile-admin-menu-items"
                    id="mobile-admin-menu-items"
                    role="menu"
                  >
                    <NavLink
                      className="mobile-admin-menu-link"
                      onClick={() => setAdminMenuOpen(false)}
                      role="menuitem"
                      to="/admin/users"
                    >
                      Utilizatori
                    </NavLink>
                    <NavLink
                      className="mobile-admin-menu-link"
                      onClick={() => setAdminMenuOpen(false)}
                      role="menuitem"
                      to="/admin/organization"
                    >
                      Organizare
                    </NavLink>
                    <NavLink
                      className="mobile-admin-menu-link"
                      onClick={() => setAdminMenuOpen(false)}
                      role="menuitem"
                      to="/admin/reports"
                    >
                      Rapoarte
                    </NavLink>
                    <button
                      className="mobile-admin-menu-link"
                      onClick={() => {
                        setAdminMenuOpen(false);
                        void logout();
                      }}
                      role="menuitem"
                      type="button"
                    >
                      Ieșire
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <button className="ghost" onClick={() => void logout()} type="button">
              Ieșire
            </button>
          )}
        </div>
      </header>
      {logoutError ? (
        <p className="error logout-error" role="alert">
          {logoutError}
        </p>
      ) : null}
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
