import { brand } from "./brand";
import { commercial } from "./commercial/entry";
import { useAttentionOverview } from "./attention-overview";
import type {
  AdminTaskResponsibleDivisionOptionsDto,
  AdminTaskResponsibleDivisionResultDto,
  AuthPrincipal,
  DirectoryUserDto,
  TaskAssignmentAssigneeOptionDto,
  TaskDto,
  TaskFollowUpResultDto,
  TaskFilterCatalogDto,
  TaskOperationalHistoryEntryDto,
  TaskResumePlanDecisionResultDto,
  TaskResumePlanDto,
  TaskStatus,
  TaskTransitionInput,
  TaskReassignmentReconciliationInput,
} from "@barrels/contracts";
import { Button, Dropdown, Input, type MenuProps, Select } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { importLegacyRecovery, listRecovery, reserveRecovery, terminalRecovery, releaseRecovery, watchRecovery, type RecoveryOperation } from "./reassignment-recovery-store";
import { useLocation, useSearchParams } from "react-router-dom";
import { appNavigationState, BackButton, useAppBack } from "./app-navigation";
import {
  adminCloseTask,
  ApiError,
  checkReleaseCompatibility,
  getReleaseCompatibility,
  subscribeReleaseCompatibility,
  supportsTaskTimeline,
  recoveryInstance,
  clarifyBlockedTask,
  decideTaskResumePlan,
  getTaskResponsibleDivisionOptions,
  getTaskFilterOptions,
  getTaskResumePlan,
  listAssignableUsers,
  listAssignmentEligibleAssignees,
  listTaskOperationalHistory,
  listTasks,
  reassignTask,
  reconcileTaskReassignment,
  scheduleTaskBlockageReview,
  setTaskResponsibleDivision,
  transitionTask,
} from "./api";
import { AttachmentPanel } from "./attachments/AttachmentPanel";
import {
  canUploadBlockageEvidenceForTask,
  canUploadProgressForTask,
  canUploadResolutionForTask,
  canViewSourceReportForTask,
} from "./attachments/attachment-upload-state";
import { useAuth } from "./auth";
import { watchTaskAccess } from "./task-access-refresh";
import { TaskJustificationPanel } from "./TaskJustificationPanel";
import { TaskConversation } from "./TaskConversation";
import { TaskTimeline } from "./TaskTimeline";
import { useShareHandoff } from "./share-target/ShareHandoff";
import { approvalGateWarning, TaskApprovalsPanel } from "./TaskApprovalsPanel";
import { TaskFilters } from "./TaskFilters";
import { TaskSummary, taskStatusLabels as statusLabels } from "./TaskSummary";
import { TaskDeadlinePicker, toTaskDeadlineIso as toDueAtIso, toDateTimeIso } from "./TaskDeadlinePicker";
import { canReviewTaskResolution, ResolvedTaskReview } from "./ResolvedTaskReview";
import { filterAndSortTasks, isTaskOverdue, parseTaskFilters, serializeTaskFilters, taskFilterOptions, type TaskFilters as TaskFilterState } from "./task-filters";

const taskCardStatusClasses: Partial<Record<TaskStatus, string>> = {
  ADMIN_CLOSED: "task-card-closed",
  BLOCKED: "task-card-blocked",
  IN_PROGRESS: "task-card-in-progress",
  RESOLVED: "task-card-resolved",
};

function localDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sameInstant(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && Date.parse(left) === Date.parse(right));
}

function canReadResumePlan(principal: AuthPrincipal | null | undefined, task: TaskDto): boolean {
  return Boolean(
    principal?.locationIds.includes(task.locationId) &&
      principal.roles.some((role) =>
        ["EXECUTIVE_MANAGER", "DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER"].includes(
          role,
        ),
      ),
  );
}

function resumePlanCacheKey(task: Pick<TaskDto, "id" | "updatedAt">): string {
  return `${task.id}:${task.updatedAt}`;
}

function supportsBlockedReview(task: TaskDto): boolean {
  return Object.hasOwn(task, "blockedReviewAt");
}

function blockageReviewLabel(task: TaskDto, now: number): string | null {
  if (task.status !== "BLOCKED" || !supportsBlockedReview(task)) return null;
  if (!task.blockedReviewAt) return "Necesită revizuire";
  return Date.parse(task.blockedReviewAt) <= now
    ? "Necesită reevaluare"
    : `Reverificare la ${new Date(task.blockedReviewAt).toLocaleString("ro-RO")}`;
}

interface ResumePlanLoadError {
  cacheKey: string;
  message: string;
}

interface ResponsibleDivisionLoadState {
  data?: AdminTaskResponsibleDivisionOptionsDto;
  error?: string;
  loading: boolean;
}

function canClassifyResponsibleDivision(
  principal: AuthPrincipal | null | undefined,
  task: TaskDto,
): boolean {
  return Boolean(
    principal?.roles.includes("EXECUTIVE_MANAGER") && principal.locationIds.includes(task.locationId),
  );
}

function responsibleDivisionLabel(
  division: { active?: boolean; code: string; name: string },
): string {
  return `${division.name}${division.active === false ? " · Inactivă" : ""}`;
}

function responsibleDivisionMutationError(caught: unknown): string {
  if (caught instanceof ApiError && caught.status === 403) {
    return "Nu ai permisiunea necesară pentru această modificare.";
  }
  if (
    caught instanceof ApiError &&
    (caught.status === 409 ||
      [
        "responsible_division_inactive",
        "responsible_division_location_inactive",
        "responsible_division_mapping_inactive",
        "responsible_division_not_mapped_to_location",
      ].includes(caught.stableCode ?? ""))
  ) {
    return "Divizia selectată nu mai este disponibilă pentru această locație. Reîncarcă opțiunile și încearcă din nou.";
  }
  return "Divizia responsabilă nu a putut fi actualizată. Încearcă din nou.";
}

interface ResponsibleDivisionPanelProps {
  onClassified(result: AdminTaskResponsibleDivisionResultDto): void;
  onLoad(taskId: string): void;
  state: ResponsibleDivisionLoadState | undefined;
  task: TaskDto;
  token: string;
}

function ResponsibleDivisionPanel({
  onClassified,
  onLoad,
  state,
  task,
  token,
}: ResponsibleDivisionPanelProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [pendingDivisionId, setPendingDivisionId] = useState("");
  const pendingRef = useRef(false);
  const data = state?.data;
  const current = data?.currentResponsibleDivision;
  const divisionLabel = current && (expanded || current.id === task.responsibleDivisionId)
    ? responsibleDivisionLabel(current)
    : task.responsibleDivisionId ? task.responsibleDivisionName || "Divizie indisponibilă" : "Nesetată";
  const selectedId = data?.options.find(option => option.divisionId === current?.id)?.divisionId ?? "";

  function loadOptions(): void {
    setMutationError("");
    onLoad(task.id);
  }

  async function save(divisionId: string): Promise<void> {
    if (pendingRef.current || !divisionId || divisionId === current?.id) return;
    pendingRef.current = true;
    setPendingDivisionId(divisionId);
    setMutationError("");
    try {
      const result = await setTaskResponsibleDivision(token, task.id, { responsibleDivisionId: divisionId });
      if (result.taskId !== task.id) throw new Error("Unexpected task response.");
      onClassified(result);
      setExpanded(false);
    } catch (caught) {
      setMutationError(responsibleDivisionMutationError(caught));
    } finally {
      pendingRef.current = false;
      setPendingDivisionId("");
    }
  }

  const menuItems: MenuProps["items"] = !state || state.loading
    ? [{ key: "loading", disabled: true, label: <span role="status">Se încarcă diviziile…</span> }]
    : state.error
      ? [
          { key: "error", disabled: true, label: <span role="alert">{state.error}</span> },
          { key: "retry", label: "Reîncarcă opțiunile" },
        ]
      : data?.options.length
        ? data.options.map(option => ({ key: option.divisionId, label: responsibleDivisionLabel(option) }))
        : [{ key: "empty", disabled: true, label: "Nu există o divizie activă configurată pentru această locație." }];

  return (
    <div className="task-context-division responsible-division-panel">
      <dt>
        <Dropdown
          autoFocus
          classNames={{ root: "responsible-division-menu" }}
          destroyOnHidden
          menu={{
            items: menuItems,
            selectable: true,
            selectedKeys: selectedId ? [selectedId] : [],
            onClick({ key }) {
              if (key === "retry") {
                loadOptions();
                return;
              }
              setExpanded(false);
              void save(key);
            },
          }}
          open={expanded}
          onOpenChange={(open, info) => {
            if (pendingRef.current || info.source === "menu") return;
            if (open) loadOptions();
            setExpanded(open);
          }}
          trigger={["click"]}
        >
          <button
            aria-expanded={expanded}
            aria-haspopup="menu"
            className="responsible-division-toggle"
            disabled={Boolean(pendingDivisionId)}
            type="button"
          >
            <span aria-hidden="true">{expanded ? "▾" : "▸"}</span> Schimbă divizia
          </button>
        </Dropdown>
      </dt>
      <dd>
        <span className="responsible-division-label">{divisionLabel}</span>
        {pendingDivisionId ? <p className="muted" role="status">Se salvează divizia…</p> : null}
        {mutationError ? <p className="error" role="alert">{mutationError}</p> : null}
      </dd>
    </div>
  );
}

function canShowTaskResolution(task: TaskDto): boolean {
  return task.fulfillmentApprovalId
    ? Boolean(task.acknowledgedAt) && ["ACKNOWLEDGED", "IN_PROGRESS"].includes(task.status)
    : task.status === "IN_PROGRESS";
}

interface TaskActionsProps {
  onUpdated(task: TaskDto): void;
  overdue?: boolean;
  section?: "blockage" | "primary" | "resolution";
  task: TaskDto;
  token: string;
}

