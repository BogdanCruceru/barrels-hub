import type {
  AuthPrincipal,
  CreateLinkedApprovalInput,
  LinkedApprovalDecisionInput,
  LinkedApprovalDto,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  TaskDto,
} from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  createTaskApproval,
  decideTaskApproval,
  getTaskApprovalDecisionOptions,
  listAssignmentEligibleAssignees,
  listTaskApprovals,
  supersedeTaskApproval,
} from "./api";
import { TaskDeadlinePicker } from "./TaskDeadlinePicker";

export const approvalGateWarning =
  "Taskul nu poate fi finalizat până când aprobările obligatorii sunt soluționate.";

export function approvalSatisfied(approval: LinkedApprovalDto): boolean {
  if (approval.supersededByApprovalId) return true;
  return (
    approval.status === "APPROVED" &&
    (!approval.fulfillmentDivision ||
      (approval.fulfillmentTask?.status === "RESOLVED" &&
        approval.fulfillmentTask.managerDecision === "CLOSED"))
  );
}

export function approvalProgress(approval: LinkedApprovalDto): string {
  if (approval.supersededByApprovalId) return "Respinsă — înlocuită";
  if (approval.supersedesApprovalId && ["SUBMITTED", "IN_REVIEW"].includes(approval.status)) return "Revizie curentă — În așteptare";
  if (approval.status === "REJECTED")
    return approval.blocksCompletion ? "Respinsă — blochează finalizarea" : "Respinsă";
  if (approval.status !== "APPROVED") return "În așteptare";
  if (!approval.fulfillmentDivision) return "Aprobată — condiție îndeplinită";
  if (approval.fulfillmentTask?.status === "ADMIN_CLOSED") return "Neîndeplinită";
  if (approvalSatisfied(approval)) return "Îndeplinită";
  if (approval.fulfillmentTask?.status === "RESOLVED") return "În așteptarea verificării";
  return "Aprobată — acțiune în curs";
}

function safeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.stableCode === "linked_approval_takeover_required") return "Confirmă preluarea taskului înainte de a solicita aprobarea.";
    if (error.stableCode === "linked_approval_assignee_required") return "Numai executantul curent poate solicita aprobarea. Taskul va fi actualizat.";
    if (error.status === 403) return "Nu ai permisiunea necesară pentru această aprobare.";
    if (error.status === 404) return "Taskul sau aprobarea nu mai este disponibilă.";
    if (error.status === 409)
      return "Starea sau opțiunile aprobării s-au schimbat. Reîncarcă lista și verifică selecția.";
    if (error.status === 400)
      return "Verifică datele introduse, executantul și termenul în viitor.";
  }
  return "Cererea nu a putut fi finalizată. Încearcă din nou.";
}

type Props = { task: TaskDto; token: string; principal: AuthPrincipal };
type DecisionMode = "APPROVE" | "REJECT";
type OpenForm = "create" | { approvalKey: string; mode: DecisionMode | "REVISE" } | null;

function approvalKey(approval: LinkedApprovalDto): string {
  return `${approval.id}:${approval.locationId}:${approval.fulfillmentDivision?.id ?? "none"}`;
}

// Keyed boundary discards all forms, pending callbacks and lists when the actor or Task changes.
export function TaskApprovalsPanel(props: Props) {
  if (props.task.fulfillmentApprovalId) return null;
  return (
    <ApprovalPanel key={`${props.task.id}:${props.token}:${props.principal.userId}`} {...props} />
  );
}

