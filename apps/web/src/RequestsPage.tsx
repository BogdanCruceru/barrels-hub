import type {
  AuthPrincipal,
  DirectoryUserDto,
  ManagerNotificationDto,
  ReviewDecisionInput,
  TaskSummaryDto,
  WorkRequestDto,
  WorkRequestKind,
  WorkRequestStatus,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  assignRequest,
  decideAssignment,
  decideRequestReview,
  getTaskSummary,
  listAssignableUsers,
  listInbox,
  listManagerNotifications,
  listRequests,
  markManagerNotificationRead,
  takeRequestForReview,
  verifyTaskResolution,
} from "./api";
import { AttachmentPanel } from "./attachments/AttachmentPanel";
import { canUploadReportForRequest } from "./attachments/attachment-upload-state";
import { useAuth } from "./auth";

const kindLabels: Record<WorkRequestKind, string> = {
  APPROVAL_REQUEST: "Aprobare",
  PROBLEM_REPORT: "Problemă",
  SUGGESTION: "Sugestie",
};

const statusLabels: Record<WorkRequestStatus, string> = {
  ACCEPTED: "Acceptată",
  APPROVED: "Aprobată",
  ASSIGNED: "Atribuită",
  AWAITING_ASSIGNMENT_APPROVAL: "Așteaptă aprobarea atribuirii",
  AWAITING_TRIAGE: "În așteptarea triajului",
  CANCELLED: "Anulată",
  CLOSED: "Închisă",
  IMPLEMENTED: "Implementată",
  IN_PROGRESS: "În rezolvare",
  IN_REVIEW: "În analiză",
  NEW: "Nouă",
  REJECTED: "Respinsă",
  REOPENED: "Redeschisă",
  RESOLVED: "Rezolvată",
  SUBMITTED: "Trimisă",
  TRIAGE: "În triere",
  VERIFIED: "Verificată",
  WAITING: "În așteptare",
};

type RequestStatusTone = "negative" | "neutral" | "positive" | "review";

function requestStatusTone(status: WorkRequestStatus): RequestStatusTone {
  if (status === "IN_REVIEW") return "review";
  if (
    status === "ACCEPTED" ||
    status === "APPROVED" ||
    status === "CLOSED" ||
    status === "IMPLEMENTED" ||
    status === "RESOLVED" ||
    status === "VERIFIED"
  ) {
    return "positive";
  }
  if (status === "CANCELLED" || status === "REJECTED") return "negative";
  return "neutral";
}

const reviewManagerRoles = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
]);

function canDecideReview(principal: AuthPrincipal, item: WorkRequestDto): boolean {
  return (
    item.status === "IN_REVIEW" &&
    (item.kind === "APPROVAL_REQUEST" || item.kind === "SUGGESTION") &&
    principal.locationIds.includes(item.locationId) &&
    principal.roles.some((role) => reviewManagerRoles.has(role))
  );
}

function awaitsInitialReview(item: WorkRequestDto): boolean {
  return (
    item.status === "SUBMITTED" &&
    (item.kind === "APPROVAL_REQUEST" || item.kind === "SUGGESTION")
  );
}

function hasReviewDetails(item: WorkRequestDto): boolean {
  return item.kind === "APPROVAL_REQUEST" || item.kind === "SUGGESTION";
}

interface ResolutionVerificationProps {
  notification: ManagerNotificationDto;
  onDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  principal: AuthPrincipal;
  token: string;
}

export interface ResolutionVerificationPolicy {
  canConfirmClose: boolean;
  canReopen: boolean;
  selfVerificationBlocked: boolean;
}

export function resolutionVerificationPolicy(
  notification: ManagerNotificationDto,
  principal: AuthPrincipal,
): ResolutionVerificationPolicy {
  const selfVerification = notification.assigneeId === principal.userId;
  const executiveSelfClose =
    selfVerification &&
    principal.roles.includes("EXECUTIVE_MANAGER") &&
    notification.taskStatus === "RESOLVED";
  return {
    canConfirmClose: !selfVerification || executiveSelfClose,
    canReopen: !selfVerification,
    selfVerificationBlocked: selfVerification && !executiveSelfClose,
  };
}