function TaskActions({
  onUpdated,
  overdue = false,
  section = "primary",
  task,
  token,
}: TaskActionsProps): React.JSX.Element {
  const [blockReason, setBlockReason] = useState("");
  const [blockageExpanded, setBlockageExpanded] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resumeDueDate, setResumeDueDate] = useState("");
  const [resumeDueHour, setResumeDueHour] = useState("");
  const [resumeDueMinute, setResumeDueMinute] = useState("00");
  const [resumeExpanded, setResumeExpanded] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const resumeDueAt = toDueAtIso(resumeDueDate, resumeDueHour, resumeDueMinute);

  async function perform(input: TaskTransitionInput): Promise<void> {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setError("");
    setPending(true);
    try {
      const updated = await transitionTask(token, task.id, input);
      onUpdated(updated);
      window.dispatchEvent(new Event("barrels:tasks-changed"));
      setBlockReason("");
      setResolutionNotes("");
      if (input.action === "RESUME") {
        setResumeDueDate("");
        setResumeDueHour("");
        setResumeDueMinute("00");
        setResumeExpanded(false);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Acțiunea nu a putut fi salvată.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <div className="task-actions">
      {section === "primary" && !task.acknowledgedAt && ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status) ? (
        <button
          className={resumeExpanded ? "secondary" : "primary"}
          disabled={pending}
          onClick={() => void perform({ action: "ACKNOWLEDGE" })}
          type="button"
        >
          Confirmă preluarea
        </button>
      ) : null}

      {section === "primary" && !task.fulfillmentApprovalId && task.status === "ACKNOWLEDGED" && !overdue ? (
        <button
          className="primary"
          disabled={pending}
          onClick={() => void perform({ action: "START" })}
          type="button"
        >
          Începe lucrul
        </button>
      ) : null}

      {section === "blockage" &&
      (!task.fulfillmentApprovalId || Boolean(task.acknowledgedAt)) &&
      (overdue || task.status === "ACKNOWLEDGED" || task.status === "IN_PROGRESS") ? (
        <div className={`task-action-section ${overdue ? "overdue-block-section" : ""}`}>
          <button
            className="secondary compact"
            onClick={() => setBlockageExpanded((current) => !current)}
            type="button"
          >
            Raportează un blocaj
          </button>
          {blockageExpanded ? (
            <div className="task-blockage-form">
              <label>
                {overdue ? "Motivul blocajului (obligatoriu)" : "Motivul blocajului"}
                <textarea
                  onChange={(event) => setBlockReason(event.target.value)}
                  placeholder="Exemplu: aștept o piesă sau accesul furnizorului"
                  rows={2}
                  value={blockReason}
                />
              </label>
              <button
                className="secondary compact"
                disabled={pending || !blockReason.trim()}
                onClick={() => void perform({ action: "BLOCK", note: blockReason })}
                type="button"
              >
                Raportează blocaj
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === "primary" && task.status === "BLOCKED" && (!task.fulfillmentApprovalId || Boolean(task.acknowledgedAt)) ? (
        <div className="task-action-section">
          <button
            className={resumeExpanded || !task.acknowledgedAt ? "secondary compact" : "primary compact"}
            disabled={pending}
            onClick={() => setResumeExpanded((current) => !current)}
            type="button"
          >
            Reia lucrul
          </button>
          {resumeExpanded ? (
            <div className="task-blockage-form">
              <p className="muted">Stabilește noul termen estimat de finalizare.</p>
              <label>
                Data noului termen
                <TaskDeadlinePicker
                  disabled={pending}
                  onClear={() => {
                    setResumeDueDate("");
                    setResumeDueHour("");
                    setResumeDueMinute("00");
                  }}
                  onConfirm={({ date, hour, minute }) => {
                    setResumeDueDate(date);
                    setResumeDueHour(hour);
                    setResumeDueMinute(minute);
                  }}
                  value={{ date: resumeDueDate, hour: resumeDueHour, minute: resumeDueMinute }}
                />
              </label>
              {resumeDueDate && resumeDueHour && resumeDueMinute && !resumeDueAt ? (
                <p className="error">Noul termen trebuie să fie în viitor.</p>
              ) : null}
              <button
                className="primary compact"
                disabled={pending || !resumeDueAt}
                onClick={() =>
                  resumeDueAt ? void perform({ action: "RESUME", dueAt: resumeDueAt }) : undefined
                }
                type="button"
              >
                Confirmă reluarea
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === "resolution" && canShowTaskResolution(task) && !overdue ? (
        <div className="task-action-section resolution-section">
          <h3>{task.fulfillmentApprovalId ? "Aplică aprobarea" : "Finalizează lucrarea"}</h3>
          <label>
            {task.fulfillmentApprovalId ? "Ce ai făcut pentru a pune în aplicare aprobarea?" : "Cum ai rezolvat problema?"}
            <textarea
              onChange={(event) => setResolutionNotes(event.target.value)}
              placeholder={task.fulfillmentApprovalId ? "Descrie acțiunea realizată pentru punerea în aplicare a aprobării" : "Descrie intervenția și verificarea efectuată"}
              rows={3}
              value={resolutionNotes}
            />
          </label>
          <button
            className="primary compact"
            disabled={pending || !resolutionNotes.trim()}
            onClick={() => void perform({ action: "RESOLVE", note: resolutionNotes })}
            type="button"
          >
            {task.fulfillmentApprovalId ? "Trimite spre verificare" : "Marchează rezolvat"}
          </button>
        </div>
      ) : null}

      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function taskManagementError(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    if (caught.stableCode === "task_approval_gate_blocked") return approvalGateWarning;
    if (caught.status === 409 || caught.stableCode === "task_state_changed") {
      return "Taskul a fost modificat între timp. Reîncarcă pagina și încearcă din nou.";
    }
    if (caught.status === 403) return "Nu ai permisiunea necesară pentru această operație.";
    if (caught.status === 404) return "Taskul nu mai este disponibil. Reîncarcă pagina.";
    if (caught.status === 400) return "Verifică datele introduse și încearcă din nou.";
  }
  return fallback;
}

function TaskOperationalHistory({ task, token }: Pick<TaskActionsProps, "task" | "token">): React.JSX.Element | null {
  const [history, setHistory] = useState<TaskOperationalHistoryEntryDto[] | null>([]);
  useEffect(() => {
    let active = true;
    void listTaskOperationalHistory(token, task.id)
      .then((entries) => { if (active) setHistory(entries); })
      .catch(() => { if (active) setHistory(null); });
    return () => { active = false; };
  }, [task.id, task.updatedAt, token]);
  if (history === null) return <p className="error" role="alert">Istoricul operațional nu a putut fi încărcat.</p>;
  if (history.length === 0) return null;
  return <details className="secondary-details">
    <summary>Istoric operațional</summary>
    <section className="task-actions" aria-label="Istoric operațional">
      {history.map((entry) => <div className="decision-note" key={`${entry.createdAt}:${entry.instructionText}`}>
        <strong>{entry.action === "RESOLUTION_CORRECTION" ? "Corectare solicitată" : entry.action === "CONTINUE" ? "Continuare" : "Reatribuire"}</strong>
        <span> · {entry.actorName} · {new Date(entry.createdAt).toLocaleString("ro-RO")}</span>
        <p className="task-authored-text">{entry.instructionText}</p>
        {entry.reassignedToName ? <p>Executant nou: {entry.reassignedToName}</p> : null}
      </div>)}
    </section>
  </details>;
}

function ManagerClarificationPanel({ onUpdated, task, token, currentTime }: TaskActionsProps & { currentTime: number }): React.JSX.Element {
  const [clarification, setClarification] = useState("");
  const [assignees, setAssignees] = useState<TaskAssignmentAssigneeOptionDto[]>([]);
  const [assigneeId, setAssigneeId] = useState<string>();
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("00");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const clarificationAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const [continuationDeadline, setContinuationDeadline] = useState({ date: "", hour: "", minute: "00" });
  const continuationDueAt = toDueAtIso(continuationDeadline.date, continuationDeadline.hour, continuationDeadline.minute);
  const deadlineExpired = Boolean(task.dueAt && Date.parse(task.dueAt) <= currentTime);
  const continuationInvalid = Boolean(continuationDeadline.date && continuationDeadline.hour && continuationDeadline.minute && !continuationDueAt);
  const continuationErrorId = `task-clarification-continue-deadline-error-${task.id}`;
  const dueAt = toDueAtIso(dueDate, dueHour, dueMinute);
  const selectable = assignees.some((candidate) => candidate.userId === assigneeId);
  const dueDateInvalid = Boolean(dueDate && dueHour && dueMinute && !dueAt);
  const deadlineErrorId = `task-clarification-deadline-error-${task.id}`;

  useEffect(() => {
    if (task.status !== "BLOCKED" || !task.responsibleDivisionId) return;
    let active = true;
    void listAssignmentEligibleAssignees(token, task.locationId, task.responsibleDivisionId)
      .then((users) => { if (active) setAssignees(users); })
      .catch(() => { if (active) setAssignees([]); });
    return () => { active = false; };
  }, [task.locationId, task.responsibleDivisionId, task.status, token]);
  useEffect(() => {
    setAssigneeId(undefined);
    if (!task.dueAt) return;
    const due = new Date(task.dueAt);
    if (Number.isNaN(due.getTime())) return;
    setDueDate(localDateInputValue(due));
    setDueHour(String(due.getHours()).padStart(2, "0"));
    setDueMinute(String(due.getMinutes()).padStart(2, "0"));
  }, [task.dueAt, task.id]);

  async function submit(action: "CONTINUE" | "REASSIGN"): Promise<void> {
    if (pendingRef.current || !clarification.trim() || (action === "CONTINUE" && deadlineExpired && !continuationDueAt) || (action === "REASSIGN" && (!selectable || !dueAt))) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    try {
      const command = {
        action,
        clarification: clarification.trim(),
        expectedTaskUpdatedAt: task.updatedAt,
        ...(action === "REASSIGN" ? { assigneeId, dueAt } : {}),
        ...(action === "CONTINUE" && deadlineExpired ? { dueAt: continuationDueAt } : {}),
      };
      const fingerprint = JSON.stringify(command);
      if (clarificationAttempt.current?.fingerprint !== fingerprint) clarificationAttempt.current = { fingerprint, key: crypto.randomUUID() };
      const updated = await clarifyBlockedTask(token, task.id, { ...command, idempotencyKey: clarificationAttempt.current.key });
      onUpdated(updated);
      setClarification("");
      window.dispatchEvent(new Event("barrels:tasks-changed"));
    } catch (caught) {
      setError(taskManagementError(caught, "Clarificarea nu a putut fi salvată. Încearcă din nou."));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <section className="task-actions manager-clarification-panel" aria-label="Clarificare managerială">
      <h3>Clarificare managerială</h3>
      {task.status === "BLOCKED" ? (
        <>
          {task.fulfillmentApprovalId ? <p><strong>Motivul blocajului:</strong> {task.blockReason || "Motiv indisponibil"}</p> : null}
          <label>
            Instrucțiune pentru executant
            <Input.TextArea
              disabled={pending}
              onChange={(event) => setClarification(event.target.value)}
              placeholder="Scrie clarificarea sau instrucțiunea de lucru"
              rows={3}
              value={clarification}
            />
          </label>
          <div className="task-action-section">
            <h4>Continuă cu același executant</h4>
            <p>Executant: {task.assigneeName}</p>
            <p>Termen actual: {task.dueAt ? new Date(task.dueAt).toLocaleString("ro-RO") : "Termen nestabilit"}</p>
            {deadlineExpired ? <>
              <p className="muted">Termenul actual a expirat. Alege un termen nou pentru a continua taskul.</p>
              <label>Termen nou
                <TaskDeadlinePicker
                  aria-describedby={continuationInvalid ? continuationErrorId : undefined}
                  disabled={pending}
                  onClear={() => setContinuationDeadline({ date: "", hour: "", minute: "00" })}
                  onConfirm={setContinuationDeadline}
                  status={continuationInvalid ? "error" : undefined}
                  value={continuationDeadline}
                />
                {continuationInvalid ? <small className="error" id={continuationErrorId} role="alert">Termenul trebuie să fie în viitor.</small> : null}
              </label>
            </> : null}
            <Button disabled={pending || !clarification.trim() || (deadlineExpired && !continuationDueAt)} onClick={() => void submit("CONTINUE")} type="primary">
              Trimite clarificarea
            </Button>
          </div>
          <div className="task-action-section">
            <h4>Reatribuie altui executant</h4>
            <label>
              Executant nou
              <Select
                disabled={pending || !task.responsibleDivisionId}
                onChange={setAssigneeId}
                options={assignees.map((assignee) => ({ label: assignee.displayName, value: assignee.userId }))}
                placeholder="Selectează executantul eligibil"
                value={assigneeId}
              />
            </label>
            <label>
              Data termenului pentru reatribuire
              <TaskDeadlinePicker
                aria-describedby={dueDateInvalid ? deadlineErrorId : undefined}
                disabled={pending || !task.responsibleDivisionId}
                onClear={() => { setDueDate(""); setDueHour(""); setDueMinute("00"); }}
                onConfirm={({ date, hour, minute }) => { setDueDate(date); setDueHour(hour); setDueMinute(minute); }}
                status={dueDateInvalid ? "error" : undefined}
                value={{ date: dueDate, hour: dueHour, minute: dueMinute }}
              />
              {dueDateInvalid ? (
                <small className="error" id={deadlineErrorId} role="alert">
                  Termenul trebuie să fie în viitor.
                </small>
              ) : null}
            </label>
            <Button disabled={pending || !clarification.trim() || !selectable || !dueAt} onClick={() => void submit("REASSIGN")}>
              Clarifică și reatribuie
            </Button>
          </div>
        </>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}

type StoredReassignment = TaskReassignmentReconciliationInput & { state?: "COMPLETED" | "ABORTED" };
interface PendingReassignment { taskId: string; operation: RecoveryOperation }

function useReassignmentRecovery(actorId: string | undefined, token: string | null | undefined, refresh: () => Promise<boolean>) {
  const [records,setRecords] = useState<PendingReassignment[]>([]);
  const [recordOwner,setRecordOwner] = useState<object|null>();
  const [storageInvalid,setStorageInvalid] = useState(true);
  const [busy,setBusy] = useState<Set<string>>(new Set());
  const [message,setMessage] = useState("");
  const compatible=useSyncExternalStore(subscribeReleaseCompatibility,getReleaseCompatibility,getReleaseCompatibility);
  const running = useRef(new Set<string>());
  const scanSequence = useRef(0);
  const context = useRef<{actorId:typeof actorId;token:typeof token}|null>(null);
  if (context.current?.actorId !== actorId || context.current?.token !== token) context.current={actorId,token};
  const currentContext=context.current;
  const active=()=>context.current===currentContext && Boolean(actorId && token);
  const storeContext=()=>({instance:recoveryInstance(),actorId:actorId!});
  const reload=useCallback(async()=>{
    const sequence=++scanSequence.current;
    try {
      if(!actorId || !token) return;
      const c={instance:recoveryInstance(),actorId};
      await importLegacyRecovery(c);
      const pending=await listRecovery(c);
      if(context.current!==currentContext || sequence!==scanSequence.current)return;
      setRecords(pending.map(operation=>({taskId:operation.taskId,operation})));
      setRecordOwner(currentContext);setStorageInvalid(false);
    } catch {
      if(context.current===currentContext && sequence===scanSequence.current){setRecordOwner(currentContext);setStorageInvalid(true);}
    }
  },[actorId,token,currentContext]);
  useEffect(()=>{
    context.current=currentContext;
    running.current=new Set();setBusy(new Set());setMessage("");setRecords([]);setStorageInvalid(true);
    void reload();void checkReleaseCompatibility();
    const rescan=()=>{void reload();};
    const resume=()=>{void checkReleaseCompatibility();void reload();};
    const visible=()=>{if(document.visibilityState==="visible")resume();};
    const unsubscribe=watchRecovery(rescan);
    window.addEventListener("focus",resume);window.addEventListener("pageshow",resume);window.addEventListener("online",resume);
    document.addEventListener("visibilitychange",visible);
    return ()=>{
      if(context.current===currentContext)context.current=null;
      unsubscribe();window.removeEventListener("focus",resume);window.removeEventListener("pageshow",resume);window.removeEventListener("online",resume);
      document.removeEventListener("visibilitychange",visible);
    };
  },[currentContext,reload]);

  const payload=(op:RecoveryOperation):StoredReassignment=>({operationId:op.operationId,assigneeId:op.assigneeId,dueAt:op.dueAt});
  async function finish(operation:RecoveryOperation,state:"COMPLETED"|"ABORTED"):Promise<void> {
    if(!active())return;
    await terminalRecovery(storeContext(),operation,state);
    // Always reload current authorized data; never apply historical replay DTOs.
    if(!active() || !await refresh() || !active())return;
    await releaseRecovery(storeContext(),operation);
    if(!active())return;
    await reload();
    setMessage(state==="COMPLETED" ? "Reatribuirea este confirmată. Datele curente au fost reîncărcate." :
      "Operațiunea a fost anulată în siguranță. Poți pregăti o reatribuire nouă dacă ai în continuare permisiunea.");
  }
  async function run(operation:RecoveryOperation,reconcile:boolean):Promise<void> {
    const contextRunning=running.current;
    if(!active() || contextRunning.has(operation.operationId))return;
    contextRunning.add(operation.operationId);setBusy(new Set(contextRunning));setMessage("");
    try {
      const current=(await listRecovery(storeContext())).find(op=>op.operationId===operation.operationId);
      if(!active() || !current)return;
      if(!await checkReleaseCompatibility({ fresh: true })) {
        if(active())setMessage("Serviciul nu este disponibil. Reatribuirea este păstrată; verifică rezultatul după reconectare.");
        return;
      }
      if(!active())return;
      if(reconcile || current.state!=="UNKNOWN") {
        const receipt=await reconcileTaskReassignment(token!,current.taskId,payload(current));
        if(receipt.operationId!==current.operationId || !["COMPLETED","ABORTED"].includes(receipt.state))throw new Error("Invalid receipt");
        await finish(current,receipt.state);
      } else {
        await reassignTask(token!,current.taskId,payload(current));
        await finish(current,"COMPLETED");
      }
    } catch(caught) {
      if(active() && caught instanceof ApiError && [401,403].includes(caught.status)) {
        try { await refresh(); } catch { /* Retain the identity, never a historical receipt. */ }
      }
      if(active())setMessage(caught instanceof ApiError && [404,405].includes(caught.status)
        ? "Reatribuirea nu poate fi verificată cu versiunea actuală. Datele sunt păstrate. Nu trimite una nouă."
        : "Rezultatul nu este confirmat. Datele sunt păstrate. Verifică rezultatul înainte de a trimite o reatribuire nouă.");
    } finally {contextRunning.delete(operation.operationId);if(active())setBusy(new Set(contextRunning));}
  }
  async function submit(taskId:string,assigneeId:string,dueAt:string):Promise<void> {
    if(!active() || storageInvalid)return;
    try {
      if(!await checkReleaseCompatibility({ fresh: true }) || !active())return;
      // Import this tab's legacy identity before atomically competing for the Task.
      await importLegacyRecovery(storeContext());
      if(!active())return;
      const operation=await reserveRecovery(storeContext(),taskId,{operationId:crypto.randomUUID(),assigneeId,dueAt});
      await reload();
      if(active())await run(operation,false);
    } catch {
      if(active()){await reload();setMessage("O reatribuire este deja de verificat sau stocarea nu este disponibilă. Nu a fost înlocuită.");}
    }
  }
  return {records:recordOwner===currentContext?records:[],storageInvalid:recordOwner!==currentContext || storageInvalid,
    compatible:compatible==="ready",busy,message:recordOwner===currentContext?message:"",submit,
    retry:(record:PendingReassignment)=>run(record.operation,false),
    reconcile:(record:PendingReassignment)=>run(record.operation,true)};
}
type ReassignmentRecovery = ReturnType<typeof useReassignmentRecovery>;

function ReassignmentRecoveryPanel({recovery,tasks}:{recovery:ReassignmentRecovery;tasks:TaskDto[]}):React.JSX.Element|null {
  if(!recovery.records.length && !recovery.storageInvalid && !recovery.message) return null;
  return <section className="task-reassignment-recovery" aria-label="Recuperarea reatribuirilor">
    <h2>Reatribuiri de verificat</h2>
    {recovery.storageInvalid ? <p role="alert">O operațiune păstrată nu poate fi verificată. Verifică rezultatul înainte de a trimite o reatribuire nouă.</p> : null}
    {recovery.message ? <p role="status">{recovery.message}</p> : null}
    {recovery.records.map(record=>{
      const task=tasks.find(candidate=>candidate.id===record.taskId),pending=recovery.busy.has(record.operation.operationId);
      return <div key={record.operation.operationId}>
        <p>{task ? `Task ${task.code}` : "O reatribuire anterioară"}: {record.operation.state!=="UNKNOWN" ?
          "rezultat păstrat; confirmarea accesului și a datelor curente este necesară." : "rezultat încă neconfirmat."}</p>
        <Button disabled={pending} onClick={()=>void recovery.reconcile(record)}>
          {record.operation.state!=="UNKNOWN" ? "Reîncarcă datele curente" : "Verifică rezultatul / anulează dacă nu s-a executat"}
        </Button>
        {record.operation.state==="UNKNOWN" ? <Button disabled={pending} onClick={()=>void recovery.retry(record)}>Reîncearcă aceeași reatribuire</Button> : null}
      </div>;
    })}
  </section>;
}

function ReassignmentActions({ task, token, recovery }: TaskActionsProps & {recovery:ReassignmentRecovery}): React.JSX.Element {
  const unresolvedOperation=recovery.records.find(record=>record.taskId===task.id);
  const operationStorageInvalid=recovery.storageInvalid;
  const eligibilityKey = JSON.stringify([
    token,
    task.id,
    task.locationId,
    task.responsibleDivisionId,
    task.assigneeId,
    task.dueAt,
  ]);
  const [eligibility, setEligibility] = useState<{
    key: string;
    status: "loading" | "ready" | "error";
    users: TaskAssignmentAssigneeOptionDto[];
  }>();
  const [retryVersion, setRetryVersion] = useState(0);
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("00");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const activeContext = useRef<string | null>(eligibilityKey);
  activeContext.current = eligibilityKey;

  useEffect(() => {
    activeContext.current = eligibilityKey;
    return () => {
      activeContext.current = null;
    };
  }, [eligibilityKey]);

  useEffect(() => {
    let active = true;
    setAssigneeId("");
    setEligibility({ key: eligibilityKey, status: "loading", users: [] });
    if (task.responsibleDivisionId) {
      void listAssignmentEligibleAssignees(token, task.locationId, task.responsibleDivisionId)
        .then((users) => {
          if (active) setEligibility({ key: eligibilityKey, status: "ready", users });
        })
        .catch(() => {
          if (active) setEligibility({ key: eligibilityKey, status: "error", users: [] });
        });
    }
    return () => {
      active = false;
    };
  }, [eligibilityKey, retryVersion, task.locationId, task.responsibleDivisionId, token]);

  useEffect(() => {
    setDueDate("");
    setDueHour("");
    setDueMinute("00");
    if (!task.dueAt) return;
    const currentDueAt = new Date(task.dueAt);
    if (Number.isNaN(currentDueAt.getTime())) return;
    const minute = String(currentDueAt.getMinutes()).padStart(2, "0");
    setDueDate(localDateInputValue(currentDueAt));
    setDueHour(String(currentDueAt.getHours()).padStart(2, "0"));
    setDueMinute(minute);
  }, [task.id, task.assigneeId, task.dueAt, task.locationId, token]);

  useEffect(() => {
    setError("");
  }, [task.id, task.locationId, task.responsibleDivisionId, token]);

  const currentEligibility = eligibility?.key === eligibilityKey ? eligibility : undefined;
  const hasDivision = Boolean(task.responsibleDivisionId);
  const ready = hasDivision && currentEligibility?.status === "ready";
  const assignees = ready ? currentEligibility.users : [];
  const selectedIsEligible = assignees.some((user) => user.userId === assigneeId);
  const controlsDisabled = pending || !ready || !recovery.compatible || assignees.length === 0 || Boolean(unresolvedOperation) || operationStorageInvalid;
  const dueAt = toDueAtIso(dueDate, dueHour, dueMinute);
  const dueDateInvalid = Boolean(dueDate && dueHour && dueMinute && !dueAt);
  const deadlineErrorId = `task-reassignment-deadline-error-${task.id}`;
  async function submit(): Promise<void> {
    if (pendingRef.current || operationStorageInvalid || unresolvedOperation || !selectedIsEligible || !dueAt) return;
    pendingRef.current = true;
    setError("");
    setPending(true);
    try {
      await recovery.submit(task.id,assigneeId,dueAt);
    } catch (caught) {
      if (activeContext.current === eligibilityKey) {
        setError(taskManagementError(caught, "Taskul nu a putut fi reatribuit. Încearcă din nou."));
      }
    } finally {
      pendingRef.current = false;
      if (activeContext.current !== null) setPending(false);
    }
  }

  return (
    <div className="task-actions task-reassignment-actions">
      <h3>Reatribuie taskul</h3>
      {!recovery.compatible ? <p role="status">Reatribuirea este oprită până la verificarea compatibilității serverului.</p> : null}
      {unresolvedOperation ? <p role="status">Folosește recuperarea reatribuirilor de mai sus înainte de o acțiune nouă.</p> : null}
      {operationStorageInvalid ? <p className="error" role="alert">Operațiunea anterioară nu poate fi verificată. Verifică rezultatul înainte de a trimite o reatribuire nouă.</p> : null}
      {!hasDivision ? (
        <p className="muted">
          Setează mai întâi Divizia responsabilă pentru a putea reatribui taskul.
          Aceasta trebuie setată de un utilizator autorizat.
        </p>
      ) : !currentEligibility || currentEligibility.status === "loading" ? (
        <p className="muted" role="status">Se încarcă executanții eligibili…</p>
      ) : currentEligibility.status === "error" ? (
        <div>
          <p className="error" role="alert">
            Executanții eligibili nu au putut fi încărcați. Încearcă din nou.
          </p>
          <button
            className="secondary compact"
            disabled={pending}
            onClick={() => {
              setAssigneeId("");
              setEligibility({ key: eligibilityKey, status: "loading", users: [] });
              setRetryVersion((current) => current + 1);
            }}
            type="button"
          >
            Încearcă din nou
          </button>
        </div>
      ) : assignees.length === 0 ? (
        <p className="muted">Nu există executanți eligibili pentru această locație și divizie.</p>
      ) : null}
      <label>
        Executant nou
        <select
          disabled={controlsDisabled}
          onChange={(event) => setAssigneeId(event.target.value)}
          value={selectedIsEligible ? assigneeId : ""}
        >
          <option value="">Selectează executantul</option>
          {assignees.map((assignee) => (
            <option key={assignee.userId} value={assignee.userId}>
              {assignee.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        Data termenului
        <TaskDeadlinePicker
          aria-describedby={dueDateInvalid ? deadlineErrorId : undefined}
          disabled={controlsDisabled}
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
        className="secondary compact"
        disabled={pending || !recovery.compatible || operationStorageInvalid || Boolean(unresolvedOperation) || !selectedIsEligible || !dueAt}
        onClick={() => void submit()}
        type="button"
      >
        Reatribuie
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function ResumePlanActions({
  onDecided,
  onStale,
  plan,
  task,
  token,
}: {
  onDecided(result: TaskResumePlanDecisionResultDto): void;
  onStale(): Promise<void>;
  plan: TaskResumePlanDto;
  task: TaskDto;
  token: string;
}): React.JSX.Element | null {
  const [assignees, setAssignees] = useState<DirectoryUserDto[]>([]);
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const snapshot = plan.snapshot;
  const resumeNotificationId = plan.resumeNotificationId;

  useEffect(() => {
    if (plan.state !== "AWAITING" || !snapshot || !resumeNotificationId) return;
    const date = new Date(snapshot.dueAt);
    setAssigneeId(snapshot.assigneeId);
    setDueDate(localDateInputValue(date));
    setDueHour(String(date.getHours()).padStart(2, "0"));
    setDueMinute(String(date.getMinutes()).padStart(2, "0"));
  }, [plan.state, resumeNotificationId, snapshot]);

  useEffect(() => {
    if (plan.state !== "AWAITING" || !snapshot || !resumeNotificationId) return;
    let active = true;
    setAssignees([]);
    void listAssignableUsers(token, task.locationId)
      .then((users) => {
        if (active) setAssignees(users);
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Lista executanților nu a putut fi încărcată.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [plan.state, resumeNotificationId, snapshot, task.locationId, token]);

  if (plan.state === "NONE") return null;
  if (plan.state === "SUPERSEDED") {
    return (
      <div className="task-actions resume-plan-state">
        <h3>Plan de reluare</h3>
        <p className="muted">Planul anterior de reluare nu mai este curent sau acționabil.</p>
        {error ? <p className="error">{error}</p> : null}
      </div>
    );
  }
  if (plan.state === "CONFIRMED" || plan.state === "MODIFIED") {
    const decision = plan.decision;
    return (
      <div className="task-actions resume-plan-state">
        <h3>{plan.state === "CONFIRMED" ? "Plan confirmat" : "Plan modificat"}</h3>
        {decision ? (
          <>
            <p>
              {decision.decidedByName} · {new Date(decision.decidedAt).toLocaleString("ro-RO")}
            </p>
            <p>Executant: {decision.resultingAssigneeName}</p>
            <p>Termen: {new Date(decision.resultingDueAt).toLocaleString("ro-RO")}</p>
          </>
        ) : null}
      </div>
    );
  }
  if (!snapshot) return null;
  const expectedTaskUpdatedAt = snapshot.taskUpdatedAt;
  if (!plan.canDecide) {
    return (
      <div className="task-actions resume-plan-state">
        <h3>Plan de reluare</h3>
        <p className="muted">Planul așteaptă decizia unui Executive sau Division Manager.</p>
        <p>Executant: {snapshot.assigneeName}</p>
        <p>Termen: {new Date(snapshot.dueAt).toLocaleString("ro-RO")}</p>
      </div>
    );
  }

  const candidateDueAt = toDateTimeIso(dueDate, dueHour, dueMinute);
  const validDueAt =
    candidateDueAt && Date.parse(candidateDueAt) > Date.now() ? candidateDueAt : undefined;
  const dirty =
    assigneeId !== snapshot.assigneeId || !sameInstant(candidateDueAt, snapshot.dueAt);
  const currentAssigneeMissing = !assignees.some((assignee) => assignee.id === snapshot.assigneeId);

  async function submit(): Promise<void> {
    if (
      pendingRef.current ||
      !assigneeId ||
      !validDueAt ||
      !resumeNotificationId
    ) {
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setError("");
    try {
      onDecided(
        await decideTaskResumePlan(token, task.id, {
          assigneeId,
          dueAt: validDueAt,
          expectedTaskUpdatedAt,
          resumeNotificationId,
        }),
      );
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError("Planul s-a modificat între timp. Datele au fost reîncărcate.");
        await onStale();
      } else {
        setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <div className="task-actions resume-plan-actions">
      <h3>Decizie asupra planului de reluare</h3>
      <p className="muted">
        Confirmă planul executantului sau actualizează executantul și termenul.
      </p>
      <label>
        Executant
        <select onChange={(event) => setAssigneeId(event.target.value)} value={assigneeId}>
          {currentAssigneeMissing ? (
            <option value={snapshot.assigneeId}>{snapshot.assigneeName} (inactiv)</option>
          ) : null}
          {assignees.map((assignee) => (
            <option key={assignee.id} value={assignee.id}>
              {assignee.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        Data termenului
        <TaskDeadlinePicker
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
          value={{ date: dueDate, hour: dueHour, minute: dueMinute }}
        />
      </label>
      {!validDueAt ? (
        <p className="error">Termenul trebuie să fie în viitor înainte de confirmare.</p>
      ) : null}
      <button
        className="primary compact"
        disabled={pending || !assigneeId || !validDueAt}
        onClick={() => void submit()}
        type="button"
      >
        {dirty ? "Salvează modificările" : "Confirmă planul"}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function AdminCloseActions({ onUpdated, task, token }: TaskActionsProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const [closureReason, setClosureReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reason = closureReason.trim();
  const validReason = reason.length > 0 && reason.length <= 2000;

  async function submit(): Promise<void> {
    if (pendingRef.current || !confirming || !validReason) return;
    pendingRef.current = true;
    setError("");
    setPending(true);
    try {
      const updated = await adminCloseTask(token, task.id, {
        closureReason: reason,
      });
      if (!mounted.current) return;
      onUpdated(updated);
      window.dispatchEvent(new Event("barrels:tasks-changed"));
      window.dispatchEvent(new Event("barrels:notifications-changed"));
    } catch (caught) {
      if (mounted.current) {
        setError(taskManagementError(caught, "Taskul nu a putut fi închis. Încearcă din nou."));
      }
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return (
    <div className="task-actions admin-close-actions">
      {!confirming ? (
        <button className="danger compact" onClick={() => setConfirming(true)} type="button">
          Închide administrativ
        </button>
      ) : (
        <div className="admin-close-confirmation" role="group" aria-label="Confirmare închidere administrativă">
          <p>Închiderea administrativă oprește acest task fără a-l marca drept rezolvat.</p>
          <label>
            Motivul închiderii
            <textarea
              disabled={pending}
              maxLength={2000}
              onChange={(event) => setClosureReason(event.target.value)}
              rows={3}
              value={closureReason}
            />
          </label>
          <div className="action-row">
            <button
              className="danger compact"
              disabled={pending || !validReason}
              onClick={() => void submit()}
              type="button"
            >
              Confirmă închiderea
            </button>
            <button
              className="secondary compact"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
                setClosureReason("");
                setError("");
              }}
              type="button"
            >
              Anulează
            </button>
          </div>
          {error ? <p className="error" role="alert">{error}</p> : null}
        </div>
      )}
    </div>
  );
}

function KeepBlockedActions({
  onStale,
  onUpdated,
  task,
  token,
}: TaskActionsProps & { onStale(): Promise<void> }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [reviewDate, setReviewDate] = useState("");
  const [reviewHour, setReviewHour] = useState("");
  const [reviewMinute, setReviewMinute] = useState("00");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setReviewDate("");
    setReviewHour("");
    setReviewMinute("00");
    if (!task.blockedReviewAt) return;
    const current = new Date(task.blockedReviewAt);
    if (Number.isNaN(current.getTime())) return;
    setReviewDate(localDateInputValue(current));
    setReviewHour(String(current.getHours()).padStart(2, "0"));
    setReviewMinute(String(current.getMinutes()).padStart(2, "0"));
  }, [task.blockedReviewAt]);

  const reviewAtCandidate = toDueAtIso(reviewDate, reviewHour, reviewMinute);
  const reviewAt =
    reviewAtCandidate && Date.parse(reviewAtCandidate) > Date.now()
      ? reviewAtCandidate
      : undefined;
  async function submit(): Promise<void> {
    if (!reviewAt || !task.blockedAt) return;
    setError("");
    setPending(true);
    try {
      const updated = await scheduleTaskBlockageReview(token, task.id, {
        expectedBlockedAt: task.blockedAt,
        expectedBlockedReviewAt: task.blockedReviewAt,
        expectedTaskUpdatedAt: task.updatedAt,
        note: note.trim() || undefined,
        reviewAt,
      });
      onUpdated(updated);
      setExpanded(false);
      window.dispatchEvent(new Event("barrels:tasks-changed"));
      window.dispatchEvent(new Event("barrels:notifications-changed"));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError("Blocajul s-a schimbat între timp. Datele au fost reîncărcate.");
        await onStale();
      } else {
        setError(caught instanceof Error ? caught.message : "Reverificarea nu a putut fi salvată.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="task-actions blockage-review-actions">
      <button className="secondary compact" onClick={() => setExpanded((value) => !value)} type="button">
        Menține blocat
      </button>
      {expanded ? (
        <div className="task-blockage-form">
          <p className="muted">Alege momentul la care managementul va reevalua blocajul.</p>
          <label>
            Data reverificării
            <TaskDeadlinePicker
              disabled={pending}
              minuteStep={1}
              onClear={() => {
                setReviewDate("");
                setReviewHour("");
                setReviewMinute("00");
              }}
              onConfirm={({ date, hour, minute }) => {
                setReviewDate(date);
                setReviewHour(hour);
                setReviewMinute(minute);
              }}
              value={{ date: reviewDate, hour: reviewHour, minute: reviewMinute }}
            />
          </label>
          <label>
            Notă opțională
            <textarea maxLength={2000} onChange={(event) => setNote(event.target.value)} rows={3} value={note} />
          </label>
          {reviewDate && reviewHour && reviewMinute && !reviewAt ? <p className="error">Reverificarea trebuie să fie în viitor.</p> : null}
          <button className="primary compact" disabled={pending || !reviewAt} onClick={() => void submit()} type="button">
            Programează reverificarea
          </button>
        </div>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function isTaskListDenied(caught: unknown): caught is ApiError {
  return caught instanceof ApiError && [401, 403].includes(caught.status);
}

function normalizedTaskText(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

export function TasksPage(): React.JSX.Element {
  const auth = useAuth();
  const { principal, token } = auth;
  // Discard nested data when the actor or their visible access context changes.
  const accessKey = principal && token
    ? JSON.stringify([principal.userId, [...principal.roles].sort(), [...principal.locationIds].sort()])
    : "";
  return <TasksPageContent key={accessKey} auth={auth} />;
}

function TasksPageContent({ auth }: { auth: ReturnType<typeof useAuth> }): React.JSX.Element {
  const actorId = auth.principal?.userId;
  const sharedFiles = useShareHandoff()?.files;
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const back = useAppBack();
  const timeline = useSyncExternalStore(subscribeReleaseCompatibility, supportsTaskTimeline, supportsTaskTimeline);
  function openConversation(taskId: string, version?: string): void {
    const next = new URLSearchParams(searchParams);
    next.set("taskId", taskId);
    next.set("conversation", "1");
    if (version) next.set("correctionVersion", version);
    else next.delete("correctionVersion");
    const alreadyOpen = searchParams.get("conversation") === "1";
    setSearchParams(next, { replace: alreadyOpen, state: alreadyOpen ? location.state : { ...location.state, conversationFromTask: taskId } });
  }

  function closeConversation(taskId: string): void {
    if (location.state?.conversationFromTask === taskId) {
      back();
    } else {
      const next = new URLSearchParams(searchParams);
      next.delete("conversation");
      next.delete("correctionVersion");
      setSearchParams(next, { replace: true, state: appNavigationState(location) });
    }
  }
  const [items, setItems] = useState<TaskDto[]>([]);
  const attentionOverview = useAttentionOverview(auth.token, false, JSON.stringify([
    auth.principal?.userId, auth.principal?.roles, auth.principal?.locationIds,
  ]));
  const taskReadSequence = useRef(0);
  const [newTaskIds, setNewTaskIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const catalogContext = `${auth.token ?? ""}:${auth.principal?.userId ?? ""}`;
  const [filterCatalog, setFilterCatalog] = useState<{ context: string; data?: TaskFilterCatalogDto; error?: string }>();
  const catalogReadSequence = useRef(0);
  const currentCatalog = filterCatalog?.context === catalogContext ? filterCatalog : undefined;
  const reloadFilterCatalog = useCallback(async () => {
    const version = ++catalogReadSequence.current;
    if (!auth.token || !auth.principal) return;
    try {
      const data = await getTaskFilterOptions(auth.token);
      if (version === catalogReadSequence.current) setFilterCatalog({ context: catalogContext, data });
    } catch {
      // An unavailable/revoked catalog is not an empty successful result. Discard cached
      // organization data, preserve Task history and URL selections, and offer retry.
      if (version === catalogReadSequence.current) setFilterCatalog({ context: catalogContext,
        error: "Opțiunile de filtrare nu au putut fi încărcate. Reîncearcă." });
    }
  }, [auth.token, auth.principal, catalogContext]);
  useEffect(() => {
    setFilterCatalog(undefined);
    void reloadFilterCatalog();
    const stop = watchTaskAccess(() => void reloadFilterCatalog(), false);
    return () => { ++catalogReadSequence.current; stop(); };
  }, [reloadFilterCatalog]);
  const [resumePlans, setResumePlans] = useState<Record<string, TaskResumePlanDto>>({});
  const [resumePlanError, setResumePlanError] = useState<ResumePlanLoadError>();
  const [responsibleDivisionStates, setResponsibleDivisionStates] = useState<
    Record<string, ResponsibleDivisionLoadState>
  >({});
  const responsibleDivisionRequestVersions = useRef<Record<string, number>>({});
  const focusedTaskId = searchParams.get("taskId");
  const selectedTaskContext = useRef({ id: focusedTaskId });
  const focusedNavigation = useRef<typeof selectedTaskContext.current | null>(null);
  const manualResumeTask = useRef<TaskDto | undefined>(undefined);
  if (selectedTaskContext.current.id !== focusedTaskId) {
    selectedTaskContext.current = { id: focusedTaskId };
    manualResumeTask.current = undefined;
  }
  const focusedTask = items.find((task) => task.id === focusedTaskId);
  // `items` remains the full authorized dataset used by access reconciliation and MARK_SEEN.
  const filterOptions = useMemo(() => taskFilterOptions(items, currentCatalog?.data), [items, currentCatalog?.data]);
  // Do not drop zero-Task URL selections while their catalog is still loading/unavailable.
  const filters = parseTaskFilters(searchParams, !loading && !error && currentCatalog?.data ? filterOptions : undefined, auth.principal?.userId);
  const filteredTasks = filterAndSortTasks(items, filters, currentTime, attentionOverview.data ? new Map(attentionOverview.data.tasks.map(s=>[s.task.id,s.priority])) : undefined);
  const outsideFilters = Boolean(focusedTask && !filteredTasks.some(task => task.id === focusedTask.id));
  const displayedTasks = focusedTaskId ? (focusedTask ? [focusedTask] : []) : filteredTasks;
  const taskUnavailable = focusedTaskId && !focusedTask && !loading && (!error || isTaskListDenied(error));
  function changeFilters(next: TaskFilterState, replace = false): void {
    setSearchParams(serializeTaskFilters(searchParams, next), { replace });
  }

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentTime(Date.now()), 15_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!auth.token || !auth.principal) return;
    const token = auth.token;
    const userId = auth.principal.userId;
    let active = true;
    const load = (markSeen = false): void => {
      const version = ++taskReadSequence.current;
      void listTasks(token)
        .then(async (tasks) => {
          if (!active || version !== taskReadSequence.current) return;
          setItems(tasks);
          setError(undefined);
          setLoading(false);

          const unseen = markSeen ? tasks.filter((task) => task.assigneeId === userId && !task.seenAt) : [];
          setNewTaskIds(new Set(unseen.map((task) => task.id)));
          if (unseen.length === 0) return;
          // MARK_SEEN is a separate write with its own authorization. A failure
          // on one Task cannot invalidate the successfully loaded directory.
          const results = await Promise.allSettled(
            unseen.map((task) => transitionTask(token, task.id, { action: "MARK_SEEN" })),
          );
          if (!active || version !== taskReadSequence.current) return;
          const marked = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
          if (marked.length === 0) return;
          const markedById = new Map(marked.map((task) => [task.id, task]));
          setItems(tasks.map((task) => markedById.get(task.id) ?? task));
          window.dispatchEvent(new Event("barrels:tasks-changed"));
        })
        .catch((caught: unknown) => {
          if (!active || version !== taskReadSequence.current) return;
          // A failed transport leaves availability unknown until the next read.
          if (isTaskListDenied(caught)) {
            manualResumeTask.current = undefined;
            setItems([]);
            setResumePlans({});
            setResponsibleDivisionStates({});
          }
          setError(caught instanceof Error ? caught : new Error("Taskurile nu au putut fi încărcate."));
          setLoading(false);
        });
    };
    load(true);
    // Local writes already apply their returned authoritative DTO.
    const stop = watchTaskAccess(() => load(), false);
    return () => { active = false; ++taskReadSequence.current; stop(); };
  }, [auth.principal, auth.token]);

  // Authoritative list removal unmounts detail panels and discards their caches.
  // Invalidate pending catalog reads too, so they cannot repopulate removed Tasks.
  useEffect(() => {
    const ids = new Set(items.map(task => task.id));
    const planKeys = new Set(items.map(resumePlanCacheKey));
    setResumePlans(current => Object.fromEntries(Object.entries(current).filter(([key]) => planKeys.has(key))));
    setResponsibleDivisionStates(current => Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))));
    for (const id of Object.keys(responsibleDivisionRequestVersions.current)) {
      if (!ids.has(id)) {
        responsibleDivisionRequestVersions.current[id] = (responsibleDivisionRequestVersions.current[id] ?? 0) + 1;
      }
    }
  }, [items]);

  useEffect(() => {
    if (
      !auth.token ||
      !focusedTask ||
      !canReadResumePlan(auth.principal, focusedTask)
    ) {
      setResumePlanError(undefined);
      return;
    }
    let active = true;
    // The 409 recovery owns this exact list result and its separate plan request.
    // Avoid an additional effect-driven fetch (and competing error/success state).
    if (manualResumeTask.current === focusedTask) return;
    const cacheKey = resumePlanCacheKey(focusedTask);
    setResumePlanError(undefined);
    void getTaskResumePlan(auth.token, focusedTask.id)
      .then((plan) => {
        if (active) setResumePlans((current) => ({ ...current, [cacheKey]: plan }));
      })
      .catch((caught: unknown) => {
        if (active) {
          recordResumePlanFailure(focusedTask, caught);
        }
      });
    return () => {
      active = false;
    };
  }, [auth.principal, auth.token, focusedTask]);

  const loadResponsibleDivision = useCallback(
    async (taskId: string): Promise<void> => {
      if (!auth.token) return;
      const requestVersion = (responsibleDivisionRequestVersions.current[taskId] ?? 0) + 1;
      responsibleDivisionRequestVersions.current[taskId] = requestVersion;
      setResponsibleDivisionStates((current) => ({
        ...current,
        [taskId]: {
          ...current[taskId],
          error: undefined,
          loading: true,
        },
      }));
      try {
        const data = await getTaskResponsibleDivisionOptions(auth.token, taskId);
        if (data.taskId !== taskId) throw new Error("Unexpected task response.");
        if (responsibleDivisionRequestVersions.current[taskId] !== requestVersion) return;
        setResponsibleDivisionStates((current) => ({
          ...current,
          [taskId]: { data, loading: false },
        }));
      } catch (caught) {
        if (responsibleDivisionRequestVersions.current[taskId] !== requestVersion) return;
        const hideCachedData =
          caught instanceof ApiError && [401, 403, 404].includes(caught.status);
        setResponsibleDivisionStates((current) => ({
          ...current,
          [taskId]: {
            data: hideCachedData ? undefined : current[taskId]?.data,
            error: "Diviziile disponibile nu au putut fi încărcate. Încearcă din nou.",
            loading: false,
          },
        }));
      }
    },
    [auth.token],
  );

  useEffect(() => {
    // Consume each task-selection intent once, after its card first becomes available.
    // Background reads replace items but must not refocus a card while its form is in use.
    if (loading || !focusedTaskId || focusedNavigation.current === selectedTaskContext.current) {
      return;
    }
    const taskCard = document.getElementById(`task-${focusedTaskId}`);
    if (!taskCard) return;
    if (typeof taskCard.scrollIntoView === "function") {
      taskCard.scrollIntoView({ block: "start" });
    }
    taskCard.focus({ preventScroll: true });
    focusedNavigation.current = selectedTaskContext.current;
  }, [focusedTaskId, items, loading]);

  function updateTask(updated: TaskDto): void {
    ++taskReadSequence.current;
    setItems((current) => current.map((task) => (task.id === updated.id ? updated : task)));
    setNewTaskIds((current) => {
      const next = new Set(current);
      next.delete(updated.id);
      return next;
    });
  }

  function recordFollowUp(result: TaskFollowUpResultDto): void {
    ++taskReadSequence.current;
    setItems(current => [result.task, ...current.filter(task => task.id !== result.task.id)
      .map(task => task.id === result.predecessor.id ? result.predecessor : task)]);
    const next = new URLSearchParams(searchParams);
    next.set("taskId", result.task.id);
    next.set("followUpCreated", result.task.code);
    setSearchParams(next, { replace: true });
  }

  function recordResumePlanDecision(result: TaskResumePlanDecisionResultDto): void {
    updateTask(result.task);
    setResumePlans((current) => ({
      ...current,
      [resumePlanCacheKey(result.task)]: result.resumePlan,
    }));
    window.dispatchEvent(new Event("barrels:tasks-changed"));
    window.dispatchEvent(new Event("barrels:notifications-changed"));
  }

  function recordResponsibleDivision(result: AdminTaskResponsibleDivisionResultDto): void {
    ++taskReadSequence.current;
    setItems((current) =>
      current.map((task) =>
        task.id === result.taskId
          ? {
              ...task,
              responsibleDivisionId: result.responsibleDivisionId,
              responsibleDivisionCode: result.responsibleDivisionCode,
              responsibleDivisionName: result.responsibleDivisionName,
            }
          : task,
      ),
    );
    setResponsibleDivisionStates((current) => {
      const previous = current[result.taskId];
      if (!previous?.data) return current;
      return {
        ...current,
        [result.taskId]: {
          data: {
            ...previous.data,
            currentResponsibleDivision: {
              active: true,
              code: result.responsibleDivisionCode,
              id: result.responsibleDivisionId,
              name: result.responsibleDivisionName,
            },
          },
          loading: false,
        },
      };
    });
  }

  function recordResumePlanFailure(task: TaskDto, caught: unknown): void {
    const cacheKey = resumePlanCacheKey(task);
    setResumePlans(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== cacheKey)));
    setResumePlanError({ cacheKey, message: caught instanceof ApiError && [401, 403, 404].includes(caught.status)
      ? "Planul de reluare nu este disponibil sau nu ai permisiunea necesară."
      : "Planul de reluare nu a putut fi încărcat. Încearcă din nou." });
  }

  async function refreshTaskAndResumePlan(taskId: string): Promise<void> {
    if (!auth.token) return;
    const selection = selectedTaskContext.current;
    if (selection.id !== taskId) return;
    const version = ++taskReadSequence.current;
    const current = () => version === taskReadSequence.current && selection === selectedTaskContext.current;
    let tasks: TaskDto[];
    try {
      tasks = await listTasks(auth.token);
    } catch (caught) {
      if (!current()) return;
      if (isTaskListDenied(caught)) {
        setItems([]); setResumePlans({});
      }
      setError(isTaskListDenied(caught) ? caught : new Error("Taskurile nu au putut fi reîncărcate. Încearcă din nou."));
      return;
    }
    if (!current()) return;
    const task = tasks.find(candidate => candidate.id === taskId);
    manualResumeTask.current = task;
    setItems(tasks);
    setError(undefined);
    if (!task || !canReadResumePlan(auth.principal, task)) return;
    setResumePlanError(undefined);
    try {
      const plan = await getTaskResumePlan(auth.token, taskId);
      if (!current()) return;
      setResumePlans((current) => ({ ...current, [resumePlanCacheKey(task)]: plan }));
    } catch (caught) {
      if (current()) recordResumePlanFailure(task, caught);
    }
  }

  function openTask(taskId: string): void {
    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.set("taskId", taskId);
    nextSearchParams.delete("conversation");
    setSearchParams(nextSearchParams);
  }

  const reassignmentReadContext=useRef({token:auth.token,actorId:auth.principal?.userId});
  if(reassignmentReadContext.current.token!==auth.token || reassignmentReadContext.current.actorId!==auth.principal?.userId)
    reassignmentReadContext.current={token:auth.token,actorId:auth.principal?.userId};
  const readContext=reassignmentReadContext.current;
  const refreshReassignmentTasks=useCallback(async ():Promise<boolean>=>{
    if(!readContext.token) return false;
    const version=++taskReadSequence.current;
    const current=()=>version===taskReadSequence.current && reassignmentReadContext.current===readContext;
    try {
      const tasks=await listTasks(readContext.token);
      if(!current()) return false;
      setItems(tasks);setError(undefined);return true;
    } catch(caught) {
      if(current() && isTaskListDenied(caught)) {setItems([]);setResumePlans({});setError(caught);}
      throw caught;
    }
  },[readContext]);
  const reassignmentRecovery=useReassignmentRecovery(auth.principal?.userId,auth.token,refreshReassignmentTasks);

  const refreshTasksAfterUploadPolicyError = useCallback(async (): Promise<void> => {
    if (!auth.token) return;
    const version = ++taskReadSequence.current;
    try {
      const tasks = await listTasks(auth.token);
      if (version === taskReadSequence.current) setItems(tasks);
    } catch (caught) {
      if (version === taskReadSequence.current) {
        if (isTaskListDenied(caught)) { setItems([]); setResumePlans({}); }
        setError(isTaskListDenied(caught) ? caught : new Error("Taskurile nu au putut fi reîncărcate. Încearcă din nou."));
      }
      throw caught;
    }
  }, [auth.token]);

  const firstAttention = brand.id === "report-track" && !focusedTaskId && filters.sort === "attention" && filteredTasks[0]
    ? attentionOverview.data?.tasks.find(s=>s.task.id===filteredTasks[0]?.id && s.reasons.length)
    : undefined;
  return (
    <section className={`tasks-page ${focusedTaskId ? "task-detail-page" : ""}`}>
      <div className="workflow-heading">
        <div className="page-title">{!focusedTask && <BackButton />}<h1>Taskuri</h1></div>
        {!focusedTaskId && filters.sort === "attention" && attentionOverview.error ? <p role="alert">Prioritățile nu pot fi verificate momentan. Reîncarcă pagina.</p> : null}
        {!focusedTaskId && !loading && !error ? <p className="list-result-count" role="status">{filteredTasks.length} {filteredTasks.length === 1 ? "task" : "taskuri"}</p> : null}
      </div>
      <ReassignmentRecoveryPanel recovery={reassignmentRecovery} tasks={items} />
      {focusedTask && searchParams.get("followUpCreated") === focusedTask.code && focusedTask.predecessorTaskId ?
        <p role="status">Lucrarea anterioară a fost acceptată. Taskul nou {focusedTask.code} a fost creat.</p> : null}
      <div hidden={Boolean(focusedTaskId)}><TaskFilters filters={filters} options={filterOptions} actorId={actorId ?? ""} onChange={changeFilters} /></div>
      {!focusedTaskId && currentCatalog?.error && <div role="alert" className="error">
        <p>{currentCatalog.error}</p>
        <button type="button" className="secondary compact" onClick={() => void reloadFilterCatalog()}>Reîncarcă opțiunile</button>
      </div>}
      {loading ? <p className="muted" role="status">Se încarcă…</p> : null}
      {taskUnavailable ? <p className="error" role="alert">Taskul selectat nu mai este disponibil sau nu mai ai acces la el.</p>
        : error ? <p className="error" role="alert">{error.message}</p> : null}
      {!focusedTaskId && !loading && !error && items.length === 0 ? (
        <div className="empty">Nu există taskuri vizibile.</div>
      ) : null}
      {!focusedTaskId && !loading && !error && items.length > 0 && filteredTasks.length === 0 ? (
        <div className="empty">Nu există taskuri care corespund filtrelor selectate.</div>
      ) : null}
      {outsideFilters && <p className="muted" role="status">Taskul deschis nu corespunde filtrelor curente.</p>}
      <div className="request-list">
        {displayedTasks.map((task) => {
          const isOwnTask = task.assigneeId === auth.principal?.userId;
          const fulfillmentExecution = Boolean(task.fulfillmentApprovalId) && isOwnTask;
          const isOpen = task.id === focusedTaskId;
          const overdue = isTaskOverdue(task, currentTime);
          const canManageAssignment = Boolean(
            !fulfillmentExecution &&
            auth.principal?.locationIds.includes(task.locationId) &&
              auth.principal.roles.some(
                (role) => role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER",
              ),
          );
          const canReassign =
            canManageAssignment && task.status !== "RESOLVED" && task.status !== "ADMIN_CLOSED";
          const canAdminClose = canManageAssignment && ["ASSIGNED", "BLOCKED"].includes(task.status);
          const canKeepBlocked =
            canManageAssignment &&
            task.status === "BLOCKED" &&
            Boolean(task.blockedAt) &&
            supportsBlockedReview(task);
          const reviewLabel = blockageReviewLabel(task, currentTime);
          const readsResumePlan = !fulfillmentExecution && canReadResumePlan(auth.principal, task);
          const cacheKey = resumePlanCacheKey(task);
          const resumePlan = resumePlans[cacheKey];
          const resumePlanErrorMessage =
            resumePlanError?.cacheKey === cacheKey ? resumePlanError.message : "";
          const resumePlanLoading = readsResumePlan && !resumePlan && !resumePlanErrorMessage;
          const resumePlanLocksReassignment =
            resumePlan?.state === "AWAITING" ||
            resumePlan?.state === "CONFIRMED" ||
            resumePlan?.state === "MODIFIED";
          const resumePlanStateMayLockReassignment =
            readsResumePlan && (task.status === "IN_PROGRESS" || task.status === "ASSIGNED");
          const canShowOrdinaryReassignment =
            canReassign &&
            !resumePlanLocksReassignment &&
            (!resumePlanStateMayLockReassignment || Boolean(resumePlan));
          const canClassifyTaskResponsibleDivision = !fulfillmentExecution && canClassifyResponsibleDivision(
            auth.principal,
            task,
          );
          return (
            <article
              className={`request-card task-card ${task.fulfillmentApprovalId ? "approval-fulfillment-task" : ""} ${taskCardStatusClasses[task.status] ?? ""} ${
                overdue ? "overdue-task" : ""
              } ${isOpen ? "focused-task" : ""}`}
              id={`task-${task.id}`}
              key={task.id}
              tabIndex={-1}
            >
              {!isOpen || newTaskIds.has(task.id) ? (
                <div className="request-meta">
                  {!isOpen ? <span>{task.code}</span> : null}
                  {newTaskIds.has(task.id) ? <em className="new-label">Nou</em> : null}
                </div>
              ) : null}
              {isOpen ? <div className="page-title"><BackButton /><h2>{task.title}</h2></div> : <h2>{task.title}</h2>}
              {!isOpen && filters.sort === "attention" && attentionOverview.data?.tasks.find(s=>s.task.id===task.id)?.reasons.length ? <p className="task-attention-reason">{attentionOverview.data.tasks.find(s=>s.task.id===task.id)?.reasons.join(" · ")}</p> : null}
              <div className="request-footer task-state-line">
                <strong className="task-status">{statusLabels[task.status]}</strong>
                {!isOpen && overdue ? <span className="task-overdue-label">Termen depășit</span> : null}
              </div>
              {!isOpen ? <TaskSummary task={task} /> : null}

              {task.fulfillmentApprovalId ? <p className="muted">Punere în aplicare a unei aprobări</p> : null}
              {isOpen ? (
                <>
                  <dl className="task-context" aria-label="Contextul taskului">
                    <div>
                      <dt>Locație</dt>
                      <dd>
                        {[task.locationCode, task.locationName].filter(Boolean).join(" — ") ||
                          task.locationId || "Locație indisponibilă"}
                      </dd>
                    </div>
                    {canClassifyTaskResponsibleDivision && auth.token ? (
                      <ResponsibleDivisionPanel
                        onClassified={recordResponsibleDivision}
                        onLoad={(taskId) => void loadResponsibleDivision(taskId)}
                        state={responsibleDivisionStates[task.id]}
                        task={task}
                        token={auth.token}
                      />
                    ) : (
                      <div className="task-context-division">
                        <dt>Divizie responsabilă</dt>
                        <dd>{task.responsibleDivisionId ? task.responsibleDivisionName || "Divizie indisponibilă" : "Nesetată"}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Responsabil</dt>
                      <dd>{task.assigneeName}</dd>
                    </div>
                    <div>
                      <dt>{task.status === "BLOCKED" ? "Termen de execuție" : "Termen"}</dt>
                      <dd>
                        {task.dueAt
                          ? new Date(task.dueAt).toLocaleString("ro-RO")
                          : "Termen nestabilit"}
                      </dd>
                    </div>
                  </dl>
                  {task.description.trim() && normalizedTaskText(task.description) !== normalizedTaskText(task.title) ? (
                    <p className="task-detail-description">{task.description}</p>
                  ) : null}
                  {reviewLabel ? (
                    <p className={`decision-note blockage-review-state ${task.blockedReviewAt && Date.parse(task.blockedReviewAt) <= currentTime ? "due" : ""}`}>
                      <strong>Revizuire blocaj:</strong> {reviewLabel}
                    </p>
                  ) : null}
                  {overdue && task.dueAt ? (
                    <div className="overdue-alert" role="alert">
                      <strong>Termen depășit</strong>
                      <span>Termenul a fost {new Date(task.dueAt).toLocaleString("ro-RO")}.</span>
                      {isOwnTask ? <span>{fulfillmentExecution && !task.acknowledgedAt
                        ? "Confirmă preluarea pentru a continua."
                        : "Raportează obligatoriu motivul blocajului."}</span> : null}
                    </div>
                  ) : null}
                  {isOwnTask &&
                  auth.token &&
                  (overdue || task.status === "ACKNOWLEDGED" || task.status === "IN_PROGRESS") ? (
                    <div className="task-blockage-action">
                      <TaskActions
                        key={`blockage:${task.id}:${task.status}`}
                        onUpdated={updateTask}
                        overdue={overdue}
                        section="blockage"
                        task={task}
                        token={auth.token}
                      />
                    </div>
                  ) : null}
                  {isOwnTask && auth.token && task.status !== "BLOCKED" && task.status !== "RESOLVED" && task.status !== "ADMIN_CLOSED" ? (
                    <TaskActions onUpdated={updateTask} overdue={overdue} section="primary" task={task} token={auth.token} />
                  ) : null}
                  {auth.token && auth.principal ? (
                    timeline ? <TaskTimeline key={task.id + (sharedFiles ? auth.principal.userId : auth.token)} task={task} token={auth.token} actorId={auth.principal.userId}
                      initialFiles={sharedFiles}
                      open={searchParams.get("conversation") === "1"} correction={searchParams.has("correctionVersion")}
                      expectedVersion={searchParams.get("correctionVersion")} onUpdated={updateTask}
                      onOpen={() => openConversation(task.id)} onNormal={() => openConversation(task.id)}
                      onCorrection={version => openConversation(task.id, version)}
                      onClose={() => closeConversation(task.id)} /> : timeline === false ? <TaskConversation
                      key={`${task.id}:${auth.principal.userId}`}
                      open={searchParams.get("conversation") === "1"}
                      onOpen={() => openConversation(task.id)}
                      onClose={() => closeConversation(task.id)}
                      taskId={task.id}
                      token={auth.token}
                    /> : <p role="status">Se verifică disponibilitatea istoricului. <button type="button" className="secondary compact" onClick={() => void checkReleaseCompatibility()}>Verifică din nou</button></p>
                  ) : null}
                  {isOwnTask && auth.token && canShowTaskResolution(task) && !overdue ? (
                    <TaskActions
                      onUpdated={updateTask}
                      section="resolution"
                      task={task}
                      token={auth.token}
                    />
                  ) : null}
                  {task.status === "RESOLVED" && task.resolutionNotes ? (
                    <p className="resolution-note">Rezolvare raportată: <strong className="reported-resolution">{task.resolutionNotes}</strong></p>
                  ) : null}
                  {task.status === "ADMIN_CLOSED" && task.closureReason ? (
                    <p className="closure-note">Motivul închiderii: <span className="task-authored-text">{task.closureReason}</span></p>
                  ) : null}
                  {task.managerDecision === "REOPENED" && task.reopenReason ? (
                    <p className="manager-feedback reopened">
                      Managerul a redeschis taskul: <span className="task-authored-text">{task.reopenReason}</span>
                    </p>
                  ) : null}
                  {task.managerDecision === "CLOSED" ? (
                    <p className="manager-feedback closed">
                      Managerul a confirmat rezolvarea și a închis problema.
                    </p>
                  ) : null}
                </>
              ) : null}
              {!isOpen ? (
                <button
                  className="secondary compact task-open-button"
                  onClick={() => openTask(task.id)}
                  type="button"
                >
                  Deschide taskul
                </button>
              ) : null}
              {isOpen && !task.fulfillmentApprovalId && auth.token && auth.principal ? (
                <TaskApprovalsPanel task={task} token={auth.token} principal={auth.principal} />
              ) : null}
              {isOpen && auth.token ? (
                <AttachmentPanel
                  taskPhotoLabel={task.fulfillmentApprovalId ? "Atașamente istorice" : undefined}
                  allowTaskBlockageUpload={Boolean(
                    !task.fulfillmentApprovalId && auth.principal && canUploadBlockageEvidenceForTask(auth.principal, task),
                  )}
                  allowTaskProgressUpload={Boolean(
                    !task.fulfillmentApprovalId && auth.principal && canUploadProgressForTask(auth.principal, task),
                  )}
                  allowTaskResolutionUpload={Boolean(
                    !task.fulfillmentApprovalId && auth.principal && canUploadResolutionForTask(auth.principal, task),
                  )}
                  allowTaskSourceReportRead={Boolean(
                    !task.fulfillmentApprovalId && auth.principal && canViewSourceReportForTask(auth.principal, task),
                  )}
                  allowTaskUploadLifecycleContinuation={Boolean(
                    !task.fulfillmentApprovalId && auth.principal && canViewSourceReportForTask(auth.principal, task),
                  )}
                  groupByRole
                  onTaskUploadPolicyError={refreshTasksAfterUploadPolicyError}
                  promoteTaskBlockagePanel={!task.fulfillmentApprovalId && task.status === "BLOCKED"}
                  taskBlockedAt={task.blockedAt}
                  taskBlockReason={task.blockReason}
                  targetId={task.id}
                  targetType="task"
                  token={auth.token}
                />
              ) : null}
              {isOpen && isOwnTask && auth.token && task.status === "BLOCKED" ? (
                <TaskActions onUpdated={updateTask} overdue={overdue} section="primary" task={task} token={auth.token} />
              ) : null}
              {isOpen && readsResumePlan && resumePlanLoading ? (
                <div className="task-actions">
                  <p className="muted">Se încarcă planul de reluare…</p>
                </div>
              ) : null}
              {isOpen && readsResumePlan && resumePlanErrorMessage && !resumePlanLoading ? (
                <div className="task-actions">
                  <p className="error">{resumePlanErrorMessage}</p>
                </div>
              ) : null}
              {isOpen && readsResumePlan && resumePlan && auth.token ? (
                <ResumePlanActions
                  onDecided={recordResumePlanDecision}
                  onStale={() => refreshTaskAndResumePlan(task.id)}
                  plan={resumePlan}
                  task={task}
                  token={auth.token}
                />
              ) : null}
              {isOpen && auth.token && timeline === false ? <TaskOperationalHistory task={task} token={auth.token} /> : null}
              {isOpen && auth.token ? <TaskJustificationPanel key={`justification:${task.id}:${auth.token}`} taskId={task.id} token={auth.token} /> : null}
              {isOpen && task.status === "RESOLVED" && task.managerDecision !== "CLOSED" && auth.token && auth.principal && canReviewTaskResolution(auth.principal, task.locationId) ? (
                <ResolvedTaskReview
                  showConversationShortcut={false}
                  correctionChecking={timeline === undefined}
                  onRequestCorrection={timeline ? () => openConversation(task.id, task.updatedAt) : undefined}
                  key={`resolved-review:${task.id}:${auth.token}`}
                  notification={{ id: task.id, taskId: task.id, assigneeId: task.assigneeId, taskStatus: task.status, taskUpdatedAt: task.updatedAt }}
                  onOpenConversation={() => openConversation(task.id)}
                  onUpdated={updateTask}
                  principal={auth.principal}
                  token={auth.token}
                  locationId={task.locationId}
                  onFollowUpCreated={recordFollowUp}
                />
              ) : null}
              {isOpen && task.status === "BLOCKED" && canManageAssignment && auth.token ? (
                <ManagerClarificationPanel
                  key={`clarification:${task.id}:${task.updatedAt}`}
                  onUpdated={updateTask}
                  task={task}
                  currentTime={currentTime}
                  token={auth.token}
                />
              ) : null}
              {isOpen && canShowOrdinaryReassignment && task.status !== "BLOCKED" && auth.token ? (
                <ReassignmentActions key={`reassign:${task.id}:${auth.token}`} onUpdated={updateTask} task={task} token={auth.token} recovery={reassignmentRecovery} />
              ) : null}
              {isOpen && canAdminClose && auth.token ? (
                <AdminCloseActions key={`admin-close:${task.id}:${task.status}:${auth.token}`} onUpdated={updateTask} task={task} token={auth.token} />
              ) : null}
              {isOpen && canKeepBlocked && auth.token ? (
                <KeepBlockedActions
                  onStale={() => refreshTaskAndResumePlan(task.id)}
                  onUpdated={updateTask}
                  task={task}
                  token={auth.token}
                />
              ) : null}
            </article>
          );
        })}
      </div>
      {brand.id === "report-track" && commercial && !focusedTaskId && !loading && !error && (
        <commercial.OperationsAside priority={firstAttention && {title:firstAttention.task.title, reason:firstAttention.reasons.join(" · ")}}
          open={firstAttention ? ()=>openTask(firstAttention.task.id) : undefined}/>
      )}
    </section>
  );
}
