import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useAuth } from "./auth";

// A page-local request generation. Context identities are opaque: tokens are
// dependencies only, never copied into catalog/draft state or messages.
export function useSessionRequestGuard(scope = "") {
  const auth = useAuth();
  const context = useMemo(() => ({}), [auth.token, auth.principal?.userId, auth.status, scope]);
  const activeContext = useRef<object | null>(null);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current += 1; }, []);

  useLayoutEffect(() => {
    activeContext.current = context;
    return () => {
      activeContext.current = null;
      invalidate();
    };
  }, [context, invalidate]);

  const begin = useCallback(() => {
    const request = ++generation.current;
    return () => activeContext.current === context && generation.current === request;
  }, [context]);

  return { context, begin, invalidate };
}
