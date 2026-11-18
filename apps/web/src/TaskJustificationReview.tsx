import { Button, Input } from "antd";
import { useEffect, useRef, useState } from "react";
import type { ReviewTaskJustificationInput, TaskJustificationContextDto, TaskJustificationDto } from "@barrels/contracts";
import { ApiError, listTaskJustifications, submitTaskJustificationReview } from "./api";

const labels = { ANALYZED: "Analizată", CLARIFICATION_REQUESTED: "Clarificări solicitate", CLARIFICATION_RESPONDED: "Răspuns suplimentar" };
const buttonStyle: React.CSSProperties = { maxWidth: "100%", height: "auto", whiteSpace: "normal" };

export function TaskJustificationReview({ taskId, token, request, onUpdated, onAccessDenied }: {
  taskId: string; token: string; request: TaskJustificationDto; onUpdated: (value: TaskJustificationContextDto) => void;
  onAccessDenied: () => void;
}): React.JSX.Element | null {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<ReviewTaskJustificationInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const writing = useRef(false), generation = useRef(0);
  const head = request.reviewHeadId ?? null;
  const previousHead = useRef(head);
  useEffect(() => () => { ++generation.current; }, [taskId, token, request.id]);
  useEffect(() => {
    if (previousHead.current !== head) { previousHead.current=head; if (!pending) setDraft(""); }
  }, [head, pending]);
  useEffect(() => {
    if (pending && request.reviewEvents?.some(event => event.id === pending.operationId)) { setPending(null); setDraft(""); setError(""); }
  }, [head, pending, request.reviewEvents]);

  async function send(kind: ReviewTaskJustificationInput["kind"], retry?: ReviewTaskJustificationInput) {
    if (writing.current || (pending && !retry)) return;
    const input: ReviewTaskJustificationInput = retry ?? (kind === "ANALYZED"
      ? { operationId: crypto.randomUUID(), predecessorId: head, kind }
      : { operationId: crypto.randomUUID(), predecessorId: head, kind, message: draft.trim() });
    writing.current = true; setBusy(true); setPending(input); setError("");
    const current = ++generation.current;
    try {
      const result = await submitTaskJustificationReview(token, taskId, request.id, input);
      if (current === generation.current) { setPending(null); setDraft(""); onUpdated(result); }
    } catch (failure) {
      if (current !== generation.current) return;
      const rejected = failure instanceof ApiError && [400, 401, 403, 404, 409].includes(failure.status);
      if (rejected) { setPending(null); setDraft(""); }
      if (failure instanceof ApiError && [401,403,404].includes(failure.status)) { onAccessDenied(); return; }
      setError(rejected ? "Operația nu a fost acceptată. Reverifică starea și accesul." : "Rezultat neconfirmat. Reîncearcă aceeași operație; nu trimite o acțiune nouă.");
      try {
        const result = await listTaskJustifications(token, taskId);
        if (current === generation.current) {
          const confirmed = result.requests.find(row => row.id === request.id)?.reviewEvents?.some(event => event.id === input.operationId);
          if (confirmed) { setPending(null); setDraft(""); setError(""); }
          onUpdated(result);
        }
      } catch (readFailure) {
        if (current === generation.current && readFailure instanceof ApiError && [401,403,404].includes(readFailure.status)) onAccessDenied();
      }
    } finally { writing.current = false; if (current === generation.current) setBusy(false); }
  }

  const events = request.reviewEvents ?? [];
  if (!events.length && !request.canReview && !request.canClarify && !request.canRespondToClarification && !pending) return null;
  return <section aria-label="Analiza justificării" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
    <p>Analiza nu reprezintă acceptare sau respingere.</p>
    <h5>Istoric analiză și clarificări</h5>
    <ol>{events.map(event => <li key={event.id}>
      <strong>{labels[event.kind]}</strong>
      <p className="task-conversation-meta"><strong>{event.actorName}</strong> · {new Date(event.createdAt).toLocaleString("ro-RO")}</p>
      {event.message ? <p className="task-authored-text">{event.message}</p> : null}
    </li>)}</ol>
    {request.canReview ? <Button style={buttonStyle} disabled={busy || !!pending} onClick={() => void send("ANALYZED")}>Marchează analizată</Button> : null}
    {request.canClarify || request.canRespondToClarification ? <>
      <label>{request.canRespondToClarification ? "Răspuns suplimentar" : "Mesaj pentru clarificare"}
        <Input.TextArea value={draft} disabled={busy || !!pending} maxLength={2000} onChange={event => setDraft(event.target.value)} />
      </label>
      <Button style={buttonStyle} disabled={busy || !!pending || !draft.trim()} onClick={() => void send(request.canRespondToClarification ? "CLARIFICATION_RESPONDED" : "CLARIFICATION_REQUESTED")}>
        {request.canRespondToClarification ? "Trimite răspunsul suplimentar" : "Solicită clarificări"}
      </Button>
    </> : null}
    {pending && !busy ? <Button style={buttonStyle} onClick={() => void send(pending.kind, pending)}>Reîncearcă operația neconfirmată</Button> : null}
    {error ? <p role="alert">{error}</p> : null}
  </section>;
}
