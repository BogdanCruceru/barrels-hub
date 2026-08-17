import { useEffect, useState } from "react";
import {
  activatePushNotifications,
  deactivatePushNotifications,
  loadPushNotificationState,
  type PushNotificationState,
} from "./push-notifications";

export const pushNotificationCopy = {
  activate: "Activează notificările",
  active: "Notificări active pe acest dispozitiv",
  deactivate: "Dezactivează notificările",
} as const;

export function PushNotificationsCard({ token }: { token: string }): React.JSX.Element {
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
        setState("available");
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

  async function deactivate(): Promise<void> {
    setPending(true);
    setError("");
    try {
      setState(await deactivatePushNotifications(token));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Notificările nu au putut fi dezactivate.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="push-notifications-card" aria-live="polite">
      <p className="eyebrow">NOTIFICĂRI PENTRU TERMENE</p>
      {state === "loading" ? <p className="muted">Se verifică disponibilitatea…</p> : null}
      {state === "disabled" ? (
        <p className="muted">Notificările pentru termene nu sunt disponibile momentan.</p>
      ) : null}
      {state === "unsupported" ? (
        <p className="muted">
          Acest browser nu oferă notificări Push. Aplicația poate fi folosită normal.
        </p>
      ) : null}
      {state === "denied" ? (
        <p className="muted">
          Permisiunea pentru notificări este blocată. O poți reactiva din setările browserului.
        </p>
      ) : null}
      {state === "available" ? (
        <>
          <p className="muted">
            Primești o alertă când un task atribuit ție depășește termenul.
          </p>
          <button className="primary" disabled={pending} onClick={() => void activate()} type="button">
            {pushNotificationCopy.activate}
          </button>
        </>
      ) : null}
      {state === "active" ? (
        <>
          <p><strong>{pushNotificationCopy.active}</strong></p>
          <button className="secondary" disabled={pending} onClick={() => void deactivate()} type="button">
            {pushNotificationCopy.deactivate}
          </button>
        </>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </section>
  );
}
