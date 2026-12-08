import { Button, Modal, Radio } from "antd";
import type { AuthPrincipal, ManagerNotificationDto, TaskConversationDto, TaskConversationMessageDto, TaskDto, TaskFollowUpResultDto, TaskVerificationInput } from "@barrels/contracts";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, getTaskConversation, listTasks, verifyTaskResolution } from "./api";
import { TaskFollowUpForm } from "./TaskFollowUpForm";

export function canReviewTaskResolution(principal: AuthPrincipal, locationId: string): boolean {
  return principal.locationIds.includes(locationId) && principal.roles.some(role =>
    role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER" || role === "LOCATION_MANAGER" || role === "DEPARTMENT_MANAGER");
}

type ReviewNotification = Pick<ManagerNotificationDto, "id" | "taskId" | "assigneeId" | "taskStatus" | "taskUpdatedAt">;

interface ResolvedTaskReviewProps {
  notification: ReviewNotification;
  onDecision?(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  onUpdated?(task: TaskDto): void;
  onOpenConversation?(): void;
  onRequestCorrection?(): void;
  correctionChecking?: boolean;
  navigationBusy?: boolean;
  showConversationShortcut?: boolean;
  principal: AuthPrincipal;
  token: string;
  locationId?: string;
  onFollowUpCreated?(result: TaskFollowUpResultDto): void;
}

export interface ResolutionVerificationPolicy {
  canConfirmClose: boolean;
  canReopen: boolean;
  selfVerificationBlocked: boolean;
}

export function resolutionVerificationPolicy(
  notification: Pick<ManagerNotificationDto, "assigneeId" | "taskStatus">,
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

export function ResolvedTaskReview(props: ResolvedTaskReviewProps): React.JSX.Element {
  return <Review key={`${props.notification.taskId}:${props.notification.id}:${props.notification.assigneeId}:${props.token}:${props.principal.userId}:${props.principal.roles.join()}:${props.principal.locationIds.join()}`} {...props} />;
}

function Review({
  notification,
  onDecision,
  onUpdated,
  onOpenConversation,
  onRequestCorrection,
  correctionChecking = false,
  navigationBusy = false,
  showConversationShortcut = true,
  principal,
  token,
  locationId,
  onFollowUpCreated,
}: ResolvedTaskReviewProps): React.JSX.Element {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const policy = resolutionVerificationPolicy(notification, principal);
  const correctionAttempt = useRef<CorrectionAttempt | null>(null);
  const decisionPending = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [created, setCreated] = useState<TaskFollowUpResultDto>();
  const [unconfirmedVersion, setUnconfirmedVersion] = useState<string>();
  function begin(): boolean {
    if (decisionPending.current || created) return false;
    decisionPending.current = true; setPending(true); return true;
  }
  function end(): void { decisionPending.current = false; setPending(false); }
  function recordFollowUp(result: TaskFollowUpResultDto): void {
    setCreated(result);
    onFollowUpCreated?.(result);
    window.dispatchEvent(new Event("barrels:notifications-changed"));
    window.dispatchEvent(new Event("barrels:tasks-changed"));
  }

  async function decide(input: TaskVerificationInput): Promise<boolean> {
    if (!begin()) return false;
    try {
      const updated = await verifyTaskResolution(token, notification.taskId, input);
      if (active.current) {
        onUpdated?.(updated);
        if (updated.managerDecision) onDecision?.(updated.id, updated.managerDecision);
      }
      window.dispatchEvent(new Event("barrels:notifications-changed"));
      window.dispatchEvent(new Event("barrels:tasks-changed"));
      return true;
    } finally {
      end();
    }
  }

  async function confirmClose(): Promise<void> {
    setError("");
    try {
      await decide({ action: "CONFIRM_CLOSE", reason: undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    }
  }

  const otherActionsDisabled = pending || correctionOpen || Boolean(created) ||
    Boolean(unconfirmedVersion && unconfirmedVersion === notification.taskUpdatedAt);
  return (
    <div className="verification-panel">
      {policy.canConfirmClose || policy.canReopen ? (
        <div className="action-row resolution-correction-actions">
          {policy.canConfirmClose ? <button
            className="primary compact"
            disabled={otherActionsDisabled}
            onClick={() => void confirmClose()}
            type="button"
          >
            Confirmă și închide
          </button> : null}
          {policy.canReopen ? <button
            className="secondary compact"
            disabled={otherActionsDisabled || correctionChecking || navigationBusy}
            onClick={() => {
              if (decisionPending.current) return;
              if (onRequestCorrection) onRequestCorrection();
              else setCorrectionOpen(true);
            }}
            type="button"
          >
            Solicită corectare
          </button> : null}
        </div>
      ) : null}
      {policy.canReopen && showConversationShortcut && onOpenConversation ? (
        <button className="secondary compact" disabled={otherActionsDisabled || navigationBusy} onClick={onOpenConversation} type="button">
          Deschide conversația
        </button>
      ) : null}
      {policy.canReopen && correctionOpen ? <CorrectionDialog
        attemptRef={correctionAttempt}
        notification={notification}
        onClose={() => setCorrectionOpen(false)}
        onOpenConversation={onOpenConversation}
        onSubmit={decide}
        principal={principal}
        token={token}
      /> : null}
      {policy.selfVerificationBlocked ? (
        <p className="muted">Responsabilul nu își poate verifica propria rezolvare.</p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {!created && locationId && notification.taskUpdatedAt && notification.taskStatus === "RESOLVED" ? <TaskFollowUpForm
        key={`${notification.taskId}:${notification.taskUpdatedAt}`} userId={principal.userId} taskId={notification.taskId} locationId={locationId}
        token={token} expectedTaskUpdatedAt={notification.taskUpdatedAt} pending={pending || correctionOpen}
        begin={begin} end={end} onCreated={recordFollowUp}
        onUnconfirmed={uncertain => setUnconfirmedVersion(uncertain ? notification.taskUpdatedAt : undefined)} /> : null}
      {created ? <p role="status">Lucrarea a fost acceptată. Taskul nou {created.task.code} a fost creat.</p> : null}
    </div>
  );
}

interface CorrectionAttempt {
  notificationId: string;
  message: TaskConversationMessageDto;
  expectedTaskUpdatedAt: string;
  key: string;
}

interface CorrectionChoices {
  resolvedAt: number;
  expectedTaskUpdatedAt: string;
  messages: TaskConversationMessageDto[];
  nextBefore: string | null;
}

function sameVersion(left: string | undefined, right: string | undefined): boolean {
  return !!left && !!right && Number.isFinite(Date.parse(left)) && Date.parse(left) === Date.parse(right);
}

function correctionPage(page: TaskConversationDto, author: string, resolvedAt: number) {
  const inCurrentResolution = (message: TaskConversationMessageDto) => Date.parse(message.sentAt) > resolvedAt;
  return {
    messages: page.messages.filter(message => (
      message.authorId === author && inCurrentResolution(message) &&
      message.text.trim().length > 0 && message.text.trim().length <= 2000 && !message.text.includes("\u0000")
    )).reverse(),
    // Pages are ordered by server creation time; do not browse past the resolution boundary.
    nextBefore: page.messages.length && page.messages.every(inCurrentResolution) ? page.nextBefore : null,
  };
}

const staleResolution = "Rezolvarea afișată nu mai este curentă. Reîncarcă Taskul înainte de corectare.";
const unavailableConversation = "Conversația nu este disponibilă sau nu mai ai acces la ea. Corectarea nu poate fi solicitată prin acest flux.";

function accessDenied(caught: unknown): boolean {
  return caught instanceof ApiError && [401, 403, 404].includes(caught.status);
}

/** The official reason comes only from an explicitly selected, persisted message. */
function CorrectionDialog({ attemptRef, notification, onClose, onOpenConversation, onSubmit, principal, token }: {
  attemptRef: RefObject<CorrectionAttempt | null>;
  notification: ReviewNotification;
  onClose(): void;
  onOpenConversation?(): void;
  onSubmit(input: TaskVerificationInput): Promise<boolean>;
  principal: AuthPrincipal;
  token: string;
}): React.JSX.Element {
  const snapshot = useRef(notification).current;
  const reviewer = useRef(principal).current;
  const latest = useRef(notification);
  latest.current = notification;
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const [choices, setChoices] = useState<CorrectionChoices | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [pinned, setPinned] = useState<CorrectionAttempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function currentSnapshot(): boolean {
    const current = latest.current;
    return current.id === snapshot.id && current.taskId === snapshot.taskId && current.assigneeId === snapshot.assigneeId &&
      current.taskStatus === "RESOLVED" && sameVersion(current.taskUpdatedAt, snapshot.taskUpdatedAt);
  }

  function clearVisible(message: string): void {
    setChoices(null);
    setSelectedId("");
    setPinned(null);
    setError(message);
  }

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    const live = () => !request.signal.aborted;
    void (async () => {
      try {
        const previous = attemptRef.current;
        if (previous?.notificationId === snapshot.id) {
          // Reconcile an uncertain result using the original reason, version and key.
          await getTaskConversation(token, snapshot.taskId, false, undefined, request.signal);
          if (live()) {
            setPinned(previous);
            setError("Redeschiderea nu este confirmată. Poți reîncerca aceeași corectare.");
          }
          return;
        }
        const task = (await listTasks(token, { cache: "no-store", signal: request.signal }))
          .find(candidate => candidate.id === snapshot.taskId);
        if (!live()) return;
        if (!task || !canReviewTaskResolution(reviewer, task.locationId) || task.assigneeId === reviewer.userId) {
          clearVisible("Taskul nu mai este disponibil sau nu ai permisiunea necesară pentru verificare.");
          return;
        }
        const resolvedAt = Date.parse(task.resolvedAt ?? "");
        if (
          task.status !== "RESOLVED" || task.managerDecision || task.assigneeId !== snapshot.assigneeId ||
          !sameVersion(task.updatedAt, snapshot.taskUpdatedAt) || !Number.isFinite(resolvedAt) ||
          resolvedAt > Date.parse(task.updatedAt) || !currentSnapshot()
        ) {
          clearVisible(staleResolution);
          return;
        }
        const page = await getTaskConversation(token, task.id, true, undefined, request.signal);
        if (!live()) return;
        if (!currentSnapshot()) { clearVisible(staleResolution); return; }
        setChoices({ expectedTaskUpdatedAt: task.updatedAt, resolvedAt, ...correctionPage(page, reviewer.userId, resolvedAt) });
      } catch (caught) {
        if (live()) clearVisible(accessDenied(caught) ? unavailableConversation : "Mesajele nu au putut fi încărcate. Închide și încearcă din nou.");
      } finally {
        if (live()) setLoading(false);
      }
    })();
    return () => request.abort();
  }, [attemptRef, reviewer, snapshot, token]);

  async function loadMore(): Promise<void> {
    const request = controller.current;
    if (!request || request.signal.aborted || !choices?.nextBefore || busy.current || !currentSnapshot()) return;
    busy.current = true;
    setLoadingMore(true);
    setError("");
    try {
      const page = await getTaskConversation(token, snapshot.taskId, true, choices.nextBefore, request.signal);
      if (request.signal.aborted) return;
      if (!currentSnapshot()) { clearVisible(staleResolution); return; }
      const more = correctionPage(page, reviewer.userId, choices.resolvedAt);
      setChoices({
        ...choices,
        messages: [...choices.messages, ...more.messages.filter(message => !choices.messages.some(existing => existing.id === message.id))],
        nextBefore: more.nextBefore === choices.nextBefore ? null : more.nextBefore,
      });
    } catch (caught) {
      if (!request.signal.aborted) {
        if (accessDenied(caught)) clearVisible(unavailableConversation);
        else setError("Mesajele mai vechi nu au putut fi încărcate.");
      }
    } finally {
      busy.current = false;
      if (!request.signal.aborted) setLoadingMore(false);
    }
  }

  const selected = pinned?.message ?? choices?.messages.find(message => message.id === selectedId);
  const stale = !pinned && Boolean(choices) && !currentSnapshot();

  async function confirm(): Promise<void> {
    const request = controller.current;
    if (!request || request.signal.aborted || busy.current || loading || !selected ||
      (!pinned && (!choices || !currentSnapshot()))) return;
    busy.current = true;
    setSubmitting(true);
    setError("");
    let sent = false;
    try {
      // Conversation access may have been revoked while the dialog was open.
      await getTaskConversation(token, snapshot.taskId, false, undefined, request.signal);
      if (request.signal.aborted) return;
      if (!pinned && !currentSnapshot()) { clearVisible(staleResolution); return; }
      const attempt = pinned ?? {
        notificationId: snapshot.id,
        message: selected,
        expectedTaskUpdatedAt: choices!.expectedTaskUpdatedAt,
        key: crypto.randomUUID(),
      };
      attemptRef.current = attempt;
      setPinned(attempt);
      sent = true;
      if (!await onSubmit({
        action: "REOPEN",
        reason: attempt.message.text.trim(),
        expectedTaskUpdatedAt: attempt.expectedTaskUpdatedAt,
        idempotencyKey: attempt.key,
      })) {
        if (!pinned) {
          attemptRef.current = null;
          setPinned(null);
        }
        setError("O altă decizie este în curs. Verifică rezultatul înainte de a reîncerca.");
        return;
      }
      attemptRef.current = null;
      if (!request.signal.aborted) onClose();
    } catch (caught) {
      if (request.signal.aborted) return;
      if (accessDenied(caught)) {
        if (sent) attemptRef.current = null;
        clearVisible(unavailableConversation);
      } else if (sent && caught instanceof ApiError && [400, 409, 422].includes(caught.status)) {
        attemptRef.current = null;
        clearVisible(caught.status === 409 ? staleResolution : "Corectarea nu a fost acceptată. Reîncarcă Taskul înainte de a încerca din nou.");
        window.dispatchEvent(new Event("barrels:tasks-changed"));
        window.dispatchEvent(new Event("barrels:notifications-changed"));
      } else {
        setError(sent ? "Redeschiderea nu este confirmată. Poți reîncerca aceeași corectare." :
          "Conversația nu a putut fi reverificată. Încearcă din nou.");
      }
    } finally {
      busy.current = false;
      if (!request.signal.aborted) setSubmitting(false);
    }
  }

  return (
    <Modal
      centered
      className="task-correction-modal"
      open
      title="Solicită corectare"
      width={600}
      okText={submitting ? "Se salvează…" : pinned ? "Reîncearcă aceeași corectare" : "Confirmă redeschiderea"}
      cancelText="Anulează"
      confirmLoading={submitting}
      okButtonProps={{ disabled: loading || loadingMore || stale || !selected }}
      cancelButtonProps={{ disabled: submitting }}
      closable={!submitting}
      keyboard={!submitting}
      mask={{ closable: false }}
      onCancel={() => { if (!submitting) onClose(); }}
      onOk={() => void confirm()}
    >
      <div className="task-correction-content">
        {loading ? <p role="status">Se verifică rezolvarea și mesajele…</p> : null}
        {error || stale ? <p role="alert" className="error">{stale ? staleResolution : error}</p> : null}
        {!pinned && choices && !stale ? (
          <>
            <p>Alege mesajul trimis de tine după rezolvarea curentă.</p>
            {choices.messages.length ? <Radio.Group
              aria-label="Mesaj pentru corectare"
              className="task-correction-options"
              value={selectedId}
              onChange={event => setSelectedId(event.target.value)}
              disabled={loadingMore || submitting}
            >
              {choices.messages.map(message => <Radio key={message.id} value={message.id} className="task-correction-option">
                <time dateTime={message.sentAt}>{new Date(message.sentAt).toLocaleString("ro-RO")}</time>
                <span className="task-authored-text">{message.text.trim()}</span>
              </Radio>)}
            </Radio.Group> : <p role="status">
              Nu există o instrucțiune eligibilă în mesajele încărcate. Trimite mai întâi în conversație indicația de corectare pentru această rezolvare.
            </p>}
            {choices.nextBefore ? <Button loading={loadingMore} disabled={submitting} onClick={() => void loadMore()}>Mesaje mai vechi</Button> : null}
            {onOpenConversation ? <Button disabled={submitting || loadingMore} onClick={() => {
              onClose();
              onOpenConversation();
            }}>Deschide conversația</Button> : null}
          </>
        ) : null}
        {selected && !stale ? (
          <div className="task-correction-reason">
            <strong>Motivul oficial al redeschiderii</strong>
            <p className="task-authored-text">{selected.text.trim()}</p>
            <p>Confirmarea redeschide același Task și transmite informările existente executantului.</p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
