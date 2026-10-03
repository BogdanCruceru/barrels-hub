import type { AuthPrincipal, ManagerNotificationDto, TaskDto } from "@barrels/contracts";
import { useRef, useState } from "react";
import { verifyTaskResolution } from "./api";

export function canReviewTaskResolution(principal: AuthPrincipal, locationId: string): boolean {
  return principal.locationIds.includes(locationId) && principal.roles.some(role =>
    role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER" || role === "LOCATION_MANAGER" || role === "DEPARTMENT_MANAGER");
}

interface ResolvedTaskReviewProps {
  notification: Pick<ManagerNotificationDto, "id" | "taskId" | "assigneeId" | "taskStatus" | "taskUpdatedAt">;
  onDecision?(taskId: string, decision: "CLOSED" | "REOPENED"): void;
  onUpdated?(task: TaskDto): void;
  principal: AuthPrincipal;
  token: string;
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

export function ResolvedTaskReview({
  notification,
  onDecision,
  onUpdated,
  principal,
  token,
}: ResolvedTaskReviewProps): React.JSX.Element {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const policy = resolutionVerificationPolicy(notification, principal);
  const correctionAttempt = useRef<{ notificationId: string; reason: string; key: string; expectedTaskUpdatedAt?: string } | null>(null);
  const decisionPending = useRef(false);

  async function decide(action: "CONFIRM_CLOSE" | "REOPEN"): Promise<void> {
    if (decisionPending.current) return;
    decisionPending.current = true;
    setError("");
    setPending(true);
    try {
      const instruction = reason.trim();
      if (action === "REOPEN" && (correctionAttempt.current?.reason !== instruction || correctionAttempt.current.notificationId !== notification.id)) {
        correctionAttempt.current = { notificationId: notification.id, reason: instruction, key: crypto.randomUUID(), expectedTaskUpdatedAt: notification.taskUpdatedAt };
      }
      const updated = await verifyTaskResolution(token, notification.taskId, {
        action,
        reason: instruction || undefined,
        ...(action === "REOPEN" && correctionAttempt.current?.expectedTaskUpdatedAt ? {
          expectedTaskUpdatedAt: correctionAttempt.current.expectedTaskUpdatedAt,
          idempotencyKey: correctionAttempt.current!.key,
        } : {}),
      });
      onUpdated?.(updated);
      if (updated.managerDecision) onDecision?.(updated.id, updated.managerDecision);
      window.dispatchEvent(new Event("barrels:notifications-changed"));
      window.dispatchEvent(new Event("barrels:tasks-changed"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decizia nu a putut fi salvată.");
    } finally {
      decisionPending.current = false;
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
            Instrucțiune de corectare
            <textarea
              onChange={(event) => setReason(event.target.value)}
              placeholder="Descrie corectarea necesară"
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
            Trimite pentru corectare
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