function ApprovalPanel({ task, token, principal }: Props) {
  const [approvals, setApprovals] = useState<LinkedApprovalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openForm, setOpenForm] = useState<OpenForm>(null);
  const [decisionDrafts, setDecisionDrafts] = useState<Record<string, string>>({});
  const [formPending, setFormPending] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const alive = useRef(true);
  const sequence = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, []);
  async function load(afterMutation = false) {
    const request = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const rows = await listTaskApprovals(token, task.id);
      if (alive.current && request === sequence.current) setApprovals(rows);
    } catch (caught) {
      if (alive.current && request === sequence.current) {
        if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) {
          setApprovals([]);
          setOpenForm(null);
        }
        setError(
          afterMutation
            ? "Operația a reușit, dar lista nu a putut fi reîncărcată. Reîncearcă actualizarea."
            : safeError(caught),
        );
      }
    } finally {
      if (alive.current && request === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [task.updatedAt]);
  function saved(dto: LinkedApprovalDto) {
    if (!alive.current) return;
    setApprovals((rows) => [...rows.filter((row) => row.id !== dto.id).map(row =>
      row.id === dto.supersedesApprovalId ? { ...row, supersededByApprovalId: dto.id } : row), dto]);
    setOpenForm(null);
    setFormPending(false);
    void load(true);
  }
  const manager = principal.roles.some(
    (role) => role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER",
  );
  const canRequest =
    principal.locationIds.includes(task.locationId) &&
    task.assigneeId === principal.userId && Boolean(task.acknowledgedAt) &&
    ["ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status);
  const canRevise = (approval: LinkedApprovalDto) => approval.linkedApprovalWorkflow === "EXECUTIVE_FIRST"
    ? canRequest : principal.locationIds.includes(task.locationId) &&
      (task.assigneeId === principal.userId || manager) &&
      ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status);
  const awaitingTakeover = !task.acknowledgedAt &&
    ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"].includes(task.status);
  if (awaitingTakeover && !loading && !error && approvals.length === 0) return null;
  return (
    <section className="task-approvals" aria-label="Aprobări">
      <div className="approval-heading">
        <h3>Aprobări</h3>
        <button
          type="button"
          className="secondary compact approval-refresh"
          disabled={loading}
          onClick={() => void load()}
        >
          Reîncarcă aprobările
        </button>
      </div>
      {approvals.length > 0 && (
        <p className="approval-summary">
          {approvals.filter((a) => ["SUBMITTED", "IN_REVIEW"].includes(a.status)).length} în
          așteptare
          {" · "}
          {approvals.filter((a) => a.blocksCompletion && !approvalSatisfied(a)).length} blocante
        </p>
      )}
      {loading && <p role="status">Se încarcă aprobările…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && approvals.length === 0 && <p>Nu există aprobări pentru acest task.</p>}
      {approvals.some((a) => a.blocksCompletion && !approvalSatisfied(a)) && (
        <p role="alert">{approvalGateWarning}</p>
      )}
      {approvals.map((approval) => (
        <article
          className="approval-card"
          key={approval.id}
          aria-label={`${approval.code} — ${approval.title}`}
        >
          <div className="approval-heading">
            <h4>
              {approval.code} — {approval.title}
            </h4>
            <span className={`approval-status approval-status-${approval.status.toLowerCase()}`}>
              <span className="sr-only">Status: {approval.status}. </span>
              {approval.status === "APPROVED"
                ? "Aprobată"
                : approval.status === "REJECTED"
                  ? "Respinsă"
                  : "În așteptare"}
            </span>
          </div>
          <p className="approval-meta">
            Solicitat de: {approval.reporter.displayName} ·{" "}
            {new Date(approval.createdAt).toLocaleString("ro-RO")}
          </p>
          <p>
            Autoritate:{" "}
            {approval.approvalAuthorityType === "EXECUTIVE"
              ? "Executive"
              : `Divizie: ${approval.approvalDivision?.name}`}
          </p>
          {approval.fulfillmentDivision && (
            <p>
              Acțiune după aprobare: {approval.fulfillmentDivision.name}
            </p>
          )}
          <p className="approval-progress">
            {approval.blocksCompletion ? "Necesară pentru finalizare" : "Opțională"}
            {" · "}
            {approvalProgress(approval)}
          </p>
          {approval.reporter.id === principal.userId && ["SUBMITTED", "IN_REVIEW"].includes(approval.status) &&
            <p>Nu poți aproba sau respinge propria cerere.</p>}
          {manager && approval.reporter.id && approval.reporter.id !== principal.userId && ["SUBMITTED", "IN_REVIEW"].includes(approval.status) &&
            !(typeof openForm === "object" && openForm?.approvalKey === approvalKey(approval)) && (
              <label className="approval-comment-label">Comentariu / Instrucțiuni pentru solicitant (opțional)
                <textarea maxLength={2000} disabled={formPending} value={decisionDrafts[approval.id] ?? ""}
                  onChange={event => setDecisionDrafts(current => ({ ...current, [approval.id]: event.target.value }))} />
              </label>
            )}
          <div className="approval-buttons">
            {canRevise(approval) && approval.status === "REJECTED" && !approval.supersededByApprovalId && (
              <button type="button" className="secondary compact" disabled={formPending}
                onClick={() => setOpenForm({ approvalKey: approvalKey(approval), mode: "REVISE" })}>
                Revizuiește solicitarea
              </button>
            )}
            <button
              type="button"
              className="secondary compact"
              aria-expanded={expanded.has(approval.id)}
              aria-controls={`approval-details-${approval.id}`}
              onClick={() =>
                setExpanded((current) => {
                  const next = new Set(current);
                  if (next.has(approval.id)) next.delete(approval.id);
                  else next.add(approval.id);
                  return next;
                })
              }
            >
              Detalii
            </button>
            {manager && approval.reporter.id && approval.reporter.id !== principal.userId &&
              ["SUBMITTED", "IN_REVIEW"].includes(approval.status) &&
              !(
                typeof openForm === "object" && openForm?.approvalKey === approvalKey(approval)
              ) && (
                <>
                  <button
                    type="button"
                    className="primary compact"
                    disabled={formPending}
                    onClick={() =>
                      setOpenForm({ approvalKey: approvalKey(approval), mode: "APPROVE" })
                    }
                  >
                    Aprobă
                  </button>
                  <button
                    type="button"
                    className="danger compact"
                    disabled={formPending}
                    onClick={() =>
                      setOpenForm({ approvalKey: approvalKey(approval), mode: "REJECT" })
                    }
                  >
                    Respinge
                  </button>
                </>
              )}
          </div>
          {expanded.has(approval.id) && (
            <div className="approval-details" id={`approval-details-${approval.id}`}>
              <p>{approval.description}</p>
              <p>Ce trebuie aprobat: {approval.requestedDecision}</p>
              {approval.decidedById && (
                <p>
                  Decizie de: {approval.decidedById}
                  {approval.decidedAt &&
                    ` · ${new Date(approval.decidedAt).toLocaleString("ro-RO")}`}
                </p>
              )}
              {approval.decisionReason && <p>Motiv: {approval.decisionReason}</p>}
              {approval.decisionComment && <p>Comentariu / Instrucțiuni: {approval.decisionComment}</p>}
              {approval.fulfillmentTask && (
                <p>
                  Task de executare: {approval.fulfillmentTask.code} ·{" "}
                  {approval.fulfillmentTask.status}
                  {approval.fulfillmentTask.managerDecision &&
                    ` · ${approval.fulfillmentTask.managerDecision}`}
                </p>
              )}
            </div>
          )}
          {canRevise(approval) && approval.status === "REJECTED" && !approval.supersededByApprovalId &&
            typeof openForm === "object" && openForm?.mode === "REVISE" && openForm.approvalKey === approvalKey(approval) && (
              <RevisionForm key={approvalKey(approval)} approval={approval} token={token}
                onSaved={saved} onCancel={() => setOpenForm(null)} onPendingChange={setFormPending} />
            )}
          {manager &&
            ["SUBMITTED", "IN_REVIEW"].includes(approval.status) &&
            typeof openForm === "object" &&
            openForm?.mode !== "REVISE" &&
            openForm?.approvalKey === approvalKey(approval) && (
              <DecisionForm
                key={`${approvalKey(approval)}:${openForm.mode}`}
                approval={approval}
                token={token}
                mode={openForm.mode}
                initialComment={decisionDrafts[approval.id] ?? ""}
                onSaved={saved}
                onCancel={() => { setDecisionDrafts(current => ({ ...current, [approval.id]: "" })); setOpenForm(null); }}
                onPendingChange={setFormPending}
              />
            )}
        </article>
      ))}
      {canRequest && openForm !== "create" && (
        <button
          type="button"
          className="primary compact"
          disabled={formPending}
          onClick={() => setOpenForm("create")}
        >
          Solicită aprobare
        </button>
      )}
      {canRequest && openForm === "create" && (
        <CreateForm
          taskId={task.id}
          token={token}
          onSaved={saved}
          onCancel={() => setOpenForm(null)}
          onPendingChange={setFormPending}
        />
      )}
    </section>
  );
}

