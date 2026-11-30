import { useEffect } from "react";
import { useBlocker, useMatch } from "react-router-dom";
import { managedNavigationBlocker } from "../PushNavigation";
import { pwaOperations } from "../pwa-update-safety";

export function ThreadLeaveGuard() {
  const match = useMatch("/communications/:id");
  return match && match.params.id !== "new" ? <Guard /> : null;
}

function Guard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && Boolean(managedNavigationBlocker()));
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const reason = managedNavigationBlocker();
    if (!reason) blocker.proceed();
    else if (pwaOperations.held || pwaOperations.activeWrites || pwaOperations.uncertainWrite) {
      window.alert(reason);
      blocker.reset();
    } else if (window.confirm("Renunți la modificările nesalvate și părăsești conversația?")) {
      blocker.proceed();
    } else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (managedNavigationBlocker()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, []);
  return null;
}
