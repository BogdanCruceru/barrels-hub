import type {
  ManagerNotificationSummaryDto,
  TaskSummaryDto,
  AttentionOverviewDto,
} from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ApiError, getManagerNotificationSummary, getTaskSummary, getAttentionOverview } from "./api";
import { useAuth } from "./auth";
import { brand } from "./brand";
import { useConversationSound } from "./conversation-sound";

type CounterKey = "tasks" | "notifications" | "inbox";
type CounterSlot = { inFlight: boolean; pending: boolean };


export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const adminMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const refreshCounters = useRef<((key?: CounterKey, poll?: boolean) => void) | null>(null);
  // Ownership lasts for this AppShell, not just one auth-context effect.
  const counterSlots = useRef<Record<CounterKey, CounterSlot>>({
    tasks: { inFlight: false, pending: false },
    notifications: { inFlight: false, pending: false },
    inbox: { inFlight: false, pending: false },
  });
  const previousPath = useRef(location.pathname);
  const counterContext = JSON.stringify([
    auth.token,
    auth.principal?.userId,
    [...new Set(auth.principal?.roles ?? [])].sort(),
    [...new Set(auth.principal?.locationIds ?? [])].sort(),
  ]);
  const [loadedContext, setLoadedContext] = useState(counterContext);
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [attentionOverview, setAttentionOverview] = useState<AttentionOverviewDto>();
  const [counterErrors, setCounterErrors] = useState<string[]>([]);
  const currentCounters = loadedContext === counterContext && Boolean(auth.token);
  const inboxOverview = currentCounters ? attentionOverview : undefined;
  const manager = auth.principal?.roles.some(role =>
    ["EXECUTIVE_MANAGER", "LOCATION_MANAGER", "DIVISION_MANAGER"].includes(role),
  );
  const conversationSound = useConversationSound(manager && auth.token ? counterContext : undefined, inboxOverview);
  const inboxEntries = inboxOverview?.entries ?? [];
  const actionTaskIds = new Set([
    ...(inboxOverview?.taskActions ?? []).map(({ task }) => task.id),
    ...inboxEntries.filter(entry => entry.action).map(entry => entry.taskId),
  ]);
  const newCommunicationTaskIds = new Set(inboxEntries
    .filter(entry => entry.taskId && !entry.read && !actionTaskIds.has(entry.taskId) &&
      (entry.kind === "conversation" || entry.assignmentType === "TASK_ACKNOWLEDGED" || entry.assignmentType === "TASK_STARTED"))
    .map(entry => entry.taskId));
  const inboxSignalCount = (inboxOverview?.actionCount ?? 0) + newCommunicationTaskIds.size;

  useEffect(() => {
    const token = auth.token;
    let active = true;
    setLoadedContext(counterContext);
    setTaskSummary(null);
    setNotificationSummary(null);
    setAttentionOverview(undefined);
    setCounterErrors([]);
    if (!token) return;

    // Polls skip busy endpoints. Only meaningful events/context changes request
    // one follow-up, which must use the latest context after the old read settles.
    const singleFlight = <T,>(
      key: CounterKey,
      read: () => Promise<T>,
      apply: (value: T) => void,
      clear: () => void,
    ): ((poll?: boolean) => void) => {
      const slot = counterSlots.current[key];
      const refresh = (poll = false): void => {
        if (!active) return;
        if (slot.inFlight) {
          if (!poll) slot.pending = true;
          return;
        }
        slot.inFlight = true;
        void Promise.resolve().then(async () => {
          try {
            // StrictMode/teardown may cancel this scheduled read before it starts.
            if (!active) return;
            const value = await read();
            if (!active) return;
            apply(value);
            setCounterErrors((errors) => errors.filter((error) => error !== key));
          } catch (error: unknown) {
            if (!active) return;
            // An authoritative denial is not a transient transport failure.
            if (error instanceof ApiError && [401, 403].includes(error.status)) clear();
            setCounterErrors((errors) => errors.includes(key) ? errors : [...errors, key]);
          } finally {
            slot.inFlight = false;
            if (slot.pending) {
              slot.pending = false;
              // Never call this old context's refresh closure from finally.
              refreshCounters.current?.(key);
            }
          }
        });
      };
      return refresh;
    };
    const tasks = singleFlight("tasks", () => getTaskSummary(token), setTaskSummary, () => setTaskSummary(null));
    const notifications = singleFlight("notifications", () => getManagerNotificationSummary(token), setNotificationSummary, () => setNotificationSummary(null));
    const inbox = singleFlight("inbox", () => getAttentionOverview(token, true),
      setAttentionOverview, () => setAttentionOverview(undefined));
    const operations = { tasks, notifications, inbox };
    const load = (key?: CounterKey, poll = false): void => {
      if (key) operations[key](poll);
      else { tasks(poll); notifications(poll); inbox(poll); }
    };
    refreshCounters.current = load;
    load();
    // Same refresh events as the Task-access watcher, but polls are deliberately
    // separate: that watcher's single callback cannot distinguish trigger kinds.
    const onRefresh = (): void => load();
    const onVisible = (): void => {
      if (document.visibilityState === "visible") load();
    };
    const timer = window.setInterval(() => load(undefined, true), 15_000);
    const events = ["focus", "barrels:task-access-revalidate", "barrels:tasks-changed", "barrels:notifications-changed"];
    for (const event of events) window.addEventListener(event, onRefresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      refreshCounters.current = null;
      // Discard old-context demand, but NEVER release an unsettled request's slot.
      for (const slot of Object.values(counterSlots.current)) slot.pending = false;
      window.clearInterval(timer);
      for (const event of events) window.removeEventListener(event, onRefresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [auth.token, counterContext]);

  useEffect(() => {
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    refreshCounters.current?.();
  }, [location.pathname]);

  useEffect(() => {
    if (!adminMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && !adminMenuRef.current?.contains(event.target)) {
        setAdminMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setAdminMenuOpen(false);
        if (adminMenuRef.current?.contains(document.activeElement)) {
          adminMenuTriggerRef.current?.focus();
        }
      }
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
          {brand.logo.compact ? <img className="topbar-logo" src={brand.logo.src} alt={brand.logo.alt} /> : null}
          <div>
            <p className="eyebrow">{brand.headerLabel}</p>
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
                  ref={adminMenuTriggerRef}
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
      <nav className="bottom-nav" aria-label="Navigație principală">
        <NavLink to="/">Acasă</NavLink>
        <NavLink to="/new">Creează</NavLink>
        <NavLink to="/requests">Cereri</NavLink>
        <NavLink to="/tasks">
          Taskuri
          {currentCounters && taskSummary?.active ? (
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
          {inboxSignalCount ? <span className="notification-badge" title="Taskuri sau cereri de urmărit" aria-label={`${inboxSignalCount} taskuri sau cereri de urmărit`}>{inboxSignalCount}</span> : null}
        </NavLink>
        {manager ? <NavLink to="/workload">Workload</NavLink> : null}
      </nav>
      <main className="content">
        {currentCounters && counterErrors.length > 0 ? (
          <p className="muted" role="status">
            Contoarele nu au putut fi actualizate. Se reîncearcă automat.
          </p>
        ) : null}
        <Outlet context={conversationSound} />
      </main>

    </div>
  );
}