function RevisionForm({ approval, token, onSaved, onCancel, onPendingChange }: {
  approval: LinkedApprovalDto; token: string; onSaved(dto: LinkedApprovalDto): void;
  onCancel(): void; onPendingChange(pending: boolean): void;
}) {
  const [title, setTitle] = useState(approval.title);
  const [description, setDescription] = useState(approval.description);
  const [requestedDecision, setRequestedDecision] = useState(approval.requestedDecision);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const submitting = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; onPendingChange(false); }; }, []);
  const valid = title.trim().length >= 3 && title.trim().length <= 160 &&
    description.trim().length >= 3 && description.trim().length <= 5000 &&
    requestedDecision.trim().length >= 3 && requestedDecision.trim().length <= 2000;
  return <form className="approval-form" aria-label="Revizuire aprobare" onSubmit={async event => {
    event.preventDefault();
    if (!valid || submitting.current) return;
    const input = { title: title.trim(), description: description.trim(), requestedDecision: requestedDecision.trim() };
    const payload = JSON.stringify(input);
    if (retry.current?.payload !== payload) retry.current = { payload, key: crypto.randomUUID() };
    submitting.current = true; setPending(true); onPendingChange(true); setError("");
    try {
      const dto = await supersedeTaskApproval(token, approval.sourceTaskId, approval.id, input, retry.current.key);
      if (alive.current) onSaved(dto);
    } catch (caught) { if (alive.current) setError(safeError(caught)); }
    finally { if (alive.current) { submitting.current = false; setPending(false); onPendingChange(false); } }
  }}>
    <p>Rutare moștenită, nemodificabilă: {approval.approvalAuthorityType === "EXECUTIVE" ? "Executive" :
      approval.approvalDivision?.name}.
      {" "}Acțiune: {approval.fulfillmentDivision ? approval.fulfillmentDivision.name : "Fără acțiune ulterioară"}.
      {" "}{approval.blocksCompletion ? "Necesară pentru finalizare" : "Opțională"}.
    </p>
    <fieldset className="approval-form-grid" disabled={pending}>
      <legend>Revizuiește solicitarea</legend>
      <label>Titlu<input maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>Descriere<textarea maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <label>Ce trebuie aprobat<textarea maxLength={2000} value={requestedDecision} onChange={e => setRequestedDecision(e.target.value)} /></label>
      <div className="approval-buttons">
        <button type="submit" className="primary compact" disabled={!valid || pending}>Trimite revizia</button>
        <button type="button" className="secondary compact" onClick={onCancel}>Anulează</button>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>;
}

