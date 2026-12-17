import { brand } from "./brand";
import { commercial } from "./commercial/entry";
import { unreadConversations } from "./communications/presentation";
import { useShellCounters } from "./attention-overview";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { listAdminLocations } from "./api";
import { useAuth } from "./auth";
import { appNavigationState } from "./app-navigation";
import { ChatIcon } from "./communications/ChatIcon";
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
  const counters = useShellCounters();
  const { taskSummary, singleActiveTaskId, notificationSummary } = counters ?? {};

  const quick = <HomeActions/>;
  const extras = <>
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
      {brand.id !== "report-track" && <InstallAppButton />}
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
  </>;
  if (brand.id === "report-track" && commercial && auth.principal) {
    return <commercial.CommandHome user={auth.principal} token={auth.token ?? null} quick={quick}>
      {extras}
    </commercial.CommandHome>;
  }
  return (
    <section>
      <p className="eyebrow">BUN VENIT</p>
      <h1>Ce ai nevoie să faci?</h1>
      {auth.principal?.roles.some(role=>["EXECUTIVE_MANAGER","LOCATION_MANAGER","DIVISION_MANAGER"].includes(role))
        ? <Link to="/workload">Workload managerial — situații care necesită intervenție</Link> : null}
      <p className="muted">Locațiile tale: {auth.principal?.locationIds.length ?? 0}</p>
      {extras}
      {quick}
    </section>
  );
}

export function HomeActions(){
  const navigationState = appNavigationState(useLocation());
  const communicationUnread = useShellCounters()?.communicationUnread ?? 0;
  return (
      <div className="home-quick-actions">
        <Link className="action-card problem" to="/new?kind=PROBLEM_REPORT" state={navigationState}>
          <ChatIcon name="warning" />
          <strong>Raportează o problemă</strong>
          <small>Defecțiuni și incidente</small>
        </Link>
        <Link className="action-card information" to="/communications" state={navigationState}>
          <div className="home-action-icon">
            <ChatIcon name="messages" />
            {communicationUnread > 0 ? (
              <>
                <span className="home-action-badge" aria-hidden="true">{communicationUnread > 99 ? "99+" : communicationUnread}</span>
                <span className="sr-only">{unreadConversations(communicationUnread)}</span>
              </>
            ) : null}
          </div>
          <strong>Informări</strong>
          <small>Conversații cu colegii</small>
        </Link>
        <Link className="action-card approval" to="/new?kind=APPROVAL_REQUEST" state={navigationState}>
          <ChatIcon name="approval" />
          <strong>Solicită o aprobare</strong>
          <small>Cere o decizie</small>
        </Link>
        <Link className="action-card suggestion" to="/new?kind=SUGGESTION" state={navigationState}>
          <ChatIcon name="bulb" />
          <strong>Sugestii</strong>
          <small>Propune o idee</small>
        </Link>
      </div>
  );
}
