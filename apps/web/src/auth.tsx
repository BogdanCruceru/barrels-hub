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
import {
  ApiError,
  login as apiLogin,
  getMe,
  setTokenRenewalHandler,
  setUnauthorizedHandler,
} from "./api";
import { type WebAuthMode, webAuthMode } from "./auth-mode";
import {
  type AuthSessionRestoration,
  type AuthStatus,
  type AuthUnavailableReason,
  clearStoredAuthSession,
  restoreRenewableAuthSession,
  restoreStoredAuthSession,
  saveStoredAuthSession,
} from "./auth-session";
import { unsubscribePushOnExplicitLogout } from "./push-notifications";
import { RenewableAuthClient } from "./renewable-auth-client";
import { type ShareOwner } from "./share-target/inbox";
import { observeShareOwner, syncShareOwner } from "./share-target/session";

interface AuthContextValue {
  login(input: LoginInput): Promise<void>;
  logout(): Promise<void>;
  principal: AuthPrincipal | null;
  ready: boolean;
  reason: AuthUnavailableReason | null;
  retrySessionVerification(): Promise<void>;
  reloadAccess(): Promise<void>;
  status: AuthStatus;
  token: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps extends PropsWithChildren {
  mode?: WebAuthMode;
}

export function AuthProvider({
  children,
  mode = webAuthMode,
}: AuthProviderProps): React.JSX.Element {
  const [token, setToken] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(null);
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [reason, setReason] = useState<AuthUnavailableReason | null>(null);
  const mounted = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const statusRef = useRef<AuthStatus>("checking");
  const sessionRevision = useRef(0);
  const restorePromise = useRef<Promise<void> | null>(null);
  const renewableClient = useRef(new RenewableAuthClient());
  const shareOwner = useRef<Promise<ShareOwner | undefined> | null>(null);

  const transitionStatus = useCallback((nextStatus: AuthStatus): void => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const clearSession = useCallback(() => {
    sessionRevision.current += 1;
    void shareOwner.current?.then(owner => {
      if (owner?.userId) return syncShareOwner(null, owner);
    });
    shareOwner.current = null;
    renewableClient.current.clear();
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
        if (mode === "renewable") renewableClient.current.adoptToken(restoration.session.token);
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

      if (mode === "renewable") renewableClient.current.invalidate();
      setReason(null);
      transitionStatus("unauthenticated");
    },
    [mode, transitionStatus],
  );

  const verifyStoredSession = useCallback((preserveAuthenticated = false): Promise<void> => {
    if (preserveAuthenticated && statusRef.current !== "authenticated") {
      return Promise.reject(new Error("Sesiunea trebuie verificată înainte de reîncărcarea accesului."));
    }
    if (restorePromise.current) return restorePromise.current;

    // An explicit access reload keeps the saved form result visible on transient failure.
    // Only the existing server-verified restoration may replace the current principal.
    if (!preserveAuthenticated) {
      tokenRef.current = null;
      setPrincipal(null);
      setToken(null);
      setReason(null);
      transitionStatus("checking");
    }

    const verification = async (): Promise<void> => {
      const verificationRevision = sessionRevision.current;
      const current = () => mounted.current && sessionRevision.current === verificationRevision;
      const previousShareOwner = observeShareOwner();
      const storage = {
        getItem: (key: string) => localStorage.getItem(key),
        setItem: (key: string, value: string) => { if (current()) localStorage.setItem(key, value); },
        removeItem: (key: string) => { if (current()) localStorage.removeItem(key); },
      };
      try {
        let restoration =
          mode === "renewable"
            ? await restoreRenewableAuthSession(
                storage,
                () => renewableClient.current.bootstrap(),
                getMe,
              )
            : await restoreStoredAuthSession(storage, getMe);
        if (mode === "renewable" && restoration.status === "authenticated") {
          const currentToken = renewableClient.current.token;
          if (currentToken) {
            restoration = {
              ...restoration,
              session: { ...restoration.session, token: currentToken },
            };
          }
        }
        if (!current()) {
          if (preserveAuthenticated) throw new Error("Sesiunea s-a schimbat în timpul verificării.");
          return;
        }
        if (restoration.status !== "temporarily_unavailable") {
          const userId = restoration.status === "authenticated" ? restoration.session.principal.userId : null;
          shareOwner.current = previousShareOwner.then(owner =>
            current() && owner !== undefined ? syncShareOwner(userId, owner) : undefined);
        }
        if (preserveAuthenticated && restoration.status !== "authenticated") {
          if (restoration.status === "unauthenticated") applyRestoration(restoration);
          throw new Error("Accesul sesiunii nu a putut fi reverificat.");
        }
        applyRestoration(restoration);
      } catch {
        if (preserveAuthenticated) throw new Error("Accesul sesiunii nu a putut fi reverificat.");
        if (mounted.current && sessionRevision.current === verificationRevision) {
          applyRestoration({ reason: "unexpected", status: "temporarily_unavailable" });
        }
      } finally {
        restorePromise.current = null;
      }
    };
    restorePromise.current = verification();
    return restorePromise.current;
  }, [applyRestoration, mode, transitionStatus]);

  const reloadAccess = useCallback(() => verifyStoredSession(true), [verifyStoredSession]);

  const retrySessionVerification = useCallback((): Promise<void> => {
    if (statusRef.current !== "temporarily_unavailable") {
      return restorePromise.current ?? Promise.resolve();
    }
    return verifyStoredSession();
  }, [verifyStoredSession]);

  const invalidateRejectedSession = useCallback(
    (rejectedToken: string): void => {
      if (tokenRef.current !== rejectedToken) return;
      if (mode === "renewable") renewableClient.current.invalidate();
      clearSession();
    },
    [clearSession, mode],
  );

  const renewRejectedSession = useCallback(
    async (rejectedToken: string): Promise<string | null> => {
      try {
        const renewedToken = await renewableClient.current.renewRejectedToken(rejectedToken);
        if (
          renewedToken &&
          mounted.current &&
          tokenRef.current === rejectedToken &&
          renewedToken !== rejectedToken
        ) {
          sessionRevision.current += 1;
          tokenRef.current = renewedToken;
          setToken(renewedToken);
        }
        return renewedToken;
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 401 &&
          error.stableCode === "auth_invalid" &&
          tokenRef.current === rejectedToken
        ) {
          clearSession();
        }
        throw error;
      }
    },
    [clearSession],
  );

  useEffect(() => setUnauthorizedHandler(invalidateRejectedSession), [invalidateRejectedSession]);

  useEffect(() => {
    if (mode !== "renewable") return undefined;
    return setTokenRenewalHandler(renewRejectedSession);
  }, [mode, renewRejectedSession]);

  useEffect(() => {
    if (mode !== "renewable") return undefined;
    return renewableClient.current.setPeerSessionHandlers({
      invalidated: clearSession,
      token: (peerToken) => {
        if (!mounted.current || statusRef.current !== "authenticated" || !tokenRef.current) return;
        sessionRevision.current += 1;
        tokenRef.current = peerToken;
        setToken(peerToken);
      },
    });
  }, [clearSession, mode]);

  useEffect(() => {
    mounted.current = true;
    void verifyStoredSession();
    return () => {
      mounted.current = false;
      renewableClient.current.dispose();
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
        const result =
          mode === "renewable" ? await renewableClient.current.login(input) : await apiLogin(input);
        sessionRevision.current += 1;
        shareOwner.current = syncShareOwner(result.principal.userId);
        if (mode === "renewable") {
          clearStoredAuthSession(localStorage);
        } else {
          saveStoredAuthSession(localStorage, {
            principal: result.principal,
            token: result.accessToken,
          });
        }
        tokenRef.current = result.accessToken;
        setPrincipal(result.principal);
        setToken(result.accessToken);
        setReason(null);
        transitionStatus("authenticated");
      },
      async logout() {
        if (mode === "legacy") {
          try {
            if (token) await unsubscribePushOnExplicitLogout(token);
          } finally {
            clearSession();
          }
          return;
        }

        let pushError: unknown;
        try {
          if (token) await unsubscribePushOnExplicitLogout(token);
        } catch (error) {
          pushError = error;
        }
        await renewableClient.current.logout();
        clearSession();
        if (pushError !== undefined) {
          throw pushError;
        }
      },
      principal,
      ready: status !== "checking",
      reason,
      retrySessionVerification,
      reloadAccess,
      status,
      token,
    }),
    [
      clearSession,
      mode,
      principal,
      reason,
      retrySessionVerification,
      reloadAccess,
      status,
      token,
      transitionStatus,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider lipsește.");
  return context;
}
