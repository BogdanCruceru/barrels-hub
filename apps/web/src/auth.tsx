import type { AuthPrincipal, LoginInput } from "@barrels/contracts";
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { login as apiLogin, getMe, setUnauthorizedHandler } from "./api";
import {
  type AuthSessionRestoration,
  type AuthStatus,
  type AuthUnavailableReason,
  clearStoredAuthSession,
  restoreStoredAuthSession,
  saveStoredAuthSession,
} from "./auth-session";
import { unsubscribePushOnExplicitLogout } from "./push-notifications";

interface AuthContextValue {
  login(input: LoginInput): Promise<void>;
  logout(): Promise<void>;
  principal: AuthPrincipal | null;
  ready: boolean;
  reason: AuthUnavailableReason | null;
  retrySessionVerification(): Promise<void>;
  status: AuthStatus;
  token: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [token, setToken] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(null);
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [reason, setReason] = useState<AuthUnavailableReason | null>(null);
  const mounted = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const statusRef = useRef<AuthStatus>("checking");
  const sessionRevision = useRef(0);
  const restorePromise = useRef<Promise<void> | null>(null);

  const transitionStatus = useCallback((nextStatus: AuthStatus): void => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const clearSession = useCallback(() => {
    sessionRevision.current += 1;
    clearStoredAuthSession(localStorage);
    tokenRef.current = null;
    setPrincipal(null);
    setToken(null);
    setReason(null);
    transitionStatus("unauthenticated");
  }, [transitionStatus]);

  const applyRestoration = useCallback(
    (restoration: AuthSessionRestoration): void => {
      if (restoration.status === "authenticated") {
        tokenRef.current = restoration.session.token;
        setPrincipal(restoration.session.principal);
        setToken(restoration.session.token);
        setReason(null);
        transitionStatus("authenticated");
        return;
      }

      tokenRef.current = null;
      setPrincipal(null);
      setToken(null);
      if (restoration.status === "temporarily_unavailable") {
        setReason(restoration.reason);
        transitionStatus("temporarily_unavailable");
        return;
      }

      setReason(null);
      transitionStatus("unauthenticated");
    },
    [transitionStatus],
  );

  const verifyStoredSession = useCallback((): Promise<void> => {
    if (restorePromise.current) return restorePromise.current;

    tokenRef.current = null;
    setPrincipal(null);
    setToken(null);
    setReason(null);
    transitionStatus("checking");

    const verification = async (): Promise<void> => {
      const verificationRevision = sessionRevision.current;
      try {
        const restoration = await restoreStoredAuthSession(localStorage, getMe);
        if (mounted.current && sessionRevision.current === verificationRevision) {
          applyRestoration(restoration);
        }
      } catch {
        if (mounted.current && sessionRevision.current === verificationRevision) {
          applyRestoration({ reason: "unexpected", status: "temporarily_unavailable" });
        }
      } finally {
        restorePromise.current = null;
      }
    };
    restorePromise.current = verification();
    return restorePromise.current;
  }, [applyRestoration, transitionStatus]);

  const retrySessionVerification = useCallback((): Promise<void> => {
    if (statusRef.current !== "temporarily_unavailable") {
      return restorePromise.current ?? Promise.resolve();
    }
    return verifyStoredSession();
  }, [verifyStoredSession]);

  const invalidateRejectedSession = useCallback(
    (rejectedToken: string): void => {
      if (tokenRef.current === rejectedToken) clearSession();
    },
    [clearSession],
  );

  useEffect(() => setUnauthorizedHandler(invalidateRejectedSession), [invalidateRejectedSession]);

  useEffect(() => {
    mounted.current = true;
    void verifyStoredSession();
    return () => {
      mounted.current = false;
    };
  }, [verifyStoredSession]);

  useEffect(() => {
    const retryIfUnavailable = (): void => {
      if (statusRef.current === "temporarily_unavailable") {
        void retrySessionVerification();
      }
    };
    const retryWhenVisible = (): void => {
      if (document.visibilityState === "visible") retryIfUnavailable();
    };

    window.addEventListener("online", retryIfUnavailable);
    document.addEventListener("visibilitychange", retryWhenVisible);
    return () => {
      window.removeEventListener("online", retryIfUnavailable);
      document.removeEventListener("visibilitychange", retryWhenVisible);
    };
  }, [retrySessionVerification]);

  const value = useMemo<AuthContextValue>(
    () => ({
      async login(input) {
        const result = await apiLogin(input);
        sessionRevision.current += 1;
        saveStoredAuthSession(localStorage, {
          principal: result.principal,
          token: result.accessToken,
        });
        tokenRef.current = result.accessToken;
        setPrincipal(result.principal);
        setToken(result.accessToken);
        setReason(null);
        transitionStatus("authenticated");
      },
      async logout() {
        try {
          if (token) await unsubscribePushOnExplicitLogout(token);
        } finally {
          clearSession();
        }
      },
      principal,
      ready: status !== "checking",
      reason,
      retrySessionVerification,
      status,
      token,
    }),
    [clearSession, principal, reason, retrySessionVerification, status, token, transitionStatus],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider lipsește.");
  return context;
}
