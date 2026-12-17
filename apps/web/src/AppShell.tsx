import { CommunicationAlerts } from "./communications/CommunicationAlerts";
import { ChatIcon } from "./communications/ChatIcon";
import { unreadConversations } from "./communications/presentation";
import type {
  ManagerNotificationSummaryDto,
  TaskSummaryDto,
  AttentionBadgeDto,
  AttentionOverviewDto,
} from "@barrels/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ApiError, getManagerNotificationSummary, getTaskSummary, getAttentionOverview,
  subscribeReleaseCompatibility, supportsCommunications, supportsProblemTriage,
} from "./api";
import { useAuth } from "./auth";
import { commercial } from "./commercial/entry";
import { brand } from "./brand";
import { AppBackNavigation, appNavigationState } from "./app-navigation";
import { AiHelpAssistant } from "./AiHelpAssistant";
import { adminCategories } from "./AdminWorkspace";
import { confirmDiscardDraft, managedNavigationBlocker } from "./NavigationLeaveGuard";
import { FollowUpFeedback } from "./FollowUpFeedback";
import type { ShellCounters } from "./attention-overview";

type CounterKey = "tasks" | "notifications" | "inbox";
type CounterSlot = { inFlight: boolean; pending: boolean };

export function AppShell(): React.JSX.Element {
  const auth = useAuth();
  const location = useLocation();
  const adminPath = location.pathname.replace(/\/$/, "");
  const adminWorkspace = adminPath === "/admin/ai-analytics" || adminCategories.some(({ path }) => path === adminPath);
  const chatDetail = /^\/communications\/(?!new\/?$)[^/]+\/?$/.test(location.pathname);
  const shell = useRef<HTMLDivElement>(null);
  const bottomNav = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = bottomNav.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const resize = () => root.style.setProperty("--mobile-nav-height", Math.ceil(nav.getBoundingClientRect().height) + "px");
    const observer = new ResizeObserver(resize);
    observer.observe(nav, { box: "border-box" });
    resize();
    return () => {
      observer.disconnect();
      root.style.removeProperty("--mobile-nav-height");
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = shell.current?.parentElement;
    if (!chatDetail || !viewport || !element) return;
    // Mobile keyboards can resize the visual viewport without resizing the page.
    const resize = () => {
      if (viewport.scale !== 1) return;
      element.style.setProperty("--chat-height", viewport.height + "px");
      element.style.setProperty("--chat-offset", viewport.offsetTop + "px");
      element.toggleAttribute("data-chat-tight-keyboard", viewport.height < 320 &&
        window.innerHeight - viewport.height > 120 &&
        document.activeElement?.matches(".mode-reply textarea") === true);
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      element.style.removeProperty("--chat-height");
      element.style.removeProperty("--chat-offset");
      element.removeAttribute("data-chat-tight-keyboard");
    };
  }, [chatDetail]);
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
  const showInbox = location.pathname.replace(/\/$/, "") === "/inbox";
  const navigationState = appNavigationState(location);
  const path = location.pathname.replace(/\/$/, "") || "/";
  const section = path.startsWith("/communications") ? "/inbox" : path === "/new" || path === "/suggestions" ? "/" : path;
  const counterContext = JSON.stringify([
    window.location.origin, auth.token,
    auth.principal?.userId,
    [...new Set(auth.principal?.roles ?? [])].sort(),
    [...new Set(auth.principal?.locationIds ?? [])].sort(),
  ]);
  const attentionView = useMemo(() => ({ showInbox }), [showInbox, counterContext]);
  const activeAttentionView = useRef(attentionView);
  activeAttentionView.current = attentionView;
  const previousView = useRef({ counterContext, showInbox });
  const [loadedContext, setLoadedContext] = useState(counterContext);
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [notificationSummary, setNotificationSummary] =
    useState<ManagerNotificationSummaryDto | null>(null);
  const [attentionOverview, setAttentionOverview] = useState<{
    view: typeof attentionView; data: AttentionOverviewDto | AttentionBadgeDto;
  }>();
  const [counterErrors, setCounterErrors] = useState<string[]>([]);
  const currentCounters = loadedContext === counterContext && Boolean(auth.token);
  const result = currentCounters && attentionOverview?.view === attentionView ? attentionOverview.data : undefined;
  const inboxOverview = result && !("signalCount" in result) ? result : undefined;
  const manager = auth.principal?.roles.some(role =>
    ["EXECUTIVE_MANAGER", "LOCATION_MANAGER", "DIVISION_MANAGER"].includes(role),
  );
  const inboxEntries = inboxOverview?.entries ?? [];
  const actionTaskIds = new Set([
    ...(inboxOverview?.taskActions ?? []).map(({ task }) => task.id),
    ...inboxEntries.filter(entry => entry.action).map(entry => entry.taskId),
  ]);
  const newCommunicationTaskIds = new Set(inboxEntries
    .filter(entry => entry.taskId && !entry.read && !actionTaskIds.has(entry.taskId) &&
      (entry.kind === "conversation" || entry.assignmentType === "TASK_ACKNOWLEDGED" || entry.assignmentType === "TASK_STARTED"))
    .map(entry => entry.taskId));
  const unreadRedirections = inboxEntries.filter(entry => entry.kind === "redirection" && !entry.read).length;
  const inboxSignalCount = result && "signalCount" in result
    ? result.signalCount : (inboxOverview?.actionCount ?? 0) + newCommunicationTaskIds.size + unreadRedirections;
  // An older v21 API ignores view=badge and includes readable Task states.
  const legacyActiveTasks = taskSummary?.singleActiveTaskId === undefined && taskSummary?.active === 1
    ? inboxOverview?.tasks?.filter(({ task }) => task.assigneeId === auth.principal?.userId
      && task.status !== "RESOLVED" && task.status !== "ADMIN_CLOSED") : undefined;
  const singleActiveTaskId = taskSummary?.singleActiveTaskId ??
    (legacyActiveTasks?.length === 1 ? legacyActiveTasks[0]!.task.id : null);

  useEffect(() => {
    const token = auth.token;
    let active = true;
    let revision = 0;
    let attentionRevision = 0;
    let foregroundHandled = document.visibilityState === "visible" && document.hasFocus();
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
        if (!active || document.visibilityState === "hidden") return;
        if (slot.inFlight) {
          if (!poll) slot.pending = true;
          return;
        }
        slot.inFlight = true;
        const version = revision;
        const view = activeAttentionView.current;
        const attentionVersion = attentionRevision;
        const current = () => active && version === revision &&
          (key !== "inbox" || (view === activeAttentionView.current && attentionVersion === attentionRevision));
        void Promise.resolve().then(async () => {
          try {
            // StrictMode/teardown may cancel this scheduled read before it starts.
            if (!current() || document.visibilityState === "hidden") return;
            const value = await read();
            if (!current()) return;
            apply(value);
            setCounterErrors((errors) => errors.filter((error) => error !== key));
          } catch (error: unknown) {
            if (!current()) return;
            if ((view.showInbox && key === "inbox") || (error instanceof ApiError && [401, 403, 404].includes(error.status))) clear();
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
    const inbox = singleFlight<AttentionOverviewDto | AttentionBadgeDto>("inbox",
      () => activeAttentionView.current.showInbox ? getAttentionOverview(token, true) : getAttentionOverview(token, true, "badge"),
      data => setAttentionOverview({ view: activeAttentionView.current, data }), () => setAttentionOverview(undefined));
    const operations = { tasks, notifications, inbox };
    const load = (key?: CounterKey, poll = false): void => {
      if (key) operations[key](poll);
      else { tasks(poll); notifications(poll); inbox(poll); }
    };
    refreshCounters.current = load;
    const refreshCommunications = () => {
      attentionRevision++;
      load("inbox");
    };
    let hasCommunications = supportsCommunications();
    let hasProblemTriage = supportsProblemTriage();
    const unsubscribeRelease = subscribeReleaseCompatibility(() => {
      const available = supportsCommunications();
      const triage = supportsProblemTriage();
      if (available !== hasCommunications || triage !== hasProblemTriage) {
        hasCommunications = available;
        hasProblemTriage = triage;
        refreshCommunications();
      }
    });
    window.addEventListener("barrels:communications-changed", refreshCommunications);
    const onBulkRead = (event: StorageEvent) => {
      if (event.key === "barrels:communications-read-change")
        window.dispatchEvent(new Event("barrels:communications-changed"));
    };
    window.addEventListener("storage", onBulkRead);
    load();
    // A blur/hidden -> focus/visible pair is one return to the application.
    const reset = (): void => {
      revision++;
      setTaskSummary(null);
      setNotificationSummary(null);
      setAttentionOverview(undefined);
      for (const slot of Object.values(counterSlots.current)) slot.pending = false;
    };
    let mutationScheduled = false;
    const scheduleRefresh = (): void => {
      if (mutationScheduled) return;
      mutationScheduled = true;
      queueMicrotask(() => {
        mutationScheduled = false;
        if (active) load();
      });
    };
    const onRefresh = (event: Event): void => {
      // A reassignment can remove private entries from the currently open Inbox.
      if (activeAttentionView.current.showInbox) {
        if (event.type === "barrels:tasks-changed") reset();
        else attentionRevision++;
      }
      scheduleRefresh();
    };
    const onAccess = (): void => { reset(); scheduleRefresh(); };
    const onBlur = (): void => { foregroundHandled = false; };
    const onForeground = (): void => {
      if (document.visibilityState === "hidden" || foregroundHandled) return;
      foregroundHandled = true;
      load();
    };
    const onVisible = (): void => {
      if (document.visibilityState === "hidden") { onBlur(); reset(); }
      else onForeground();
    };
    // Keep the 30s counter cadence across route changes. While Inbox is open,
    // the intervening 15s tick also rechecks its detailed authorization.
    let detailOnly = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (!detailOnly) load(undefined, true);
      else if (activeAttentionView.current.showInbox) load("inbox", true);
      detailOnly = !detailOnly;
    }, 15_000);
    const events = ["barrels:tasks-changed", "barrels:notifications-changed"];
    for (const event of events) window.addEventListener(event, onRefresh);
    window.addEventListener("focus", onForeground);
    window.addEventListener("blur", onBlur);
    window.addEventListener("online", onAccess);
    window.addEventListener("barrels:task-access-revalidate", onAccess);
    window.addEventListener("barrels:request-access-revalidate", onAccess);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unsubscribeRelease();
      window.removeEventListener("barrels:communications-changed", refreshCommunications);
      window.removeEventListener("storage", onBulkRead);
      refreshCounters.current = null;
      window.clearInterval(timer);
      for (const slot of Object.values(counterSlots.current)) slot.pending = false;
      for (const event of events) window.removeEventListener(event, onRefresh);
      window.removeEventListener("focus", onForeground);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("online", onAccess);
      window.removeEventListener("barrels:task-access-revalidate", onAccess);
      window.removeEventListener("barrels:request-access-revalidate", onAccess);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [auth.token, counterContext]);

  useEffect(() => {
    const previous = previousView.current;
    previousView.current = { counterContext, showInbox };
    if (previous.counterContext === counterContext && previous.showInbox !== showInbox) {
      // Only attention changes representation at the Inbox boundary.
      setAttentionOverview(undefined);
      setCounterErrors(errors => errors.filter(error => error !== "inbox"));
      refreshCounters.current?.("inbox");
    }
  }, [counterContext, showInbox]);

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
    if (adminWorkspace) {
      const reason = managedNavigationBlocker();
      if (reason?.pending) {
        window.alert(reason.message);
        return;
      }
      if (reason && !confirmDiscardDraft()) return;
    }
    setLogoutError(null);
    try {
      await auth.logout();
    } catch {
      setLogoutError("Deconectarea nu a putut fi confirmată. Încearcă din nou.");
    }
  };

  const isCommercial = brand.id === "report-track" && commercial && !!auth.principal;
  const assistant = auth.principal && auth.token && <AiHelpAssistant showLabel={Boolean(isCommercial)} token={auth.token} accountId={auth.principal.userId}
            key={JSON.stringify([auth.principal.userId, [...auth.principal.roles].sort(), [...auth.principal.locationIds].sort()])} />;
  const layout = (
    <div ref={shell} className={chatDetail ? "app-shell chat-detail" : adminWorkspace ? "app-shell administration-shell" : "app-shell"}>
      {isCommercial && auth.principal ? (
        <commercial.CommercialShell user={auth.principal} manager={Boolean(manager)} navRef={bottomNav}
          ai={assistant} logout={logout} active={currentCounters ? taskSummary?.active : undefined}
          overdue={currentCounters ? taskSummary?.overdue : undefined} signals={inboxSignalCount} messages={result?.communicationUnread} />
      ) : (
      <header className="topbar">
        <Link aria-label="Acasă" className="topbar-brand" to="/" state={navigationState}
          onClick={event => {
            if (path === "/" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) event.preventDefault();
          }}>
          <img className="topbar-logo" src={brand.logo.headerSrc ?? brand.logo.src} alt={brand.logo.alt} />
          <div>
            {brand.logo.compact ? <p className="eyebrow">{brand.headerLabel}</p> : null}
            <strong>{adminWorkspace ? "Administrare" : auth.principal?.displayName}</strong>
          </div>
        </Link>
        <div className="topbar-actions">
          {assistant}
          {auth.principal?.roles.includes("EXECUTIVE_MANAGER") ? (
            <>
              <div className="desktop-admin-actions">
                {adminWorkspace ? <div className="admin-operator"><strong>{auth.principal.displayName}</strong><small>Executive Manager</small></div> : null}
                <nav aria-label="Administrare" className="admin-navigation">
                  {!adminWorkspace && adminCategories.map(({ path, label }) => <NavLink key={path} className="ghost admin-link" state={navigationState} to={path}>{label}</NavLink>)}
                  <NavLink className="ghost admin-link" state={navigationState} to="/admin/reports">
                    Rapoarte
                  </NavLink>
                </nav>
                <button className="ghost" onClick={() => void logout()} type="button">
                  Ieșire
                </button>
              </div>
              {adminWorkspace ? <div className="mobile-admin-actions">
                <NavLink className="ghost admin-link" state={navigationState} to="/admin/reports">Rapoarte</NavLink>
                <button className="ghost" onClick={() => void logout()} type="button">Ieșire</button>
              </div> : <div className="mobile-admin-menu" ref={adminMenuRef}>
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
                    {adminCategories.map(({ path, label }) => <NavLink
                      key={path} className="mobile-admin-menu-link" onClick={() => setAdminMenuOpen(false)}
                      role="menuitem" state={navigationState} to={path}>{label}</NavLink>)}
                    <NavLink
                      className="mobile-admin-menu-link"
                      onClick={() => setAdminMenuOpen(false)}
                      role="menuitem"
                      state={navigationState}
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
              </div>}
            </>
          ) : (
            <button className="ghost" onClick={() => void logout()} type="button">
              Ieșire
            </button>
          )}
        </div>
      </header>)}
      {logoutError ? (
        <p className="error logout-error" role="alert">
          {logoutError}
        </p>
      ) : null}
      {auth.principal && (
        <CommunicationAlerts key={auth.principal.userId} signal={result?.communicationSignal}
          checkedAt={result?.communicationCheckedAt} />
      )}
      {!isCommercial && (
      <nav className="bottom-nav" aria-label="Navigație principală" ref={bottomNav}>
        <BottomNavLink to="/" icon="home" active={section === "/"} state={navigationState}>Acasă</BottomNavLink>
        <BottomNavLink to="/requests" icon="requests" active={section === "/requests"} state={navigationState}>Cereri</BottomNavLink>
        <BottomNavLink to="/tasks" icon="tasks" active={section === "/tasks"} state={navigationState}>
          <span>Taskuri</span>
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
        </BottomNavLink>
        <BottomNavLink to="/inbox" icon="inbox" active={section === "/inbox"} state={navigationState}>
          <span>Inbox</span>
          <span className="inbox-tab-signals">
            {inboxSignalCount ? (
              <span className="notification-badge" title="Taskuri sau cereri de urmărit"
                aria-label={`${inboxSignalCount} taskuri sau cereri de urmărit`}>{inboxSignalCount}</span>
            ) : null}
            {!!result?.communicationUnread && (
              <span className="communication-nav-badge" title={unreadConversations(result.communicationUnread)}
                aria-label={unreadConversations(result.communicationUnread)}>
                <span aria-hidden="true">✉</span>{result.communicationUnread}
              </span>
            )}
          </span>
        </BottomNavLink>
        {manager ? <BottomNavLink to="/workload" icon="workload" active={section === "/workload"} state={navigationState}>Workload</BottomNavLink> : null}
      </nav>
      )}
      <main className="content">
        <div id="notification-navigation-status" />
        {auth.principal && auth.token && <FollowUpFeedback userId={auth.principal.userId} token={auth.token} />}
        {currentCounters && counterErrors.length > 0 ? (
          <p className="muted" role="status">
            Contoarele nu au putut fi actualizate. Se reîncearcă automat.
          </p>
        ) : null}
        <Outlet context={{
          ...(isCommercial && result ? { signalCount: inboxSignalCount } : {}),
          communicationUnread:result?.communicationUnread,
          communicationHiddenUnread:result?.communicationHiddenUnread,
          taskSummary: currentCounters ? taskSummary : null,
          notificationSummary: currentCounters ? notificationSummary : null,
          singleActiveTaskId: currentCounters ? singleActiveTaskId : null,
          detail: showInbox && auth.token ? {
            token: auth.token, data: inboxOverview, error: currentCounters && counterErrors.includes("inbox"),
          } : undefined,
        } satisfies ShellCounters} />
      </main>

    </div>
  );
  return <AppBackNavigation manager={manager} key={auth.principal?.userId}>{layout}</AppBackNavigation>;
}

function BottomNavLink({ to, icon, active, state, children }: {
  to: string;
  icon: React.ComponentProps<typeof ChatIcon>["name"];
  active: boolean;
  state: ReturnType<typeof appNavigationState>;
  children: React.ReactNode;
}) {
  return <Link to={to} state={state} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
    <ChatIcon name={icon} />
    {children}
  </Link>;
}
