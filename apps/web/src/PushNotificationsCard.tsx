import { useEffect, useState } from "react";
import {
  activatePushNotifications,
  loadPushNotificationState,
  type PushNotificationState,
} from "./push-notifications";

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
  if (state !== "available") return null;

  return (
    <section className="push-notifications-card" aria-live="polite">
      <button className="primary" disabled={pending} onClick={onActivate} type="button">
        {pushNotificationCopy.activate}
      </button>
      {error ? <p className="error">{error}</p> : null}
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
        setError(reason instanceof Error ? reason.message : "Notificările nu au putut fi verificate.");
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
      setError(reason instanceof Error ? reason.message : "Notificările nu au putut fi activate.");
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
