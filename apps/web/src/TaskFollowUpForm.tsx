import type { TaskAssignmentAssigneeOptionDto, TaskFollowUpOptionsDto, TaskFollowUpResultDto } from "@barrels/contracts";
import { Button, Input, Select } from "antd";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { getTaskFollowUpOptions, listAssignmentEligibleAssignees } from "./api";
import { TaskDeadlinePicker, toTaskDeadlineIso, type TaskDeadlineParts } from "./TaskDeadlinePicker";
import { watchTaskAccess } from "./task-access-refresh";
import { ChatIcon } from "./communications/ChatIcon";
import { confirmDiscardDraft } from "./NavigationLeaveGuard";

import {
  detachedFollowUps, detachFollowUp, executeFollowUp, subscribeDetachedFollowUps, type FollowUpOperation,
} from "./follow-up-operations";

interface Props {
  userId: string;
  taskId: string;
  locationId: string;
  expectedTaskUpdatedAt: string;
  token: string;
  pending: boolean;
  begin(): boolean;
  end(): void;
  onCreated(result: TaskFollowUpResultDto): void;
  onUnconfirmed(uncertain: boolean): void;
}

export function TaskFollowUpForm({ userId, taskId, locationId, expectedTaskUpdatedAt, token, pending, begin, end, onCreated, onUnconfirmed }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState<TaskFollowUpOptionsDto>();
  const [optionsError, setOptionsError] = useState("");
  const [reload, setReload] = useState(0);
  const [instruction, setInstruction] = useState("");
  const [divisionId, setDivisionId] = useState<string>();
  const [assigneeId, setAssigneeId] = useState<string>();
  const [eligibility, setEligibility] = useState<{ divisionId: string; users: TaskAssignmentAssigneeOptionDto[] }>();
  const [assigneeError, setAssigneeError] = useState("");
  const [deadline, setDeadline] = useState<TaskDeadlineParts>({ date: "", hour: "", minute: "00" });
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const alive = useRef(true);
  const inFlight = useRef(false);
  const attempt = useRef<{ fingerprint: string; operation: FollowUpOperation } | null>(null);
  const detached = useSyncExternalStore(subscribeDetachedFollowUps, detachedFollowUps).some(operation =>
    operation.taskId === taskId && operation.userId === userId &&
    (operation.feedback?.kind === "pending" || operation.feedback?.kind === "uncertain"));
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (attempt.current) detachFollowUp(attempt.current.operation);
      // Release the shared review lock when a newer Task version replaces this form.
      if (inFlight.current) end();
    };
  }, []);
  useEffect(() => {
    let active = true, sequence = 0;
    const load = () => {
      const version = ++sequence;
      void getTaskFollowUpOptions(token, taskId).then(result => {
        if (active && sequence === version) { setOptions(result); setOptionsError(""); }
      }).catch(() => {
        if (active && sequence === version) { setOptions(undefined); setOptionsError("Opțiunile pentru intervenție nu au putut fi încărcate."); }
      });
    };
    load();
    const stop = watchTaskAccess(load, false);
    return () => { active = false; ++sequence; stop(); };
  }, [token, taskId, expectedTaskUpdatedAt, reload]);
  const selectedDivision = options?.canCreateFollowUp && options.responsibleDivisions.some(d => d.divisionId === divisionId);
  useEffect(() => {
    let active = true;
    setEligibility(undefined); setAssigneeError(""); setAssigneeId(undefined);
    if (selectedDivision && divisionId) void listAssignmentEligibleAssignees(token, locationId, divisionId)
      .then(users => { if (active) setEligibility({ divisionId, users }); })
      .catch(() => { if (active) setAssigneeError("Executanții eligibili nu au putut fi încărcați."); });
    return () => { active = false; };
  }, [token, locationId, divisionId, selectedDivision, reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const users = eligibility && eligibility.divisionId === divisionId ? eligibility.users : [];
  const dueAt = toTaskDeadlineIso(deadline.date, deadline.hour, deadline.minute);
  const deadlineInvalid = Boolean(deadline.date && deadline.hour && deadline.minute && (!dueAt || Date.parse(dueAt) <= now));
  const errorId = `follow-up-deadline-error-${taskId}`;
  const valid = selectedDivision && users.some(u => u.userId === assigneeId) && instruction.trim() && dueAt && !deadlineInvalid;
  const dirty = Boolean(instruction || divisionId || assigneeId || deadline.date || deadline.hour);
  const locked = pending || uncertain;

  function cancel() {
    if (locked || (dirty && !confirmDiscardDraft())) return;
    setInstruction("");
    setDivisionId(undefined);
    setAssigneeId(undefined);
    setDeadline({ date: "", hour: "", minute: "00" });
    setError("");
    attempt.current = null;
    setExpanded(false);
    toggle.current?.focus();
  }

  async function submit() {
    if (!uncertain) {
      const freshDueAt = toTaskDeadlineIso(deadline.date, deadline.hour, deadline.minute);
      if (!valid || !divisionId || !assigneeId || !freshDueAt || Date.parse(freshDueAt) <= Date.now()) return;
      const command = { instruction: instruction.trim(), responsibleDivisionId: divisionId, assigneeId,
        dueAt: freshDueAt, expectedTaskUpdatedAt };
      const fingerprint = JSON.stringify(command);
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = {
        fingerprint, operation: { userId, taskId, input: { ...command, idempotencyKey: crypto.randomUUID() } },
      };
    }
    const operation = attempt.current?.operation;
    if (!operation || detached || !begin()) return;
    inFlight.current = true;
    setError("");
    try {
      const feedback = await executeFollowUp(operation, token);
      if (!alive.current) return;
      if (feedback.kind === "created") onCreated(feedback.result);
      if ("message" in feedback) {
        setUncertain(feedback.kind === "uncertain");
        onUnconfirmed(feedback.kind === "uncertain");
        setError(feedback.message);
      }
    } finally {
      inFlight.current = false;
      if (alive.current) end();
    }
  }

  if (detached) return null;
  if (!options?.canCreateFollowUp && (uncertain || inFlight.current)) return (
    <div data-navigation-uncertain={uncertain}>
      <p role={uncertain ? "alert" : "status"}>{error || "Se verifică rezultatul intervenției suplimentare."}</p>
      {uncertain && <Button disabled={pending} onClick={() => void submit()}>Reîncearcă aceeași intervenție</Button>}
    </div>
  );
  if (!options?.canCreateFollowUp) return optionsError ? <div role="alert">
    <p className="error">{optionsError}</p>
    <Button disabled={pending} onClick={() => setReload(value => value + 1)}>Reîncarcă opțiunile intervenției</Button>
  </div> : null;
  return <div className="follow-up-disclosure" data-pwa-draft={dirty || locked}
    data-navigation-draft={dirty} data-navigation-pending={pending} data-navigation-uncertain={uncertain}>
    <button aria-controls={panelId} aria-expanded={expanded} className="secondary compact follow-up-toggle"
      disabled={locked} onClick={() => setExpanded(open => !open)} ref={toggle} type="button">
      <ChatIcon name="tasks" />
      <span>Intervenție suplimentară</span>
      <ChatIcon name="chevron" />
    </button>
    <div id={panelId} hidden={!expanded}>
      {expanded && <section className="task-action-section follow-up-panel" aria-label="Intervenție suplimentară">
        <p>Lucrarea actuală va fi acceptată, iar pentru intervenția următoare se va crea un task nou.</p>
        <label>Instrucțiune pentru noul task
          <Input.TextArea aria-label="Instrucțiune pentru noul task" disabled={locked} maxLength={5000} rows={3}
            value={instruction} onChange={event => setInstruction(event.target.value)} />
          {!instruction.trim() && <small className="helper">Completează instrucțiunea pentru intervenția următoare.</small>}
        </label>
        <label>Divizia responsabilă
          <Select aria-label="Divizia responsabilă pentru intervenție" disabled={locked} value={selectedDivision ? divisionId : undefined}
            placeholder="Selectează divizia responsabilă" onChange={setDivisionId}
            options={options.responsibleDivisions.map(d => ({ value: d.divisionId, label: d.name }))} />
        </label>
        <label>Executant eligibil
          <Select aria-label="Executant pentru intervenție" disabled={locked || !selectedDivision || !eligibility}
            value={assigneeId} placeholder="Selectează executantul eligibil" onChange={setAssigneeId}
            options={users.map(u => ({ value: u.userId, label: u.displayName }))} />
        </label>
        {selectedDivision && !eligibility && !assigneeError && <p className="helper">Se încarcă executanții eligibili…</p>}
        {eligibility && !users.length && <p className="helper">Nu există executanți eligibili în divizia selectată.</p>}
        {assigneeError && <div role="alert"><p className="error">{assigneeError}</p><Button disabled={locked} onClick={() => setReload(value => value + 1)}>Reîncarcă executanții</Button></div>}
        <label>Data termenului
          <TaskDeadlinePicker disabled={locked} value={deadline} onConfirm={setDeadline}
            onClear={() => setDeadline({ date: "", hour: "", minute: "00" })}
            status={deadlineInvalid ? "error" : undefined} aria-describedby={deadlineInvalid ? errorId : undefined} />
          {deadlineInvalid && <small className="error" id={errorId} role="alert">Termenul trebuie să fie în viitor.</small>}
        </label>
        <div className="action-row">
          <Button type="primary" loading={pending} disabled={pending || (!uncertain && !valid)} onClick={() => void submit()}>
            {uncertain ? "Reîncearcă aceeași intervenție" : "Acceptă și creează task follow-up"}
          </Button>
          <Button disabled={locked} onClick={cancel}>Renunță</Button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>}
    </div>
  </div>;
}
