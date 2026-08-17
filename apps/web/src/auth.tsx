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
import { getMe, login as apiLogin, setUnauthorizedHandler } from "./api";
import {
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
  token: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [token, setToken] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(null);
  const [ready, setReady] = useState(false);
  const restorePromise = useRef<ReturnType<typeof restoreStoredAuthSession> | null>(null);

  const clearSession = useCallback(() => {
    clearStoredAuthSession(localStorage);
    setPrincipal(null);
    setToken(null);
    setReady(true);
  }, []);

  useEffect(() => setUnauthorizedHandler(clearSession), [clearSession]);

  useEffect(() => {
    let active = true;
    restorePromise.current ??= restoreStoredAuthSession(localStorage, getMe);
    void restorePromise.current.then((session) => {
      if (!active) return;
      setPrincipal(session?.principal ?? null);
      setToken(session?.token ?? null);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      async login(input) {
        const result = await apiLogin(input);
        saveStoredAuthSession(localStorage, {
          principal: result.principal,
          token: result.accessToken,
        });
        setPrincipal(result.principal);
        setToken(result.accessToken);
        setReady(true);
      },
      async logout() {
        try {
          if (token) await unsubscribePushOnExplicitLogout(token);
        } finally {
          clearSession();
        }
      },
      principal,
      ready,
      token,
    }),
    [clearSession, principal, ready, token],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider lipsește.");
  return context;
}
