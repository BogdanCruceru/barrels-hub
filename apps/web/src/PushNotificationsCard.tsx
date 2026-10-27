import { useEffect, useState } from "react";
import {
  activatePushNotifications,
  loadPushNotificationState,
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
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setState("loading");
    setError("");
    void loadPushNotificationState(token).then(
      (nextState) => {
        if (active) setState(nextState);
      },
      (reason: unknown) => {
        if (!active) return;
        reportPushError("push_state_check_failed", reason);
        setError("Notificările nu pot fi verificate. Reîncarcă pagina după reconectare.");
        setState("disabled");
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

  async function activate(): Promise<void> {
    setPending(true);
    setError("");
    try {
      setState(await activatePushNotifications(token));
    } catch (reason) {
      reportPushError("push_activation_failed", reason);
      setError("Activarea notificărilor nu este confirmată. Verifică permisiunea din browser și conexiunea, apoi reîncearcă.");
    } finally {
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
