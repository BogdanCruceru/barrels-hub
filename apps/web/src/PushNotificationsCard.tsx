import { useEffect, useRef, useState } from "react";
import {
  activatePushNotifications,
  loadPushNotificationState,
  pushActivationMessage,
  type PushNotificationState,
} from "./push-notifications";

// Allowlisted diagnostics only: browser messages/stacks can contain endpoint URLs.
function reportPushError(event: string, reason: unknown): void {
  const allowed = ["NotAllowedError", "InvalidStateError", "NotSupportedError", "AbortError", "NetworkError", "TypeError"];
  const category = reason instanceof Error && allowed.includes(reason.name) ? reason.name : "unclassified";
  console.warn(event, { category });
}

export const pushNotificationCopy = {
  activate: "Activează notificările",
} as const;

interface PushNotificationEnrollmentViewProps {
  error: string;
  onActivate(): void;
  pending: boolean;
  state: PushNotificationState | "loading";
}

export function PushNotificationEnrollmentView({
  error,
  onActivate,
  pending,
  state,
}: PushNotificationEnrollmentViewProps): React.JSX.Element | null {
  if (state !== "available" && !error) return null;

  return (
    <section className="push-notifications-card" aria-live="polite">
      {state === "available" ? <button className="primary" disabled={pending} onClick={onActivate} type="button">
        {pushNotificationCopy.activate}
      </button> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}

export function PushNotificationsCard({ token }: { token: string }): React.JSX.Element | null {
  const [state, setState] = useState<PushNotificationState | "loading">("loading");
  const [pending, setPending] = useState(false);
  const registering = useRef<Promise<PushNotificationState> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setState("loading");
    setError("");
    async function checkState() {
      // A 401 retry may rotate the token before the subscription POST commits.
      // Let the activation handler own its errors, then read the current session.
      if (registering.current) await registering.current.catch(() => undefined);
      if (!active) return;
      try {
        const nextState = await loadPushNotificationState(token);
        if (!active) return;
        setState(nextState);
        if (nextState === "active") setError("");
      } catch (reason) {
        if (!active) return;
        reportPushError("push_state_check_failed", reason);
        setError("Notificările nu pot fi verificate. Reîncarcă pagina după reconectare.");
        setState("disabled");
      }
    }
    void checkState();
    return () => {
      active = false;
    };
  }, [token]);

  async function activate(): Promise<void> {
    if (registering.current) return;
    setPending(true);
    setError("");
    try {
      registering.current = activatePushNotifications(token);
      setState(await registering.current);
    } catch (reason) {
      reportPushError("push_activation_failed", reason);
      setError(pushActivationMessage(reason));
    } finally {
      registering.current = null;
      setPending(false);
    }
  }

  return (
    <PushNotificationEnrollmentView
      error={error}
      onActivate={() => void activate()}
      pending={pending}
      state={state}
    />
  );
}
