import { Button, Input } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskJustificationContextDto } from "@barrels/contracts";
import { ApiError, createTaskJustification, listTaskJustifications, respondTaskJustification } from "./api";
import { watchTaskAccess } from "./task-access-refresh";
import { TaskJustificationReview } from "./TaskJustificationReview";

export function TaskJustificationPanel({ taskId, token }: { taskId: string; token: string }): React.JSX.Element | null {
  const [context, setContext] = useState<TaskJustificationContextDto | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const writing = useRef(false);
  const cycle = useRef<string | null | undefined>(undefined);

  const load = useCallback(async () => {
    const current = ++generation.current;
    try {
      const value = await listTaskJustifications(token, taskId);
      if (current === generation.current) {
        if (cycle.current !== undefined && cycle.current !== value.assignmentCycleId) setDraft("");
        cycle.current = value.assignmentCycleId;
        setContext(value);
        setLoadError(false);
      }
    } catch (failure) {
      if (current === generation.current) {
        if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
          setContext(null); setDraft(""); setLoadError(false);
        } else setLoadError(true);
      }
    }
  }, [taskId, token]);

  useEffect(() => {
    setContext(null); setDraft(""); setError(""); setLoadError(false);
    cycle.current = undefined;
    void load();
    const stop = watchTaskAccess(() => { if (!writing.current) void load(); });
    return () => { ++generation.current; stop(); };
  }, [load]);

  async function submit(requestId?: string) {
    if (!context || writing.current) return;
    writing.current = true; setBusy(true); setError("");
    const current = ++generation.current;
    try {
      const value = requestId
        ? await respondTaskJustification(token, taskId, requestId, draft.trim())
        : await createTaskJustification(token, taskId, context.assignmentCycleId);
      if (current === generation.current) { cycle.current = value.assignmentCycleId; setContext(value); setDraft(""); }
    } catch (failure) {
      if (current !== generation.current) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        setContext(null); setDraft("");
      } else {
        setError(failure instanceof ApiError && [400, 409].includes(failure.status)
          ? "Solicitarea nu a fost acceptată. Verifică starea actuală și motivul înainte de a continua."
          : "Rezultatul nu este confirmat. Dacă solicitarea este încă în așteptare, poți retrimite același motiv.");
        await load();
      }
    } finally { writing.current = false; setBusy(false); }
  }

  if (!context) return loadError ? <section aria-label="Justificarea nepreluării">
    <p role="alert">Justificările nu pot fi încărcate.</p>
    <Button onClick={() => void load()}>Reîncearcă încărcarea</Button>
  </section> : null;
  if (!context.canCreate && !context.requests.length) return null;
  return <section aria-label="Justificarea nepreluării">
    <h4>Justificarea nepreluării</h4>
    {context.canCreate ? <Button disabled={busy} onClick={() => void submit()}>Solicită justificare</Button> : null}
    {context.requests.map(request => <div key={request.id}>
      <p>{request.assignmentCycleId === context.assignmentCycleId ? "Atribuirea curentă" : "Atribuire anterioară"} · {new Date(request.createdAt).toLocaleString("ro-RO")}</p>
      <p>{request.state === "PENDING" ? "Justificare solicitată" : request.state === "COMPLETED" ? "Justificare transmisă" : "Solicitare invalidată"}</p>
      {request.reason ? (
        <div className="task-authored-note">
          {request.respondedByName ? <strong>{request.respondedByName}</strong> : null}
          {request.completedAt ? <time dateTime={request.completedAt}>{new Date(request.completedAt).toLocaleString("ro-RO")}</time> : null}
          <p className="task-authored-text">{request.reason}</p>
        </div>
      ) : null}
      {request.canRespond ? <>
        <label>Motivul nepreluării
          <Input.TextArea value={draft} maxLength={2000} disabled={busy} onChange={event => setDraft(event.target.value)} />
        </label>
        <Button disabled={busy || !draft.trim()} onClick={() => void submit(request.id)}>Trimite justificarea</Button>
      </> : null}
      <TaskJustificationReview key={`${request.id}:${token}`} taskId={taskId} token={token} request={request} onUpdated={setContext}
        onAccessDenied={() => { setContext(null); setDraft(""); }} />
    </div>)}
    {error || loadError ? <p role="alert">{error || "Justificările nu pot fi reîncărcate momentan."}</p> : null}
  </section>;
}