export function ResolutionVerification({
  notification,
  onDecision,
  principal,
  token,
}: ResolutionVerificationProps): React.JSX.Element {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const policy = resolutionVerificationPolicy(notification, principal);

  async function decide(action: "CONFIRM_CLOSE" | "REOPEN"): Promise<void> {
    setError("");
    setPending(true);
    try {
      const updated = await verifyTaskResolution(token, notification.taskId, {
        action,
        reason: reason || undefined,
      });
      if (updated.managerDecision) onDecision(updated.id, updated.managerDecision);
      window.dispatchEvent(new Event("barrels:notifications-changed"));
      window.dispatchEvent(new Event("barrels:tasks-changed"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="verification-panel">
      {policy.canConfirmClose ? (
        <button
          className="primary compact"
          disabled={pending}
          onClick={() => void decide("CONFIRM_CLOSE")}
          type="button"
        >
          Confirmă și închide
        </button>
      ) : null}
      {policy.canReopen ? (
        <>
          <label>
            Motivul redeschiderii
            <textarea
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explică ce nu a fost rezolvat"
              rows={2}
              value={reason}
            />
          </label>
          <button
            className="danger compact"
            disabled={pending || !reason.trim()}
            onClick={() => void decide("REOPEN")}
            type="button"
          >
            Respinge și redeschide
          </button>
        </>
      ) : null}
      {policy.selfVerificationBlocked ? (
        <p className="muted">Responsabilul nu își poate verifica propria rezolvare.</p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function ManagerNotifications({
  focusedTaskId,
  principal,
  token,
}: {
  focusedTaskId: string | null;
  principal: AuthPrincipal;
  token: string;
}): React.JSX.Element {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<ManagerNotificationDto[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void listManagerNotifications(token)
      .then(setNotifications)
      .catch((caught: unknown) =>
        setError(
          caught instanceof Error ? caught.message : "Notificările nu au putut fi încărcate.",
        ),
      )
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (loading || !focusedTaskId) return;
    const notificationCard = document.getElementById(`notification-task-${focusedTaskId}`);
    if (!notificationCard) return;
    notificationCard.scrollIntoView({ behavior: "smooth", block: "center" });
    notificationCard.focus({ preventScroll: true });
  }, [focusedTaskId, loading, notifications]);

  async function openTask(notification: ManagerNotificationDto): Promise<void> {
    setError("");
    try {
      if (!notification.read) {
        const updated = await markManagerNotificationRead(token, notification.id);
        setNotifications((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        window.dispatchEvent(new Event("barrels:notifications-changed"));
      }
      navigate(`/tasks?taskId=${encodeURIComponent(notification.taskId)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Notificarea nu a putut fi actualizată.");
    }
  }

  function recordDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void {
    setNotifications((current) =>
      current.map((notification) =>
        notification.taskId === taskId
          ? {
              ...notification,
              read: true,
              readAt: new Date().toISOString(),
              taskManagerDecision: decision,
              taskStatus: decision === "REOPENED" ? "IN_PROGRESS" : "RESOLVED",
            }
          : notification,
      ),
    );
  }

  const unreadCount = notifications.filter((notification) => !notification.read).length;

  return (
    <section className="notification-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">EVENIMENTE OPERAȚIONALE</p>
          <h2>Blocaje și rezolvări</h2>
        </div>
        <span>
          {unreadCount} {unreadCount === 1 ? "necitită" : "necitite"}
        </span>
      </div>
      {loading ? <p className="muted">Se încarcă notificările…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {!loading && !error && notifications.length === 0 ? (
        <div className="empty">Nu există notificări operaționale.</div>
      ) : null}
      <div className="notification-list">
        {notifications.map((notification) => (
          <article
            className={`notification-card ${notification.read ? "read" : "unread"} ${
              notification.taskId === focusedTaskId ? "focused-task" : ""
            }`}
            id={`notification-task-${notification.taskId}`}
            key={notification.id}
            tabIndex={-1}
          >
            <div
              className={`notification-icon ${
                notification.type === "TASK_BLOCKED"
                  ? "blocked"
                  : notification.type === "TASK_RESOLVED"
                    ? "resolved"
                    : "admin-closed"
              }`}
              aria-hidden="true"
            >
              {notification.type === "TASK_BLOCKED"
                ? "!"
                : notification.type === "TASK_RESOLVED"
                  ? "✓"
                  : "×"}
            </div>
            <div className="notification-body">
              <div className="request-meta">
                <span>
                  {notification.type === "TASK_BLOCKED"
                    ? "Task blocat"
                    : notification.type === "TASK_RESOLVED"
                      ? "Task rezolvat"
                      : "Task închis"}
                </span>
                <span>
                  {notification.taskCode} · {notification.requestCode}
                </span>
              </div>
              <h3>{notification.title}</h3>
              <p>{notification.message}</p>
              {notification.type === "TASK_RESOLVED" &&
              notification.taskStatus === "RESOLVED" &&
              !notification.taskManagerDecision ? (
                <ResolutionVerification
                  notification={notification}
                  onDecision={recordDecision}
                  principal={principal}
                  token={token}
                />
              ) : null}
              {notification.taskManagerDecision ? (
                <p className="manager-decision">
                  {notification.taskManagerDecision === "CLOSED"
                    ? "Rezolvare confirmată · problema este închisă"
                    : "Rezolvare respinsă · taskul a fost redeschis"}
                </p>
              ) : null}
              <div className="notification-footer">
                <time>{new Date(notification.createdAt).toLocaleString("ro-RO")}</time>
                <div className="action-row">
                  {notification.read ? <span>Citită</span> : null}
                  <button
                    className="secondary compact"
                    onClick={() => void openTask(notification)}
                    type="button"
                  >
                    Deschide taskul
                  </button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function AssignedTaskInboxSignal({
  summary,
}: {
  summary: TaskSummaryDto | null;
}): React.JSX.Element {
  if (!summary) {
    return <p className="muted">Se încarcă taskurile noi…</p>;
  }

  return (
    <section className="notification-section" aria-labelledby="assigned-task-inbox-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">TASKURI NOI</p>
          <h2 id="assigned-task-inbox-heading">De preluat</h2>
        </div>
        <span>
          {summary.assigned} {summary.assigned === 1 ? "nou" : "noi"}
        </span>
      </div>
      {summary.assigned ? (
        <Link className="manager-alert" to="/tasks">
          <div>
            <strong>
              Ai {summary.assigned} {summary.assigned === 1 ? "task atribuit" : "taskuri atribuite"}
            </strong>
            <small>Deschide lista și confirmă preluarea.</small>
          </div>
          <span className="task-alert-arrow">Vezi taskurile →</span>
        </Link>
      ) : (
        <div className="empty">Nu există taskuri noi de preluat.</div>
      )}
    </section>
  );
}

interface AssignmentActionsProps {
  item: WorkRequestDto;
  onUpdated(): void;
  token: string;
}

function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const deadlineHours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const deadlineMinutes = Array.from({ length: 12 }, (_, index) =>
  String(index * 5).padStart(2, "0"),
);

function toDueAtIso(
  dateValue: string,
  hourValue: string,
  minuteValue: string,
): string | undefined {
  if (!dateValue || !hourValue || !minuteValue) return undefined;
  const date = new Date(`${dateValue}T${hourValue}:${minuteValue}`);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return undefined;
  return date.toISOString();
}

function AssignmentActions({ item, onUpdated, token }: AssignmentActionsProps): React.JSX.Element {
  const [assignees, setAssignees] = useState<DirectoryUserDto[]>([]);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void listAssignableUsers(token, item.locationId).then((users) => {
      setAssignees(users);
      setSelectedAssigneeId("");
    });
  }, [item.locationId, token]);

  async function act(action: () => Promise<unknown>): Promise<void> {
    setError("");
    setPending(true);
    try {
      await action();
      onUpdated();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    } finally {
      setPending(false);
    }
  }

  function reject(event: FormEvent): void {
    event.preventDefault();
    if (!rejectionReason.trim()) return;
    void act(() => decideAssignment(token, item.id, { action: "REJECT", reason: rejectionReason }));
  }

  function dueAtForRequest(): string | undefined {
    const iso = toDueAtIso(dueDate, dueHour, dueMinute);
    if (!iso) setError("Data și ora termenului sunt obligatorii și trebuie să fie în viitor.");
    return iso;
  }

  const proposal = item.assignmentProposal;
  const now = new Date();
  const today = localDateInputValue(now);
  const deadlineIsValid = Boolean(toDueAtIso(dueDate, dueHour, dueMinute));
  return (
    <div className="assignment-panel">
      {proposal?.status === "PENDING" ? (
        <>
          <div className="proposal-summary">
            <span>Responsabil recomandat</span>
            <strong>{proposal.proposedAssigneeName}</strong>
            {proposal.reason ? <p>Motiv: {proposal.reason}</p> : null}
          </div>
          <div className="action-row">
            <button
              className="primary compact"
              disabled={pending || !deadlineIsValid}
              onClick={() => {
                const iso = dueAtForRequest();
                if (!iso) return;
                void act(() => decideAssignment(token, item.id, { action: "APPROVE", dueAt: iso }));
              }}
              type="button"
            >
              Aprobă atribuirea
            </button>
          </div>
        </>
      ) : null}

      <label>
        Data termenului
        <input
          min={today}
          onChange={(event) => setDueDate(event.target.value)}
          required
          type="date"
          value={dueDate}
        />
      </label>
      <label>
        Ora
        <select onChange={(event) => setDueHour(event.target.value)} required value={dueHour}>
          <option value="">Selectează ora</option>
          {deadlineHours.map((hour) => (
            <option key={hour} value={hour}>
              {hour}
            </option>
          ))}
        </select>
      </label>
      <label>
        Minute
        <select onChange={(event) => setDueMinute(event.target.value)} required value={dueMinute}>
          <option value="">Selectează minutele</option>
          {deadlineMinutes.map((minute) => (
            <option key={minute} value={minute}>
              {minute}
            </option>
          ))}
        </select>
      </label>

      <label>
        {proposal?.status === "PENDING" ? "Alege alt responsabil" : "Atribuie responsabil"}
        <select
          onChange={(event) => setSelectedAssigneeId(event.target.value)}
          value={selectedAssigneeId}
        >
          <option value="">
            {proposal?.status === "PENDING"
              ? "Păstrează responsabilul recomandat"
              : "Selectează responsabilul"}
          </option>
          {assignees.map((assignee) => (
            <option key={assignee.id} value={assignee.id}>
              {assignee.displayName}
            </option>
          ))}
        </select>
      </label>
      <button
        className="secondary compact"
        disabled={pending || !selectedAssigneeId || !deadlineIsValid}
        onClick={() => {
          const iso = dueAtForRequest();
          if (!iso) return;
          void act(() =>
            proposal?.status === "PENDING"
              ? decideAssignment(token, item.id, {
                  action: "CHANGE",
                  assigneeId: selectedAssigneeId,
                  dueAt: iso,
                })
              : assignRequest(token, item.id, { assigneeId: selectedAssigneeId, dueAt: iso }),
          );
        }}
        type="button"
      >
        {proposal?.status === "PENDING" ? "Schimbă și atribuie" : "Atribuie direct"}
      </button>

      {proposal?.status === "PENDING" ? (
        <form className="reject-form" onSubmit={reject}>
          <label>
            Motivul respingerii recomandării
            <textarea
              onChange={(event) => setRejectionReason(event.target.value)}
              required
              rows={2}
              value={rejectionReason}
            />
          </label>
          <button className="danger compact" disabled={pending} type="submit">
            Respinge recomandarea
          </button>
        </form>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function ReviewTakeoverAction({
  item,
  token,
}: {
  item: WorkRequestDto;
  token: string;
}): React.JSX.Element {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function takeForReview(): Promise<void> {
    setPending(true);
    setError("");
    try {
      await takeRequestForReview(token, item.id);
      navigate(`/requests?requestId=${encodeURIComponent(item.id)}`);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Cererea nu a putut fi preluată spre analiză.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="assignment-panel">
      <button
        className="primary compact"
        disabled={pending}
        onClick={() => void takeForReview()}
        type="button"
      >
        Preia spre analiză
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function ReviewDecisionActions({
  item,
  onUpdated,
  token,
}: {
  item: WorkRequestDto;
  onUpdated(item: WorkRequestDto): void;
  token: string;
}): React.JSX.Element {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function decide(action: ReviewDecisionInput["action"]): Promise<void> {
    setPending(true);
    setError("");
    try {
      onUpdated(await decideRequestReview(token, item.id, { action }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="assignment-panel review-decision-actions">
      <button
        className="primary compact"
        disabled={pending}
        onClick={() => void decide(item.kind === "APPROVAL_REQUEST" ? "APPROVE" : "ACCEPT")}
        type="button"
      >
        {item.kind === "APPROVAL_REQUEST" ? "Aprobă" : "Acceptă"}
      </button>
      <button
        className="danger compact"
        disabled={pending}
        onClick={() => void decide("REJECT")}
        type="button"
      >
        Respinge
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

export function RequestsPage({ inbox = false }: { inbox?: boolean }): React.JSX.Element {
  const auth = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<WorkRequestDto[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [taskSummary, setTaskSummary] = useState<TaskSummaryDto | null>(null);
  const [expandedRequestId, setExpandedRequestId] = useState<string | null>(null);
  const focusedRequestId = searchParams.get("requestId");

  useEffect(() => {
    if (!auth.token) return;
    setLoading(true);
    setError("");
    const loader = inbox ? listInbox : listRequests;
    void loader(auth.token)
      .then(setItems)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : "Lista nu a putut fi încărcată."),
      )
      .finally(() => setLoading(false));
  }, [auth.token, inbox, refreshKey]);

  useEffect(() => {
    if (inbox || loading || !focusedRequestId) return;
    const card = document.getElementById(`request-${focusedRequestId}`);
    if (!card) return;
    if (typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    card.focus({ preventScroll: true });
  }, [focusedRequestId, inbox, loading]);

  useEffect(() => {
    if (!auth.token || !inbox) return;
    const token = auth.token;
    const load = (): void => {
      void getTaskSummary(token).then(setTaskSummary, () => undefined);
    };
    load();
    const intervalId = window.setInterval(load, 15_000);
    window.addEventListener("barrels:tasks-changed", load);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("barrels:tasks-changed", load);
    };
  }, [auth.token, inbox]);

  return (
    <section>
      <p className="eyebrow">{inbox ? "DECIZII DE MANAGEMENT" : "ACTIVITATE"}</p>
      <h1>{inbox ? "Inbox management" : "Cererile mele"}</h1>
      {searchParams.get("created") ? (
        <p className="success">Cererea {searchParams.get("created")} a fost înregistrată.</p>
      ) : null}
      {loading ? <p className="muted">Se încarcă…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {inbox && auth.token && auth.principal ? (
        <AssignedTaskInboxSignal summary={taskSummary} />
      ) : null}
      {inbox ? <h2 className="section-title">Necesită atenție</h2> : null}
      {!loading && !error && items.length === 0 ? (
        <div className="empty">
          {inbox ? "Nu există elemente care necesită atenție." : "Nu există cereri vizibile."}
        </div>
      ) : null}
      <div className="request-list">
        {items.map((item) => {
          const canExpand = !inbox && hasReviewDetails(item);
          const expanded =
            canExpand && (expandedRequestId === item.id || focusedRequestId === item.id);
          const showDetails = !canExpand || expanded;
          const detailsId = `request-details-${item.id}`;

          return (
            <article
              className="request-card"
              id={`request-${item.id}`}
              key={item.id}
              tabIndex={-1}
            >
              <div className="request-meta">
                <span>{kindLabels[item.kind]}</span>
                <span>{item.code}</span>
              </div>
              <h2>{item.title}</h2>
              {canExpand ? (
                <button
                  aria-controls={detailsId}
                  aria-expanded={expanded}
                  className="secondary compact"
                  onClick={() => {
                    if (expanded) {
                      setExpandedRequestId(null);
                      if (focusedRequestId === item.id) {
                        const next = new URLSearchParams(searchParams);
                        next.delete("requestId");
                        setSearchParams(next, { replace: true });
                      }
                    } else {
                      setExpandedRequestId(item.id);
                    }
                  }}
                  type="button"
                >
                  {expanded ? "Închide" : "Deschide"}
                </button>
              ) : null}
              {showDetails ? (
                <div id={canExpand ? detailsId : undefined}>
                  <p>{item.description}</p>
                  {item.kind === "APPROVAL_REQUEST" && item.requestedDecision ? (
                    <p>
                      <strong>Decizia solicitată:</strong> {item.requestedDecision}
                    </p>
                  ) : null}
                  {item.kind === "SUGGESTION" && item.expectedBenefit ? (
                    <p>
                      <strong>Beneficiul așteptat:</strong> {item.expectedBenefit}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {item.assignmentProposal && item.assignmentProposal.status !== "PENDING" ? (
                <p className="decision-note">
                  Recomandare: {item.assignmentProposal.proposedAssigneeName} · Decizie:{" "}
                  {item.assignmentProposal.status === "REJECTED"
                    ? "respinsă"
                    : `atribuit lui ${item.assignmentProposal.finalAssigneeName}`}
                </p>
              ) : null}
              {item.administrativeClosureReason ? (
                <div className="administrative-closure-note">
                  <strong>Închis administrativ</strong>
                  <p>Motiv: {item.administrativeClosureReason}</p>
                </div>
              ) : null}
              <div className="request-footer">
                <strong className={`request-status ${requestStatusTone(item.status)}`}>
                  {item.administrativeClosureReason
                    ? "Închis administrativ"
                    : statusLabels[item.status]}
                </strong>
                <time>{new Date(item.createdAt).toLocaleString("ro-RO")}</time>
              </div>
              {auth.token ? (
                <AttachmentPanel
                  allowRequestUpload={Boolean(
                    auth.principal && canUploadReportForRequest(auth.principal, item, inbox),
                  )}
                  targetId={item.id}
                  targetType="request"
                  token={auth.token}
                />
              ) : null}
              {inbox && auth.token ? (
                awaitsInitialReview(item) ? (
                  <ReviewTakeoverAction item={item} token={auth.token} />
                ) : (
                  <AssignmentActions
                    item={item}
                    onUpdated={() => setRefreshKey((current) => current + 1)}
                    token={auth.token}
                  />
                )
              ) : null}
              {!inbox &&
              auth.token &&
              auth.principal &&
              canDecideReview(auth.principal, item) ? (
                <ReviewDecisionActions
                  item={item}
                  onUpdated={(updated) =>
                    setItems((current) =>
                      current.map((candidate) =>
                        candidate.id === updated.id ? updated : candidate,
                      ),
                    )
                  }
                  token={auth.token}
                />
              ) : null}
            </article>
          );
        })}
      </div>
      {inbox && auth.token && auth.principal ? (
        <ManagerNotifications
          focusedTaskId={searchParams.get("taskId")}
          principal={auth.principal}
          token={auth.token}
        />
      ) : null}
    </section>
  );
}
