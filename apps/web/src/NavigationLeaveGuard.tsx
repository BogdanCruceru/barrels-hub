import { useEffect } from "react";
import { useBlocker } from "react-router-dom";
import { pwaOperations } from "./pwa-update-safety";

export type NavigationBlock = { message: string; pending?: true };

export function confirmDiscardDraft(message = "Renunți la modificările nesalvate?"): boolean {
  return window.confirm(message);
}

export function managedNavigationBlocker(): NavigationBlock | null {
  if (pwaOperations.held) return { message: "Actualizarea aplicației este în curs.", pending: true };
  if (pwaOperations.activeWrites || document.querySelector('[data-navigation-pending="true"]'))
    return { message: "Se finalizează o operațiune în această fereastră.", pending: true };
  if (pwaOperations.uncertainWrite || document.querySelector('[data-navigation-uncertain="true"]'))
    return { message: "Verifică rezultatul operațiunii neconfirmate.", pending: true };
  if (document.querySelector('[data-navigation-draft="true"], [data-pwa-draft="true"]:not([data-navigation-draft])'))
    return { message: "Salvează sau închide formularul pentru a continua." };
  return null;
}

const conversationPath = /^\/communications\/(?!new\/?$)[^/]+\/?$/;

export function NavigationLeaveGuard({
  getReason,
}: {
  getReason(): NavigationBlock | null;
}) {
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const pathChanged = currentLocation.pathname !== nextLocation.pathname;
    if (!pathChanged && currentLocation.search === nextLocation.search) return false;
    // Internal success transitions can run before React has removed the saved
    // form. Protect explicit navigation, and retain the compact chat guard.
    const manual = historyAction === "POP" || nextLocation.state?.appNavigationFrom === currentLocation.key;
    return (manual || (pathChanged && conversationPath.test(currentLocation.pathname))) && !!getReason();
  });
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const reason = getReason();
    if (!reason) blocker.proceed();
    else if (reason.pending) {
      window.alert(reason.message);
      blocker.reset();
    } else if (confirmDiscardDraft()) blocker.proceed();
    else blocker.reset();
  }, [blocker, getReason]);

  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      // The update coordinator has already verified the page before holding its reload lease.
      if (!pwaOperations.held && getReason()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, [getReason]);
  return null;
}
