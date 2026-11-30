import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { allowedPushNotificationTarget } from "./push-payload";
import { assertPwaUpdateSafe, pwaOperations } from "./pwa-update-safety";

export function PushNavigation() {
  const navigate = useNavigate(),
    [pending, setPending] = useState<string | null>(null);
  const open = useCallback(
    (target: string) => {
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
    [navigate],
  );
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const receive = async (event: MessageEvent) => {
      if (!event.source || event.data?.action !== "barrels-open-notification") return;
      const sender = sw.controller ?? (await sw.getRegistration().catch(() => undefined))?.active;
      if (event.source !== sender) return;
      const target = allowedPushNotificationTarget(event.data.url, location.origin);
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
