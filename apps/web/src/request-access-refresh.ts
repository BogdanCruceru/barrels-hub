// Hints trigger an authoritative read, never revoke access themselves.
export function watchRequestAccess(refresh: () => void): () => void {
  const visible = (): void => { if (document.visibilityState === "visible") refresh(); };
  const timer = window.setInterval(visible, 15_000);
  window.addEventListener("focus", refresh);
  window.addEventListener("barrels:notifications-changed", refresh);
  window.addEventListener("barrels:request-access-revalidate", refresh);
  document.addEventListener("visibilitychange", visible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("barrels:notifications-changed", refresh);
    window.removeEventListener("barrels:request-access-revalidate", refresh);
    document.removeEventListener("visibilitychange", visible);
  };
}
