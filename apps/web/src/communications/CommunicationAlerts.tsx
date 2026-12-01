import { useEffect, useRef, useState } from "react";
import type { CommunicationSignal } from "@barrels/contracts";
import { pushNotificationOptions, pushNotificationTitle } from "../push-payload";
import { claimCommunicationSignal } from "./communication-signal";
import { openForegroundNotification } from "../PushNavigation";
import { communicationAudioReady, prepareCommunicationAudio, playCommunicationTone } from "./communication-tone";

export function CommunicationAlerts({
  signal,
  checkedAt,
}: {
  signal?: CommunicationSignal | null;
  checkedAt?: string;
}) {
  const baseline = useRef<number | null>(null),
    last = useRef(""), visibleMessage = useRef("");
  const [message, setMessage] = useState<CommunicationSignal | null>(null);
  useEffect(() => {
    const reset = () => {
      if (document.hidden) {
        baseline.current = null;
        setMessage(null);
      }
    };
    const rememberVisibleRead = (event: Event) => {
      const id = (event as CustomEvent).detail?.visibleMessageId;
      if (typeof id === "string") visibleMessage.current = id;
    };
    const unlock = () => {
      if (!document.hidden) void prepareCommunicationAudio();
    };
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock);
    window.addEventListener("barrels:communications-changed", rememberVisibleRead);
    document.addEventListener("visibilitychange", reset);
    return () => {
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("barrels:communications-changed", rememberVisibleRead);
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
    // A bulk-read refresh can be the first poll to see an already acknowledged message.
    // An open conversation still presents its live replies alongside automatic visible-read.
    if (signal.alreadyRead && visibleMessage.current !== signal.id) {
      last.current = signal.id;
      return;
    }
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
      setMessage(signal);
      playCommunicationTone();
    })();
    return () => {
      active = false;
    };
  }, [signal?.id, signal?.key, signal?.at, signal?.alreadyRead, checkedAt]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [message]);
  if (!message) return null;
  return (
    <div className="communication-alert-region" role="status" aria-live="polite">
      <button type="button" className="communication-toast" onClick={() => {
        openForegroundNotification("/communications/" + message.conversationId);
        setMessage(null);
      }}>Mesaj nou în Informări</button>
    </div>
  );
}
