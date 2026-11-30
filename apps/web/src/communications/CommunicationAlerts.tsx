import { useEffect, useRef, useState } from "react";
import type { CommunicationSignal } from "@barrels/contracts";
import { pushNotificationOptions, pushNotificationTitle } from "../push-payload";
import { claimCommunicationSignal } from "./communication-signal";
import { communicationAudioReady, prepareCommunicationAudio, playCommunicationTone } from "./communication-tone";

export function CommunicationAlerts({
  signal,
  checkedAt,
}: {
  signal?: CommunicationSignal | null;
  checkedAt?: string;
}) {
  const baseline = useRef<number | null>(null),
    last = useRef("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const reset = () => {
      if (document.hidden) {
        baseline.current = null;
        setMessage("");
      }
    };
    const unlock = () => {
      if (!document.hidden) void prepareCommunicationAudio();
    };
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", reset);
    return () => {
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);
  useEffect(() => {
    if (!checkedAt || document.hidden) return;
    if (baseline.current === null) {
      baseline.current = Date.parse(checkedAt);
      last.current = signal?.id ?? "";
      return;
    }
    if (!signal || last.current === signal.id || Date.parse(signal.at) <= baseline.current) return;
    let active = true;
    // A visible, audio-enabled recipient window can be beside the sender's focused window.
    // The shared receipt still selects a single presenter across windows and Push.
    const eligible = () => active && !document.hidden && (document.hasFocus() || communicationAudioReady());
    void (async () => {
      // A local subscription uses the same system notification/tag and sound as the
      // worker. Other devices subscribed for this user do not disable in-page audio.
      let devicePush: ServiceWorkerRegistration | undefined;
      if (
        signal.key !== signal.id &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        try {
          const registration = await navigator.serviceWorker?.getRegistration();
          if (await registration?.pushManager?.getSubscription()) devicePush = registration;
        } catch {
          /* The visible application can still present the signal. */
        }
      }
      if (!eligible()) return;
      const claim = await claimCommunicationSignal(signal.key, eligible);
      if (!eligible()) return;
      last.current = signal.id;
      if (claim !== "first") return;
      if (devicePush) {
        const payload = {
          v: 1 as const,
          type: "COMMUNICATION_MESSAGE" as const,
          conversationId: signal.conversationId,
          eventId: signal.key,
          url: "/communications/" + signal.conversationId,
        };
        try {
          await devicePush.showNotification(
            pushNotificationTitle(payload),
            pushNotificationOptions(payload),
          );
          return;
        } catch {
          /* Permission can change after the subscription check. */
        }
      }
      setMessage(signal.id);
      playCommunicationTone();
    })();
    return () => {
      active = false;
    };
  }, [signal?.id, signal?.key, signal?.at, checkedAt]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4500);
    return () => clearTimeout(timer);
  }, [message]);
  if (!message) return null;
  return (
    <div className="communication-alert-region" role="status" aria-live="polite">
      {message && <span className="communication-toast">Mesaj nou în Informări</span>}
    </div>
  );
}
