import { brand } from "./brand";
import { commercial } from "./commercial/entry";
import { HomeActions } from "./HomePage";
import { CommunicationReadControls } from "./communications/CommunicationReadControls";
import { useAttentionOverview, useTaskAccessData, InformationReadButton, InformationReadControls, unreadItemLabel } from "./attention-overview";
import type {
  AuthPrincipal,
  ManagerNotificationDto,
  InboxAttentionEntryDto,
  ProblemTriageCommand,
  ProblemTriageDetailDto,
  TaskAssignmentNotificationDto,
  TaskJustificationNotificationDto,
  ReviewDecisionInput,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  TaskDto,
  TaskAttentionStateDto,
  TaskFollowUpResultDto,
  WorkRequestDto,
  WorkRequestKind,
  WorkRequestStatus,
} from "@barrels/contracts";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { appNavigationState, BackButton } from "./app-navigation";
import {
  ApiError,
  assignRequest,
  commandProblemTriage,
  decideAssignment,
  decideRequestReview,
  listRequestAssignmentDivisionOptions as listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees as listAssignmentEligibleAssignees,
  listProblemTriageAssignees,
  listInbox,
  listJustificationNotifications,
  listTaskAssignmentNotifications,
  markJustificationNotificationRead,
  listManagerNotifications,
  listRequests,
  markManagerNotificationRead,
  markRequestDecisionRead,
  problemTriageDetail,
  takeRequestForReview,
  subscribeReleaseCompatibility,
  supportsCommunications,
  supportsProblemTriage,
  supportsTaskTimeline,
} from "./api";
import { AttachmentPanel } from "./attachments/AttachmentPanel";
import { requestPhotoLabels } from "./attachments/attachment-ui-policy";
import { canUploadReportForRequest } from "./attachments/attachment-upload-state";
import { useAuth } from "./auth";
import { watchTaskAccess, type AccessRefreshReason } from "./task-access-refresh";
import { JustificationNotice } from "./JustificationInbox";
import { TaskAssignmentNotice } from "./TaskAttention";
import { TaskSummary, taskStatusLabels } from "./TaskSummary";
import { watchRequestAccess } from "./request-access-refresh";
import { PwaUpdateBlocked, pwaOperations } from "./pwa-update-safety";
import { useSessionRequestGuard } from "./useSessionRequestGuard";
import { TaskDeadlinePicker } from "./TaskDeadlinePicker";
import { ResolvedTaskReview } from "./ResolvedTaskReview";
import { LinkedApprovalInboxActions } from "./TaskApprovalsPanel";

import {
  requestKindLabels as kindLabels,
  requestStatusLabels as statusLabels,
} from "./request-labels";

type InboxCategory = "APPROVAL" | "SUGGESTION" | "TASK";
type InboxCategoryFilter = "ALL" | InboxCategory;
type InboxReadFilter = "ALL" | "READ" | "UNREAD";

type InboxFeedItem = {
  category: InboxCategory;
  occurredAt: string;
  unread: boolean;
} & (
  | { kind: "notification"; item: ManagerNotificationDto }
  | { kind: "request"; item: WorkRequestDto }
  | { kind: "task"; item: TaskDto }
  | { kind: "assignment"; item: TaskAssignmentNotificationDto }
  | { kind: "justification"; item: TaskJustificationNotificationDto }
  | { kind: "conversation"; item: InboxAttentionEntryDto }
  | { kind: "redirection"; item: InboxAttentionEntryDto }
);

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
    (item.kind !== "APPROVAL_REQUEST" || (Boolean(item.reporterId) && item.reporterId !== principal.userId)) &&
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

interface ResolutionVerificationProps {
  notification: ManagerNotificationDto;
  onDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  onOpenConversation?(): void;
  onRequestCorrection?(): void;
  correctionChecking?: boolean;
  navigationBusy?: boolean;
  principal: AuthPrincipal;
  token: string;
  onFollowUpCreated?(result: TaskFollowUpResultDto): void;
}

export { resolutionVerificationPolicy } from "./ResolvedTaskReview";
export type { ResolutionVerificationPolicy } from "./ResolvedTaskReview";

export function ResolutionVerification(props: ResolutionVerificationProps): React.JSX.Element {
  return <ResolvedTaskReview {...props} locationId={props.notification.locationId} />;
}