// Inbox exposes only the individual approval authorized by the backend; it does not
// require broader access to the parent Task or its other approvals.
export function LinkedApprovalInboxActions({ approval, token, onSaved }: {
  approval: LinkedApprovalDto; token: string; onSaved(dto: LinkedApprovalDto): void;
}) {
  const [mode, setMode] = useState<DecisionMode | null>(null);
  const [pending, setPending] = useState(false);
  const [comment, setComment] = useState("");
  return <section className="task-approvals" aria-label="Decizie aprobare linked">
    <p>{approvalProgress(approval)}</p>
    <p>Autoritate: {approval.approvalDivision?.name ?? "Executive"}</p>
    {approval.fulfillmentDivision && <p>Acțiune: {approval.fulfillmentDivision.name}</p>}
    {["SUBMITTED", "IN_REVIEW"].includes(approval.status) && (mode ?
      <DecisionForm key={`${approvalKey(approval)}:${mode}`} approval={approval} token={token} mode={mode} initialComment={comment}
        onSaved={dto => { setComment(""); setMode(null); onSaved(dto); }} onCancel={() => { setComment(""); setMode(null); }} onPendingChange={setPending} /> :
      <><label className="approval-comment-label">Comentariu / Instrucțiuni pentru solicitant (opțional)
        <textarea maxLength={2000} disabled={pending} value={comment} onChange={event => setComment(event.target.value)} />
      </label><div className="approval-buttons">
        <button className="primary compact" disabled={pending} onClick={() => setMode("APPROVE")}>Aprobă</button>
        <button className="danger compact" disabled={pending} onClick={() => setMode("REJECT")}>Respinge</button>
      </div></>)}
  </section>;
}

