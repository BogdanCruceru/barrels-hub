import type {
  AuthPrincipal,
  ManagerNotificationDto,
  ReviewDecisionInput,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  TaskDto,
  WorkRequestDto,
  WorkRequestKind,
  WorkRequestStatus,
} from "@barrels/contracts";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError,
  assignRequest,
  decideAssignment,
  decideRequestReview,
  listRequestAssignmentDivisionOptions as listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees as listAssignmentEligibleAssignees,
  listInbox,
  listManagerNotifications,
  listRequests,
  listTasks,
  markManagerNotificationRead,
  markRequestDecisionRead,
  takeRequestForReview,
  verifyTaskResolution,
} from "./api";
import { AttachmentPanel } from "./attachments/AttachmentPanel";
import { requestPhotoLabels } from "./attachments/attachment-ui-policy";
import { canUploadReportForRequest } from "./attachments/attachment-upload-state";
import { useAuth } from "./auth";
import { watchTaskAccess } from "./task-access-refresh";
import { watchRequestAccess } from "./request-access-refresh";
import { LinkedApprovalInboxActions } from "./TaskApprovalsPanel";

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

type InboxCategory = "APPROVAL" | "SUGGESTION" | "TASK";
type InboxCategoryFilter = "ALL" | InboxCategory;
type InboxReadFilter = "ALL" | "READ" | "UNREAD";

type InboxFeedItem =
  | {
      category: "TASK";
      item: ManagerNotificationDto;
      kind: "notification";
      occurredAt: string;
      unread: boolean;
    }
  | {
      category: InboxCategory;
      item: WorkRequestDto;
      kind: "request";
      occurredAt: string;
      unread: boolean;
    }
  | {
      category: "TASK";
      item: TaskDto;
      kind: "task";
      occurredAt: string;
      unread: true;
    };

const inboxReadFilterOptions: ReadonlyArray<{ label: string; value: InboxReadFilter }> = [
  { label: "Toate", value: "ALL" },
  { label: "Necitite", value: "UNREAD" },
  { label: "Citite", value: "READ" },
];

const inboxCategoryFilterOptions: ReadonlyArray<{
  label: string;
  value: InboxCategoryFilter;
}> = [
  { label: "Toate", value: "ALL" },
  { label: "Task", value: "TASK" },
  { label: "Aprobare", value: "APPROVAL" },
  { label: "Sugestie", value: "SUGGESTION" },
];

function inboxRequestCategory(kind: WorkRequestKind): InboxCategory {
  if (kind === "APPROVAL_REQUEST") return "APPROVAL";
  if (kind === "SUGGESTION") return "SUGGESTION";
  return "TASK";
}

function orderInboxFeedItems(left: InboxFeedItem, right: InboxFeedItem): number {
  if (left.unread !== right.unread) return left.unread ? -1 : 1;
  return right.occurredAt.localeCompare(left.occurredAt);
}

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

function canDecideReview(principal: AuthPrincipal, item: WorkRequestDto): boolean {
  return (
    item.status === "IN_REVIEW" &&
    (item.kind === "APPROVAL_REQUEST" || item.kind === "SUGGESTION") &&
    principal.locationIds.includes(item.locationId) &&
    item.canManageIndependent === true
  );
}

function awaitsInitialReview(item: WorkRequestDto): boolean {
  return (
    item.status === "SUBMITTED" && (item.kind === "APPROVAL_REQUEST" || item.kind === "SUGGESTION")
  );
}