function ManagerNotificationItem({
  actionable,
  informationReadControl,
  focusedTaskId,
  notification,
  navigationBusy,
  opening,
  onDecision,
  onOpen,
  onFollowUpCreated,
  principal,
  token,
}: {
  actionable?: boolean;
  informationReadControl?: React.JSX.Element | null;
  focusedTaskId: string | null;
  notification: ManagerNotificationDto;
  navigationBusy: boolean;
  opening: boolean;
  onDecision(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  onOpen(notification: ManagerNotificationDto, conversation?: boolean | "correction"): void;
  principal: AuthPrincipal;
  token: string;
  onFollowUpCreated(result: TaskFollowUpResultDto): void;
}): React.JSX.Element {
  const timeline = useSyncExternalStore(subscribeReleaseCompatibility, supportsTaskTimeline, supportsTaskTimeline);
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
      className={`notification-card inbox-item ${actionable ? "attention" : ""} ${notification.read ? "read" : "unread"} ${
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
        <p>{notification.type === "TASK_RESOLVED"
          ? <strong className="reported-resolution">{notification.message}</strong>
          : notification.message}</p>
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
            onOpenConversation={() => onOpen(notification, true)}
            correctionChecking={timeline === undefined || (timeline && !notification.taskUpdatedAt)}
            navigationBusy={navigationBusy}
            onRequestCorrection={timeline && notification.taskUpdatedAt ? () => onOpen(notification, "correction") : undefined}
            principal={principal}
            token={token}
            onFollowUpCreated={onFollowUpCreated}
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
            {informationReadControl}
            <button
              className="secondary compact"
              aria-busy={opening}
              disabled={navigationBusy}
              onClick={() => onOpen(notification)}
              type="button"
            >
              {canReviewResumePlan ? "Revizuiește planul" : "Deschide taskul"}
            </button>
            {opening ? <span className="muted" role="status">Se deschide notificarea…</span> : null}
          </div>
        </div>
      </div>
    </article>
  );
}

function TaskActionInboxItem({ state }: { state: TaskAttentionStateDto }): React.JSX.Element {
  const task = state.task;
  return (
    <article className="request-card inbox-item unread attention task-inbox-item">
      <p className="inbox-purpose">Acțiune · {state.reasons.join(" · ")}</p>
      <div className="request-meta">
        <span>Task</span>
        <span>
          {task.code} · Sursă: {task.sourceRequestCode}
        </span>
      </div>
      <h2>{task.title}</h2>
      <TaskSummary task={task} />
      <div className="request-footer">
        <strong className="request-status neutral">{taskStatusLabels[task.status]}</strong>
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
    requestId: string,
    refresh?: boolean,
  ): Promise<TaskAssignmentDivisionOptionDto[]>;
  onUpdated(): void;
  token: string;
  triage?: { submit(input: NewTriageCommand): void; locked: boolean; canReject: boolean };
}

type NewTriageCommand =
  | Omit<Extract<ProblemTriageCommand, { action: "ASSIGN" }>, "operationId" | "expectedUpdatedAt">
  | Omit<Extract<ProblemTriageCommand, { action: "REDIRECT" }>, "operationId" | "expectedUpdatedAt">;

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
  triage,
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
  const scopedTriage = Boolean(triage);
  const locked = pending || Boolean(triage?.locked);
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
    void loadDivisionOptions(item.locationId, item.id, divisionOptionsReloadKey > 0)
      .then((items) => {
        if (!active) return;
        setDivisionOptions(items);
        setResponsibleDivisionId(items.find(option => option.preferred)?.divisionId ??
          (scopedTriage && items.length === 1 ? items[0]!.divisionId : ""));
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
  }, [divisionOptionsReloadKey, item.id, item.locationId, loadDivisionOptions, scopedTriage]);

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
    const load = scopedTriage ? listProblemTriageAssignees(token, item.id, responsibleDivisionId)
      : listAssignmentEligibleAssignees(token, item.locationId, responsibleDivisionId);
    void load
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
  }, [assigneesReloadKey, eligibleContext, item.id, item.locationId, responsibleDivisionId, scopedTriage, token]);

  function clearAssignee(): void {
    setSelectedAssigneeId("");
    setAssignees([]);
    setAssigneesContext("");
    setAssigneesError("");
  }

  async function act(action: () => Promise<unknown>): Promise<void> {
    if (mutationInFlight.current || triage?.locked) return;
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
    if (mutationInFlight.current || triage?.locked) return;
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
    if (triage) {
      triage.submit({ action: "ASSIGN", dueAt: iso, responsibleDivisionId,
        assigneeId: approvingProposal ? proposal.proposedAssigneeId : selectedAssigneeId });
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

  const deadlineIsValid = Boolean(toDueAtIso(dueDate, dueHour, dueMinute));
  const dueDateInvalid = Boolean(dueDate && dueHour && dueMinute && !deadlineIsValid);
  const deadlineErrorId = `request-assignment-deadline-error-${item.id}`;
  return (
    <div className="assignment-panel" data-navigation-draft={scopedTriage && Boolean(dueDate || selectedAssigneeId || rejectionReason)}>
      <fieldset disabled={locked} style={{ display: "contents" }}>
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
              {division.name}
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
        Termen
        <TaskDeadlinePicker
          aria-describedby={dueDateInvalid ? deadlineErrorId : undefined}
          disabled={pending}
          onClear={() => {
            setDueDate("");
            setDueHour("");
            setDueMinute("00");
          }}
          onConfirm={({ date, hour, minute }) => {
            setDueDate(date);
            setDueHour(hour);
            setDueMinute(minute);
          }}
          status={dueDateInvalid ? "error" : undefined}
          value={{ date: dueDate, hour: dueHour, minute: dueMinute }}
        />
        {dueDateInvalid ? (
          <small className="error" id={deadlineErrorId} role="alert">
            Termenul trebuie să fie în viitor.
          </small>
        ) : null}
      </label>

      <button
        className={scopedTriage || approvingProposal ? "primary compact" : "secondary compact"}
        disabled={
          pending ||
          !deadlineIsValid ||
          !divisionIsValid ||
          !(approvingProposal ? proposedAssigneeIsEligible : selectedAssigneeIsEligible)
        }
        onClick={submitAssignment}
        type="button"
      >
        {scopedTriage ? "Atribuie Task" : approvingProposal
          ? "Aprobă atribuirea"
          : proposal?.status === "PENDING"
            ? "Schimbă și atribuie"
            : "Atribuie direct"}
      </button>

      {proposal?.status === "PENDING" && (!triage || triage.canReject) ? (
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
      </fieldset>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function ProblemTriagePanel({ item, token, locked, onCommand, onUpdated }: {
  item: WorkRequestDto;
  token: string;
  locked: boolean;
  onCommand(input: NewTriageCommand): void;
  onUpdated(): void;
}): React.JSX.Element {
  const [detail, setDetail] = useState<ProblemTriageDetailDto>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [redirecting, setRedirecting] = useState(false);
  const [destinationDivisionId, setDestination] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    let active = true;
    void problemTriageDetail(token, item.id).then(result => { if (active) setDetail(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token, item.id, reload]);
  const loadDivisionOptions = useCallback(async () => detail?.assignmentDivisions ?? [], [detail]);
  if (failed) return <p role="alert">Detaliile de triaj nu au putut fi verificate.{" "}
    <button className="secondary compact" type="button" onClick={() => {
      setFailed(false);
      setDetail(undefined);
      setReload(current => current + 1);
    }}>Reîncearcă</button>
  </p>;
  if (!detail) return <p className="muted" role="status">Se verifică detaliile de triaj…</p>;

  const canRedirect = item.canRedirectTriage && detail.redirectionDivisions.length > 0;
  return (
    <>
      {detail.canAssign && detail.assignmentDivisions.length ? (
        <div hidden={redirecting}>
          <AssignmentActions item={item} token={token} loadDivisionOptions={loadDivisionOptions} onUpdated={onUpdated}
            triage={{ submit: onCommand, locked, canReject: detail.canRejectRecommendation }} />
        </div>
      ) : null}
      {detail.canAssign && !redirecting && !detail.assignmentDivisions.length ? (
        <p className="muted">Nu sunt executanți eligibili pentru atribuire.</p>
      ) : null}
      {canRedirect && !redirecting ? (
        <button type="button" className="secondary compact" disabled={locked}
          onClick={() => setRedirecting(true)}>Redirecționează</button>
      ) : null}
      {canRedirect && redirecting ? (
        <form className="assignment-panel" data-navigation-draft={Boolean(destinationDivisionId || reason)}
          onSubmit={event => {
            event.preventDefault();
            if (locked || !destinationDivisionId) return;
            onCommand({ action: "REDIRECT", destinationDivisionId, reason: reason.trim() || undefined });
          }}>
          <strong>Divizia actuală · {item.triageDivisionName}</strong>
          <label>
            Divizia destinatară
            <select value={destinationDivisionId} disabled={locked} required onChange={event => setDestination(event.target.value)}>
              <option value="">Alege divizia</option>
              {detail.redirectionDivisions.map(division =>
                <option key={division.divisionId} value={division.divisionId}>{division.name}</option>)}
            </select>
          </label>
          <label>
            Motiv (opțional)
            <textarea value={reason} disabled={locked} maxLength={1000} rows={2} onChange={event => setReason(event.target.value)} />
          </label>
          <div className="inbox-item-actions">
            <button type="submit" className="primary compact" disabled={locked || !destinationDivisionId}>Redirecționează</button>
            <button type="button" className="secondary compact" disabled={locked} onClick={() => {
              setRedirecting(false);
              setDestination("");
              setReason("");
            }}>Renunță</button>
          </div>
        </form>
      ) : null}
      {detail.history.length ? (
        <details className="secondary-details">
          <summary>Istoric redirecționări</summary>
          <ul>{detail.history.map(entry => <li key={entry.id}>
            <strong>{entry.fromDivisionName} → {entry.toDivisionName}</strong>
            <p>{entry.actorName} · {new Date(entry.occurredAt).toLocaleString("ro-RO")}</p>
            {entry.reason ? <p>{entry.reason}</p> : null}
          </li>)}</ul>
        </details>
      ) : null}
    </>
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
  const [comment, setComment] = useState("");
  const busy = useRef(false);

  async function decide(action: ReviewDecisionInput["action"]): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      onUpdated(await decideRequestReview(token, item.id, { action,
        ...(item.kind === "APPROVAL_REQUEST" && comment.trim() ? { decisionComment: comment.trim() } : {}) }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className="assignment-panel review-decision-actions">
      {item.kind === "APPROVAL_REQUEST" && <label>
        Comentariu / Instrucțiuni pentru solicitant (opțional)
        <textarea value={comment} maxLength={2000} disabled={pending} onChange={event => setComment(event.target.value)} />
      </label>}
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
      {pending ? <p role="status">Se salvează decizia…</p> : null}
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

export function RequestsPage({ inbox = false }: { inbox?: boolean }): React.JSX.Element {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const triageAvailable = useSyncExternalStore(subscribeReleaseCompatibility, supportsProblemTriage);
  const permissionScope = JSON.stringify([auth.principal?.userId, auth.principal?.roles, auth.principal?.locationIds, triageAvailable]);
  const requestScope = useMemo(() => ({}), [auth.token, permissionScope, inbox]);
  const [itemScope, setItemScope] = useState(requestScope);
  const [loadedItems, setItems] = useState<WorkRequestDto[]>([]);
  const items = itemScope === requestScope ? loadedItems : [];
  const attention = useAttentionOverview(inbox ? auth.token : undefined, inbox, permissionScope);
  const communicationsAvailable = useSyncExternalStore(subscribeReleaseCompatibility, supportsCommunications);
  const communicationUnread = attention.data?.communicationUnread;
  const showCommunications = communicationsAvailable || communicationUnread !== undefined;
  const noticeState = (kind:string,id:string) => attention.data?.entries.find(e=>e.kind===kind && e.id===id);
  const [managerFeedScope, setManagerFeedScope] = useState(requestScope);
  const [loadedManagerNotifications, setManagerNotifications] = useState<ManagerNotificationDto[]>([]);
  const managerNotifications = managerFeedScope === requestScope ? loadedManagerNotifications : [];
  const noticeToken = inbox ? auth.token : undefined;
  const justificationNotices = useTaskAccessData(noticeToken, listJustificationNotifications, permissionScope);
  const assignmentNotices = useTaskAccessData(noticeToken, listTaskAssignmentNotifications, permissionScope);
  const noticeUserId = auth.principal?.userId;
  const noticeGuard = useSessionRequestGuard(JSON.stringify([location.key, permissionScope]));
  const openingNotice = useRef<{ context: object; key: string } | null>(null);
  const [pendingNotice, setPendingNotice] = useState<typeof openingNotice.current>(null);
  const [noticeFailure, setNoticeFailure] = useState<{ context: object; message: string }>();
  const noticeBusy = pendingNotice?.context === noticeGuard.context;
  const isOpeningNotice = (key: string) => noticeBusy && pendingNotice?.key === key;
  const noticeError = noticeFailure?.context === noticeGuard.context ? noticeFailure.message : undefined;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [inboxFeedLoading, setInboxFeedLoading] = useState(inbox);
  const [refreshKey, setRefreshKey] = useState(0);
  const triageWriting = useRef(false);
  const triageActor = useRef(auth.principal?.userId);
  triageActor.current = auth.principal?.userId;
  const [triageResult, setTriageResult] = useState<{
    actorId: string; kind: "pending" | "uncertain" | "confirmed" | "error";
    message: string; retry?: { requestId: string; command: ProblemTriageCommand };
  }>();
  const triageFeedback = triageResult?.actorId === auth.principal?.userId ? triageResult : undefined;
  const triageLocked = triageFeedback?.kind === "pending" || triageFeedback?.kind === "uncertain";

  function refreshTriage(): void {
    window.dispatchEvent(new Event("barrels:notifications-changed"));
  }

  async function sendTriage(requestId: string, command: ProblemTriageCommand): Promise<void> {
    const actorId = auth.principal?.userId;
    if (!auth.token || !actorId || triageWriting.current) return;
    const retry = { requestId, command };
    const previous = triageFeedback;
    triageWriting.current = true;
    setTriageResult({ actorId, kind: "pending", message: "Se verifică rezultatul operațiunii…" });
    try {
      const receipt = await commandProblemTriage(auth.token, requestId, command);
      if (triageActor.current !== actorId) return;
      setTriageResult({ actorId, kind: "confirmed",
        message: receipt.outcome === "ASSIGNED" ? "Taskul a fost atribuit." : "Problema a fost redirecționată." });
      refreshTriage();
    } catch (caught) {
      if (triageActor.current !== actorId) return;
      if (caught instanceof PwaUpdateBlocked && previous?.kind === "uncertain") {
        setTriageResult({ ...previous, message: caught.message });
      } else if (caught instanceof PwaUpdateBlocked || (caught instanceof ApiError &&
        [400, 403, 404, 409, 422].includes(caught.status) && caught.stableCode !== "idempotency_conflict")) {
        const message = caught instanceof ApiError && caught.stableCode === "request_management_forbidden"
          ? "Accesul la triaj s-a schimbat. Verifică lista actualizată." : caught.message;
        setTriageResult({ actorId, kind: "error", message });
        refreshTriage();
      } else {
        setTriageResult({ actorId, kind: "uncertain", retry,
          message: "Rezultatul nu a putut fi confirmat. Verifică operațiunea înainte de a trimite alta." });
      }
    } finally { triageWriting.current = false; }
  }
  const inboxReadFilter = inboxReadFilterOptions.find(option => option.value === searchParams.get("read"))?.value ?? "UNREAD";
  const inboxCategoryFilter = inboxCategoryFilterOptions.find(option => option.value === searchParams.get("category"))?.value ?? "ALL";
  function setInboxFilter(key: "read" | "category", value: InboxReadFilter | InboxCategoryFilter) {
    const next = new URLSearchParams(searchParams);
    if (value === (key === "read" ? "UNREAD" : "ALL")) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }
  const conversationNotices = attention.data?.entries.filter(entry => entry.kind === "conversation" && entry.taskId) ?? [];
  const redirectionNotices = attention.data?.entries.filter(entry => entry.kind === "redirection" && entry.requestId) ?? [];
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
  const requestSelection = useRef({ focusedRequestId });
  if (requestSelection.current.focusedRequestId !== focusedRequestId) {
    requestSelection.current = { focusedRequestId };
  }

  const loadDivisionOptions = useCallback(
    (locationId: string, requestId: string, refresh = false): Promise<TaskAssignmentDivisionOptionDto[]> => {
      if (!auth.token) return Promise.reject(new Error("Sesiunea nu este disponibilă."));
      const cacheKey = `${auth.token}:${locationId}:${requestId}`;
      if (refresh) divisionOptionsCache.current.delete(cacheKey);
      const cached = divisionOptionsCache.current.get(cacheKey);
      if (cached) return cached;
      const loading = listAssignmentDivisionOptions(auth.token, locationId, requestId).catch((caught) => {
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
    let revision = 0;
    setItemScope(requestScope);
    setItems([]);
    setLoading(true);
    setError("");
    const loader = inbox ? listInbox : listRequests;
    const token = auth.token;
    const refresh = (reason: AccessRefreshReason = "poll"): void => {
      if (inFlight) {
        // A missed access check still needs one later read. An ordinary
        // poll does not invalidate the first authoritative response.
        if (reason !== "poll") revision++;
        queued = true;
        return;
      }
      inFlight = true;
      const version = ++revision;
      const selection = requestSelection.current;
      // Closing/clearing a selection leaves the global list applicable. Switching
      // to another detail does not: refresh again before reconciling that detail.
      const selectionChanged = (): boolean => selection !== requestSelection.current &&
        Boolean(requestSelection.current.focusedRequestId);
      void loader(token).then(rows => {
        if (!active || version !== revision) return;
        if (selectionChanged()) { queued = true; return; }
        setItems(rows);
        setError("");
        divisionOptionsCache.current.clear();
        const params = new URLSearchParams(currentSearch.current);
        const focused = params.get("requestId");
        if (focused && !rows.some(row => row.id === focused)) {
          params.delete("requestId");
          replaceSearch.current(params, { replace: true });
        }
      }).catch((caught: unknown) => {
        if (!active || version !== revision) return;
        if (selectionChanged()) { queued = true; return; }
        setError(caught instanceof Error ? caught.message : "Lista nu a putut fi încărcată.");
      }).finally(() => {
        inFlight = false;
        if (active && version === revision) setLoading(false);
        if (active && queued) { queued = false; refresh(); }
      });
    };
    refresh();
    const stop = watchRequestAccess(refresh);
    return () => { active = false; stop(); };
  }, [auth.token, inbox, requestScope]);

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
    let active = true;
    let sequence = 0;
    let inFlight = false;
    let queued = false;
    setManagerFeedScope(requestScope);
    setManagerNotifications([]);
    const loadManagerNotifications = (reason: AccessRefreshReason = "poll"): void => {
      if (inFlight) {
        if (reason !== "poll") sequence++;
        queued = true;
        return;
      }
      inFlight = true;
      const version = ++sequence;
      void listManagerNotifications(token)
        .then((notifications) => {
          if (!active || version !== sequence) return;
          setManagerNotifications(notifications);
        })
        .catch((caught: unknown) => {
          if (active && version === sequence) {
            setManagerNotifications([]);
            setError(caught instanceof Error ? caught.message : "Inboxul nu a putut fi încărcat.");
          }
        })
        .finally(() => {
          inFlight = false;
          if (active && version === sequence) setInboxFeedLoading(false);
          if (active && queued) { queued = false; loadManagerNotifications(); }
        });
    };
    setInboxFeedLoading(true);
    loadManagerNotifications();
    const stop = watchTaskAccess(loadManagerNotifications);
    const notificationsChanged = () => loadManagerNotifications("change");
    window.addEventListener("barrels:notifications-changed", notificationsChanged);
    return () => {
      active = false;
      stop();
      window.removeEventListener("barrels:notifications-changed", notificationsChanged);
    };
  }, [auth.principal?.userId, auth.token, inbox, requestScope]);

  useEffect(() => {
    if (!inbox || loading || inboxFeedLoading || !focusedTaskId) return;
    const notificationCard = document.getElementById(`notification-task-${focusedTaskId}`);
    if (!notificationCard) return;
    if (typeof notificationCard.scrollIntoView === "function") {
      notificationCard.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    notificationCard.focus({ preventScroll: true });
  }, [focusedTaskId, inbox, inboxFeedLoading, loading, managerNotifications]);

  function navigateFromNotice(target: string): void {
    void navigate(target, { state: appNavigationState(location) });
  }

  function noticeReadReceipt(key: string): string {
    return `inbox-read:${noticeUserId}:${key}`;
  }

  async function openNotice(
    key: string, receipt: string | undefined, target: (current: () => boolean) => Promise<string>,
  ): Promise<void> {
    if (openingNotice.current?.context === noticeGuard.context) return;
    const attempt = { context: noticeGuard.context, key };
    const current = noticeGuard.begin();
    openingNotice.current = attempt;
    setPendingNotice(attempt);
    setNoticeFailure(undefined);
    try {
      const destination = await target(current);
      if (receipt) window.dispatchEvent(new Event("barrels:notifications-changed"));
      if (current()) navigateFromNotice(destination);
    } catch (caught) {
      const uncertain = receipt && !(caught instanceof PwaUpdateBlocked) &&
        !(caught instanceof ApiError && [400, 401, 403, 404, 405, 422].includes(caught.status));
      if (receipt && !(caught instanceof PwaUpdateBlocked)) {
        // Re-read the canonical feed even if the click's route is no longer active.
        window.dispatchEvent(new Event("barrels:notifications-changed"));
      }
      if (current()) setNoticeFailure({
        context: attempt.context,
        message: uncertain
          ? "Citirea nu a putut fi confirmată. Starea notificării se reverifică. Poți încerca din nou."
          : caught instanceof Error && caught.message ? caught.message : "Notificarea nu a putut fi deschisă.",
      });
    } finally {
      if (openingNotice.current === attempt) {
        openingNotice.current = null;
        if (current()) setPendingNotice(null);
      }
    }
  }

  async function openManagerTask(notification: ManagerNotificationDto, conversation: boolean | "correction" = false): Promise<void> {
    if (!noticeToken || !noticeUserId || openingNotice.current?.context === noticeGuard.context) return;
    const key = `manager:${notification.id}`;
    const receipt = noticeReadReceipt(key);
    const params = new URLSearchParams({ taskId: notification.taskId });
    if (conversation) params.set("conversation", "1");
    if (conversation === "correction" && notification.taskUpdatedAt) params.set("correctionVersion", notification.taskUpdatedAt);
    const target = "/tasks?" + params;
    if (notification.read) {
      // A current canonical read can reconcile an earlier uncertain POST.
      pwaOperations.confirm(receipt);
      setNoticeFailure(undefined);
      navigateFromNotice(target);
      return;
    }
    await openNotice(key, receipt, async current => {
      const updated = await markManagerNotificationRead(noticeToken, notification.id, receipt);
      if (current()) setManagerNotifications(rows => rows.map(item => item.id === updated.id ? updated : item));
      return target;
    });
  }

  async function openReporterDecision(item: WorkRequestDto): Promise<void> {
    if (!noticeToken || !noticeUserId) return;
    const key = `decision:${item.id}`;
    const receipt = noticeReadReceipt(key);
    await openNotice(key, receipt, async current => {
      const updated = await markRequestDecisionRead(noticeToken, item.id, receipt);
      if (current()) setItems(rows => rows.map(candidate => candidate.id === updated.id ? updated : candidate));
      return `/requests?requestId=${encodeURIComponent(item.id)}`;
    });
  }

  async function openPersonalNotice(kind: "assignment" | "justification", id: string): Promise<void> {
    if (!noticeToken || !noticeUserId) return;
    const key = `${kind}:${id}`;
    const receipt = kind === "justification" ? noticeReadReceipt(key) : undefined;
    await openNotice(key, receipt, async current => {
      const taskId = kind === "justification"
        ? (await markJustificationNotificationRead(noticeToken, id, receipt)).taskId
        : (await assignmentNotices.read()).find(notice => notice.id === id)?.task.id;
      if (!taskId) {
        if (current()) (kind === "justification" ? justificationNotices : assignmentNotices).invalidate();
        throw new Error("Notificarea nu mai este disponibilă. Accesul va fi reverificat.");
      }
      return `/tasks?taskId=${encodeURIComponent(taskId)}`;
    });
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
          unread: !(noticeState("decision",item.id)?.read ?? (isReporterDecision(item, auth.principal) ? !!item.decisionReadAt : false)),
        })),
        ...(attention.data?.taskActions ?? []).map(({task:item}) => ({
          category: "TASK" as const,
          item,
          kind: "task" as const,
          occurredAt: item.createdAt,
          unread: true as const,
        })),
        ...(justificationNotices.data ?? []).map((item) => ({
          category: "TASK" as const,
          item,
          kind: "justification" as const,
          occurredAt: item.createdAt,
          unread: !(noticeState("justification", item.id)?.read ?? item.read),
        })),
        ...(assignmentNotices.data ?? []).map((item) => ({
          category: "TASK" as const,
          item,
          kind: "assignment" as const,
          occurredAt: item.createdAt,
          unread: !(noticeState("assignment", item.id)?.read ?? false),
        })),
        ...conversationNotices.map((item) => ({
          category: "TASK" as const,
          item,
          kind: "conversation" as const,
          occurredAt: item.createdAt ?? "",
          unread: !item.read,
        })),
        ...redirectionNotices.map((item) => ({
          category: "TASK" as const, item, kind: "redirection" as const,
          occurredAt: item.createdAt ?? "", unread: !item.read,
        })),
        ...managerNotifications.map((item) => ({
          category: "TASK" as const,
          item,
          kind: "notification" as const,
          occurredAt: item.createdAt,
          unread: !(noticeState("manager",item.id)?.read ?? item.read),
        })),
      ].sort(orderInboxFeedItems)
    : [];
  const requestFeedItems: InboxFeedItem[] = items.map(item => ({
    category: inboxRequestCategory(item.kind), item, kind: "request",
    occurredAt: item.createdAt, unread: true,
  }));
  const pageLoading = loading || (inbox && inboxFeedLoading);
  const needsAttention = (entry: InboxFeedItem): boolean => {
    if (entry.kind === "task") return true;
    if (entry.kind === "assignment" || entry.kind === "conversation" || entry.kind === "redirection") return false;
    const kind = entry.kind === "notification" ? "manager" : entry.kind === "request" ? "decision" : "justification";
    return noticeState(kind, entry.item.id)?.action === true;
  };
  const matchesCategory = (entry: InboxFeedItem): boolean =>
    inboxCategoryFilter === "ALL" || entry.category === inboxCategoryFilter;
  const actionableFeedItems = allInboxFeedItems.filter(entry => matchesCategory(entry) && needsAttention(entry));
  const information = allInboxFeedItems.filter(entry => !needsAttention(entry));
  const informationalFeedItems = information.filter(entry => matchesCategory(entry) &&
    (inboxReadFilter === "ALL" || entry.unread === (inboxReadFilter === "UNREAD")));
  const informationLoaded = !pageLoading && !error &&
    Boolean(attention.data && assignmentNotices.data && justificationNotices.data);
  const allCategoriesUnread = inboxReadFilter === "UNREAD" && inboxCategoryFilter === "ALL";
  const showEmptyInformation = informationLoaded && informationalFeedItems.length === 0 &&
    !(allCategoriesUnread && attention.data?.unreadInformationCount === 0);

  function renderFeedItem(feedItem: InboxFeedItem): React.JSX.Element | null {
    if (feedItem.kind === "assignment") {
      return noticeToken ? (
        <TaskAssignmentNotice
          key={`assignment:${feedItem.item.id}`}
          item={feedItem.item}
          token={noticeToken}
          read={!feedItem.unread}
          showRead={Boolean(attention.data && feedItem.unread)}
          busy={noticeBusy}
          opening={isOpeningNotice(`assignment:${feedItem.item.id}`)}
          onOpen={() => void openPersonalNotice("assignment", feedItem.item.id)}
        />
      ) : null;
    }
    if (feedItem.kind === "justification") {
      const actionable = needsAttention(feedItem);
      return noticeToken ? (
        <JustificationNotice
          key={`justification:${feedItem.item.id}`}
          item={{ ...feedItem.item, read: !feedItem.unread }}
          token={noticeToken}
          actionable={actionable}
          showRead={Boolean(attention.data && !actionable && feedItem.unread)}
          busy={noticeBusy}
          opening={isOpeningNotice(`justification:${feedItem.item.id}`)}
          onOpen={() => void openPersonalNotice("justification", feedItem.item.id)}
        />
      ) : null;
    }
    if (feedItem.kind === "conversation") {
      const notice = feedItem.item;
      if (!notice.taskId) return null;
      return (
        <article className={`request-card inbox-item ${notice.read ? "read" : "unread"}`} key={`conversation:${notice.id}`}>
          <h3>{notice.title}</h3>
          <p>Mesaj nou în conversație{notice.createdAt ? ` · ${new Date(notice.createdAt).toLocaleString("ro-RO")}` : ""}</p>
          <div className="inbox-item-actions">
            <Link className="secondary compact" to={`/tasks?taskId=${encodeURIComponent(notice.taskId)}&conversation=1`}>
              Deschide conversația
            </Link>
            {noticeToken && !notice.read ? <InformationReadButton token={noticeToken} item={{ kind: "conversation", id: notice.id }} /> : null}
          </div>
        </article>
      );
    }
    if (feedItem.kind === "redirection") {
      const notice = feedItem.item;
      if (!notice.requestId) return null;
      return (
        <article className={`request-card inbox-item ${notice.read ? "read" : "unread"}`} key={`redirection:${notice.id}`}>
          <h3>{notice.title}</h3>
          <p>Problema a fost redirecționată către <strong>{notice.divisionName}</strong>.</p>
          <div className="inbox-item-actions">
            <Link className="secondary compact" state={appNavigationState(location)}
              to={`/requests?requestId=${encodeURIComponent(notice.requestId)}`}>Deschide cererea</Link>
            {noticeToken && !notice.read ? <InformationReadButton token={noticeToken} item={{ kind: "redirection", id: notice.id }} /> : null}
          </div>
        </article>
      );
    }
    if (feedItem.kind === "task") {
      const state = attention.data?.taskActions?.find(s => s.task.id === feedItem.item.id);
      return state ? <TaskActionInboxItem key={`task-${feedItem.item.id}`} state={state} /> : null;
    }
    if (feedItem.kind === "notification") {
      if (!auth.token || !auth.principal) return null;
      return (
        <ManagerNotificationItem
          actionable={needsAttention(feedItem)}
          informationReadControl={!needsAttention(feedItem) && feedItem.unread && attention.data ? <InformationReadButton token={auth.token} item={{kind:"manager",id:feedItem.item.id}}/> : null}
          focusedTaskId={focusedTaskId}
          key={`notification-${feedItem.item.id}`}
          notification={{ ...feedItem.item, read: feedItem.item.read || (noticeState("manager", feedItem.item.id)?.read ?? false) }}
          navigationBusy={noticeBusy}
          opening={isOpeningNotice(`manager:${feedItem.item.id}`)}
          onDecision={recordDecision}
          onOpen={(notification, conversation) => void openManagerTask(notification, conversation)}
          onFollowUpCreated={result => navigate(`/tasks?taskId=${encodeURIComponent(result.task.id)}&followUpCreated=${encodeURIComponent(result.task.code)}`)}
          principal={auth.principal}
          token={auth.token}
        />
      );
    }

    const item = feedItem.item;
    const reporterDecision = inbox && isReporterDecision(item, auth.principal);
    const triageProblem = triageAvailable && item.kind === "PROBLEM_REPORT" && !item.sourceTaskId;
    const canExpand = !inbox || triageProblem;
    const expanded = canExpand && focusedRequestId === item.id;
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
            {inbox && item.kind === "PROBLEM_REPORT" && !triageProblem ? "Task" : kindLabels[item.kind]}
          </span>
          <span>{item.code}</span>
        </div>
        {expanded && !inbox ? <div className="page-title"><BackButton /><h2>{item.title}</h2></div> : <h2>{item.title}</h2>}
        {triageProblem && item.triageDivisionName ? <p className="muted">{item.triageDivisionName}</p> : null}
        {inbox && reporterDecision ? <p className="inbox-purpose">{feedItem.unread ? "Informare" : "Istoric · citită"}</p> : null}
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
              const next = new URLSearchParams(searchParams);
              if (expanded) next.delete("requestId");
              else next.set("requestId", item.id);
              setSearchParams(next, {
                replace: expanded || Boolean(focusedRequestId),
                preventScrollReset: true,
                state: appNavigationState(location),
              });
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
            {item.kind === "APPROVAL_REQUEST" && (item.linkedApproval?.decisionComment || item.decisionComment) ? (
              <p><strong>Comentariu / Instrucțiuni:</strong> {item.linkedApproval?.decisionComment || item.decisionComment}
                {(item.linkedApproval?.decidedAt || item.decisionCommentAt) ? ` · ${new Date((item.linkedApproval?.decidedAt || item.decisionCommentAt)!).toLocaleString("ro-RO")}` : ""}</p>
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
        <div hidden={canExpand && !expanded}>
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
        </div>
        {triageProblem && showDetails && auth.token &&
          (item.triageDivisionId || item.canManageIndependent &&
            ["AWAITING_TRIAGE", "AWAITING_ASSIGNMENT_APPROVAL"].includes(item.status)) ? (
          <ProblemTriagePanel item={item} token={auth.token} key={`${item.id}:${item.updatedAt}:${auth.token}`}
            locked={triageLocked} onUpdated={refreshTriage} onCommand={input => {
              if (!triageLocked) void sendTriage(item.id, {
                ...input, operationId: crypto.randomUUID(), expectedUpdatedAt: item.updatedAt,
              });
            }} />
        ) : null}
        {inbox && auth.token && !reporterDecision && !item.sourceTaskId && !triageProblem ? (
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
            {feedItem.unread && auth.token && attention.data ? <InformationReadButton token={auth.token} item={{kind:"decision",id:item.id}}/> : null}
            <button
              className="secondary compact"
              aria-busy={isOpeningNotice(`decision:${item.id}`)}
              disabled={noticeBusy}
              onClick={() => void openReporterDecision(item)}
              type="button"
            >
              Deschide cererea
            </button>
            {isOpeningNotice(`decision:${item.id}`) ? <span className="muted" role="status">Se deschide notificarea…</span> : null}
          </div>
        ) : null}
        {!inbox && auth.principal && item.kind === "APPROVAL_REQUEST" &&
          item.reporterId === auth.principal.userId && ["SUBMITTED", "IN_REVIEW"].includes(item.status) ?
          <p>Nu poți aproba sau respinge propria cerere.</p> : null}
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
  }

  return (
    <section className={inbox ? "requests-page inbox-page" : "requests-page"}>
      {!inbox ? <p className="eyebrow">ACTIVITATE</p> : null}
      <div className="page-title">
        {(inbox || !items.some(item => item.id === focusedRequestId)) && <BackButton />}
        <h1>{inbox ? "Inbox" : "Cererile mele"}</h1>
      </div>


      {brand.id === "report-track" && !inbox && !focusedRequestId && <div className="rt-home rt-shortcuts"><HomeActions/></div>}
      {searchParams.get("created") ? (
        <p className="success">Cererea {searchParams.get("created")} a fost înregistrată.</p>
      ) : null}
      {inbox ? (
        <section className="inbox-activity" aria-label="Activitate și decizii">
        <div className="inbox-section-summary">
          <h2>Acțiuni de făcut</h2>
          {attention.data ? <p className="muted">{attention.data.actionCount} de rezolvat</p> : null}
        </div>
        {attention.error ? <p role="alert">Acțiunile nu pot fi verificate momentan. Încearcă din nou mai târziu.</p> : null}
        <details className="secondary-details inbox-filter-details">
          <summary>
            Filtre{" "}
            {inboxReadFilter !== "ALL" || inboxCategoryFilter !== "ALL" ? (
              <span className="inbox-filter-values muted">
                {inboxReadFilterOptions.find(option => option.value === inboxReadFilter)?.label} · {inboxCategoryFilterOptions.find(option => option.value === inboxCategoryFilter)?.label}
              </span>
            ) : null}
          </summary>
          <div className="inbox-filters">
            <fieldset aria-label="Filtru stare" className="inbox-filter-group">
              <legend className="inbox-filter-label">Stare informări</legend>
              <div className="inbox-filter-options">
                {inboxReadFilterOptions.map((option) => (
                  <button
                    aria-pressed={inboxReadFilter === option.value}
                    className={inboxReadFilter === option.value ? "active" : undefined}
                    key={option.value}
                    onClick={() => setInboxFilter("read", option.value)}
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
                    onClick={() => setInboxFilter("category", option.value)}
                    type="button"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </details>
        </section>
      ) : null}
      {pageLoading ? <p className="muted">Se încarcă…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {triageFeedback ? (
        <div className={triageFeedback.kind === "confirmed" ? "success" : undefined}
          data-navigation-pending={triageFeedback.kind === "pending"}
          data-navigation-uncertain={triageFeedback.kind === "uncertain"}>
          <p role={triageFeedback.kind === "error" || triageFeedback.kind === "uncertain" ? "alert" : "status"}>
            {triageFeedback.message}
          </p>
          {triageFeedback.retry ? <button className="secondary compact" type="button" onClick={() => {
            const retry = triageFeedback.retry!;
            void sendTriage(retry.requestId, retry.command);
          }}>Verifică rezultatul</button> : null}
        </div>
      ) : null}
      {!loading && !error && !inbox && items.length === 0 ? (
        <div className="empty">Nu există cereri vizibile.</div>
      ) : null}
      <div className={inbox ? "inbox-list" : "request-list"}>
        {inbox ? [
          ...actionableFeedItems.map(renderFeedItem),
          showCommunications && (
            <section key="communications" className="inbox-communications" aria-label="Conversații">
              <Link to="/communications"><strong>Conversații</strong>
                <span>{communicationUnread !== undefined
                  ? unreadItemLabel(communicationUnread)
                  : attention.error ? "Contor indisponibil" : "Se verifică…"} <span aria-hidden="true">›</span></span></Link>
              {auth.token && <CommunicationReadControls dismissSuccess key={auth.principal?.userId} token={auth.token} />}
            </section>
          ),
          <div className="information-read-toolbar" key="information-heading">
            <div className="inbox-section-summary">
              <h2 className="inbox-information-heading">
                {showCommunications ? "Informări operaționale" : "Informări"}
              </h2>
              {auth.token ? (
                <p className="muted">
                  {attention.data ? unreadItemLabel(attention.data.unreadInformationCount)
                    : attention.error ? "Contor indisponibil" : "Se verifică informările…"}
                </p>
              ) : null}
            </div>
            {auth.token ? <InformationReadControls token={auth.token} overview={attention.data} /> : null}
          </div>,
          assignmentNotices.error ? <p role="alert" key="assignment-error">Informările de atribuire și progres nu pot fi verificate.</p> : null,
          justificationNotices.error ? <p role="alert" key="justification-error">Notificările de justificare nu pot fi încărcate.</p> : null,
          noticeError ? <p role="alert" key="notice-open-error">{noticeError}</p> : null,
          showEmptyInformation ? (
            <p className="muted inbox-empty" key="empty-information">
              {information.length || attention.data?.unreadInformationCount
                ? "Nu există informări pentru filtrele selectate." : "Nu ai informări."}
            </p>
          ) : null,
          ...informationalFeedItems.map(renderFeedItem),
        ] : requestFeedItems.map(renderFeedItem)}
      </div>

      {inbox && brand.id === "report-track" && commercial && <commercial.OperationsAside/>}
    </section>
  );
}
