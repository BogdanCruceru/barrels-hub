// Access can be revoked in another session. Never treat a cached Task as a grant.
// Hints request authoritative reads; they are not proof of revoked Task access.
export function watchTaskAccess(
  refresh: () => void,
  taskChanges = true,
): () => void {
  const visible = (): void => {
    if (document.visibilityState === "visible") refresh();
  };
  const timer = window.setInterval(refresh, 15_000);
  window.addEventListener("focus", refresh);
  window.addEventListener("barrels:task-access-revalidate", refresh);
  if (taskChanges) window.addEventListener("barrels:tasks-changed", refresh);
  document.addEventListener("visibilitychange", visible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("barrels:task-access-revalidate", refresh);
    window.removeEventListener("barrels:tasks-changed", refresh);
    document.removeEventListener("visibilitychange", visible);
  };
}
