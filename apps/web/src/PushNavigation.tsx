import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { allowedPushNotificationTarget } from "./push-payload";
import { assertPwaUpdateSafe, pwaOperations } from "./pwa-update-safety";

const notificationClick = "barrels:notification-click";
export function openForegroundNotification(url: string) {
  window.dispatchEvent(new CustomEvent(notificationClick, { detail: url }));
}

export function PushNavigation() {
  const navigate = useNavigate(),
    [pending, setPending] = useState<string | null>(null);
  const location = useLocation();
  const currentRoute = location.pathname + location.search + location.hash;
  const open = useCallback(
    (target: string) => {
      if (target === currentRoute) {
        setPending(null);
        return;
      }
      try {
        if (pwaOperations.held) throw Error();
        assertPwaUpdateSafe();
      } catch {
        setPending(target);
        return;
      }
      setPending(null);
      navigate(target);
    },
    [currentRoute, navigate],
  );
  useEffect(() => {
    const clicked = (event: Event) => {
      const target = allowedPushNotificationTarget((event as CustomEvent).detail, window.location.origin);
      if (target) open(target);
    };
    window.addEventListener(notificationClick, clicked);
    return () => window.removeEventListener(notificationClick, clicked);
  }, [open]);
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const receive = async (event: MessageEvent) => {
      if (!event.source || event.data?.action !== "barrels-open-notification") return;
      const sender = sw.controller ?? (await sw.getRegistration().catch(() => undefined))?.active;
      if (event.source !== sender) return;
      const target = allowedPushNotificationTarget(event.data.url, window.location.origin);
      if (target) {
        event.ports[0]?.postMessage(true);
        open(target);
      }
    };
    sw.addEventListener("message", receive);
    return () => sw.removeEventListener("message", receive);
  }, [open]);
  return pending ? (
    <aside role="status" className="communication-panel">
      Salvează sau închide formularul pentru a deschide notificarea.
      <button type="button" onClick={() => open(pending)}>
        Deschide notificarea
      </button>
      <button type="button" onClick={() => setPending(null)}>
        Închide
      </button>
    </aside>
  ) : null;
}
