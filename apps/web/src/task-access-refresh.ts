export type AccessRefreshReason = "poll" | "foreground" | "change" | "access";

// Access can be revoked in another session. Never treat a cached Task as a grant.
// Hints request authoritative reads; they are not proof of revoked Task access.
export function watchTaskAccess(
  refresh: (reason: AccessRefreshReason) => void,
  taskChanges = true,
): () => void {
  const foreground = () => refresh("foreground");
  const access = () => refresh("access");
  const changed = () => refresh("change");
  const visible = (): void => {
    if (document.visibilityState === "visible") foreground();
  };
  const timer = window.setInterval(() => refresh("poll"), 15_000);
  window.addEventListener("focus", foreground);
  window.addEventListener("barrels:task-access-revalidate", access);
  if (taskChanges) window.addEventListener("barrels:tasks-changed", changed);
  document.addEventListener("visibilitychange", visible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", foreground);
    window.removeEventListener("barrels:task-access-revalidate", access);
    window.removeEventListener("barrels:tasks-changed", changed);
    document.removeEventListener("visibilitychange", visible);
  };
}