function CreateForm({
  taskId,
  token,
  onSaved,
  onCancel,
  onPendingChange,
}: {
  taskId: string;
  token: string;
  onSaved(dto: LinkedApprovalDto): void;
  onCancel(): void;
  onPendingChange(pending: boolean): void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [requestedDecision, setRequestedDecision] = useState("");
  const [blocking, setBlocking] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const alive = useRef(true);
  const submission = useRef<{ payload: string; key: string } | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      onPendingChange(false);
    };
  }, [onPendingChange]);
  const valid = title.trim().length >= 3 && description.trim().length >= 3 && requestedDecision.trim().length >= 3;
  async function submit() {
    if (!valid || busy.current) return;
    busy.current = true;
    setPending(true);
    onPendingChange(true);
    setError("");
    const input: CreateLinkedApprovalInput = {
      title: title.trim(),
      description: description.trim(),
      requestedDecision: requestedDecision.trim(),
      approvalAuthorityType: "EXECUTIVE",
      approvalDivisionId: null,
      fulfillmentDivisionId: null,
      blocksCompletion: blocking,
    };
    const payload = JSON.stringify(input);
    if (submission.current?.payload !== payload)
      submission.current = { payload, key: crypto.randomUUID() };
    try {
      const dto = await createTaskApproval(token, taskId, input, submission.current.key);
      if (alive.current) onSaved(dto);
    } catch (caught) {
      if (alive.current) {
        setError(safeError(caught));
        if (caught instanceof ApiError && [403, 404, 409].includes(caught.status)) {
          window.dispatchEvent(new Event("barrels:task-access-revalidate"));
        }
      }
    } finally {
      busy.current = false;
      if (alive.current) {
        setPending(false);
        onPendingChange(false);
      }
    }
  }
  return (
    <form
      className="approval-form"
      aria-label="Solicită aprobare"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={pending}>
        <label>
          Titlu
          <input
            value={title}
            required
            minLength={3}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Descriere
          <textarea
            value={description}
            required
            minLength={3}
            maxLength={5000}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label>
          Ce trebuie aprobat
          <input
            value={requestedDecision}
            required
            minLength={3}
            maxLength={2000}
            onChange={(e) => setRequestedDecision(e.target.value)}
          />
        </label>
        <label className="approval-checkbox">
          <input
            type="checkbox"
            checked={blocking}
            onChange={(e) => setBlocking(e.target.checked)}
          />
          Necesară pentru finalizarea taskului
        </label>
        <div className="approval-buttons">
          <button type="submit" className="primary compact" disabled={!valid || pending}>
            {pending ? "Se trimite…" : "Solicită aprobare"}
          </button>
          <button type="button" className="secondary compact" onClick={onCancel}>
            Anulează
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function DecisionForm({
  approval,
  token,
  mode,
  initialComment = "",
  onSaved,
  onCancel,
  onPendingChange,
}: {
  approval: LinkedApprovalDto;
  token: string;
  mode: DecisionMode;
  initialComment?: string;
  onSaved(dto: LinkedApprovalDto): void;
  onCancel(): void;
  onPendingChange(pending: boolean): void;
}) {
  const executiveFirst = approval.linkedApprovalWorkflow === "EXECUTIVE_FIRST";
  const [followUp, setFollowUp] = useState(false);
  const [division, setDivision] = useState("");
  const [divisions, setDivisions] = useState<TaskAssignmentDivisionOptionDto[]>([]);
  const [divisionError, setDivisionError] = useState("");
  const [divisionLoading, setDivisionLoading] = useState(false);
  const [reason, setReason] = useState("");
  const [decisionComment, setDecisionComment] = useState(initialComment);
  const [assignee, setAssignee] = useState("");
  const [date, setDate] = useState("");
  const [hour, setHour] = useState("");
  const [minute, setMinute] = useState("00");
  const [users, setUsers] = useState<TaskAssignmentAssigneeOptionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      onPendingChange(false);
    };
  }, [onPendingChange]);
  const needsTask = mode === "APPROVE" && (executiveFirst ? followUp : Boolean(approval.fulfillmentDivision));
  const selectedDivision = executiveFirst ? division : approval.fulfillmentDivision?.id;
  useEffect(() => {
    if (!executiveFirst || mode !== "APPROVE" || !followUp) return;
    let current = true;
    setDivisionLoading(true);
    setDivisionError("");
    setDivisions([]);
    void getTaskApprovalDecisionOptions(token, approval.sourceTaskId, approval.id)
      .then(result => { if (current) setDivisions(result.divisions); })
      .catch(caught => { if (current) setDivisionError(safeError(caught)); })
      .finally(() => { if (current) setDivisionLoading(false); });
    return () => { current = false; };
  }, [executiveFirst, mode, followUp, token, approval.sourceTaskId, approval.id, retry]);
  useEffect(() => {
    let current = true;
    setUsers([]);
    setAssignee("");
    setLoadError("");
    setLoading(needsTask && Boolean(selectedDivision));
    if (needsTask && selectedDivision) {
      void (executiveFirst
        ? getTaskApprovalDecisionOptions(token, approval.sourceTaskId, approval.id, selectedDivision).then(result => result.assignees)
        : listAssignmentEligibleAssignees(token, approval.locationId, selectedDivision))
        .then((rows) => {
          if (current) setUsers(rows);
        })
        .catch((caught) => {
          if (current) setLoadError(safeError(caught));
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }
    return () => {
      current = false;
    };
  }, [needsTask, executiveFirst, approval.sourceTaskId, approval.id, approval.locationId, selectedDivision, token, retry]);
  const due = date && hour && minute ? new Date(`${date}T${hour}:${minute}`) : undefined;
  const validDue =
    due && Number.isFinite(due.getTime()) && due.getTime() > Date.now()
      ? due.toISOString()
      : undefined;
  const dueDateInvalid = Boolean(needsTask && date && hour && minute && !validDue);
  const deadlineErrorId = `approval-task-deadline-error-${approval.id}`;
  const valid =
    mode &&
    (mode !== "REJECT" || reason.trim()) &&
    (!needsTask ||
      (!loading && !loadError && (!executiveFirst || (!divisionLoading && !divisionError && divisions.some(d => d.divisionId === division))) && users.some((u) => u.userId === assignee) && validDue));
  async function submit() {
    if (!valid || !mode || busy.current) return;
    if (needsTask && (!validDue || Date.parse(validDue) <= Date.now())) {
      setError("Alege un termen în viitor.");
      return;
    }
    busy.current = true;
    setPending(true);
    onPendingChange(true);
    setError("");
    const input: LinkedApprovalDecisionInput = {
      decision: mode,
      ...(executiveFirst && mode === "APPROVE" ? { fulfillmentDivisionId: followUp ? division : null } : {}),
      ...(reason.trim() ? { decisionReason: reason.trim() } : {}),
      ...(decisionComment.trim() ? { decisionComment: decisionComment.trim() } : {}),
      ...(needsTask ? { fulfillmentAssigneeId: assignee, fulfillmentDueAt: validDue } : {}),
    };
    try {
      const dto = await decideTaskApproval(token, approval.sourceTaskId, approval.id, input);
      if (alive.current) {
        onSaved(dto);
      }
    } catch (caught) {
      if (alive.current) setError(safeError(caught));
    } finally {
      busy.current = false;
      if (alive.current) {
        setPending(false);
        onPendingChange(false);
      }
    }
  }
  return (
    <form
      className="approval-form approval-decision-form"
      aria-label="Decizie aprobare"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={pending}>
        <legend>{mode === "REJECT" ? "Respinge aprobarea" : "Aprobă solicitarea"}</legend>
        {executiveFirst && mode === "APPROVE" && (
          <fieldset className="approval-follow-up">
            <legend>După aprobare</legend>
            <div className="approval-follow-up-options">
              <label className="approval-follow-up-choice">
                <input type="radio" name="approval-follow-up" checked={!followUp}
                  onChange={() => { setFollowUp(false); setDivision(""); setAssignee(""); }} />
                <span>Fără acțiune ulterioară</span>
              </label>
              <label className="approval-follow-up-choice">
                <input type="radio" name="approval-follow-up" checked={followUp}
                  onChange={() => { setFollowUp(true); setDivision(""); setAssignee(""); }} />
                <span>Trimite spre o divizie</span>
              </label>
            </div>
            {followUp && <>
              {divisionLoading && <p role="status">Se încarcă diviziile…</p>}
              {divisionError && <><p role="alert">{divisionError}</p><button type="button" onClick={() => setRetry(v => v + 1)}>Reîncarcă diviziile</button></>}
              <label>Divizie<select required value={division} disabled={divisionLoading || Boolean(divisionError)}
                onChange={e => { setDivision(e.target.value); setAssignee(""); setUsers([]); }}>
                <option value="">Selectează divizia</option>
                {divisions.map(d => <option key={d.divisionId} value={d.divisionId}>{d.name}</option>)}
              </select></label>
            </>}
          </fieldset>
        )}
        {needsTask && (
          <>
            {loading && <p role="status">Se încarcă executanții eligibili…</p>}
            {loadError && (
              <>
                <p role="alert">{loadError}</p>
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => setRetry((v) => v + 1)}
                >
                  Reîncarcă executanții
                </button>
              </>
            )}
            {selectedDivision && !loading && !loadError && users.length === 0 && (
              <p>Nu există executanți eligibili pentru această divizie.</p>
            )}
            <div className="approval-fulfillment-fields">
              <label>
                Executant
                <select
                  value={assignee}
                  disabled={loading || Boolean(loadError) || !selectedDivision}
                  onChange={(e) => setAssignee(e.target.value)}
                  required
                >
                  <option value="">Selectează executantul</option>
                  {users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Data termenului
                <TaskDeadlinePicker
                  aria-describedby={dueDateInvalid ? deadlineErrorId : undefined}
                  disabled={pending}
                  onClear={() => {
                    setDate("");
                    setHour("");
                    setMinute("00");
                  }}
                  onConfirm={({ date: nextDate, hour: nextHour, minute: nextMinute }) => {
                    setDate(nextDate);
                    setHour(nextHour);
                    setMinute(nextMinute);
                  }}
                  status={dueDateInvalid ? "error" : undefined}
                  value={{ date, hour, minute }}
                />
                {dueDateInvalid ? (
                  <small className="error" id={deadlineErrorId} role="alert">
                    Termenul trebuie să fie în viitor.
                  </small>
                ) : null}
              </label>
            </div>
          </>
        )}
        <label>
          Motivul deciziei{mode === "REJECT" ? " (obligatoriu)" : " (opțional)"}
          <textarea
            required={mode === "REJECT"}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label>Comentariu / Instrucțiuni pentru solicitant (opțional)
          <textarea maxLength={2000} value={decisionComment} onChange={event => setDecisionComment(event.target.value)} />
        </label>
        <div className="approval-buttons">
          <button
            type="submit"
            className={mode === "REJECT" ? "danger compact" : "primary compact"}
            disabled={!valid || pending}
          >
            {pending
              ? "Se salvează…"
              : mode === "REJECT"
                ? "Confirmă respingerea"
                : "Confirmă aprobarea"}
          </button>
          <button type="button" className="secondary compact" onClick={onCancel}>
            Anulează
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
