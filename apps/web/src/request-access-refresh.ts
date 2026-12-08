import type { AccessRefreshReason } from "./task-access-refresh";

// Hints trigger an authoritative read, never revoke access themselves.
export function watchRequestAccess(refresh: (reason: AccessRefreshReason) => void): () => void {
  const foreground = () => refresh("foreground");
  const access = () => refresh("access");
  const changed = () => refresh("change");
  const visible = (): void => { if (document.visibilityState === "visible") foreground(); };
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") refresh("poll");
  }, 15_000);
  window.addEventListener("focus", foreground);
  window.addEventListener("barrels:notifications-changed", changed);
  window.addEventListener("barrels:request-access-revalidate", access);
  document.addEventListener("visibilitychange", visible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", foreground);
    window.removeEventListener("barrels:notifications-changed", changed);
    window.removeEventListener("barrels:request-access-revalidate", access);
    document.removeEventListener("visibilitychange", visible);
  };
}
