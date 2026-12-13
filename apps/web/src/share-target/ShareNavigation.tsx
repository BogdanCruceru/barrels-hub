import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { accessSharedBatch } from "./inbox";
import { isShareResult, openSharedFiles, shareResultRoute, shareTargetPath, type ShareResult } from "./protocol";

export function ShareNavigation({ hasDraft, userId }: { hasDraft(): boolean; userId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [pending, setPending] = useState<ShareResult[]>([]);
  const canOpen = useCallback(() => location.pathname !== shareTargetPath && !hasDraft(), [hasDraft, location.pathname]);
  const open = useCallback((result: ShareResult) => {
    void navigate(shareResultRoute(result), { state: { verifyShareSession: true } });
  }, [navigate]);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    async function receive(event: MessageEvent) {
      const { action, result } = event.data ?? {};
      if (action !== openSharedFiles || !isShareResult(result) || !event.source) return;
      const sender = sw.controller ?? (await sw.getRegistration().catch(() => undefined))?.active;
      if (event.source !== sender) return;
      event.ports[0]?.postMessage(true);
      if (canOpen()) open(result);
      else setPending(previous => [
        ...previous.filter(item => shareResultRoute(item) !== shareResultRoute(result)), result,
      ].slice(-5));
    }
    sw.addEventListener("message", receive);
    return () => sw.removeEventListener("message", receive);
  }, [canOpen, open]);

  const next = pending[0];
  if (!next) return null;
  const slot = document.getElementById("notification-navigation-status");
  const notice = (
    <aside className="notification-navigation-notice" data-pwa-draft={pending.some(item => "id" in item)}
      data-navigation-draft="false" role="status">
      <p>{hasDraft() || location.pathname === shareTargetPath
        ? "Termină formularul curent pentru a vedea noul import."
        : "Ai un import de verificat."}</p>
      <div className="action-row">
        <button className="secondary compact" type="button" onClick={() => {
          if (!canOpen()) return;
          setPending(previous => previous.slice(1));
          open(next);
        }}>Deschide importul</button>
        <button className="secondary compact" type="button" onClick={() => {
          if ("id" in next) {
            void accessSharedBatch(next.id, userId, true).catch(() => undefined);
          }
          setPending(previous => previous.slice(1));
        }}>Anulează importul</button>
      </div>
    </aside>
  );
  return slot ? createPortal(notice, slot) : notice;
}
