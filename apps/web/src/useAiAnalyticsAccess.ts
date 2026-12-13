import { useEffect, useState } from "react";
import { getAiHelpCatalog } from "./api";
import { useAuth } from "./auth";
import { useSessionRequestGuard } from "./useSessionRequestGuard";

export function useAiAnalyticsAccess() {
  const { token, principal } = useAuth();
  const executive = principal?.roles.includes("EXECUTIVE_MANAGER") === true;
  const { context, begin } = useSessionRequestGuard("ai-analytics-navigation");
  const [allowed, setAllowed] = useState<object | null>(null);
  useEffect(() => {
    if (!token || !executive) return;
    const current = begin();
    const abort = new AbortController();
    void getAiHelpCatalog(token, "other", abort.signal).then(result => {
      if (current() && !abort.signal.aborted) setAllowed(result.features?.quality ? context : null);
    }).catch(() => undefined);
    return () => abort.abort();
  }, [begin, context, executive, token]);
  return executive && allowed === context;
}