function isReporterDecision(item: WorkRequestDto, principal: AuthPrincipal | null): boolean {
  return Boolean(
    principal &&
      item.reporterId === principal.userId &&
      ((item.kind === "APPROVAL_REQUEST" &&
        (item.status === "APPROVED" || item.status === "REJECTED")) ||
        (item.kind === "SUGGESTION" && (item.status === "ACCEPTED" || item.status === "REJECTED"))),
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

function ManagerNotificationItem({
  focusedTaskId,
  notification,
  onDecision,
  onOpen,
  principal,
  token,
}: {
  focusedTaskId: string | null;
  notification: ManagerNotificationDto;
  onDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  onOpen(notification: ManagerNotificationDto): void;
  principal: AuthPrincipal;
  token: string;
}): React.JSX.Element {
  const blockageNotification = [
    "TASK_BLOCKED",
    "TASK_BLOCKAGE_REVIEW_SCHEDULED",
    "TASK_BLOCKAGE_REVIEW_DUE",
  ].includes(notification.type);
  const canReviewResumePlan = Boolean(
    notification.type === "TASK_RESUMED" &&
      notification.resumePlanState === "AWAITING" &&
      principal.locationIds.includes(notification.locationId) &&
      principal.roles.some(
        (role) => role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER",
      ),
  );
  return (
    <article
      className={`notification-card inbox-item ${notification.read ? "read" : "unread attention"} ${
        notification.taskId === focusedTaskId ? "focused-task" : ""
      }`}
      id={`notification-task-${notification.taskId}`}
      tabIndex={-1}
    >
      <div
        className={`notification-icon ${
          blockageNotification
            ? "blocked"
            : notification.type === "TASK_RESUMED"
              ? "resumed"
            : notification.type === "TASK_RESOLVED"
              ? "resolved"
              : "admin-closed"
        }`}
        aria-hidden="true"
      >
        {blockageNotification
          ? "!"
          : notification.type === "TASK_RESUMED"
            ? "↻"
          : notification.type === "TASK_RESOLVED"
            ? "✓"
            : "×"}
      </div>
      <div className="notification-body">
        <div className="request-meta">
          <span>
            {notification.type === "TASK_BLOCKED"
              ? "Blocaj raportat"
              : notification.type === "TASK_BLOCKAGE_REVIEW_SCHEDULED"
                ? "Blocaj în așteptare"
                : notification.type === "TASK_BLOCKAGE_REVIEW_DUE"
                  ? "Blocaj necesită reevaluare"
              : notification.type === "TASK_RESUMED"
                ? "Lucru reluat"
              : notification.type === "TASK_RESOLVED"
                ? "Rezolvare"
                : "Task"}
          </span>
          <span>
            {notification.taskCode} · Sursă: {notification.requestCode}
          </span>
        </div>
        <h3>{notification.title}</h3>
        <p>{notification.message}</p>
        {blockageNotification && notification.taskStatus === "BLOCKED" ? (
          <p className="manager-decision">
            {notification.blockedReviewAt
              ? Date.parse(notification.blockedReviewAt) <= Date.now()
                ? "Necesită reevaluare"
                : `Reverificare la ${new Date(notification.blockedReviewAt).toLocaleString("ro-RO")}`
              : "Necesită revizuire"}
          </p>
        ) : null}
        {notification.type === "TASK_RESUMED" &&
        notification.dueAt &&
        notification.resumePlanState !== "CONFIRMED" &&
        notification.resumePlanState !== "MODIFIED" ? (
          <p>
            <strong>Noul termen:</strong> {new Date(notification.dueAt).toLocaleString("ro-RO")}
          </p>
        ) : null}
        {notification.type === "TASK_RESUMED" &&
        notification.resumePlanState === "AWAITING" ? (
          <p className="manager-decision">Așteaptă confirmarea planului</p>
        ) : null}
        {notification.type === "TASK_RESUMED" &&
        (notification.resumePlanState === "CONFIRMED" ||
          notification.resumePlanState === "MODIFIED") &&
        notification.resumePlanDecision ? (
          <div className="manager-decision">
            <strong>
              {notification.resumePlanState === "CONFIRMED"
                ? "Plan confirmat"
                : "Plan modificat"}
            </strong>
            <span>
              {notification.resumePlanDecision.decidedByName} ·{" "}
              {new Date(notification.resumePlanDecision.decidedAt).toLocaleString("ro-RO")}
            </span>
            <span>Executant: {notification.resumePlanDecision.resultingAssigneeName}</span>
            <span>
              Termen:{" "}
              {new Date(notification.resumePlanDecision.resultingDueAt).toLocaleString("ro-RO")}
            </span>
          </div>
        ) : null}
        {notification.type === "TASK_RESUMED" &&
        (notification.resumePlanState === "SUPERSEDED" || !notification.resumePlanState) ? (
          <p className="muted">Planul reluării nu mai este curent sau acționabil.</p>
        ) : null}
        {notification.type === "TASK_RESOLVED" &&
        notification.taskStatus === "RESOLVED" &&
        !notification.taskManagerDecision ? (
          <ResolutionVerification
            notification={notification}
            onDecision={onDecision}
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
            {notification.read ? <span>Citită</span> : <strong>Necitită</strong>}
            <button
              className="secondary compact"
              onClick={() => onOpen(notification)}
              type="button"
            >
              {canReviewResumePlan ? "Revizuiește planul" : "Deschide taskul"}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function AssignedTaskInboxItem({ task }: { task: TaskDto }): React.JSX.Element {
  return (
    <article className="request-card inbox-item unread attention task-inbox-item">
      <div className="request-meta">
        <span>Task</span>
        <span>
          {task.code} · Sursă: {task.sourceRequestCode}
        </span>
      </div>
      <h2>{task.title}</h2>
      <p>{task.description}</p>
      <p className="decision-note">Responsabil: {task.assigneeName}</p>
      <div className="request-footer">
        <strong className="request-status neutral">Așteaptă preluarea</strong>
        <time>{new Date(task.createdAt).toLocaleString("ro-RO")}</time>
      </div>
      <div className="inbox-item-actions">
        <Link className="secondary compact" to={`/tasks?taskId=${encodeURIComponent(task.id)}`}>
          Deschide taskul
        </Link>
      </div>
    </article>
  );
}

interface AssignmentActionsProps {
  item: WorkRequestDto;
  loadDivisionOptions(
    locationId: string,
    refresh?: boolean,
  ): Promise<TaskAssignmentDivisionOptionDto[]>;
  onUpdated(): void;
  token: string;
}

const divisionOptionsLoadError =
  "Diviziile disponibile nu au putut fi încărcate. Încearcă din nou.";
const eligibleAssigneesLoadError =
  "Executanții eligibili nu au putut fi încărcați. Încearcă din nou.";
const assigneeUnavailableError =
  "Executantul selectat nu mai este eligibil pentru această divizie. Reîncarcă lista și alege din nou.";
const proposedAssigneeIneligibleError =
  "Executantul propus nu este eligibil pentru divizia selectată. Folosește «Modifică» pentru a alege alt executant.";
const divisionUnavailableError =
  "Divizia selectată nu mai este disponibilă pentru această locație. Reîncarcă opțiunile și încearcă din nou.";
const divisionUnavailableCodes = new Set([
  "responsible_division_inactive",
  "responsible_division_location_inactive",
  "responsible_division_mapping_inactive",
  "responsible_division_not_mapped_to_location",
]);

function isDivisionUnavailableError(caught: unknown): boolean {
  return (
    caught instanceof ApiError &&
    Boolean(caught.stableCode && divisionUnavailableCodes.has(caught.stableCode))
  );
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

function toDueAtIso(dateValue: string, hourValue: string, minuteValue: string): string | undefined {
  if (!dateValue || !hourValue || !minuteValue) return undefined;
  const date = new Date(`${dateValue}T${hourValue}:${minuteValue}`);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return undefined;
  return date.toISOString();
}

function AssignmentActions({
  item,
  loadDivisionOptions,
  onUpdated,
  token,
}: AssignmentActionsProps): React.JSX.Element {
  const [assignees, setAssignees] = useState<TaskAssignmentAssigneeOptionDto[]>([]);
  const [assigneesContext, setAssigneesContext] = useState("");
  const [assigneesLoading, setAssigneesLoading] = useState(false);
  const [assigneesError, setAssigneesError] = useState("");
  const [assigneesReloadKey, setAssigneesReloadKey] = useState(0);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [changingAssignee, setChangingAssignee] = useState(false);
  const [divisionOptions, setDivisionOptions] = useState<TaskAssignmentDivisionOptionDto[]>([]);
  const [divisionOptionsError, setDivisionOptionsError] = useState("");
  const [divisionOptionsLoading, setDivisionOptionsLoading] = useState(true);
  const [divisionOptionsReloadKey, setDivisionOptionsReloadKey] = useState(0);
  const [responsibleDivisionId, setResponsibleDivisionId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("00");
  const [rejectionReason, setRejectionReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const mutationInFlight = useRef(false);
  const proposal = item.assignmentProposal;
  const approvingProposal = proposal?.status === "PENDING" && !changingAssignee;
  const divisionIsValid = Boolean(
    responsibleDivisionId &&
      !divisionOptionsLoading &&
      !divisionOptionsError &&
      divisionOptions.some((division) => division.divisionId === responsibleDivisionId),
  );
  const eligibleContext = divisionIsValid
    ? `${token}:${item.id}:${item.locationId}:${responsibleDivisionId}`
    : "";
  const assigneesReady = Boolean(
    eligibleContext &&
      assigneesContext === eligibleContext &&
      !assigneesLoading &&
      !assigneesError,
  );
  const proposedAssigneeIsEligible =
    assigneesReady && assignees.some((user) => user.userId === proposal?.proposedAssigneeId);
  const selectedAssigneeIsEligible =
    assigneesReady && assignees.some((user) => user.userId === selectedAssigneeId);

  useEffect(() => {
    void divisionOptionsReloadKey;
    let active = true;
    setDivisionOptions([]);
    setResponsibleDivisionId("");
    setSelectedAssigneeId("");
    setDivisionOptionsError("");
    setDivisionOptionsLoading(true);
    void loadDivisionOptions(item.locationId, divisionOptionsReloadKey > 0)
      .then((items) => {
        if (active) setDivisionOptions(items);
      })
      .catch(() => {
        if (active) setDivisionOptionsError(divisionOptionsLoadError);
      })
      .finally(() => {
        if (active) setDivisionOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [divisionOptionsReloadKey, item.id, item.locationId, loadDivisionOptions]);

  useEffect(() => {
    void assigneesReloadKey;
    setSelectedAssigneeId("");
    setAssignees([]);
    setAssigneesContext("");
    setAssigneesError("");
    if (!eligibleContext) {
      setAssigneesLoading(false);
      return;
    }
    let active = true;
    setAssigneesLoading(true);
    void listAssignmentEligibleAssignees(token, item.locationId, responsibleDivisionId)
      .then((users) => {
        if (!active) return;
        setAssignees(users);
        setAssigneesContext(eligibleContext);
      })
      .catch(() => {
        if (active) setAssigneesError(eligibleAssigneesLoadError);
      })
      .finally(() => {
        if (active) setAssigneesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [assigneesReloadKey, eligibleContext, item.locationId, responsibleDivisionId, token]);

  function clearAssignee(): void {
    setSelectedAssigneeId("");
    setAssignees([]);
    setAssigneesContext("");
    setAssigneesError("");
  }

  async function act(action: () => Promise<unknown>): Promise<void> {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    setError("");
    setPending(true);
    try {
      await action();
      setDueDate("");
      setDueHour("");
      setDueMinute("00");
      setResponsibleDivisionId("");
      clearAssignee();
      onUpdated();
    } catch (caught) {
      if (isDivisionUnavailableError(caught)) {
        clearAssignee();
        setResponsibleDivisionId("");
        setDivisionOptions([]);
        setError(divisionUnavailableError);
        setDivisionOptionsReloadKey((current) => current + 1);
      } else if (caught instanceof ApiError && caught.stableCode === "assignee_not_eligible_for_division") {
        clearAssignee();
        setError(assigneeUnavailableError);
        setAssigneesReloadKey((current) => current + 1);
      } else {
        setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
      }
    } finally {
      mutationInFlight.current = false;
      setPending(false);
    }
  }

  function reject(event: FormEvent): void {
    event.preventDefault();
    if (!rejectionReason.trim()) return;
    void act(() => decideAssignment(token, item.id, { action: "REJECT", reason: rejectionReason }));
  }

  function submitAssignment(): void {
    if (mutationInFlight.current) return;
    setError("");
    if (!divisionIsValid) {
      setError("Selectează divizia responsabilă.");
      return;
    }
    if (!assigneesReady) {
      setError(assigneesError || "Așteaptă încărcarea executanților eligibili.");
      return;
    }
    if (approvingProposal && !proposedAssigneeIsEligible) {
      setError(proposedAssigneeIneligibleError);
      return;
    }
    if (!approvingProposal && !selectedAssigneeIsEligible) {
      setError("Selectează executantul.");
      return;
    }
    const iso = toDueAtIso(dueDate, dueHour, dueMinute);
    if (!iso) {
      setError("Data și ora termenului sunt obligatorii și trebuie să fie în viitor.");
      return;
    }
    void act(() =>
      approvingProposal
        ? decideAssignment(token, item.id, {
            action: "APPROVE",
            dueAt: iso,
            responsibleDivisionId,
          })
        : proposal?.status === "PENDING"
          ? decideAssignment(token, item.id, {
              action: "CHANGE",
              assigneeId: selectedAssigneeId,
              dueAt: iso,
              responsibleDivisionId,
            })
          : assignRequest(token, item.id, {
              assigneeId: selectedAssigneeId,
              dueAt: iso,
              responsibleDivisionId,
            }),
    );
  }

  const now = new Date();
  const today = localDateInputValue(now);
  const deadlineIsValid = Boolean(toDueAtIso(dueDate, dueHour, dueMinute));
  return (
    <div className="assignment-panel">
      <label>
        Divizie responsabilă
        <select
          disabled={
            pending ||
            divisionOptionsLoading ||
            Boolean(divisionOptionsError) ||
            divisionOptions.length === 0
          }
          onChange={(event) => {
            clearAssignee();
            setError("");
            setResponsibleDivisionId(event.target.value);
          }}
          required
          value={responsibleDivisionId}
        >
          <option value="">Alege divizia</option>
          {divisionOptions.map((division) => (
            <option key={division.divisionId} value={division.divisionId}>
              {division.code} — {division.name}
            </option>
          ))}
        </select>
        {divisionOptionsLoading ? <small className="helper">Se încarcă diviziile…</small> : null}
        {!divisionOptionsLoading && divisionOptionsError ? (
          <>
            <small className="error">{divisionOptionsError}</small>
            <button
              className="secondary compact"
              disabled={pending}
              onClick={() => setDivisionOptionsReloadKey((current) => current + 1)}
              type="button"
            >
              Reîncearcă
            </button>
          </>
        ) : null}
        {!divisionOptionsLoading && !divisionOptionsError && divisionOptions.length === 0 ? (
          <small className="muted">
            Nu există o divizie activă configurată pentru această locație.
          </small>
        ) : null}
        {!divisionOptionsLoading &&
        !divisionOptionsError &&
        divisionOptions.length > 0 &&
        !responsibleDivisionId ? (
          <small className="helper">Selectează divizia responsabilă.</small>
        ) : null}
      </label>
      {proposal?.status === "PENDING" ? (
        <div className="proposal-summary">
          <span>Executant propus · {approvingProposal ? "Aprobare" : "Modificare"}</span>
          <strong>{proposal.proposedAssigneeName}</strong>
          {proposal.reason ? <p>Motiv: {proposal.reason}</p> : null}
          {approvingProposal && assigneesReady && !proposedAssigneeIsEligible ? (
            <p className="error">{proposedAssigneeIneligibleError}</p>
          ) : null}
          <button
            className="secondary compact"
            disabled={pending}
            onClick={() => {
              setSelectedAssigneeId("");
              setError("");
              setChangingAssignee((current) => !current);
            }}
            type="button"
          >
            {changingAssignee ? "Păstrează recomandarea" : "Modifică"}
          </button>
        </div>
      ) : null}
      {!approvingProposal ? (
        <label>
          {proposal?.status === "PENDING" ? "Alt executant eligibil" : "Executant"}
          <select
            disabled={pending || !assigneesReady || assignees.length === 0}
            onChange={(event) => setSelectedAssigneeId(event.target.value)}
            required
            value={selectedAssigneeId}
          >
            <option value="">
              {!divisionIsValid
                ? "Selectează mai întâi divizia"
                : assigneesLoading
                  ? "Se încarcă executanții..."
                  : "Selectează executantul"}
            </option>
            {assigneesReady ? assignees.map((assignee) => (
              <option key={assignee.userId} value={assignee.userId}>
                {assignee.displayName}
              </option>
            )) : null}
          </select>
        </label>
      ) : null}
      {approvingProposal && !divisionIsValid ? (
        <small className="helper">Selectează mai întâi divizia.</small>
      ) : null}
      {assigneesLoading ? <small className="helper">Se încarcă executanții...</small> : null}
      {assigneesError ? (
        <>
          <small className="error">{assigneesError}</small>
          <button
            className="secondary compact"
            disabled={pending}
            onClick={() => {
              clearAssignee();
              setAssigneesReloadKey((current) => current + 1);
            }}
            type="button"
          >
            Reîncarcă executanții
          </button>
        </>
      ) : null}
      {assigneesReady && assignees.length === 0 ? (
        <small className="muted">
          Nu există utilizatori eligibili configurați pentru această divizie.
        </small>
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
        <select onChange={(event) => setDueMinute(event.target.value)} value={dueMinute}>
          <option value="">Selectează minutele</option>
          {deadlineMinutes.map((minute) => (
            <option key={minute} value={minute}>
              {minute}
            </option>
          ))}
        </select>
      </label>

      <button
        className={approvingProposal ? "primary compact" : "secondary compact"}
        disabled={
          pending ||
          !deadlineIsValid ||
          !divisionIsValid ||
          !(approvingProposal ? proposedAssigneeIsEligible : selectedAssigneeIsEligible)
        }
        onClick={submitAssignment}
        type="button"
      >
        {approvingProposal
          ? "Aprobă atribuirea"
          : proposal?.status === "PENDING"
            ? "Schimbă și atribuie"
            : "Atribuie direct"}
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
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<WorkRequestDto[]>([]);
  const [assignedTasks, setAssignedTasks] = useState<TaskDto[]>([]);
  const [managerNotifications, setManagerNotifications] = useState<ManagerNotificationDto[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [inboxFeedLoading, setInboxFeedLoading] = useState(inbox);
  const [refreshKey, setRefreshKey] = useState(0);
  const [expandedRequestId, setExpandedRequestId] = useState<string | null>(null);
  const [inboxReadFilter, setInboxReadFilter] = useState<InboxReadFilter>("ALL");
  const [inboxCategoryFilter, setInboxCategoryFilter] = useState<InboxCategoryFilter>("ALL");
  const divisionOptionsCache = useRef(
    new Map<string, Promise<TaskAssignmentDivisionOptionDto[]>>(),
  );
  const focusedRequestId = searchParams.get("requestId");
  const focusedTaskId = searchParams.get("taskId");
  const currentSearch = useRef(searchParams);
  currentSearch.current = searchParams;
  const replaceSearch = useRef(setSearchParams);
  replaceSearch.current = setSearchParams;
  // Object identity is a selection-context generation, not a polling counter.
  const requestSelection = useRef({ focusedRequestId, expandedRequestId });
  if (requestSelection.current.focusedRequestId !== focusedRequestId ||
      requestSelection.current.expandedRequestId !== expandedRequestId) {
    requestSelection.current = { focusedRequestId, expandedRequestId };
  }

  const loadDivisionOptions = useCallback(
    (locationId: string, refresh = false): Promise<TaskAssignmentDivisionOptionDto[]> => {
      if (!auth.token) return Promise.reject(new Error("Sesiunea nu este disponibilă."));
      const cacheKey = `${auth.token}:${locationId}`;
      if (refresh) divisionOptionsCache.current.delete(cacheKey);
      const cached = divisionOptionsCache.current.get(cacheKey);
      if (cached) return cached;
      const loading = listAssignmentDivisionOptions(auth.token, locationId).catch((caught) => {
        if (divisionOptionsCache.current.get(cacheKey) === loading) {
          divisionOptionsCache.current.delete(cacheKey);
        }
        throw caught;
      });
      divisionOptionsCache.current.set(cacheKey, loading);
      return loading;
    },
    [auth.token],
  );

  useEffect(() => {
    if (!auth.token) return;
    let active = true;
    let inFlight = false;
    let queued = false;
    setItems([]);
    setLoading(true);
    setError("");
    const loader = inbox ? listInbox : listRequests;
    const token = auth.token;
    const refresh = (): void => {
      // Ordinary hints coalesce without invalidating a valid response in flight.
      if (inFlight) { queued = true; return; }
      inFlight = true;
      const selection = requestSelection.current;
      // Closing/clearing a selection leaves the global list applicable. Switching
      // to another detail does not: refresh again before reconciling that detail.
      const selectionChanged = (): boolean => selection !== requestSelection.current &&
        Boolean(requestSelection.current.focusedRequestId || requestSelection.current.expandedRequestId);
      void loader(token).then(rows => {
        if (!active) return;
        if (selectionChanged()) { queued = true; return; }
        setItems(rows);
        setError("");
        divisionOptionsCache.current.clear();
        const expanded = requestSelection.current.expandedRequestId;
        const nextExpanded = expanded && rows.some(row => row.id === expanded) ? expanded : null;
        const params = new URLSearchParams(currentSearch.current);
        const focused = params.get("requestId");
        if (focused && !rows.some(row => row.id === focused)) {
          params.delete("requestId");
          replaceSearch.current(params, { replace: true });
        }
        setExpandedRequestId(nextExpanded);
      }).catch((caught: unknown) => {
        if (!active) return;
        if (selectionChanged()) { queued = true; return; }
        setError(caught instanceof Error ? caught.message : "Lista nu a putut fi încărcată.");
      }).finally(() => {
        inFlight = false;
        if (active) setLoading(false);
        if (active && queued) { queued = false; refresh(); }
      });
    };
    refresh();
    const stop = watchRequestAccess(refresh);
    return () => { active = false; stop(); };
  }, [auth.token, auth.principal?.userId, inbox]);

  useEffect(() => {
    if (refreshKey) window.dispatchEvent(new Event("barrels:request-access-revalidate"));
  }, [refreshKey]);

  useEffect(() => {
    if (loading || (inbox && inboxFeedLoading) || !focusedRequestId) return;
    const card = document.getElementById(`request-${focusedRequestId}`);
    if (!card) return;
    if (typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    card.focus({ preventScroll: true });
  }, [focusedRequestId, inbox, inboxFeedLoading, loading]);

  useEffect(() => {
    if (!auth.token || !auth.principal || !inbox) return;
    const token = auth.token;
    const userId = auth.principal.userId;
    let active = true;
    let sequence = 0;
    const invalidate = (): void => {
      ++sequence;
      setAssignedTasks([]);
      setManagerNotifications([]);
    };
    invalidate();
    const loadAssignedTasks = (): void => {
      const version = ++sequence;
      void Promise.all([listTasks(token), listManagerNotifications(token)])
        .then(([tasks, notifications]) => {
          if (!active || version !== sequence) return;
          setAssignedTasks(
            tasks.filter((task) => task.assigneeId === userId && task.status === "ASSIGNED"),
          );
          setManagerNotifications(notifications);
        })
        .catch((caught: unknown) => {
          if (active && version === sequence) {
            invalidate();
            setError(caught instanceof Error ? caught.message : "Inboxul nu a putut fi încărcat.");
          }
        })
        .finally(() => {
          if (active) setInboxFeedLoading(false);
        });
    };
    setInboxFeedLoading(true);
    loadAssignedTasks();
    const stop = watchTaskAccess(loadAssignedTasks);
    return () => {
      active = false;
      ++sequence;
      stop();
    };
  }, [auth.principal?.userId, auth.token, inbox]);

  useEffect(() => {
    if (!inbox || loading || inboxFeedLoading || !focusedTaskId) return;
    const notificationCard = document.getElementById(`notification-task-${focusedTaskId}`);
    if (!notificationCard) return;
    if (typeof notificationCard.scrollIntoView === "function") {
      notificationCard.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    notificationCard.focus({ preventScroll: true });
  }, [focusedTaskId, inbox, inboxFeedLoading, loading, managerNotifications]);

  async function openManagerTask(notification: ManagerNotificationDto): Promise<void> {
    setError("");
    try {
      if (!notification.read && auth.token) {
        const updated = await markManagerNotificationRead(auth.token, notification.id);
        setManagerNotifications((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        window.dispatchEvent(new Event("barrels:notifications-changed"));
      }
      navigate(`/tasks?taskId=${encodeURIComponent(notification.taskId)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Notificarea nu a putut fi actualizată.");
    }
  }

  async function openReporterDecision(item: WorkRequestDto): Promise<void> {
    if (!auth.token) return;
    setError("");
    try {
      const updated = await markRequestDecisionRead(auth.token, item.id);
      setItems((current) =>
        current.map((candidate) => (candidate.id === updated.id ? updated : candidate)),
      );
      window.dispatchEvent(new Event("barrels:notifications-changed"));
      navigate(`/requests?requestId=${encodeURIComponent(item.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi deschisă.");
    }
  }

  function recordDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void {
    setManagerNotifications((current) =>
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

  const allInboxFeedItems: InboxFeedItem[] = inbox
    ? [
        ...items.map((item) => ({
          category: inboxRequestCategory(item.kind),
          item,
          kind: "request" as const,
          occurredAt: isReporterDecision(item, auth.principal) ? item.updatedAt : item.createdAt,
          unread: isReporterDecision(item, auth.principal) ? !item.decisionReadAt : true,
        })),
        ...assignedTasks.map((item) => ({
          category: "TASK" as const,
          item,
          kind: "task" as const,
          occurredAt: item.createdAt,
          unread: true as const,
        })),
        ...managerNotifications.map((item) => ({
          category: "TASK" as const,
          item,
          kind: "notification" as const,
          occurredAt: item.createdAt,
          unread: !item.read,
        })),
      ].sort(orderInboxFeedItems)
    : [];
  const inboxFeedItems: InboxFeedItem[] = inbox
    ? allInboxFeedItems.filter(
        (item) =>
          (inboxReadFilter === "ALL" ||
            (inboxReadFilter === "UNREAD" ? item.unread : !item.unread)) &&
          (inboxCategoryFilter === "ALL" || item.category === inboxCategoryFilter),
      )
    : items.map((item) => ({
        category: inboxRequestCategory(item.kind),
        item,
        kind: "request" as const,
        occurredAt: item.createdAt,
        unread: true,
      }));
  const pageLoading = loading || (inbox && inboxFeedLoading);

  return (
    <section>
      {!inbox ? <p className="eyebrow">ACTIVITATE</p> : null}
      <h1>{inbox ? "Inbox management" : "Cererile mele"}</h1>
      {searchParams.get("created") ? (
        <p className="success">Cererea {searchParams.get("created")} a fost înregistrată.</p>
      ) : null}
      {inbox ? (
        <div className="inbox-filters">
          <fieldset aria-label="Filtru stare" className="inbox-filter-group">
            <legend className="inbox-filter-label">Stare:</legend>
            <div className="inbox-filter-options">
              {inboxReadFilterOptions.map((option) => (
                <button
                  aria-pressed={inboxReadFilter === option.value}
                  className={inboxReadFilter === option.value ? "active" : undefined}
                  key={option.value}
                  onClick={() => setInboxReadFilter(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset aria-label="Filtru categorie" className="inbox-filter-group">
            <legend className="inbox-filter-label">Categorie:</legend>
            <div className="inbox-filter-options">
              {inboxCategoryFilterOptions.map((option) => (
                <button
                  aria-pressed={inboxCategoryFilter === option.value}
                  className={inboxCategoryFilter === option.value ? "active" : undefined}
                  key={option.value}
                  onClick={() => setInboxCategoryFilter(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      ) : null}
      {pageLoading ? <p className="muted">Se încarcă…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {!pageLoading && !error && inbox && allInboxFeedItems.length === 0 ? (
        <p className="muted inbox-empty">Nu ai elemente noi.</p>
      ) : null}
      {!pageLoading &&
      !error &&
      inbox &&
      allInboxFeedItems.length > 0 &&
      inboxFeedItems.length === 0 ? (
        <p className="muted inbox-empty">Nu există elemente pentru filtrele selectate.</p>
      ) : null}
      {!loading && !error && !inbox && items.length === 0 ? (
        <div className="empty">Nu există cereri vizibile.</div>
      ) : null}
      <div className={inbox ? "inbox-list" : "request-list"}>
        {inboxFeedItems.map((feedItem) => {
          if (feedItem.kind === "task") {
            return <AssignedTaskInboxItem key={`task-${feedItem.item.id}`} task={feedItem.item} />;
          }
          if (feedItem.kind === "notification") {
            if (!auth.token || !auth.principal) return null;
            return (
              <ManagerNotificationItem
                focusedTaskId={focusedTaskId}
                key={`notification-${feedItem.item.id}`}
                notification={feedItem.item}
                onDecision={recordDecision}
                onOpen={(notification) => void openManagerTask(notification)}
                principal={auth.principal}
                token={auth.token}
              />
            );
          }

          const item = feedItem.item;
          const reporterDecision = inbox && isReporterDecision(item, auth.principal);
          const canExpand = !inbox && hasReviewDetails(item);
          const expanded =
            canExpand && (expandedRequestId === item.id || focusedRequestId === item.id);
          const showDetails = !canExpand || expanded;
          const detailsId = `request-details-${item.id}`;

          return (
            <article
              className={`request-card ${
                inbox ? `inbox-item ${feedItem.unread ? "unread attention" : "read"}` : ""
              }`}
              id={`request-${item.id}`}
              key={`request-${item.id}`}
              tabIndex={-1}
            >
              <div className="request-meta">
                <span>
                  {inbox && item.kind === "PROBLEM_REPORT" ? "Task" : kindLabels[item.kind]}
                </span>
                <span>{item.code}</span>
              </div>
              <h2>{item.title}</h2>
              {item.fulfillmentCompletedAt && <p>Acțiunea pentru aprobare a fost finalizată și verificată.</p>}
              {item.linkedApproval && auth.token && !reporterDecision && (
                <LinkedApprovalInboxActions
                  key={`${auth.principal?.userId}:${auth.token}:${item.id}:${item.updatedAt}`}
                  approval={item.linkedApproval} token={auth.token}
                  onSaved={() => { window.dispatchEvent(new Event("barrels:notifications-changed")); }} />
              )}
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
                <time>
                  {new Date(reporterDecision ? item.updatedAt : item.createdAt).toLocaleString(
                    "ro-RO",
                  )}
                </time>
              </div>
              {auth.token && !item.sourceTaskId ? (
                <AttachmentPanel
                  allowRequestUpload={Boolean(
                    auth.principal && canUploadReportForRequest(auth.principal, item, inbox),
                  )}
                  requestPhotoLabel={requestPhotoLabels[item.kind]}
                  targetId={item.id}
                  targetType="request"
                  token={auth.token}
                />
              ) : null}
              {inbox && auth.token && !reporterDecision && !item.sourceTaskId ? (
                awaitsInitialReview(item) ? (
                  <ReviewTakeoverAction item={item} token={auth.token} />
                ) : (
                  <AssignmentActions
                    item={item}
                    key={item.id}
                    loadDivisionOptions={loadDivisionOptions}
                    onUpdated={() => setRefreshKey((current) => current + 1)}
                    token={auth.token}
                  />
                )
              ) : null}
              {reporterDecision ? (
                <div className="inbox-item-actions">
                  <button
                    className="secondary compact"
                    onClick={() => void openReporterDecision(item)}
                    type="button"
                  >
                    Deschide cererea
                  </button>
                </div>
              ) : null}
              {!inbox && auth.token && auth.principal && !item.sourceTaskId && canDecideReview(auth.principal, item) ? (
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
    </section>
  );
}
